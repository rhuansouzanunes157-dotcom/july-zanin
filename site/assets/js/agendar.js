// Página pública de agendamento (sem login)
import { initData, friendlyError } from './data.js';
import { BRAND } from './config.js';
import { DEFAULT_SALON } from './defaults.js';
import { seedDemo } from './demo-seed.js';
import {
  esc, money, fmtDuration, today, addDays, parseYmd, DOW_SHORT, MONTHS, fmtDate, toMin, toHHMM, phoneKey, phoneValid, phoneFmt, maskPhoneInput,
  sortBy, groupBy, firstName, waLink, DOW, registerSW,
} from './util.js';
import { icon, toast, busy, confirmDialog, copyText } from './ui.js';
import { freeStarts, lockCreateOps, lockIdsFor, roundDuration } from './schedule.js';
import { depositFor, pixPayload } from './pix.js';
import { qrSvg } from './qr.js';
import { anamnesisFields, bindAnamnesis, readAnamnesis } from './anamnese.js';


const S = { db: null, salon: DEFAULT_SALON, pros: [], services: [], step: 'servico', svc: null, pro: null, date: null, time: null, slots: {}, view: 'novo', result: null };
const root = () => document.getElementById('app');
const PHONE_KEY = 'jz_last_phone';

function bookingUrl() { return BRAND.bookingUrl || location.href.split('#')[0]; }

async function boot() {
  const { db, auth, demo } = await initData();
  S.db = db; S.demo = demo;
  if (demo && db.store.isEmpty()) seedDemo(db, auth);
  db.watchDoc('settings', 'salon', (d) => { S.salon = { ...DEFAULT_SALON, ...(d || {}) }; document.title = `Agendar — ${S.salon.name}`; render(); });
  db.watch('professionals', {}, (l) => { S.pros = l.filter((p) => p.active !== false && p.bookable !== false); render(); });
  db.watch('services', {}, (l) => { S.services = l.filter((s) => s.active !== false && s.online !== false); render(); });
  if (location.hash === '#meus') S.view = 'meus';
  if (location.hash === '#ficha') S.view = 'ficha';
  window.addEventListener('hashchange', () => { const h = location.hash; if (h === '#ficha' || h === '#meus') { S.view = h.slice(1); render(); } });
}

// ---------------------------------------------------------------------------
function prosFor(svc) { return sortBy(S.pros.filter((p) => (svc?.professionalIds || []).includes(p.id)), 'order', 'name'); }
function windowDays() { const n = Math.min(Number(S.salon.maxDaysAhead) || 60, 120); return Array.from({ length: n + 1 }, (_, i) => addDays(today(), i)); }

async function loadSlots(from, to) {
  const key = `${from}|${to}`;
  if (S.slots[key]) return S.slots[key];
  const list = await S.db.list('publicSlots', { where: [['date', '>=', from], ['date', '<=', to]] });
  const map = {}; // proId|date -> Set(times)
  for (const l of list) (map[`${l.professionalId}|${l.date}`] ||= new Set()).add(l.time);
  S.slots[key] = map;
  return map;
}
function availability(map, date) {
  const pros = S.pro === 'any' ? prosFor(S.svc) : [S.pros.find((p) => p.id === S.pro)].filter(Boolean);
  const out = new Map(); // time -> [proIds]
  for (const p of pros) {
    const free = freeStarts({ pro: p, date, duration: S.svc.duration, busy: map[`${p.id}|${date}`] || new Set(), salon: S.salon, step: Number(S.salon.bookingStep) || 30, minAdvanceMin: Number(S.salon.minAdvanceMin) || 0 });
    for (const t of free) { if (!out.has(t)) out.set(t, []); out.get(t).push(p.id); }
  }
  return new Map([...out].sort((a, b) => a[0].localeCompare(b[0])));
}

// ---------------------------------------------------------------------------
function render() {
  const s = S.salon;
  const ig = (s.instagram || '').replace('@', '');
  root().innerHTML = `
    <header class="bk-hero">
      <div class="brand-mark">${esc((s.name || BRAND.name).split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase())}</div>
      <h1>${esc(s.name || BRAND.name)}</h1>
      <div class="tag">${esc(s.tagline || BRAND.tagline)}</div>
      ${s.about ? `<p>${esc(s.about)}</p>` : ''}
      <div class="bk-links">
        ${s.address ? `<a href="https://maps.google.com/?q=${encodeURIComponent(s.address)}" target="_blank" rel="noopener">${icon('map', 14)} ${esc(s.address)}</a>` : ''}
        ${ig ? `<a href="https://instagram.com/${encodeURIComponent(ig)}" target="_blank" rel="noopener">${icon('instagram', 14)} @${esc(ig)}</a>` : ''}
        ${s.phone ? `<a href="${waLink(s.phone)}" target="_blank" rel="noopener">${icon('whatsapp', 14)} WhatsApp</a>` : ''}
      </div>
    </header>
    <main class="bk">
      ${S.demo ? '<div class="alert pink mb small">Modo demonstração: os horários marcados aqui aparecem no painel aberto neste mesmo navegador.</div>' : ''}
      <div class="bk-tabs"><button data-view="novo" class="${S.view === 'novo' ? 'on' : ''}">Agendar</button><button data-view="meus" class="${S.view === 'meus' ? 'on' : ''}">Meus horários</button></div>
      <div id="stage"></div>
      <div class="bk-foot">Agendamento online · ${esc(s.name || '')}</div>
    </main>`;
  root().querySelectorAll('[data-view]').forEach((b) => b.onclick = () => { S.view = b.dataset.view; history.replaceState(null, '', S.view === 'meus' ? '#meus' : '#'); render(); });
  if (S.view === 'meus') return renderMine();
  if (S.view === 'ficha') return renderIntake();
  if (S.view === 'espera') return renderWaitlist();
  if (s.publicBookingOn === false) {
    document.getElementById('stage').innerHTML = `<div class="bk-card closed">${icon('calendar', 34)}<h2 class="mt-s">Agendamento online pausado</h2><p class="muted mt-s">Fale com a gente pelo WhatsApp para marcar seu horário.</p>${s.phone ? `<a class="btn btn-wa mt" href="${waLink(s.phone, 'Olá! Gostaria de agendar um horário.')}" target="_blank">${icon('whatsapp', 16)} Chamar no WhatsApp</a>` : ''}</div>`;
    return;
  }
  ({ servico: stepService, profissional: stepPro, horario: stepTime, dados: stepData, ok: stepDone })[S.step]();
  if (S.view === 'novo' && S.step !== 'ok') stopWatch();
}
const stepsBar = (n) => `<div class="steps">${[1, 2, 3, 4].map((i) => `<span class="${i <= n ? 'on' : ''}"></span>`).join('')}</div>`;
const stage = () => document.getElementById('stage');
function go(step) { S.step = step; render(); window.scrollTo({ top: Math.min(window.scrollY, 160), behavior: 'smooth' }); }

function stepService() {
  const svcs = S.services.filter((s) => prosFor(s).length);
  const groups = groupBy(sortBy(svcs, 'category', 'order', 'name'), (s) => s.category || 'Serviços');
  stage().innerHTML = `<div class="bk-card">${stepsBar(1)}
    <div class="bk-h"><h2>Escolha o serviço</h2></div>
    ${svcs.length > 8 ? `<div class="input-icon mb">${icon('search')}<input id="q" type="search" placeholder="Buscar serviço"></div>` : ''}
    <div id="svc-list">${svcs.length ? [...groups].map(([cat, list]) => `<div class="cat-title" data-cat>${esc(cat)}</div>${list.map((s) => `<button class="opt" data-svc="${s.id}" data-name="${esc(s.name.toLowerCase())}">
      <div class="grow"><b>${esc(s.name)}</b><span>${icon('clock', 13)} ${fmtDuration(s.duration)}${s.description ? ` · ${esc(s.description)}` : ''}</span></div>
      <div class="price">${s.priceFrom ? '<small>a partir de</small>' : ''}${money(s.price)}</div></button>`).join('')}`).join('') : '<p class="muted center">Nenhum serviço disponível online no momento.</p>'}</div></div>`;
  stage().querySelectorAll('[data-svc]').forEach((b) => b.onclick = () => {
    S.svc = S.services.find((s) => s.id === b.dataset.svc);
    const pros = prosFor(S.svc);
    S.time = null; S.date = null;
    if (pros.length === 1) { S.pro = pros[0].id; go('horario'); } else go('profissional');
  });
  const q = stage().querySelector('#q');
  if (q) q.oninput = () => { const v = q.value.toLowerCase(); stage().querySelectorAll('[data-svc]').forEach((b) => b.classList.toggle('hidden', !b.dataset.name.includes(v))); };
}

function stepPro() {
  const pros = prosFor(S.svc);
  stage().innerHTML = `<div class="bk-card">${stepsBar(2)}
    <button class="back" data-back>${icon('chevL', 16)} ${esc(S.svc.name)}</button>
    <div class="bk-h"><h2>Com quem?</h2></div>
    ${S.salon.allowAnyPro !== false && pros.length > 1 ? `<button class="opt" data-pro="any"><span class="avatar" style="--c:#C2557A;width:46px;height:46px">${icon('sparkle', 20)}</span><div class="grow"><b>Qualquer profissional</b><span>Mostra mais horários disponíveis</span></div>${icon('chevR')}</button>` : ''}
    ${pros.map((p) => `<button class="opt" data-pro="${p.id}"><span class="avatar" style="--c:${esc(p.color)};width:46px;height:46px;font-size:17px">${esc(p.name.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase())}</span><div class="grow"><b>${esc(p.name)}</b><span>${esc(p.title || '')}</span></div>${icon('chevR')}</button>`).join('')}
  </div>`;
  stage().querySelector('[data-back]').onclick = () => go('servico');
  stage().querySelectorAll('[data-pro]').forEach((b) => b.onclick = () => { S.pro = b.dataset.pro; S.date = null; S.time = null; go('horario'); });
}

async function stepTime() {
  const pros = prosFor(S.svc);
  const proName = S.pro === 'any' ? 'Qualquer profissional' : S.pros.find((p) => p.id === S.pro)?.name;
  stage().innerHTML = `<div class="bk-card">${stepsBar(3)}
    <button class="back" data-back>${icon('chevL', 16)} ${esc(S.svc.name)} · ${esc(proName || '')}</button>
    <div class="bk-h"><h2>Dia e horário</h2></div>
    <div id="days"><div class="center" style="padding:30px"><div class="spinner" style="margin:auto"></div></div></div>
    <div id="times"></div></div>`;
  stage().querySelector('[data-back]').onclick = () => go(pros.length > 1 ? 'profissional' : 'servico');
  const days = windowDays();
  let map;
  try { map = await loadSlots(days[0], days[days.length - 1]); }
  catch (e) { stage().querySelector('#days').innerHTML = `<div class="alert err">${icon('alert')} Não foi possível carregar os horários. ${esc(friendlyError(e))}</div>`; return; }
  if (S.step !== 'horario') return;
  const avail = Object.fromEntries(days.map((d) => [d, availability(map, d)]));
  if (!S.date || !avail[S.date]?.size) S.date = days.find((d) => avail[d].size) || days[0];
  const drawDays = () => {
    const m = parseYmd(S.date);
    stage().querySelector('#days').innerHTML = `<div class="month-l">${MONTHS[m.getMonth()]} ${m.getFullYear()}</div><div class="days" id="days-strip">${days.map((d) => { const n = avail[d].size; const dt = parseYmd(d); return `<button class="day ${d === S.date ? 'on' : ''} ${n ? '' : 'off'}" data-day="${d}" ${n ? '' : 'disabled'}><small>${d === today() ? 'Hoje' : DOW_SHORT[dt.getDay()]}</small><b>${dt.getDate()}</b><i>${n ? `${n} hor.` : '—'}</i></button>`; }).join('')}</div>`;
    stage().querySelectorAll('[data-day]').forEach((b) => b.onclick = () => { S.date = b.dataset.day; S.time = null; drawDays(); drawTimes(); });
    const on = stage().querySelector('.day.on'); if (on) on.scrollIntoView({ block: 'nearest', inline: 'center' });
  };
  const drawTimes = () => {
    const a = avail[S.date];
    const box = stage().querySelector('#times');
    const wl = `<div class="wl-cta"><div>${icon('hourglass', 18)}</div><div class="grow"><b>Não achou um horário bom?</b><span>Entre na lista de espera e avisamos no WhatsApp quando abrir uma vaga.</span></div><button class="btn btn-soft btn-sm" data-wl>Quero ser avisada</button></div>`;
    const bindWl = () => box.querySelector('[data-wl]')?.addEventListener('click', () => { S.view = 'espera'; render(); window.scrollTo({ top: 0, behavior: 'smooth' }); });
    if (!a?.size) { box.innerHTML = `<p class="muted center mt">Sem horários livres neste dia.</p>${wl}`; bindWl(); return; }
    const parts = [['Manhã', (t) => toMin(t) < 720], ['Tarde', (t) => toMin(t) >= 720 && toMin(t) < 1080], ['Noite', (t) => toMin(t) >= 1080]];
    const times = [...a.keys()];
    box.innerHTML = `<div class="small muted mt-s">${fmtDate(S.date, { long: true })}</div>` + parts.map(([l, f]) => { const ts = times.filter(f); return ts.length ? `<div class="period">${l}</div><div class="times">${ts.map((t) => `<button data-t="${t}" class="${t === S.time ? 'on' : ''}">${t}</button>`).join('')}</div>` : ''; }).join('') + wl;
    bindWl();
    box.querySelectorAll('[data-t]').forEach((b) => b.onclick = () => {
      S.time = b.dataset.t;
      const cands = a.get(S.time);
      // "qualquer": escolhe a profissional com menos horários ocupados no dia (distribui a agenda)
      S.assigned = S.pro === 'any' ? cands.slice().sort((x, y) => (map[`${x}|${S.date}`]?.size || 0) - (map[`${y}|${S.date}`]?.size || 0))[0] : S.pro;
      go('dados');
    });
  };
  drawDays(); drawTimes();
}

function depositInfo() {
  const amount = depositFor(S.salon, S.svc);
  if (amount == null) return null;
  const d = S.salon.deposit || {};
  if (d.mode === 'manual' && !d.pixKey) return null; // salão ainda não configurou a chave
  const hold = Math.max(d.mode === 'mercadopago' ? 30 : 10, Number(d.holdMinutes) || 30);
  return { amount, mode: d.mode, hold, policy: d.policy || '' };
}

function stepData() {
  const pro = S.pros.find((p) => p.id === S.assigned);
  const dep = depositInfo();
  const saved = JSON.parse(localStorage.getItem('jz_client') || 'null') || {};
  stage().innerHTML = `<div class="bk-card">${stepsBar(4)}
    <button class="back" data-back>${icon('chevL', 16)} Trocar horário</button>
    <div class="bk-h"><h2>Seus dados</h2></div>
    <div class="summary mb">
      <div><span>Serviço</span><b>${esc(S.svc.name)}</b></div>
      <div><span>Profissional</span><b>${esc(pro?.name || '')}</b></div>
      <div><span>Quando</span><b>${fmtDate(S.date, { long: true })} às ${S.time}</b></div>
      <div><span>Valor</span><b>${S.svc.priceFrom ? 'a partir de ' : ''}${money(S.svc.price)}</b></div>
    </div>
    <form id="f" class="stack" novalidate>
      <label class="field"><span>Nome completo</span><input name="name" autocomplete="name" required value="${esc(saved.name || '')}"></label>
      <label class="field"><span>WhatsApp</span><input name="phone" type="tel" inputmode="tel" autocomplete="tel" placeholder="(11) 99999-9999" required value="${esc(phoneFmt(saved.phone || ''))}"><small>Enviamos a confirmação e um lembrete por aqui.</small></label>
      <label class="field"><span>Data de nascimento <span class="muted">(opcional)</span></span><input name="birthday" type="date" value="${esc(saved.birthday || '')}"></label>
      <label class="field"><span>Observação <span class="muted">(opcional)</span></span><textarea name="notes" rows="2" placeholder="Algo que a profissional precise saber?"></textarea></label>
      ${dep ? `<div class="dep-box">${icon('pix', 22)}<div><b>Sinal de ${money(dep.amount)} via Pix</b><span>Garante o seu horário. Você paga na próxima tela e tem ${dep.hold} minutos.</span>${dep.policy ? `<small>${esc(dep.policy)}</small>` : ''}</div></div>` : ''}
      ${S.salon.bookingNotice ? `<div class="alert pink small">${icon('info')}<div>${esc(S.salon.bookingNotice)}</div></div>` : ''}
      <label class="check small"><input type="checkbox" name="consent" checked> Aceito receber mensagens no WhatsApp sobre meu agendamento.</label>
      <p class="err-text" id="err"></p>
    </form></div>
    <div class="sticky-cta"><div class="in"><div class="grow small"><b>${S.time}</b> · ${fmtDate(S.date, { short: true })}<div class="muted ellipsis">${esc(S.svc.name)}</div></div><button class="btn btn-primary btn-lg" id="go">${dep ? 'Reservar e pagar sinal' : 'Confirmar agendamento'}</button></div></div>`;
  const f = stage().querySelector('#f');
  maskPhoneInput(f.phone);
  stage().querySelector('[data-back]').onclick = () => go('horario');
  document.getElementById('go').onclick = (e) => busy(e.currentTarget, () => submit(f));
}

async function submit(f) {
  const err = document.getElementById('err');
  const name = f.name.value.trim().replace(/\s+/g, ' ');
  err.textContent = '';
  if (name.length < 3 || !name.includes(' ')) { err.textContent = 'Digite seu nome e sobrenome.'; f.name.focus(); return; }
  if (!phoneValid(f.phone.value)) { err.textContent = 'WhatsApp inválido. Use DDD + número.'; f.phone.focus(); return; }
  const phone = phoneKey(f.phone.value);
  const pro = S.pros.find((p) => p.id === S.assigned);
  const dur = Number(S.svc.duration) || 30;
  const id = S.db.newId('appointments');
  const dep = depositInfo();
  const appt = {
    clientId: null, clientName: name, clientPhone: phone, clientBirthday: f.birthday.value || '',
    professionalId: pro.id, professionalName: pro.name, serviceId: S.svc.id, serviceName: S.svc.name,
    date: S.date, start: S.time, end: toHHMM(toMin(S.time) + dur), duration: dur, price: Number(S.svc.price) || 0,
    status: dep ? 'aguardando_sinal' : S.salon.autoConfirm ? 'confirmado' : 'agendado', origin: 'online', notes: f.notes.value.trim().slice(0, 500),
    createdAt: Date.now(), notify: !!f.consent.checked, reminders: {},
  };
  if (dep) appt.deposit = { amount: dep.amount, status: 'pendente', mode: dep.mode, expiresAt: Date.now() + dep.hold * 60000 };
  const ops = [
    { op: 'set', path: 'appointments', id, data: appt },
    ...lockCreateOps({ ...appt, id }),
    { op: 'set', path: `clientIndex/${phone}/bookings`, id, data: { apptId: id, date: appt.date, start: appt.start, end: appt.end, duration: appt.duration, professionalId: pro.id, serviceName: appt.serviceName, professionalName: appt.professionalName, status: appt.status, ...(dep ? { depositAmount: dep.amount, expiresAt: appt.deposit.expiresAt, depositMode: dep.mode } : {}) } },
  ];
  try {
    await S.db.batch(ops);
    localStorage.setItem('jz_client', JSON.stringify({ name, phone, birthday: f.birthday.value || '' }));
    localStorage.setItem(PHONE_KEY, phone);
    S.result = { ...appt, id };
    S.slots = {};
    go('ok');
  } catch (e) {
    console.error(e);
    S.slots = {};
    if (e.code === 'permission-denied') { toast('Esse horário acabou de ser reservado por outra pessoa. Escolha outro, por favor.', 'err', 5000); go('horario'); }
    else err.textContent = 'Não foi possível concluir: ' + friendlyError(e);
  }
}

function icsFor(a) {
  const dt = (d, t) => d.replace(/-/g, '') + 'T' + t.replace(':', '') + '00';
  const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//JulyZanin//Agenda//PT', 'BEGIN:VEVENT', `UID:${a.id}@agenda`, `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`,
    `DTSTART:${dt(a.date, a.start)}`, `DTEND:${dt(a.date, a.end)}`, `SUMMARY:${a.serviceName} — ${S.salon.name}`, `DESCRIPTION:Com ${a.professionalName}`, S.salon.address ? `LOCATION:${S.salon.address}` : '',
    'BEGIN:VALARM', 'TRIGGER:-PT2H', 'ACTION:DISPLAY', 'DESCRIPTION:Lembrete', 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'].filter(Boolean).join('\r\n');
  return 'data:text/calendar;charset=utf-8,' + encodeURIComponent(ics);
}

let unwatch = []; let tick = null;
function stopWatch() { unwatch.forEach((f) => { try { f(); } catch {} }); unwatch = []; clearInterval(tick); tick = null; }

function stepDone() {
  const a = S.result;
  if (!a) return go('servico');
  if (a.status === 'aguardando_sinal') return stepPay();
  if (a.status === 'cancelado') return stepExpired();
  stopWatch();
  stage().innerHTML = `<div class="bk-card center">
    <div class="done-ic">${icon('check', 40)}</div>
    <h2 class="display" style="font-size:26px">Horário ${a.status === 'confirmado' ? 'confirmado' : 'reservado'}!</h2>
    <p class="muted mt-s">${esc(firstName(a.clientName))}, te esperamos 💕</p>
    <div class="summary mt" style="text-align:left">
      <div><span>Serviço</span><b>${esc(a.serviceName)}</b></div>
      <div><span>Profissional</span><b>${esc(a.professionalName)}</b></div>
      <div><span>Quando</span><b>${fmtDate(a.date, { long: true })} às ${a.start}</b></div>
      ${a.deposit?.status === 'pago' || a.depositPaid ? `<div><span>Sinal</span><b>${money(a.deposit?.amount)} pago ✓</b></div>` : ''}
      ${S.salon.address ? `<div><span>Onde</span><b>${esc(S.salon.address)}</b></div>` : ''}
    </div>
    ${a.notify && S.salon.wa?.enabled ? `<p class="small muted mt">${icon('whatsapp', 14)} Você vai receber a confirmação no WhatsApp ${esc(phoneFmt(a.clientPhone))}.</p>` : ''}
    ${(S.salon.anamnesis || []).length ? `<div class="intake-cta mt">${icon('clipboard', 20)}<div class="grow" style="text-align:left"><b>Primeira vez aqui?</b><span>Preencha sua ficha de saúde e beleza (1 minuto). Assim a profissional já te recebe sabendo do que precisa.</span></div><button class="btn btn-soft btn-sm" id="intake">Preencher</button></div>` : ''}
    <div class="stack mt">
      <a class="btn btn-ghost" href="${icsFor(a)}" download="agendamento.ics">${icon('calendar', 16)} Salvar na minha agenda</a>
      <button class="btn btn-soft" id="again">Agendar outro serviço</button>
      <button class="btn btn-ghost" id="mine">Ver meus horários</button>
    </div></div>`;
  stage().querySelector('#again').onclick = () => { S.result = null; S.svc = null; go('servico'); };
  stage().querySelector('#mine').onclick = () => { S.view = 'meus'; S.step = 'servico'; render(); };
  stage().querySelector('#intake')?.addEventListener('click', () => { S.view = 'ficha'; render(); window.scrollTo({ top: 0, behavior: 'smooth' }); });
}

function stepExpired() {
  stopWatch();
  const a = S.result;
  stage().innerHTML = `<div class="bk-card center">${icon('clock', 36)}<h2 class="mt-s">Reserva expirada</h2>
    <p class="muted mt-s">Não identificamos o sinal a tempo, então o horário de ${fmtDate(a.date, { short: true })} às ${a.start} foi liberado.</p>
    <p class="small muted mt-s">Se você já pagou, fale com a gente que resolvemos.</p>
    <div class="stack mt">${S.salon.phone ? `<a class="btn btn-wa" target="_blank" rel="noopener" href="${waLink(S.salon.phone, `Olá! Paguei o sinal do horário de ${fmtDate(a.date)} às ${a.start} (${a.serviceName}), mas a reserva expirou.`)}">${icon('whatsapp', 16)} Falar com o salão</a>` : ''}
    <button class="btn btn-soft" id="again">Escolher outro horário</button></div></div>`;
  stage().querySelector('#again').onclick = () => { S.result = null; go('servico'); };
}

function stepPay() {
  const a = S.result; const d = a.deposit || {};
  const cfg = S.salon.deposit || {};
  stopWatch();
  stage().innerHTML = `<div class="bk-card center">
    <div class="pay-ic">${icon('pix', 30)}</div>
    <h2 class="display" style="font-size:24px">Falta só o sinal</h2>
    <p class="muted mt-s">Seu horário fica reservado por <b id="cd" class="cd">--:--</b></p>
    <div class="summary mt" style="text-align:left">
      <div><span>Serviço</span><b>${esc(a.serviceName)} · ${esc(firstName(a.professionalName))}</b></div>
      <div><span>Quando</span><b>${fmtDate(a.date, { long: true })} às ${a.start}</b></div>
      <div><span>Sinal (Pix)</span><b style="color:var(--primary-600);font-size:17px">${money(d.amount)}</b></div>
    </div>
    <div id="pix-box" class="pix-box mt"><div class="spinner" style="margin:30px auto"></div><p class="small muted">Gerando seu Pix…</p></div>
    ${d.mode === 'manual' ? `<p class="small muted mt">Assim que o salão identificar o pagamento, seu horário é confirmado e você recebe aviso no WhatsApp.</p>
      ${S.salon.phone ? `<a class="btn btn-wa btn-block mt-s" target="_blank" rel="noopener" href="${waLink(S.salon.phone, `Olá! Fiz o Pix do sinal (${money(d.amount)}) do horário de ${fmtDate(a.date)} às ${a.start} — ${a.serviceName}. Segue o comprovante:`)}">${icon('whatsapp', 16)} Enviar comprovante</a>` : ''}` : `<p class="small muted mt">A confirmação é automática assim que o Pix cair. Pode deixar esta página aberta.</p>`}
    ${S.demo ? `<button class="btn btn-ghost btn-sm mt" id="demo-pay">Demonstração: simular Pix recebido</button>` : ''}
    ${cfg.policy ? `<p class="tiny muted mt">${esc(cfg.policy)}</p>` : ''}
  </div>`;
  const drawCode = (code, img) => {
    stage().querySelector('#pix-box').innerHTML = `<div class="qr">${img ? `<img src="${img}" alt="QR code Pix" width="220" height="220">` : qrSvg(code, { size: 220 })}</div>
      <div class="pix-code"><code>${esc(code)}</code></div>
      <button class="btn btn-primary btn-block mt-s" id="copy">${icon('copy', 16)} Copiar código Pix</button>
      <p class="tiny muted mt-s">No app do banco: Pix → Pix copia e cola → cole o código.</p>`;
    stage().querySelector('#copy').onclick = () => copyText(code, 'Código Pix copiado!');
  };
  if (d.mode === 'manual') {
    try { drawCode(pixPayload({ key: cfg.pixKey, name: cfg.pixName || S.salon.name, city: cfg.pixCity || 'Brasil', amount: d.amount, txid: 'AG' + a.id })); }
    catch (e) { stage().querySelector('#pix-box').innerHTML = `<div class="alert err">${icon('alert')} Pix indisponível. Fale com o salão.</div>`; }
  } else {
    unwatch.push(S.db.watchDoc('payments', a.id, (p) => {
      if (!p) return;
      if (p.status === 'approved') { S.result = { ...a, status: 'confirmado', deposit: { ...d, status: 'pago' } }; stepDone(); return; }
      if (p.qr) drawCode(p.qr, p.qrBase64 ? `data:image/png;base64,${p.qrBase64}` : null);
      if (p.error) stage().querySelector('#pix-box').innerHTML = `<div class="alert err">${icon('alert')} Não foi possível gerar o Pix agora. Fale com o salão.</div>`;
    }, () => {}));
  }
  unwatch.push(S.db.watchDoc(`clientIndex/${a.clientPhone}/bookings`, a.id, (b) => {
    if (!b) return;
    if (b.status === 'confirmado') { S.result = { ...a, status: 'confirmado', deposit: { ...d, status: 'pago' } }; stepDone(); }
    else if (b.status === 'cancelado') { S.result = { ...a, status: 'cancelado' }; stepExpired(); }
  }, () => {}));
  const cd = () => {
    const left = Math.max(0, (d.expiresAt || 0) - Date.now());
    const el = document.getElementById('cd'); if (!el) return stopWatch();
    el.textContent = `${String(Math.floor(left / 60000)).padStart(2, '0')}:${String(Math.floor(left / 1000) % 60).padStart(2, '0')}`;
    el.classList.toggle('late', left < 5 * 60000);
  };
  cd(); tick = setInterval(cd, 1000);
  stage().querySelector('#demo-pay')?.addEventListener('click', async () => {
    const now = Date.now();
    await S.db.batch([
      { op: 'update', path: 'appointments', id: a.id, data: { status: 'confirmado', 'deposit.status': 'pago', 'deposit.paidAt': now, 'deposit.method': 'pix' } },
      { op: 'set', path: 'finance', id: S.db.newId('finance'), data: { type: 'in', category: 'Sinal', description: `Sinal — ${a.serviceName} — ${a.clientName}`, amount: d.amount, date: today(), method: 'pix', status: 'pago', apptId: a.id, clientName: a.clientName, professionalId: a.professionalId, createdAt: now } },
      { op: 'set', path: `clientIndex/${a.clientPhone}/bookings`, id: a.id, data: { status: 'confirmado' }, merge: true },
    ]);
  });
}

// ---------------------------------------------------------------------------
// Lista de espera (público)
// ---------------------------------------------------------------------------
function renderWaitlist() {
  stopWatch();
  const saved = JSON.parse(localStorage.getItem('jz_client') || 'null') || {};
  const svcs = sortBy(S.services.filter((s) => prosFor(s).length), 'category', 'name');
  const svcId = S.svc?.id || svcs[0]?.id;
  const prosOf = (sid) => prosFor(S.services.find((x) => x.id === sid));
  stage().innerHTML = `<div class="bk-card">
    <button class="back" data-back>${icon('chevL', 16)} Voltar</button>
    <div class="bk-h"><h2>Lista de espera</h2></div>
    <p class="small muted mb">Diga o que você quer e quando pode. Se abrir uma vaga, avisamos no WhatsApp na hora. 💕</p>
    <form id="wf" class="stack" novalidate>
      <label class="field"><span>Serviço</span><select name="svc">${svcs.map((x) => `<option value="${x.id}" ${x.id === svcId ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>
      <label class="field"><span>Profissional</span><select name="pro"></select></label>
      <div class="grid2"><label class="field"><span>A partir de</span><input type="date" name="from" value="${S.date && S.date >= today() ? S.date : today()}" min="${today()}"></label>
        <label class="field"><span>Até</span><input type="date" name="to" value="${addDays(S.date && S.date >= today() ? S.date : today(), 14)}" min="${today()}"></label></div>
      <label class="field"><span>Melhor período</span><select name="period"><option value="qualquer">Qualquer horário</option><option value="manha">Manhã</option><option value="tarde">Tarde</option><option value="noite">Noite</option></select></label>
      <label class="field"><span>Nome completo</span><input name="name" autocomplete="name" value="${esc(saved.name || '')}"></label>
      <label class="field"><span>WhatsApp</span><input name="phone" type="tel" inputmode="tel" autocomplete="tel" value="${esc(phoneFmt(saved.phone || ''))}" placeholder="(11) 99999-9999"></label>
      <label class="field"><span>Observação <span class="muted">(opcional)</span></span><input name="notes" maxlength="300"></label>
      <label class="check small"><input type="checkbox" name="consent" checked> Aceito receber o aviso de vaga no WhatsApp.</label>
      <p class="err-text" id="err"></p>
      <button class="btn btn-primary btn-lg" id="wgo" type="button">Entrar na lista de espera</button>
    </form></div>`;
  const f = stage().querySelector('#wf');
  maskPhoneInput(f.phone);
  const fillPros = () => { const ps = prosOf(f.svc.value); f.pro.innerHTML = `<option value="any">Qualquer profissional</option>${ps.map((p) => `<option value="${p.id}" ${p.id === S.pro ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}`; };
  fillPros(); f.svc.onchange = fillPros;
  stage().querySelector('[data-back]').onclick = () => { S.view = 'novo'; render(); };
  stage().querySelector('#wgo').onclick = (e) => busy(e.currentTarget, async () => {
    const err = stage().querySelector('#err'); err.textContent = '';
    const name = f.name.value.trim().replace(/\s+/g, ' ');
    if (name.length < 3 || !name.includes(' ')) { err.textContent = 'Digite seu nome e sobrenome.'; return; }
    if (!phoneValid(f.phone.value)) { err.textContent = 'WhatsApp inválido. Use DDD + número.'; return; }
    if (!f.consent.checked) { err.textContent = 'Precisamos da sua autorização para avisar pelo WhatsApp.'; return; }
    if (f.to.value < f.from.value) { err.textContent = 'A data final deve ser depois da inicial.'; return; }
    const svc = S.services.find((x) => x.id === f.svc.value); const pro = S.pros.find((p) => p.id === f.pro.value);
    try {
      await S.db.add('waitlist', { name, phone: phoneKey(f.phone.value), serviceId: svc.id, serviceName: svc.name, professionalId: pro ? pro.id : 'any', professionalName: pro?.name || '', dateFrom: f.from.value, dateTo: f.to.value, period: f.period.value, notes: f.notes.value.trim().slice(0, 300), status: 'ativa', origin: 'online', createdAt: Date.now() });
      localStorage.setItem('jz_client', JSON.stringify({ ...saved, name, phone: phoneKey(f.phone.value) }));
      stage().innerHTML = `<div class="bk-card center"><div class="done-ic">${icon('check', 40)}</div><h2 class="display" style="font-size:24px">Você está na lista!</h2>
        <p class="muted mt-s">Assim que abrir um horário de ${esc(svc.name)} no período que você escolheu, avisamos no WhatsApp ${esc(phoneFmt(f.phone.value))}. Quem responder primeiro garante a vaga.</p>
        <button class="btn btn-soft mt" id="back2">Voltar ao agendamento</button></div>`;
      stage().querySelector('#back2').onclick = () => { S.view = 'novo'; S.step = 'servico'; render(); };
    } catch (e2) { err.textContent = 'Não foi possível enviar: ' + friendlyError(e2); }
  });
}

// ---------------------------------------------------------------------------
// Ficha de anamnese (público)
// ---------------------------------------------------------------------------
function renderIntake() {
  stopWatch();
  const saved = JSON.parse(localStorage.getItem('jz_client') || 'null') || {};
  const qs = S.salon.anamnesis || [];
  stage().innerHTML = `<div class="bk-card">
    <button class="back" data-back>${icon('chevL', 16)} Voltar</button>
    <div class="bk-h"><h2>Ficha de saúde e beleza</h2></div>
    <p class="small muted mb">Leva 1 minuto. As respostas ficam só com o salão e ajudam a profissional a cuidar de você com segurança.</p>
    <form id="inf" class="stack" novalidate>
      <label class="field"><span>Nome completo</span><input name="name" autocomplete="name" value="${esc(saved.name || '')}"></label>
      <div class="grid2"><label class="field"><span>WhatsApp</span><input name="phone" type="tel" inputmode="tel" value="${esc(phoneFmt(saved.phone || ''))}" placeholder="(11) 99999-9999"></label>
        <label class="field"><span>Nascimento</span><input name="birthday" type="date" value="${esc(saved.birthday || '')}"></label></div>
      ${anamnesisFields(qs)}
      <label class="check small"><input type="checkbox" name="consent"> Declaro que as informações são verdadeiras e autorizo o salão a guardá-las para a segurança do meu atendimento (LGPD).</label>
      <p class="err-text" id="err"></p>
      <button class="btn btn-primary btn-lg" type="button" id="igo">Enviar ficha</button>
    </form></div>`;
  const f = stage().querySelector('#inf');
  maskPhoneInput(f.phone); bindAnamnesis(f);
  stage().querySelector('[data-back]').onclick = () => { S.view = S.result ? 'novo' : 'novo'; render(); };
  stage().querySelector('#igo').onclick = (e) => busy(e.currentTarget, async () => {
    const err = stage().querySelector('#err'); err.textContent = '';
    const name = f.name.value.trim().replace(/\s+/g, ' ');
    if (name.length < 3 || !name.includes(' ')) { err.textContent = 'Digite seu nome e sobrenome.'; return; }
    if (!phoneValid(f.phone.value)) { err.textContent = 'WhatsApp inválido. Use DDD + número.'; return; }
    const { answers, missing } = readAnamnesis(f, qs);
    if (missing.length) { err.textContent = `Responda: ${missing[0].q}`; return; }
    if (!f.consent.checked) { err.textContent = 'Marque a declaração para enviar.'; return; }
    try {
      await S.db.add('intake', { name, phone: phoneKey(f.phone.value), birthday: f.birthday.value || '', answers, consent: true, applied: false, createdAt: Date.now() });
      localStorage.setItem('jz_client', JSON.stringify({ ...saved, name, phone: phoneKey(f.phone.value), birthday: f.birthday.value || '' }));
      stage().innerHTML = `<div class="bk-card center"><div class="done-ic">${icon('check', 40)}</div><h2 class="display" style="font-size:24px">Ficha enviada!</h2><p class="muted mt-s">Obrigada, ${esc(firstName(name))}. 💕 A profissional vai ler antes do seu atendimento.</p><button class="btn btn-soft mt" id="back2">Voltar</button></div>`;
      stage().querySelector('#back2').onclick = () => { S.view = 'novo'; render(); };
    } catch (e2) { err.textContent = 'Não foi possível enviar: ' + friendlyError(e2); }
  });
}

// ---------------------------------------------------------------------------
// Meus horários (busca pelo telefone)
// ---------------------------------------------------------------------------
async function renderMine() {
  const last = localStorage.getItem(PHONE_KEY) || '';
  stage().innerHTML = `<div class="bk-card">
    <div class="bk-h"><h2>Meus horários</h2></div>
    <form id="mf" class="row" style="align-items:flex-end"><label class="field grow"><span>Seu WhatsApp</span><input name="phone" type="tel" inputmode="tel" value="${esc(phoneFmt(last))}" placeholder="(11) 99999-9999"></label><button class="btn btn-primary" style="height:42px">Buscar</button></form>
    <div id="mine" class="mt"></div></div>`;
  const f = stage().querySelector('#mf');
  maskPhoneInput(f.phone);
  const load = async () => {
    const box = stage().querySelector('#mine');
    if (!phoneValid(f.phone.value)) { box.innerHTML = '<p class="small muted">Digite o mesmo WhatsApp usado no agendamento.</p>'; return; }
    const phone = phoneKey(f.phone.value);
    box.innerHTML = '<div class="spinner" style="margin:20px auto"></div>';
    try {
      const list = (await S.db.list(`clientIndex/${phone}/bookings`, {})).filter((b) => b.date >= today() && ['agendado', 'confirmado', 'aguardando_sinal'].includes(b.status) && !(b.status === 'aguardando_sinal' && b.expiresAt && b.expiresAt < Date.now()));
      localStorage.setItem(PHONE_KEY, phone);
      if (!list.length) { box.innerHTML = '<p class="muted center">Nenhum horário futuro encontrado para este número.</p>'; return; }
      box.innerHTML = sortBy(list, 'date', 'start').map((b) => {
        const hoursLeft = (new Date(`${b.date}T${b.start}:00`).getTime() - Date.now()) / 3600000;
        const canCancel = hoursLeft >= (Number(S.salon.cancelMinHours) || 0);
        return `<div class="opt" style="cursor:default"><div class="grow"><b>${esc(b.serviceName)}</b><span>${fmtDate(b.date, { long: true })} às ${b.start} · ${esc(b.professionalName)}</span>${b.status === 'aguardando_sinal' ? `<span class="badge warn" style="margin-top:4px">aguardando sinal</span>` : ''}</div>
          ${b.status === 'aguardando_sinal' ? `<button class="btn btn-primary btn-sm" data-pay="${b.apptId}">Pagar sinal</button>` : ''}
          ${canCancel ? `<button class="btn btn-ghost btn-sm" data-cancel="${b.apptId}" style="color:var(--err)">Cancelar</button>` : `<span class="tiny muted" style="max-width:120px;text-align:right">Para cancelar, fale com o salão</span>`}</div>`;
      }).join('') + (S.salon.phone ? `<p class="small muted center mt">Quer remarcar? <a href="${waLink(S.salon.phone, 'Olá! Gostaria de remarcar meu horário.')}" target="_blank">Fale com a gente</a> ou cancele e agende de novo.</p>` : '');
      box.querySelectorAll('[data-pay]').forEach((btn) => btn.onclick = () => {
        const b = list.find((x) => x.apptId === btn.dataset.pay);
        S.result = { ...b, id: b.apptId, clientPhone: phone, clientName: JSON.parse(localStorage.getItem('jz_client') || '{}').name || '', deposit: { amount: b.depositAmount, expiresAt: b.expiresAt, mode: b.depositMode, status: 'pendente' } };
        S.view = 'novo'; S.step = 'ok'; history.replaceState(null, '', '#'); render();
      });
      box.querySelectorAll('[data-cancel]').forEach((btn) => btn.onclick = async () => {
        const b = list.find((x) => x.apptId === btn.dataset.cancel);
        if (!(await confirmDialog({ title: 'Cancelar horário', text: `Cancelar <b>${esc(b.serviceName)}</b> em ${fmtDate(b.date)} às ${b.start}?`, ok: 'Sim, cancelar', cancel: 'Manter', danger: true }))) return;
        await busy(btn, async () => {
          try {
            const ops = [
              { op: 'update', path: 'appointments', id: b.apptId, data: { status: 'cancelado', cancelledAt: Date.now(), cancelledBy: 'cliente' } },
              { op: 'update', path: `clientIndex/${phone}/bookings`, id: b.apptId, data: { status: 'cancelado' } },
            ];
            if (b.professionalId && b.duration) {
              const mineIds = new Set(lockIdsFor(b.professionalId, b.date, b.start, b.duration));
              const locks = await S.db.list('publicSlots', { where: [['date', '==', b.date]] }).catch(() => []);
              locks.filter((l) => mineIds.has(l.id) && l.apptId === b.apptId).forEach((l) => ops.push({ op: 'delete', path: 'publicSlots', id: l.id }));
            }
            await S.db.batch(ops);
            S.slots = {}; toast('Horário cancelado.'); load();
          } catch (e) { toast('Não foi possível cancelar. Fale com o salão.', 'err'); console.error(e); }
        });
      });
    } catch (e) { box.innerHTML = `<div class="alert err">${icon('alert')} ${esc(friendlyError(e))}</div>`; }
  };
  f.onsubmit = (e) => { e.preventDefault(); load(); };
  if (last) load();
}

registerSW();
boot().catch((e) => { console.error(e); root().innerHTML = `<div class="center-screen"><div class="alert err">${icon('alert')} Não foi possível carregar. Verifique sua conexão e tente de novo.</div></div>`; });
export { DOW, roundDuration };
