// Fluxos principais: agendamento, detalhes, finalizar (checkout), cliente, bloqueio
import { app, S } from './app.js';
import {
  esc, money, parseMoney, round2, phoneKey, phoneFmt, phoneValid, maskPhoneInput, waLink, today, fmtDate, fmtDateRel, toMin, toHHMM,
  STATUS, PAY_METHODS, norm, firstName, renderTemplate, apptVars, birthdayKey, age, sortBy, sum, fmtDateTime, DOW,
} from './util.js';
import { icon, modal, toast, confirmDialog, busy, avatar, formData, empty } from './ui.js';
import { hoursFor, lockCreateOps, lockDeleteOps, lockTimes, freeStarts, overlaps, roundDuration } from './schedule.js';
import { friendlyError } from './data.js';
import { openClient, clientAlerts, addPhotos } from './ficha.js';
import { FID, sinalEntry, depositPaid, depositHeld, depositNeedsDecision, depositLate, reopenOps, resolveDepositOps, apptEntries, checkoutStatusFrom } from './ledger.js';

const ACTIVE = (a) => !['cancelado', 'faltou'].includes(a.status);
const OPEN = ['aguardando_sinal', 'agendado', 'confirmado', 'atendimento'];

export async function fetchLocks(proId, date) {
  return S.db.list('publicSlots', { where: [['professionalId', '==', proId], ['date', '==', date]] });
}
function busySet(proId, date, ignoreId) {
  const set = new Set();
  for (const a of S.appts) if (a.professionalId === proId && a.date === date && a.id !== ignoreId && ACTIVE(a)) lockTimes(a.start, a.duration).forEach((t) => set.add(t));
  for (const b of S.blocks) if ((b.professionalId === proId || b.professionalId === 'all') && b.date === date) lockTimes(b.start, toMin(b.end) - toMin(b.start)).forEach((t) => set.add(t));
  return set;
}
function indexOp(a) {
  if (!a.clientPhone) return null;
  return { op: 'set', path: `clientIndex/${a.clientPhone}/bookings`, id: a.id, data: { apptId: a.id, date: a.date, start: a.start, end: a.end, duration: a.duration, professionalId: a.professionalId, serviceName: a.serviceName, professionalName: a.professionalName, status: a.status } };
}
function activePackagesFor(clientId, serviceId) {
  if (!clientId) return [];
  return S.packages.filter((p) => p.status !== 'cancelado' && p.clientId === clientId && (!serviceId || p.serviceId === serviceId) && packageRemaining(p) > 0 && (!p.validUntil || p.validUntil >= today()));
}
export function packageUsage(p) {
  const list = S.appts.filter((a) => a.packageId === p.id && a.status !== 'cancelado' && a.status !== 'faltou');
  return { done: list.filter((a) => a.status === 'concluido').length, scheduled: list.filter((a) => a.status !== 'concluido').length, list };
}
export function packageRemaining(p) { const u = packageUsage(p); return (Number(p.sessions) || 0) - u.done - u.scheduled; }

// ===========================================================================
// Novo / editar agendamento
// ===========================================================================
export function openApptForm(pre = {}) {
  const editing = pre.id ? S.appts.find((a) => a.id === pre.id) : null;
  const a = { ...(editing || {}), ...pre };
  const pros = app.visiblePros().filter((p) => p.id === a.professionalId || p.active !== false);
  if (!pros.length) { toast('Cadastre uma profissional na tela Equipe primeiro.', 'err'); return; }
  if (!app.can('agendaAll')) a.professionalId = S.myPro;
  a.professionalId ||= pros[0].id;
  a.date ||= today();
  const waOn = S.salon.wa?.enabled && S.salon.wa?.confirm;
  const m = modal({
    title: editing ? 'Editar agendamento' : 'Novo agendamento', size: 'md',
    body: `
      <form id="af" class="stack" autocomplete="off">
        <div class="grid2">
          <label class="field ac"><span>Cliente</span><input id="af-name" name="clientName" value="${esc(a.clientName || '')}" placeholder="Nome da cliente" required><div class="ac-list hidden" id="af-ac"></div></label>
          <label class="field"><span>WhatsApp</span><input id="af-phone" name="clientPhone" inputmode="tel" value="${esc(phoneFmt(a.clientPhone || ''))}" placeholder="(11) 99999-9999"></label>
        </div>
        <div id="af-client-info" class="small muted"></div>
        <div class="grid2">
          <label class="field"><span>Profissional</span><select name="professionalId" ${app.can('agendaAll') ? '' : 'disabled'}>${pros.map((p) => `<option value="${p.id}" ${p.id === a.professionalId ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>
          <label class="field"><span>Serviço</span><select name="serviceId" id="af-svc"></select></label>
        </div>
        <div id="af-pkg"></div>
        <div class="grid3">
          <label class="field"><span>Data</span><input type="date" name="date" value="${a.date}" required></label>
          <label class="field"><span>Início</span><input type="time" name="start" step="300" value="${a.start || ''}" required></label>
          <label class="field"><span>Duração (min)</span><input type="number" name="duration" min="5" step="5" value="${a.duration || ''}" required></label>
        </div>
        <div>
          <div class="label" style="margin-bottom:6px">Horários livres <span class="muted small" id="af-hours"></span></div>
          <div class="slot-pick" id="af-slots"></div>
        </div>
        <div id="af-warn"></div>
        <div class="grid2">
          <label class="field"><span>Valor</span><input name="price" inputmode="decimal" value="${a.price != null ? String(a.price).replace('.', ',') : ''}"></label>
          ${editing ? `<label class="field"><span>Status</span><select name="status">${Object.entries(STATUS).filter(([k]) => k !== 'concluido' || editing.status === 'concluido').map(([k, v]) => `<option value="${k}" ${k === a.status ? 'selected' : ''}>${v.label}</option>`).join('')}</select></label>` : '<div></div>'}
        </div>
        <label class="field"><span>Observações</span><textarea name="notes" rows="2" placeholder="Ex.: cliente prefere tom mais claro">${esc(a.notes || '')}</textarea></label>
        ${!editing && pre.carryDeposit ? `<label class="check alert ok" style="margin:0"><input type="checkbox" id="af-carry" checked> Usar o sinal de ${money(pre.carryDeposit.amount)} já pago neste novo horário</label>` : ''}
        ${!editing && waOn ? `<label class="check"><input type="checkbox" name="notify" checked> Enviar confirmação pelo WhatsApp</label>` : ''}
      </form>`,
    footer: `<button class="btn btn-ghost" data-close>Cancelar</button><button class="btn btn-primary" id="af-save">${icon('check')} Salvar</button>`,
  });
  const f = m.$('#af');
  const $ = (n) => f.querySelector(`[name="${n}"]`);
  maskPhoneInput($('clientPhone'));
  let clientId = a.clientId || null;
  let priceTouched = !!editing, durTouched = !!editing;

  const fillServices = () => {
    const pid = $('professionalId').value;
    const list = sortBy(S.services.filter((s) => (s.active !== false && (s.professionalIds || []).includes(pid)) || s.id === a.serviceId), 'category', 'name');
    const others = S.services.filter((s) => s.active !== false && !list.includes(s));
    const opt = (s) => `<option value="${s.id}" ${s.id === (a.serviceId || '') ? 'selected' : ''}>${esc(s.name)} — ${money(s.price)} · ${s.duration}min</option>`;
    $('serviceId').innerHTML = `<option value="">Selecione…</option>${list.map(opt).join('')}${others.length ? `<optgroup label="Outros serviços">${others.map(opt).join('')}</optgroup>` : ''}`;
    if (!a.serviceId && list.length === 1) $('serviceId').value = list[0].id;
  };
  const onService = () => {
    const s = app.service($('serviceId').value);
    if (s) {
      if (!durTouched) $('duration').value = s.duration;
      if (!priceTouched) $('price').value = String(s.price).replace('.', ',');
    }
    renderPkg(); refreshSlots();
  };
  const renderPkg = () => {
    const box = m.$('#af-pkg');
    const pk = activePackagesFor(clientId, $('serviceId').value);
    const cur = a.packageId ? S.packages.find((p) => p.id === a.packageId) : null;
    const list = cur && !pk.includes(cur) ? [cur, ...pk] : pk;
    if (!list.length) { box.innerHTML = ''; return; }
    box.innerHTML = `<label class="check alert pink"><input type="checkbox" name="usePkg" ${a.packageId ? 'checked' : ''} value="${list[0].id}"> <span>Usar sessão do pacote <b>${esc(list[0].serviceName)}</b> (restam ${packageRemaining(list[0]) + (a.packageId === list[0].id ? 1 : 0)} de ${list[0].sessions}) — sem cobrança</span></label>`;
    box.querySelector('input').onchange = (e) => { if (e.target.checked) { $('price').value = '0'; } else { const s = app.service($('serviceId').value); $('price').value = s ? String(s.price).replace('.', ',') : ''; } };
  };
  const refreshSlots = () => {
    const pid = $('professionalId').value, date = $('date').value, dur = Number($('duration').value) || 30;
    const pro = app.pro(pid);
    const h = hoursFor(pro, date, S.salon);
    m.$('#af-hours').textContent = h.on ? `(${h.start}–${h.end}${h.breaks?.length ? `, intervalo ${h.breaks[0][0]}–${h.breaks[0][1]}` : ''})` : `(${h.reason || 'fora do expediente'})`;
    const free = h.on ? freeStarts({ pro, date, duration: dur, busy: busySet(pid, date, editing?.id), salon: S.salon, step: 15, minAdvanceMin: -24 * 60 }) : [];
    const cur = $('start').value;
    m.$('#af-slots').innerHTML = free.length ? free.map((t) => `<button type="button" class="${t === cur ? 'on' : ''}" data-t="${t}">${t}</button>`).join('') : `<span class="small muted">Nenhum horário livre para essa duração. Você ainda pode digitar um horário (encaixe).</span>`;
    m.$$('#af-slots [data-t]').forEach((b) => b.onclick = () => { $('start').value = b.dataset.t; refreshSlots(); });
    checkConflicts();
  };
  const checkConflicts = () => {
    const pid = $('professionalId').value, date = $('date').value, start = $('start').value, dur = Number($('duration').value) || 0;
    const w = m.$('#af-warn');
    if (!start) { w.innerHTML = ''; return; }
    const msgs = [];
    const ov = overlaps(S.appts, { professionalId: pid, date, start, duration: dur, ignoreId: editing?.id });
    if (ov.length) msgs.push(`Conflito com ${ov.map((o) => `<b>${esc(o.clientName)}</b> (${o.start}–${o.end})`).join(', ')}. Será salvo como encaixe.`);
    const h = hoursFor(app.pro(pid), date, S.salon);
    if (!h.on) msgs.push(`${esc(app.proName(pid))} não atende neste dia (${esc(h.reason || 'folga')}).`);
    else if (toMin(start) < toMin(h.start) || toMin(start) + dur > toMin(h.end)) msgs.push('Fora do horário de expediente.');
    const blk = S.blocks.find((b) => b.professionalId === pid && b.date === date && toMin(start) < toMin(b.end) && toMin(start) + dur > toMin(b.start));
    if (blk) msgs.push(`Horário bloqueado: ${esc(blk.reason || 'bloqueio')} (${blk.start}–${blk.end}).`);
    if (date < today() && !editing) msgs.push('Data no passado.');
    w.innerHTML = msgs.length ? `<div class="alert warn">${icon('alert')}<div>${msgs.join('<br>')}</div></div>` : '';
  };

  // autocomplete de cliente
  const ac = m.$('#af-ac');
  const showClientInfo = () => {
    const c = clientId ? app.client(clientId) : null;
    const info = m.$('#af-client-info');
    if (!c) { info.innerHTML = $('clientName').value.trim() ? `${icon('plus', 14)} Nova cliente — será cadastrada ao salvar.` : ''; return; }
    const hist = S.appts.filter((x) => x.clientId === c.id && x.status === 'concluido');
    const al = clientAlerts(c); const notes = al.length ? ` · <span style="color:var(--err)">${icon('alert', 13)} ${esc(al.join(' · ').slice(0, 120))}</span>` : '';
    info.innerHTML = `${icon('check', 14)} Cliente cadastrada · ${hist.length} visita(s)${notes}`;
  };
  const searchClients = () => {
    const q = norm($('clientName').value);
    if (!app.can('clients') || q.length < 2) { ac.classList.add('hidden'); return; }
    const qd = q.replace(/\D/g, '');
    const res = S.clients.filter((c) => norm(c.name).includes(q) || (qd.length > 3 && c.phone?.includes(qd))).slice(0, 7);
    if (!res.length) { ac.classList.add('hidden'); return; }
    ac.innerHTML = res.map((c) => `<div class="ac-item" data-id="${c.id}"><span>${esc(c.name)}</span><small>${esc(phoneFmt(c.phone))}</small></div>`).join('');
    ac.classList.remove('hidden');
    ac.querySelectorAll('[data-id]').forEach((el) => el.onmousedown = (e) => {
      e.preventDefault();
      const c = app.client(el.dataset.id);
      clientId = c.id; $('clientName').value = c.name; $('clientPhone').value = phoneFmt(c.phone);
      ac.classList.add('hidden'); showClientInfo(); renderPkg();
    });
  };
  $('clientName').addEventListener('input', () => { clientId = null; searchClients(); showClientInfo(); renderPkg(); });
  $('clientName').addEventListener('blur', () => setTimeout(() => ac.classList.add('hidden'), 150));
  $('clientPhone').addEventListener('change', () => {
    if (clientId) return;
    const c = S.clients.find((x) => x.phone === phoneKey($('clientPhone').value));
    if (c) { clientId = c.id; if (!$('clientName').value.trim()) $('clientName').value = c.name; showClientInfo(); renderPkg(); }
  });
  $('professionalId').addEventListener('change', () => { a.serviceId = ''; fillServices(); onService(); });
  $('serviceId').addEventListener('change', onService);
  $('price').addEventListener('input', () => (priceTouched = true));
  $('duration').addEventListener('input', () => { durTouched = true; refreshSlots(); });
  $('date').addEventListener('change', refreshSlots);
  $('start').addEventListener('change', refreshSlots);

  fillServices();
  if (!editing) onService(); else { renderPkg(); refreshSlots(); }
  showClientInfo();

  m.$('#af-save').onclick = (ev) => busy(ev.currentTarget, async () => {
    const d = formData(f);
    d.professionalId = $('professionalId').value;
    const name = d.clientName.trim();
    const phone = phoneKey(d.clientPhone);
    const svc = app.service(d.serviceId);
    if (!name) return toast('Informe o nome da cliente.', 'err');
    if (d.clientPhone && !phoneValid(d.clientPhone)) return toast('WhatsApp inválido. Use DDD + número.', 'err');
    if (!svc) return toast('Escolha o serviço.', 'err');
    if (!d.date || !d.start) return toast('Informe data e horário.', 'err');
    const duration = Math.max(5, Number(d.duration) || svc.duration);
    const pro = app.pro(d.professionalId);
    const id = editing?.id || S.db.newId('appointments');
    const ops = [];
    // cliente
    if (!clientId && phone) { const ex = S.clients.find((c) => c.phone === phone); if (ex) clientId = ex.id; }
    if (!clientId && app.can('clients')) {
      clientId = S.db.newId('clients');
      ops.push({ op: 'set', path: 'clients', id: clientId, data: { name, phone, createdAt: Date.now(), source: 'painel', tags: [] } });
    }
    const appt = {
      clientId: clientId || null, clientName: name, clientPhone: phone,
      professionalId: pro.id, professionalName: pro.name,
      serviceId: svc.id, serviceName: svc.name,
      date: d.date, start: d.start, end: toHHMM(toMin(d.start) + duration), duration,
      price: parseMoney(d.price), notes: d.notes.trim(),
      packageId: d.usePkg ? (f.querySelector('[name=usePkg]')?.value || null) : null,
      updatedAt: Date.now(),
    };
    if (editing) {
      appt.status = d.status || editing.status;
      const moved = editing.date !== appt.date || editing.start !== appt.start || editing.duration !== appt.duration || editing.professionalId !== appt.professionalId;
      if (moved || (ACTIVE(editing) && !ACTIVE(appt))) {
        const locks = await fetchLocks(editing.professionalId, editing.date);
        ops.push(...lockDeleteOps(editing, locks));
      }
      if (ACTIVE(appt) && (moved || !ACTIVE(editing))) ops.push(...lockCreateOps({ ...appt, id }, { overwrite: true }));
      if (moved) { appt.reminders = {}; appt.rescheduledAt = Date.now(); }
      if (appt.status === 'cancelado' && editing.status !== 'cancelado') Object.assign(appt, { cancelledAt: Date.now(), cancelledBy: 'salao' });
      ops.push({ op: 'update', path: 'appointments', id, data: appt });
      if (editing.clientPhone && editing.clientPhone !== phone) ops.push({ op: 'delete', path: `clientIndex/${editing.clientPhone}/bookings`, id });
    } else {
      Object.assign(appt, { status: 'agendado', origin: 'painel', createdAt: Date.now(), createdBy: S.user.uid, notify: d.notify !== false && !!waOn, reminders: {} });
      const carry = pre.carryDeposit && f.querySelector('#af-carry')?.checked ? pre.carryDeposit : null;
      if (carry) {
        appt.deposit = { amount: carry.amount, status: 'pago', mode: 'transferido', fromApptId: carry.fromId, paidAt: Date.now() };
        appt.status = 'confirmado';
        ops.push({ op: 'update', path: 'appointments', id: carry.fromId, data: { 'deposit.resolution': 'transferido', 'deposit.transferredTo': id, 'deposit.resolvedAt': Date.now(), 'deposit.resolvedBy': S.user.uid } });
      }
      ops.push({ op: 'set', path: 'appointments', id, data: appt });
      ops.push(...lockCreateOps({ ...appt, id }, { overwrite: true }));
    }
    const io = indexOp({ ...appt, id }); if (io) ops.push(io);
    if (pre.waitlistId && !editing) ops.push({ op: 'update', path: 'waitlist', id: pre.waitlistId, data: { status: 'agendada', closedAt: Date.now(), apptId: id } });
    try {
      await S.db.batch(ops);
      toast(editing ? 'Agendamento atualizado.' : 'Agendamento criado.');
      m.close();
    } catch (e) { toast(friendlyError(e), 'err'); }
  });
}

// ===========================================================================
// Detalhes do agendamento
// ===========================================================================
export function openAppt(id) {
  const a = S.appts.find((x) => x.id === id);
  if (!a) return toast('Agendamento não encontrado.', 'err');
  const color = app.proColor(a.professionalId);
  const st = STATUS[a.status] || STATUS.agendado;
  const canEdit = app.can('agendaEdit') && (app.can('agendaAll') || a.professionalId === S.myPro);
  const canCheckout = app.can('checkout') || (S.myPro === a.professionalId && app.can('agendaEdit') && app.can('checkout'));
  const c = a.clientId ? app.client(a.clientId) : null;
  const pkg = a.packageId ? S.packages.find((p) => p.id === a.packageId) : null;
  const co = a.checkout;
  const isActive = OPEN.includes(a.status);
  const dep = a.deposit;
  const alerts = clientAlerts(c);
  const m = modal({
    title: 'Agendamento', size: 'md',
    body: `
      <div class="ap-head">
        ${avatar(a.clientName, color, 52)}
        <div class="grow">
          <h3 style="font-size:18px">${esc(a.clientName)}</h3>
          <div class="small muted">${a.clientPhone ? `${esc(phoneFmt(a.clientPhone))} · ` : ''}${a.origin === 'online' ? 'agendou online' : 'agendado pelo salão'}</div>
        </div>
        <span class="badge ${st.cls}">${st.label}</span>
      </div>
      ${alerts.length ? `<div class="alert err mt-s small">${icon('alert')}<div>${alerts.map(esc).join('<br>')}</div></div>` : ''}
      ${dep ? `<div class="alert ${depositNeedsDecision(a) || depositLate(a) ? 'err' : dep.status === 'pago' ? 'ok' : 'warn'} mt-s small">${icon('pix')}<div>Sinal de <b>${money(dep.amount)}</b> ${depositPaid(a) ? `pago${dep.paidAt ? ` em ${fmtDateTime(dep.paidAt)}` : ''}${dep.mode === 'mercadopago' ? ' (Mercado Pago)' : dep.mode === 'transferido' ? ' (transferido de outro horário)' : ''}${dep.status === 'pago_apos_expirar' ? ' <b>depois do prazo</b>' : ''}` : dep.status === 'expirado' ? 'não pago no prazo' : `aguardando pagamento${dep.expiresAt ? ` até ${fmtDateTime(dep.expiresAt)}` : ''}`}${dep.resolution === 'retido' ? ' · <b>retido pelo salão</b>' : dep.resolution === 'devolvido' ? ' · <b>devolvido à cliente</b>' : dep.resolution === 'transferido' ? ' · <b>usado em outro horário</b>' : ''}${depositNeedsDecision(a) || depositLate(a) ? '<br><b>Decida se o sinal fica com o salão ou se devolve.</b>' : ''}</div></div>` : ''}
      <dl class="ap-info">
        <div><dt>Serviço</dt><dd>${esc(a.serviceName)}</dd></div>
        <div><dt>Profissional</dt><dd><span class="dot" style="--c:${color}"></span> ${esc(a.professionalName)}</dd></div>
        <div><dt>Data</dt><dd>${fmtDate(a.date, { long: true })}</dd></div>
        <div><dt>Horário</dt><dd>${a.start} – ${a.end}</dd></div>
        <div><dt>Valor</dt><dd>${pkg ? `Pacote (${esc(pkg.serviceName)})` : money(a.price)}</dd></div>
        ${co ? `<div><dt>Pagamento</dt><dd>${money(co.total)} · ${PAY_METHODS[co.method] || '—'} ${co.paidStatus === 'pendente' ? '<span class="badge warn">pendente</span>' : '<span class="badge ok">pago</span>'}</dd></div>` : ''}
        ${a.commissionValue != null && (app.can('team') || a.professionalId === S.myPro) ? `<div><dt>Comissão</dt><dd>${money(a.commissionValue)} (${a.commissionPct}%)</dd></div>` : ''}
      </dl>
      ${a.notes ? `<div class="alert mt" style="background:var(--surface-2);color:var(--ink-2)">${icon('edit')} ${esc(a.notes)}</div>` : ''}
      ${a.confirmedByClient ? `<div class="small muted mt-s">${icon('check', 14)} Cliente confirmou pelo WhatsApp</div>` : ''}
      ${a.status === 'cancelado' ? `<div class="small muted mt-s">Cancelado ${a.cancelledBy === 'cliente' ? 'pela cliente' : 'pelo salão'}${a.cancelReason ? ` — ${esc(a.cancelReason)}` : ''}${a.cancelledAt ? ` em ${fmtDateTime(a.cancelledAt)}` : ''}</div>` : ''}
      <div class="ap-actions">
        ${a.status === 'aguardando_sinal' && app.can('checkout') ? `<button class="btn btn-ok btn-sm" data-act="sinal">${icon('pix', 16)} Sinal recebido</button>` : ''}
        ${isActive && canEdit && a.status === 'agendado' ? `<button class="btn btn-soft btn-sm" data-act="confirmar">${icon('check', 16)} Confirmar</button>` : ''}
        ${isActive && canEdit && a.status !== 'atendimento' && a.date === today() ? `<button class="btn btn-soft btn-sm" data-act="chegou">${icon('user', 16)} Cliente chegou</button>` : ''}
        ${isActive && canCheckout ? `<button class="btn btn-ok btn-sm" data-act="concluir">${icon('dollar', 16)} Finalizar e receber</button>` : ''}
        ${isActive && canEdit && !canCheckout ? `<button class="btn btn-ok btn-sm" data-act="concluir-simples">${icon('check', 16)} Concluir</button>` : ''}
        ${isActive && canEdit ? `<button class="btn btn-ghost btn-sm" data-act="editar">${icon('edit', 16)} Editar / remarcar</button>` : ''}
        ${a.clientPhone ? `<a class="btn btn-wa btn-sm" href="${waLink(a.clientPhone, `Olá, ${firstName(a.clientName)}! `)}" target="_blank" rel="noopener">${icon('whatsapp', 16)} Conversar</a>` : ''}
        ${isActive && canEdit && app.can('whatsapp') && S.salon.wa?.enabled && a.clientPhone ? `<button class="btn btn-ghost btn-sm" data-act="lembrar">${icon('send', 16)} Enviar lembrete</button>` : ''}
        ${co?.paidStatus === 'pendente' && app.can('checkout') ? `<button class="btn btn-ok btn-sm" data-act="pagar">${icon('dollar', 16)} Registrar pagamento</button>` : ''}
        ${a.status === 'concluido' && !co && canCheckout ? `<button class="btn btn-ok btn-sm" data-act="concluir">${icon('dollar', 16)} Registrar pagamento</button>` : ''}
        ${(depositNeedsDecision(a) || depositLate(a)) && app.can('finance') ? `<button class="btn btn-primary btn-sm" data-act="decidir-sinal">${icon('pix', 16)} Decidir sinal</button>` : ''}
        ${a.status === 'concluido' && co && app.can('finance') ? `<button class="btn btn-ghost btn-sm" data-act="reabrir">${icon('undo', 16)} Desfazer finalização</button>` : ''}
        ${a.status === 'concluido' && canEdit ? `<button class="btn btn-ghost btn-sm" data-act="corrigir">${icon('edit', 16)} Corrigir dados</button>` : ''}
        ${['cancelado', 'faltou'].includes(a.status) && canEdit && a.deposit?.resolution !== 'transferido' ? `<button class="btn btn-soft btn-sm" data-act="reagendar">${icon('calendar', 16)} Reagendar</button>` : ''}
        ${c && app.can('clients') ? `<button class="btn btn-ghost btn-sm" data-act="cliente">${icon('user', 16)} Ficha da cliente</button>` : ''}
        ${c && app.can('clients') && a.status !== 'cancelado' ? `<button class="btn btn-ghost btn-sm" data-act="fotos">${icon('camera', 16)} Fotos antes/depois</button>` : ''}
        ${isActive && canEdit ? `<button class="btn btn-ghost btn-sm" data-act="faltou" style="color:var(--err)">${icon('ban', 16)} Faltou</button>` : ''}
        ${isActive && canEdit ? `<button class="btn btn-ghost btn-sm" data-act="cancelar" style="color:var(--err)">${icon('x', 16)} Cancelar</button>` : ''}
        ${!isActive && S.isAdmin && a.status !== 'concluido' ? `<button class="btn btn-ghost btn-sm" data-act="excluir" style="color:var(--err)">${icon('trash', 16)} Excluir</button>` : ''}
      </div>`,
  });
  const act = async (name, btn) => {
    try {
      if (name === 'confirmar') { await setStatus(a, 'confirmado'); toast('Confirmado.'); m.close(); }
      else if (name === 'sinal') { await confirmDeposit(a); m.close(); }
      else if (name === 'fotos') { m.close(); addPhotos(c, a, () => openClient(c.id, 'fotos')); }
      else if (name === 'chegou') { await setStatus(a, 'atendimento'); toast('Em atendimento.'); m.close(); }
      else if (name === 'concluir') { m.close(); openCheckout(a.id); }
      else if (name === 'concluir-simples') { await setStatus(a, 'concluido'); toast('Atendimento concluído. A recepção registra o pagamento.'); m.close(); }
      else if (name === 'editar') { m.close(); openApptForm({ id: a.id }); }
      else if (name === 'reagendar') { m.close(); const held = depositHeld(a) && a.deposit?.resolution !== 'devolvido' ? depositHeld(a) : 0; openApptForm({ clientId: a.clientId, clientName: a.clientName, clientPhone: a.clientPhone, professionalId: a.professionalId, serviceId: a.serviceId, duration: a.duration, price: a.price, date: today(), carryDeposit: held ? { fromId: a.id, amount: held } : null }); }
      else if (name === 'decidir-sinal') { m.close(); openDepositDecision(a); }
      else if (name === 'reabrir') {
        if (!(await confirmDialog({ title: 'Desfazer finalização', text: `O atendimento volta para <b>confirmado</b>. As receitas lançadas (${money(Math.max(0, (co.total || 0) - (co.deposit || 0)))}) saem do caixa, o estoque usado volta e a comissão é zerada. O sinal, se houver, continua lançado.`, ok: 'Desfazer', danger: true }))) return;
        await S.db.batch(await reopenOps(a, { by: S.user.uid })); toast('Finalização desfeita. Pode finalizar de novo com os valores certos.'); m.close();
      }
      else if (name === 'cliente') { m.close(); openClient(a.clientId); }
      else if (name === 'faltou') {
        if (depositHeld(a)) { m.close(); openCancel(a, 'faltou'); return; }
        if (!(await confirmDialog({ title: 'Marcar falta', text: `Marcar que <b>${esc(a.clientName)}</b> não compareceu? O horário será liberado.`, ok: 'Marcar falta', danger: true }))) return;
        await setStatus(a, 'faltou'); toast('Falta registrada.'); m.close();
      } else if (name === 'cancelar') { m.close(); openCancel(a, 'cancelado'); }
      else if (name === 'lembrar') {
        const text = renderTemplate(S.salon.wa.templates.reminder24, apptVars(a, { ...S.salon, bookingUrl: app.bookingUrl() }));
        await queueMessage({ to: a.clientPhone, name: a.clientName, text, kind: 'manual', apptId: a.id });
        toast('Lembrete enviado para a fila do WhatsApp.');
      } else if (name === 'pagar') { m.close(); openPayPending(a); }
      else if (name === 'corrigir') { m.close(); openFixDone(a); }
      else if (name === 'excluir') {
        const linked = await apptEntries(a.id);
        if (linked.length) { toast(`Este agendamento tem ${linked.length} lançamento(s) no financeiro (sinal ou devolução). Ele fica como cancelado para o caixa continuar batendo.`, 'err', 6000); return; }
        if (!(await confirmDialog({ title: 'Excluir agendamento', text: 'Excluir definitivamente? Esta ação não pode ser desfeita.', ok: 'Excluir', danger: true }))) return;
        const ops = [{ op: 'delete', path: 'appointments', id: a.id }];
        if (a.clientPhone) ops.push({ op: 'delete', path: `clientIndex/${a.clientPhone}/bookings`, id: a.id });
        await S.db.batch(ops); toast('Excluído.'); m.close();
      }
    } catch (e) { toast(friendlyError(e), 'err'); }
  };
  m.$$('[data-act]').forEach((b) => b.onclick = () => busy(b, () => act(b.dataset.act, b)));
}

export async function confirmDeposit(a, { silent = false } = {}) {
  const dep = a.deposit || {};
  if (!silent && !(await confirmDialog({ title: 'Confirmar sinal', text: `Confirma que o Pix de <b>${money(dep.amount)}</b> de ${esc(a.clientName)} caiu na conta? O horário fica confirmado.`, ok: 'Sinal recebido' }))) return false;
  const now = Date.now();
  const fresh = await S.db.get('appointments', a.id).catch(() => null);
  if (fresh && depositPaid(fresh)) { if (!silent) toast('Este sinal já estava registrado.'); return true; }
  if (fresh && fresh.status !== 'aguardando_sinal') { toast('Este horário não está mais aguardando sinal (foi cancelado ou expirou). Use "Reagendar".', 'err', 5000); return false; }
  const ops = [
    { op: 'update', path: 'appointments', id: a.id, data: { status: 'confirmado', 'deposit.status': 'pago', 'deposit.paidAt': now, 'deposit.method': 'pix', 'deposit.confirmedBy': S.user.uid, updatedAt: now } },
    sinalEntry(a, { by: S.user.uid, now }),
  ];
  if (a.clientPhone) ops.push({ op: 'set', path: `clientIndex/${a.clientPhone}/bookings`, id: a.id, data: { status: 'confirmado' }, merge: true });
  await S.db.batch(ops);
  if (!silent) toast('Sinal registrado. Horário confirmado!');
  return true;
}

export async function setStatus(a, status, extra = {}, moreOps = []) {
  const ops = [{ op: 'update', path: 'appointments', id: a.id, data: { status, updatedAt: Date.now(), ...extra } }, ...moreOps];
  if (ACTIVE(a) && !ACTIVE({ status })) {
    const locks = await fetchLocks(a.professionalId, a.date);
    ops.push(...lockDeleteOps(a, locks));
  }
  if (a.clientPhone) ops.push({ op: 'set', path: `clientIndex/${a.clientPhone}/bookings`, id: a.id, data: { status }, merge: true });
  await S.db.batch(ops);
}

const depChoice = (a, def) => `<div class="dep-choice">
  <div class="label">Sinal de ${money(depositHeld(a) || depositPaid(a))} já pago</div>
  <label class="radio-card"><input type="radio" name="dep" value="retido" ${def === 'retido' ? 'checked' : ''}><div><b>Fica com o salão</b><span>Continua como receita${S.salon.deposit?.policy ? ` (${esc(S.salon.deposit.policy)})` : ''}.</span></div></label>
  <label class="radio-card"><input type="radio" name="dep" value="devolvido" ${def === 'devolvido' ? 'checked' : ''}><div><b>Devolver para a cliente</b><span>Lança a devolução como saída do caixa.</span></div></label>
  ${a.status !== 'cancelado' && a.status !== 'faltou' ? `<label class="radio-card"><input type="radio" name="dep" value="" ${!def ? 'checked' : ''}><div><b>Decidir depois</b><span>Usar o sinal se ela reagendar. Fica no alerta até decidir.</span></div></label>` : ''}
  <label class="field dep-m hidden"><span>Devolvido por</span><select id="dep-m">${Object.entries(PAY_METHODS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
</div>`;
function bindDepChoice(m) { const upd = () => m.$('.dep-m')?.classList.toggle('hidden', m.$('[name=dep]:checked')?.value !== 'devolvido'); m.$$('[name=dep]').forEach((r) => r.onchange = upd); upd(); }

function openCancel(a, status = 'cancelado') {
  const waOn = status === 'cancelado' && S.salon.wa?.enabled && S.salon.wa?.cancel && a.clientPhone;
  const held = depositHeld(a);
  const m = modal({
    title: status === 'faltou' ? 'Marcar falta' : 'Cancelar agendamento', size: 'sm',
    body: `<div class="stack">
      <p class="muted">${esc(a.clientName)} — ${esc(a.serviceName)}, ${fmtDateRel(a.date)} às ${a.start}</p>
      ${status === 'cancelado' ? '<label class="field"><span>Motivo (opcional)</span><input id="cx-r" placeholder="Ex.: cliente pediu para remarcar"></label>' : ''}
      ${held ? depChoice(a, status === 'faltou' ? 'retido' : '') : ''}
      ${waOn ? '<label class="check"><input type="checkbox" id="cx-n" checked> Avisar a cliente pelo WhatsApp</label>' : ''}
    </div>`,
    footer: `<button class="btn btn-ghost" data-close>Voltar</button><button class="btn btn-danger" id="cx-ok">${status === 'faltou' ? 'Marcar falta' : 'Cancelar horário'}</button>`,
  });
  if (held) bindDepChoice(m);
  m.$('#cx-ok').onclick = (e) => busy(e.currentTarget, async () => {
    try {
      const fresh = await S.db.get('appointments', a.id).catch(() => null);
      if (fresh && !OPEN.includes(fresh.status)) { toast('Este horário já foi alterado em outro aparelho. Feche e abra de novo.', 'err'); m.close(); return; }
      const extra = status === 'cancelado' ? { cancelledAt: Date.now(), cancelledBy: 'salao', cancelReason: m.$('#cx-r')?.value.trim() || '', notifyCancel: !!m.$('#cx-n')?.checked } : { noShowAt: Date.now() };
      const res = held ? m.$('[name=dep]:checked')?.value : '';
      await setStatus(a, status, extra, res ? resolveDepositOps(a, res, { method: m.$('#dep-m')?.value, by: S.user.uid }) : []);
      toast(status === 'faltou' ? 'Falta registrada.' : 'Agendamento cancelado.'); m.close();
    } catch (err) { toast(friendlyError(err), 'err'); }
  });
}

export function openDepositDecision(a) {
  const m = modal({
    title: 'Sinal do horário', size: 'sm',
    body: `<div class="stack"><p class="muted">${esc(a.clientName)} — ${esc(a.serviceName)}, ${fmtDate(a.date, { short: true })} às ${a.start} · ${a.status === 'faltou' ? 'faltou' : a.status === 'cancelado' ? `cancelado ${a.cancelledBy === 'cliente' ? 'pela cliente' : 'pelo salão'}` : 'Pix pago depois do prazo'}</p>${depChoice({ ...a, status: 'cancelado' }, 'retido')}
      ${a.status !== 'cancelado' && a.status !== 'faltou' ? '' : '<p class="small muted">Se ela quiser remarcar usando o sinal, use "Reagendar" no agendamento.</p>'}</div>`,
    footer: `<button class="btn btn-ghost" data-close>Voltar</button><button class="btn btn-primary" id="dd-ok">Confirmar</button>`,
  });
  bindDepChoice(m);
  m.$('#dd-ok').onclick = (e) => busy(e.currentTarget, async () => {
    try {
      const fresh = await S.db.get('appointments', a.id).catch(() => null);
      if (fresh?.deposit?.resolution) { toast('Esse sinal já foi resolvido em outro aparelho.'); m.close(); return; }
      const res = m.$('[name=dep]:checked').value;
      const ops = resolveDepositOps(fresh || a, res, { method: m.$('#dep-m')?.value, by: S.user.uid });
      const cur = fresh || a;
      const hasEntry = (await apptEntries(a.id)).some((f) => f.category === 'Sinal');
      if (!hasEntry && depositPaid(cur) && cur.deposit?.mode !== 'transferido') ops.push(sinalEntry(cur, { by: S.user.uid }));
      await S.db.batch(ops); toast(res === 'devolvido' ? 'Devolução lançada no caixa.' : 'Sinal mantido como receita.'); m.close();
    } catch (err) { toast(friendlyError(err), 'err'); }
  });
}

// ===========================================================================
// Finalizar atendimento (checkout)
// ===========================================================================
export function openCheckout(id) {
  const a = S.appts.find((x) => x.id === id);
  if (!a) return;
  const svc = app.service(a.serviceId);
  const pkg = a.packageId ? S.packages.find((p) => p.id === a.packageId) : null;
  const pct = app.commissionFor(a.professionalId, a.serviceId);
  const forSale = S.products.filter((p) => p.active !== false && p.forSale);
  const lines = []; // produtos vendidos
  const depPaid = depositHeld(a);
  const pkgUnit = pkg ? round2((Number(pkg.price) || 0) / Math.max(1, Number(pkg.sessions) || 1)) : 0;
  const m = modal({
    title: 'Finalizar atendimento', size: 'md',
    body: `
      <div class="ap-head" style="margin-bottom:10px">${avatar(a.clientName, app.proColor(a.professionalId), 44)}
        <div class="grow"><b>${esc(a.clientName)}</b><div class="small muted">${esc(a.serviceName)} · ${esc(a.professionalName)} · ${fmtDateRel(a.date)} ${a.start}</div></div></div>
      <form id="co" class="stack">
        ${pkg ? `<div class="alert pink">${icon('gift')} Sessão do pacote de ${esc(pkg.serviceName)}: já paga no pacote. A comissão é calculada sobre ${money(pkgUnit)} por sessão.</div>` : ''}
        ${a.status === 'concluido' ? `<div class="alert warn">${icon('info')} Atendimento já concluído pela profissional. Registre aqui o que a cliente pagou.</div>` : ''}
        ${depPaid ? `<div class="alert ok">${icon('pix')} Sinal de ${money(depPaid)} já pago — descontado do total.</div>` : ''}
        <div class="grid2">
          <label class="field"><span>Valor do serviço</span><input name="price" inputmode="decimal" value="${String(pkg ? 0 : a.price ?? svc?.price ?? 0).replace('.', ',')}"></label>
          <label class="field"><span>Desconto</span><input name="discount" inputmode="decimal" value="0"></label>
        </div>
        ${forSale.length ? `<div><div class="label">Produtos vendidos</div><div id="co-lines" class="stack" style="gap:6px;margin-top:6px"></div>
          <div class="row mt-s"><select id="co-prod" class="grow"><option value="">Adicionar produto…</option>${forSale.map((p) => `<option value="${p.id}">${esc(p.name)} — ${money(p.price)} (${p.stock ?? 0} em estoque)</option>`).join('')}</select></div></div>` : ''}
        <div class="grid2">
          <label class="field"><span>Forma de pagamento</span><select name="method">${Object.entries(PAY_METHODS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
          <label class="field"><span>Situação</span><select name="paidStatus"><option value="pago">Pago agora</option><option value="pendente">Fica pendente (a receber)</option></select></label>
        </div>
        <div class="card card-pad" style="background:var(--surface-2)">
          <div class="row between"><span>Total a receber</span><b id="co-total" style="font-size:22px"></b></div>
          <div class="row between small muted mt-s"><span>Comissão de ${esc(firstName(a.professionalName))} (${pct}%)</span><span id="co-comm"></span></div>
          <div id="co-exc" class="small mt-s" style="color:var(--err)"></div>
        </div>
        ${(svc?.products || []).length ? `<p class="small muted">${icon('box', 14)} Baixa automática no estoque: ${svc.products.map((x) => `${esc(S.products.find((p) => p.id === x.productId)?.name || '?')} ×${x.qty}`).join(', ')}</p>` : ''}
      </form>`,
    footer: `<button class="btn btn-ghost" data-close>Voltar</button><button class="btn btn-ok" id="co-ok">${icon('check')} Concluir atendimento</button>`,
  });
  const f = m.$('#co');
  const calc = () => {
    const price = Math.max(0, parseMoney(f.price.value)), disc = Math.min(price, Math.max(0, parseMoney(f.discount.value)));
    const svcNet = Math.max(0, round2(price - disc));
    const prod = round2(sum(lines, (l) => l.price * l.qty));
    const excess = round2(Math.max(0, depPaid - svcNet - prod));
    const commBase = pkg ? pkgUnit : svcNet;
    m.$('#co-total').textContent = money(Math.max(0, round2(svcNet + prod - depPaid)));
    m.$('#co-comm').textContent = money(round2(commBase * pct / 100));
    m.$('#co-exc').textContent = excess ? `O sinal pago é maior que o total. Fica lançado "a pagar" a devolução de ${money(excess)} para a cliente.` : '';
    return { price, disc, svcNet, prod, excess, commBase };
  };
  const drawLines = () => {
    const box = m.$('#co-lines'); if (!box) return;
    box.innerHTML = lines.map((l, i) => `<div class="row"><span class="grow">${esc(l.name)}</span><input type="number" min="1" value="${l.qty}" data-q="${i}" style="width:70px"><span class="nowrap" style="width:90px;text-align:right">${money(l.price * l.qty)}</span><button type="button" class="icon-btn sm" data-rm="${i}">${icon('x', 16)}</button></div>`).join('');
    box.querySelectorAll('[data-q]').forEach((el) => el.oninput = () => { lines[el.dataset.q].qty = Math.max(1, Number(el.value) || 1); calc(); });
    box.querySelectorAll('[data-rm]').forEach((el) => el.onclick = () => { lines.splice(el.dataset.rm, 1); drawLines(); calc(); });
  };
  m.$('#co-prod')?.addEventListener('change', (e) => {
    const p = S.products.find((x) => x.id === e.target.value); e.target.value = '';
    if (!p) return;
    const ex = lines.find((l) => l.productId === p.id);
    if (ex) ex.qty++; else lines.push({ productId: p.id, name: p.name, price: Number(p.price) || 0, qty: 1 });
    drawLines(); calc();
  });
  f.price.oninput = calc; f.discount.oninput = calc; calc();
  m.$('#co-ok').onclick = (e) => busy(e.currentTarget, async () => {
    const { disc, svcNet, prod, excess, commBase } = calc();
    const method = f.method.value, paidStatus = f.paidStatus.value;
    const total = round2(svcNet + prod);
    const commissionValue = round2(commBase * pct / 100);
    // outro aparelho pode ter finalizado no meio tempo: confere no banco antes de lançar
    const fresh = await S.db.get('appointments', a.id).catch(() => null);
    if (fresh?.checkout) { toast('Este atendimento já foi finalizado em outro aparelho.', 'err', 5000); m.close(); return; }
    if (fresh && ['cancelado', 'faltou'].includes(fresh.status)) { toast('Este horário foi cancelado em outro aparelho.', 'err', 5000); m.close(); return; }
    // estoque: consumo do serviço + produtos vendidos (guardado para poder estornar depois)
    const moves = new Map();
    for (const x of svc?.products || []) moves.set(x.productId, (moves.get(x.productId) || 0) + Number(x.qty || 0));
    for (const l of lines) moves.set(l.productId, (moves.get(l.productId) || 0) + l.qty);
    const stock = {};
    for (const [pid, q] of moves) { const p = S.products.find((x) => x.id === pid); if (p && p.controls !== false && q) stock[pid] = q; }
    const svcDue = round2(Math.max(0, svcNet - depPaid)); // o sinal já entrou no financeiro quando foi pago
    const prodDue = round2(Math.max(0, prod - Math.max(0, depPaid - svcNet)));
    const ops = [{
      op: 'update', path: 'appointments', id: a.id, data: {
        status: 'concluido', updatedAt: Date.now(), completedAt: a.completedAt || Date.now(),
        checkout: { total, service: svcNet, discount: disc, products: lines, method, paidStatus: (svcDue + prodDue) > 0 ? paidStatus : 'pago', deposit: depPaid, depositExcess: excess, commissionBase: commBase, stock, at: Date.now(), by: S.user.uid },
        commissionPct: pct, commissionValue, price: pkg ? (a.price || 0) : round2(svcNet + disc),
      },
    }];
    if (svcDue > 0) ops.push({ op: 'set', path: 'finance', id: FID.svc(a.id), data: { type: 'in', category: 'Atendimento', description: `${a.serviceName} — ${a.clientName}${depPaid ? ' (restante após sinal)' : ''}`, amount: svcDue, date: a.date, method, status: paidStatus, apptId: a.id, clientId: a.clientId || null, clientName: a.clientName, professionalId: a.professionalId, createdAt: Date.now(), by: S.user.uid } });
    if (prodDue > 0) ops.push({ op: 'set', path: 'finance', id: FID.prod(a.id), data: { type: 'in', category: 'Venda de produto', description: `${lines.map((l) => `${l.name} ×${l.qty}`).join(', ')} — ${a.clientName}`, amount: prodDue, date: a.date, method, status: paidStatus, apptId: a.id, clientId: a.clientId || null, clientName: a.clientName, professionalId: a.professionalId, createdAt: Date.now(), by: S.user.uid } });
    if (excess > 0 && app.can('finance')) ops.push({ op: 'set', path: 'finance', id: FID.sinalExcess(a.id), data: { type: 'out', category: 'Devolução de sinal', description: `Devolver diferença do sinal — ${a.clientName}`, amount: excess, date: a.date, method: 'pix', status: 'pendente', apptId: a.id, clientId: a.clientId || null, clientName: a.clientName, createdAt: Date.now(), by: S.user.uid } });
    for (const [pid, q] of Object.entries(stock)) ops.push({ op: 'update', path: 'products', id: pid, data: { stock: S.db.INC(-q) } });
    if (a.clientPhone) ops.push({ op: 'set', path: `clientIndex/${a.clientPhone}/bookings`, id: a.id, data: { status: 'concluido' }, merge: true });
    try {
      await S.db.batch(ops);
      toast(paidStatus === 'pago' ? `Recebido ${money(Math.max(0, total - depPaid))}. Atendimento concluído!` : 'Concluído. Pagamento ficou pendente.');
      m.close();
      const low = [...moves.keys()].map((pid) => S.products.find((x) => x.id === pid)).filter((p) => p && p.controls !== false && (Number(p.stock) - moves.get(p.id)) <= (Number(p.minStock) || 0));
      if (low.length) setTimeout(() => toast(`Estoque baixo: ${low.map((p) => p.name).join(', ')}`, 'info', 5000), 600);
    } catch (err) { toast(friendlyError(err), 'err'); }
  });
}

function openPayPending(a) {
  const fins = S.finance.filter((f) => f.apptId === a.id && f.status === 'pendente');
  const m = modal({
    title: 'Registrar pagamento', size: 'sm',
    body: `<div class="stack"><p>${esc(a.clientName)} — <b>${money(a.checkout?.total)}</b></p>
      <label class="field"><span>Forma de pagamento</span><select id="pp-m">${Object.entries(PAY_METHODS).map(([k, v]) => `<option value="${k}" ${k === a.checkout?.method ? 'selected' : ''}>${v}</option>`).join('')}</select></label></div>`,
    footer: `<button class="btn btn-ghost" data-close>Voltar</button><button class="btn btn-ok" id="pp-ok">Confirmar recebimento</button>`,
  });
  m.$('#pp-ok').onclick = (e) => busy(e.currentTarget, async () => {
    const method = m.$('#pp-m').value;
    const ops = [{ op: 'update', path: 'appointments', id: a.id, data: { 'checkout.paidStatus': 'pago', 'checkout.method': method, 'checkout.paidAt': Date.now() } }];
    // lançamentos pendentes podem não estar carregados (financeiro restrito): procura direto
    let list = fins;
    if (!list.length) list = await S.db.list('finance', { where: [['apptId', '==', a.id], ['status', '==', 'pendente']] }).catch(() => []);
    list.forEach((f) => ops.push({ op: 'update', path: 'finance', id: f.id, data: { status: 'pago', method, paidAt: Date.now() } }));
    try { await S.db.batch(ops); toast('Pagamento registrado.'); m.close(); } catch (err) { toast(friendlyError(err), 'err'); }
  });
}

function openFixDone(a) {
  const m = modal({
    title: 'Corrigir dados', size: 'sm',
    body: `<p class="small muted mb">Corrige nome, telefone e observações sem mexer em valores, estoque ou financeiro.</p>
      <div class="stack"><label class="field"><span>Nome</span><input id="fx-n" value="${esc(a.clientName)}"></label>
      <label class="field"><span>WhatsApp</span><input id="fx-p" value="${esc(phoneFmt(a.clientPhone))}"></label>
      <label class="field"><span>Observações</span><textarea id="fx-o">${esc(a.notes || '')}</textarea></label></div>`,
    footer: `<button class="btn btn-ghost" data-close>Voltar</button><button class="btn btn-primary" id="fx-ok">Salvar</button>`,
  });
  maskPhoneInput(m.$('#fx-p'));
  m.$('#fx-ok').onclick = (e) => busy(e.currentTarget, async () => {
    try { await S.db.update('appointments', a.id, { clientName: m.$('#fx-n').value.trim(), clientPhone: phoneKey(m.$('#fx-p').value), notes: m.$('#fx-o').value.trim() }); toast('Corrigido.'); m.close(); }
    catch (err) { toast(friendlyError(err), 'err'); }
  });
}

// ===========================================================================
// WhatsApp: fila de mensagens (processada pelo robô no servidor)
// ===========================================================================
export async function queueMessage({ to, name, text, kind = 'manual', apptId = null, clientId = null, campaign = null }) {
  return S.db.add('messages', { to: phoneKey(to), name: name || '', text, kind, apptId, clientId, campaign, status: 'fila', createdAt: Date.now(), by: S.user.uid });
}

// ===========================================================================
// Clientes
// ===========================================================================
export function clientStats(cid) {
  const list = S.appts.filter((a) => a.clientId === cid);
  const done = list.filter((a) => a.status === 'concluido');
  const spent = sum(done, (a) => a.checkout?.total ?? a.price);
  const last = sortBy(done, '-date')[0];
  const next = sortBy(list.filter((a) => a.date >= today() && ['agendado', 'confirmado'].includes(a.status)), 'date', 'start')[0];
  return { list, done, visits: done.length, spent, avg: done.length ? spent / done.length : 0, last, next, noShows: list.filter((a) => a.status === 'faltou').length, cancels: list.filter((a) => a.status === 'cancelado').length };
}

export function openClientForm(id, onSaved) {
  const c = id ? app.client(id) : {};
  const m = modal({
    title: id ? 'Editar cliente' : 'Nova cliente', size: 'md',
    body: `<form id="cf" class="stack">
      <div class="grid2">
        <label class="field"><span>Nome completo</span><input name="name" value="${esc(c.name || '')}" required></label>
        <label class="field"><span>WhatsApp</span><input name="phone" inputmode="tel" value="${esc(phoneFmt(c.phone || ''))}" placeholder="(11) 99999-9999"></label>
      </div>
      <div class="grid2">
        <label class="field"><span>Data de nascimento</span><input type="date" name="birthday" value="${esc(c.birthday && c.birthday.length === 10 ? c.birthday : '')}"></label>
        <label class="field"><span>E-mail</span><input type="email" name="email" value="${esc(c.email || '')}"></label>
      </div>
      <div class="grid2">
        <label class="field"><span>Instagram</span><input name="instagram" value="${esc(c.instagram || '')}" placeholder="@"></label>
        <label class="field"><span>Etiquetas</span><input name="tags" value="${esc((c.tags || []).join(', '))}" placeholder="VIP, noiva, cabelo cacheado"></label>
      </div>
      <label class="field"><span>Ficha / observações importantes</span><textarea name="notes" rows="3" placeholder="Alergias, fórmula de coloração, preferências…">${esc(c.notes || '')}</textarea><small>Aparece em destaque ao agendar e no atendimento.</small></label>
      <label class="check"><input type="checkbox" name="waOptOut" ${c.waOptOut ? 'checked' : ''}> Não enviar mensagens automáticas para esta cliente</label>
    </form>`,
    footer: `<button class="btn btn-ghost" data-close>Cancelar</button><button class="btn btn-primary" id="cf-ok">Salvar</button>`,
  });
  maskPhoneInput(m.$('[name=phone]'));
  m.$('#cf-ok').onclick = (e) => busy(e.currentTarget, async () => {
    const d = formData(m.$('#cf'));
    if (!d.name.trim()) return toast('Informe o nome.', 'err');
    if (d.phone && !phoneValid(d.phone)) return toast('WhatsApp inválido.', 'err');
    const phone = phoneKey(d.phone);
    const dup = phone && S.clients.find((x) => x.phone === phone && x.id !== id);
    if (dup && !(await confirmDialog({ title: 'Telefone já cadastrado', text: `Este WhatsApp já pertence a <b>${esc(dup.name)}</b>. Salvar mesmo assim?`, ok: 'Salvar' }))) return;
    const data = { name: d.name.trim(), phone, birthday: d.birthday || '', email: d.email.trim(), instagram: d.instagram.trim(), tags: d.tags.split(',').map((t) => t.trim()).filter(Boolean), notes: d.notes.trim(), waOptOut: d.waOptOut, updatedAt: Date.now() };
    try {
      let cid = id;
      if (id) await S.db.update('clients', id, data);
      else cid = await S.db.add('clients', { ...data, createdAt: Date.now(), source: 'painel' });
      toast('Cliente salva.'); m.close(); onSaved?.(cid);
    } catch (err) { toast(friendlyError(err), 'err'); }
  });
}

// ===========================================================================
// Bloqueios de horário e folgas
// ===========================================================================
export function openBlockForm(pre = {}) {
  const pros = app.visiblePros();
  const m = modal({
    title: 'Bloquear horário', size: 'sm',
    body: `<form id="bf" class="stack">
      <label class="field"><span>Profissional</span><select name="pro">${pros.map((p) => `<option value="${p.id}" ${p.id === pre.professionalId ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>
      <label class="field"><span>Data</span><input type="date" name="date" value="${pre.date || today()}"></label>
      <label class="check"><input type="checkbox" name="allDay"> Dia inteiro (folga)</label>
      <div class="grid2" id="bf-t"><label class="field"><span>De</span><input type="time" name="start" value="${pre.start || '12:00'}"></label><label class="field"><span>Até</span><input type="time" name="end" value="${pre.end || toHHMM(toMin(pre.start || '12:00') + 60)}"></label></div>
      <label class="field"><span>Motivo</span><input name="reason" placeholder="Ex.: almoço, curso, médico"></label>
      <p class="small muted">O horário some da página de agendamento online.</p>
    </form>`,
    footer: `<button class="btn btn-ghost" data-close>Cancelar</button><button class="btn btn-primary" id="bf-ok">Bloquear</button>`,
  });
  const f = m.$('#bf');
  f.allDay.onchange = () => m.$('#bf-t').classList.toggle('hidden', f.allDay.checked);
  m.$('#bf-ok').onclick = (e) => busy(e.currentTarget, async () => {
    const d = formData(f);
    try {
      if (d.allDay) {
        await S.db.update('professionals', d.pro, { [`dateHours.${d.date}`]: { on: false, reason: d.reason || 'Folga' } });
      } else {
        if (toMin(d.end) <= toMin(d.start)) return toast('Horário final deve ser depois do inicial.', 'err');
        const id = S.db.newId('blocks');
        const ops = [{ op: 'set', path: 'blocks', id, data: { professionalId: d.pro, date: d.date, start: d.start, end: d.end, reason: d.reason.trim(), createdAt: Date.now(), by: S.user.uid } }];
        ops.push(...lockCreateOps({ id, professionalId: d.pro, date: d.date, start: d.start, duration: toMin(d.end) - toMin(d.start) }, { overwrite: true, kind: 'block' }));
        await S.db.batch(ops);
      }
      toast('Bloqueio criado.'); m.close();
    } catch (err) { toast(friendlyError(err), 'err'); }
  });
}

export async function removeBlock(b) {
  if (!(await confirmDialog({ title: 'Remover bloqueio', text: `Liberar ${fmtDateRel(b.date)} das ${b.start} às ${b.end}${b.reason ? ` (${esc(b.reason)})` : ''}?`, ok: 'Liberar' }))) return;
  try {
    const locks = await fetchLocks(b.professionalId, b.date);
    const ops = [{ op: 'delete', path: 'blocks', id: b.id }, ...lockDeleteOps({ id: b.id, professionalId: b.professionalId, date: b.date, start: b.start, duration: toMin(b.end) - toMin(b.start) }, locks)];
    await S.db.batch(ops); toast('Horário liberado.');
  } catch (e) { toast(friendlyError(e), 'err'); }
}

export { roundDuration, DOW };
export { openClient } from './ficha.js';
