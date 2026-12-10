import { pickSelect, bindPicks } from '../lists.js';
import { dayClosed } from '../cash.js';
import { S } from '../app.js';
import { norm, round2, esc, money, parseMoney, sortBy, today, addDays, fmtDate, monthStart, monthEnd, addMonths, monthLabel, sum, groupBy, PAY_METHODS, toCSV, downloadFile, pct, phoneFmt } from '../util.js';
import { icon, empty, modal, toast, busy, confirmDialog, formData } from '../ui.js';
import { EXPENSE_CATEGORIES, INCOME_CATEGORIES } from '../defaults.js';
import { friendlyError } from '../data.js';
import { auditFinance, setEntryStatusOps, LINK_LABEL } from '../ledger.js';
import { openAppt, openDepositDecision } from '../modals.js';
import { pendingAll, dueInfo, forecast, installments, billEntry, BILL_FID, billActiveIn } from '../contas.js';

const st = { month: monthStart(today()), tab: 'resumo', type: 'todos', cache: {}, due: 'todas', q: '' };

function monthData(app, ms) {
  const me = monthEnd(ms);
  if (ms >= S.since) return S.finance.filter((f) => f.date >= ms && f.date <= me);
  if (st.cache[ms]) return st.cache[ms];
  st.cache[ms] = null;
  S.db.list('finance', { where: [['date', '>=', ms], ['date', '<=', me]] }).then((l) => { st.cache[ms] = l; app.refresh(); }).catch(() => { st.cache[ms] = []; app.refresh(); });
  return null;
}

export default {
  id: 'financeiro', module: 'financeiro', title: 'Financeiro', short: 'Caixa', icon: 'wallet',
  perm: (app) => app.can('finance'),
  actions: () => `<button class="btn btn-ghost hide-m" id="fi-csv">${icon('download')} Exportar</button><button class="btn btn-soft" id="fi-out" title="Nova despesa" aria-label="Nova despesa">−<span class="hide-m"> Despesa</span></button><button class="btn btn-primary" id="fi-in">+ Receita</button>`,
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
    if (params.tab && st._p !== location.hash) { st.tab = params.tab; st._p = location.hash; }
    const list = monthData(app, st.month);
    const prev = monthData(app, addMonths(st.month, -1));
    const head = `
      <div class="ag-toolbar">
        <div class="ag-date"><button class="icon-btn sm" data-m="-1">${icon('chevL')}</button><span class="lbl" style="cursor:default">${monthLabel(st.month)}</span><button class="icon-btn sm" data-m="1">${icon('chevR')}</button></div>
        ${st.month !== monthStart(today()) ? '<button class="btn btn-ghost btn-sm" data-cur>Mês atual</button>' : ''}
      </div>
      <div class="tabs">${[['resumo', 'Resumo'], ['lancamentos', 'Lançamentos'], ['receber', 'A receber'], ['pagar', 'A pagar'], ...(app.has('contas') ? [['previsao', 'Previsão de caixa']] : []), ['conferencia', `Conferência${auditFinance().length ? ` <span class="nav-badge">${auditFinance().length}</span>` : ''}`]].map(([k, v]) => `<button data-tab="${k}" class="${st.tab === k ? 'on' : ''}">${v}</button>`).join('')}</div>`;
    let body = '';
    if (!list) body = '<div class="center" style="padding:40px"><div class="spinner" style="margin:auto"></div></div>';
    else if (st.tab === 'resumo') body = resumo(list, prev || []);
    else if (st.tab === 'lancamentos') body = lancamentos(list);
    else if (st.tab === 'conferencia') body = conferencia();
    else if (st.tab === 'previsao') body = app.has('contas') ? previsao() : '';
    else body = pendentes(st.tab === 'receber' ? 'in' : 'out');
    el.innerHTML = head + body;
    el.querySelectorAll('[data-m]').forEach((b) => b.onclick = () => { st.month = addMonths(st.month, Number(b.dataset.m)); app.refresh(); });
    el.querySelector('[data-cur]')?.addEventListener('click', () => { st.month = monthStart(today()); app.refresh(); });
    el.querySelectorAll('[data-tab]').forEach((b) => b.onclick = () => { st.tab = b.dataset.tab; app.refresh(); });
    el.querySelectorAll('[data-type]').forEach((b) => b.onclick = () => { st.type = b.dataset.type; app.refresh(); });
    el.querySelectorAll('[data-f]').forEach((r) => r.onclick = () => { const f = (list || []).concat(S.finance).find((x) => x.id === r.dataset.f); if (f) openEntry(f); });
    el.querySelectorAll('[data-pay]').forEach((b) => b.onclick = (e) => { e.stopPropagation(); busy(b, () => markPaid(S.finance.find((x) => x.id === b.dataset.pay))); });
    el.querySelectorAll('[data-ap]').forEach((b) => b.onclick = () => { const a = S.appts.find((x) => x.id === b.dataset.ap); if (!a) return; if (b.dataset.fix === 'sinal-dec') openDepositDecision(a); else openAppt(a.id); });
    el.querySelectorAll('[data-due]').forEach((b) => b.onclick = () => { st.due = b.dataset.due; app.refresh(); });
    const q = el.querySelector('#pd-q'); if (q) q.oninput = () => { st.q = q.value; clearTimeout(st._qt); st._qt = setTimeout(() => { app.refresh(); requestAnimationFrame(() => { const n = document.getElementById('pd-q'); if (n) { n.focus(); n.setSelectionRange(n.value.length, n.value.length); } }); }, 250); };
    el.querySelector('#pd-bills')?.addEventListener('click', () => openBills());
    el.querySelector('#pd-new')?.addEventListener('click', (e) => openEntry({ type: e.currentTarget.dataset.type, status: 'pendente' }));
    el.querySelectorAll('[data-fe]').forEach((b) => b.onclick = () => { const f = S.finance.find((x) => x.id === b.dataset.fe); if (f) openEntry(f); });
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
  const t = today();
  const all = pendingAll(type);
  const late = all.filter((f) => f.date < t), week = all.filter((f) => f.date >= t && f.date <= addDays(t, 7)), month = all.filter((f) => f.date >= t && f.date <= monthEnd(t));
  const qn = norm(st.q.trim());
  let l = st.due === 'atrasadas' ? late : st.due === 'semana' ? week : st.due === 'mes' ? month : st.due === 'depois' ? all.filter((f) => f.date > monthEnd(t)) : all;
  if (qn) l = l.filter((f) => norm(`${f.description} ${f.supplier || ''} ${f.clientName || ''} ${f.category || ''}`).includes(qn));
  l = sortBy(l, 'date', 'description');
  const total = sum(all, (f) => f.amount);
  const word = type === 'in' ? 'receber' : 'pagar';
  const fixed = (S.bills || []).filter((b) => (b.type || 'out') === type && b.active !== false);
  let byClient = '';
  if (type === 'in') {
    const g = [...groupBy(all.filter((f) => f.clientName), (f) => f.clientName)].map(([k, v]) => [k, sum(v, (f) => f.amount), v.length]).sort((a, b) => b[1] - a[1]).slice(0, 8);
    if (g.length) byClient = `<div class="card card-pad mb"><b>Quem mais deve</b><div class="hbar mt-s">${g.map(([n, v, c]) => `<div class="hbar-row"><span class="ellipsis">${esc(n)}</span><div class="hbar-track"><div class="hbar-fill" style="width:${(v / total) * 100}%;--c:var(--warn)"></div></div><span class="right small"><b>${money(v)}</b> <span class="muted">(${c})</span></span></div>`).join('')}</div></div>`;
  }
  const kpi = (lbl, v, sub, cls = '') => `<div class="card kpi ${cls}"><span class="k-label">${lbl}</span><span class="k-val">${money(v)}</span><span class="k-sub">${sub}</span></div>`;
  return `
    <div class="kpis">
      ${kpi(`${icon('alert')} Atrasadas`, sum(late, (f) => f.amount), `${late.length} ${late.length === 1 ? 'conta' : 'contas'}`, late.length ? 'k-late' : '')}
      ${kpi(`${icon('clock')} Próximos 7 dias`, sum(week, (f) => f.amount), `${week.length} a ${word}`)}
      ${kpi(`${icon('calendar')} Até o fim do mês`, sum(month, (f) => f.amount), `${month.length} a ${word}`)}
      ${kpi(`${icon('wallet')} Total em aberto`, total, `${all.length} ${all.length === 1 ? 'lançamento' : 'lançamentos'}`)}
    </div>
    <div class="row wrap mb pd-bar">
      <div class="chips grow">${[['todas', 'Todas', all.length], ['atrasadas', 'Atrasadas', late.length], ['semana', 'Próximos 7 dias', week.length], ['mes', 'Este mês', month.length], ['depois', 'Meses seguintes', all.length - late.length - month.length]].map(([k, v, c]) => `<button class="chip ${st.due === k ? 'on' : ''}" data-due="${k}">${v} <span style="opacity:.7">${c}</span></button>`).join('')}</div>
      <input id="pd-q" class="input" placeholder="Buscar ${type === 'out' ? 'conta ou fornecedor' : 'cliente ou descrição'}" value="${esc(st.q)}" style="max-width:240px">
      ${!S.plan.has('contas') ? '' : type === 'out' ? `<button class="btn btn-soft" id="pd-bills">${icon('repeat')} Contas fixas <span class="badge pink">${fixed.length}</span></button>` : `<button class="btn btn-soft" id="pd-bills">${icon('repeat')} Recebimentos fixos <span class="badge pink">${fixed.length}</span></button>`}
      <button class="btn btn-primary" id="pd-new" data-type="${type}">+ Conta a ${word}</button>
    </div>
    ${byClient}
    <div class="card">${l.length ? `<div class="table-wrap"><table class="tbl pd-list"><thead><tr><th>Vencimento</th><th>Descrição</th><th class="hide-m">Categoria</th><th class="num">Valor</th><th></th></tr></thead><tbody>${l.map((f) => { const di = dueInfo(f, t); return `<tr class="click ${di.k === 'late' ? 'row-late' : ''}" data-f="${f.id}"><td class="nowrap"><b>${fmtDate(f.date, { short: true })}</b>${di.label ? `<div><span class="badge ${di.k === 'late' ? 'err' : 'warn'}">${di.label}</span></div>` : ''}</td><td>${esc(f.description)}${f.billId ? ` <span class="badge pink" title="Conta fixa">${icon('repeat', 12)} fixa</span>` : ''}${f.parts && !f.description.includes(`(${f.part}/${f.parts})`) ? ` <span class="badge">${f.part}/${f.parts}</span>` : ''}<div class="tiny muted">${esc(f.supplier || f.clientName || '')}</div></td><td class="small hide-m">${esc(f.category || '')}</td><td class="num"><b>${money(f.amount)}</b></td><td class="right"><button class="btn btn-ok btn-sm" data-pay="${f.id}">${type === 'in' ? 'Recebido' : 'Pago'}</button></td></tr>`; }).join('')}</tbody></table></div>` : empty(all.length ? 'Nada neste filtro.' : `Nenhuma conta a ${word}. 🎉`, 'check')}</div>`;
}

function previsao() {
  const rows = forecast({ months: 3 });
  const max = Math.max(1, ...rows.map((r) => Math.max(r.totalIn, r.totalOut)));
  return `<p class="small muted mb">Quanto deve entrar e sair nos próximos meses, somando contas a receber, atendimentos já marcados na agenda (sem o sinal já pago), contas a pagar e contas fixas.</p>
    <div class="fc-grid">${rows.map((r, i) => `<div class="card fc-card">
      <div class="card-h"><h3>${monthLabel(r.month)}${i === 0 ? ' <span class="badge pink">este mês</span>' : ''}</h3></div>
      <div class="card-b">
        <div class="fc-bars"><div class="fc-bar in" style="--h:${(r.totalIn / max) * 100}%"><span>${money(r.totalIn)}</span></div><div class="fc-bar out" style="--h:${(r.totalOut / max) * 100}%"><span>${money(r.totalOut)}</span></div></div>
        <table class="tbl tbl-compact"><tbody>
          <tr><td>A receber</td><td class="num money-in">${money(r.rec)}</td></tr>
          <tr><td>Agenda marcada</td><td class="num money-in">${money(r.agenda)}</td></tr>
          ${r.fixIn ? `<tr><td>Recebimentos fixos</td><td class="num money-in">${money(r.fixIn)}</td></tr>` : ''}
          <tr><td>Contas a pagar</td><td class="num money-out">${money(r.pay)}</td></tr>
          <tr><td>Contas fixas a lançar</td><td class="num money-out">${money(r.fixOut)}</td></tr>
          ${i > 0 && r.avgIn ? `<tr><td class="small muted">Média de entradas (últimos 3 meses)</td><td class="num small muted">${money(r.avgIn)}</td></tr>` : ''}
          <tr class="fc-total"><td><b>Resultado previsto</b></td><td class="num"><b style="color:${r.result >= 0 ? 'var(--ok)' : 'var(--err)'}">${money(r.result)}</b></td></tr>
          ${i === 0 ? `<tr><td class="small muted">Já realizado no mês</td><td class="num small">${money(r.doneIn - r.doneOut)}</td></tr><tr><td class="small"><b>Fechamento previsto do mês</b></td><td class="num"><b>${money(r.closing)}</b></td></tr>` : ''}
        </tbody></table>
      </div></div>`).join('')}</div>
    ${(() => { const risk = rows.filter((r) => r.totalOut > Math.max(r.totalIn, r.avgIn || 0)); return risk.length ? `<div class="alert err mt">${icon('alert')}<div>Atenção: em ${risk.map((r) => monthLabel(r.month)).join(', ')} as contas previstas passam do que costuma entrar. Vale segurar despesas ou reforçar a agenda.</div></div>` : rows.some((r, i) => i > 0 && r.result < 0) ? `<p class="small muted mt">Os próximos meses ainda têm pouca agenda marcada. A previsão de entradas aumenta conforme as clientes agendam. Use a média dos últimos meses como referência.</p>` : ''; })()}`;
}

async function markPaid(f) {
  if (!f || f.status !== 'pendente') return;
  try { await S.db.batch(await setEntryStatusOps(f, 'pago')); toast('Marcado como pago.'); } catch (e) { toast(friendlyError(e), 'err'); }
}

function conferencia() {
  const issues = auditFinance();
  if (!issues.length) return `<div class="card card-pad center audit-ok">${icon('shield', 40)}<h3 class="mt-s">Caixa conferido</h3><p class="muted small mt-s">Nenhuma divergência entre agenda, sinais, pacotes, comissões e financeiro.</p></div>`;
  return `<p class="small muted mb">O sistema confere sozinho se tudo que aconteceu na agenda entrou certo no caixa. Resolva cada item abaixo.</p>` + issues.map((i) => `<div class="card mb audit ${i.level}"><div class="card-h"><h3>${icon(i.level === 'err' ? 'alert' : 'info')} ${esc(i.title)}</h3></div><div class="card-b"><p class="small muted mb-s">${esc(i.text)}</p>
    <table class="tbl"><tbody>${i.items.slice(0, 50).map((x) => `<tr><td>${esc(x.label)}</td><td class="num">${x.value ? money(x.value) : ''}</td><td class="right">${x.apptId ? `<button class="btn btn-soft btn-sm" data-ap="${x.apptId}" ${i.key === 'sinal' ? 'data-fix="sinal-dec"' : ''}>${i.key === 'sinal' ? 'Decidir' : 'Abrir'}</button>` : x.financeId ? `<button class="btn btn-ghost btn-sm" data-fe="${x.financeId}">Ver</button>` : ''}</td></tr>`).join('')}</tbody></table></div></div>`).join('');
}

export function openEntry(f) {
  const isNew = !f.id;
  const type = f.type;
  const cats = type === 'in' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
  const auto = !!(f.apptId || f.packageId || f.payoutId);
  const lock = auto ? 'readonly' : '';
  const bill = f.billId ? (S.bills || []).find((b) => b.id === f.billId) : null;
  const word = type === 'in' ? 'receita' : 'despesa';
  const m = modal({
    title: isNew ? (f.status === 'pendente' ? `Nova conta a ${type === 'in' ? 'receber' : 'pagar'}` : `Nova ${word}`) : `Editar ${f.status === 'pendente' ? `conta a ${type === 'in' ? 'receber' : 'pagar'}` : word}`, size: 'sm',
    body: `<form id="fe" class="stack">
      ${auto ? `<div class="alert">${icon('lock')} <div>Lançamento automático (${LINK_LABEL(f)}). Valor e data só mudam pela origem${f.apptId ? ' (no agendamento, use "Desfazer finalização")' : f.packageId ? ' (em Pacotes)' : ' (em Comissões, "Desfazer fechamento")'}. Ao mudar a situação, ${f.apptId ? 'o atendimento' : f.packageId ? 'o pacote' : 'a origem'} é atualizado junto.</div></div>` : ''}
      ${f.billId ? `<div class="alert">${icon('repeat')}<div>Conta fixa${bill ? ` (todo dia ${bill.day})` : ''}. Pode ajustar o valor deste mês (ex.: conta de luz). Para mudar todos os meses, edite a conta fixa.</div></div>` : ''}
      <label class="field"><span>Descrição</span><input name="description" value="${esc(f.description || '')}" required placeholder="${type === 'out' ? 'Ex.: Aluguel, conta de luz, compra de tintas' : 'Ex.: Venda, serviço a receber'}"></label>
      <div class="grid2"><label class="field"><span>Valor${f.parts ? ' da parcela' : ''}</span><input name="amount" inputmode="decimal" value="${f.amount != null ? String(f.amount).replace('.', ',') : ''}" required ${lock}></label>
        <label class="field"><span id="fe-dl">${f.status === 'pendente' ? 'Vencimento' : 'Data'}</span><input type="date" name="date" value="${f.date || today()}" ${lock}></label></div>
      ${!auto ? `<label class="field"><span>${type === 'out' ? 'Fornecedor / quem recebe' : 'De quem'} <i class="muted">(opcional)</i></span>${pickSelect('supplier', { name: 'supplier', value: f.supplier || '', empty: 'Nenhum' })}</label>` : ''}
      <div class="grid2"><label class="field"><span>Categoria</span>${pickSelect(type === 'in' ? 'inCat' : 'outCat', { name: 'category', value: f.category || cats[0] })}</label>
        <label class="field"><span>Forma</span><select name="method">${Object.entries(PAY_METHODS).map(([k, v]) => `<option value="${k}" ${k === (f.method || 'pix') ? 'selected' : ''}>${v}</option>`).join('')}</select></label></div>
      <label class="field"><span>Situação</span><select name="status"><option value="pago" ${f.status !== 'pendente' ? 'selected' : ''}>${type === 'in' ? 'Recebido' : 'Pago'}</option><option value="pendente" ${f.status === 'pendente' ? 'selected' : ''}>${type === 'in' ? 'A receber' : 'A pagar'}</option></select></label>
      ${isNew && S.plan.has('contas') ? `<div class="field"><span>Repetir</span><div class="seg" id="fe-rep">${[['nao', 'Uma vez'], ['mensal', 'Todo mês'], ['parcelas', 'Parcelado']].map(([k, v], i) => `<label><input type="radio" name="repeat" value="${k}" ${i === 0 ? 'checked' : ''}><span>${v}</span></label>`).join('')}</div></div>
        <div id="fe-rp" class="small muted" hidden>Vira uma <b>conta fixa</b>: o sistema lança sozinho todo mês, no mesmo dia, como ${type === 'in' ? 'a receber' : 'a pagar'}, e avisa quando estiver perto de vencer.</div>
        <div id="fe-pp" class="grid2" hidden><label class="field"><span>Quantas parcelas</span><input name="parts" type="number" min="2" max="48" value="3"></label><div class="small muted" id="fe-pv" style="align-self:end;padding-bottom:10px"></div></div>` : ''}
      ${f.clientName ? `<p class="small muted">Cliente: ${esc(f.clientName)}</p>` : ''}
    </form>`,
    footer: `${!isNew && !auto ? `<button class="btn btn-ghost" id="fe-del" style="margin-right:auto;color:var(--err)">${icon('trash', 16)}</button>` : ''}${bill ? `<button class="btn btn-ghost" id="fe-bill" style="margin-right:auto">${icon('repeat', 16)} Conta fixa</button>` : ''}${f.apptId && S.appts.some((a) => a.id === f.apptId) ? '<button class="btn btn-ghost" id="fe-ap" style="margin-right:auto">Abrir atendimento</button>' : ''}<button class="btn btn-ghost" data-close>Cancelar</button><button class="btn btn-primary" id="fe-ok">Salvar</button>`,
  });
  const form = m.$('#fe');
  bindPicks(form);
  const sync = () => {
    form.querySelector('#fe-dl').textContent = form.status.value === 'pendente' ? 'Vencimento' : 'Data';
    if (!isNew) return;
    const rep = form.repeat?.value || 'nao'; if (!form.repeat) return;
    m.$('#fe-rp').hidden = rep !== 'mensal'; m.$('#fe-pp').hidden = rep !== 'parcelas';
    if (rep === 'parcelas') {
      const total = round2(parseMoney(form.amount.value)); const n = Number(form.parts.value) || 2;
      m.$('#fe-pv').textContent = total > 0 ? `${n}× de ${money(installments({ total, n, firstDate: form.date.value || today(), description: '' })[0].amount)} (valor total ${money(total)})` : 'Informe o valor total acima.';
    }
  };
  form.addEventListener('input', sync); form.addEventListener('change', sync); sync();
  m.$('#fe-ok').onclick = (e) => busy(e.currentTarget, async () => {
    const d = formData(form);
    const amount = round2(parseMoney(d.amount));
    if (!d.description.trim() || !(amount > 0)) return toast('Preencha descrição e um valor maior que zero.', 'err');
    if (!d.date) return toast('Informe a data.', 'err');
    if (dayClosed(d.date) || (f.id && f.date && dayClosed(f.date))) return toast('Esse dia já foi fechado no Caixa do dia. Reabra o dia para alterar.', 'err', 6000);
    const now = Date.now();
    try {
      if (auto) {
        const ops = d.status !== f.status ? await setEntryStatusOps(f, d.status, { method: d.method }) : [];
        ops.push({ op: 'update', path: 'finance', id: f.id, data: { description: d.description.trim(), method: d.method, updatedAt: now } });
        await S.db.batch(ops);
      } else {
        const data = { type, description: d.description.trim(), amount, date: d.date, category: d.category.trim() || 'Outros', supplier: (d.supplier || '').trim(), method: d.method, status: d.status, updatedAt: now, ...(d.status === 'pago' ? { paidAt: f.paidAt || now } : {}) };
        if (!isNew) {
          if (d.status === 'pendente' && f.paidAt) data.paidAt = S.db.DELETE;
          await S.db.update('finance', f.id, data);
        } else if (d.repeat === 'mensal') {
          const billId = S.db.newId(); const ms = monthStart(d.date);
          const b = { type, description: data.description, amount, day: Number(d.date.slice(8, 10)), category: data.category, supplier: data.supplier, method: d.method, startMonth: ms.slice(0, 7), active: true, createdAt: now, by: S.user.uid };
          const first = { ...billEntry({ id: billId, ...b }, ms, now), date: d.date, status: d.status, by: S.user.uid, ...(d.status === 'pago' ? { paidAt: now } : {}) };
          await S.db.batch([{ op: 'set', path: 'bills', id: billId, data: b }, { op: 'set', path: 'finance', id: BILL_FID(billId, ms), data: first }]);
        } else if (d.repeat === 'parcelas') {
          const n = Math.max(2, Math.min(48, Number(d.parts) || 2)); const group = S.db.newId();
          const parts = installments({ total: amount, n, firstDate: d.date, description: data.description });
          await S.db.batch(parts.map((x, i) => ({ op: 'set', path: 'finance', id: `${group}_${x.part}`, data: { ...data, description: x.description, amount: x.amount, date: x.date, part: x.part, parts: x.parts, group, status: i === 0 ? d.status : 'pendente', ...(i === 0 && d.status === 'pago' ? { paidAt: now } : { paidAt: S.db.DELETE }), createdAt: now, by: S.user.uid } })).map((o) => { if (o.data.paidAt === S.db.DELETE) delete o.data.paidAt; return o; }));
        } else await S.db.add('finance', { ...data, createdAt: now, by: S.user.uid });
      }
      st.cache = {}; toast(d.repeat === 'mensal' ? 'Conta fixa criada. Ela será lançada todo mês.' : d.repeat === 'parcelas' ? 'Parcelas lançadas.' : 'Lançamento salvo.'); m.close();
    } catch (err) { toast(friendlyError(err), 'err'); }
  });
  m.$('#fe-ap')?.addEventListener('click', () => { m.close(); openAppt(f.apptId); });
  m.$('#fe-bill')?.addEventListener('click', () => { m.close(); openBill(bill); });
  m.$('#fe-del')?.addEventListener('click', async () => {
    const txt = f.billId ? 'Excluir só o lançamento deste mês? A conta fixa continua nos próximos meses (para parar, edite a conta fixa).' : f.parts ? 'Excluir esta parcela? As outras parcelas continuam.' : 'Excluir este lançamento?';
    if (!(await confirmDialog({ title: 'Excluir lançamento', text: txt, ok: 'Excluir', danger: true }))) return;
    try {
      const ops = [{ op: 'delete', path: 'finance', id: f.id }];
      if (bill && f.billMonth) ops.push({ op: 'update', path: 'bills', id: bill.id, data: { skip: [...new Set([...(bill.skip || []), f.billMonth])] } });
      await S.db.batch(ops); st.cache = {}; toast('Excluído.'); m.close();
    } catch (err) { toast(friendlyError(err), 'err'); }
  });
}

/** Lista de contas fixas (a pagar e a receber). */
export function openBills() {
  const render = () => {
    const l = sortBy(S.bills || [], 'type', 'day', 'description');
    const out = l.filter((b) => (b.type || 'out') === 'out' && b.active !== false), inc = l.filter((b) => b.type === 'in' && b.active !== false);
    return `<p class="small muted mb">Contas que se repetem todo mês. O sistema lança cada uma como pendente no dia certo e avisa antes de vencer.</p>
      <div class="row wrap mb"><span class="badge err">Saídas fixas: ${money(sum(out, (b) => b.amount))}/mês</span>${inc.length ? `<span class="badge ok">Entradas fixas: ${money(sum(inc, (b) => b.amount))}/mês</span>` : ''}</div>
      ${l.length ? `<div class="table-wrap"><table class="tbl"><tbody>${l.map((b) => `<tr class="click ${b.active === false ? 'muted' : ''}" data-b="${b.id}"><td class="nowrap"><b>dia ${b.day}</b></td><td>${esc(b.description)}<div class="tiny muted">${esc([b.category, b.supplier].filter(Boolean).join(' · '))}${b.active === false ? ' · pausada' : ''}${b.endMonth ? ` · até ${b.endMonth}` : ''}</div></td><td class="num ${b.type === 'in' ? 'money-in' : 'money-out'}"><b>${money(b.amount)}</b></td></tr>`).join('')}</tbody></table></div>` : empty('Nenhuma conta fixa ainda. Cadastre aluguel, luz, internet, salários…', 'repeat')}`;
  };
  const m = modal({ title: 'Contas fixas', size: 'md', body: `<div id="bl">${render()}</div>`, footer: `<button class="btn btn-ghost" data-close>Fechar</button><button class="btn btn-soft" id="bl-in">+ Recebimento fixo</button><button class="btn btn-primary" id="bl-new">+ Conta fixa</button>` });
  const bind = () => m.$$('[data-b]').forEach((r) => r.onclick = () => openBill((S.bills || []).find((b) => b.id === r.dataset.b), () => { m.$('#bl').innerHTML = render(); bind(); }));
  bind();
  const after = () => setTimeout(() => { m.$('#bl').innerHTML = render(); bind(); }, 150);
  m.$('#bl-new').onclick = () => openBill({ type: 'out' }, after);
  m.$('#bl-in').onclick = () => openBill({ type: 'in' }, after);
}

export function openBill(b, onDone) {
  if (!b) return;
  const isNew = !b.id;
  const type = b.type || 'out';
  const cats = type === 'in' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
  const m = modal({
    title: isNew ? (type === 'in' ? 'Novo recebimento fixo' : 'Nova conta fixa') : 'Editar conta fixa', size: 'sm',
    body: `<form id="bf" class="stack">
      <label class="field"><span>Descrição</span><input name="description" value="${esc(b.description || '')}" required placeholder="${type === 'out' ? 'Ex.: Aluguel' : 'Ex.: Aluguel da cadeira'}"></label>
      <div class="grid2"><label class="field"><span>Valor por mês</span><input name="amount" inputmode="decimal" value="${b.amount != null ? String(b.amount).replace('.', ',') : ''}" required></label>
        <label class="field"><span>Vence todo dia</span><input name="day" type="number" min="1" max="31" value="${b.day || 10}" required></label></div>
      <div class="grid2"><label class="field"><span>Categoria</span>${pickSelect(type === 'in' ? 'inCat' : 'outCat', { name: 'category', value: b.category || cats[0] })}</label>
        <label class="field"><span>Forma</span><select name="method">${Object.entries(PAY_METHODS).map(([k, v]) => `<option value="${k}" ${k === (b.method || 'pix') ? 'selected' : ''}>${v}</option>`).join('')}</select></label></div>
      <label class="field"><span>${type === 'out' ? 'Fornecedor' : 'De quem'} <i class="muted">(opcional)</i></span>${pickSelect('supplier', { name: 'supplier', value: b.supplier || '', empty: 'Nenhum' })}</label>
      <div class="grid2"><label class="field"><span>A partir de</span><input type="month" name="startMonth" value="${b.startMonth || today().slice(0, 7)}"></label>
        <label class="field"><span>Até <i class="muted">(opcional)</i></span><input type="month" name="endMonth" value="${b.endMonth || ''}"></label></div>
      <label class="switch"><input type="checkbox" name="active" ${b.active !== false ? "checked" : ""}> Ativa (lançar todo mês)</label>
      ${!isNew ? '<p class="tiny muted">Mudanças de valor e dia valem para os meses ainda não pagos a partir de hoje.</p>' : ''}
    </form>`,
    footer: `${!isNew ? `<button class="btn btn-ghost" id="bf-del" style="margin-right:auto;color:var(--err)">${icon('trash', 16)} Excluir</button>` : ''}<button class="btn btn-ghost" data-close>Cancelar</button><button class="btn btn-primary" id="bf-ok">Salvar</button>`,
  });
  bindPicks(m.$('#bf'));
  const futurePending = () => pendingAll().filter((f) => f.billId === b.id && f.date >= today());
  m.$('#bf-ok').onclick = (e) => busy(e.currentTarget, async () => {
    const d = formData(m.$('#bf'));
    const amount = round2(parseMoney(d.amount)); const day = Math.round(Number(d.day));
    if (!d.description.trim() || !(amount > 0)) return toast('Preencha descrição e um valor maior que zero.', 'err');
    if (!(day >= 1 && day <= 31)) return toast('O dia precisa ser de 1 a 31.', 'err');
    if (d.endMonth && d.startMonth && d.endMonth < d.startMonth) return toast('"Até" precisa ser depois de "A partir de".', 'err');
    const data = { type, description: d.description.trim(), amount, day, category: d.category.trim() || 'Outros', supplier: d.supplier.trim(), method: d.method, startMonth: d.startMonth || today().slice(0, 7), endMonth: d.endMonth || null, active: !!d.active, updatedAt: Date.now() };
    try {
      if (isNew) await S.db.set('bills', S.db.newId(), { ...data, createdAt: Date.now(), by: S.user.uid });
      else {
        const nb = { ...b, ...data };
        const ops = [{ op: 'update', path: 'bills', id: b.id, data }];
        for (const f of futurePending()) {
          if (!billActiveIn(nb, f.billMonth || f.date)) ops.push({ op: 'delete', path: 'finance', id: f.id });
          else ops.push({ op: 'update', path: 'finance', id: f.id, data: { description: data.description, amount, category: data.category, supplier: data.supplier, method: data.method, date: billEntry(nb, f.billMonth ? `${f.billMonth}-01` : f.date).date, updatedAt: Date.now() } });
        }
        await S.db.batch(ops);
      }
      toast(isNew ? 'Conta fixa criada. Ela será lançada todo mês.' : 'Conta fixa atualizada.'); m.close(); onDone?.();
    } catch (err) { toast(friendlyError(err), 'err'); }
  });
  m.$('#bf-del')?.addEventListener('click', async () => {
    const fp = futurePending();
    if (!(await confirmDialog({ title: 'Excluir conta fixa', text: `Ela para de ser lançada.${fp.length ? ` ${fp.length} lançamento(s) pendente(s) a partir de hoje também serão apagados.` : ''} O que já foi pago continua no histórico.`, ok: 'Excluir', danger: true }))) return;
    try { await S.db.batch([{ op: 'delete', path: 'bills', id: b.id }, ...fp.map((f) => ({ op: 'delete', path: 'finance', id: f.id }))]); toast('Conta fixa excluída.'); m.close(); onDone?.(); } catch (err) { toast(friendlyError(err), 'err'); }
  });
}
export { phoneFmt };
