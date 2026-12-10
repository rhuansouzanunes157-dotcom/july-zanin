// Regras financeiras centralizadas: ids determinísticos (sem duplicidade), estornos, sinal, conferência.
// Tudo que mexe em dinheiro passa por aqui, para que painel, testes e robô sigam a mesma regra.
import { S } from './app.js';
import { stockLogOps } from './stock.js';
import { undoCreditOps } from './loyalty.js';
import { round2, sum, today, money, esc, fmtDate, PAY_METHODS } from './util.js';

// Ids fixos: o mesmo fato financeiro nunca gera dois lançamentos (clique duplo, dois aparelhos, robô + painel).
export const FID = {
  sinal: (apptId) => `ap_${apptId}_sinal`,
  sinalDev: (apptId) => `ap_${apptId}_sinaldev`,
  sinalExcess: (apptId) => `ap_${apptId}_sinalexc`,
  svc: (apptId) => `ap_${apptId}_svc`,
  prod: (apptId) => `ap_${apptId}_prod`,
  pkg: (pkgId) => `pk_${pkgId}`,
  pkgRefund: (pkgId) => `pk_${pkgId}_dev`,
  payout: (payoutId) => `po_${payoutId}`,
};

export const DEP_PAID = ['pago', 'pago_apos_expirar'];
export const depositPaid = (a) => DEP_PAID.includes(a?.deposit?.status) ? round2(a.deposit.amount) : 0;
/** Sinal pago que ainda está "preso" neste agendamento (não devolvido nem transferido). */
export const depositHeld = (a) => depositPaid(a) && !['devolvido', 'transferido'].includes(a.deposit?.resolution) ? depositPaid(a) : 0;
/** Cancelado/falta com sinal pago e sem decisão: precisa que a July decida reter ou devolver. */
export const depositNeedsDecision = (a) => !!depositPaid(a) && ['cancelado', 'faltou'].includes(a.status) && !a.deposit?.resolution;
/** Sinal pago depois que a reserva expirou (Mercado Pago): horário liberado, dinheiro entrou. */
export const depositLate = (a) => a?.deposit?.status === 'pago_apos_expirar' && !a.deposit?.resolution;

export function sinalEntry(a, { by, amount, method = 'pix', now = Date.now() } = {}) {
  return { op: 'set', path: 'finance', id: FID.sinal(a.id), data: { type: 'in', category: 'Sinal', description: `Sinal — ${a.serviceName} — ${a.clientName}`, amount: round2(amount ?? a.deposit?.amount), date: today(), method, status: 'pago', apptId: a.id, clientId: a.clientId || null, clientName: a.clientName, professionalId: a.professionalId || null, createdAt: now, by: by || null } };
}

/** Lançamentos de um atendimento (carregados ou buscados no banco). */
export async function apptEntries(apptId) {
  const loaded = S.finance.filter((f) => f.apptId === apptId);
  try {
    const remote = await S.db.list('finance', { where: [['apptId', '==', apptId]] });
    const map = new Map(loaded.map((f) => [f.id, f]));
    remote.forEach((f) => map.set(f.id, f));
    return [...map.values()];
  } catch { return loaded; }
}

/** Situação do pagamento do atendimento a partir dos lançamentos (fonte da verdade = financeiro). */
export function checkoutStatusFrom(entries) {
  const rel = entries.filter((f) => f.type === 'in' && ['Atendimento', 'Venda de produto', 'Gorjeta'].includes(f.category));
  if (!rel.length) return 'pago';
  return rel.every((f) => f.status !== 'pendente') ? 'pago' : 'pendente';
}

/**
 * Desfaz a finalização: apaga receitas do atendimento (menos o sinal), devolve o estoque,
 * zera comissão e volta o status para confirmado. Bloqueia se a comissão já foi paga.
 */
export async function reopenOps(a, { by } = {}) {
  if (a.status !== 'concluido') throw new Error('Só dá para desfazer um atendimento concluído.');
  if (a.payoutId) throw new Error('A comissão deste atendimento já foi paga num fechamento. Desfaça o fechamento em Comissões antes.');
  const entries = await apptEntries(a.id);
  const ops = [];
  for (const f of entries) if (f.category !== 'Sinal' && !f.id.endsWith('_sinaldev')) ops.push({ op: 'delete', path: 'finance', id: f.id });
  const moves = a.checkout?.stock || legacyMoves(a);
  for (const [pid, q] of Object.entries(moves)) if (q) ops.push({ op: 'update', path: 'products', id: pid, data: { stock: S.db.INC(q) } });
  const now = Date.now();
  ops.push(...stockLogOps(moves, 1, 'estorno', { ref: a.id, reason: `${a.serviceName} — ${a.clientName}`, now }));
  ops.push(...undoCreditOps(a));
  ops.push({ op: 'update', path: 'appointments', id: a.id, data: { status: 'confirmado', checkout: S.db.DELETE, commissionValue: S.db.DELETE, commissionPct: S.db.DELETE, completedAt: S.db.DELETE, reopenedAt: now, reopenedBy: by || null, updatedAt: now } });
  if (a.clientPhone) ops.push({ op: 'set', path: `clientIndex/${a.clientPhone}/bookings`, id: a.id, data: { status: 'confirmado' }, merge: true });
  return ops;
}
function legacyMoves(a) {
  const out = {};
  const svc = S.services.find((s) => s.id === a.serviceId);
  if (!a.checkout) return out;
  for (const x of svc?.products || []) { const p = S.products.find((y) => y.id === x.productId); if (p && p.controls !== false) out[x.productId] = (out[x.productId] || 0) + Number(x.qty || 0); }
  for (const l of a.checkout.products || []) { const p = S.products.find((y) => y.id === l.productId); if (p && p.controls !== false) out[l.productId] = (out[l.productId] || 0) + Number(l.qty || 0) * (Number(p.size) || 1); }
  return out;
}

/** Decisão sobre sinal de horário cancelado/falta: reter (vira receita) ou devolver (sai do caixa). */
export function resolveDepositOps(a, resolution, { method = 'pix', by, note = '' } = {}) {
  const amt = depositPaid(a);
  const now = Date.now();
  const ops = [{ op: 'update', path: 'appointments', id: a.id, data: { 'deposit.resolution': resolution, 'deposit.resolvedAt': now, 'deposit.resolvedBy': by || null, 'deposit.resolutionNote': note, updatedAt: now } }];
  if (resolution === 'devolvido' && amt > 0) {
    ops.push({ op: 'set', path: 'finance', id: FID.sinalDev(a.id), data: { type: 'out', category: 'Devolução de sinal', description: `Devolução de sinal — ${a.clientName} (${fmtDate(a.date, { short: true })} ${a.start})`, amount: amt, date: today(), method, status: 'pago', apptId: a.id, clientId: a.clientId || null, clientName: a.clientName, professionalId: a.professionalId || null, createdAt: now, by: by || null } });
  }
  return ops;
}

/** Desfaz um fechamento/pagamento de comissão: atendimentos voltam a "aberto", vales voltam a descontar, a despesa sai. */
export async function undoClosingOps(c) {
  const ops = [];
  const pay = S.payouts.find((p) => p.id === c.payoutId) || (c.payoutId ? await S.db.get('payouts', c.payoutId).catch(() => null) : null);
  const apptIds = pay?.apptIds || (c.items || []).map((x) => x.id);
  for (const id of apptIds) ops.push({ op: 'update', path: 'appointments', id, data: { payoutId: S.db.DELETE } });
  for (const v of c.valeIds || []) ops.push({ op: 'update', path: 'payouts', id: v, data: { closingId: null } });
  for (const v of c.saleIds || []) ops.push({ op: 'update', path: 'sales', id: v, data: { payoutId: S.db.DELETE } });
  if (c.payoutId) {
    ops.push({ op: 'delete', path: 'payouts', id: c.payoutId });
    const fins = S.finance.filter((f) => f.payoutId === c.payoutId);
    const remote = await S.db.list('finance', { where: [['payoutId', '==', c.payoutId]] }).catch(() => []);
    const ids = new Set([...fins, ...remote].map((f) => f.id));
    ids.forEach((id) => ops.push({ op: 'delete', path: 'finance', id }));
  }
  ops.push({ op: 'delete', path: 'closings', id: c.id });
  return ops;
}

// ---------------------------------------------------------------------------
// Conferência automática: aponta tudo que pode estar furado no caixa
// ---------------------------------------------------------------------------
export function auditFinance() {
  const issues = [];
  const byId = new Map(S.appts.map((a) => [a.id, a]));
  const fin = S.finance;
  const finByAppt = new Map();
  for (const f of fin) if (f.apptId) (finByAppt.get(f.apptId) || finByAppt.set(f.apptId, []).get(f.apptId)).push(f);

  // 1) concluído sem pagamento registrado
  const noCheckout = S.appts.filter((a) => a.status === 'concluido' && !a.checkout && !a.packageId);
  if (noCheckout.length) issues.push({ level: 'err', key: 'semcheckout', title: `${noCheckout.length} atendimento(s) concluído(s) sem pagamento registrado`, text: 'Foram concluídos pela profissional, mas ninguém registrou quanto a cliente pagou.', items: noCheckout.map((a) => ({ apptId: a.id, label: `${fmtDate(a.date, { short: true })} ${a.start} · ${a.clientName} · ${a.serviceName}`, value: a.price })) });

  // 2) sinal de cancelado/falta sem decisão
  const dep = S.appts.filter((a) => depositNeedsDecision(a) || depositLate(a));
  if (dep.length) issues.push({ level: 'warn', key: 'sinal', title: `${dep.length} sinal(is) aguardando decisão`, text: 'Horário cancelado, falta ou Pix pago depois do prazo. Decida se o sinal fica com o salão ou se devolve.', items: dep.map((a) => ({ apptId: a.id, label: `${a.clientName} · ${fmtDate(a.date, { short: true })} ${a.start} · ${a.status === 'faltou' ? 'faltou' : a.status === 'cancelado' ? `cancelado ${a.cancelledBy === 'cliente' ? 'pela cliente' : 'pelo salão'}` : 'pago após o prazo'}`, value: depositPaid(a) })) });

  // 3) divergência entre atendimento e financeiro
  const mismatch = [];
  for (const a of S.appts) {
    if (a.status !== 'concluido' || !a.checkout) continue;
    const list = finByAppt.get(a.id) || [];
    if (!fin.length) break; // sem acesso ao financeiro
    const got = round2(sum(list.filter((f) => f.type === 'in' && ['Atendimento', 'Venda de produto', 'Gorjeta'].includes(f.category)), (f) => f.amount));
    const exp = round2(Math.max(0, (a.checkout.total || 0) - (a.checkout.deposit || 0) - (Number(a.checkout.credit) || 0)) + (Number(a.checkout.tip) || 0));
    if (Math.abs(got - exp) > 0.009 && a.date >= S.since) mismatch.push({ apptId: a.id, label: `${a.clientName} · ${fmtDate(a.date, { short: true })} · esperado ${money(exp)}, lançado ${money(got)}`, value: round2(exp - got) });
    const st = checkoutStatusFrom(list);
    if (list.length && st !== (a.checkout.paidStatus || 'pago')) mismatch.push({ apptId: a.id, label: `${a.clientName} · ${fmtDate(a.date, { short: true })} · atendimento diz "${a.checkout.paidStatus}", financeiro diz "${st}"`, value: 0 });
  }
  if (mismatch.length) issues.push({ level: 'err', key: 'diverge', title: `${mismatch.length} divergência(s) entre agenda e caixa`, text: 'O valor ou a situação lançada no financeiro não bate com o atendimento.', items: mismatch });

  // 4) lançamento ligado a atendimento que não existe mais
  const orphan = fin.filter((f) => f.apptId && !byId.has(f.apptId) && f.date >= S.since && S.appts.length);
  if (orphan.length) issues.push({ level: 'warn', key: 'orfao', title: `${orphan.length} lançamento(s) sem atendimento`, text: 'Estão ligados a um agendamento que foi excluído.', items: orphan.map((f) => ({ financeId: f.id, label: `${fmtDate(f.date, { short: true })} · ${f.description}`, value: f.amount })) });

  // 5) sinal pago em horário que segue ativo mas sem lançamento (robô fora do ar, etc.)
  const lost = S.appts.filter((a) => depositPaid(a) && a.deposit?.mode !== 'transferido' && fin.length && !(finByAppt.get(a.id) || []).some((f) => f.category === 'Sinal') && a.date >= S.since);
  if (lost.length) issues.push({ level: 'err', key: 'sinalsem', title: `${lost.length} sinal(is) pago(s) sem lançamento`, text: 'O sinal aparece como pago no agendamento, mas não entrou no financeiro.', items: lost.map((a) => ({ apptId: a.id, fix: 'sinal', label: `${a.clientName} · ${fmtDate(a.date, { short: true })} · ${money(depositPaid(a))}`, value: depositPaid(a) })) });

  // 5b) troco de sinal a devolver que não foi lançado (finalizado por quem não vê o financeiro)
  const exc = S.appts.filter((a) => a.checkout?.depositExcess > 0 && fin.length && !fin.some((f) => f.id === FID.sinalExcess(a.id)) && a.date >= S.since);
  if (exc.length) issues.push({ level: 'warn', key: 'troco', title: `${exc.length} diferença(s) de sinal a devolver`, text: 'O sinal foi maior que o total do atendimento.', items: exc.map((a) => ({ apptId: a.id, fix: 'troco', label: `${a.clientName} · ${fmtDate(a.date, { short: true })} · devolver ${money(a.checkout.depositExcess)}`, value: a.checkout.depositExcess })) });

  // 6) estoque negativo
  const neg = S.products.filter((p) => p.controls !== false && Number(p.stock) < 0);
  if (neg.length) issues.push({ level: 'warn', key: 'estoque', title: `${neg.length} produto(s) com estoque negativo`, text: 'Saiu mais do que entrou. Confira a contagem e registre a compra.', items: neg.map((p) => ({ label: `${p.name}: ${p.stock}`, value: 0 })) });
  return issues;
}

export const methodLabel = (k) => PAY_METHODS[k] || k || '—';
export { esc };

/** Mudar a situação (pago/pendente) de um lançamento e manter atendimento/pacote em sincronia. */
export async function setEntryStatusOps(f, status, { method, now = Date.now() } = {}) {
  const data = { status, updatedAt: now, ...(status === 'pago' ? { paidAt: now, paidBy: S.user?.uid || null, date: today() } : { paidAt: S.db.DELETE }), ...(method ? { method } : {}) };
  const ops = [{ op: 'update', path: 'finance', id: f.id, data }];
  if (f.apptId && ['Atendimento', 'Venda de produto'].includes(f.category)) {
    const entries = (await apptEntries(f.apptId)).map((x) => x.id === f.id ? { ...x, status } : x);
    const st = checkoutStatusFrom(entries);
    ops.push({ op: 'update', path: 'appointments', id: f.apptId, data: { 'checkout.paidStatus': st, ...(st === 'pago' ? { 'checkout.paidAt': now } : { 'checkout.paidAt': S.db.DELETE }), ...(method ? { 'checkout.method': method } : {}) } });
  }
  if (f.packageId && f.category === 'Pacote') ops.push({ op: 'update', path: 'packages', id: f.packageId, data: { paidStatus: status, ...(status === 'pago' ? { paidAt: now } : { paidAt: S.db.DELETE }) } });
  return ops;
}
export const LINK_LABEL = (f) => f.apptId ? 'atendimento' : f.packageId ? 'pacote' : f.payoutId ? 'comissão/vale' : '';
