// Página pública de agendamento (sem login)
import { initData, friendlyError } from './data.js';
import { BRAND, DEFAULT_PLAN } from './config.js';
import { resolvePlan } from './plans.js';
import { DEFAULT_SALON } from './defaults.js';
import { seedDemo } from './demo-seed.js';
import {
  esc, money, fmtDuration, today, addDays, parseYmd, DOW_SHORT, MONTHS, fmtDate, toMin, toHHMM, phoneKey, phoneValid, phoneFmt, maskPhoneInput,
  sortBy, groupBy, firstName, waLink, DOW, registerSW, norm,
} from './util.js';
import { icon, toast, busy, confirmDialog, copyText, avatar } from './ui.js';
import { freeStarts, lockCreateOps, lockIdsFor, roundDuration, hoursFor } from './schedule.js';
import { depositFor, pixPayload } from './pix.js';
import { qrSvg } from './qr.js';
import { anamnesisFields, bindAnamnesis, readAnamnesis } from './anamnese.js';


const S = { db: null, salon: DEFAULT_SALON, pros: [], services: [], step: 'servico', svc: null, pro: null, date: null, time: null, slots: {}, view: 'novo', result: null, plan: resolvePlan(null, DEFAULT_PLAN) };
const root = () => document.getElementById('app');
const PHONE_KEY = 'jz_last_phone';

function bookingUrl() { return BRAND.bookingUrl || location.href.split('#')[0]; }

async function boot() {
  const { db, auth, demo } = await initData();
  S.db = db; S.demo = demo;
  if (demo && db.store.isEmpty()) seedDemo(db, auth);
  // só redesenha quando algo realmente mudou, e nunca no meio de um formulário (não apaga o que a cliente digitou)
  const sig = {};
  const changed = (k, v) => { const j = JSON.stringify(v); if (sig[k] === j) return false; sig[k] = j; return true; };
  let pending = false;
  const soft = () => {
    const typing = (S.view === 'novo' && (S.step === 'dados' || S.step === 'ok')) || ['ficha', 'espera', 'meus'].includes(S.view);
    if (typing && document.getElementById('stage')?.children.length) { pending = true; return; }
    if (pending || true) { pending = false; clearTimeout(soft.t); soft.t = setTimeout(render, 30); }
  };
  db.watchDoc('settings', 'plan', (d) => { S.plan = resolvePlan(d, DEFAULT_PLAN); soft(); }, () => {});
  db.watchDoc('settings', 'salon', (d) => { const v = { ...DEFAULT_SALON, ...(d || {}) }; if (!changed('salon', v)) return; S.salon = v; document.title = `Agendar — ${S.salon.name}`; soft(); });
  db.watch('professionals', {}, (l) => { const v = l.filter((p) => p.active !== false && p.bookable !== false); if (!changed('pros', v)) return; S.pros = v; soft(); });
  db.watch('services', {}, (l) => { const v = l.filter((s) => s.active !== false && s.online !== false); if (!changed('svcs', v)) return; S.services = v; soft(); });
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
// Layout
// ---------------------------------------------------------------------------
const initials = (n) => String(n || '?').trim().split(/\s+/).map((w) => w[0]).filter(Boolean).slice(0, 2).join('').toUpperCase();
const STEPS = [['servico', 'Serviço'], ['profissional', 'Profissional'], ['horario', 'Horário'], ['dados', 'Confirmar']];
const proById = (id) => S.pros.find((p) => p.id === id);
const proAvatar = (p, size = 44) => p ? avatar(p.name, p.color, size, p.photo) : `<span class="avatar any" style="width:${size}px;height:${size}px">${icon('sparkle', Math.round(size * .45))}</span>`;

function todayHours() {
  const d = today(); const now = nowMinutes();
  let open = null, close = null;
  for (const p of S.pros) { const h = hoursFor(p, d, S.salon); if (h.on) { open = open == null || toMin(h.start) < open ? toMin(h.start) : open; close = close == null || toMin(h.end) > close ? toMin(h.end) : close; } }
  if (open != null && now >= open && now < close) return { open: true, text: `Aberto agora · até ${toHHMM(close)}` };
  for (let i = open != null && now < open ? 0 : 1; i < 8; i++) {
    const day = addDays(d, i); let o = null;
    for (const p of S.pros) { const h = hoursFor(p, day, S.salon); if (h.on && (o == null || toMin(h.start) < o)) o = toMin(h.start); }
    if (o != null) return { open: false, text: `Fechado · abre ${i === 0 ? 'hoje' : i === 1 ? 'amanhã' : DOW[parseYmd(day).getDay()].toLowerCase()} às ${toHHMM(o)}` };
  }
  return { open: false, text: 'Fechado' };
}
const nowMinutes = () => { const n = new Date(); return n.getHours() * 60 + n.getMinutes(); };

function render() {
  const s = S.salon;
  const ig = (s.instagram || '').replace('@', '');
  const hrs = S.pros.length ? todayHours() : null;
  const flow = S.view === 'novo' && s.publicBookingOn !== false && S.plan.has('online') && S.step !== 'ok';
  document.body.classList.toggle('has-bar', flow && !!S.svc);
  root().innerHTML = `
    <div class="bk-top"><div class="in">
      <a class="mini" href="#" data-home><span class="mini-logo">${s.logo ? `<img src="${esc(s.logo)}" alt="">` : esc(initials(s.name || BRAND.name))}</span><b>${esc(s.name || BRAND.name)}</b></a>
      <button class="pill ${S.view === 'meus' ? 'on' : ''}" data-view="${S.view === 'meus' ? 'novo' : 'meus'}">${S.view === 'meus' ? `${icon('plus', 15)} Agendar` : `${icon('calendar', 15)} Meus horários`}</button>
    </div></div>
    <header class="bk-hero ${S.view !== 'novo' || S.step !== 'servico' ? 'compact' : ''}">
      <div class="hero-bg" aria-hidden="true"><i></i><i></i><i></i></div>
      <div class="hero-in">
        <div class="brand-mark">${s.logo ? `<img src="${esc(s.logo)}" alt="">` : esc(initials(s.name || BRAND.name))}</div>
        <h1>${esc(s.name || BRAND.name)}</h1>
        <div class="tag">${esc(s.tagline || BRAND.tagline)}</div>
        ${hrs ? `<div class="open ${hrs.open ? 'on' : ''}"><i></i>${esc(hrs.text)}</div>` : ''}
        <div class="hero-actions">
          ${s.address ? `<a href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(s.address)}" target="_blank" rel="noopener"><span>${icon('nav', 18)}</span>Como chegar</a>` : ''}
          ${s.phone ? `<a href="${waLink(s.phone, 'Olá! Vim pela página de agendamento.')}" target="_blank" rel="noopener"><span>${icon('whatsapp', 18)}</span>WhatsApp</a>` : ''}
          ${ig ? `<a href="https://instagram.com/${encodeURIComponent(ig)}" target="_blank" rel="noopener"><span>${icon('instagram', 18)}</span>Instagram</a>` : ''}
        </div>
        ${s.address ? `<div class="addr">${icon('map', 13)} ${esc(s.address)}</div>` : ''}
      </div>
    </header>
    <main class="bk">
      ${S.demo ? `<div class="demo-note">${icon('info', 15)} Demonstração: o que você marcar aqui aparece no painel aberto neste mesmo navegador.</div>` : ''}
      <div class="bk-grid ${flow ? '' : 'solo'}">
        <section class="bk-main">
          ${flow ? stepper() : ''}
          <div id="stage"></div>
        </section>
        ${flow ? '<aside class="bk-side" id="side"></aside>' : ''}
      </div>
      <footer class="bk-foot">${esc(s.name || '')}${s.address ? ` · ${esc(s.address)}` : ''}<br><span>Agendamento online seguro</span></footer>
    </main>
    ${flow ? '<div class="bk-bar" id="bar"></div>' : ''}`;
  root().querySelectorAll('[data-view]').forEach((b) => b.onclick = () => { S.view = b.dataset.view; history.replaceState(null, '', S.view === 'meus' ? '#meus' : '#'); render(); window.scrollTo({ top: 0, behavior: 'smooth' }); });
  root().querySelector('[data-home]').onclick = (e) => { e.preventDefault(); S.view = 'novo'; S.step = S.result ? 'servico' : S.step; history.replaceState(null, '', '#'); render(); };
  root().querySelectorAll('[data-goto]').forEach((b) => b.onclick = () => go(b.dataset.goto));
  if (S.view === 'meus') return renderMine();
  if (S.view === 'ficha') return renderIntake();
  if (S.view === 'espera') return renderWaitlist();
  if (s.publicBookingOn === false || !S.plan.has('online')) {
    stage().innerHTML = `<div class="bk-card closed">${icon('calendar', 34)}<h2 class="mt-s">Agendamento online pausado</h2><p class="muted mt-s">Fale com a gente pelo WhatsApp para marcar seu horário.</p>${s.phone ? `<a class="btn btn-wa mt" href="${waLink(s.phone, 'Olá! Gostaria de agendar um horário.')}" target="_blank">${icon('whatsapp', 16)} Chamar no WhatsApp</a>` : ''}</div>`;
    return;
  }
  ({ servico: stepService, profissional: stepPro, horario: stepTime, dados: stepData, ok: stepDone })[S.step]();
  if (S.view === 'novo' && S.step !== 'ok') stopWatch();
  drawSide();
}

function stepper() {
  const idx = STEPS.findIndex(([k]) => k === S.step);
  return `<nav class="stepper" aria-label="Etapas">${STEPS.map(([k, l], i) => `<button class="${i < idx ? 'done' : i === idx ? 'on' : ''}" ${i < idx ? `data-goto="${k}"` : 'disabled'} ${i === idx ? 'aria-current="step"' : ''}><span>${i < idx ? icon('check', 13) : i + 1}</span><em>${l}</em></button>`).join('<i></i>')}</nav>`;
}

/** Resumo lateral (computador) e barra fixa (celular), sempre em sincronia com a escolha. */
function drawSide() {
  const side = document.getElementById('side'); const bar = document.getElementById('bar');
  if (!side && !bar) return;
  const svc = S.svc; const pro = S.step === 'dados' || S.time ? proById(S.assigned || S.pro) : proById(S.pro);
  const dep = svc ? depositInfo() : null;
  const cta = S.step === 'horario' && S.time ? { label: 'Continuar', act: () => go('dados') } : S.step === 'dados' ? { label: dep ? `Reservar e pagar sinal` : 'Confirmar agendamento', act: 'submit' } : null;
  const when = S.date && S.time ? `${fmtDate(S.date, { long: true })} · ${S.time}${svc ? `–${toHHMM(toMin(S.time) + (Number(svc.duration) || 30))}` : ''}` : '';
  if (side) {
    side.innerHTML = `<div class="side-card">
      <div class="side-h">Seu agendamento</div>
      ${svc ? `<div class="side-row"><span class="ic-b">${icon('scissors', 18)}</span><div class="grow"><b>${esc(svc.name)}</b><small>${fmtDuration(svc.duration)}</small></div><b class="nowrap">${svc.priceFrom ? '<small>a partir de</small> ' : ''}${money(svc.price)}</b></div>` : `<p class="side-empty">Escolha um serviço para começar.</p>`}
      ${svc && S.pro ? `<div class="side-row">${proAvatar(S.pro === 'any' && !S.time ? null : pro, 36)}<div class="grow"><b>${esc(S.pro === 'any' && !S.time ? 'Qualquer profissional' : pro?.name || '')}</b><small>${esc(S.pro === 'any' && !S.time ? 'a primeira disponível' : pro?.title || '')}</small></div></div>` : ''}
      ${when ? `<div class="side-row"><span class="ic-b">${icon('calendar', 18)}</span><div class="grow"><b>${esc(when)}</b></div></div>` : ''}
      ${svc ? `<div class="side-total"><span>Total</span><b>${svc.priceFrom ? 'a partir de ' : ''}${money(svc.price)}</b></div>${dep ? `<div class="side-dep">${icon('pix', 14)} Sinal de ${money(dep.amount)} para garantir o horário</div>` : ''}` : ''}
      ${cta ? `<button class="btn btn-primary btn-lg btn-block" data-cta>${cta.label}</button>` : ''}
    </div>
    ${S.salon.cancelMinHours ? `<p class="side-note">${icon('info', 13)} Cancelamento grátis até ${S.salon.cancelMinHours}h antes, pelo próprio link.</p>` : ''}`;
  }
  if (bar) {
    bar.innerHTML = svc ? `<div class="in"><div class="grow"><b class="ellipsis">${esc(svc.name)}</b><small class="ellipsis">${when ? esc(when) : `${fmtDuration(svc.duration)} · ${svc.priceFrom ? 'a partir de ' : ''}${money(svc.price)}`}</small></div>${cta ? `<button class="btn btn-primary btn-lg" data-cta>${cta.label}</button>` : `<b class="nowrap">${money(svc.price)}</b>`}</div>` : '';
  }
  document.querySelectorAll('[data-cta]').forEach((b) => b.onclick = (e) => {
    if (cta.act === 'submit') { const f = document.getElementById('f'); if (f) busy(e.currentTarget, () => submit(f)); }
    else cta.act();
  });
}

const stage = () => document.getElementById('stage');
function go(step) {
  S.step = step; render();
  const top = document.querySelector('.bk-main'); const y = top ? top.getBoundingClientRect().top + window.scrollY - 70 : 0;
  window.scrollTo({ top: Math.max(0, Math.min(window.scrollY, y)), behavior: 'smooth' });
}

// ---------------------------------------------------------------------------
// 1. Serviço
// ---------------------------------------------------------------------------
function stepService() {
  const svcs = S.services.filter((s) => prosFor(s).length);
  const groups = [...groupBy(sortBy(svcs, 'category', 'order', 'name'), (s) => s.category || 'Serviços')];
  stage().innerHTML = `<div class="bk-card step-in">
    <div class="bk-h"><h2>Qual serviço você quer?</h2><p>Escolha um para ver profissionais e horários.</p></div>
    ${svcs.length > 6 ? `<div class="search">${icon('search', 18)}<input id="q" type="search" placeholder="Buscar serviço" autocomplete="off" aria-label="Buscar serviço"></div>` : ''}
    ${groups.length > 1 ? `<div class="cats" id="cats">${groups.map(([cat], i) => `<button data-cat="${i}" class="${i === 0 ? 'on' : ''}">${esc(cat)}</button>`).join('')}</div>` : ''}
    <div id="svc-list">${svcs.length ? groups.map(([cat, list], i) => `<section class="svc-sec" id="cat-${i}"><h3 class="cat-title">${esc(cat)}<span>${list.length}</span></h3>${list.map((s) => `<button class="svc ${S.svc?.id === s.id ? 'sel' : ''}" data-svc="${s.id}" data-name="${esc(norm(s.name + ' ' + (s.category || '')))}">
      <div class="grow"><b>${esc(s.name)}</b>${s.description ? `<p>${esc(s.description)}</p>` : ''}<span class="meta">${icon('clock', 13)} ${fmtDuration(s.duration)}${depositInfo(s) ? ` · ${icon('pix', 13)} sinal ${money(depositInfo(s).amount)}` : ''}</span></div>
      <div class="price">${s.priceFrom ? '<small>a partir de</small>' : ''}${money(s.price)}</div><span class="add" aria-hidden="true">${icon(S.svc?.id === s.id ? 'check' : 'plus', 18)}</span></button>`).join('')}</section>`).join('') : '<p class="muted center">Nenhum serviço disponível online no momento.</p>'}
      <p class="muted center hidden" id="none">Nenhum serviço encontrado.</p></div></div>`;
  stage().querySelectorAll('[data-svc]').forEach((b) => b.onclick = () => {
    const svc = S.services.find((s) => s.id === b.dataset.svc);
    if (S.svc?.id !== svc.id) { S.pro = null; S.date = null; S.time = null; S.assigned = null; }
    S.svc = svc;
    b.classList.add('sel');
    setTimeout(() => go('profissional'), 140);
  });
  const q = stage().querySelector('#q');
  if (q) q.oninput = () => {
    const v = norm(q.value); let n = 0;
    stage().querySelectorAll('[data-svc]').forEach((b) => { const hit = b.dataset.name.includes(v); b.classList.toggle('hidden', !hit); n += hit; });
    stage().querySelectorAll('.svc-sec').forEach((sec) => sec.classList.toggle('hidden', !sec.querySelector('[data-svc]:not(.hidden)')));
    stage().querySelector('#cats')?.classList.toggle('hidden', !!v);
    stage().querySelector('#none').classList.toggle('hidden', n > 0);
  };
  stage().querySelectorAll('[data-cat]').forEach((b) => b.onclick = () => {
    stage().querySelectorAll('[data-cat]').forEach((x) => x.classList.toggle('on', x === b));
    const el = document.getElementById('cat-' + b.dataset.cat); window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - 120, behavior: 'smooth' });
  });
}

// ---------------------------------------------------------------------------
// 2. Profissional (sempre aparece: a cliente vê com quem vai ser atendida)
// ---------------------------------------------------------------------------
async function stepPro() {
  const pros = prosFor(S.svc);
  const any = S.salon.allowAnyPro !== false && pros.length > 1;
  stage().innerHTML = `<div class="bk-card step-in">
    <button class="back" data-goto="servico">${icon('chevL', 16)} Trocar serviço</button>
    <div class="bk-h"><h2>Com quem você quer agendar?</h2><p>${esc(S.svc.name)} · ${fmtDuration(S.svc.duration)}</p></div>
    <div class="pros">
      ${any ? `<button class="pro any-card ${S.pro === 'any' ? 'sel' : ''}" data-pro="any">${proAvatar(null, 64)}<b>Qualquer profissional</b><small>Mais horários disponíveis</small><span class="next" data-next="any"><span class="sk"></span></span></button>` : ''}
      ${pros.map((p) => `<button class="pro ${S.pro === p.id ? 'sel' : ''}" data-pro="${p.id}">${proAvatar(p, 64)}<b>${esc(p.name)}</b><small>${esc(p.title || '')}</small><span class="next" data-next="${p.id}"><span class="sk"></span></span></button>`).join('')}
    </div></div>`;
  stage().querySelectorAll('[data-goto]').forEach((b) => b.onclick = () => go(b.dataset.goto));
  stage().querySelectorAll('[data-pro]').forEach((b) => b.onclick = () => {
    if (S.pro !== b.dataset.pro) { S.date = null; S.time = null; S.assigned = null; }
    S.pro = b.dataset.pro; b.classList.add('sel');
    setTimeout(() => go('horario'), 140);
  });
  // próximo horário de cada profissional (ajuda a decidir)
  const days = windowDays();
  try {
    const map = await loadSlots(days[0], days[days.length - 1]);
    if (S.step !== 'profissional') return;
    const first = (ids) => { for (const d of days) { let best = null; for (const id of ids) { const p = proById(id); const t = freeStarts({ pro: p, date: d, duration: S.svc.duration, busy: map[`${id}|${d}`] || new Set(), salon: S.salon, step: Number(S.salon.bookingStep) || 30, minAdvanceMin: Number(S.salon.minAdvanceMin) || 0 })[0]; if (t && (!best || t < best)) best = t; } if (best) return { d, t: best }; } return null; };
    const label = (r) => r ? `${icon('clock', 12)} ${r.d === today() ? 'Hoje' : r.d === addDays(today(), 1) ? 'Amanhã' : `${DOW_SHORT[parseYmd(r.d).getDay()]} ${parseYmd(r.d).getDate()}`}, ${r.t}` : 'Sem horários';
    stage().querySelectorAll('[data-next]').forEach((el) => { const id = el.dataset.next; const r = first(id === 'any' ? pros.map((p) => p.id) : [id]); el.innerHTML = label(r); el.classList.toggle('none', !r); });
  } catch { stage().querySelectorAll('[data-next]').forEach((el) => el.remove()); }
}

// ---------------------------------------------------------------------------
// 3. Dia e horário
// ---------------------------------------------------------------------------
async function stepTime() {
  const pro = S.pro === 'any' ? null : proById(S.pro);
  stage().innerHTML = `<div class="bk-card step-in">
    <button class="back" data-goto="profissional">${icon('chevL', 16)} Trocar profissional</button>
    <div class="bk-h with-av">${proAvatar(pro, 46)}<div><h2>Escolha o dia e o horário</h2><p>${esc(S.svc.name)} com ${esc(pro?.name || 'qualquer profissional')}</p></div></div>
    <div id="days"><div class="sk-days">${'<span class="sk"></span>'.repeat(7)}</div></div>
    <div id="times"><div class="sk-times">${'<span class="sk"></span>'.repeat(8)}</div></div></div>`;
  stage().querySelectorAll('[data-goto]').forEach((b) => b.onclick = () => go(b.dataset.goto));
  const days = windowDays();
  let map;
  try { map = await loadSlots(days[0], days[days.length - 1]); }
  catch (e) { stage().querySelector('#days').innerHTML = `<div class="alert err">${icon('alert')} Não foi possível carregar os horários. ${esc(friendlyError(e))}</div>`; stage().querySelector('#times').innerHTML = ''; return; }
  if (S.step !== 'horario') return;
  const avail = Object.fromEntries(days.map((d) => [d, availability(map, d)]));
  const firstDay = days.find((d) => avail[d].size);
  if (!S.date || !avail[S.date]?.size) S.date = firstDay || days[0];
  const drawDays = () => {
    const m = parseYmd(S.date);
    stage().querySelector('#days').innerHTML = `
      ${firstDay && !S.time ? `<button class="quick" data-quick>${icon('sparkle', 16)} <span>Primeiro horário livre: <b>${firstDay === today() ? 'hoje' : firstDay === addDays(today(), 1) ? 'amanhã' : fmtDate(firstDay, { short: true })} às ${[...avail[firstDay].keys()][0]}</b></span></button>` : ''}
      <div class="cal-h"><b>${MONTHS[m.getMonth()]} ${m.getFullYear()}</b><div><button class="icon-btn sm" data-scroll="-1" aria-label="Dias anteriores">${icon('chevL')}</button><button class="icon-btn sm" data-scroll="1" aria-label="Próximos dias">${icon('chevR')}</button></div></div>
      <div class="days" id="days-strip">${days.map((d) => { const n = avail[d].size; const dt = parseYmd(d); return `<button class="day ${d === S.date ? 'on' : ''} ${n ? '' : 'off'}" data-day="${d}" ${n ? '' : 'disabled'} aria-label="${fmtDate(d, { long: true })}${n ? '' : ', sem horários'}"><small>${d === today() ? 'Hoje' : DOW_SHORT[dt.getDay()]}</small><b>${dt.getDate()}</b><i class="${n ? (n > 6 ? 'hi' : 'lo') : ''}"></i></button>`; }).join('')}</div>`;
    stage().querySelectorAll('[data-day]').forEach((b) => b.onclick = () => { S.date = b.dataset.day; S.time = null; S.assigned = null; drawDays(); drawTimes(); drawSide(); });
    stage().querySelectorAll('[data-scroll]').forEach((b) => b.onclick = () => { const st = stage().querySelector('#days-strip'); st.scrollBy({ left: Number(b.dataset.scroll) * st.clientWidth * 0.85, behavior: 'smooth' }); });
    stage().querySelector('[data-quick]')?.addEventListener('click', () => { S.date = firstDay; drawDays(); drawTimes(); pick([...avail[firstDay].keys()][0]); });
    const on = stage().querySelector('.day.on'); if (on) on.scrollIntoView({ block: 'nearest', inline: 'center' });
  };
  const pick = (t) => {
    S.time = t;
    const cands = avail[S.date].get(t) || [];
    // "qualquer": escolhe a profissional com menos horários ocupados no dia (distribui a agenda)
    S.assigned = S.pro === 'any' ? cands.slice().sort((x, y) => (map[`${x}|${S.date}`]?.size || 0) - (map[`${y}|${S.date}`]?.size || 0))[0] : S.pro;
    stage().querySelectorAll('[data-t]').forEach((b) => b.classList.toggle('on', b.dataset.t === t));
    drawSide();
    if (window.innerWidth < 960) document.getElementById('bar')?.classList.add('pulse');
  };
  const drawTimes = () => {
    const a = avail[S.date];
    const box = stage().querySelector('#times');
    const wl = !S.plan.has('espera') ? '' : `<div class="wl-cta"><div class="wl-ic">${icon('hourglass', 18)}</div><div class="grow"><b>Não achou um horário bom?</b><span>Entre na lista de espera e avisamos no WhatsApp quando abrir uma vaga.</span></div><button class="btn btn-soft btn-sm" data-wl>Avise-me</button></div>`;
    const bindWl = () => box.querySelector('[data-wl]')?.addEventListener('click', () => { S.view = 'espera'; render(); window.scrollTo({ top: 0, behavior: 'smooth' }); });
    if (!a?.size) { box.innerHTML = `<div class="empty-day">${icon('calendar', 26)}<p>Sem horários livres neste dia.</p></div>${wl}`; bindWl(); return; }
    const parts = [['Manhã', 'sun', (t) => toMin(t) < 720], ['Tarde', 'sunset', (t) => toMin(t) >= 720 && toMin(t) < 1080], ['Noite', 'moon', (t) => toMin(t) >= 1080]];
    const times = [...a.keys()];
    box.innerHTML = `<div class="day-l">${fmtDate(S.date, { long: true })} · ${times.length} horário(s)</div>` + parts.map(([l, ic, f]) => { const ts = times.filter(f); return ts.length ? `<div class="period">${icon(ic, 15)} ${l}</div><div class="times">${ts.map((t) => `<button data-t="${t}" class="${t === S.time ? 'on' : ''}">${t}</button>`).join('')}</div>` : ''; }).join('') + wl;
    bindWl();
    box.querySelectorAll('[data-t]').forEach((b) => b.onclick = () => pick(b.dataset.t));
  };
  drawDays(); drawTimes();
}

function depositInfo(svc = S.svc) {
  const amount = S.plan.has('pix') ? depositFor(S.salon, svc) : null;
  if (amount == null) return null;
  const d = S.salon.deposit || {};
  if (d.mode === 'manual' && !d.pixKey) return null; // salão ainda não configurou a chave
  const hold = Math.max(d.mode === 'mercadopago' ? 30 : 10, Number(d.holdMinutes) || 30);
  return { amount, mode: d.mode, hold, policy: d.policy || '' };
}

// ---------------------------------------------------------------------------
// 4. Confirmação
// ---------------------------------------------------------------------------
function stepData() {
  if (!S.svc || !S.time) return go('servico');
  const pro = proById(S.assigned);
  const dep = depositInfo();
  const saved = JSON.parse(localStorage.getItem('jz_client') || 'null') || {};
  stage().innerHTML = `<div class="bk-card step-in">
    <button class="back" data-goto="horario">${icon('chevL', 16)} Trocar horário</button>
    <div class="bk-h"><h2>Quase lá! Confira e confirme</h2></div>
    <div class="review">
      <div class="rv-when"><div class="cal-ic"><small>${MONTHS[parseYmd(S.date).getMonth()].slice(0, 3)}</small><b>${parseYmd(S.date).getDate()}</b></div><div><b>${fmtDate(S.date, { long: true })}</b><span>${S.time} às ${toHHMM(toMin(S.time) + (Number(S.svc.duration) || 30))} · ${fmtDuration(S.svc.duration)}</span></div></div>
      <div class="rv-row"><span class="ic-b">${icon('scissors', 18)}</span><div class="grow"><b>${esc(S.svc.name)}</b></div><b>${S.svc.priceFrom ? '<small>a partir de</small> ' : ''}${money(S.svc.price)}</b></div>
      <div class="rv-row">${proAvatar(pro, 36)}<div class="grow"><b>${esc(pro?.name || '')}</b><small>${esc(pro?.title || '')}</small></div></div>
      ${S.salon.address ? `<div class="rv-row"><span class="ic-b">${icon('map', 18)}</span><div class="grow"><small>${esc(S.salon.address)}</small></div></div>` : ''}
    </div>
    <h3 class="form-t">Seus dados</h3>
    <form id="f" class="stack" novalidate>
      <label class="field"><span>Nome e sobrenome</span><input name="name" autocomplete="name" required value="${esc(saved.name || '')}" placeholder="Como devemos te chamar?"></label>
      <label class="field"><span>WhatsApp</span><input name="phone" type="tel" inputmode="tel" autocomplete="tel" placeholder="(11) 99999-9999" required value="${esc(phoneFmt(saved.phone || ''))}"><small>A confirmação e o lembrete chegam por aqui.</small></label>
      <div class="grid2">
        <label class="field"><span>Aniversário <em>(opcional)</em></span><input name="birthday" type="date" value="${esc(saved.birthday || '')}"></label>
        <label class="field"><span>Observação <em>(opcional)</em></span><input name="notes" maxlength="500" placeholder="Algo que a profissional precise saber?"></label>
      </div>
      ${dep ? `<div class="dep-box">${icon('pix', 22)}<div><b>Sinal de ${money(dep.amount)} via Pix</b><span>Garante o seu horário e é descontado do valor final. Você paga na próxima tela e tem ${dep.hold} minutos.</span>${dep.policy ? `<small>${esc(dep.policy)}</small>` : ''}</div></div>` : ''}
      ${S.salon.bookingNotice ? `<div class="alert pink small">${icon('info')}<div>${esc(S.salon.bookingNotice)}</div></div>` : ''}
      <label class="check small"><input type="checkbox" name="consent" checked> Aceito receber mensagens no WhatsApp sobre meu agendamento.</label>
      <p class="err-text" id="err" role="alert"></p>
      <button class="btn btn-primary btn-lg btn-block" type="button" data-cta2>${dep ? 'Reservar e pagar sinal' : 'Confirmar agendamento'}</button>
    </form></div>`;
  const f = stage().querySelector('#f');
  maskPhoneInput(f.phone);
  stage().querySelectorAll('[data-goto]').forEach((b) => b.onclick = () => go(b.dataset.goto));
  stage().querySelector('[data-cta2]').onclick = (e) => busy(e.currentTarget, () => submit(f));
  f.onsubmit = (e) => { e.preventDefault(); submit(f); };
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
    if (e.code !== 'permission-denied') console.error(e); // horário disputado é esperado: só avisa a cliente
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
  const pro = proById(a.professionalId);
  stage().innerHTML = `<div class="bk-card done step-in">
    <div class="done-ic"><svg viewBox="0 0 52 52" aria-hidden="true"><circle cx="26" cy="26" r="24"/><path d="M15 27l7 7 15-16"/></svg></div>
    <h2 class="display">Horário ${a.status === 'confirmado' ? 'confirmado' : 'reservado'}!</h2>
    <p class="muted">${esc(firstName(a.clientName))}, te esperamos 💕</p>
    <div class="review mt">
      <div class="rv-when"><div class="cal-ic"><small>${MONTHS[parseYmd(a.date).getMonth()].slice(0, 3)}</small><b>${parseYmd(a.date).getDate()}</b></div><div><b>${fmtDate(a.date, { long: true })}</b><span>${a.start} às ${a.end}</span></div></div>
      <div class="rv-row"><span class="ic-b">${icon('scissors', 18)}</span><div class="grow"><b>${esc(a.serviceName)}</b></div></div>
      <div class="rv-row">${proAvatar(pro, 36)}<div class="grow"><b>${esc(a.professionalName)}</b></div></div>
      ${a.deposit?.status === 'pago' || a.depositPaid ? `<div class="rv-row"><span class="ic-b ok">${icon('pix', 18)}</span><div class="grow"><b>Sinal de ${money(a.deposit?.amount)} pago</b><small>descontado no dia</small></div></div>` : ''}
      ${S.salon.address ? `<div class="rv-row"><span class="ic-b">${icon('map', 18)}</span><div class="grow"><small>${esc(S.salon.address)}</small></div></div>` : ''}
    </div>
    ${a.notify && S.salon.wa?.enabled ? `<p class="small muted mt center">${icon('whatsapp', 14)} A confirmação vai chegar no seu WhatsApp ${esc(phoneFmt(a.clientPhone))}.</p>` : ''}
    ${(S.salon.anamnesis || []).length ? `<div class="intake-cta mt">${icon('clipboard', 20)}<div class="grow"><b>Primeira vez aqui?</b><span>Preencha sua ficha de saúde e beleza (1 minuto). A profissional já te recebe sabendo do que precisa.</span></div><button class="btn btn-soft btn-sm" id="intake">Preencher</button></div>` : ''}
    <div class="done-actions">
      <a class="btn btn-primary" href="${icsFor(a)}" download="agendamento.ics">${icon('calendar', 16)} Salvar na agenda do celular</a>
      ${S.salon.address ? `<a class="btn btn-ghost" target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(S.salon.address)}">${icon('nav', 16)} Como chegar</a>` : ''}
      <button class="btn btn-ghost" id="mine">Ver meus horários</button>
      <button class="btn btn-link" id="again">Agendar outro serviço</button>
    </div></div>`;
  stage().querySelector('#again').onclick = () => { S.result = null; S.svc = null; S.pro = null; S.time = null; S.date = null; go('servico'); };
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
      { op: 'set', path: 'finance', id: `ap_${a.id}_sinal`, data: { type: 'in', category: 'Sinal', description: `Sinal — ${a.serviceName} — ${a.clientName}`, amount: d.amount, date: today(), method: 'pix', status: 'pago', apptId: a.id, clientName: a.clientName, professionalId: a.professionalId, createdAt: now } },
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
