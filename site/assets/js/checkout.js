// Recebimento (padrão dos apps de salão): várias formas no mesmo pagamento, crédito parcelado,
// troco do dinheiro, gorjeta, desconto em R$ ou %, cortesia, taxa da maquininha e recibo.
import { S } from './app.js';
import { esc, money, parseMoney, round2, sum, PAY_METHODS, phoneFmt, waLink, firstName, fmtDate, today } from './util.js';
import { icon } from './ui.js';

export const DISCOUNT_REASONS = ['Cliente fiel', 'Promoção', 'Aniversário', 'Ajuste de preço', 'Retoque / refação', 'Indicação', 'Outro'];
export const COURTESY_REASONS = ['Cortesia da casa', 'Refação (sem custo)', 'Parceria / permuta', 'Funcionária', 'Teste de serviço', 'Outro'];

/** Taxa (%) de cada forma; crédito parcelado tem taxa própria. Configura em Configurações → Pagamentos. */
export function feePct(method, installments = 1) {
  const cfg = S.salon?.payFees || {};
  if (method === 'credito' && installments > 1) return Number(cfg.creditoParc ?? cfg.credito ?? 0) || 0;
  return Number(cfg[method] ?? 0) || 0;
}
export const feeOf = (line) => round2((Number(line.amount) || 0) * feePct(line.method, line.installments) / 100);
export const canDiscount = () => S.isAdmin || !S.salon?.discountNeedsAdmin || !!S.perms?.finance;

/**
 * Editor de formas de pagamento. Desenha em `box`, chama onChange(lines) a cada mudança.
 * get(): linhas [{method, amount, installments, received}] e o total pago.
 */
export function paymentEditor(box, { due = 0, onChange } = {}) {
  let lines = [{ method: 'pix', amount: due, installments: 1, received: '' }];
  let auto = true; // 1 forma só: acompanha o total
  const draw = () => {
    const paid = round2(sum(lines, (l) => Number(l.amount) || 0));
    const left = round2(due - paid);
    box.innerHTML = `<div class="pay-lines">${lines.map((l, i) => `<div class="pay-line" data-i="${i}">
        <div class="pl-methods" role="radiogroup">${Object.entries(PAY_METHODS).map(([k, v]) => `<button type="button" class="pm ${l.method === k ? 'on' : ''}" data-m="${k}" aria-pressed="${l.method === k}">${icon(k === 'pix' ? 'pix' : k === 'dinheiro' ? 'cash' : k === 'outro' ? 'more' : 'card', 16)}<span>${v}</span></button>`).join('')}</div>
        <div class="pl-row">
          <label class="field"><span>Valor${lines.length > 1 ? ` (${i + 1}ª forma)` : ''}</span><input data-a inputmode="decimal" value="${String(round2(l.amount || 0)).replace('.', ',')}"></label>
          ${l.method === 'credito' ? `<label class="field"><span>Parcelas</span><select data-n>${Array.from({ length: 12 }, (_, k) => `<option value="${k + 1}" ${Number(l.installments) === k + 1 ? 'selected' : ''}>${k ? `${k + 1}x de ${money((Number(l.amount) || 0) / (k + 1))}` : 'À vista'}</option>`).join('')}</select></label>` : ''}
          ${l.method === 'dinheiro' ? `<label class="field"><span>Recebido em dinheiro</span><input data-r inputmode="decimal" value="${l.received ? String(l.received).replace('.', ',') : ''}" placeholder="${money(l.amount || 0)}"></label>` : ''}
          ${lines.length > 1 ? `<button type="button" class="icon-btn sm pl-rm" data-rm aria-label="Tirar esta forma">${icon('x', 16)}</button>` : ''}
        </div>
        <div class="pl-info small muted">${[feePct(l.method, l.installments) ? `Taxa ${String(feePct(l.method, l.installments)).replace('.', ',')}%: ${money(feeOf(l))} · entra ${money((Number(l.amount) || 0) - feeOf(l))}` : '', l.method === 'dinheiro' && parseMoney(l.received) > (Number(l.amount) || 0) ? `<b class="troco">Troco: ${money(parseMoney(l.received) - (Number(l.amount) || 0))}</b>` : ''].filter(Boolean).join(' · ')}</div>
      </div>`).join('')}</div>
      <div class="pay-foot">${Math.abs(left) > 0.009 ? `<span class="${left > 0 ? 'pf-left' : 'pf-over'}">${left > 0 ? `Falta ${money(left)}` : `Passou ${money(-left)}`}</span>` : `<span class="pf-ok">${icon('check', 14)} Valor fechado</span>`}
        ${lines.length < 4 ? `<button type="button" class="btn btn-ghost btn-sm" data-add>${icon('plus', 14)} Dividir em outra forma</button>` : ''}</div>`;
    box.querySelectorAll('.pay-line').forEach((row) => {
      const i = Number(row.dataset.i); const l = lines[i];
      row.querySelectorAll('[data-m]').forEach((b) => b.onclick = () => { l.method = b.dataset.m; if (l.method !== 'credito') l.installments = 1; draw(); onChange?.(); });
      const a = row.querySelector('[data-a]'); a.oninput = () => { l.amount = parseMoney(a.value); auto = false; refresh(row, l); onChange?.(); };
      a.onblur = () => draw();
      row.querySelector('[data-n]')?.addEventListener('change', (e) => { l.installments = Number(e.target.value) || 1; draw(); onChange?.(); });
      const r = row.querySelector('[data-r]'); if (r) { r.oninput = () => { l.received = parseMoney(r.value); refresh(row, l); }; }
      row.querySelector('[data-rm]')?.addEventListener('click', () => { lines.splice(i, 1); if (lines.length === 1) { auto = true; lines[0].amount = due; } draw(); onChange?.(); });
    });
    box.querySelector('[data-add]')?.addEventListener('click', () => {
      const paid2 = round2(sum(lines, (l) => Number(l.amount) || 0));
      if (lines.length === 1 && paid2 >= due) { lines[0].amount = round2(due / 2); }
      const rest = round2(due - sum(lines, (l) => Number(l.amount) || 0));
      lines.push({ method: lines.some((l) => l.method === 'dinheiro') ? 'credito' : 'dinheiro', amount: Math.max(0, rest), installments: 1, received: '' });
      auto = false; draw(); onChange?.();
    });
  };
  const refresh = (row, l) => {
    const info = row.querySelector('.pl-info');
    info.innerHTML = [feePct(l.method, l.installments) ? `Taxa ${String(feePct(l.method, l.installments)).replace('.', ',')}%: ${money(feeOf(l))} · entra ${money((Number(l.amount) || 0) - feeOf(l))}` : '', l.method === 'dinheiro' && parseMoney(l.received) > (Number(l.amount) || 0) ? `<b class="troco">Troco: ${money(parseMoney(l.received) - (Number(l.amount) || 0))}</b>` : ''].filter(Boolean).join(' · ');
    const paid = round2(sum(lines, (x) => Number(x.amount) || 0)); const left = round2(due - paid);
    const f = box.querySelector('.pay-foot > span'); if (f) { f.className = Math.abs(left) > 0.009 ? (left > 0 ? 'pf-left' : 'pf-over') : 'pf-ok'; f.innerHTML = Math.abs(left) > 0.009 ? (left > 0 ? `Falta ${money(left)}` : `Passou ${money(-left)}`) : `${icon('check', 14)} Valor fechado`; }
  };
  draw();
  return {
    setDue(v) { const nv = round2(Math.max(0, v)); if (nv === due) return; due = nv; if (auto) lines = [{ ...lines[0], amount: due }]; draw(); },
    get() {
      const clean = lines.filter((l) => (Number(l.amount) || 0) > 0).map((l) => ({ method: l.method, amount: round2(l.amount), installments: l.method === 'credito' ? Number(l.installments) || 1 : 1, fee: feeOf(l), ...(l.method === 'dinheiro' && parseMoney(l.received) > l.amount ? { received: round2(parseMoney(l.received)), change: round2(parseMoney(l.received) - l.amount) } : {}) }));
      return { lines: clean, paid: round2(sum(clean, (l) => l.amount)), fee: round2(sum(clean, (l) => l.fee)) };
    },
    get due() { return due; },
  };
}

/**
 * Divide o valor recebido entre as categorias (serviço, produto, gorjeta) e as formas.
 * Devolve [{part, method, amount, installments}] — cada uma vira um lançamento no caixa.
 */
export function allocate(parts, lines) {
  const out = []; const queue = lines.map((l) => ({ ...l, left: round2(l.amount) }));
  for (const [part, value] of parts) {
    let need = round2(value);
    for (const l of queue) {
      if (need <= 0.0001) break;
      const take = round2(Math.min(need, l.left)); if (take <= 0) continue;
      out.push({ part, method: l.method, amount: take, installments: l.installments || 1 });
      l.left = round2(l.left - take); need = round2(need - take);
    }
  }
  return out;
}

export const methodsText = (lines) => lines.map((l) => `${PAY_METHODS[l.method] || l.method}${l.installments > 1 ? ` ${l.installments}x` : ''} ${money(l.amount)}`).join(' + ');

/** Recibo pronto para mandar no WhatsApp da cliente. */
export function receiptText({ clientName, date, items = [], products = [], discount = 0, tip = 0, deposit = 0, total = 0, lines = [], courtesy = null, cashback = 0, gift = 0, earned = 0, balance = 0 }) {
  const L = [`*${S.salon?.name || 'Salão'}* · Recibo`, `${fmtDate(date || today())}`, ''];
  for (const it of items) L.push(`• ${it.name}${it.pro ? ` (${firstName(it.pro)})` : ''}: ${money(it.value)}`);
  for (const p of products) L.push(`• ${p.name} x${p.qty}: ${money(p.price * p.qty)}`);
  if (discount) L.push(`Desconto: − ${money(discount)}`);
  if (courtesy) L.push(`Cortesia: ${courtesy}`);
  if (tip) L.push(`Gorjeta: ${money(tip)}`);
  if (deposit) L.push(`Sinal já pago: − ${money(deposit)}`);
  if (cashback) L.push(`Cashback usado: − ${money(cashback)}`);
  if (gift) L.push(`Vale-presente: − ${money(gift)}`);
  L.push('', `*Total pago: ${money(total)}*`);
  if (lines.length) L.push(methodsText(lines));
  if (earned) L.push('', `🎁 Você ganhou *${money(earned)}* de cashback para a próxima visita${balance ? ` (saldo ${money(balance)})` : ''}.`);
  L.push('', `Obrigada, ${firstName(clientName)}! 💕`);
  return L.join('\n');
}
export const receiptLink = (phone, text) => (phone ? waLink(phone, text) : null);
export { phoneFmt, esc };
