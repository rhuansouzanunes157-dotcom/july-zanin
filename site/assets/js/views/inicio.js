import { openProofs, pendingProofs } from '../proofs.js';
import { suggestedClients, blockLimit } from '../block.js';
import { S } from '../app.js';
import { esc, money, today, addDays, fmtDate, fmtDateRel, monthStart, monthEnd, addMonths, sum, sortBy, STATUS, birthdayKey, firstName, nowMin, toMin, DOW, MONTHS, parseYmd, pct } from '../util.js';
import { icon, empty, avatar, copyText } from '../ui.js';
import { openAppt, openApptForm, openClient } from '../modals.js';
import { matchesFor } from './espera.js';
import { auditFinance } from '../ledger.js';
import { dueSummary, pendingAll } from '../contas.js';
import { quickTour, quickSecs, fmtMin } from '../tour.js';
import { goalsCard, bindGoals, openGoals } from '../goals.js';
import { setupSteps } from './ajuda.js';

function setupCard(app) {
  if (!app.can('settings')) return '';
  try { if (localStorage.getItem(`jz_setup_hide_${S.user?.uid}`)) return ''; } catch {}
  const steps = setupSteps(app); const done = steps.filter((x) => x[1]).length;
  if (done === steps.length) return '';
  const next = steps.filter((x) => !x[1]).slice(0, 3);
  return `<div class="card card-pad setup-card" id="in-setup"><div class="row between wrap"><b>${icon('sparkle', 18)} Primeiros passos · ${done} de ${steps.length}</b><span class="row" style="gap:10px"><a href="#/ajuda" class="small">Ver todos</a><button class="link-btn small" id="su-hide">Ocultar</button></span></div>
    <div class="man-prog"><div style="width:${(done / steps.length) * 100}%"></div></div>
    <div class="su-next">${next.map(([t, , href, act]) => href ? `<a href="${href}" class="su-item">${icon('chevR', 15)} ${esc(t)}</a>` : `<button type="button" class="su-item" data-su="${act}">${icon('copy', 15)} ${esc(t)}</button>`).join('')}</div></div>`;
}
function greeting() { const h = new Date().getHours(); return h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite'; }

export default {
  id: 'inicio', title: 'Início', short: 'Início', icon: 'home',
  subtitle: () => fmtDate(today(), { long: true }),
  actions: (app) => app.can('agendaEdit') ? `<button class="btn btn-primary" id="q-new">${icon('plus')} <span class="hide-m">Novo agendamento</span></button>` : '',
  bindActions: (el) => { el.querySelector('#q-new')?.addEventListener('click', () => openApptForm()); },
  render(el, app, { params } = {}) {
    const t = today();
    const mine = !app.can('agendaAll');
    const appts = S.appts.filter((a) => !mine || a.professionalId === S.myPro);
    const todayList = sortBy(appts.filter((a) => a.date === t && a.status !== 'cancelado'), 'start');
    const ms = monthStart(t), me = monthEnd(t);
    const pms = addMonths(t, -1), pme = monthEnd(pms);
    const dayOfMonth = Number(t.slice(8));
    const pmeSame = pms.slice(0, 8) + String(Math.min(dayOfMonth, Number(pme.slice(8)))).padStart(2, '0');
    const doneIn = (a, b) => appts.filter((x) => x.status === 'concluido' && x.date >= a && x.date <= b);
    const revenue = (list) => sum(list, (x) => x.checkout?.total ?? x.price);
    const monthDone = doneIn(ms, t), prevDone = doneIn(pms, pmeSame);
    const monthRev = revenue(monthDone), prevRev = revenue(prevDone);
    const delta = prevRev ? ((monthRev - prevRev) / prevRev) * 100 : null;
    const todayRev = revenue(doneIn(t, t));
    const todayExpected = sum(todayList.filter((a) => a.status !== 'faltou'), (a) => a.checkout?.total ?? a.price);
    const monthAll = appts.filter((a) => a.date >= ms && a.date <= t);
    const noShow = monthAll.filter((a) => a.status === 'faltou').length;
    const noShowRate = monthAll.length ? (noShow / monthAll.length) * 100 : 0;
    const ticket = monthDone.length ? monthRev / monthDone.length : 0;
    const myComm = sum(monthDone, (a) => a.commissionValue || 0);
    const upcoming = sortBy(appts.filter((a) => (a.date > t || (a.date === t && toMin(a.start) >= nowMin())) && ['agendado', 'confirmado', 'aguardando_sinal'].includes(a.status)), 'date', 'start').slice(0, 8);
    // indicadores do mês
    const monthReviews = S.reviews.filter((r) => r.date >= ms && r.date <= t && (!mine || r.professionalId === S.myPro));
    const avgScore = monthReviews.length ? sum(monthReviews, (r) => r.score) / monthReviews.length : null;
    const lostRev = sum(monthAll.filter((a) => a.status === 'faltou'), (a) => a.price);
    const newClients = S.clients.filter((c) => c.createdAt && new Date(c.createdAt).toISOString().slice(0, 10) >= ms).length;
    const depositsIn = sum(S.finance.filter((f) => f.category === 'Sinal' && f.date >= ms), (f) => f.amount);
    const stars = (v) => `<span class="stars">${'★'.repeat(Math.round(v))}${'☆'.repeat(5 - Math.round(v))}</span>`;

    // últimos 14 dias (faturamento)
    const days = []; for (let i = 13; i >= 0; i--) days.push(addDays(t, -i));
    const dayRev = days.map((d) => revenue(doneIn(d, d)));
    const maxRev = Math.max(1, ...dayRev);

    // alertas
    const alerts = [];
    { const sug = app.can('clients') ? suggestedClients() : []; if (sug.length) alerts.push(`<a href="#/clientes?f=bloqueadas" class="alert warn" id="in-block">${icon('lock')}<div><b>${sug.length} cliente(s) com ${blockLimit()} faltas ou mais</b><br><span class="small">${sug.slice(0, 3).map((c) => esc(c.name)).join(', ')}${sug.length > 3 ? '…' : ''}. Veja se quer bloquear o agendamento online.</span></div></a>`); }
    if (app.can('stock')) {
      const low = S.products.filter((p) => p.active !== false && p.controls !== false && Number(p.stock) <= Number(p.minStock || 0));
      if (low.length) alerts.push(`<a href="#/estoque" class="alert warn">${icon('box')}<div><b>${low.length} produto(s) com estoque baixo</b><br><span class="small">${low.slice(0, 4).map((p) => esc(p.name)).join(', ')}</span></div></a>`);
    }
    if (app.can('finance')) {
      const issues = auditFinance();
      if (issues.length) alerts.unshift(`<a href="#/financeiro?tab=conferencia" class="alert err">${icon('shield')}<div><b>Conferência do caixa: ${issues.length} ponto(s) para resolver</b><br><span class="small">${issues.slice(0, 2).map((i) => esc(i.title)).join(' · ')}</span></div></a>`);
    } else if (app.can('checkout')) {
      const nc = S.appts.filter((a) => a.status === 'concluido' && !a.checkout && !a.packageId);
      if (nc.length) alerts.unshift(`<a href="#/agenda" class="alert err">${icon('dollar')}<div><b>${nc.length} atendimento(s) concluído(s) sem pagamento registrado</b><br><span class="small">${nc.slice(0, 3).map((a) => esc(a.clientName)).join(', ')}</span></div></a>`);
    }
    if (app.can('finance')) {
      const ds = dueSummary();
      if (ds.payLate.length) alerts.unshift(`<a href="#/financeiro?tab=pagar" class="alert err">${icon('alert')}<div><b>${ds.payLate.length} conta(s) a pagar atrasada(s) · ${money(ds.payLateSum)}</b><br><span class="small">${ds.payLate.slice(0, 3).map((f) => esc(f.description)).join(' · ')}</span></div></a>`);
      if (ds.paySoon.length) alerts.push(`<a href="#/financeiro?tab=pagar" class="alert warn">${icon('clock')}<div><b>${ds.paySoon.length} conta(s) vencendo nos próximos 3 dias · ${money(ds.paySoonSum)}</b><br><span class="small">${ds.paySoon.slice(0, 3).map((f) => `${esc(f.description)} (${fmtDate(f.date, { short: true })})`).join(' · ')}</span></div></a>`);
      const pend = pendingAll('in');
      if (pend.length) alerts.push(`<a href="#/financeiro?tab=receber" class="alert">${icon('wallet')}<div><b>${money(sum(pend, (f) => f.amount))} a receber</b><br><span class="small">${pend.length} lançamento(s) pendente(s)${ds.recLate.length ? ` · ${ds.recLate.length} atrasado(s)` : ''}</span></div></a>`);
    }
    if (app.can('whatsapp') && S.salon.wa?.enabled) {
      const st = S.waStatus;
      const stale = !st?.workerSeen || Date.now() - st.workerSeen > 10 * 60000;
      if (!st || st.state !== 'open' || stale) alerts.push(`<a href="#/whatsapp" class="alert err">${icon('whatsapp')}<div><b>WhatsApp desconectado</b><br><span class="small">Mensagens automáticas paradas. Toque para reconectar.</span></div></a>`);
      const errs = S.messages.filter((m) => m.status === 'erro' && m.createdAt > Date.now() - 86400000).length;
      if (errs) alerts.push(`<a href="#/whatsapp?tab=historico" class="alert warn">${icon('alert')}<div><b>${errs} mensagem(ns) com erro nas últimas 24h</b></div></a>`);
    }
    const holds = appts.filter((a) => a.status === 'aguardando_sinal');
    if (holds.length && (app.can('checkout') || app.can('agendaEdit'))) alerts.unshift(`<div class="alert warn">${icon('pix')}<div class="grow"><b>${holds.length} reserva(s) aguardando sinal</b>${holds.slice(0, 4).map((a) => `<div class="small click-row" data-appt="${a.id}">${esc(firstName(a.clientName))} · ${fmtDateRel(a.date)} ${a.start} · ${money(a.deposit?.amount)}</div>`).join('')}</div></div>`);
    if (app.can('agendaEdit')) {
      const wl = S.waitlist.filter((w) => w.status === 'ativa');
      const withSlot = wl.filter((w) => matchesFor(w, app, 1).length);
      if (withSlot.length) alerts.push(`<a href="#/espera" class="alert pink">${icon('hourglass')}<div><b>${withSlot.length} pessoa(s) da lista de espera com vaga disponível</b><br><span class="small">Avise antes que outra pessoa pegue o horário.</span></div></a>`);
      else if (wl.length) alerts.push(`<a href="#/espera" class="alert">${icon('hourglass')}<div><b>${wl.length} na lista de espera</b><br><span class="small">Avisamos quando abrir um horário compatível.</span></div></a>`);
    }
    if (app.can('reports') || app.can('clients')) {
      const bad = S.reviews.filter((r) => r.score <= 3 && r.createdAt > Date.now() - 7 * 86400000 && !r.handled);
      if (bad.length) alerts.unshift(`<a href="#/relatorios?tab=satisfacao" class="alert err">${icon('star')}<div><b>${bad.length} avaliação(ões) baixa(s) na semana</b><br><span class="small">${bad.slice(0, 3).map((r) => `${esc(firstName(r.clientName))}: ${r.score}★`).join(' · ')}</span></div></a>`);
    }
    const pendingConfirm = todayList.concat(appts.filter((a) => a.date === addDays(t, 1))).filter((a) => a.status === 'agendado').length;

    // aniversariantes (7 dias)
    const bdays = [];
    if (app.can('clients')) {
      for (let i = 0; i < 7; i++) {
        const d = addDays(t, i), k = d.slice(5);
        S.clients.filter((c) => birthdayKey(c.birthday) === k).forEach((c) => bdays.push({ c, d }));
      }
    }

    // ranking de profissionais no mês (admin)
    let ranking = '';
    if (app.can('reports') && app.can('agendaAll')) {
      const rows = app.activePros().map((p) => {
        const rv = monthReviews.filter((r) => r.professionalId === p.id);
        return { p, v: revenue(monthDone.filter((a) => a.professionalId === p.id)), n: monthDone.filter((a) => a.professionalId === p.id).length, f: monthAll.filter((a) => a.professionalId === p.id && a.status === 'faltou').length, sc: rv.length ? sum(rv, (r) => r.score) / rv.length : null };
      }).sort((a, b) => b.v - a.v);
      const mx = Math.max(1, ...rows.map((r) => r.v));
      ranking = `<div class="card"><div class="card-h"><h3>${icon('award')} Ranking da equipe no mês</h3><a href="#/relatorios" class="small">Relatórios</a></div><div class="card-b"><div class="hbar">
        ${rows.map((r, i) => `<div class="hbar-row"><span class="ellipsis">${i < 3 && r.v ? ['🥇', '🥈', '🥉'][i] : '<span class="dot" style="--c:' + r.p.color + '"></span>'} ${esc(firstName(r.p.name))}</span><div class="hbar-track"><div class="hbar-fill" style="width:${(r.v / mx) * 100}%;--c:${r.p.color}"></div></div><span class="right small"><b>${money(r.v)}</b><br><span class="muted">${r.n} atend.${r.sc != null ? ` · ${r.sc.toFixed(1)}★` : ''}${r.f ? ` · ${r.f} falta(s)` : ''}</span></span></div>`).join('')}
      </div></div></div>`;
      const topSvc = [...monthDone.reduce((m, a) => m.set(a.serviceName, { n: (m.get(a.serviceName)?.n || 0) + 1, v: (m.get(a.serviceName)?.v || 0) + (a.checkout?.service ?? a.price) }), new Map())].sort((a, b) => b[1].v - a[1].v).slice(0, 5);
      if (topSvc.length) ranking += `<div class="card"><div class="card-h"><h3>${icon('scissors')} Serviços mais vendidos no mês</h3></div><div class="card-b"><div class="appt-list">${topSvc.map(([k, x], i) => `<div class="appt-item" style="cursor:default"><span class="rank-n">${i + 1}</span><div class="appt-main"><b class="ellipsis">${esc(k)}</b><span>${x.n} atendimento(s)</span></div><b>${money(x.v)}</b></div>`).join('')}</div></div></div>`;
    }

    const apptRow = (a, showDate) => `<div class="appt-item" data-appt="${a.id}">
      <div class="appt-time"><b>${a.start}</b><span>${showDate ? fmtDateRel(a.date) : a.end}</span></div>
      <div class="appt-bar" style="--c:${app.proColor(a.professionalId)}"></div>
      <div class="appt-main"><b class="ellipsis">${esc(a.clientName)}</b><span class="ellipsis">${esc(a.serviceName)}${mine ? '' : ` · ${esc(firstName(a.professionalName))}`}</span></div>
      <span class="badge ${STATUS[a.status]?.cls}">${STATUS[a.status]?.label}</span></div>`;

    const tourKey = `jz_tour_${S.user?.uid}`;
    let showTour = false; try { showTour = !localStorage.getItem(tourKey); } catch {}
    if (app.can('finance') && pendingProofs().length) alerts.unshift(`<a href="#/inicio" class="alert warn" id="in-proofs">${icon('image')}<div><b>${pendingProofs().length} comprovante(s) de Pix a conferir</b><br><span class="small">${pendingProofs().slice(0, 3).map((p) => `${esc(p.clientName)} · ${money(p.expected)}`).join(' · ')}</span></div></a>`);
    el.innerHTML = `
      ${showTour ? `<div class="card tour-offer">${icon('sparkle', 22)}<div class="grow"><b>Novo por aqui?</b><span class="small muted">Faça o tour rápido (cerca de ${fmtMin(quickSecs(app))}) com o essencial do seu dia a dia. Depois, o botão ? de cada tela explica aquela tela por completo.</span></div><button class="btn btn-primary btn-sm" id="tour-go">${icon('play', 16)} Fazer o tour</button><button class="btn btn-ghost btn-sm" id="tour-no">Agora não</button></div>` : ''}
      ${setupCard(app)}
      <div class="hello"><h2>${greeting()}, ${esc(firstName(S.me?.name))}! 💕</h2>
        <p>${todayList.length ? `Hoje ${mine ? 'você tem' : 'o salão tem'} <b>${todayList.length}</b> atendimento(s)${pendingConfirm ? ` · ${pendingConfirm} de hoje e amanhã sem confirmação da cliente` : ''}.` : 'Nenhum atendimento hoje até agora.'}</p></div>
      <div class="kpis">
        <div class="card kpi"><span class="k-label">${icon('calendar')} Atendimentos hoje</span><span class="k-val">${todayList.length}</span><span class="k-sub">${todayList.filter((a) => a.status === 'concluido').length} concluído(s)</span></div>
        ${app.can('finance') || mine ? `
        <div class="card kpi k-hero"><span class="k-label">${icon('dollar')} ${mine ? 'Meu faturamento no mês' : 'Faturamento do mês'}</span><span class="k-val">${money(monthRev)}</span><span class="k-sub">${delta == null ? 'sem base no mês anterior' : `<span class="${delta >= 0 ? 'trend-up' : 'trend-down'}">${delta >= 0 ? '▲' : '▼'} ${pct(Math.abs(delta))}</span> vs. mesmo período de ${MONTHS[parseYmd(pms).getMonth()].toLowerCase()}`}</span></div>
        <div class="card kpi"><span class="k-label">${icon(mine ? 'percent' : 'wallet')} ${mine ? 'Minha comissão no mês' : 'Hoje'}</span><span class="k-val">${money(mine ? myComm : todayRev)}</span><span class="k-sub">${mine ? `${monthDone.length} atendimento(s) concluído(s)` : `previsto ${money(todayExpected)}`}</span></div>` : `
        <div class="card kpi"><span class="k-label">${icon('check')} Confirmados hoje</span><span class="k-val">${todayList.filter((a) => a.status === 'confirmado').length}</span><span class="k-sub">de ${todayList.length}</span></div>
        <div class="card kpi"><span class="k-label">${icon('clock')} Próximos 7 dias</span><span class="k-val">${appts.filter((a) => a.date > t && a.date <= addDays(t, 7) && ['agendado', 'confirmado'].includes(a.status)).length}</span><span class="k-sub">agendamentos</span></div>`}
        <div class="card kpi"><span class="k-label">${icon('trend')} Ticket médio</span><span class="k-val">${money(ticket)}</span><span class="k-sub">faltas no mês: ${pct(noShowRate)}</span></div>
      </div>
      ${!mine && app.can('reports') ? `<div class="card ind-row">
        <div><span>${icon('ban', 15)} Faltas no mês</span><b>${noShow}</b><small>${pct(noShowRate)} · ${money(lostRev)} perdidos</small></div>
        <div><span>${icon('star', 15)} Satisfação</span><b>${avgScore != null ? `${avgScore.toFixed(1)} ${stars(avgScore)}` : '—'}</b><small>${monthReviews.length} avaliação(ões)</small></div>
        <div><span>${icon('users', 15)} Clientes novas</span><b>${newClients}</b><small>neste mês</small></div>
        <div><span>${icon('pix', 15)} Sinais recebidos</span><b>${money(depositsIn)}</b><small>garantia contra faltas</small></div>
      </div>` : ''}
      <div class="dash-grid">
        <div class="dash-col">
          <div class="card"><div class="card-h"><h3>Agenda de hoje</h3><a href="#/agenda" class="small">Ver agenda completa</a></div>
            <div class="card-b"><div class="appt-list">${todayList.length ? todayList.map((a) => apptRow(a)).join('') : empty('Dia livre por enquanto.', 'calendar')}</div></div></div>
          ${app.can('finance') || mine ? `<div class="card"><div class="card-h"><h3>Faturamento — últimos 14 dias</h3><span class="small muted">${money(sum(dayRev))}</span></div><div class="card-b">
            <div class="bars">${dayRev.map((v, i) => `<div class="b ${days[i] === t ? 'today' : ''}" style="height:${Math.max(2, (v / maxRev) * 100)}%" title="${fmtDate(days[i])}: ${money(v)}"></div>`).join('')}</div>
            <div class="bars-x">${days.map((d) => `<span>${DOW[parseYmd(d).getDay()][0]}</span>`).join('')}</div></div></div>` : ''}
          ${goalsCard()}
          ${ranking}
        </div>
        <div class="dash-col">
          ${alerts.length ? `<div class="stack">${alerts.join('')}</div>` : ''}
          <div class="card"><div class="card-h"><h3>Próximos</h3></div><div class="card-b"><div class="appt-list">${upcoming.length ? upcoming.map((a) => apptRow(a, true)).join('') : empty('Nada agendado.', 'clock')}</div></div></div>
          ${bdays.length ? `<div class="card"><div class="card-h"><h3>${icon('cake')} Aniversariantes da semana</h3></div><div class="card-b"><div class="appt-list">
            ${bdays.map(({ c, d }) => `<div class="appt-item" data-client="${c.id}">${avatar(c.name, '#E07A9B', 34)}<div class="appt-main"><b>${esc(c.name)}</b><span>${d === t ? '🎉 Hoje!' : fmtDateRel(d)}</span></div></div>`).join('')}
          </div></div></div>` : ''}
          <div class="card card-pad">
            <div class="row between"><div><b>Link de agendamento online</b><div class="small muted">Coloque na bio do Instagram e no WhatsApp</div></div>
            <button class="btn btn-soft btn-sm" id="copy-link">${icon('copy', 16)} Copiar</button></div>
          </div>
        </div>
      </div>`;
    el.querySelector('#in-proofs')?.addEventListener('click', (e) => { e.preventDefault(); openProofs(app); });
    el.querySelector('#tour-go')?.addEventListener('click', () => quickTour(app));
    el.querySelector('#tour-no')?.addEventListener('click', () => { try { localStorage.setItem(tourKey, '1'); } catch {} app.refresh(); });
    el.querySelectorAll('[data-appt]').forEach((x) => x.onclick = (e) => { e.stopPropagation(); openAppt(x.dataset.appt); });
    el.querySelectorAll('[data-client]').forEach((x) => x.onclick = () => openClient(x.dataset.client));
    bindGoals(el);
    if (params?.goals) { history.replaceState(null, '', '#/inicio'); setTimeout(() => openGoals(), 200); }
    el.querySelector('[data-su="copy"]')?.addEventListener('click', () => { copyText(app.bookingUrl(), 'Link copiado! Cole na bio do Instagram.'); try { localStorage.setItem('jz_link_copied', '1'); } catch {} app.refresh(); });
    el.querySelector('#su-hide')?.addEventListener('click', () => { try { localStorage.setItem(`jz_setup_hide_${S.user?.uid}`, '1'); } catch {} app.refresh(); });
    el.querySelector('#copy-link').onclick = () => copyText(app.bookingUrl(), 'Link copiado!');
  },
};
