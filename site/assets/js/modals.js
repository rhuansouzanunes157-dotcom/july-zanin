// Fluxos principais: agendamento, detalhes, finalizar (checkout), cliente, bloqueio
import { tagPicker } from './lists.js';
import { paymentEditor, allocate, methodsText, receiptText, canDiscount, DISCOUNT_REASONS, COURTESY_REASONS } from './checkout.js';
import { serviceMaterials, stockMoves, unitCost, fmtStock, psize, fractional, MEASURES, pmeasure, stockLogOps, goesNegative } from './stock.js';
import { app, S } from './app.js';
import { ensureOpen, dayClosed } from './cash.js';
import {
  esc, money, parseMoney, round2, phoneKey, phoneFmt, phoneValid, maskPhoneInput, waLink, today, fmtDate, fmtDateRel, toMin, toHHMM,
  STATUS, PAY_METHODS, addDays, norm, firstName, renderTemplate, apptVars, birthdayKey, age, sortBy, sum, fmtDateTime, DOW,
} from './util.js';
import { icon, modal, toast, confirmDialog, busy, avatar, formData, empty } from './ui.js';
import { hoursFor, lockCreateOps, lockDeleteOps, lockTimes, lockIdsFor, freeStarts, overlaps, roundDuration } from './schedule.js';
import { friendlyError } from './data.js';
import { cashbackLine, loyOn, giftOn, cashbackOf, maxUse, earnFor, earnOp, useOp, findGift, giftState, giftUseOps, fmtCode, GIFT_STATUS } from './loyalty.js';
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
        ${!editing ? `<div class="rep-row"><label class="field"><span>Repetir</span><select id="af-rep"><option value="0">Não repete</option><option value="7">Toda semana</option><option value="14">A cada 2 semanas</option><option value="21">A cada 3 semanas</option><option value="28">A cada 4 semanas</option></select></label>
          <label class="field hidden" id="af-rep-n-f"><span>Quantas vezes (total)</span><input id="af-rep-n" type="number" inputmode="numeric" min="2" max="26" value="4"></label></div>
          <div id="af-rep-info" class="small muted"></div>` : ''}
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
    if (ov.length) msgs.push(`Horário ocupado: ${ov.map((o) => `<b>${esc(o.clientName)}</b> (${o.start}–${o.end})`).join(', ')}.`);
    const h = hoursFor(app.pro(pid), date, S.salon);
    if (!h.on) msgs.push(`${esc(app.proName(pid))} não atende neste dia (${esc(h.reason || 'folga')}).`);
    else if (toMin(start) < toMin(h.start) || toMin(start) + dur > toMin(h.end)) msgs.push('Fora do horário de expediente.');
    const blk = S.blocks.find((b) => b.professionalId === pid && b.date === date && toMin(start) < toMin(b.end) && toMin(start) + dur > toMin(b.start));
    if (blk) msgs.push(`Horário bloqueado: ${esc(blk.reason || 'bloqueio')} (${blk.start}–${blk.end}).`);
    const past = date < today() && !editing ? '<div class="small muted mt-s">Data no passado (lançamento retroativo).</div>' : '';
    const fit = !!m.$('#af-fit')?.checked;
    w.innerHTML = msgs.length ? `<div class="alert ${fit ? 'warn' : 'err'}">${icon('alert')}<div>${msgs.join('<br>')}<br><b>${fit ? 'Vai salvar como encaixe.' : 'Escolha um horário livre acima.'}</b>${app.can('agendaAll') ? `<label class="check mt-s"><input type="checkbox" id="af-fit" ${fit ? 'checked' : ''}> Encaixe: atender mesmo assim (ex.: enquanto a tinta age)</label>` : ''}</div></div>` : past;
    m.$('#af-fit')?.addEventListener('change', checkConflicts);
    return msgs;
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
  const repInfo = () => {
    const sel = m.$('#af-rep'); if (!sel) return;
    const step = Number(sel.value) || 0, n = Math.min(26, Math.max(2, Number(m.$('#af-rep-n').value) || 2));
    m.$('#af-rep-n-f').classList.toggle('hidden', !step);
    const d0 = $('date').value;
    m.$('#af-rep-info').innerHTML = step && d0 ? `${icon('calendar', 14)} ${n} horários: de ${fmtDate(d0)} até ${fmtDate(addDays(d0, step * (n - 1)))}. Datas sem horário livre são puladas (você vê antes de salvar).` : '';
  };
  m.$('#af-rep')?.addEventListener('change', repInfo);
  m.$('#af-rep-n')?.addEventListener('input', repInfo);
  $('date').addEventListener('change', repInfo);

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
    // horário ocupado? confere na agenda e nas travas do banco (pega agendamentos que este aparelho ainda não viu)
    const fit = !!m.$('#af-fit')?.checked;
    const willBeActive = !editing || ACTIVE({ status: d.status || editing.status });
    const want = lockIdsFor(pro.id, d.date, d.start, duration);
    const locksNow = willBeActive ? await fetchLocks(pro.id, d.date).catch(() => []) : [];
    const taken = locksNow.filter((l) => want.includes(l.id) && l.apptId !== id);
    const problems = willBeActive ? checkConflicts() : [];
    if (willBeActive && taken.length && !problems.length) problems.push('horário ocupado');
    if (problems.length && !fit) { checkConflicts(); if (taken.length && !m.$('#af-warn').textContent.trim()) m.$('#af-warn').innerHTML = `<div class="alert err">${icon('alert')}<div>Este horário acabou de ser ocupado (${taken.map((l) => l.time).join(', ')}). Escolha outro.</div></div>`; refreshSlots(); return toast('Horário ocupado ou fora do expediente. Escolha um horário livre.', 'err', 4500); }
    const takenIds = new Set(taken.map((l) => l.id));
    const ownIds = new Set(locksNow.filter((l) => l.apptId === id).map((l) => l.id));
    // trava só o que está livre (create falha se outra pessoa pegou no mesmo instante); encaixe não rouba a trava de ninguém
    const lockOps = (ap) => lockCreateOps(ap).filter((o) => !takenIds.has(o.id) && !ownIds.has(o.id));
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
        const keep = ACTIVE(appt) ? new Set(want) : new Set();
        ops.push(...lockDeleteOps(editing, locks).filter((o) => !keep.has(o.id)));
        if (!keep.size) ownIds.clear();
      }
      if (ACTIVE(appt) && (moved || !ACTIVE(editing))) ops.push(...lockOps({ ...appt, id }));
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
      if (fit && problems.length) appt.fit = true;
      ops.push({ op: 'set', path: 'appointments', id, data: appt });
      ops.push(...lockOps({ ...appt, id }));
    }
    const io = indexOp({ ...appt, id }); if (io) ops.push(io);
    // repetição: cria os próximos horários da série (pula datas sem horário)
    const repStep = !editing ? Number(m.$('#af-rep')?.value) || 0 : 0;
    let repMade = 0;
    if (repStep) {
      const n = Math.min(26, Math.max(2, Number(m.$('#af-rep-n').value) || 2));
      const seriesId = S.db.newId('appointments');
      appt.seriesId = seriesId; appt.seriesIdx = 1; appt.seriesStep = repStep;
      const plan = await planSeries({ pro, appt, step: repStep, n });
      if (plan.skip.length) {
        const ok = await confirmDialog({ title: 'Algumas datas não têm horário', text: `Estas datas serão puladas:<br>${plan.skip.map((x) => `• ${esc(fmtDate(x.date))}: ${esc(x.why)}`).join('<br>')}<br><br>Criar os outros ${plan.ok.length + 1} horários?`, ok: 'Criar assim' });
        if (!ok) { delete appt.seriesId; delete appt.seriesIdx; delete appt.seriesStep; return; }
      }
      plan.ok.forEach((date, i) => {
        const nid = S.db.newId('appointments');
        const ap = { ...appt, date, seriesIdx: i + 2, packageId: null, fit: false, reminders: { confirm: Date.now() }, status: 'agendado' };
        delete ap.deposit;
        ops.push({ op: 'set', path: 'appointments', id: nid, data: ap });
        ops.push(...lockCreateOps({ ...ap, id: nid }));
        const io2 = indexOp({ ...ap, id: nid }); if (io2) ops.push(io2);
      });
      repMade = plan.ok.length + 1;
    }
    if (pre.waitlistId && !editing) ops.push({ op: 'update', path: 'waitlist', id: pre.waitlistId, data: { status: 'agendada', closedAt: Date.now(), apptId: id } });
    try {
      await S.db.batch(ops);
      toast(editing ? 'Agendamento atualizado.' : repMade ? `${repMade} agendamentos criados (série).` : 'Agendamento criado.');
      m.close();
    } catch (e) {
      if (e.code === 'permission-denied' && ops.some((o) => o.op === 'create')) { refreshSlots(); return toast('Alguém acabou de marcar esse horário. Escolha outro.', 'err', 5000); }
      toast(friendlyError(e), 'err');
    }
  });
}

// Datas da série: confere expediente, bloqueios, agenda e travas de cada data
async function planSeries({ pro, appt, step, n }) {
  const ok = [], skip = [];
  for (let k = 1; k < n; k++) {
    const date = addDays(appt.date, step * k);
    const h = hoursFor(pro, date, S.salon);
    const s0 = toMin(appt.start), s1 = s0 + appt.duration;
    let why = '';
    if (!h.on) why = h.reason || 'não atende';
    else if (s0 < toMin(h.start) || s1 > toMin(h.end)) why = 'fora do expediente';
    else if ((h.breaks || []).some(([b0, b1]) => s0 < toMin(b1) && s1 > toMin(b0))) why = 'intervalo';
    else if (S.blocks.some((b) => b.professionalId === pro.id && b.date === date && s0 < toMin(b.end) && s1 > toMin(b.start))) why = 'horário bloqueado';
    else if (overlaps(S.appts, { professionalId: pro.id, date, start: appt.start, duration: appt.duration }).length) why = 'horário ocupado';
    else {
      const want = lockIdsFor(pro.id, date, appt.start, appt.duration);
      const locks = await fetchLocks(pro.id, date).catch(() => []);
      if (locks.some((l) => want.includes(l.id))) why = 'horário ocupado';
    }
    if (why) skip.push({ date, why }); else ok.push(date);
  }
  return { ok, skip };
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
      ${c && isActive && cashbackLine(c) ? `<div class="alert ok mt-s small" id="ap-cb">${icon('gift', 15)}<div>Ela tem ${cashbackLine(c)} para usar ao finalizar.</div></div>` : ''}
      ${dep ? `<div class="alert ${depositNeedsDecision(a) || depositLate(a) ? 'err' : dep.status === 'pago' ? 'ok' : 'warn'} mt-s small">${icon('pix')}<div>Sinal de <b>${money(dep.amount)}</b> ${depositPaid(a) ? `pago${dep.paidAt ? ` em ${fmtDateTime(dep.paidAt)}` : ''}${dep.mode === 'mercadopago' ? ' (Mercado Pago)' : dep.mode === 'transferido' ? ' (transferido de outro horário)' : ''}${dep.status === 'pago_apos_expirar' ? ' <b>depois do prazo</b>' : ''}` : dep.status === 'expirado' ? 'não pago no prazo' : `aguardando pagamento${dep.expiresAt ? ` até ${fmtDateTime(dep.expiresAt)}` : ''}`}${dep.resolution === 'retido' ? ' · <b>retido pelo salão</b>' : dep.resolution === 'devolvido' ? ' · <b>devolvido à cliente</b>' : dep.resolution === 'transferido' ? ' · <b>usado em outro horário</b>' : ''}${depositNeedsDecision(a) || depositLate(a) ? '<br><b>Decida se o sinal fica com o salão ou se devolve.</b>' : ''}</div></div>` : ''}
      <dl class="ap-info">
        <div><dt>Serviço</dt><dd>${esc(a.serviceName)}</dd></div>
        <div><dt>Profissional</dt><dd><span class="dot" style="--c:${color}"></span> ${esc(a.professionalName)}</dd></div>
        <div><dt>Data</dt><dd>${fmtDate(a.date, { long: true })}</dd></div>
        <div><dt>Horário</dt><dd>${a.start} – ${a.end}</dd></div>
        ${a.seriesId ? `<div id="ap-series"><dt>Repete</dt><dd>${seriesText(a)}</dd></div>` : ''}
        <div><dt>Valor</dt><dd>${pkg ? `Pacote (${esc(pkg.serviceName)})` : money(a.price)}</dd></div>
        ${co ? `<div><dt>Pagamento</dt><dd>${money(co.total)} · ${PAY_METHODS[co.method] || '—'} ${co.paidStatus === 'pendente' ? '<span class="badge warn">pendente</span>' : '<span class="badge ok">pago</span>'}</dd></div>` : ''}
        ${a.commissionValue != null && (app.can('team') || a.professionalId === S.myPro) ? `<div><dt>Comissão</dt><dd>${money(a.commissionValue)} (${a.commissionPct}%)</dd></div>` : ''}
      </dl>
      ${a.notes ? `<div class="alert mt" style="background:var(--surface-2);color:var(--ink-2)">${icon('edit')} ${esc(a.notes)}</div>` : ''}
      ${a.confirmedByClient ? `<div class="small muted mt-s">${icon('check', 14)} Cliente confirmou pelo WhatsApp</div>` : ''}
      ${a.status === 'cancelado' ? `<div class="small muted mt-s">Cancelado ${a.cancelledBy === 'cliente' ? 'pela cliente' : 'pelo salão'}${a.cancelReason ? ` — ${esc(a.cancelReason)}` : ''}${a.cancelledAt ? ` em ${fmtDateTime(a.cancelledAt)}` : ''}</div>` : ''}
      <div class="ap-actions">
        ${a.status === 'aguardando_sinal' && app.can('checkout') ? `<button class="btn btn-ok btn-sm" data-act="sinal">${icon('pix', 16)} Sinal recebido</button>` : ''}
        ${a.deposit?.proofId && app.can('finance') && S.proofs.some((p) => p.id === a.deposit.proofId) ? `<button class="btn btn-soft btn-sm" data-act="comprovante">${icon('image', 16)} Ver comprovante</button>` : ''}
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
      else if (name === 'comprovante') { m.close(); const { openProofs } = await import('./proofs.js'); openProofs(app, a.deposit.proofId); }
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
  // agendamento com vários serviços: o sinal é um só (a soma) e confirma todos juntos
  const group = a.groupId ? S.appts.filter((x) => x.groupId === a.groupId && x.status === 'aguardando_sinal') : [a];
  if (!group.some((x) => x.id === a.id)) group.unshift(a);
  const total = group.reduce((t, x) => t + (Number(x.deposit?.amount) || 0), 0);
  if (!silent && !(await confirmDialog({ title: 'Confirmar sinal', text: `Confirma que o Pix de <b>${money(total)}</b> de ${esc(a.clientName)} caiu na conta? ${group.length > 1 ? `Os ${group.length} serviços ficam confirmados.` : 'O horário fica confirmado.'}`, ok: 'Sinal recebido' }))) return false;
  const now = Date.now();
  const ops = [];
  for (const x of group) {
    const fresh = await S.db.get('appointments', x.id).catch(() => null);
    if (fresh && depositPaid(fresh)) continue;
    if (fresh && fresh.status !== 'aguardando_sinal') { if (x.id === a.id) { toast('Este horário não está mais aguardando sinal (foi cancelado ou expirou). Use "Reagendar".', 'err', 5000); return false; } continue; }
    ops.push({ op: 'update', path: 'appointments', id: x.id, data: { status: 'confirmado', 'deposit.status': 'pago', 'deposit.paidAt': now, 'deposit.method': 'pix', 'deposit.confirmedBy': S.user.uid, updatedAt: now } });
    if (Number(x.deposit?.amount) > 0) ops.push(sinalEntry(x, { by: S.user.uid, now }));
    if (x.clientPhone) ops.push({ op: 'set', path: `clientIndex/${x.clientPhone}/bookings`, id: x.id, data: { status: 'confirmado' }, merge: true });
  }
  if (!ops.length) { if (!silent) toast('Este sinal já estava registrado.'); return true; }
  await S.db.batch(ops);
  if (!silent) toast('Sinal registrado. Horário confirmado!');
  return true;
}

// Série (agendamento recorrente)
export function seriesOf(a) { return a?.seriesId ? sortBy(S.appts.filter((x) => x.seriesId === a.seriesId), 'date') : []; }
export function nextOfSeries(a) { return seriesOf(a).filter((x) => x.id !== a.id && x.date > a.date && OPEN.includes(x.status) && !x.deposit); }
function seriesText(a) {
  const all = seriesOf(a); const i = all.findIndex((x) => x.id === a.id) + 1;
  const step = a.seriesStep || 0;
  const every = { 7: 'toda semana', 14: 'a cada 2 semanas', 21: 'a cada 3 semanas', 28: 'a cada 4 semanas' }[step] || 'série';
  const nx = nextOfSeries(a)[0];
  return `${icon('repeat', 14)} ${every} · ${i} de ${all.length}${nx ? ` · próximo ${fmtDate(nx.date, { short: true })}` : ''}`;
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
      ${status === 'cancelado' && nextOfSeries(a).length ? `<label class="check"><input type="checkbox" id="cx-series"> Cancelar também os próximos ${nextOfSeries(a).length} horários desta série</label>` : ''}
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
      const more = res ? resolveDepositOps(a, res, { method: m.$('#dep-m')?.value, by: S.user.uid }) : [];
      const rest = m.$('#cx-series')?.checked ? nextOfSeries(a) : [];
      for (const x of rest) {
        more.push({ op: 'update', path: 'appointments', id: x.id, data: { status: 'cancelado', updatedAt: Date.now(), ...extra, notifyCancel: false } });
        more.push(...lockDeleteOps(x, await fetchLocks(x.professionalId, x.date).catch(() => [])));
        if (x.clientPhone) more.push({ op: 'set', path: `clientIndex/${x.clientPhone}/bookings`, id: x.id, data: { status: 'cancelado' }, merge: true });
      }
      await setStatus(a, status, extra, more);
      toast(status === 'faltou' ? 'Falta registrada.' : rest.length ? `${rest.length + 1} horários cancelados.` : 'Agendamento cancelado.'); m.close();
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
  const usable = S.products.filter((p) => p.active !== false && p.controls !== false);
  const lines = []; // produtos vendidos
  const mats = serviceMaterials(svc).map((x) => ({ productId: x.productId, qty: x.qty })); // material usado (ml, g...)
  const depPaid = depositHeld(a);
  const pkgUnit = pkg ? round2((Number(pkg.price) || 0) / Math.max(1, Number(pkg.sessions) || 1)) : 0;
  const okDisc = canDiscount();
  const group = a.groupId ? sortBy(S.appts.filter((x) => x.groupId === a.groupId && x.id !== a.id && !x.checkout && OPEN.includes(x.status)), 'start') : [];
  const cbBal = a.clientId && loyOn() ? cashbackOf(a.clientId).balance : 0;
  let gift = null; // vale aplicado
  const m = modal({
    title: 'Finalizar e receber', size: 'md', cls: 'co-modal',
    body: `
      <div class="ap-head" style="margin-bottom:10px">${avatar(a.clientName, app.proColor(a.professionalId), 44)}
        <div class="grow"><b>${esc(a.clientName)}</b><div class="small muted">${esc(a.serviceName)} · ${esc(a.professionalName)} · ${fmtDateRel(a.date)} ${a.start}</div></div></div>
      <form id="co" class="stack">
        ${pkg ? `<div class="alert pink">${icon('gift')} Sessão do pacote de ${esc(pkg.serviceName)}: já paga no pacote. A comissão é calculada sobre ${money(pkgUnit)} por sessão.</div>` : ''}
        ${a.status === 'concluido' ? `<div class="alert warn">${icon('info')} Atendimento já concluído pela profissional. Registre aqui o que a cliente pagou.</div>` : ''}
        ${group.length ? `<div class="alert">${icon('calendar')}<div>Ela também tem ${group.map((g) => `<b>${esc(g.serviceName)}</b> (${g.start}, ${esc(firstName(g.professionalName))})`).join(', ')} hoje. Finalize cada serviço com a profissional que fez, para a comissão sair certa.</div></div>` : ''}
        <div class="co-sec"><div class="co-h">${icon('scissors', 16)} Serviço</div>
          <div class="grid2">
            <label class="field"><span>Valor do serviço</span><input name="price" inputmode="decimal" value="${String(pkg ? 0 : a.price ?? svc?.price ?? 0).replace('.', ',')}" ${pkg ? 'readonly' : ''}></label>
            <div class="field"><span>Desconto</span><div class="disc-in"><input name="discount" inputmode="decimal" value="0" ${okDisc ? '' : 'disabled'}><div class="seg mini" id="co-dt"><label><input type="radio" name="dtype" value="rs" checked><span>R$</span></label><label><input type="radio" name="dtype" value="pct"><span>%</span></label></div></div></div>
          </div>
          <div class="grid2" id="co-dr" hidden><label class="field"><span>Motivo do desconto</span><select name="dreason">${DISCOUNT_REASONS.map((r) => `<option>${r}</option>`).join('')}</select></label><div></div></div>
          ${okDisc && !pkg ? `<label class="check"><input type="checkbox" name="courtesy" id="co-cort"> Cortesia (não cobrar este serviço)</label>
          <label class="field" id="co-cr" hidden><span>Motivo da cortesia</span><select name="creason">${COURTESY_REASONS.map((r) => `<option>${r}</option>`).join('')}</select></label>` : ''}
          ${!okDisc ? '<p class="tiny muted">Desconto e cortesia só com autorização da administradora.</p>' : ''}
        </div>
        ${usable.length ? `<div class="co-sec"><div class="co-h">${icon('box', 16)} Material usado <span class="tiny muted">(sai do estoque)</span></div><div id="co-mats" class="stack" style="gap:6px"></div>
          <div class="row mt-s"><select id="co-mat" class="grow"><option value="">+ Outro material usado…</option>${usable.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select></div></div>` : ''}
        ${forSale.length ? `<div class="co-sec"><div class="co-h">${icon('tag', 16)} Produtos vendidos</div><div id="co-lines" class="stack" style="gap:6px"></div>
          <div class="row mt-s"><select id="co-prod" class="grow"><option value="">+ Adicionar produto…</option>${forSale.map((p) => `<option value="${p.id}" ${p.controls !== false && Number(p.stock) < psize(p) ? 'disabled' : ''}>${esc(p.name)} — ${money(p.price)}${p.controls !== false ? ` (${fmtStock(p)})` : ''}</option>`).join('')}</select></div></div>` : ''}
        ${!pkg && ((loyOn() && cbBal > 0) || giftOn()) ? `<div class="co-sec" id="co-cred"><div class="co-h">${icon('gift', 16)} Cashback e vale-presente</div>
          ${loyOn() && cbBal > 0 ? `<label class="check"><input type="checkbox" id="co-cb" checked> Usar cashback <b>(saldo ${money(cbBal)})</b></label>` : ''}
          ${giftOn() ? `<div class="row gift-in"><input id="co-gift" class="grow" placeholder="Código do vale-presente" autocomplete="off" autocapitalize="characters"><button type="button" class="btn btn-soft btn-sm" id="co-gift-ok">Aplicar</button></div><div id="co-gift-info" class="small"></div>` : ''}
        </div>` : ''}
        <div class="grid2"><label class="field"><span>Gorjeta <i class="muted">(vai para ${esc(firstName(a.professionalName))})</i></span><input name="tip" inputmode="decimal" value="0"></label>
          <label class="field"><span>Situação</span><select name="paidStatus"><option value="pago">Pago agora</option><option value="pendente">Fica pendente (a receber)</option></select></label></div>
        <div class="co-sum card card-pad">
          <div class="row between small"><span>Serviço</span><span id="s-svc"></span></div>
          <div class="row between small" id="s-disc-r"><span>Desconto</span><span id="s-disc"></span></div>
          <div class="row between small" id="s-prod-r"><span>Produtos</span><span id="s-prod"></span></div>
          <div class="row between small" id="s-tip-r"><span>Gorjeta</span><span id="s-tip"></span></div>
          ${depPaid ? `<div class="row between small"><span>${icon('pix', 13)} Sinal já pago</span><span>− ${money(depPaid)}</span></div>` : ''}
          <div class="row between small" id="s-cb-r" hidden><span>Cashback usado</span><span id="s-cb"></span></div>
          <div class="row between small" id="s-gift-r" hidden><span>Vale-presente</span><span id="s-gift"></span></div>
          <div class="row between co-total"><span>Total a receber</span><b id="co-total"></b></div>
          <div class="row between tiny muted"><span>Comissão de ${esc(firstName(a.professionalName))} (${pct}%${S.salon.commissionBase === 'liquido' ? ', sobre o líquido' : ''})</span><span id="co-comm"></span></div>
          <div class="row between tiny" id="s-earn-r" hidden style="color:var(--ok)"><span>${icon('gift', 13)} Ela ganha de cashback</span><span id="s-earn"></span></div>
          <div class="row between tiny muted" id="s-mat-r"><span>Custo do material</span><span id="s-mat"></span></div>
          <div id="co-exc" class="small mt-s" style="color:var(--err)"></div>
        </div>
        <div class="co-sec" id="co-pay-sec"><div class="co-h">${icon('wallet', 16)} Como ela pagou</div><div id="co-pay"></div></div>
      </form>`,
    footer: `<button class="btn btn-ghost" data-close>Voltar</button><button class="btn btn-ok" id="co-ok">${icon('check')} Concluir e receber</button>`,
  });
  const f = m.$('#co');
  const pe = paymentEditor(m.$('#co-pay'), { due: 0, onChange: () => {} });
  const calc = () => {
    const courtesy = !!f.courtesy?.checked;
    const price = Math.max(0, parseMoney(f.price.value));
    const dRaw = okDisc ? Math.max(0, parseMoney(f.discount.value)) : 0;
    const disc = courtesy ? price : Math.min(price, f.dtype.value === 'pct' ? round2(price * Math.min(100, dRaw) / 100) : dRaw);
    const svcNet = Math.max(0, round2(price - disc));
    const prod = round2(sum(lines, (l) => l.price * l.qty));
    const tip = Math.max(0, round2(parseMoney(f.tip.value)));
    const excess = round2(Math.max(0, depPaid - svcNet - prod));
    const bill = Math.max(0, round2(svcNet + prod - depPaid));
    const cb = m.$('#co-cb')?.checked ? maxUse(cbBal, bill) : 0;
    const gUse = gift ? round2(Math.min(gift.balance, bill - cb)) : 0;
    const cred = round2(cb + gUse);
    const earn = a.clientId ? earnFor({ svcNet, prod, cbUsed: cb, pkg: !!pkg, courtesy }) : 0;
    const due = Math.max(0, round2(svcNet + prod + tip - depPaid - cred));
    const mat = round2(sum(mats, (x) => { const p = S.products.find((y) => y.id === x.productId); return p ? x.qty * unitCost(p) : 0; }));
    pe.setDue(due);
    const pay = pe.get();
    const feeSvc = S.salon.commissionBase === 'liquido' && pay.paid ? round2(pay.fee * (Math.max(0, svcNet - depPaid) / Math.max(0.01, pay.paid))) : 0;
    const commBase = pkg ? pkgUnit : round2(Math.max(0, svcNet - feeSvc));
    m.$('#s-svc').textContent = money(price);
    m.$('#s-disc-r').hidden = !disc; m.$('#s-disc').textContent = `− ${money(disc)}${courtesy ? ' (cortesia)' : ''}`;
    m.$('#co-dr').hidden = !(disc > 0 && !courtesy);
    if (m.$('#co-cr')) m.$('#co-cr').hidden = !courtesy;
    m.$('#s-prod-r').hidden = !prod; m.$('#s-prod').textContent = money(prod);
    m.$('#s-tip-r').hidden = !tip; m.$('#s-tip').textContent = money(tip);
    m.$('#s-mat-r').hidden = !mat; m.$('#s-mat').textContent = money(mat);
    m.$('#co-total').textContent = money(due);
    m.$('#s-cb-r').hidden = !cb; m.$('#s-cb').textContent = `− ${money(cb)}`;
    m.$('#s-gift-r').hidden = !gUse; m.$('#s-gift').textContent = `− ${money(gUse)}`;
    m.$('#s-earn-r').hidden = !earn; m.$('#s-earn').textContent = money(earn);
    m.$('#co-comm').textContent = money(round2(commBase * pct / 100) + tip);
    m.$('#co-exc').textContent = excess ? `O sinal pago é maior que o total. Fica lançado "a pagar" a devolução de ${money(excess)} para a cliente.` : '';
    m.$('#co-pay-sec').hidden = f.paidStatus.value === 'pendente' || due <= 0;
    return { price, disc, svcNet, prod, tip, excess, commBase, due, mat, courtesy, cb, gUse, cred, earn };
  };
  const giftInfo = (html, cls = '') => { const b = m.$('#co-gift-info'); if (b) b.innerHTML = html ? `<div class="alert ${cls} mt-s">${html}</div>` : ''; };
  m.$('#co-gift-ok')?.addEventListener('click', (e) => busy(e.currentTarget, async () => {
    const g = await findGift(m.$('#co-gift').value);
    const st = giftState(g);
    if (!g) { gift = null; giftInfo(`${icon('alert', 15)} Código não encontrado. Confira as letras.`, 'err'); }
    else if (st !== 'ativo') { gift = null; giftInfo(`${icon('alert', 15)} Este vale está <b>${esc(GIFT_STATUS[st].label.toLowerCase())}</b>${st === 'aguardando' ? ': confirme o pagamento em Vales antes de usar' : ''}.`, 'err'); }
    else { gift = g; giftInfo(`${icon('check', 15)} Vale <b>${esc(fmtCode(g.id))}</b>${g.toName ? ` de ${esc(g.toName)}` : ''}: saldo ${money(g.balance)}. <button type="button" class="link-btn" id="co-gift-rm">remover</button>`, 'ok'); m.$('#co-gift-rm').onclick = () => { gift = null; m.$('#co-gift').value = ''; giftInfo(''); calc(); }; }
    calc();
  }));
  const drawLines = () => {
    const box = m.$('#co-lines'); if (!box) return;
    box.innerHTML = lines.map((l, i) => `<div class="row"><span class="grow">${esc(l.name)}</span><input type="number" min="1" value="${l.qty}" data-q="${i}" style="width:70px"><span class="nowrap" style="width:90px;text-align:right">${money(l.price * l.qty)}</span><button type="button" class="icon-btn sm" data-rm="${i}">${icon('x', 16)}</button></div>`).join('');
    box.querySelectorAll('[data-q]').forEach((el) => el.oninput = () => { lines[el.dataset.q].qty = Math.max(1, Number(el.value) || 1); calc(); });
    box.querySelectorAll('[data-rm]').forEach((el) => el.onclick = () => { lines.splice(el.dataset.rm, 1); drawLines(); calc(); });
  };
  const drawMats = () => {
    const box = m.$('#co-mats'); if (!box) return;
    box.innerHTML = mats.length ? mats.map((x, i) => { const p = S.products.find((y) => y.id === x.productId); if (!p) return ''; return `<div class="row mat-row"><span class="grow">${esc(p.name)}<span class="tiny muted"> · em estoque ${fmtStock(p)}</span></span><input type="number" min="0" step="0.1" value="${x.qty}" data-mq="${i}" style="width:80px"><span class="small muted" style="width:44px">${esc(MEASURES[pmeasure(p)] || pmeasure(p))}</span><button type="button" class="icon-btn sm" data-mr="${i}">${icon('x', 16)}</button></div>`; }).join('') : '<span class="small muted">Nenhum material ligado a este serviço.</span>';
    box.querySelectorAll('[data-mq]').forEach((el) => el.oninput = () => { mats[el.dataset.mq].qty = Math.max(0, Number(el.value) || 0); calc(); });
    box.querySelectorAll('[data-mr]').forEach((el) => el.onclick = () => { mats.splice(el.dataset.mr, 1); drawMats(); calc(); });
  };
  m.$('#co-prod')?.addEventListener('change', (e) => {
    const p = S.products.find((x) => x.id === e.target.value); e.target.value = '';
    if (!p) return;
    const ex = lines.find((l) => l.productId === p.id);
    if (ex) ex.qty++; else lines.push({ productId: p.id, name: p.name, price: Number(p.price) || 0, cost: Number(p.cost) || 0, qty: 1 });
    drawLines(); calc();
  });
  m.$('#co-mat')?.addEventListener('change', (e) => {
    const p = S.products.find((x) => x.id === e.target.value); e.target.value = '';
    if (!p || mats.some((x) => x.productId === p.id)) return;
    mats.push({ productId: p.id, qty: fractional(p) ? 1 : 1 }); drawMats(); calc();
  });
  f.addEventListener('input', calc); f.addEventListener('change', calc);
  drawMats(); calc();
  m.$('#co-ok').onclick = (e) => busy(e.currentTarget, async () => {
    const { disc, svcNet, prod, tip, excess, commBase, due, mat, courtesy, cb, gUse, cred, earn } = calc();
    const paidStatus = due > 0 ? f.paidStatus.value : 'pago';
    const pay = pe.get();
    if (paidStatus === 'pago' && due > 0 && Math.abs(pay.paid - due) > 0.009) return toast(pay.paid < due ? `Falta lançar ${money(due - pay.paid)} nas formas de pagamento.` : `As formas somam ${money(pay.paid)}, mais que o total ${money(due)}.`, 'err', 4500);
    const total = round2(svcNet + prod);
    const commissionValue = round2(commBase * pct / 100 + tip);
    const method = paidStatus === 'pago' && pay.lines.length ? [...pay.lines].sort((x, y) => y.amount - x.amount)[0].method : (f.paidStatus.value === 'pendente' ? 'pix' : 'pix');
    // outro aparelho pode ter finalizado no meio tempo: confere no banco antes de lançar
    const fresh = await S.db.get('appointments', a.id).catch(() => null);
    if (fresh?.checkout) { toast('Este atendimento já foi finalizado em outro aparelho.', 'err', 5000); m.close(); return; }
    if (paidStatus === 'pago' && due > 0) { const why = await ensureOpen(); if (why) return toast(why, 'err', 6000); }
    if (fresh && ['cancelado', 'faltou'].includes(fresh.status)) { toast('Este horário foi cancelado em outro aparelho.', 'err', 5000); m.close(); return; }
    if (gUse > 0) { const g = await S.db.get('giftCards', gift.id).catch(() => null); if (giftState(g) !== 'ativo' || round2(g.balance) < gUse - 0.009) { gift = null; giftInfo(`${icon('alert', 15)} O saldo deste vale mudou (foi usado em outro aparelho). Aplique de novo.`, 'err'); calc(); return; } }
    // estoque: material usado (na medida) + produtos vendidos (por embalagem). Guardado para poder estornar.
    const stock = stockMoves(mats, lines);
    const neg = goesNegative(stock);
    if (neg.length && !(await confirmDialog({ title: 'Estoque vai ficar negativo', text: `${neg.map(({ p }) => `<b>${esc(p.name)}</b> (tem ${esc(fmtStock(p))})`).join(', ')}. Registrar mesmo assim? Depois dê entrada da compra em Estoque.`, ok: 'Registrar' }))) return;
    const pre = round2(depPaid + cred); // sinal (já no financeiro), cashback (desconto do salão) e vale (pago na venda)
    const svcDue = round2(Math.max(0, svcNet - pre));
    const prodDue = round2(Math.max(0, prod - Math.max(0, pre - svcNet)));
    const now = Date.now();
    const payLines = paidStatus === 'pago' ? pay.lines : [];
    const ops = [{
      op: 'update', path: 'appointments', id: a.id, data: {
        status: 'concluido', updatedAt: now, completedAt: a.completedAt || now,
        checkout: { total, service: svcNet, discount: disc, discountReason: disc && !courtesy ? f.dreason.value : null, courtesy: courtesy ? (f.creason?.value || 'Cortesia') : null, tip, products: lines, materials: mats.filter((x) => x.qty > 0), materialCost: mat, method, payments: payLines, fee: paidStatus === 'pago' ? pay.fee : 0, paidStatus, deposit: depPaid, depositExcess: excess, commissionBase: commBase, stock, at: now, by: S.user.uid, ...(cred ? { credit: cred } : {}), ...(cb ? { cashbackUsed: cb } : {}), ...(earn ? { cashbackEarned: earn } : {}), ...(gUse ? { gift: { id: gift.id, amount: gUse } } : {}) },
        commissionPct: pct, commissionValue, price: pkg ? (a.price || 0) : round2(svcNet + disc),
      },
    }];
    if (cb) ops.push(useOp(a, cb, { by: S.user.uid, now }));
    if (earn) ops.push(earnOp(a, earn, { by: S.user.uid, now }));
    if (gUse) ops.push(...giftUseOps(a, gift, gUse, { by: S.user.uid, now }));
    const base = { date: paidStatus === 'pago' ? today() : a.date, apptDate: a.date, status: paidStatus, apptId: a.id, clientId: a.clientId || null, clientName: a.clientName, professionalId: a.professionalId, createdAt: now, by: S.user.uid };
    const parts = [['svc', svcDue], ['prod', prodDue], ['tip', tip]].filter(([, v]) => v > 0);
    const alloc = paidStatus === 'pago' ? allocate(parts, payLines) : parts.map(([part, amount]) => ({ part, method: 'pix', amount, installments: 1 }));
    const seen = {};
    for (const x of alloc) {
      const n = (seen[x.part] = (seen[x.part] || 0) + 1);
      const fid = x.part === 'svc' ? FID.svc(a.id) : x.part === 'prod' ? FID.prod(a.id) : `ap_${a.id}_tip`;
      const desc = x.part === 'svc' ? `${a.serviceName} — ${a.clientName}${depPaid ? ' (restante após sinal)' : ''}` : x.part === 'prod' ? `${lines.map((l) => `${l.name} ×${l.qty}`).join(', ')} — ${a.clientName}` : `Gorjeta para ${a.professionalName} — ${a.clientName}`;
      ops.push({ op: 'set', path: 'finance', id: n > 1 ? `${fid}_${n}` : fid, data: { ...base, type: 'in', category: x.part === 'svc' ? 'Atendimento' : x.part === 'prod' ? 'Venda de produto' : 'Gorjeta', description: desc, amount: x.amount, method: x.method, ...(x.installments > 1 ? { installments: x.installments } : {}) } });
    }
    if (paidStatus === 'pago' && pay.fee > 0 && app.can('finance')) ops.push({ op: 'set', path: 'finance', id: `ap_${a.id}_taxa`, data: { ...base, status: 'pago', type: 'out', category: 'Taxas de cartão', description: `Taxa da maquininha — ${a.clientName} (${methodsText(pay.lines.filter((l) => l.fee))})`, amount: pay.fee, method: 'outro' } });
    if (excess > 0 && app.can('finance')) ops.push({ op: 'set', path: 'finance', id: FID.sinalExcess(a.id), data: { ...base, type: 'out', category: 'Devolução de sinal', description: `Devolver diferença do sinal — ${a.clientName}`, amount: excess, method: 'pix', status: 'pendente' } });
    for (const [pid, q] of Object.entries(stock)) ops.push({ op: 'update', path: 'products', id: pid, data: { stock: S.db.INC(-q) } });
    ops.push(...stockLogOps(stock, -1, lines.length && !mats.length ? 'venda' : 'atendimento', { ref: a.id, reason: `${a.serviceName} — ${a.clientName}`, now }));
    if (a.clientPhone) ops.push({ op: 'set', path: `clientIndex/${a.clientPhone}/bookings`, id: a.id, data: { status: 'concluido' }, merge: true });
    try {
      await S.db.batch(ops);
      m.close();
      const low = Object.keys(stock).map((pid) => S.products.find((x) => x.id === pid)).filter((p) => p && p.controls !== false && (Number(p.stock) - stock[p.id]) <= (Number(p.minStock) || 0));
      if (low.length) setTimeout(() => toast(`Hora de repor: ${low.map((p) => p.name).join(', ')}`, 'info', 5000), 600);
      receiptDone({ a, paidStatus, due, lines, disc, courtesy: courtesy ? (f.creason?.value || 'Cortesia') : null, tip, depPaid, svcNet, payLines, group, cb, gUse, earn });
    } catch (err) { toast(friendlyError(err), 'err'); }
  });
}

function receiptDone({ a, paidStatus, due, lines, disc, courtesy, tip, depPaid, svcNet, payLines, group, cb = 0, gUse = 0, earn = 0 }) {
  const bal = earn || cb ? cashbackOf(a.clientId).balance : 0;
  const text = receiptText({ clientName: a.clientName, date: a.date, items: [{ name: a.serviceName, pro: a.professionalName, value: round2(svcNet + disc) }], products: lines, discount: courtesy ? 0 : disc, courtesy, tip, deposit: depPaid, total: due, lines: payLines, cashback: cb, gift: gUse, earned: earn, balance: bal });
  const link = a.clientPhone ? waLink(a.clientPhone, text) : null;
  const next = group[0];
  const m = modal({
    title: paidStatus === 'pago' ? 'Recebido!' : 'Concluído', size: 'sm',
    body: `<div class="center stack"><div class="done-ic sm">${icon('check', 30)}</div>
      <p>${paidStatus === 'pago' ? `Recebido <b>${money(due)}</b>${payLines.length > 1 ? ` (${esc(methodsText(payLines))})` : payLines[0] ? ` no ${esc(PAY_METHODS[payLines[0].method])}` : ''}.` : 'O pagamento ficou <b>pendente</b> em "A receber".'}</p>
      ${payLines.some((l) => l.change) ? `<div class="alert ok">${icon('cash')} Troco: <b>${money(sum(payLines, (l) => l.change || 0))}</b></div>` : ''}
      <pre class="receipt">${esc(text)}</pre></div>`,
    footer: `${link ? `<a class="btn btn-wa" id="rc-wa" target="_blank" rel="noopener" href="${link}">${icon('whatsapp', 16)} Enviar recibo</a>` : ''}${next ? `<button class="btn btn-soft" id="rc-next">Finalizar ${esc(next.serviceName)}</button>` : ''}<button class="btn btn-primary" data-close>Fechar</button>`,
  });
  m.$('#rc-next')?.addEventListener('click', () => { m.close(); openCheckout(next.id); });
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
    { const why = await ensureOpen(); if (why) return toast(why, 'err', 6000); }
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
        <div></div>
      </div>
      <div class="field"><span>Etiquetas <i class="muted">(toque para marcar)</i></span><div id="cf-tags"></div></div>
      <label class="field"><span>Ficha / observações importantes</span><textarea name="notes" rows="3" placeholder="Alergias, fórmula de coloração, preferências…">${esc(c.notes || '')}</textarea><small>Aparece em destaque ao agendar e no atendimento.</small></label>
      <label class="check"><input type="checkbox" name="waOptOut" ${c.waOptOut ? 'checked' : ''}> Não enviar mensagens automáticas para esta cliente</label>
    </form>`,
    footer: `<button class="btn btn-ghost" data-close>Cancelar</button><button class="btn btn-primary" id="cf-ok">Salvar</button>`,
  });
  maskPhoneInput(m.$('[name=phone]'));
  const tp = tagPicker(m.$('#cf-tags'), [...(c.tags || [])]);
  m.$('#cf-ok').onclick = (e) => busy(e.currentTarget, async () => {
    const d = formData(m.$('#cf'));
    if (!d.name.trim()) return toast('Informe o nome.', 'err');
    if (d.phone && !phoneValid(d.phone)) return toast('WhatsApp inválido.', 'err');
    const phone = phoneKey(d.phone);
    const dup = phone && S.clients.find((x) => x.phone === phone && x.id !== id);
    if (dup && !(await confirmDialog({ title: 'Telefone já cadastrado', text: `Este WhatsApp já pertence a <b>${esc(dup.name)}</b>. Salvar mesmo assim?`, ok: 'Salvar' }))) return;
    const data = { name: d.name.trim(), phone, birthday: d.birthday || '', email: d.email.trim(), instagram: d.instagram.trim(), tags: tp.get(), notes: d.notes.trim(), waOptOut: d.waOptOut, updatedAt: Date.now() };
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
  const all = app.can('agendaAll') && pros.length > 1;
  const m = modal({
    title: 'Bloquear horário', size: 'sm',
    body: `<form id="bf" class="stack">
      <label class="field"><span>Profissional</span><select name="pro">${pros.map((p) => `<option value="${p.id}" ${p.id === pre.professionalId ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}${all ? '<option value="all">Salão inteiro (feriado, evento)</option>' : ''}</select></label>
      <label class="field"><span>Data</span><input type="date" name="date" value="${pre.date || today()}"></label>
      <label class="check"><input type="checkbox" name="allDay"> Dia inteiro (folga ou feriado)</label>
      <div class="grid2" id="bf-t"><label class="field"><span>De</span><input type="time" name="start" value="${pre.start || '12:00'}"></label><label class="field"><span>Até</span><input type="time" name="end" value="${pre.end || toHHMM(toMin(pre.start || '12:00') + 60)}"></label></div>
      <label class="field"><span>Repetir</span><select name="rep"><option value="0">Só neste dia</option>${[2, 4, 8, 12, 26, 52].map((n) => `<option value="${n}">Toda semana, por ${n} semanas</option>`).join('')}</select></label>
      <label class="field"><span>Motivo</span><input name="reason" placeholder="Ex.: almoço, curso, médico, feriado"></label>
      <div id="bf-warn"></div>
      <p class="small muted">O horário some da página de agendamento online. Atendimentos já marcados continuam na agenda: o app avisa quais são para você remarcar.</p>
    </form>`,
    footer: `<button class="btn btn-ghost" data-close>Cancelar</button><button class="btn btn-primary" id="bf-ok">Bloquear</button>`,
  });
  const f = m.$('#bf');
  const read = () => { const d = formData(f); const ids = d.pro === 'all' ? app.activePros().map((p) => p.id) : [d.pro]; const dates = Array.from({ length: Math.max(1, Number(d.rep) || 1) }, (_, k) => addDays(d.date, k * 7)); return { d, ids, dates }; };
  // atendimentos que já estão marcados no período que vai ser bloqueado
  const clashes = () => {
    const { d, ids, dates } = read();
    const s0 = d.allDay ? 0 : toMin(d.start), e0 = d.allDay ? 24 * 60 : toMin(d.end);
    return S.appts.filter((a) => ids.includes(a.professionalId) && dates.includes(a.date) && ACTIVE(a) && toMin(a.start) < e0 && toMin(a.start) + (a.duration || 0) > s0);
  };
  const warn = () => { const c = clashes(); m.$('#bf-warn').innerHTML = c.length ? `<div class="alert warn small">${icon('alert')} <div><b>${c.length} atendimento(s) já marcado(s) nesse período</b><br>${sortBy(c, 'date', 'start').slice(0, 6).map((a) => `${fmtDate(a.date, { short: true })} ${a.start} · ${esc(a.clientName)} (${esc(firstName(a.professionalName))})`).join('<br>')}${c.length > 6 ? '<br>…' : ''}<br>Eles continuam marcados. Avise as clientes ou remarque.</div></div>` : ''; };
  f.allDay.onchange = () => { m.$('#bf-t').classList.toggle('hidden', f.allDay.checked); warn(); };
  f.addEventListener('change', warn); f.addEventListener('input', warn); warn();
  m.$('#bf-ok').onclick = (e) => busy(e.currentTarget, async () => {
    const { d, ids, dates } = read();
    if (!d.allDay && toMin(d.end) <= toMin(d.start)) return toast('Horário final deve ser depois do inicial.', 'err');
    const c = clashes();
    if (c.length && !(await confirmDialog({ title: 'Tem cliente marcada', text: `${c.length} atendimento(s) já marcado(s) nesse período continuam na agenda. Bloquear mesmo assim?`, ok: 'Bloquear' }))) return;
    try {
      const ops = [];
      for (const pid of ids) for (const date of dates) {
        if (d.allDay) { ops.push({ op: 'update', path: 'professionals', id: pid, data: { [`dateHours.${date}`]: { on: false, reason: d.reason || (d.pro === 'all' ? 'Salão fechado' : 'Folga') } } }); continue; }
        const id = S.db.newId('blocks');
        ops.push({ op: 'set', path: 'blocks', id, data: { professionalId: pid, date, start: d.start, end: d.end, reason: d.reason.trim(), createdAt: Date.now(), by: S.user.uid, ...(dates.length > 1 ? { series: true } : {}), ...(d.pro === 'all' ? { salonWide: true } : {}) } });
        // trava só o que está livre: nunca rouba a trava de um atendimento
        const locks = await fetchLocks(pid, date);
        const taken = new Set(locks.map((l) => l.id));
        ops.push(...lockCreateOps({ id, professionalId: pid, date, start: d.start, duration: toMin(d.end) - toMin(d.start) }, { kind: 'block' }).filter((o) => !taken.has(o.id)));
      }
      for (let k = 0; k < ops.length; k += 400) await S.db.batch(ops.slice(k, k + 400));
      toast(dates.length > 1 || ids.length > 1 ? `Bloqueado em ${dates.length * ids.length} agenda(s)/dia(s).` : 'Bloqueio criado.'); m.close();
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

// ---------------------------------------------------------------------------
// Venda de produto avulsa (sem atendimento): balcão
// ---------------------------------------------------------------------------
export function openSale(app) {
  const forSale = S.products.filter((p) => p.active !== false && p.forSale);
  if (!forSale.length) return toast('Marque em Estoque os produtos que você vende (opção "Vendo para clientes").', 'info', 5000);
  const lines = [];
  const m = modal({
    title: 'Vender produto', size: 'md',
    body: `<form id="sl" class="stack">
      <div class="grid2"><label class="field"><span>Cliente <i class="muted">(opcional)</i></span><input name="client" list="sl-c" placeholder="Nome da cliente"><datalist id="sl-c">${S.clients.slice(0, 400).map((c) => `<option value="${esc(c.name)}">`).join('')}</datalist></label>
        <label class="field"><span>Quem vendeu <i class="muted">(comissão)</i></span><select name="seller"><option value="">Ninguém / salão</option>${app.activePros().map((p) => `<option value="${p.id}" ${p.id === S.myPro ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label></div>
      <div><div class="label">Produtos</div><div id="sl-lines" class="stack mt-s" style="gap:6px"></div>
        <div class="row mt-s"><select id="sl-prod" class="grow"><option value="">+ Adicionar produto…</option>${forSale.map((p) => `<option value="${p.id}" ${p.controls !== false && Number(p.stock) < (Number(p.size) || 1) ? 'disabled' : ''}>${esc(p.name)} — ${money(p.price)}${p.controls !== false ? ` (${fmtStock(p)})` : ''}</option>`).join('')}</select></div></div>
      <div class="grid2"><label class="field"><span>Desconto (R$)</span><input name="discount" inputmode="decimal" value="0" ${canDiscount() ? '' : 'disabled'}></label><div class="field"><span>Total</span><b id="sl-total" style="font-size:22px;padding-top:6px"></b></div></div>
      <div class="small muted" id="sl-margin"></div>
      <div id="sl-pay"></div>
    </form>`,
    footer: `<button class="btn btn-ghost" data-close>Cancelar</button><button class="btn btn-ok" id="sl-ok">${icon('check')} Concluir venda</button>`,
  });
  const f = m.$('#sl');
  const pe = paymentEditor(m.$('#sl-pay'), { due: 0 });
  const calc = () => {
    const gross = round2(sum(lines, (l) => l.price * l.qty));
    const disc = Math.min(gross, Math.max(0, parseMoney(f.discount.value)));
    const total = round2(gross - disc);
    const cost = round2(sum(lines, (l) => l.cost * l.qty));
    m.$('#sl-total').textContent = money(total);
    m.$('#sl-margin').textContent = lines.length ? `Custo ${money(cost)} · lucro ${money(total - cost)}${total ? ` (${Math.round(((total - cost) / total) * 100)}%)` : ''}` : '';
    pe.setDue(total);
    return { gross, disc, total, cost };
  };
  const draw = () => {
    m.$('#sl-lines').innerHTML = lines.map((l, i) => `<div class="row"><span class="grow">${esc(l.name)}</span><input type="number" min="1" value="${l.qty}" data-q="${i}" style="width:70px"><span class="nowrap" style="width:90px;text-align:right">${money(l.price * l.qty)}</span><button type="button" class="icon-btn sm" data-del="${i}">${icon('x', 16)}</button></div>`).join('') || '<span class="small muted">Escolha os produtos abaixo.</span>';
    m.$$('[data-q]').forEach((el) => el.oninput = () => { lines[el.dataset.q].qty = Math.max(1, Number(el.value) || 1); calc(); });
    m.$$('[data-del]').forEach((el) => el.onclick = () => { lines.splice(el.dataset.del, 1); draw(); calc(); });
    calc();
  };
  m.$('#sl-prod').onchange = (e) => { const p = S.products.find((x) => x.id === e.target.value); e.target.value = ''; if (!p) return; const ex = lines.find((l) => l.productId === p.id); if (ex) ex.qty++; else lines.push({ productId: p.id, name: p.name, price: Number(p.price) || 0, cost: Number(p.cost) || 0, qty: 1 }); draw(); };
  f.discount.oninput = calc;
  draw();
  m.$('#sl-ok').onclick = (e) => busy(e.currentTarget, async () => {
    if (!lines.length) return toast('Adicione pelo menos um produto.', 'err');
    const { disc, total, cost } = calc();
    const pay = pe.get();
    if (total > 0 && Math.abs(pay.paid - total) > 0.009) return toast(pay.paid < total ? `Falta lançar ${money(total - pay.paid)} nas formas de pagamento.` : 'As formas somam mais que o total.', 'err');
    { const why = await ensureOpen(); if (why) return toast(why, 'err', 6000); }
    const id = S.db.newId('sales'); const now = Date.now();
    const cname = f.client.value.trim(); const c = cname ? S.clients.find((x) => norm(x.name) === norm(cname)) : null;
    const seller = f.seller.value ? app.pro(f.seller.value) : null;
    const stock = stockMoves([], lines);
    const neg = goesNegative(stock);
    if (neg.length && !(await confirmDialog({ title: 'Estoque vai ficar negativo', text: `${neg.map(({ p }) => `<b>${esc(p.name)}</b> (tem ${esc(fmtStock(p))})`).join(', ')}. Vender mesmo assim?`, ok: 'Vender' }))) return;
    const ops = [{ op: 'set', path: 'sales', id, data: { date: today(), clientId: c?.id || null, clientName: c?.name || cname, sellerId: seller?.id || null, sellerName: seller?.name || '', lines, discount: disc, total, cost, payments: pay.lines, fee: pay.fee, stock, createdAt: now, by: S.user.uid } }];
    allocate([['prod', total]], pay.lines).forEach((x, i) => ops.push({ op: 'set', path: 'finance', id: `vd_${id}${i ? `_${i + 1}` : ''}`, data: { type: 'in', category: 'Venda de produto', description: `${lines.map((l) => `${l.name} ×${l.qty}`).join(', ')}${cname ? ` — ${cname}` : ''}`, amount: x.amount, date: today(), method: x.method, ...(x.installments > 1 ? { installments: x.installments } : {}), status: 'pago', saleId: id, clientId: c?.id || null, clientName: cname, professionalId: seller?.id || null, createdAt: now, by: S.user.uid } }));
    if (pay.fee > 0 && app.can('finance')) ops.push({ op: 'set', path: 'finance', id: `vd_${id}_taxa`, data: { type: 'out', category: 'Taxas de cartão', description: 'Taxa da maquininha — venda de produto', amount: pay.fee, date: today(), method: 'outro', status: 'pago', saleId: id, createdAt: now, by: S.user.uid } });
    for (const [pid, q] of Object.entries(stock)) ops.push({ op: 'update', path: 'products', id: pid, data: { stock: S.db.INC(-q) } });
    ops.push(...stockLogOps(stock, -1, 'venda', { ref: id, reason: cname ? `Venda — ${cname}` : 'Venda no balcão', now }));
    try {
      await S.db.batch(ops); m.close();
      const text = receiptText({ clientName: cname || 'cliente', date: today(), products: lines, discount: disc, total, lines: pay.lines });
      const link = c?.phone ? waLink(c.phone, text) : null;
      modal({ title: 'Venda concluída!', size: 'sm', body: `<div class="center stack"><div class="done-ic sm">${icon('check', 30)}</div><p>Recebido <b>${money(total)}</b>${pay.lines.length ? ` (${esc(methodsText(pay.lines))})` : ''}.</p>${pay.lines.some((l) => l.change) ? `<div class="alert ok">${icon('cash')} Troco: <b>${money(sum(pay.lines, (l) => l.change || 0))}</b></div>` : ''}<pre class="receipt">${esc(text)}</pre></div>`, footer: `${link ? `<a class="btn btn-wa" target="_blank" rel="noopener" href="${link}">${icon('whatsapp', 16)} Enviar recibo</a>` : ''}<button class="btn btn-primary" data-close>Fechar</button>` });
    } catch (err) { toast(friendlyError(err), 'err'); }
  });
}
