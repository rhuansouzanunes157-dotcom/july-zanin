// Lista de espera: clientes que querem um horário que ainda não existe
import { S } from '../app.js';
import { esc, today, addDays, fmtDate, fmtDateRel, sortBy, phoneFmt, phoneKey, phoneValid, maskPhoneInput, firstName, waLink, toMin, renderTemplate, apptVars, fmtDateTime } from '../util.js';
import { icon, empty, modal, toast, busy, confirmDialog, formData } from '../ui.js';
import { hoursFor, freeStarts, lockTimes } from '../schedule.js';
import { friendlyError } from '../data.js';
import { openApptForm, queueMessage } from '../modals.js';

export const PERIODS = { qualquer: 'Qualquer horário', manha: 'Manhã', tarde: 'Tarde', noite: 'Noite' };
export const inPeriod = (t, p) => { const m = toMin(t); return p === 'manha' ? m < 720 : p === 'tarde' ? m >= 720 && m < 1080 : p === 'noite' ? m >= 1080 : true; };
const st = { show: 'ativas' };

function busySet(proId, date) {
  const set = new Set();
  for (const a of S.appts) if (a.professionalId === proId && a.date === date && !['cancelado', 'faltou'].includes(a.status)) lockTimes(a.start, a.duration).forEach((t) => set.add(t));
  for (const b of S.blocks) if ((b.professionalId === proId || b.professionalId === 'all') && b.date === date) lockTimes(b.start, toMin(b.end) - toMin(b.start)).forEach((t) => set.add(t));
  return set;
}

// Primeiros horários livres que servem para o pedido
export function matchesFor(w, app, limit = 4) {
  const svc = app.service(w.serviceId);
  if (!svc) return [];
  const pros = (w.professionalId && w.professionalId !== 'any' ? [app.pro(w.professionalId)] : app.activePros().filter((p) => (svc.professionalIds || []).includes(p.id))).filter(Boolean);
  const from = w.dateFrom > today() ? w.dateFrom : today();
  const to = w.dateTo && w.dateTo < addDays(today(), 60) ? w.dateTo : addDays(from, 14);
  const out = [];
  for (let d = from; d <= to && out.length < limit; d = addDays(d, 1)) {
    for (const p of pros) {
      if (hoursFor(p, d, S.salon).on === false) continue;
      const free = freeStarts({ pro: p, date: d, duration: svc.duration, busy: busySet(p.id, d), salon: S.salon, step: Number(S.salon.bookingStep) || 30, minAdvanceMin: Number(S.salon.minAdvanceMin) || 0 }).filter((t) => inPeriod(t, w.period));
      if (free.length) out.push({ date: d, start: free[0], pro: p, svc });
      if (out.length >= limit) break;
    }
  }
  return out;
}

export default {
  id: 'espera', module: 'espera', title: 'Lista de espera', short: 'Espera', icon: 'hourglass',
  perm: (app) => app.can('agendaEdit'),
  badge: () => { const n = S.waitlist.filter((w) => w.status === 'ativa').length; return n ? `<span class="nav-badge">${n}</span>` : ''; },
  subtitle: () => 'Quem quer um horário que ainda não abriu',
  actions: () => `<button class="btn btn-primary" id="wl-new">${icon('plus')} <span class="hide-m">Adicionar</span></button>`,
  bindActions(el, app) { el.querySelector('#wl-new').onclick = () => openWaitForm(app); },
  render(el, app) {
    const all = S.waitlist.filter((w) => app.can('agendaAll') || w.professionalId === S.myPro || w.professionalId === 'any');
    const list = sortBy(all.filter((w) => (st.show === 'ativas' ? ['ativa', 'avisada'].includes(w.status) : !['ativa', 'avisada'].includes(w.status))), st.show === 'ativas' ? 'createdAt' : '-createdAt');
    el.innerHTML = `
      <div class="toolbar"><div class="seg">${[['ativas', 'Aguardando'], ['finalizadas', 'Finalizadas']].map(([k, v]) => `<button data-s="${k}" class="${st.show === k ? 'on' : ''}">${v}</button>`).join('')}</div>
        <span class="small muted">${S.salon.wa?.enabled && S.salon.wa?.waitlist !== false ? `${icon('whatsapp', 14)} Quando um horário compatível é cancelado, o WhatsApp avisa as primeiras da fila automaticamente.` : 'Ligue o WhatsApp para avisar automaticamente quando abrir vaga.'}</span></div>
      ${list.length ? `<div class="stack">${list.map((w) => {
        const ms = st.show === 'ativas' ? matchesFor(w, app, 3) : [];
        return `<div class="card card-pad wl-card" data-w="${w.id}">
          <div class="row between wrap">
            <div><b>${esc(w.name)}</b> <span class="small muted">${esc(phoneFmt(w.phone))}</span>
              <div class="small">${esc(w.serviceName)} · ${w.professionalId === 'any' ? 'qualquer profissional' : `com ${esc(firstName(w.professionalName || ''))}`}</div>
              <div class="tiny muted">${w.dateFrom ? `${fmtDate(w.dateFrom, { short: true })} a ${fmtDate(w.dateTo || w.dateFrom, { short: true })}` : 'qualquer dia'} · ${PERIODS[w.period] || ''} · entrou ${fmtDateTime(w.createdAt)} ${w.origin === 'online' ? '(online)' : ''}</div>
              ${w.notes ? `<div class="tiny mt-s">“${esc(w.notes)}”</div>` : ''}
            </div>
            <div class="row">${w.status === 'avisada' ? `<span class="badge info">avisada ${w.lastNotifiedAt ? fmtDateTime(w.lastNotifiedAt) : ''}</span>` : `<span class="badge ${w.status === 'ativa' ? 'warn' : w.status === 'agendada' ? 'ok' : ''}">${{ ativa: 'aguardando', agendada: 'agendou', removida: 'removida', expirada: 'expirou' }[w.status] || w.status}</span>`}</div>
          </div>
          ${ms.length ? `<div class="wl-slots">${icon('sparkle', 14)} <span class="small">Vagas agora:</span> ${ms.map((x, i) => `<button class="chip" data-book="${i}">${fmtDateRel(x.date)} ${x.start} · ${esc(firstName(x.pro.name))}</button>`).join('')}</div>` : st.show === 'ativas' ? '<div class="tiny muted mt-s">Nenhuma vaga compatível no momento.</div>' : ''}
          ${st.show === 'ativas' ? `<div class="row wrap mt-s">
            ${ms.length && app.can('whatsapp') && S.salon.wa?.enabled ? `<button class="btn btn-soft btn-sm" data-a="avisar">${icon('send', 15)} Avisar vaga</button>` : ''}
            <a class="btn btn-wa btn-sm" target="_blank" rel="noopener" href="${waLink(w.phone, `Olá, ${firstName(w.name)}! Aqui é do ${S.salon.name}. `)}">${icon('whatsapp', 15)} Conversar</a>
            <button class="btn btn-ghost btn-sm" data-a="feito">${icon('check', 15)} Já agendou</button>
            <button class="btn btn-ghost btn-sm" data-a="remover" style="color:var(--err)">${icon('x', 15)} Remover</button>
          </div>` : ''}
        </div>`;
      }).join('')}</div>` : empty(st.show === 'ativas' ? 'Ninguém na lista de espera.' : 'Nada finalizado ainda.', 'hourglass')}`;
    el.querySelectorAll('[data-s]').forEach((b) => b.onclick = () => { st.show = b.dataset.s; app.refresh(); });
    el.querySelectorAll('[data-w]').forEach((card) => {
      const w = S.waitlist.find((x) => x.id === card.dataset.w);
      const ms = matchesFor(w, app, 3);
      card.querySelectorAll('[data-book]').forEach((b) => b.onclick = () => {
        const x = ms[b.dataset.book];
        openApptForm({ clientName: w.name, clientPhone: w.phone, professionalId: x.pro.id, serviceId: x.svc.id, date: x.date, start: x.start, waitlistId: w.id });
      });
      card.querySelectorAll('[data-a]').forEach((b) => b.onclick = () => busy(b, async () => {
        try {
          if (b.dataset.a === 'avisar') {
            const x = ms[0];
            const text = renderTemplate(S.salon.wa.templates.waitlistSlot, apptVars({ clientName: w.name, serviceName: x.svc.name, professionalName: x.pro.name, date: x.date, start: x.start }, { ...S.salon, bookingUrl: app.bookingUrl() }));
            await queueMessage({ to: w.phone, name: w.name, text, kind: 'waitlistSlot' });
            await S.db.update('waitlist', w.id, { status: 'avisada', lastNotifiedAt: Date.now() });
            toast('Aviso enviado para a fila do WhatsApp.');
          } else if (b.dataset.a === 'feito') { await S.db.update('waitlist', w.id, { status: 'agendada', closedAt: Date.now() }); toast('Marcado como agendado.'); }
          else if (b.dataset.a === 'remover') {
            if (!(await confirmDialog({ title: 'Remover da lista', text: `Remover <b>${esc(w.name)}</b> da lista de espera?`, ok: 'Remover', danger: true }))) return;
            await S.db.update('waitlist', w.id, { status: 'removida', closedAt: Date.now() }); toast('Removida.');
          }
        } catch (e) { toast(friendlyError(e), 'err'); }
      }));
    });
  },
};

export function openWaitForm(app, pre = {}) {
  const svcs = sortBy(S.services.filter((s) => s.active !== false), 'category', 'name');
  if (!svcs.length) return toast('Cadastre serviços primeiro.', 'err');
  const m = modal({
    title: 'Adicionar à lista de espera', size: 'md',
    body: `<form id="wf" class="stack">
      <div class="grid2"><label class="field"><span>Nome</span><input name="name" value="${esc(pre.name || '')}" required></label>
        <label class="field"><span>WhatsApp</span><input name="phone" inputmode="tel" value="${esc(phoneFmt(pre.phone || ''))}"></label></div>
      <div class="grid2"><label class="field"><span>Serviço</span><select name="serviceId">${svcs.map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select></label>
        <label class="field"><span>Profissional</span><select name="professionalId"><option value="any">Qualquer uma</option>${app.activePros().map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select></label></div>
      <div class="grid2"><label class="field"><span>A partir de</span><input type="date" name="dateFrom" value="${today()}"></label>
        <label class="field"><span>Até</span><input type="date" name="dateTo" value="${addDays(today(), 14)}"></label></div>
      <label class="field"><span>Período</span><select name="period">${Object.entries(PERIODS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
      <label class="field"><span>Observação</span><input name="notes" maxlength="300"></label></form>`,
    footer: `<button class="btn btn-ghost" data-close>Cancelar</button><button class="btn btn-primary" id="wf-ok">Adicionar</button>`,
  });
  maskPhoneInput(m.$('[name=phone]'));
  m.$('#wf-ok').onclick = (e) => busy(e.currentTarget, async () => {
    const d = formData(m.$('#wf'));
    if (!d.name.trim()) return toast('Informe o nome.', 'err');
    if (!phoneValid(d.phone)) return toast('WhatsApp inválido.', 'err');
    if (d.dateTo && d.dateTo < d.dateFrom) return toast('A data final deve ser depois da inicial.', 'err');
    const svc = app.service(d.serviceId); const pro = app.pro(d.professionalId);
    try {
      await S.db.add('waitlist', { name: d.name.trim(), phone: phoneKey(d.phone), serviceId: svc.id, serviceName: svc.name, professionalId: d.professionalId, professionalName: pro?.name || '', dateFrom: d.dateFrom, dateTo: d.dateTo || d.dateFrom, period: d.period, notes: d.notes.trim(), status: 'ativa', origin: 'painel', createdAt: Date.now() });
      toast('Adicionada à lista de espera.'); m.close();
    } catch (err) { toast(friendlyError(err), 'err'); }
  });
}
