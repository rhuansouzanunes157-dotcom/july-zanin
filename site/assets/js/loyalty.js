// Fidelidade (cashback) e vale-presente.
// Cashback: a cliente ganha X% do que pagou no serviço; o saldo vale por N dias e é usado no
// próximo atendimento como abatimento. Lançamentos na coleção loyalty com ids fixos por
// atendimento (cb_{apptId}_g ganho, cb_{apptId}_u uso), então desfazer a finalização apaga os dois.
// Vale-presente: coleção giftCards (id = código), saldo em balance, usos em giftUses (gu_{apptId}).
import { S, app } from './app.js';
import { round2, sum, today, addDays, money, fmtDate, esc } from './util.js';

export const LOY_DEFAULT = { on: false, pct: 5, days: 90, products: false, maxPct: 100 };
export const GIFT_DEFAULT = { on: false, values: [50, 100, 150, 200], days: 180, online: true, custom: true, min: 30, max: 1000 };

export const loyCfg = () => ({ ...LOY_DEFAULT, ...(S.salon.loyalty || {}) });
export const giftCfg = () => ({ ...GIFT_DEFAULT, ...(S.salon.gift || {}) });
export const loyOn = () => app.has('fidelidade') && !!loyCfg().on;
export const giftOn = () => app.has('vales') && !!giftCfg().on;

export const LID = { earn: (apptId) => `cb_${apptId}_g`, use: (apptId) => `cb_${apptId}_u`, gift: (apptId) => `gu_${apptId}` };

/**
 * Saldo de cashback (FIFO): cada ganho vira um "lote" com validade; o uso consome os lotes mais
 * antigos ainda válidos na data do uso. Retorna saldo hoje, o que vence primeiro e o extrato.
 */
export function cashbackOf(clientId, entries = S.loyalty, on = today()) {
  const list = (entries || []).filter((e) => e.clientId === clientId).sort((a, b) => (a.at || 0) - (b.at || 0));
  const lots = [];
  for (const e of list) {
    if (e.kind === 'ganho' || e.kind === 'ajuste') lots.push({ left: round2(e.amount), exp: e.exp || '9999-12-31', at: e.at });
    else if (e.kind === 'uso') {
      let need = round2(e.amount); const day = e.date || on;
      for (const l of lots) { if (need <= 0) break; if (l.exp < day || l.left <= 0) continue; const t = Math.min(l.left, need); l.left = round2(l.left - t); need = round2(need - t); }
    }
  }
  const valid = lots.filter((l) => l.left > 0 && l.exp >= on).sort((a, b) => a.exp.localeCompare(b.exp));
  const balance = round2(sum(valid, (l) => l.left));
  const expired = round2(sum(lots.filter((l) => l.left > 0 && l.exp < on), (l) => l.left));
  return { balance, next: valid[0] || null, expired, list };
}

/** Quanto ela ganha neste atendimento. base = serviço pago (sem a parte paga com cashback). */
export function earnFor({ svcNet, prod = 0, cbUsed = 0, pkg = false, courtesy = false }) {
  if (!loyOn() || pkg || courtesy) return 0;
  const c = loyCfg();
  const base = Math.max(0, round2(svcNet + (c.products ? prod : 0) - cbUsed));
  return round2(base * (Number(c.pct) || 0) / 100);
}
/** Máximo de cashback usável numa conta de valor `bill`. */
export function maxUse(balance, bill) {
  const c = loyCfg();
  return round2(Math.max(0, Math.min(balance, bill * Math.min(100, Number(c.maxPct) || 100) / 100)));
}

export function earnOp(a, amount, { by, now = Date.now() } = {}) {
  const c = loyCfg();
  return { op: 'set', path: 'loyalty', id: LID.earn(a.id), data: { clientId: a.clientId, clientName: a.clientName, kind: 'ganho', amount, apptId: a.id, date: today(), exp: addDays(today(), Number(c.days) || 90), at: now, by: by || null } };
}
export function useOp(a, amount, { by, now = Date.now() } = {}) {
  return { op: 'set', path: 'loyalty', id: LID.use(a.id), data: { clientId: a.clientId, clientName: a.clientName, kind: 'uso', amount, apptId: a.id, date: today(), at: now, by: by || null } };
}

// ---------------------------------------------------------------------------- vale-presente
const ALPH = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export function giftCode() { let s = ''; const r = crypto.getRandomValues(new Uint8Array(8)); for (const b of r) s += ALPH[b % ALPH.length]; return s; }
export const fmtCode = (c) => String(c || '').replace(/(.{4})(?=.)/g, '$1-');
export const cleanCode = (c) => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
export const GIFT_STATUS = { aguardando: { label: 'Aguardando pagamento', cls: 'warn' }, ativo: { label: 'Ativo', cls: 'ok' }, usado: { label: 'Usado', cls: '' }, vencido: { label: 'Vencido', cls: 'err' }, cancelado: { label: 'Cancelado', cls: 'err' } };
export function giftState(g, on = today()) {
  if (!g) return 'cancelado';
  if (g.status === 'cancelado' || g.status === 'aguardando') return g.status;
  if (round2(g.balance) <= 0) return 'usado';
  if (g.expiresAt && g.expiresAt < on) return 'vencido';
  return 'ativo';
}
/** Busca um vale pelo código (no carregado ou no banco). */
export async function findGift(code) {
  const id = cleanCode(code);
  if (id.length < 6) return null;
  return S.gifts?.find((g) => g.id === id) || await S.db.get('giftCards', id).catch(() => null);
}
export function giftUseOps(a, g, amount, { by, now = Date.now() } = {}) {
  return [
    { op: 'update', path: 'giftCards', id: g.id, data: { balance: S.db.INC(-amount), updatedAt: now } },
    { op: 'set', path: 'giftUses', id: LID.gift(a.id), data: { giftId: g.id, apptId: a.id, clientId: a.clientId || null, clientName: a.clientName, amount, date: today(), at: now, by: by || null } },
  ];
}
/** Ao desfazer uma finalização: apaga ganho/uso de cashback e devolve o saldo do vale. */
export function undoCreditOps(a) {
  const ops = [];
  const co = a.checkout || {};
  if (co.cashbackEarned || co.cashbackUsed) ops.push({ op: 'delete', path: 'loyalty', id: LID.earn(a.id) }, { op: 'delete', path: 'loyalty', id: LID.use(a.id) });
  if (co.gift?.amount) ops.push({ op: 'update', path: 'giftCards', id: co.gift.id, data: { balance: S.db.INC(co.gift.amount), updatedAt: Date.now() } }, { op: 'delete', path: 'giftUses', id: LID.gift(a.id) });
  return ops;
}
export function giftText(g, salon = S.salon) {
  const link = `${location.origin}${location.pathname.replace(/[^/]*$/, '')}agendar.html#vale=${g.id}`;
  return `🎁 *Vale-presente ${salon.name || ''}*\n${g.toName ? `Para: ${g.toName}\n` : ''}${g.fromName ? `De: ${g.fromName}\n` : ''}Valor: *${money(g.value)}*\nCódigo: *${fmtCode(g.id)}*${g.expiresAt ? `\nVálido até ${fmtDate(g.expiresAt)}` : ''}${g.message ? `\n\n“${g.message}”` : ''}\n\nPara usar, agende pelo link e mostre o código no salão:\n${link}`;
}
export function cashbackLine(c) {
  if (!loyOn() || !c) return '';
  const cb = cashbackOf(c.id);
  if (!cb.balance) return '';
  return `${money(cb.balance)} de cashback${cb.next ? ` (vence ${esc(fmtDate(cb.next.exp, { short: true }))})` : ''}`;
}
