import { S } from '../app.js';
import { esc, money, parseMoney, sortBy, today, fmtDate, monthStart, monthEnd, addMonths, monthLabel, sum, groupBy, PAY_METHODS, toCSV, downloadFile, pct, phoneFmt } from '../util.js';
import { icon, empty, modal, toast, busy, confirmDialog, formData } from '../ui.js';
import { EXPENSE_CATEGORIES, INCOME_CATEGORIES } from '../defaults.js';
import { friendlyError } from '../data.js';

const st = { month: monthStart(today()), tab: 'resumo', type: 'todos', cache: {} };

function monthData(app, ms) {
  const me = monthEnd(ms);
  if (ms >= S.since) return S.finance.filter((f) => f.date >= ms && f.date <= me);
  if (st.cache[ms]) return st.cache[ms];
  st.cache[ms] = null;
  S.db.list('finance', { where: [['date', '>=', ms], ['date', '<=', me]] }).then((l) => { st.cache[ms] = l; app.refresh(); }).catch(() => { st.cache[ms] = []; app.refresh(); });
  return null;
}

export default {
  id: 'financeiro', title: 'Financeiro', short: 'Caixa', icon: 'wallet',
  perm: (app) => app.can('finance'),
  actions: () => `<button class="btn btn-ghost hide-m" id="fi-csv">${icon('download')} Exportar</button><button class="btn btn-soft" id="fi-out">− Despesa</button><button class="btn btn-primary" id="fi-in">+ Receita</button>`,
  bindActions(el, app) {
    el.querySelector('#fi-in').onclick = () => openEntry({ type: 'in' });
    el.querySelector('#fi-out').onclick = () => openEntry({ type: 'out' });
    el.querySelector('#fi-csv').onclick = () => {
      const list = monthData(app, st.month) || [];
      const rows = [['Data', 'Tipo', 'Categoria', 'Descrição', 'Forma', 'Situação', 'Valor']];
      sortBy(list, 'date').forEach((f) => rows.push([fmtDate(f.date), f.type === 'in' ? 'Receita' : 'Despesa', f.category, f.description, PAY_METHODS[f.method] || '', f.status, (f.type === 'in' ? 1 : -1) * f.amount]));
      downloadFile(`financeiro-${st.month.slice(0, 7)}.csv`, toCSV(rows.map((r) => r.map((v) => typeof v === 'number' ? v.toFixed(2).replace('.', ',') : v))), 'text/csv;charset=utf-8');
    };
  },
  render(el, app, { params }) {
    if (params.tab && !st._p) { st.tab = params.tab; st._p = 1; }
    const list = monthData(app, st.month);
    const prev = monthData(app, addMonths(st.month, -1));
    const head = `
      <div class="ag-toolbar">
        <div class="ag-date"><button class="icon-btn sm" data-m="-1">${icon('chevL')}</button><span class="lbl" style="cursor:default">${monthLabel(st.month)}</span><button class="icon-btn sm" data-m="1">${icon('chevR')}</button></div>
        ${st.month !== monthStart(today()) ? '<button class="btn btn-ghost btn-sm" data-cur>Mês atual</button>' : ''}
      </div>
      <div class="tabs">${[['resumo', 'Resumo'], ['lancamentos', 'Lançamentos'], ['receber', 'A receber'], ['pagar', 'A pagar']].map(([k, v]) => `<button data-tab="${k}" class="${st.tab === k ? 'on' : ''}">${v}</button>`).join('')}</div>`;
    let body = '';
    if (!list) body = '<div class="center" style="padding:40px"><div class="spinner" style="margin:auto"></div></div>';
    else if (st.tab === 'resumo') body = resumo(list, prev || []);
    else if (st.tab === 'lancamentos') body = lancamentos(list);
    else body = pendentes(st.tab === 'receber' ? 'in' : 'out');
    el.innerHTML = head + body;
    el.querySelectorAll('[data-m]').forEach((b) => b.onclick = () => { st.month = addMonths(st.month, Number(b.dataset.m)); app.refresh(); });
    el.querySelector('[data-cur]')?.addEventListener('click', () => { st.month = monthStart(today()); app.refresh(); });
    el.querySelectorAll('[data-tab]').forEach((b) => b.onclick = () => { st.tab = b.dataset.tab; app.refresh(); });
    el.querySelectorAll('[data-type]').forEach((b) => b.onclick = () => { st.type = b.dataset.type; app.refresh(); });
    el.querySelectorAll('[data-f]').forEach((r) => r.onclick = () => { const f = (list || []).concat(S.finance).find((x) => x.id === r.dataset.f); if (f) openEntry(f); });
    el.querySelectorAll('[data-pay]').forEach((b) => b.onclick = (e) => { e.stopPropagation(); markPaid(S.finance.find((x) => x.id === b.dataset.pay)); });
  },
};

function resumo(list, prev) {
  const paid = list.filter((f) => f.status !== 'pendente');
  const inc = sum(paid.filter((f) => f.type === 'in'), (f) => f.amount);
  const out = sum(paid.filter((f) => f.type === 'out'), (f) => f.amount);
  const pIn = sum(prev.filter((f) => f.type === 'in' && f.status !== 'pendente'), (f) => f.amount);
  const pOut = sum(prev.filter((f) => f.type === 'out' && f.status !== 'pendente'), (f) => f.amount);
  const toRec = sum(list.filter((f) => f.type === 'in' && f.status === 'pendente'), (f) => f.amount);
  const toPay = sum(list.filter((f) => f.type === 'out' && f.status === 'pendente'), (f) => f.amount);
  const cmp = (a, b) => b ? `<span class="${a >= b ? 'trend-up' : 'trend-down'}">${a >= b ? '▲' : '▼'} ${pct(Math.abs((a - b) / b) * 100)}</span> vs. mês anterior` : 'sem base anterior';
  const byMethod = groupBy(paid.filter((f) => f.type === 'in'), (f) => f.method || 'outro');
  const byCatOut = groupBy(paid.filter((f) => f.type === 'out'), (f) => f.category || 'Outros');
  const byCatIn = groupBy(paid.filter((f) => f.type === 'in'), (f) => f.category || 'Outros');
  const bars = (map, total, color) => [...map].map(([k, v]) => [k, sum(v, (f) => f.amount)]).sort((a, b) => b[1] - a[1]).map(([k, v]) => `<div class="hbar-row"><span class="ellipsis">${esc(PAY_METHODS[k] || k)}</span><div class="hbar-track"><div class="hbar-fill" style="width:${total ? (v / total) * 100 : 0}%;--c:${color}"></div></div><span class="right small"><b>${money(v)}</b></span></div>`).join('') || '<p class="small muted">Sem lançamentos.</p>';
  return `
    <div class="kpis">
      <div class="card kpi"><span class="k-label">${icon('trend')} Receitas</span><span class="k-val money-in">${money(inc)}</span><span class="k-sub">${cmp(inc, pIn)}</span></div>
      <div class="card kpi"><span class="k-label">${icon('wallet')} Despesas</span><span class="k-val money-out">${money(out)}</span><span class="k-sub">${cmp(out, pOut)}</span></div>
      <div class="card kpi"><span class="k-label">${icon('dollar')} Lucro</span><span class="k-val" style="color:${inc - out >= 0 ? 'var(--ok)' : 'var(--err)'}">${money(inc - out)}</span><span class="k-sub">margem ${inc ? pct(((inc - out) / inc) * 100) : '—'}</span></div>
      <div class="card kpi"><span class="k-label">${icon('clock')} Pendências do mês</span><span class="k-val">${money(toRec)}</span><span class="k-sub">a receber · ${money(toPay)} a pagar</span></div>
    </div>
    <div class="dash-grid">
      <div class="card"><div class="card-h"><h3>Receitas por forma de pagamento</h3></div><div class="card-b"><div class="hbar">${bars(byMethod, inc, 'var(--ok)')}</div></div></div>
      <div class="card"><div class="card-h"><h3>Receitas por tipo</h3></div><div class="card-b"><div class="hbar">${bars(byCatIn, inc, 'var(--primary)')}</div></div></div>
      <div class="card"><div class="card-h"><h3>Despesas por categoria</h3></div><div class="card-b"><div class="hbar">${bars(byCatOut, out, 'var(--err)')}</div></div></div>
    </div>`;
}

function lancamentos(list) {
  const l = sortBy(list.filter((f) => st.type === 'todos' || f.type === st.type), '-date', '-createdAt');
  return `<div class="chips mb">${[['todos', 'Todos'], ['in', 'Receitas'], ['out', 'Despesas']].map(([k, v]) => `<button class="chip ${st.type === k ? 'on' : ''}" data-type="${k}">${v}</button>`).join('')}</div>
    <div class="card">${l.length ? `<div class="table-wrap"><table class="tbl"><thead><tr><th>Data</th><th>Descrição</th><th>Categoria</th><th>Forma</th><th class="num">Valor</th></tr></thead><tbody>
      ${l.map((f) => `<tr class="click" data-f="${f.id}"><td class="nowrap">${fmtDate(f.date, { short: true })}</td><td>${esc(f.description)} ${f.status === 'pendente' ? '<span class="badge warn">pendente</span>' : ''} ${f.apptId ? `<span class="tiny muted">${icon('calendar', 12)}</span>` : ''}</td><td class="small">${esc(f.category || '')}</td><td class="small">${PAY_METHODS[f.method] || '—'}</td><td class="num ${f.type === 'in' ? 'money-in' : 'money-out'}"><b>${f.type === 'in' ? '+' : '−'} ${money(f.amount)}</b></td></tr>`).join('')}
    </tbody></table></div>` : empty('Nenhum lançamento neste mês.', 'wallet')}</div>`;
}

function pendentes(type) {
  const l = sortBy(S.finance.filter((f) => f.type === type && f.status === 'pendente'), 'date');
  const total = sum(l, (f) => f.amount);
  let byClient = '';
  if (type === 'in') {
    const g = [...groupBy(l.filter((f) => f.clientName), (f) => f.clientName)].map(([k, v]) => [k, sum(v, (f) => f.amount), v.length]).sort((a, b) => b[1] - a[1]);
    if (g.length) byClient = `<div class="card card-pad mb"><b>Por cliente</b><div class="hbar mt-s">${g.map(([n, v, c]) => `<div class="hbar-row"><span class="ellipsis">${esc(n)}</span><div class="hbar-track"><div class="hbar-fill" style="width:${(v / total) * 100}%;--c:var(--warn)"></div></div><span class="right small"><b>${money(v)}</b> <span class="muted">(${c})</span></span></div>`).join('')}</div></div>`;
  }
  return `<div class="alert ${type === 'in' ? 'warn' : ''} mb">${icon(type === 'in' ? 'wallet' : 'clock')}<div>Total ${type === 'in' ? 'a receber' : 'a pagar'} (todos os meses carregados): <b>${money(total)}</b></div></div>
    ${byClient}
    <div class="card">${l.length ? `<div class="table-wrap"><table class="tbl"><tbody>${l.map((f) => `<tr class="click" data-f="${f.id}"><td class="nowrap">${fmtDate(f.date)}</td><td>${esc(f.description)}</td><td class="num"><b>${money(f.amount)}</b></td><td class="right"><button class="btn btn-ok btn-sm" data-pay="${f.id}">${type === 'in' ? 'Recebido' : 'Pago'}</button></td></tr>`).join('')}</tbody></table></div>` : empty('Nada pendente. 🎉', 'check')}</div>`;
}

async function markPaid(f) {
  if (!f) return;
  try {
    const ops = [{ op: 'update', path: 'finance', id: f.id, data: { status: 'pago', paidAt: Date.now() } }];
    if (f.apptId) ops.push({ op: 'update', path: 'appointments', id: f.apptId, data: { 'checkout.paidStatus': 'pago', 'checkout.paidAt': Date.now() } });
    if (f.packageId) ops.push({ op: 'update', path: 'packages', id: f.packageId, data: { paidStatus: 'pago', paidAt: Date.now() } });
    await S.db.batch(ops); toast('Marcado como pago.');
  } catch (e) { toast(friendlyError(e), 'err'); }
}

export function openEntry(f) {
  const isNew = !f.id;
  const type = f.type;
  const cats = type === 'in' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
  const auto = !!(f.apptId || f.packageId || f.payoutId);
  const m = modal({
    title: `${isNew ? 'Nova' : 'Editar'} ${type === 'in' ? 'receita' : 'despesa'}`, size: 'sm',
    body: `<form id="fe" class="stack">
      ${auto ? `<div class="alert">${icon('info')} Lançamento automático (${f.apptId ? 'atendimento' : f.packageId ? 'pacote' : 'comissão'}). Ao excluir, o vínculo é desfeito.</div>` : ''}
      <label class="field"><span>Descrição</span><input name="description" value="${esc(f.description || '')}" required></label>
      <div class="grid2"><label class="field"><span>Valor</span><input name="amount" inputmode="decimal" value="${f.amount != null ? String(f.amount).replace('.', ',') : ''}" required></label>
        <label class="field"><span>Data</span><input type="date" name="date" value="${f.date || today()}"></label></div>
      <div class="grid2"><label class="field"><span>Categoria</span><input name="category" list="fe-c" value="${esc(f.category || cats[0])}"><datalist id="fe-c">${cats.map((c) => `<option value="${esc(c)}">`).join('')}</datalist></label>
        <label class="field"><span>Forma</span><select name="method">${Object.entries(PAY_METHODS).map(([k, v]) => `<option value="${k}" ${k === (f.method || 'pix') ? 'selected' : ''}>${v}</option>`).join('')}</select></label></div>
      <label class="field"><span>Situação</span><select name="status"><option value="pago" ${f.status !== 'pendente' ? 'selected' : ''}>${type === 'in' ? 'Recebido' : 'Pago'}</option><option value="pendente" ${f.status === 'pendente' ? 'selected' : ''}>${type === 'in' ? 'A receber' : 'A pagar'}</option></select></label>
      ${f.clientName ? `<p class="small muted">Cliente: ${esc(f.clientName)}</p>` : ''}
    </form>`,
    footer: `${!isNew ? `<button class="btn btn-ghost" id="fe-del" style="margin-right:auto;color:var(--err)">${icon('trash', 16)}</button>` : ''}<button class="btn btn-ghost" data-close>Cancelar</button><button class="btn btn-primary" id="fe-ok">Salvar</button>`,
  });
  m.$('#fe-ok').onclick = (e) => busy(e.currentTarget, async () => {
    const d = formData(m.$('#fe'));
    const amount = parseMoney(d.amount);
    if (!d.description.trim() || !amount) return toast('Preencha descrição e valor.', 'err');
    const data = { type, description: d.description.trim(), amount, date: d.date, category: d.category.trim() || 'Outros', method: d.method, status: d.status, updatedAt: Date.now() };
    try {
      if (isNew) await S.db.add('finance', { ...data, createdAt: Date.now(), by: S.user.uid }); else await S.db.update('finance', f.id, data);
      st.cache = {}; toast('Lançamento salvo.'); m.close();
    } catch (err) { toast(friendlyError(err), 'err'); }
  });
  m.$('#fe-del')?.addEventListener('click', async () => {
    if (!(await confirmDialog({ title: 'Excluir lançamento', text: 'Excluir este lançamento?', ok: 'Excluir', danger: true }))) return;
    try { await S.db.del('finance', f.id); st.cache = {}; toast('Excluído.'); m.close(); } catch (err) { toast(friendlyError(err), 'err'); }
  });
}
export { phoneFmt };
