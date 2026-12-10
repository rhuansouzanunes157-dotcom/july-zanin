// Caixa do dia: cada pessoa que recebe tem o seu caixa (abre com troco, faz sangria/suprimento,
// entrega dinheiro à July e fecha informando o que tem em mãos). A admin confere cada caixa e só
// depois fecha o dia; dia fechado não aceita lançamento novo (reabrir só pela admin, com motivo).
import { S } from './app.js';
import { today, round2, sum, PAY_METHODS, money } from './util.js';

export const METHODS = Object.keys(PAY_METHODS); // pix, dinheiro, debito, credito, outro
export const MOVE_KINDS = { sangria: 'Sangria (retirada)', suprimento: 'Suprimento (reforço de troco)', entrega: 'Entrega de dinheiro à admin' };
const NOT_IN_HAND = new Set(['Sinal', 'Taxas de cartão']); // sinal cai na conta do salão; taxa não é dinheiro na mão

export const cashId = (date, uid) => `${date}_${uid}`;
export const dayOf = (f) => f.date; // recebimentos são lançados com a data do pagamento
const SYSTEM = new Set(['auto', 'robo', 'robot', 'system', 'mp']);
export const whoOf = (f) => { const w = f.paidBy || f.by || null; return w && !SYSTEM.has(w) && !String(w).startsWith('robo') ? w : null; };
export const dayDoc = (date) => S.cashDays.find((d) => d.id === date);
export const dayClosed = (date) => !!dayDoc(date)?.closed;
export const myCash = (date) => S.cash.find((c) => c.id === cashId(date, S.user?.uid));

/** Lançamentos pagos de uma pessoa num dia (o que passou pela mão dela). */
export function entriesOf(uid, date, fin = S.finance) {
  // entradas em qualquer forma; saídas só as pagas em dinheiro da gaveta
  return fin.filter((f) => f.status === 'pago' && whoOf(f) === uid && dayOf(f) === date && !NOT_IN_HAND.has(f.category) && (f.type === 'in' || f.method === 'dinheiro'));
}

/** Esperado por forma de pagamento. Dinheiro = troco inicial + entradas − saídas em dinheiro ± movimentos. */
export function expectedOf(uid, date, { cash, moves = S.cashMoves, fin } = {}) {
  const c = cash || S.cash.find((x) => x.id === cashId(date, uid));
  const list = entriesOf(uid, date, fin);
  const exp = Object.fromEntries(METHODS.map((k) => [k, 0]));
  for (const f of list) exp[f.method in exp ? f.method : 'outro'] += (f.type === 'out' ? -1 : 1) * (Number(f.amount) || 0);
  const mv = moves.filter((m) => m.cashId === cashId(date, uid));
  const supr = sum(mv.filter((m) => m.kind === 'suprimento'), (m) => m.amount);
  const out = sum(mv.filter((m) => m.kind !== 'suprimento'), (m) => m.amount);
  exp.dinheiro += (Number(c?.opening) || 0) + supr - out;
  for (const k of METHODS) exp[k] = round2(exp[k]);
  return { exp, list, moves: mv, opening: Number(c?.opening) || 0, supr: round2(supr), sangria: round2(sum(mv.filter((m) => m.kind === 'sangria'), (m) => m.amount)), entrega: round2(sum(mv.filter((m) => m.kind === 'entrega'), (m) => m.amount)) };
}

export function diffOf(exp, counted) {
  const d = {};
  for (const k of METHODS) d[k] = round2((Number(counted?.[k]) || 0) - (exp[k] || 0));
  d.total = round2(sum(METHODS, (k) => d[k]));
  return d;
}

/** Quem mexeu em dinheiro num dia (tem caixa aberto ou lançou algo). */
export function peopleOf(date) {
  const ids = new Set(S.cash.filter((c) => c.date === date).map((c) => c.uid));
  for (const f of S.finance) if (f.status === 'pago' && dayOf(f) === date && !NOT_IN_HAND.has(f.category) && whoOf(f) && (f.type === 'in' || f.method === 'dinheiro')) ids.add(whoOf(f));
  return [...ids];
}
export function personName(uid) {
  const u = S.users.find((x) => x.id === uid); const c = S.cash.find((x) => x.uid === uid);
  return u?.name || c?.name || (uid === S.user?.uid ? (S.me?.name || 'Você') : 'Equipe');
}

/** Garante o caixa de hoje aberto (com troco 0) antes de receber. Retorna erro em texto se não puder lançar. */
export async function ensureOpen(date = today()) {
  if (dayClosed(date)) return 'O caixa deste dia já foi fechado pela administração. Peça para reabrir o dia.';
  const c = myCash(date);
  if (c && c.status !== 'aberto') return 'Seu caixa de hoje já foi fechado. Reabra em Caixa do dia para lançar.';
  if (!c) {
    const id = cashId(date, S.user.uid);
    await S.db.createIfMissing('cash', id, { date, uid: S.user.uid, name: S.me?.name || '', proId: S.myPro || null, opening: 0, status: 'aberto', openedAt: Date.now() }).catch(() => false);
  }
  return null;
}

export const fmtDiff = (v) => (Math.abs(v) < 0.01 ? '<span class="ok-t">confere</span>' : v > 0 ? `<span class="warn-t">sobra ${money(v)}</span>` : `<span class="err-t">falta ${money(-v)}</span>`);
