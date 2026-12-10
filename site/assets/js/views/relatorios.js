import { S } from '../app.js';
import { esc, money, sortBy, today, fmtDate, monthStart, monthEnd, addDays, addMonths, sum, groupBy, pct, DOW_SHORT, parseYmd, toMin, firstName, toCSV, downloadFile, daysBetween } from '../util.js';
import { icon, empty, toast } from '../ui.js';
import { openClient } from '../modals.js';
import { hoursFor } from '../schedule.js';

const st = { from: monthStart(today()), to: monthEnd(today()), preset: 'mes', pro: 'todas', cache: {} };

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
  id: 'relatorios', module: 'relatorios', title: 'Relatórios', icon: 'chart',
  perm: (app) => app.can('reports'),
  render(el, app, ctx = {}) {
    const presets = [['mes', 'Este mês'], ['anterior', 'Mês anterior'], ['3m', '3 meses'], ['ano', 'Este ano']];
    const all = loadRange(app);
    const head = `<div class="toolbar">
      <div class="chips">${presets.map(([k, v]) => `<button class="chip ${st.preset === k ? 'on' : ''}" data-p="${k}">${v}</button>`).join('')}</div>
      <div class="row"><input type="date" id="r-from" value="${st.from}" style="width:auto"><span class="muted">até</span><input type="date" id="r-to" value="${st.to}" style="width:auto"></div>
      ${app.can('agendaAll') ? `<select id="r-pro" style="width:auto"><option value="todas">Toda a equipe</option>${app.activePros().map((p) => `<option value="${p.id}" ${st.pro === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select>` : ''}
      <button class="btn btn-ghost btn-sm" id="r-csv">${icon('download', 15)} Exportar</button>
      <button class="btn btn-ghost btn-sm no-print" onclick="window.print()">${icon('print', 15)} Imprimir</button>
    </div>`;
    if (!all) { el.innerHTML = head + '<div class="center" style="padding:40px"><div class="spinner" style="margin:auto"></div></div>'; bind(el, app, []); return; }
    const list = all.filter((a) => st.pro === 'todas' || a.professionalId === st.pro);
    const done = list.filter((a) => a.status === 'concluido');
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
            <div class="appt-list mt-s">${sortBy(reviews, '-createdAt').slice(0, 12).map((r) => `<div class="appt-item" style="cursor:default"><b class="stars" style="width:70px">${'★'.repeat(r.score)}</b><div class="appt-main"><b class="ellipsis click-row" data-cl="${r.clientId || ''}">${esc(r.clientName || '')}</b><span class="ellipsis">${fmtDate(r.date, { short: true })} · ${esc(r.serviceName || '')} · ${esc(firstName(r.professionalName || ''))}${r.comment ? ` — “${esc(r.comment)}”` : ''}</span></div>${r.score <= 3 ? (r.handled ? '<span class="badge ok">tratada</span>' : `<button class="btn btn-ghost btn-sm" data-handle="${r.id}">Marcar como tratada</button>`) : ''}</div>`).join('')}</div>`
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
  el.querySelector('#r-csv').onclick = () => {
    const rows = [['Data', 'Início', 'Cliente', 'Telefone', 'Serviço', 'Profissional', 'Status', 'Origem', 'Valor', 'Forma', 'Pagamento', 'Comissão']];
    sortBy(list, 'date', 'start').forEach((a) => rows.push([fmtDate(a.date), a.start, a.clientName, a.clientPhone, a.serviceName, a.professionalName, a.status, a.origin, String(a.checkout?.total ?? a.price ?? 0).replace('.', ','), a.checkout?.method || '', a.checkout?.paidStatus || '', String(a.commissionValue ?? '').replace('.', ',')]));
    downloadFile(`atendimentos-${st.from}-a-${st.to}.csv`, toCSV(rows), 'text/csv;charset=utf-8');
  };
}
export { firstName };
