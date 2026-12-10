import { multiUnit, unitsOf, proInUnit } from '../units.js';
import { S } from '../app.js';
import { esc, today, addDays, fmtDate, fmtDateRel, toMin, toHHMM, nowMin, weekStart, DOW_SHORT, parseYmd, MONTHS, STATUS, firstName, money, sortBy, sum } from '../util.js';
import { icon, empty } from '../ui.js';
import { hoursFor } from '../schedule.js';
import { openAppt, openApptForm, openBlockForm, removeBlock } from '../modals.js';

const st = { date: today(), mode: window.innerWidth < 760 ? 'lista' : 'dia', hidden: new Set(), weekPro: null, unit: '' };
const PX = 1.6; // pixels por minuto

function lanes(items) {
  // distribui eventos sobrepostos lado a lado
  const sorted = [...items].sort((a, b) => toMin(a.start) - toMin(b.start));
  let cluster = [], clusterEnd = -1;
  const flush = () => { const n = Math.max(...cluster.map((x) => x._lane)) + 1; cluster.forEach((x) => (x._lanes = n)); cluster = []; };
  for (const it of sorted) {
    const s = toMin(it.start), e = s + (Number(it.duration) || 30);
    if (cluster.length && s >= clusterEnd) flush(), clusterEnd = -1;
    const used = new Set(cluster.filter((c) => toMin(c.start) + (Number(c.duration) || 30) > s).map((c) => c._lane));
    let l = 0; while (used.has(l)) l++;
    it._lane = l; cluster.push(it); clusterEnd = Math.max(clusterEnd, e);
  }
  if (cluster.length) flush();
  return sorted;
}

function evHtml(a, app, top) {
  const h = Math.max(22, (Number(a.duration) || 30) * PX - 2);
  const w = 100 / (a._lanes || 1);
  const ic = [];
  if (a.origin === 'online') ic.push(icon('link', 12));
  if (a.confirmedByClient || a.status === 'confirmado') ic.push(icon('check', 12));
  if (a.checkout?.paidStatus === 'pendente') ic.push(`<span style="color:var(--warn)">${icon('dollar', 12)}</span>`);
  return `<div class="ag-ev s-${a.status}" data-appt="${a.id}" style="--c:${app.proColor(a.professionalId)};top:${top}px;height:${h}px;left:calc(${a._lane * w}% + 3px);right:auto;width:calc(${w}% - 6px)" title="${esc(`${a.start}–${a.end} ${a.clientName} · ${a.serviceName} (${STATUS[a.status]?.label})`)}">
    <div class="ev-ic">${ic.join('')}</div>
    <b>${esc(a.clientName)}</b><div class="t">${a.start}–${a.end} · ${esc(a.serviceName)}</div>${h > 60 && a.notes ? `<div class="t">${esc(a.notes)}</div>` : ''}</div>`;
}

function columnHtml({ app, pro, date, from, to, appts, blocks }) {
  const h = hoursFor(pro, date, S.salon);
  const ws = h.on ? toMin(h.start) : 9999, we = h.on ? toMin(h.end) : -1;
  const br = (h.breaks || []).map(([a, b]) => [toMin(a), toMin(b)]);
  let slots = '';
  for (let m = from; m < to; m += 15) {
    const off = m < ws || m >= we || br.some(([a, b]) => m >= a && m < b);
    slots += `<div class="ag-slot ${m % 60 === 45 ? 'hour' : ''} ${off ? 'off' : ''}" style="height:${15 * PX}px" data-slot="${pro.id}|${date}|${toHHMM(m)}"></div>`;
  }
  const evs = lanes(appts).map((a) => evHtml(a, app, (toMin(a.start) - from) * PX)).join('');
  const bks = blocks.map((b) => `<div class="ag-block" data-block="${b.id}" style="top:${(toMin(b.start) - from) * PX}px;height:${(toMin(b.end) - toMin(b.start)) * PX - 2}px">${icon('lock', 12)} ${esc(b.reason || 'Bloqueado')}</div>`).join('');
  const now = date === today() && nowMin() >= from && nowMin() <= to ? `<div class="ag-now" style="top:${(nowMin() - from) * PX}px"></div>` : '';
  const offLabel = !h.on ? `<div class="ag-block" style="top:8px;height:auto;left:8px;right:8px;text-align:center">${esc(h.reason || 'Folga')}</div>` : '';
  return `<div class="ag-col">${slots}${bks}${evs}${now}${offLabel}</div>`;
}

function rangeFor(pros, dates, appts) {
  let from = 24 * 60, to = 0;
  for (const p of pros) for (const d of dates) { const h = hoursFor(p, d, S.salon); if (h.on) { from = Math.min(from, toMin(h.start)); to = Math.max(to, toMin(h.end)); } }
  for (const a of appts) { from = Math.min(from, toMin(a.start)); to = Math.max(to, toMin(a.start) + (Number(a.duration) || 30)); }
  if (from >= to) { from = 8 * 60; to = 19 * 60; }
  from = Math.floor(from / 60) * 60; to = Math.ceil(to / 60) * 60;
  return [from, to];
}

export default {
  id: 'agenda', title: 'Agenda', short: 'Agenda', icon: 'calendar',
  perm: (app) => app.can('agendaAll') || !!S.myPro,
  actions: (app) => `${app.can('agendaEdit') ? `<button class="btn btn-ghost" id="ag-block" title="Bloquear horário" aria-label="Bloquear horário">${icon('lock')}<span class="hide-m"> Bloquear</span></button><button class="btn btn-primary" id="ag-new">${icon('plus')} <span class="hide-m">Agendar</span></button>` : ''}`,
  bindActions(el) {
    el.querySelector('#ag-new')?.addEventListener('click', () => openApptForm({ date: st.date }));
    el.querySelector('#ag-block')?.addEventListener('click', () => openBlockForm({ date: st.date }));
  },
  render(el, app, { params }) {
    if (params.date && params.date !== st._lastParam) { st.date = params.date; st._lastParam = params.date; }
    const units = multiUnit(S.salon, (m) => app.has(m)) && app.can('agendaAll') ? unitsOf(S.salon) : [];
    if (st.unit && !units.some((u) => u.id === st.unit)) st.unit = '';
    const all = app.visiblePros().filter((p) => p.active !== false && proInUnit(p, st.unit));
    if (!st.weekPro || !all.find((p) => p.id === st.weekPro)) st.weekPro = S.myPro && all.find((p) => p.id === S.myPro) ? S.myPro : all[0]?.id;
    const pros = all.filter((p) => !st.hidden.has(p.id));
    const isWeek = st.mode === 'semana';
    const ws = weekStart(st.date, 0);
    const dates = isWeek ? Array.from({ length: 7 }, (_, i) => addDays(ws, i)) : [st.date];
    const d = parseYmd(st.date);
    const label = isWeek ? `${fmtDate(dates[0], { short: true })} – ${fmtDate(dates[6], { short: true })}` : `${fmtDateRel(st.date)}${st.date === today() ? '' : ''}, ${d.getDate()} ${MONTHS[d.getMonth()].slice(0, 3).toLowerCase()}`;
    const visAppts = S.appts.filter((a) => a.status !== 'cancelado' && dates.includes(a.date));
    const dayAppts = visAppts.filter((a) => isWeek ? a.professionalId === st.weekPro : pros.some((p) => p.id === a.professionalId));
    const dayTotal = sum(dayAppts.filter((a) => a.status !== 'faltou'), (a) => a.checkout?.total ?? a.price);

    let body = '';
    if (!all.length) body = empty('Nenhuma profissional cadastrada.', 'team', app.can('team') ? '<a class="btn btn-primary" href="#/equipe">Cadastrar equipe</a>' : '');
    else if (st.mode === 'lista') {
      const groups = isWeek ? dates : [st.date];
      body = groups.map((dt) => {
        const list = sortBy(S.appts.filter((a) => a.date === dt && a.status !== 'cancelado' && pros.some((p) => p.id === a.professionalId)), 'start');
        const blocks = S.blocks.filter((b) => b.date === dt && pros.some((p) => p.id === b.professionalId));
        return `<div class="card mb day-list"><div class="card-h"><h3>${fmtDate(dt, { long: true })}</h3><span class="small muted">${list.length} atendimento(s)</span></div><div class="card-b"><div class="appt-list">
          ${list.length || blocks.length ? [...list.map((a) => ({ t: a.start, h: `<div class="appt-item" data-appt="${a.id}"><div class="appt-time"><b>${a.start}</b><span>${a.end}</span></div><div class="appt-bar" style="--c:${app.proColor(a.professionalId)}"></div><div class="appt-main"><b class="ellipsis">${esc(a.clientName)}</b><span class="ellipsis">${esc(a.serviceName)} · ${esc(firstName(a.professionalName))}</span></div><span class="badge ${STATUS[a.status]?.cls}">${STATUS[a.status]?.label}</span></div>` })),
            ...blocks.map((b) => ({ t: b.start, h: `<div class="appt-item" data-block="${b.id}"><div class="appt-time"><b>${b.start}</b><span>${b.end}</span></div><div class="appt-bar" style="--c:#bbb"></div><div class="appt-main"><b>${icon('lock', 14)} ${esc(b.reason || 'Bloqueado')}</b><span>${esc(app.proName(b.professionalId))}</span></div></div>` }))]
            .sort((a, b) => a.t.localeCompare(b.t)).map((x) => x.h).join('') : empty('Sem atendimentos.', 'calendar')}
        </div></div></div>`;
      }).join('');
    } else if (isWeek) {
      const pro = app.pro(st.weekPro);
      const [from, to] = rangeFor([pro], dates, dayAppts);
      let times = ''; for (let m = from; m < to; m += 60) times += `<div class="ag-time" style="height:${60 * PX}px">${toHHMM(m)}</div>`;
      body = `<div class="ag-wrap"><div class="ag-scroll" data-keep-scroll="ag"><div class="ag-grid" style="grid-template-columns:56px repeat(7, minmax(130px, 1fr))">
        <div class="ag-hcell corner"></div>
        ${dates.map((dt) => `<div class="ag-hcell ${dt === today() ? 'today' : ''}" data-goday="${dt}" style="cursor:pointer"><div><span>${DOW_SHORT[parseYmd(dt).getDay()]} ${dt.slice(8)}</span><span class="sub">${S.appts.filter((a) => a.date === dt && a.professionalId === pro.id && a.status !== 'cancelado').length} atend.</span></div></div>`).join('')}
        <div class="ag-times">${times}</div>
        ${dates.map((dt) => columnHtml({ app, pro, date: dt, from, to, appts: dayAppts.filter((a) => a.date === dt), blocks: S.blocks.filter((b) => b.date === dt && b.professionalId === pro.id) })).join('')}
      </div></div></div>`;
    } else {
      const [from, to] = rangeFor(pros, dates, dayAppts);
      let times = ''; for (let m = from; m < to; m += 60) times += `<div class="ag-time" style="height:${60 * PX}px">${toHHMM(m)}</div>`;
      body = pros.length ? `<div class="ag-wrap"><div class="ag-scroll" data-keep-scroll="ag"><div class="ag-grid" style="grid-template-columns:56px repeat(${pros.length}, minmax(170px, 1fr))">
        <div class="ag-hcell corner"></div>
        ${pros.map((p) => { const n = dayAppts.filter((a) => a.professionalId === p.id); return `<div class="ag-hcell"><span class="dot" style="--c:${p.color}"></span><div class="ellipsis">${esc(p.name)}<span class="sub">${n.length} atend. · ${hoursFor(p, st.date, S.salon).on ? `${hoursFor(p, st.date, S.salon).start}–${hoursFor(p, st.date, S.salon).end}` : 'folga'}</span></div></div>`; }).join('')}
        <div class="ag-times">${times}</div>
        ${pros.map((p) => columnHtml({ app, pro: p, date: st.date, from, to, appts: dayAppts.filter((a) => a.professionalId === p.id), blocks: S.blocks.filter((b) => b.date === st.date && b.professionalId === p.id) })).join('')}
      </div></div></div>` : empty('Selecione ao menos uma profissional.', 'team');
    }

    el.innerHTML = `
      <div class="ag-toolbar">
        <div class="ag-date">
          <button class="icon-btn sm" data-nav="-1" aria-label="Anterior">${icon('chevL')}</button>
          <span class="lbl">${label}<input type="date" id="ag-pick" value="${st.date}" aria-label="Escolher data"></span>
          <button class="icon-btn sm" data-nav="1" aria-label="Próximo">${icon('chevR')}</button>
        </div>
        ${st.date !== today() ? `<button class="btn btn-ghost btn-sm" data-today>Hoje</button>` : ''}
        <div class="seg">${[['dia', 'Dia'], ['semana', 'Semana'], ['lista', 'Lista']].map(([k, v]) => `<button data-mode="${k}" class="${st.mode === k ? 'on' : ''}">${v}</button>`).join('')}</div>
        ${isWeek && st.mode === 'semana' && all.length > 1 ? `<select id="ag-wpro" style="width:auto;min-height:36px;padding:6px 34px 6px 12px">${all.map((p) => `<option value="${p.id}" ${p.id === st.weekPro ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select>` : ''}
        <span class="small muted" style="margin-left:auto">${dayAppts.length} atendimento(s)${app.can('finance') || !app.can('agendaAll') ? ` · ${money(dayTotal)}` : ''}</span>
      </div>
      ${units.length ? `<div class="chips mb unit-chips"><button class="chip ${!st.unit ? 'on' : ''}" data-unit="">Todas as unidades</button>${units.map((u) => `<button class="chip ${st.unit === u.id ? 'on' : ''}" data-unit="${u.id}">${icon('map', 13)} ${esc(u.name)}</button>`).join('')}</div>` : ''}
      ${!isWeek && all.length > 1 ? `<div class="pro-filter mb">${all.map((p) => `<button class="pro-chip ${st.hidden.has(p.id) ? 'off' : 'on'}" data-pro="${p.id}" style="--c:${p.color}"><span class="dot" style="--c:${p.color};width:22px;height:22px"></span>${esc(firstName(p.name))}</button>`).join('')}</div>` : ''}
      ${body}
      <div class="legend"><span><span class="dot" style="background:var(--info)"></span>Tracejado = aguardando confirmação</span><span>${icon('link', 12)} agendou online</span><span>${icon('check', 12)} confirmado</span><span>${icon('dollar', 12)} pagamento pendente</span><span>Clique num horário vazio para agendar</span></div>`;

    const step = st.mode === 'semana' ? 7 : 1;
    el.querySelectorAll('[data-nav]').forEach((b) => b.onclick = () => { st.date = addDays(st.date, Number(b.dataset.nav) * step); app.refresh(); });
    el.querySelector('[data-today]')?.addEventListener('click', () => { st.date = today(); app.refresh(); });
    el.querySelector('#ag-pick').onchange = (e) => { if (e.target.value) { st.date = e.target.value; app.refresh(); } };
    el.querySelectorAll('[data-mode]').forEach((b) => b.onclick = () => { st.mode = b.dataset.mode; app.refresh(); });
    el.querySelector('#ag-wpro')?.addEventListener('change', (e) => { st.weekPro = e.target.value; app.refresh(); });
    el.querySelectorAll('[data-unit]').forEach((b) => b.onclick = () => { st.unit = b.dataset.unit; st.hidden.clear(); app.refresh(); });
    el.querySelectorAll('[data-pro]').forEach((b) => b.onclick = () => { const id = b.dataset.pro; st.hidden.has(id) ? st.hidden.delete(id) : st.hidden.add(id); if (st.hidden.size === all.length) st.hidden.delete(id); app.refresh(); });
    el.querySelectorAll('[data-goday]').forEach((b) => b.onclick = () => { st.date = b.dataset.goday; st.mode = 'dia'; app.refresh(); });
    el.querySelectorAll('[data-appt]').forEach((x) => x.onclick = (e) => { e.stopPropagation(); openAppt(x.dataset.appt); });
    el.querySelectorAll('[data-block]').forEach((x) => x.onclick = (e) => { e.stopPropagation(); const b = S.blocks.find((y) => y.id === x.dataset.block); if (b && app.can('agendaEdit')) removeBlock(b); });
    if (app.can('agendaEdit')) el.querySelectorAll('[data-slot]').forEach((x) => x.onclick = () => {
      if (x.classList.contains('off')) return;
      const [professionalId, date, start] = x.dataset.slot.split('|');
      openApptForm({ professionalId, date, start });
    });
    // rola até o horário atual na primeira abertura
    const sc = el.querySelector('.ag-scroll');
    if (sc && !st._scrolled) {
      st._scrolled = true;
      const nowEl = sc.querySelector('.ag-now');
      if (nowEl) sc.scrollTop = Math.max(0, parseFloat(nowEl.style.top) - 120);
    }
  },
};
