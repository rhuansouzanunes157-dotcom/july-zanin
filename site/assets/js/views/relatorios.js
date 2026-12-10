import { S } from '../app.js';
import { xlsxBlob } from '../xlsx.js';
import { esc, money, round2, PAY_METHODS, sortBy, today, fmtDate, monthStart, monthEnd, addDays, addMonths, sum, groupBy, pct, DOW_SHORT, parseYmd, toMin, firstName, toCSV, downloadFile, daysBetween } from '../util.js';
import { icon, empty, toast } from '../ui.js';
import { openClient } from '../modals.js';
import { hoursFor } from '../schedule.js';

const st = { from: monthStart(today()), to: monthEnd(today()), preset: 'mes', pro: 'todas', svc: 'todos', method: 'todas', cashf: 'todos', tab: 'geral', lim: 40, cache: {} };

function loadRange(app) {
  if (st.from >= S.since) return S.appts.filter((a) => a.date >= st.from && a.date <= st.to);
  const key = `${st.from}|${st.to}`;
  if (st.cache[key]) return st.cache[key];
  if (st.cache[key] === null) return null;
  st.cache[key] = null;
  const q = app.can('agendaAll') ? { where: [['date', '>=', st.from], ['date', '<=', st.to]] } : { where: [['professionalId', '==', S.myPro]] };
  S.db.list('appointments', q).then((l) => { st.cache[key] = l.filter((a) => a.date >= st.from && a.date <= st.to); app.refresh(); }).catch(() => { st.cache[key] = []; app.refresh(); });
  return null;
}

export default {
  id: 'relatorios', title: 'Relatórios', icon: 'chart',
  perm: (app) => app.can('reports'),
  render(el, app, ctx = {}) {
    const presets = [['mes', 'Este mês'], ['anterior', 'Mês anterior'], ['3m', '3 meses'], ['ano', 'Este ano']];
    const all = loadRange(app);
    const full = app.has('relatorios');
    if (!full) st.tab = 'geral';
    const tabs = [['geral', 'Visão geral'], ['recebimentos', 'Recebimentos'], ['descontos', 'Descontos e cortesias'], ['produtos', 'Produtos e material'], ...(app.can('finance') ? [['caixa', 'Caixa do dia']] : [])];
    const head = `<div class="print-head"><b>${esc(S.salon.name || 'Salão')}</b> · Relatório ${esc(tabs.find((t) => t[0] === st.tab)?.[1] || '')} · ${fmtDate(st.from)} a ${fmtDate(st.to)}${filterText(app) ? ` · ${esc(filterText(app))}` : ''}</div>
    <div class="toolbar no-print">
      <div class="chips">${presets.map(([k, v]) => `<button class="chip ${st.preset === k ? 'on' : ''}" data-p="${k}">${v}</button>`).join('')}</div>
      <div class="row date-range"><input type="date" id="r-from" value="${st.from}" style="width:auto"><span class="muted">até</span><input type="date" id="r-to" value="${st.to}" style="width:auto"></div>
    </div>
    <div class="toolbar no-print r-filters">
      ${app.can('agendaAll') ? `<select id="r-pro" style="width:auto"><option value="todas">Toda a equipe</option>${app.activePros().map((p) => `<option value="${p.id}" ${st.pro === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select>` : ''}
      ${full ? `<select id="r-svc" style="width:auto"><option value="todos">Todos os serviços</option>${sortBy(S.services, 'name').map((x) => `<option value="${x.id}" ${st.svc === x.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select>
      <select id="r-met" style="width:auto"><option value="todas">Todas as formas</option>${Object.entries(PAY_METHODS).map(([k, v]) => `<option value="${k}" ${st.method === k ? 'selected' : ''}>${v}</option>`).join('')}</select>
      <div class="seg" role="group" aria-label="Dinheiro">${[['todos', 'Tudo'], ['com', 'Com dinheiro'], ['sem', 'Sem dinheiro']].map(([k, v]) => `<button class="${st.cashf === k ? 'on' : ''}" data-cf="${k}">${v}</button>`).join('')}</div>
      ${filterText(app) ? '<button class="btn btn-ghost btn-sm" id="r-clear">Limpar filtros</button>' : ''}` : ''}
      <span class="grow"></span>
      ${full ? `<button class="btn btn-soft btn-sm" id="r-xlsx">${icon('download', 15)} Excel</button><button class="btn btn-soft btn-sm" id="r-pdf">${icon('print', 15)} PDF</button><button class="btn btn-ghost btn-sm" id="r-csv">CSV</button>` : ''}
    </div>
    ${full ? `<div class="tabs no-print">${tabs.map(([k, v]) => `<button class="tab ${st.tab === k ? 'on' : ''}" data-rt="${k}">${v}</button>`).join('')}</div>` : `<div class="alert info no-print">${icon('crown')} <div>No seu plano você vê o resumo do mês. Recebimentos por forma de pagamento, descontos, produtos, filtros e exportação em Excel e PDF estão no plano <b>Plus</b>.</div></div>`}`;
    if (!all) { el.innerHTML = head + '<div class="center" style="padding:40px"><div class="spinner" style="margin:auto"></div></div>'; bind(el, app, []); return; }
    const list = all.filter((a) => passAppt(a));
    const done = list.filter((a) => a.status === 'concluido');
    if (st.tab !== 'geral') { el.innerHTML = head + (TABS[st.tab]?.(app, done) || ''); bind(el, app, list); return; }
    const rev = sum(done, (a) => a.checkout?.total ?? a.price);
    const svcRev = sum(done, (a) => a.checkout?.service ?? a.price);
    const prodRev = sum(done, (a) => sum(a.checkout?.products || [], (l) => l.price * l.qty));
    const noShow = list.filter((a) => a.status === 'faltou').length;
    const canc = list.filter((a) => a.status === 'cancelado').length;
    const online = list.filter((a) => a.origin === 'online').length;
    const clientsSet = new Set(done.map((a) => a.clientId || a.clientPhone));
    const newClients = S.clients.filter((c) => c.createdAt && new Date(c.createdAt).toISOString().slice(0, 10) >= st.from && new Date(c.createdAt).toISOString().slice(0, 10) <= st.to).length;
    const valid = list.filter((a) => a.status !== 'cancelado').length;

    const reviews = S.reviews.filter((r) => r.date >= st.from && r.date <= st.to && (st.pro === 'todas' || r.professionalId === st.pro));
    const avgSc = reviews.length ? sum(reviews, (r) => r.score) / reviews.length : null;
    const dist = [5, 4, 3, 2, 1].map((n) => ({ n, c: reviews.filter((r) => r.score === n).length }));
    const promoters = reviews.filter((r) => r.score === 5).length, detractors = reviews.filter((r) => r.score <= 3).length;
    const nps = reviews.length ? Math.round(((promoters - detractors) / reviews.length) * 100) : null;
    // ocupação por profissional
    const pros = app.activePros().filter((p) => st.pro === 'todas' || p.id === st.pro);
    const days = []; for (let d = st.from; d <= st.to && d <= today(); d = addDays(d, 1)) days.push(d);
    const occ = pros.map((p) => {
      let avail = 0;
      for (const d of days) { const h = hoursFor(p, d, S.salon); if (h.on) { avail += toMin(h.end) - toMin(h.start) - sum(h.breaks || [], ([a, b]) => toMin(b) - toMin(a)); } }
      const booked = sum(list.filter((a) => a.professionalId === p.id && ['concluido', 'atendimento'].includes(a.status) && a.date <= today()), (a) => a.duration);
      const pd = done.filter((a) => a.professionalId === p.id);
      const rv = reviews.filter((r) => r.professionalId === p.id);
      return { p, avail, booked, rate: avail ? (booked / avail) * 100 : 0, rev: sum(pd, (a) => a.checkout?.total ?? a.price), n: pd.length, comm: sum(pd, (a) => a.commissionValue || 0), noShow: list.filter((a) => a.professionalId === p.id && a.status === 'faltou').length, sc: rv.length ? sum(rv, (r) => r.score) / rv.length : null, nr: rv.length };
    });
    const bySvc = [...groupBy(done, (a) => a.serviceName)].map(([k, v]) => ({ k, n: v.length, v: sum(v, (a) => a.checkout?.service ?? a.price) })).sort((a, b) => b.v - a.v);
    const byDow = Array.from({ length: 7 }, (_, i) => sum(done.filter((a) => parseYmd(a.date).getDay() === i), (a) => a.checkout?.total ?? a.price));
    const hours = {}; done.forEach((a) => { const h = a.start.slice(0, 2); hours[h] = (hours[h] || 0) + 1; });
    const hourKeys = Object.keys(hours).sort();
    const topClients = [...groupBy(done.filter((a) => a.clientName), (a) => a.clientId || a.clientName)].map(([, v]) => ({ name: v[0].clientName, n: v.length, v: sum(v, (a) => a.checkout?.total ?? a.price) })).sort((a, b) => b.v - a.v).slice(0, 10);
    // retorno: clientes atendidas no período que voltaram em até 60 dias depois de uma visita anterior
    const byClient = groupBy(S.appts.filter((a) => a.status === 'concluido' && (a.clientId || a.clientPhone)), (a) => a.clientId || a.clientPhone);
    let returning = 0; clientsSet.forEach((cid) => { const v = sortBy(byClient.get(cid) || [], 'date'); if (v.some((a, i) => i > 0 && a.date >= st.from && daysBetween(v[i - 1].date, a.date) <= 60)) returning++; });
    const mxS = Math.max(1, ...bySvc.map((x) => x.v)), mxD = Math.max(1, ...byDow), mxH = Math.max(1, ...Object.values(hours)), mxR = Math.max(1, ...occ.map((o) => o.rev));

    el.innerHTML = head + `
      <div class="kpis">
        <div class="card kpi"><span class="k-label">${icon('dollar')} Faturamento</span><span class="k-val">${money(rev)}</span><span class="k-sub">serviços ${money(svcRev)} · produtos ${money(prodRev)}</span></div>
        <div class="card kpi"><span class="k-label">${icon('scissors')} Atendimentos</span><span class="k-val">${done.length}</span><span class="k-sub">ticket médio ${money(done.length ? rev / done.length : 0)}</span></div>
        <div class="card kpi"><span class="k-label">${icon('users')} Clientes atendidas</span><span class="k-val">${clientsSet.size}</span><span class="k-sub">${newClients} nova(s) · ${clientsSet.size ? pct((returning / clientsSet.size) * 100) : '—'} retornaram em até 60 dias</span></div>
        <div class="card kpi"><span class="k-label">${icon('ban')} Faltas / cancelamentos</span><span class="k-val">${pct(valid ? (noShow / valid) * 100 : 0)}</span><span class="k-sub">${noShow} falta(s) · ${canc} cancelamento(s) · ${pct(list.length ? (online / list.length) * 100 : 0)} online</span></div>
      </div>
      <div class="dash-grid">
        <div class="card"><div class="card-h"><h3>Desempenho da equipe</h3></div><div class="card-b table-wrap"><table class="tbl"><thead><tr><th>Profissional</th><th class="num">Atend.</th><th class="num">Faturou</th><th class="num">Comissão</th><th class="num">Ocupação</th><th class="num">Faltas</th><th class="num">Nota</th></tr></thead><tbody>
          ${occ.map((o) => `<tr><td><span class="dot" style="--c:${o.p.color}"></span> ${esc(o.p.name)}<div class="hbar-track" style="height:6px;margin-top:6px"><div class="hbar-fill" style="width:${(o.rev / mxR) * 100}%;--c:${o.p.color}"></div></div></td><td class="num">${o.n}</td><td class="num">${money(o.rev)}</td><td class="num">${money(o.comm)}</td><td class="num">${pct(o.rate)}</td><td class="num">${o.noShow}</td><td class="num">${o.sc != null ? `${o.sc.toFixed(1)}★ <span class="tiny muted">(${o.nr})</span>` : '—'}</td></tr>`).join('')}
        </tbody></table><p class="tiny muted mt-s">Ocupação = tempo atendido ÷ tempo disponível na agenda (até hoje).</p></div></div>
        <div class="card"><div class="card-h"><h3>Faturamento por dia da semana</h3></div><div class="card-b">
          <div class="bars">${byDow.map((v, i) => `<div class="b" style="height:${Math.max(2, (v / mxD) * 100)}%" title="${DOW_SHORT[i]}: ${money(v)}"></div>`).join('')}</div>
          <div class="bars-x">${DOW_SHORT.map((d) => `<span>${d}</span>`).join('')}</div></div></div>
        <div class="card"><div class="card-h"><h3>Serviços que mais faturam</h3></div><div class="card-b"><div class="hbar">
          ${bySvc.slice(0, 10).map((s) => `<div class="hbar-row"><span class="ellipsis" title="${esc(s.k)}">${esc(s.k)}</span><div class="hbar-track"><div class="hbar-fill" style="width:${(s.v / mxS) * 100}%"></div></div><span class="right small"><b>${money(s.v)}</b> <span class="muted">${s.n}×</span></span></div>`).join('') || empty('Sem dados.', 'chart')}
        </div></div></div>
        <div class="card"><div class="card-h"><h3>Horários mais procurados</h3></div><div class="card-b">
          ${hourKeys.length ? `<div class="bars">${hourKeys.map((h) => `<div class="b" style="height:${(hours[h] / mxH) * 100}%" title="${h}h: ${hours[h]} atend."></div>`).join('')}</div><div class="bars-x">${hourKeys.map((h) => `<span>${h}h</span>`).join('')}</div>` : empty('Sem dados.', 'clock')}
        </div></div>
        <div class="card" id="sat"><div class="card-h"><h3>${icon('star')} Satisfação das clientes</h3><span class="small muted">${reviews.length} avaliação(ões)</span></div><div class="card-b">
          ${reviews.length ? `<div class="sat-top"><div class="sat-big">${avgSc.toFixed(1)}<span class="stars">${'★'.repeat(Math.round(avgSc))}${'☆'.repeat(5 - Math.round(avgSc))}</span></div>
            <div class="grow hbar">${dist.map((d) => `<div class="hbar-row" style="grid-template-columns:36px 1fr 40px"><span>${d.n}★</span><div class="hbar-track"><div class="hbar-fill" style="width:${(d.c / reviews.length) * 100}%"></div></div><span class="right small">${d.c}</span></div>`).join('')}</div></div>
            <p class="small muted mt-s">NPS: <b>${nps}</b> (nota 5 = promotoras, 1 a 3 = detratoras). Acima de 50 é excelente.</p>
            <div class="appt-list mt-s">${(() => { const all = sortBy(reviews, '-createdAt'); const low = all.filter((r) => r.score <= 3 && !r.handled); return [...low, ...all.filter((r) => !low.includes(r))].slice(0, Math.max(12, low.length)); })().map((r) => `<div class="appt-item" style="cursor:default"><b class="stars" style="width:70px">${'★'.repeat(r.score)}</b><div class="appt-main"><b class="ellipsis click-row" data-cl="${r.clientId || ''}">${esc(r.clientName || '')}</b><span class="ellipsis">${fmtDate(r.date, { short: true })} · ${esc(r.serviceName || '')} · ${esc(firstName(r.professionalName || ''))}${r.comment ? ` — “${esc(r.comment)}”` : ''}</span></div>${r.score <= 3 ? (r.handled ? '<span class="badge ok">tratada</span>' : `<button class="btn btn-ghost btn-sm" data-handle="${r.id}">Marcar como tratada</button>`) : ''}</div>`).join('')}</div>`
          : `${empty('Nenhuma avaliação no período.', 'star')}<p class="tiny muted center">Ligue "Pós-atendimento" e "Pesquisa de satisfação" na tela WhatsApp.</p>`}
        </div></div>
        <div class="card"><div class="card-h"><h3>Melhores clientes no período</h3></div><div class="card-b table-wrap"><table class="tbl"><tbody>
          ${topClients.map((c, i) => `<tr><td>${i + 1}. ${esc(c.name)}</td><td class="num small muted">${c.n} visita(s)</td><td class="num"><b>${money(c.v)}</b></td></tr>`).join('') || '<tr><td class="muted">Sem dados.</td></tr>'}
        </tbody></table></div></div>
      </div>`;
    bind(el, app, list);
    el.querySelectorAll('[data-handle]').forEach((b) => b.onclick = async () => { try { await S.db.update('reviews', b.dataset.handle, { handled: true, handledAt: Date.now(), handledBy: S.user.uid }); toast('Marcada como tratada.'); } catch (e) { toast(e.message, 'err'); } });
    el.querySelectorAll('[data-cl]').forEach((b) => b.dataset.cl && (b.onclick = () => openClient(b.dataset.cl)));
    if (ctx.params?.tab === 'satisfacao' && !st.scrolled) { st.scrolled = true; setTimeout(() => el.querySelector('#sat')?.scrollIntoView({ behavior: 'smooth' }), 50); }
  },
};

function bind(el, app, list) {
  el.querySelectorAll('[data-p]').forEach((b) => b.onclick = () => {
    const t = today(); st.preset = b.dataset.p;
    if (st.preset === 'mes') { st.from = monthStart(t); st.to = monthEnd(t); }
    if (st.preset === 'anterior') { const m = addMonths(t, -1); st.from = monthStart(m); st.to = monthEnd(m); }
    if (st.preset === '3m') { st.from = monthStart(addMonths(t, -2)); st.to = monthEnd(t); }
    if (st.preset === 'ano') { st.from = t.slice(0, 4) + '-01-01'; st.to = t.slice(0, 4) + '-12-31'; }
    app.refresh();
  });
  el.querySelector('#r-from').onchange = (e) => { st.from = e.target.value; st.preset = ''; app.refresh(); };
  el.querySelector('#r-to').onchange = (e) => { st.to = e.target.value; st.preset = ''; app.refresh(); };
  el.querySelector('#r-pro')?.addEventListener('change', (e) => { st.pro = e.target.value; app.refresh(); });
  el.querySelector('#r-svc')?.addEventListener('change', (e) => { st.svc = e.target.value; app.refresh(); });
  el.querySelector('#r-met')?.addEventListener('change', (e) => { st.method = e.target.value; app.refresh(); });
  el.querySelectorAll('[data-cf]').forEach((b) => b.onclick = () => { st.cashf = b.dataset.cf; app.refresh(); });
  el.querySelectorAll('[data-rt]').forEach((b) => b.onclick = () => { st.tab = b.dataset.rt; app.refresh(); });
  el.querySelector('#r-clear')?.addEventListener('click', () => { st.pro = 'todas'; st.svc = 'todos'; st.method = 'todas'; st.cashf = 'todos'; app.refresh(); });
  el.querySelector('#r-more')?.addEventListener('click', () => { st.lim += 100; app.refresh(); });
  el.querySelector('#r-xlsx')?.addEventListener('click', () => exportXlsx(app, list));
  el.querySelector('#r-pdf')?.addEventListener('click', () => window.print());
  el.querySelector('#r-csv')?.addEventListener('click', () => {
    const rows = [['Data', 'Início', 'Cliente', 'Telefone', 'Serviço', 'Profissional', 'Status', 'Origem', 'Valor', 'Forma', 'Pagamento', 'Comissão']];
    sortBy(list, 'date', 'start').forEach((a) => rows.push([fmtDate(a.date), a.start, a.clientName, a.clientPhone, a.serviceName, a.professionalName, a.status, a.origin, String(a.checkout?.total ?? a.price ?? 0).replace('.', ','), a.checkout?.method || '', a.checkout?.paidStatus || '', String(a.commissionValue ?? '').replace('.', ',')]));
    downloadFile(`atendimentos-${st.from}-a-${st.to}.csv`, toCSV(rows), 'text/csv;charset=utf-8');
  });
}
export { firstName };

// ---------------------------------------------------------------- filtros
const ML = (k) => PAY_METHODS[k] || k || '—';
/** Formas de pagamento de um atendimento (linhas do Recebido; atendimentos antigos têm só "method"). */
export function payLinesOf(a) {
  const c = a.checkout; if (!c || c.paidStatus === 'pendente') return [];
  if (c.payments?.length) return c.payments;
  const due = round2((c.total || 0) - (c.deposit || 0) + (c.tip || 0));
  return due > 0 ? [{ method: c.method || 'pix', amount: due, installments: 1, fee: 0 }] : [];
}
const hasCash = (lines) => lines.some((l) => l.method === 'dinheiro');
function passPay(lines) {
  if (st.method !== 'todas' && !lines.some((l) => l.method === st.method)) return false;
  if (st.cashf === 'com' && !hasCash(lines)) return false;
  if (st.cashf === 'sem' && hasCash(lines)) return false;
  return true;
}
function passAppt(a) {
  if (st.pro !== 'todas' && a.professionalId !== st.pro) return false;
  if (st.svc !== 'todos' && a.serviceId !== st.svc) return false;
  if (st.method !== 'todas' || st.cashf !== 'todos') { if (a.status !== 'concluido' || !passPay(payLinesOf(a))) return false; }
  return true;
}
function salesIn() {
  if (st.svc !== 'todos') return []; // filtro de serviço: vendas avulsas não entram
  return S.sales.filter((x) => x.date >= st.from && x.date <= st.to && (st.pro === 'todas' || x.sellerId === st.pro) && passPay(x.payments || []));
}
function filterText(app) {
  return [st.pro !== 'todas' ? app.proName(st.pro) : '', st.svc !== 'todos' ? app.service(st.svc)?.name : '', st.method !== 'todas' ? ML(st.method) : '', st.cashf === 'com' ? 'com dinheiro' : st.cashf === 'sem' ? 'sem dinheiro' : ''].filter(Boolean).join(' · ');
}

// ---------------------------------------------------------------- dados de cada aba (também usados no Excel)
function receipts(done) {
  const rows = [];
  for (const a of done) for (const l of payLinesOf(a)) rows.push({ date: a.checkout?.at ? ymdOf(a.checkout.at) : a.date, who: a.clientName, what: a.serviceName, pro: a.professionalName, method: l.method, amount: Number(l.amount) || 0, fee: Number(l.fee) || 0, inst: l.installments || 1, kind: 'Atendimento' });
  for (const x of salesIn()) for (const l of x.payments || []) rows.push({ date: x.date, who: x.clientName || 'Balcão', what: (x.lines || []).map((p) => `${p.name} ×${p.qty}`).join(', '), pro: x.sellerName || '', method: l.method, amount: Number(l.amount) || 0, fee: Number(l.fee) || 0, inst: l.installments || 1, kind: 'Venda' });
  return sortBy(rows.filter((r) => st.method === 'todas' || r.method === st.method), 'date');
}
const ymdOf = (ts) => { const d = new Date(ts); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
function discounts(done) {
  return done.filter((a) => (a.checkout?.discount || 0) > 0 || a.checkout?.courtesy).map((a) => ({ date: a.date, who: a.clientName, what: a.serviceName, pro: a.professionalName, value: Number(a.checkout.discount) || 0, kind: a.checkout.courtesy ? 'Cortesia' : 'Desconto', reason: a.checkout.courtesy || a.checkout.discountReason || 'Sem motivo informado', full: round2((a.checkout.service || 0) + (a.checkout.discount || 0)) }));
}
function productsSold(done) {
  const map = new Map();
  const add = (l, seller, kind) => { const k = l.productId || l.name; const m = map.get(k) || { name: l.name, qty: 0, rev: 0, cost: 0, sellers: {} }; m.qty += Number(l.qty) || 0; m.rev += (Number(l.price) || 0) * (Number(l.qty) || 0); m.cost += (Number(l.cost ?? S.products.find((p) => p.id === l.productId)?.cost) || 0) * (Number(l.qty) || 0); m.sellers[seller || '—'] = (m.sellers[seller || '—'] || 0) + (Number(l.price) || 0) * (Number(l.qty) || 0); map.set(k, m); };
  for (const a of done) for (const l of a.checkout?.products || []) add(l, a.professionalName, 'ap');
  for (const x of salesIn()) for (const l of x.lines || []) add(l, x.sellerName, 'sale');
  return [...map.values()].map((m) => ({ ...m, rev: round2(m.rev), cost: round2(m.cost), margin: round2(m.rev - m.cost) })).sort((a, b) => b.rev - a.rev);
}
function materialBySvc(done) {
  return [...groupBy(done, (a) => a.serviceName)].map(([k, v]) => { const rev = sum(v, (a) => a.checkout?.service ?? a.price); const mat = sum(v, (a) => a.checkout?.materialCost || 0); return { k, n: v.length, rev: round2(rev), mat: round2(mat), per: v.length ? round2(mat / v.length) : 0, m: rev ? Math.round(((rev - mat) / rev) * 100) : 0 }; }).sort((a, b) => b.mat - a.mat);
}

const tbl = (headCols, rows, foot) => `<div class="table-wrap"><table class="tbl"><thead><tr>${headCols.map((h) => `<th class="${h.startsWith('#') ? 'num' : ''}">${h.replace(/^#/, '')}</th>`).join('')}</tr></thead><tbody>${rows.join('') || `<tr><td colspan="${headCols.length}" class="muted">Nada no período com esses filtros.</td></tr>`}</tbody>${foot ? `<tfoot>${foot}</tfoot>` : ''}</table></div>`;
const card = (title, body, extra = '') => `<div class="card"><div class="card-h"><h3>${title}</h3>${extra}</div><div class="card-b">${body}</div></div>`;

const TABS = {
  recebimentos(app, done) {
    const r = receipts(done);
    const by = Object.keys(PAY_METHODS).map((k) => { const l = r.filter((x) => x.method === k); return { k, n: l.length, v: round2(sum(l, (x) => x.amount)), fee: round2(sum(l, (x) => x.fee)) }; }).filter((x) => x.n);
    const tot = round2(sum(r, (x) => x.amount)), fee = round2(sum(r, (x) => x.fee));
    const cash = round2(sum(r.filter((x) => x.method === 'dinheiro'), (x) => x.amount));
    const parc = r.filter((x) => x.method === 'credito' && x.inst > 1);
    const days = [...groupBy(r, (x) => x.date)].sort((a, b) => a[0].localeCompare(b[0]));
    const mx = Math.max(1, ...by.map((x) => x.v));
    return `<div class="kpis">
        <div class="card kpi"><span class="k-label">${icon('dollar')} Recebido</span><span class="k-val">${money(tot)}</span><span class="k-sub">${r.length} pagamento(s)</span></div>
        <div class="card kpi"><span class="k-label">${icon('card')} Taxas de cartão</span><span class="k-val">${money(fee)}</span><span class="k-sub">líquido ${money(tot - fee)}</span></div>
        <div class="card kpi"><span class="k-label">${icon('cash')} Em dinheiro</span><span class="k-val">${money(cash)}</span><span class="k-sub">sem dinheiro ${money(tot - cash)}</span></div>
        <div class="card kpi"><span class="k-label">${icon('card')} Parcelado</span><span class="k-val">${money(sum(parc, (x) => x.amount))}</span><span class="k-sub">${parc.length} venda(s) no crédito parcelado</span></div>
      </div>
      <div class="dash-grid">
        ${card('Por forma de pagamento', `<div class="hbar">${by.map((x) => `<div class="hbar-row"><span>${ML(x.k)}</span><div class="hbar-track"><div class="hbar-fill" style="width:${(x.v / mx) * 100}%"></div></div><span class="right small"><b>${money(x.v)}</b> <span class="muted">${tot ? pct((x.v / tot) * 100) : ''}</span></span></div>`).join('') || empty('Sem recebimentos.', 'card')}</div>
          ${tbl(['Forma', '#Qtd', '#Bruto', '#Taxa', '#Líquido'], by.map((x) => `<tr><td>${ML(x.k)}</td><td class="num">${x.n}</td><td class="num">${money(x.v)}</td><td class="num">${money(x.fee)}</td><td class="num"><b>${money(x.v - x.fee)}</b></td></tr>`), by.length ? `<tr><th>Total</th><th class="num">${r.length}</th><th class="num">${money(tot)}</th><th class="num">${money(fee)}</th><th class="num">${money(tot - fee)}</th></tr>` : '')}`)}
        ${card('Dia a dia', '<div class="r-scroll">' + tbl(['Dia', ...Object.keys(PAY_METHODS).filter((k) => by.some((b) => b.k === k)).map((k) => '#' + ML(k)), '#Total'], days.map(([d, l]) => `<tr><td class="nowrap">${fmtDate(d, { short: true })}</td>${Object.keys(PAY_METHODS).filter((k) => by.some((b) => b.k === k)).map((k) => `<td class="num">${money(sum(l.filter((x) => x.method === k), (x) => x.amount))}</td>`).join('')}<td class="num"><b>${money(sum(l, (x) => x.amount))}</b></td></tr>`)) + '</div>')}
      </div>
      ${card(`Pagamentos (${r.length})`, tbl(['Dia', 'Cliente', 'O quê', 'Profissional', 'Forma', '#Valor', '#Taxa'], r.slice(-st.lim).reverse().map((x) => `<tr><td class="nowrap">${fmtDate(x.date, { short: true })}</td><td>${esc(x.who)}</td><td class="small">${esc(x.what)}${x.kind === 'Venda' ? ' <span class="badge pink">venda</span>' : ''}</td><td class="small">${esc(x.pro)}</td><td class="nowrap">${ML(x.method)}${x.inst > 1 ? ` ${x.inst}x` : ''}</td><td class="num">${money(x.amount)}</td><td class="num muted">${x.fee ? money(x.fee) : '—'}</td></tr>`)) + (r.length > st.lim ? `<div class="center mt-s no-print"><button class="btn btn-ghost btn-sm" id="r-more">Ver mais (${r.length - st.lim} restantes)</button></div><p class="tiny muted center">O Excel leva todos.</p>` : ''))}`;
  },
  descontos(app, done) {
    const d = discounts(done);
    const disc = d.filter((x) => x.kind === 'Desconto'), court = d.filter((x) => x.kind === 'Cortesia');
    const byReason = [...groupBy(d, (x) => `${x.kind}: ${x.reason}`)].map(([k, v]) => ({ k, n: v.length, v: round2(sum(v, (x) => x.kind === 'Cortesia' ? x.full : x.value)) })).sort((a, b) => b.v - a.v);
    const byPro = [...groupBy(d, (x) => x.pro)].map(([k, v]) => ({ k, n: v.length, v: round2(sum(v, (x) => x.kind === 'Cortesia' ? x.full : x.value)) })).sort((a, b) => b.v - a.v);
    const gross = sum(done, (a) => (a.checkout?.service ?? a.price) + (a.checkout?.discount || 0));
    const lost = round2(sum(d, (x) => x.kind === 'Cortesia' ? x.full : x.value));
    return `<div class="kpis">
        <div class="card kpi"><span class="k-label">${icon('tag')} Descontos</span><span class="k-val">${money(sum(disc, (x) => x.value))}</span><span class="k-sub">${disc.length} atendimento(s)</span></div>
        <div class="card kpi"><span class="k-label">${icon('gift')} Cortesias</span><span class="k-val">${money(sum(court, (x) => x.full))}</span><span class="k-sub">${court.length} atendimento(s) sem cobrar</span></div>
        <div class="card kpi"><span class="k-label">${icon('percent')} Do faturamento</span><span class="k-val">${gross ? pct((lost / gross) * 100) : '—'}</span><span class="k-sub">deixou de entrar ${money(lost)}</span></div>
      </div>
      <div class="dash-grid">
        ${card('Por motivo', tbl(['Motivo', '#Vezes', '#Valor'], byReason.map((x) => `<tr><td>${esc(x.k)}</td><td class="num">${x.n}</td><td class="num"><b>${money(x.v)}</b></td></tr>`)))}
        ${card('Por profissional', tbl(['Profissional', '#Vezes', '#Valor'], byPro.map((x) => `<tr><td>${esc(x.k)}</td><td class="num">${x.n}</td><td class="num"><b>${money(x.v)}</b></td></tr>`)))}
      </div>
      ${card(`Lista (${d.length})`, tbl(['Dia', 'Cliente', 'Serviço', 'Profissional', 'Tipo', 'Motivo', '#Valor'], sortBy(d, '-date').map((x) => `<tr><td class="nowrap">${fmtDate(x.date, { short: true })}</td><td>${esc(x.who)}</td><td class="small">${esc(x.what)}</td><td class="small">${esc(x.pro)}</td><td><span class="badge ${x.kind === 'Cortesia' ? 'pink' : ''}">${x.kind}</span></td><td class="small">${esc(x.reason)}</td><td class="num">${money(x.kind === 'Cortesia' ? x.full : x.value)}</td></tr>`)))}`;
  },
  produtos(app, done) {
    const p = productsSold(done); const m = materialBySvc(done);
    const rev = round2(sum(p, (x) => x.rev)), cost = round2(sum(p, (x) => x.cost)), mat = round2(sum(m, (x) => x.mat));
    const sellers = {}; p.forEach((x) => Object.entries(x.sellers).forEach(([k, v]) => { sellers[k] = round2((sellers[k] || 0) + v); }));
    return `<div class="kpis">
        <div class="card kpi"><span class="k-label">${icon('tag')} Produtos vendidos</span><span class="k-val">${money(rev)}</span><span class="k-sub">${sum(p, (x) => x.qty)} unidade(s)</span></div>
        <div class="card kpi"><span class="k-label">${icon('dollar')} Lucro nos produtos</span><span class="k-val">${money(rev - cost)}</span><span class="k-sub">custo ${money(cost)} · margem ${rev ? pct(((rev - cost) / rev) * 100) : '—'}</span></div>
        <div class="card kpi"><span class="k-label">${icon('box')} Material gasto</span><span class="k-val">${money(mat)}</span><span class="k-sub">nos atendimentos do período</span></div>
      </div>
      <div class="dash-grid">
        ${card('Mais vendidos', tbl(['Produto', '#Qtd', '#Vendeu', '#Custo', '#Lucro'], p.map((x) => `<tr><td>${esc(x.name)}</td><td class="num">${x.qty}</td><td class="num">${money(x.rev)}</td><td class="num muted">${money(x.cost)}</td><td class="num"><b>${money(x.margin)}</b></td></tr>`)))}
        ${card('Quem vendeu', tbl(['Pessoa', '#Vendeu'], Object.entries(sellers).sort((a, b) => b[1] - a[1]).map(([k, v]) => `<tr><td>${esc(k)}</td><td class="num"><b>${money(v)}</b></td></tr>`)))}
      </div>
      ${card('Custo de material por serviço', tbl(['Serviço', '#Atend.', '#Faturou', '#Material', '#Por atend.', '#Margem'], m.map((x) => `<tr><td>${esc(x.k)}</td><td class="num">${x.n}</td><td class="num">${money(x.rev)}</td><td class="num">${money(x.mat)}</td><td class="num">${money(x.per)}</td><td class="num"><b>${x.m}%</b></td></tr>`)))}`;
  },
  caixa() {
    const list = sortBy(S.cash.filter((c) => c.date >= st.from && c.date <= st.to && c.counted), '-date');
    const days = sortBy(S.cashDays.filter((d) => d.date >= st.from && d.date <= st.to), '-date');
    return `<div class="dash-grid">
      ${card('Dias fechados', tbl(['Dia', 'Fechado por', '#Entradas', '#Saídas', 'Reaberto'], days.map((d) => `<tr><td>${fmtDate(d.date, { short: true })}</td><td>${d.closed ? esc(d.byName || '') : '<span class="badge warn">aberto</span>'}</td><td class="num">${money(d.in || 0)}</td><td class="num">${money(d.out || 0)}</td><td class="small">${(d.reopens || []).map((x) => esc(x.reason)).join('; ')}</td></tr>`)))}
      ${card('Caixas fechados', tbl(['Dia', 'Quem', 'Situação', '#Diferença', 'Observação'], list.map((c) => `<tr><td>${fmtDate(c.date, { short: true })}</td><td>${esc(c.name || '')}</td><td>${c.status === 'conferido' ? '<span class="badge ok">conferido</span>' : '<span class="badge warn">aguardando</span>'}</td><td class="num">${Math.abs(c.diffTotal || 0) < 0.01 ? 'confere' : money(c.diffTotal)}</td><td class="small">${esc([c.note, c.checkNote].filter(Boolean).join(' · '))}</td></tr>`)))}
    </div><p class="small muted">O Caixa do dia guarda os últimos 60 dias nesta tela.</p>`;
  },
};

// ---------------------------------------------------------------- exportar
function exportXlsx(app, list) {
  const done = list.filter((a) => a.status === 'concluido');
  const n = (v) => round2(Number(v) || 0);
  const info = [['Relatório', S.salon.name || 'Salão'], ['Período', `${fmtDate(st.from)} a ${fmtDate(st.to)}`], ['Filtros', filterText(app) || 'nenhum'], ['Gerado em', new Date().toLocaleString('pt-BR')]];
  const sheets = [
    { name: 'Resumo', rows: [['Item', 'Valor'], ...info, ['Atendimentos concluídos', done.length], ['Faturamento', n(sum(done, (a) => a.checkout?.total ?? a.price))], ['Serviços', n(sum(done, (a) => a.checkout?.service ?? a.price))], ['Produtos (no atendimento)', n(sum(done, (a) => sum(a.checkout?.products || [], (l) => l.price * l.qty)))], ['Vendas avulsas', n(sum(salesIn(), (x) => x.total))], ['Descontos', n(sum(done, (a) => a.checkout?.courtesy ? 0 : a.checkout?.discount || 0))], ['Gorjetas', n(sum(done, (a) => a.checkout?.tip || 0))], ['Comissões', n(sum(done, (a) => a.commissionValue || 0))], ['Material gasto', n(sum(done, (a) => a.checkout?.materialCost || 0))]] },
    { name: 'Atendimentos', rows: [['Data', 'Início', 'Cliente', 'Telefone', 'Serviço', 'Profissional', 'Status', 'Origem', 'Serviço (R$)', 'Desconto', 'Motivo', 'Produtos', 'Gorjeta', 'Total', 'Formas', 'Situação', 'Comissão', 'Material'],
      ...sortBy(list, 'date', 'start').map((a) => [fmtDate(a.date), a.start, a.clientName, a.clientPhone || '', a.serviceName, a.professionalName, a.status, a.origin || '', n(a.checkout?.service ?? a.price), n(a.checkout?.discount), a.checkout?.courtesy || a.checkout?.discountReason || '', n(sum(a.checkout?.products || [], (l) => l.price * l.qty)), n(a.checkout?.tip), n(a.checkout?.total ?? a.price), payLinesOf(a).map((l) => `${ML(l.method)}${l.installments > 1 ? ` ${l.installments}x` : ''} ${money(l.amount)}`).join(' + '), a.checkout?.paidStatus || '', n(a.commissionValue), n(a.checkout?.materialCost)])] },
    { name: 'Recebimentos', rows: [['Data', 'Tipo', 'Cliente', 'O quê', 'Profissional', 'Forma', 'Parcelas', 'Valor', 'Taxa', 'Líquido'], ...receipts(done).map((x) => [fmtDate(x.date), x.kind, x.who, x.what, x.pro, ML(x.method), x.inst, n(x.amount), n(x.fee), n(x.amount - x.fee)])] },
    { name: 'Descontos', rows: [['Data', 'Cliente', 'Serviço', 'Profissional', 'Tipo', 'Motivo', 'Valor'], ...discounts(done).map((x) => [fmtDate(x.date), x.who, x.what, x.pro, x.kind, x.reason, n(x.kind === 'Cortesia' ? x.full : x.value)])] },
    { name: 'Produtos', rows: [['Produto', 'Quantidade', 'Vendeu', 'Custo', 'Lucro'], ...productsSold(done).map((x) => [x.name, x.qty, x.rev, x.cost, x.margin])] },
    { name: 'Material por serviço', rows: [['Serviço', 'Atendimentos', 'Faturou', 'Material', 'Por atendimento', 'Margem %'], ...materialBySvc(done).map((x) => [x.k, x.n, x.rev, x.mat, x.per, x.m])] },
  ];
  if (app.can('finance')) sheets.push({ name: 'Caixa do dia', rows: [['Dia', 'Quem', 'Situação', 'Diferença', 'Observação'], ...sortBy(S.cash.filter((c) => c.date >= st.from && c.date <= st.to && c.counted), 'date').map((c) => [fmtDate(c.date), c.name || '', c.status, n(c.diffTotal), [c.note, c.checkNote].filter(Boolean).join(' · ')])] });
  downloadFile(`relatorio-${st.from}-a-${st.to}.xlsx`, xlsxBlob(sheets));
}
