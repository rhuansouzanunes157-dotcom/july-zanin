// Contas a pagar e a receber: vencimentos, contas fixas (recorrentes), parcelas e previsão de caixa.
// Contas fixas viram lançamentos "pendentes" com id determinístico (bl_<conta>_<AAAAMM>), então
// nunca duplicam, mesmo com vários aparelhos abertos.
import { S } from './app.js';
import { round2, sum, today, addDays, addMonths, monthStart, monthEnd, parseYmd, ymd, daysBetween, ACTIVE_STATUSES } from './util.js';
import { depositHeld } from './ledger.js';

export const BILL_FID = (billId, month) => `bl_${billId}_${month.slice(0, 7).replace('-', '')}`;
const lastDay = (ms) => Number(monthEnd(ms).slice(8, 10));
/** Data de vencimento de uma conta fixa num mês (dia 31 em fevereiro vira o último dia). */
export function billDueDate(bill, month) {
  const ms = monthStart(month);
  const d = Math.min(Math.max(1, Number(bill.day) || 1), lastDay(ms));
  return `${ms.slice(0, 8)}${String(d).padStart(2, '0')}`;
}
export function billActiveIn(bill, month) {
  const m = monthStart(month).slice(0, 7);
  if (bill.active === false) return false;
  if (bill.startMonth && m < bill.startMonth.slice(0, 7)) return false;
  if (bill.endMonth && m > bill.endMonth.slice(0, 7)) return false;
  if ((bill.skip || []).includes(m)) return false;
  return true;
}
export function billEntry(bill, month, now = Date.now()) {
  return {
    type: bill.type || 'out', description: bill.description, amount: round2(bill.amount), date: billDueDate(bill, month),
    category: bill.category || 'Outros', supplier: bill.supplier || '', method: bill.method || 'pix', status: 'pendente',
    billId: bill.id, billMonth: monthStart(month).slice(0, 7), createdAt: now, by: 'auto',
  };
}

let running = false;
/** Gera os lançamentos das contas fixas do mês atual e do próximo (idempotente). */
export async function ensureBills({ months = 2, now = Date.now() } = {}) {
  if (running || !S.bills?.length) return 0;
  running = true;
  let created = 0;
  try {
    const known = new Set([...S.finance, ...(S.financePending || [])].map((f) => f.id));
    for (const bill of S.bills) {
      for (let i = 0; i < months; i++) {
        const ms = addMonths(monthStart(today()), i);
        if (!billActiveIn(bill, ms)) continue;
        const id = BILL_FID(bill.id, ms);
        if (known.has(id)) continue;
        if (await S.db.createIfMissing('finance', id, billEntry(bill, ms, now))) created++;
        known.add(id);
      }
    }
  } finally { running = false; }
  return created;
}

/** Todas as pendências conhecidas (do período carregado + antigas ainda em aberto), sem repetir. */
export function pendingAll(type) {
  const map = new Map();
  [...(S.financePending || []), ...S.finance].forEach((f) => { if (f.status === 'pendente' && (!type || f.type === type)) map.set(f.id, f); });
  return [...map.values()];
}
export function dueInfo(f, t = today()) {
  const d = daysBetween(t, f.date);
  if (d < 0) return { k: 'late', days: -d, label: -d === 1 ? 'venceu ontem' : `atrasada há ${-d} dias` };
  if (d === 0) return { k: 'today', days: 0, label: 'vence hoje' };
  if (d === 1) return { k: 'soon', days: 1, label: 'vence amanhã' };
  if (d <= 7) return { k: 'soon', days: d, label: `vence em ${d} dias` };
  return { k: 'later', days: d, label: '' };
}
/** Resumo para alertas: atrasadas e vencendo em até 3 dias (a pagar e a receber). */
export function dueSummary(t = today()) {
  const out = pendingAll('out'), inc = pendingAll('in');
  const late = (l) => l.filter((f) => f.date < t);
  const soon = (l) => l.filter((f) => f.date >= t && f.date <= addDays(t, 3));
  return {
    payLate: late(out), paySoon: soon(out), recLate: late(inc), recSoon: soon(inc),
    payLateSum: round2(sum(late(out), (f) => f.amount)), paySoonSum: round2(sum(soon(out), (f) => f.amount)),
    recLateSum: round2(sum(late(inc), (f) => f.amount)),
  };
}

/** Lançamentos de parcelas: valor dividido com centavos acertados na última. */
export function installments({ total, n, firstDate, description }) {
  n = Math.max(1, Math.min(48, Math.round(n) || 1));
  const each = Math.floor((round2(total) / n) * 100) / 100;
  const list = [];
  for (let i = 0; i < n; i++) {
    const d = parseYmd(firstDate); const day = d.getDate();
    d.setDate(1); d.setMonth(d.getMonth() + i);
    const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    d.setDate(Math.min(day, last));
    const amount = i === n - 1 ? round2(total - each * (n - 1)) : each;
    list.push({ date: ymd(d), amount, description: n > 1 ? `${description} (${i + 1}/${n})` : description, part: i + 1, parts: n });
  }
  return list;
}

/** Previsão de caixa: o que deve entrar e sair nos próximos meses. */
export function forecast({ months = 3, t = today() } = {}) {
  const rows = [];
  const pIn = pendingAll('in'), pOut = pendingAll('out');
  const appts = S.appts.filter((a) => a.date >= t && ['agendado', 'confirmado'].includes(a.status) && !a.checkout && !a.packageId);
  // referência: média do que entrou (pago) nos 3 meses completos anteriores
  const hist = [1, 2, 3].map((k) => { const ms = addMonths(monthStart(t), -k), me = monthEnd(ms); return sum(S.finance.filter((f) => f.type === 'in' && f.status !== 'pendente' && f.date >= ms && f.date <= me), (f) => f.amount); });
  const known = hist.filter((v) => v > 0);
  const avgIn = known.length ? round2(sum(known) / known.length) : 0;
  for (let i = 0; i < months; i++) {
    const ms = addMonths(monthStart(t), i), me = monthEnd(ms);
    const inRange = (d) => d >= ms && d <= me;
    const lateIn = i === 0 ? pIn.filter((f) => f.date < ms) : [];
    const lateOut = i === 0 ? pOut.filter((f) => f.date < ms) : [];
    const rec = round2(sum(pIn.filter((f) => inRange(f.date)).concat(lateIn), (f) => f.amount));
    const agenda = round2(sum(appts.filter((a) => inRange(a.date)), (a) => Math.max(0, (Number(a.price) || 0) - depositHeld(a))));
    const pay = round2(sum(pOut.filter((f) => inRange(f.date)).concat(lateOut), (f) => f.amount));
    // contas fixas ainda não geradas para o mês
    const ids = new Set([...pOut, ...pIn, ...S.finance].map((f) => f.id));
    const fixed = (S.bills || []).filter((b) => billActiveIn(b, ms) && !ids.has(BILL_FID(b.id, ms)));
    const fixOut = round2(sum(fixed.filter((b) => (b.type || 'out') === 'out'), (b) => b.amount));
    const fixIn = round2(sum(fixed.filter((b) => b.type === 'in'), (b) => b.amount));
    const realized = i === 0 ? S.finance.filter((f) => f.status !== 'pendente' && inRange(f.date)) : [];
    const doneIn = round2(sum(realized.filter((f) => f.type === 'in'), (f) => f.amount));
    const doneOut = round2(sum(realized.filter((f) => f.type === 'out'), (f) => f.amount));
    const totalIn = round2(rec + agenda + fixIn), totalOut = round2(pay + fixOut);
    rows.push({ avgIn, month: ms, rec, agenda, fixIn, pay, fixOut, totalIn, totalOut, result: round2(totalIn - totalOut), doneIn, doneOut, closing: round2(doneIn - doneOut + totalIn - totalOut) });
  }
  return rows;
}
