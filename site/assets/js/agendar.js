// Página pública de agendamento (sem login)
import { initData, friendlyError } from './data.js';
import { BRAND, DEFAULT_PLAN } from './config.js';
import { intro, confetti, stagger, ripple } from './fx.js';
import { resolvePlan } from './plans.js';
import { DEFAULT_SALON } from './defaults.js';
import { seedDemo } from './demo-seed.js';
import {
  esc, money, fmtDuration, today, addDays, parseYmd, DOW_SHORT, MONTHS, fmtDate, toMin, toHHMM, phoneKey, phoneValid, phoneFmt, maskPhoneInput, nameProblem, nameClean,
  sortBy, groupBy, firstName, waLink, DOW, registerSW, norm,
} from './util.js';
import { icon, toast, busy, confirmDialog, copyText, avatar } from './ui.js';
import { freeStarts, freeAt, lockCreateOps, lockIdsFor, roundDuration, hoursFor } from './schedule.js';
import { depositFor, pixPayload } from './pix.js';
import { qrSvg } from './qr.js';
import { anamnesisFields, bindAnamnesis, readAnamnesis } from './anamnese.js';
import { lightbox } from './lightbox.js';
import { multiUnit, unitsOf, proInUnit } from './units.js';


const S = { db: null, salon: DEFAULT_SALON, pros: [], services: [], step: 'servico', cart: [], picks: {}, chain: null, date: null, time: null, slots: {}, view: 'novo', result: null, plan: resolvePlan(null, DEFAULT_PLAN) };
const root = () => document.getElementById('app');
const PHONE_KEY = 'jz_last_phone';

function bookingUrl() { return BRAND.bookingUrl || location.href.split('#')[0]; }

const INTRO = intro({ name: BRAND.name || 'July Zanin', sub: BRAND.tagline, key: 'jz_intro_bk', art: !!BRAND.art });
async function boot() {
  const { db, auth, demo } = await initData();
  S.db = db; S.demo = demo;
  try { localStorage.removeItem('jz_client'); localStorage.removeItem(PHONE_KEY); } catch {} // não guarda dados da cliente no aparelho (pode ser compartilhado)
  if (demo && db.store.isEmpty()) seedDemo(db, auth);
  // só redesenha quando algo realmente mudou, e nunca no meio de um formulário (não apaga o que a cliente digitou)
  const sig = {};
  const changed = (k, v) => { const j = JSON.stringify(v); if (sig[k] === j) return false; sig[k] = j; return true; };
  let pending = false;
  const soft = () => {
    const typing = (S.view === 'novo' && (S.step === 'dados' || S.step === 'ok')) || ['ficha', 'espera', 'meus', 'vale'].includes(S.view);
    if (typing && document.getElementById('stage')?.children.length) { pending = true; return; }
    if (pending || true) { pending = false; clearTimeout(soft.t); soft.t = setTimeout(render, 30); }
  };
  db.watchDoc('settings', 'plan', (d) => { S.plan = resolvePlan(d, DEFAULT_PLAN); soft(); }, () => {});
  db.watchDoc('settings', 'salon', (d) => { const v = { ...DEFAULT_SALON, ...(d || {}) }; if (!changed('salon', v)) return; S.salon = v; document.title = `Agendar — ${S.salon.name}`; soft(); });
  db.watch('professionals', {}, (l) => { const v = l.filter((p) => p.active !== false && p.bookable !== false); if (!changed('pros', v)) return; S.pros = v; soft(); });
  db.watch('services', {}, (l) => { const v = l.filter((s) => s.active !== false && s.online !== false); if (!changed('svcs', v)) return; S.services = v; soft(); });
  db.watch('gallery', {}, (l) => { if (!changed('gal', l.map((g) => g.id))) return; S.gallery = sortBy(l, '-order'); soft(); }, () => {});
  // links prontos (Instagram, WhatsApp): ?p=profissional e/ou ?s=serviço já chegam escolhidos
  { const q = new URLSearchParams(location.search); S.link = { p: q.get('p') || '', s: q.get('s') || '' }; }
  if (location.hash === '#meus' || location.hash.startsWith('#h=')) S.view = 'meus';
  if (location.hash === '#ficha') S.view = 'ficha';
  if (location.hash.startsWith('#vale')) S.view = 'vale';
  window.addEventListener('hashchange', () => { const h = location.hash; if (h.startsWith('#vale')) { S.view = 'vale'; render(); } else if (h === '#ficha' || h === '#meus') { S.view = h.slice(1); render(); } else if (h.startsWith('#h=')) { S.view = 'meus'; render(); } });
}

// ---------------------------------------------------------------------------
function prosFor(svc) { return sortBy(S.pros.filter((p) => (svc?.professionalIds || []).includes(p.id) && proInUnit(p, S.unit)), 'order', 'name'); }
const unitsOn = () => multiUnit(S.salon, (m) => S.plan.has(m));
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
// ---------------------------------------------------------------------------
// Carrinho: a cliente pode marcar vários serviços; horários saem em sequência.
// ---------------------------------------------------------------------------
const cart = () => S.cart.map((id) => S.services.find((s) => s.id === id)).filter(Boolean);
const cartDur = () => cart().reduce((t, s) => t + (Number(s.duration) || 30), 0);
const cartPrice = () => cart().reduce((t, s) => t + (Number(s.price) || 0), 0);
const cartFrom = () => cart().some((s) => s.priceFrom);
const cartLabel = () => cart().map((s) => s.name).join(' + ');
function resetWhen() { S.date = null; S.time = null; S.chain = null; }
function setCart(ids) { S.cart = ids; for (const k of Object.keys(S.picks)) if (!ids.includes(k)) delete S.picks[k]; resetWhen(); }

/** Encadeia os serviços a partir de "start": cada um começa quando o anterior termina. */
function chainAt(map, date, start) {
  const step = (S.salon && Number(S.salon.minAdvanceMin)) || 0;
  let cur = toMin(start); const out = []; const used = {};
  for (const svc of cart()) {
    const pick = S.picks[svc.id] || 'any';
    let cands = pick === 'any' ? prosFor(svc) : [proById(pick)].filter(Boolean);
    const prev = out[out.length - 1]?.proId;
    // mantém a mesma profissional quando dá (cliente não troca de cadeira à toa); senão, a com menos horários ocupados
    cands = cands.slice().sort((a, b) => (b.id === prev) - (a.id === prev) || ((map[`${a.id}|${date}`]?.size || 0) + (used[a.id] || 0)) - ((map[`${b.id}|${date}`]?.size || 0) + (used[b.id] || 0)));
    const t = toHHMM(cur); const dur = Number(svc.duration) || 30;
    const p = cands.find((pr) => freeAt({ pro: pr, date, start: t, duration: dur, busy: map[`${pr.id}|${date}`] || new Set(), salon: S.salon, minAdvanceMin: step }));
    if (!p) return null;
    out.push({ svc, proId: p.id, start: t, end: toHHMM(cur + dur), duration: dur });
    used[p.id] = (used[p.id] || 0) + dur / 15;
    cur += roundDuration(dur);
  }
  return out;
}
function availability(map, date) {
  const step = Number(S.salon.bookingStep) || 30;
  const first = cart()[0]; if (!first) return new Map();
  const pick = S.picks[first.id] || 'any';
  const pros = pick === 'any' ? prosFor(first) : [proById(pick)].filter(Boolean);
  const starts = new Set();
  for (const p of pros) for (const t of freeStarts({ pro: p, date, duration: first.duration, busy: map[`${p.id}|${date}`] || new Set(), salon: S.salon, step, minAdvanceMin: Number(S.salon.minAdvanceMin) || 0 })) starts.add(t);
  const out = new Map();
  for (const t of [...starts].sort()) { const c = cart().length === 1 && pick !== 'any' ? [{ svc: first, proId: pick, start: t, end: toHHMM(toMin(t) + Number(first.duration || 30)), duration: Number(first.duration) || 30 }] : chainAt(map, date, t); if (c) out.set(t, c); }
  return out;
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
  INTRO.done();
  const s = S.salon;
  const ig = (s.instagram || '').replace('@', '');
  const hrs = S.pros.length ? todayHours() : null;
  const flow = S.view === 'novo' && s.publicBookingOn !== false && S.plan.has('online') && S.step !== 'ok';
  document.body.classList.toggle('has-bar', flow && S.cart.length > 0);
  root().innerHTML = `
    <div class="bk-top"><div class="in">
      <a class="mini" href="#" data-home>${s.logo ? `<span class="mini-logo"><img src="${esc(s.logo)}" alt=""></span>` : BRAND.art ? `<img class="mini-sym" src="${BRAND.art.symbol}" alt="">` : `<span class="mini-logo">${esc(initials(s.name || BRAND.name))}</span>`}<b>${esc(s.name || BRAND.name)}</b></a>
      <button class="pill ${S.view === 'meus' ? 'on' : ''}" data-view="${S.view === 'meus' ? 'novo' : 'meus'}">${S.view === 'meus' ? `${icon('plus', 15)} Agendar` : `${icon('calendar', 15)} Meus horários`}</button>
    </div></div>
    <header class="bk-hero ${S.view !== 'novo' || S.step !== 'servico' ? 'compact' : ''} ${!s.logo && BRAND.art ? 'has-art' : ''}">
      <div class="hero-bg" aria-hidden="true"><i></i><i></i><i></i></div>
      <div class="hero-in">
        ${!s.logo && BRAND.art ? `<img class="hero-logo" src="${BRAND.art.logo}" alt="">` : `<div class="brand-mark">${s.logo ? `<img src="${esc(s.logo)}" alt="">` : esc(initials(s.name || BRAND.name))}</div>`}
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
  if (S.view === 'vale') return renderGift();
  if (s.publicBookingOn === false || !S.plan.has('online')) {
    stage().innerHTML = `<div class="bk-card closed">${icon('calendar', 34)}<h2 class="mt-s">Agendamento online pausado</h2><p class="muted mt-s">Fale com a gente pelo WhatsApp para marcar seu horário.</p>${s.phone ? `<a class="btn btn-wa mt" href="${waLink(s.phone, 'Olá! Gostaria de agendar um horário.')}" target="_blank">${icon('whatsapp', 16)} Chamar no WhatsApp</a>` : ''}</div>`;
    return;
  }
  applyLink();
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
  const items = cart(); const n = items.length;
  const dep = n ? depositInfo() : null;
  const cta = S.step === 'servico' && n ? { label: 'Continuar', act: () => go('profissional') }
    : S.step === 'profissional' && n && items.every((s) => S.picks[s.id]) ? { label: 'Ver horários', act: () => go('horario') }
    : S.step === 'horario' && S.time ? { label: 'Continuar', act: () => go('dados') }
    : S.step === 'dados' ? { label: dep ? 'Reservar e pagar sinal' : 'Confirmar agendamento', act: 'submit' } : null;
  const end = S.chain ? S.chain[S.chain.length - 1].end : '';
  const when = S.date && S.time ? `${fmtDate(S.date, { long: true })} · ${S.time}${end ? `–${end}` : ''}` : '';
  const proLine = (svc) => { const c = S.chain?.find((x) => x.svc.id === svc.id); const id = c?.proId || (S.picks[svc.id] !== 'any' ? S.picks[svc.id] : null); return id ? proById(id)?.name : S.picks[svc.id] === 'any' ? 'Qualquer profissional' : ''; };
  if (side) {
    side.innerHTML = `<div class="side-card">
      <div class="side-h">Seu agendamento</div>
      ${n ? items.map((svc) => `<div class="side-row"><span class="ic-b">${icon('scissors', 18)}</span><div class="grow"><b>${esc(svc.name)}</b><small>${fmtDuration(svc.duration)}${proLine(svc) ? ` · ${esc(proLine(svc))}` : ''}${S.chain ? ` · ${S.chain.find((x) => x.svc.id === svc.id)?.start || ''}` : ''}</small></div><b class="nowrap">${svc.priceFrom ? '<small>a partir de</small> ' : ''}${money(svc.price)}</b>${S.step === 'servico' ? `<button class="icon-btn sm" data-rm="${svc.id}" aria-label="Tirar ${esc(svc.name)}">${icon('x', 15)}</button>` : ''}</div>`).join('') : `<p class="side-empty">Escolha um ou mais serviços para começar.</p>`}
      ${when ? `<div class="side-row"><span class="ic-b">${icon('calendar', 18)}</span><div class="grow"><b>${esc(when)}</b></div></div>` : ''}
      ${n ? `<div class="side-total"><span>Total${n > 1 ? ` · ${fmtDuration(cartDur())}` : ''}</span><b>${cartFrom() ? 'a partir de ' : ''}${money(cartPrice())}</b></div>${dep ? `<div class="side-dep">${icon('pix', 14)} Sinal de ${money(dep.amount)} para garantir o horário</div>` : ''}` : ''}
      ${cta ? `<button class="btn btn-primary btn-lg btn-block" data-cta>${cta.label}</button>` : ''}
    </div>
    ${S.salon.cancelMinHours ? `<p class="side-note">${icon('info', 13)} Cancelamento grátis até ${S.salon.cancelMinHours}h antes, pelo próprio link.</p>` : ''}`;
  }
  if (bar) {
    bar.innerHTML = n ? `<div class="in"><div class="grow"><b class="ellipsis">${n > 1 ? `${n} serviços` : esc(items[0].name)}</b><small class="ellipsis">${when ? esc(when) : `${fmtDuration(cartDur())} · ${cartFrom() ? 'a partir de ' : ''}${money(cartPrice())}`}</small></div>${cta ? `<button class="btn btn-primary btn-lg" data-cta>${cta.label}</button>` : `<b class="nowrap">${money(cartPrice())}</b>`}</div>` : '';
    document.body.classList.toggle('has-bar', !!n);
  }
  document.querySelectorAll('[data-cta]').forEach((b) => b.onclick = (e) => {
    if (cta.act === 'submit') { const f = document.getElementById('f'); if (f) busy(e.currentTarget, () => submit(f)); }
    else cta.act();
  });
  side?.querySelectorAll('[data-rm]').forEach((b) => b.onclick = () => { setCart(S.cart.filter((x) => x !== b.dataset.rm)); render(); });
}

const stage = () => document.getElementById('stage');
function go(step) {
  if (step !== 'servico' && !S.cart.length) step = 'servico';
  // veio pelo link da profissional e ela faz tudo que foi escolhido: pula para os horários
  if (step === 'profissional' && S.step === 'servico' && S.link?.pro && cart().every((x) => S.picks[x.id] === S.link.pro.id)) step = 'horario';
  S.step = step; render();
  const top = document.querySelector('.bk-main'); const y = top ? top.getBoundingClientRect().top + window.scrollY - 70 : 0;
  window.scrollTo({ top: Math.max(0, Math.min(window.scrollY, y)), behavior: 'smooth' });
}

// ---------------------------------------------------------------------------
// 1. Serviços (pode escolher vários)
// ---------------------------------------------------------------------------
function applyLink() {
  const L = S.link; if (!L || L.done || !S.services.length || !S.pros.length) return;
  L.done = true;
  const pro = L.p && proById(L.p); const svc = L.s && S.services.find((x) => x.id === L.s);
  L.pro = pro || null;
  if (svc && prosFor(svc).length) {
    S.cart = [svc.id];
    if (pro && (svc.professionalIds || []).includes(pro.id)) { S.picks[svc.id] = pro.id; S.step = 'horario'; } else S.step = 'profissional';
  }
}
const galleryFor = (proIds) => S.plan.has('galeria') ? (S.gallery || []).filter((g) => !proIds || proIds.includes(g.professionalId)).map((g) => ({ ...g, proName: firstName(proById(g.professionalId)?.name || '') })).filter((g) => g.proName) : [];
function galleryStrip(list, title) {
  if (!list.length) return '';
  return `<section class="gal-strip"><div class="gal-h"><h3>${icon('image', 17)} ${esc(title)}</h3><span>${list.length} foto${list.length > 1 ? 's' : ''}</span></div>
    <div class="gal-row">${list.slice(0, 24).map((g, i) => `<button class="gal-th" data-gi="${i}" aria-label="Ver foto${g.caption ? `: ${esc(g.caption)}` : ''}"><img src="${g.thumb}" alt="" loading="lazy"><span>${esc(g.proName)}</span></button>`).join('')}</div></section>`;
}
function bindGallery(list) { stage().querySelectorAll('[data-gi]').forEach((b) => b.onclick = () => lightbox(list.slice(0, 24), Number(b.dataset.gi), S.db)); }
function stepUnit() {
  const us = unitsOf(S.salon).filter((u) => S.pros.some((p) => proInUnit(p, u.id)));
  stage().innerHTML = `<div class="bk-card step-in"><div class="bk-h"><h2>Em qual unidade?</h2><p>Escolha onde você quer ser atendida.</p></div>
    <div class="unit-list">${us.map((u) => `<button class="opt unit-opt" data-unit="${u.id}">${icon('map', 22)}<div class="grow"><b>${esc(u.name)}</b>${u.address ? `<span>${esc(u.address)}</span>` : ''}</div>${icon('chevR', 18)}</button>`).join('')}</div></div>`;
  stage().querySelectorAll('[data-unit]').forEach((b) => b.onclick = () => { S.unit = b.dataset.unit; setCart([]); render(); window.scrollTo({ top: 0, behavior: 'smooth' }); });
}
function stepService() {
  if (unitsOn() && !S.unit) { if (S.link?.pro?.unitId) S.unit = S.link.pro.unitId; else return stepUnit(); }
  const unit = unitsOn() ? unitsOf(S.salon).find((u) => u.id === S.unit) : null;
  const lp = S.link?.pro && S.cart.length === 0 ? S.link.pro : null;
  const svcs = S.services.filter((s) => prosFor(s).length && (!lp || (s.professionalIds || []).includes(lp.id)));
  const groups = [...groupBy(sortBy(svcs, 'category', 'order', 'name'), (s) => s.category || 'Serviços')];
  stage().innerHTML = `<div class="bk-card step-in">
    <div class="bk-h"><h2>Quais serviços você quer?</h2><p>Toque para escolher. Pode marcar mais de um, que a gente organiza os horários em sequência.</p></div>
    ${unit ? `<div class="link-pro">${icon('map', 22)}<div class="grow"><b>Unidade ${esc(unit.name)}</b>${unit.address ? `<small>${esc(unit.address)}</small>` : ''}</div><button class="link-btn" id="unit-chg">Trocar</button></div>` : ''}
    ${lp ? `<div class="link-pro">${proAvatar(lp, 40)}<div class="grow"><b>Agendando com ${esc(firstName(lp.name))}</b><small>${esc(lp.title || '')}</small></div><button class="link-btn" id="lp-all">Ver todas</button></div>` : ''}
    ${giftSellOn() ? `<button class="gift-banner" id="gift-go">${icon('gift', 20)}<span><b>Vale-presente</b><small>Presenteie quem você ama com um momento de beleza</small></span>${icon('chevR', 16)}</button>` : ''}
    ${svcs.length > 6 ? `<div class="search">${icon('search', 18)}<input id="q" type="search" placeholder="Buscar serviço" autocomplete="off" aria-label="Buscar serviço"></div>` : ''}
    ${groups.length > 1 ? `<div class="cats" id="cats">${groups.map(([cat], i) => `<button data-cat="${i}" class="${i === 0 ? 'on' : ''}">${esc(cat)}</button>`).join('')}</div>` : ''}
    <div id="svc-list">${svcs.length ? groups.map(([cat, list], i) => `<section class="svc-sec" id="cat-${i}"><h3 class="cat-title">${esc(cat)}<span>${list.length}</span></h3>${list.map((s) => { const on = S.cart.includes(s.id); return `<button class="svc ${on ? 'sel' : ''}" data-svc="${s.id}" aria-pressed="${on}" data-name="${esc(norm(s.name + ' ' + (s.category || '')))}">
      <div class="grow"><b>${esc(s.name)}</b>${s.description ? `<p>${esc(s.description)}</p>` : ''}<span class="meta"><span>${icon('clock', 13)} ${fmtDuration(s.duration)}</span>${depositInfo([s]) ? `<span>${icon('pix', 13)} sinal ${money(depositInfo([s]).amount)}</span>` : ''}${needsIntake([s]) ? `<span>${icon('clipboard', 13)} pede ficha</span>` : ''}</span></div>
      <div class="price">${s.priceFrom ? '<small>a partir de</small>' : ''}${money(s.price)}</div><span class="add" aria-hidden="true">${icon(on ? 'check' : 'plus', 18)}</span></button>`; }).join('')}</section>`).join('') : '<p class="muted center">Nenhum serviço disponível online no momento.</p>'}
      <p class="muted center hidden" id="none">Nenhum serviço encontrado.</p></div></div>
    ${galleryStrip(galleryFor(lp ? [lp.id] : null), lp ? `Trabalhos de ${firstName(lp.name)}` : 'Nossos trabalhos')}`;
  bindGallery(galleryFor(lp ? [lp.id] : null));
  stage().querySelector('#lp-all')?.addEventListener('click', () => { S.link.pro = null; stepService(); });
  stage().querySelector('#unit-chg')?.addEventListener('click', () => { S.unit = null; setCart([]); render(); });
  if (!S._fxSvc) { S._fxSvc = true; stagger(stage(), '.svc', { step: 28, max: 16 }); }
  stage().querySelector('#gift-go')?.addEventListener('click', () => { history.replaceState(null, '', '#vale'); S.view = 'vale'; render(); window.scrollTo({ top: 0, behavior: 'smooth' }); });
  stage().querySelectorAll('[data-svc]').forEach((b) => b.onclick = (ev) => {
    ripple(b, ev); b.classList.remove('pop'); void b.offsetWidth; b.classList.add('pop');
    const id = b.dataset.svc; const on = !S.cart.includes(id);
    setCart(on ? [...S.cart, id] : S.cart.filter((x) => x !== id));
    if (on && lp) S.picks[id] = lp.id;
    b.classList.toggle('sel', on); b.setAttribute('aria-pressed', on); b.querySelector('.add').innerHTML = icon(on ? 'check' : 'plus', 18);
    drawSide();
    const bar = document.getElementById('bar'); if (bar && on) { bar.classList.remove('pulse'); void bar.offsetWidth; bar.classList.add('pulse'); }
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
// 2. Profissional (sempre aparece). Vários serviços: a mesma para tudo ou uma por serviço.
// ---------------------------------------------------------------------------
async function stepPro() {
  const items = cart();
  if (items.length === 1) return stepProSingle(items[0]);
  const common = S.pros.filter((p) => items.every((s) => (s.professionalIds || []).includes(p.id)));
  const allAny = items.every((s) => S.picks[s.id] === 'any');
  const same = common.find((p) => items.every((s) => S.picks[s.id] === p.id));
  stage().innerHTML = `<div class="bk-card step-in">
    <button class="back" data-goto="servico">${icon('chevL', 16)} Trocar serviços</button>
    <div class="bk-h"><h2>Com quem você quer ser atendida?</h2><p>${items.length} serviços · ${fmtDuration(cartDur())}</p></div>
    ${common.length ? `<div class="label mb">Uma profissional para tudo</div><div class="pros pros-sm">${common.map((p) => `<button class="pro ${same?.id === p.id ? 'sel' : ''}" data-all="${p.id}">${proAvatar(p, 52)}<b>${esc(firstName(p.name))}</b><small>${esc(p.title || '')}</small></button>`).join('')}</div>` : ''}
    <button class="opt any-all ${allAny ? 'sel' : ''}" data-all="any">${proAvatar(null, 36)}<div class="grow"><b>Tanto faz, quero o primeiro horário</b><span>A gente escolhe quem estiver livre em sequência</span></div>${allAny ? icon('check', 18) : ''}</button>
    <div class="label mt mb">Ou escolha por serviço</div>
    <div class="per-svc">${items.map((s) => `<div class="ps-row"><div class="ps-h"><b>${esc(s.name)}</b><small>${fmtDuration(s.duration)}</small></div><div class="ps-chips">
      <button class="chip ${S.picks[s.id] === 'any' ? 'on' : ''}" data-ps="${s.id}" data-p="any">Qualquer</button>
      ${prosFor(s).map((p) => `<button class="chip ${S.picks[s.id] === p.id ? 'on' : ''}" data-ps="${s.id}" data-p="${p.id}"><span class="dot" style="--c:${p.color || '#E07A9B'}"></span>${esc(firstName(p.name))}</button>`).join('')}</div></div>`).join('')}</div></div>`;
  stage().querySelectorAll('[data-goto]').forEach((b) => b.onclick = () => go(b.dataset.goto));
  stage().querySelectorAll('[data-all]').forEach((b) => b.onclick = () => { for (const s of items) S.picks[s.id] = b.dataset.all; resetWhen(); setTimeout(() => go('horario'), 120); });
  stage().querySelectorAll('[data-ps]').forEach((b) => b.onclick = () => { S.picks[b.dataset.ps] = b.dataset.p; resetWhen(); stepPro(); drawSide(); });
}
async function stepProSingle(svc) {
  const pros = prosFor(svc);
  const any = S.salon.allowAnyPro !== false && pros.length > 1;
  const cur = S.picks[svc.id];
  stage().innerHTML = `<div class="bk-card step-in">
    <button class="back" data-goto="servico">${icon('chevL', 16)} Trocar serviço</button>
    <div class="bk-h"><h2>Com quem você quer agendar?</h2><p>${esc(svc.name)} · ${fmtDuration(svc.duration)}</p></div>
    <div class="pros">
      ${any ? `<button class="pro any-card ${cur === 'any' ? 'sel' : ''}" data-pro="any">${proAvatar(null, 64)}<b>Qualquer profissional</b><small>Mais horários disponíveis</small><span class="next" data-next="any"><span class="sk"></span></span></button>` : ''}
      ${pros.map((p) => `<button class="pro ${cur === p.id ? 'sel' : ''}" data-pro="${p.id}">${proAvatar(p, 64)}<b>${esc(p.name)}</b><small>${esc(p.title || '')}</small>${galleryFor([p.id]).length ? `<em class="pro-gal">${icon('image', 12)} ${galleryFor([p.id]).length} trabalhos</em>` : ''}<span class="next" data-next="${p.id}"><span class="sk"></span></span></button>`).join('')}
    </div></div>
    ${galleryStrip(galleryFor(pros.map((p) => p.id)), 'Trabalhos de quem faz este serviço')}`;
  bindGallery(galleryFor(pros.map((p) => p.id)));
  stage().querySelectorAll('[data-goto]').forEach((b) => b.onclick = () => go(b.dataset.goto));
  stage().querySelectorAll('[data-pro]').forEach((b) => b.onclick = () => {
    if (S.picks[svc.id] !== b.dataset.pro) resetWhen();
    S.picks[svc.id] = b.dataset.pro; b.classList.add('sel');
    setTimeout(() => go('horario'), 140);
  });
  const days = windowDays();
  try {
    const map = await loadSlots(days[0], days[days.length - 1]);
    if (S.step !== 'profissional') return;
    const first = (ids) => { for (const d of days) { let best = null; for (const id of ids) { const p = proById(id); const t = freeStarts({ pro: p, date: d, duration: svc.duration, busy: map[`${id}|${d}`] || new Set(), salon: S.salon, step: Number(S.salon.bookingStep) || 30, minAdvanceMin: Number(S.salon.minAdvanceMin) || 0 })[0]; if (t && (!best || t < best)) best = t; } if (best) return { d, t: best }; } return null; };
    const label = (r) => r ? `${icon('clock', 12)} ${r.d === today() ? 'Hoje' : r.d === addDays(today(), 1) ? 'Amanhã' : `${DOW_SHORT[parseYmd(r.d).getDay()]} ${parseYmd(r.d).getDate()}`}, ${r.t}` : 'Sem horários';
    stage().querySelectorAll('[data-next]').forEach((el) => { const id = el.dataset.next; const r = first(id === 'any' ? pros.map((p) => p.id) : [id]); el.innerHTML = label(r); el.classList.toggle('none', !r); });
  } catch { stage().querySelectorAll('[data-next]').forEach((el) => el.remove()); }
}

// ---------------------------------------------------------------------------
// 3. Dia e horário
// ---------------------------------------------------------------------------
async function stepTime() {
  const items = cart();
  if (!items.every((s) => S.picks[s.id])) return go('profissional');
  const ids = [...new Set(items.map((s) => S.picks[s.id]))];
  const pro = ids.length === 1 && ids[0] !== 'any' ? proById(ids[0]) : null;
  stage().innerHTML = `<div class="bk-card step-in">
    <button class="back" data-goto="profissional">${icon('chevL', 16)} Trocar profissional</button>
    <div class="bk-h with-av">${proAvatar(pro, 46)}<div><h2>Escolha o dia e o horário</h2><p>${esc(cartLabel())}${pro ? ` com ${esc(pro.name)}` : ''}${items.length > 1 ? ` · ${fmtDuration(cartDur())} no total` : ''}</p></div></div>
    <div id="days"><div class="sk-days">${'<span class="sk"></span>'.repeat(7)}</div></div>
    <div id="times"><div class="sk-times">${'<span class="sk"></span>'.repeat(8)}</div></div></div>`;
  stage().querySelectorAll('[data-goto]').forEach((b) => b.onclick = () => go(b.dataset.goto));
  const days = windowDays();
  let map;
  try { map = await loadSlots(days[0], days[days.length - 1]); }
  catch (e) { stage().querySelector('#days').innerHTML = `<div class="alert err">${icon('alert')} Não foi possível carregar os horários. ${esc(friendlyError(e))}</div>`; stage().querySelector('#times').innerHTML = ''; return; }
  if (S.step !== 'horario') return;
  const avail = {}; const av = (d) => (avail[d] ||= availability(map, d));
  const firstDay = days.find((d) => av(d).size);
  if (!S.date || !av(S.date)?.size) S.date = firstDay || days[0];
  const drawDays = () => {
    const m = parseYmd(S.date);
    stage().querySelector('#days').innerHTML = `
      ${firstDay && !S.time ? `<button class="quick" data-quick>${icon('sparkle', 16)} <span>Primeiro horário livre: <b>${firstDay === today() ? 'hoje' : firstDay === addDays(today(), 1) ? 'amanhã' : fmtDate(firstDay, { short: true })} às ${[...av(firstDay).keys()][0]}</b></span></button>` : ''}
      <div class="cal-h"><b>${MONTHS[m.getMonth()]} ${m.getFullYear()}</b><div><button class="icon-btn sm" data-scroll="-1" aria-label="Dias anteriores">${icon('chevL')}</button><button class="icon-btn sm" data-scroll="1" aria-label="Próximos dias">${icon('chevR')}</button></div></div>
      <div class="days" id="days-strip">${days.map((d) => { const n = av(d).size; const dt = parseYmd(d); return `<button class="day ${d === S.date ? 'on' : ''} ${n ? '' : 'off'}" data-day="${d}" ${n ? '' : 'disabled'} aria-label="${fmtDate(d, { long: true })}${n ? '' : ', sem horários'}"><small>${d === today() ? 'Hoje' : DOW_SHORT[dt.getDay()]}</small><b>${dt.getDate()}</b><i class="${n ? (n > 6 ? 'hi' : 'lo') : ''}"></i></button>`; }).join('')}</div>`;
    stage().querySelectorAll('[data-day]').forEach((b) => b.onclick = () => { S.date = b.dataset.day; S.time = null; S.chain = null; drawDays(); drawTimes(); drawSide(); });
    stage().querySelectorAll('[data-scroll]').forEach((b) => b.onclick = () => { const st = stage().querySelector('#days-strip'); st.scrollBy({ left: Number(b.dataset.scroll) * st.clientWidth * 0.85, behavior: 'smooth' }); });
    stage().querySelector('[data-quick]')?.addEventListener('click', () => { S.date = firstDay; drawDays(); drawTimes(); pick([...av(firstDay).keys()][0]); });
    const on = stage().querySelector('.day.on'); if (on) on.scrollIntoView({ block: 'nearest', inline: 'center' });
  };
  const pick = (t) => {
    S.time = t; S.chain = av(S.date).get(t) || null;
    stage().querySelectorAll('[data-t]').forEach((b) => b.classList.toggle('on', b.dataset.t === t));
    const plan = stage().querySelector('#chain');
    if (plan) plan.innerHTML = S.chain && S.chain.length > 1 ? `<div class="chain">${S.chain.map((c) => `<div><b>${c.start}–${c.end}</b> ${esc(c.svc.name)} <small>com ${esc(firstName(proById(c.proId)?.name || ''))}</small></div>`).join('')}</div>` : '';
    drawSide();
    if (window.innerWidth < 960) document.getElementById('bar')?.classList.add('pulse');
  };
  const drawTimes = () => {
    const a = av(S.date);
    const box = stage().querySelector('#times');
    const wl = !S.plan.has('espera') ? '' : `<div class="wl-cta"><div class="wl-ic">${icon('hourglass', 18)}</div><div class="grow"><b>Não achou um horário bom?</b><span>Entre na lista de espera e avisamos no WhatsApp quando abrir uma vaga.</span></div><button class="btn btn-soft btn-sm" data-wl>Avise-me</button></div>`;
    const bindWl = () => box.querySelector('[data-wl]')?.addEventListener('click', () => { S.view = 'espera'; render(); window.scrollTo({ top: 0, behavior: 'smooth' }); });
    if (!a?.size) { box.innerHTML = `<div class="empty-day">${icon('calendar', 26)}<p>Sem horários livres neste dia${items.length > 1 ? ' para todos os serviços em sequência' : ''}.</p></div>${wl}`; bindWl(); return; }
    const parts = [['Manhã', 'sun', (t) => toMin(t) < 720], ['Tarde', 'sunset', (t) => toMin(t) >= 720 && toMin(t) < 1080], ['Noite', 'moon', (t) => toMin(t) >= 1080]];
    const times = [...a.keys()];
    box.innerHTML = `<div class="day-l">${fmtDate(S.date, { long: true })} · ${times.length} horário(s)${items.length > 1 ? ' de início' : ''}</div>` + parts.map(([l, ic, f]) => { const ts = times.filter(f); return ts.length ? `<div class="period">${icon(ic, 15)} ${l}</div><div class="times">${ts.map((t) => `<button data-t="${t}" class="${t === S.time ? 'on' : ''}">${t}</button>`).join('')}</div>` : ''; }).join('') + '<div id="chain"></div>' + wl;
    bindWl();
    { const k = `${S.date}|${JSON.stringify(S.picks || {})}`; if (S._fxT !== k) { S._fxT = k; stagger(box, '.times button', { step: 18, max: 20 }); } }
    box.querySelectorAll('[data-t]').forEach((b) => b.onclick = (ev) => { ripple(b, ev); pick(b.dataset.t); });
    if (S.time && a.has(S.time)) pick(S.time);
  };
  drawDays(); drawTimes();
}

/** Sinal do carrinho: soma do sinal de cada serviço que cobra. */
function depositInfo(items = cart()) {
  if (!S.plan.has('pix')) return null;
  const d = S.salon.deposit || {};
  if (d.mode === 'manual' && !d.pixKey) return null; // salão ainda não configurou a chave
  const per = items.map((s) => ({ s, amount: depositFor(S.salon, s) })).filter((x) => x.amount != null);
  if (!per.length) return null;
  const hold = Math.max(d.mode === 'mercadopago' ? 30 : 10, Number(d.holdMinutes) || 30);
  return { amount: Math.round(per.reduce((t, x) => t + x.amount, 0) * 100) / 100, per: Object.fromEntries(per.map((x) => [x.s.id, x.amount])), mode: d.mode, hold, policy: d.policy || '' };
}
/** Ficha pedida pelos serviços escolhidos (perguntas do salão; o serviço pode limitar a algumas). */
function needsIntake(items = cart()) {
  const all = S.salon.anamnesis || [];
  if (!all.length) return null;
  const want = items.filter((s) => s.intake);
  if (!want.length) return null;
  const ids = new Set(); let every = false;
  for (const s of want) { if (!(s.intakeFields || []).length) every = true; else s.intakeFields.forEach((x) => ids.add(x)); }
  return every ? all : all.filter((q) => ids.has(q.id));
}

// ---------------------------------------------------------------------------
// 4. Confirmação: WhatsApp primeiro; se já é cliente, só mostra "Olá, Ana B." (nada de dados de terceiros)
// ---------------------------------------------------------------------------
function stepData() {
  if (!S.cart.length || !S.time || !S.chain) return go(S.cart.length ? 'horario' : 'servico');
  const dep = depositInfo();
  const end = S.chain[S.chain.length - 1].end;
  stage().innerHTML = `<div class="bk-card step-in">
    <button class="back" data-goto="horario">${icon('chevL', 16)} Trocar horário</button>
    <div class="bk-h"><h2>Quase lá! Confira e confirme</h2></div>
    <div class="review">
      <div class="rv-when"><div class="cal-ic"><small>${MONTHS[parseYmd(S.date).getMonth()].slice(0, 3)}</small><b>${parseYmd(S.date).getDate()}</b></div><div><b>${fmtDate(S.date, { long: true })}</b><span>${S.time} às ${end} · ${fmtDuration(cartDur())}</span></div></div>
      ${S.chain.map((c) => `<div class="rv-row">${proAvatar(proById(c.proId), 36)}<div class="grow"><b>${esc(c.svc.name)}</b><small>${S.chain.length > 1 ? `${c.start}–${c.end} · ` : ''}com ${esc(proById(c.proId)?.name || '')}</small></div><b>${c.svc.priceFrom ? '<small>a partir de</small> ' : ''}${money(c.svc.price)}</b></div>`).join('')}
      ${S.chain.length > 1 ? `<div class="rv-row"><div class="grow"><b>Total</b></div><b>${cartFrom() ? '<small>a partir de</small> ' : ''}${money(cartPrice())}</b></div>` : ''}
      ${S.salon.address ? `<div class="rv-row"><span class="ic-b">${icon('map', 18)}</span><div class="grow"><small>${esc(S.salon.address)}</small></div></div>` : ''}
    </div>
    <h3 class="form-t">Seus dados</h3>
    <form id="f" class="stack" novalidate autocomplete="off">
      <label class="field"><span>Seu WhatsApp</span><input name="phone" type="tel" inputmode="tel" autocomplete="off" placeholder="(11) 99999-9999" required><small>Se você já é cliente, a gente te reconhece pelo número.</small></label>
      <div id="who"></div>
      <div id="more" hidden>
        <label class="field"><span>Nome e sobrenome</span><input name="name" autocomplete="off" required placeholder="Como devemos te chamar?" maxlength="60"></label>
        <div class="grid2">
          <label class="field"><span>Aniversário <em>(opcional)</em></span><input name="birthday" type="date" autocomplete="off"></label>
          <label class="field"><span>Observação <em>(opcional)</em></span><input name="notes" maxlength="500" placeholder="Algo que a profissional precise saber?" autocomplete="off"></label>
        </div>
      </div>
      <div id="intake"></div>
      ${dep ? `<div class="dep-box">${icon('pix', 22)}<div><b>Sinal de ${money(dep.amount)} via Pix</b><span>Garante o seu horário e é descontado do valor final. Você paga na próxima tela e tem ${dep.hold} minutos.${dep.mode === 'manual' ? ' O horário é confirmado assim que o salão conferir o pagamento.' : ''}</span>${dep.policy ? `<small>${esc(dep.policy)}</small>` : ''}</div></div>` : ''}
      ${S.salon.bookingNotice ? `<div class="alert pink small">${icon('info')}<div>${esc(S.salon.bookingNotice)}</div></div>` : ''}
      <label class="check small"><input type="checkbox" name="consent" checked> Aceito receber mensagens no WhatsApp sobre meu agendamento.</label>
      <p class="err-text" id="err" role="alert"></p>
      <button class="btn btn-primary btn-lg btn-block" type="button" data-cta2>${dep ? 'Reservar e pagar sinal' : 'Confirmar agendamento'}</button>
    </form></div>`;
  const f = stage().querySelector('#f');
  S.known = null;
  maskPhoneInput(f.phone);
  const more = stage().querySelector('#more'); const who = stage().querySelector('#who');
  const drawIntake = () => {
    const qs = needsIntake(); const box = stage().querySelector('#intake');
    const valid = S.known?.anamnesisAt && S.known.anamnesisAt > Date.now() - 365 * 86400000;
    if (!qs || valid) { box.innerHTML = qs && valid ? `<p class="small muted">${icon('check', 14)} Sua ficha de saúde já está com o salão.</p>` : ''; return; }
    box.innerHTML = `<div class="intake-box"><div class="ib-h">${icon('clipboard', 18)}<div><b>Ficha rápida de saúde e beleza</b><span>${esc(cart().filter((s) => s.intake).map((s) => s.name).join(', '))} pede algumas respostas para sua segurança.</span></div></div>
      ${anamnesisFields(qs)}
      <label class="check small"><input type="checkbox" name="iconsent"> Declaro que as informações são verdadeiras e autorizo o salão a guardá-las para a segurança do meu atendimento (LGPD).</label></div>`;
    bindAnamnesis(box);
  };
  let lastKey = '';
  const lookup = async () => {
    if (!phoneValid(f.phone.value)) { more.hidden = true; who.innerHTML = ''; S.known = null; lastKey = ''; return; }
    const key = phoneKey(f.phone.value); if (key === lastKey) return; lastKey = key;
    who.innerHTML = '<div class="spinner sm"></div>';
    let prof = null, blk = null;
    try { [prof, blk] = await Promise.all([S.db.get('clientIndex', key).catch(() => null), S.db.get('blockedPhones', key).catch(() => null)]); } catch {}
    if (phoneKey(f.phone.value) !== key) return;
    S.blockedPhone = blk ? key : null;
    if (blk) { showBlocked(who, more); return; }
    S.known = prof && prof.first ? prof : null;
    if (S.known) {
      who.innerHTML = `<div class="known">${icon('heart', 18)}<div class="grow"><b>Olá, ${esc(S.known.first)}${S.known.initial ? ` ${esc(S.known.initial)}.` : ''}! 💕</b><span>Que bom te ver de novo. É só confirmar.</span></div><button type="button" class="btn btn-link btn-sm" id="not-me">Não sou eu</button></div>`;
      more.hidden = true;
      who.querySelector('#not-me').onclick = () => { S.known = null; who.innerHTML = ''; more.hidden = false; drawIntake(); f.name.focus(); };
    } else { who.innerHTML = ''; more.hidden = false; }
    drawIntake();
  };
  f.phone.addEventListener('input', lookup); f.phone.addEventListener('change', lookup);
  stage().querySelectorAll('[data-goto]').forEach((b) => b.onclick = () => go(b.dataset.goto));
  stage().querySelector('[data-cta2]').onclick = (e) => busy(e.currentTarget, () => submit(f));
  f.onsubmit = (e) => { e.preventDefault(); submit(f); };
  setTimeout(() => { if (window.innerWidth > 700) f.phone.focus(); }, 80);
}

// Cliente bloqueada: não agenda online, fala com o salão.
function showBlocked(who, more) {
  more.hidden = true;
  const wa = S.salon.phone ? `https://wa.me/${String(S.salon.phone).replace(/\D/g, '')}?text=${encodeURIComponent('Olá! Quero marcar um horário.')}` : '';
  who.innerHTML = `<div class="alert warn blocked-box">${icon('whatsapp', 20)}<div class="grow"><b>Para este número, o agendamento é feito direto com o salão.</b><span class="small" style="display:block">Fale com a gente no WhatsApp que encontramos o melhor horário para você. 💕</span>${wa ? `<a class="btn btn-wa btn-sm mt-s" href="${wa}" target="_blank" rel="noopener">${icon('whatsapp', 16)} Falar com o salão</a>` : ''}</div></div>`;
  stage().querySelector('#intake').innerHTML = '';
}

async function submit(f) {
  const err = document.getElementById('err');
  err.textContent = '';
  if (!phoneValid(f.phone.value)) { err.textContent = 'WhatsApp inválido. Confira o DDD e o número (celular começa com 9).'; f.phone.focus(); return; }
  const phone = phoneKey(f.phone.value);
  const blk = S.blockedPhone === phone || await S.db.get('blockedPhones', phone).catch(() => null);
  if (blk) { err.textContent = 'Para este número, o agendamento é feito direto com o salão pelo WhatsApp.'; return; }
  const known = S.known && !f.querySelector('#more:not([hidden])') ? S.known : null;
  let name;
  if (known) name = known.name || `${known.first}${known.initial ? ` ${known.initial}.` : ''}`;
  else {
    const prob = nameProblem(f.name.value); if (prob) { err.textContent = prob; f.name.focus(); return; }
    name = nameClean(f.name.value);
  }
  const qs = needsIntake(); const intakeBox = stage().querySelector('#intake .intake-box');
  let answers = null;
  if (qs && intakeBox) {
    const r = readAnamnesis(intakeBox, qs);
    if (r.missing.length) { err.textContent = `Na ficha, responda: ${r.missing[0].q}`; return; }
    if (!intakeBox.querySelector('[name=iconsent]').checked) { err.textContent = 'Marque a declaração da ficha para continuar.'; return; }
    answers = r.answers;
  }
  const dep = depositInfo();
  const chain = S.chain;
  const ids = chain.map(() => S.db.newId('appointments'));
  const lead = ids[0]; const multi = chain.length > 1;
  const status = S.salon.autoConfirm ? 'confirmado' : 'agendado';
  const expiresAt = dep ? Date.now() + dep.hold * 60000 : 0;
  const ops = []; const appts = [];
  chain.forEach((c, i) => {
    const pro = proById(c.proId); const id = ids[i];
    const depAmt = dep?.per[c.svc.id];
    const appt = {
      clientId: null, clientName: name, clientPhone: phone, clientBirthday: known ? '' : (f.birthday?.value || ''),
      professionalId: pro.id, professionalName: pro.name, serviceId: c.svc.id, serviceName: c.svc.name,
      date: S.date, start: c.start, end: c.end, duration: Number(c.svc.duration), price: Number(c.svc.price) || 0,
      status: depAmt != null ? 'aguardando_sinal' : status, origin: 'online', notes: known ? '' : (f.notes?.value || '').trim().slice(0, 500),
      createdAt: Date.now(), notify: !!f.consent.checked, reminders: {},
      ...(multi ? { groupId: lead, groupIndex: i, groupSize: chain.length, groupLabel: cartLabel().slice(0, 200) } : {}),
    };
    if (depAmt != null) appt.deposit = { amount: depAmt, status: 'pendente', mode: dep.mode, expiresAt };
    appts.push({ ...appt, id });
    ops.push({ op: 'set', path: 'appointments', id, data: appt }, ...lockCreateOps({ ...appt, id }));
    ops.push({ op: 'set', path: `clientIndex/${phone}/bookings`, id, data: { apptId: id, date: appt.date, start: appt.start, end: appt.end, duration: appt.duration, professionalId: pro.id, serviceName: appt.serviceName, professionalName: appt.professionalName, status: appt.status, ...(multi ? { groupId: lead } : {}), ...(depAmt != null ? { depositAmount: depAmt, expiresAt, depositMode: dep.mode } : {}) } });
  });
  if (answers) ops.push({ op: 'set', path: 'intake', id: S.db.newId('intake'), data: { name, phone, birthday: known ? '' : (f.birthday?.value || ''), answers, consent: true, applied: false, createdAt: Date.now() } });
  try {
    await S.db.batch(ops);
    S.result = { ...appts[0], items: appts, start: appts[0].start, end: appts[appts.length - 1].end, total: dep ? dep.amount : 0, status: appts.some((a) => a.status === 'aguardando_sinal') ? 'aguardando_sinal' : status };
    S.slots = {};
    go('ok');
  } catch (e) {
    if (e.code !== 'permission-denied') console.error(e); // horário disputado é esperado: só avisa a cliente
    S.slots = {};
    if (e.code === 'permission-denied') { toast('Esse horário acabou de ser reservado por outra pessoa. Escolha outro, por favor.', 'err', 5000); S.time = null; S.chain = null; go('horario'); }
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
  if (S._fxDone !== a.id) { S._fxDone = a.id; setTimeout(() => confetti(), 350); }
  stage().innerHTML = `<div class="bk-card done step-in">
    <div class="done-ic"><svg viewBox="0 0 52 52" aria-hidden="true"><circle cx="26" cy="26" r="24"/><path d="M15 27l7 7 15-16"/></svg></div>
    <h2 class="display">Horário ${a.status === 'confirmado' ? 'confirmado' : 'reservado'}!</h2>
    <p class="muted">${esc(firstName(a.clientName))}, te esperamos 💕</p>
    <div class="review mt">
      <div class="rv-when"><div class="cal-ic"><small>${MONTHS[parseYmd(a.date).getMonth()].slice(0, 3)}</small><b>${parseYmd(a.date).getDate()}</b></div><div><b>${fmtDate(a.date, { long: true })}</b><span>${a.start} às ${a.end}</span></div></div>
      ${(a.items || [a]).map((x) => `<div class="rv-row">${proAvatar(proById(x.professionalId), 36)}<div class="grow"><b>${esc(x.serviceName)}</b><small>${(a.items || []).length > 1 ? `${x.start}–${x.end} · ` : ''}com ${esc(x.professionalName)}</small></div></div>`).join('')}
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
  stage().querySelector('#again').onclick = () => { S.result = null; S.cart = []; S.picks = {}; resetWhen(); go('servico'); };
  stage().querySelector('#mine').onclick = () => { const its = a.items || [a]; history.replaceState(null, '', `#h=${a.clientPhone}.${its.map((x) => x.id).join(',')}`); S.view = 'meus'; S.step = 'servico'; render(); };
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
  const a = S.result; const items = (a.items || [a]).filter((x) => x.deposit); const d = { ...(a.deposit || items[0]?.deposit || {}), amount: Math.round(items.reduce((t, x) => t + (Number(x.deposit?.amount) || 0), 0) * 100) / 100 || a.deposit?.amount };
  const cfg = S.salon.deposit || {};
  stopWatch();
  stage().innerHTML = `<div class="bk-card center">
    <div class="pay-ic">${icon('pix', 30)}</div>
    <h2 class="display" style="font-size:24px">Falta só o sinal</h2>
    <p class="muted mt-s">Seu horário fica reservado por <b id="cd" class="cd">--:--</b></p>
    <div class="summary mt" style="text-align:left">
      <div><span>${(a.items || []).length > 1 ? 'Serviços' : 'Serviço'}</span><b>${(a.items || [a]).map((x) => `${esc(x.serviceName)} · ${esc(firstName(x.professionalName))}`).join('<br>')}</b></div>
      <div><span>Quando</span><b>${fmtDate(a.date, { long: true })} às ${a.start}</b></div>
      <div><span>Sinal (Pix)</span><b style="color:var(--primary-600);font-size:17px">${money(d.amount)}</b></div>
    </div>
    <div id="pix-box" class="pix-box mt"><div class="spinner" style="margin:30px auto"></div><p class="small muted">Gerando seu Pix…</p></div>
    ${d.mode === 'manual' ? `<div class="pay-steps mt"><div><b>1</b> Pague o Pix acima</div><div><b>2</b> Mande o comprovante no WhatsApp do salão</div><div><b>3</b> O salão confere e confirma seu horário</div></div>
      ${S.salon.phone ? `<a class="btn btn-wa btn-block mt-s" target="_blank" rel="noopener" href="${waLink(S.salon.phone, `Olá! Segue o comprovante do Pix do sinal (${money(d.amount)}) do meu horário de ${fmtDate(a.date)} às ${a.start}: ${(a.items || [a]).map((x) => x.serviceName).join(' + ')}. Código ${String(a.id).slice(-6).toUpperCase()}`)}">${icon('whatsapp', 16)} Enviar comprovante no WhatsApp</a>` : ''}
      <p class="tiny muted mt-s">Seu horário fica reservado enquanto o salão confere. Você recebe a confirmação no WhatsApp.</p>` : `<p class="small muted mt">A confirmação é automática assim que o Pix cair. Pode deixar esta página aberta.</p>`}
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
    unwatch.push(S.db.watchDoc('payments', (items[0] || a).id, (p) => {
      if (!p) return;
      if (p.status === 'approved') { S.result = { ...a, status: 'confirmado', items: (a.items || [a]).map((x) => ({ ...x, status: 'confirmado' })), deposit: { ...d, status: 'pago' } }; stepDone(); return; }
      if (p.qr) drawCode(p.qr, p.qrBase64 ? `data:image/png;base64,${p.qrBase64}` : null);
      if (p.error) stage().querySelector('#pix-box').innerHTML = `<div class="alert err">${icon('alert')} Não foi possível gerar o Pix agora. Fale com o salão.</div>`;
    }, () => {}));
  }
  unwatch.push(S.db.watchDoc(`clientIndex/${a.clientPhone}/bookings`, (items[0] || a).id, (b) => {
    if (!b) return;
    if (b.status === 'confirmado') { S.result = { ...a, status: 'confirmado', items: (a.items || [a]).map((x) => ({ ...x, status: 'confirmado' })), deposit: { ...d, status: 'pago' } }; stepDone(); }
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
    await S.db.batch((items.length ? items : [a]).flatMap((x) => [
      { op: 'update', path: 'appointments', id: x.id, data: { status: 'confirmado', 'deposit.status': 'pago', 'deposit.paidAt': now, 'deposit.method': 'pix' } },
      { op: 'set', path: 'finance', id: `ap_${x.id}_sinal`, data: { type: 'in', category: 'Sinal', description: `Sinal — ${x.serviceName} — ${x.clientName}`, amount: Number(x.deposit?.amount ?? d.amount) || 0, date: today(), method: 'pix', status: 'pago', apptId: x.id, clientName: x.clientName, professionalId: x.professionalId, createdAt: now } },
      { op: 'set', path: `clientIndex/${x.clientPhone}/bookings`, id: x.id, data: { status: 'confirmado' }, merge: true },
    ]));
  });
}

// ---------------------------------------------------------------------------
// Lista de espera (público)
// ---------------------------------------------------------------------------
function renderWaitlist() {
  stopWatch();
  const saved = {};
  const svcs = sortBy(S.services.filter((s) => prosFor(s).length), 'category', 'name');
  const svcId = S.cart[0] || svcs[0]?.id;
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
      <label class="field"><span>Nome completo</span><input name="name" autocomplete="name" ></label>
      <label class="field"><span>WhatsApp</span><input name="phone" type="tel" inputmode="tel" autocomplete="tel"  placeholder="(11) 99999-9999"></label>
      <label class="field"><span>Observação <span class="muted">(opcional)</span></span><input name="notes" maxlength="300"></label>
      <label class="check small"><input type="checkbox" name="consent" checked> Aceito receber o aviso de vaga no WhatsApp.</label>
      <p class="err-text" id="err"></p>
      <button class="btn btn-primary btn-lg" id="wgo" type="button">Entrar na lista de espera</button>
    </form></div>`;
  const f = stage().querySelector('#wf');
  maskPhoneInput(f.phone);
  const fillPros = () => { const ps = prosOf(f.svc.value); f.pro.innerHTML = `<option value="any">Qualquer profissional</option>${ps.map((p) => `<option value="${p.id}" ${p.id === S.picks[svcId] ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}`; };
  fillPros(); f.svc.onchange = fillPros;
  stage().querySelector('[data-back]').onclick = () => { S.view = 'novo'; render(); };
  stage().querySelector('#wgo').onclick = (e) => busy(e.currentTarget, async () => {
    const err = stage().querySelector('#err'); err.textContent = '';
    const prob = nameProblem(f.name.value); if (prob) { err.textContent = prob; return; }
    const name = nameClean(f.name.value);
    if (!phoneValid(f.phone.value)) { err.textContent = 'WhatsApp inválido. Use DDD + número.'; return; }
    if (!f.consent.checked) { err.textContent = 'Precisamos da sua autorização para avisar pelo WhatsApp.'; return; }
    if (f.to.value < f.from.value) { err.textContent = 'A data final deve ser depois da inicial.'; return; }
    const svc = S.services.find((x) => x.id === f.svc.value); const pro = S.pros.find((p) => p.id === f.pro.value);
    try {
      await S.db.add('waitlist', { name, phone: phoneKey(f.phone.value), serviceId: svc.id, serviceName: svc.name, professionalId: pro ? pro.id : 'any', professionalName: pro?.name || '', dateFrom: f.from.value, dateTo: f.to.value, period: f.period.value, notes: f.notes.value.trim().slice(0, 300), status: 'ativa', origin: 'online', createdAt: Date.now() });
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
  const saved = {};
  const qs = S.salon.anamnesis || [];
  stage().innerHTML = `<div class="bk-card">
    <button class="back" data-back>${icon('chevL', 16)} Voltar</button>
    <div class="bk-h"><h2>Ficha de saúde e beleza</h2></div>
    <p class="small muted mb">Leva 1 minuto. As respostas ficam só com o salão e ajudam a profissional a cuidar de você com segurança.</p>
    <form id="inf" class="stack" novalidate>
      <label class="field"><span>Nome completo</span><input name="name" autocomplete="name" ></label>
      <div class="grid2"><label class="field"><span>WhatsApp</span><input name="phone" type="tel" inputmode="tel"  placeholder="(11) 99999-9999"></label>
        <label class="field"><span>Nascimento</span><input name="birthday" type="date" ></label></div>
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
    const prob = nameProblem(f.name.value); if (prob) { err.textContent = prob; return; }
    const name = nameClean(f.name.value);
    if (!phoneValid(f.phone.value)) { err.textContent = 'WhatsApp inválido. Use DDD + número.'; return; }
    const { answers, missing } = readAnamnesis(f, qs);
    if (missing.length) { err.textContent = `Responda: ${missing[0].q}`; return; }
    if (!f.consent.checked) { err.textContent = 'Marque a declaração para enviar.'; return; }
    try {
      await S.db.add('intake', { name, phone: phoneKey(f.phone.value), birthday: f.birthday.value || '', answers, consent: true, applied: false, createdAt: Date.now() });
      stage().innerHTML = `<div class="bk-card center"><div class="done-ic">${icon('check', 40)}</div><h2 class="display" style="font-size:24px">Ficha enviada!</h2><p class="muted mt-s">Obrigada, ${esc(firstName(name))}. 💕 A profissional vai ler antes do seu atendimento.</p><button class="btn btn-soft mt" id="back2">Voltar</button></div>`;
      stage().querySelector('#back2').onclick = () => { S.view = 'novo'; render(); };
    } catch (e2) { err.textContent = 'Não foi possível enviar: ' + friendlyError(e2); }
  });
}

// ---------------------------------------------------------------------------
// Meus horários (busca pelo telefone)
// ---------------------------------------------------------------------------
// "Meus horários" sem expor ninguém: a página só abre horários pelo link (número + id longo aleatório).
// Quem não tem o link pede, e o robô manda no WhatsApp do próprio número.
function mineRefs() {
  const m = /^#h=(55\d{10,11})\.([\w,]+)$/.exec(location.hash);
  return m ? { phone: m[1], ids: m[2].split(',').filter((x) => x.length >= 12).slice(0, 8) } : null;
}
async function renderMine() {
  const refs = mineRefs();
  if (!refs) return renderMineAsk();
  stage().innerHTML = `<div class="bk-card"><div class="bk-h"><h2>Meus horários</h2></div><div id="mine"><div class="spinner" style="margin:20px auto"></div></div></div>`;
  const box = stage().querySelector('#mine'); const { phone } = refs;
  const load = async () => {
    try {
      const got = (await Promise.all(refs.ids.map((id) => S.db.get(`clientIndex/${phone}/bookings`, id).catch(() => null)))).filter(Boolean);
      const list = got.filter((b) => b.date >= today() && ['agendado', 'confirmado', 'aguardando_sinal'].includes(b.status) && !(b.status === 'aguardando_sinal' && b.expiresAt && b.expiresAt < Date.now()));
      const gone = got.filter((b) => !list.includes(b));
      if (!list.length) { box.innerHTML = `<p class="muted center">${gone.length ? 'Este horário já passou ou foi cancelado.' : 'Link inválido ou expirado.'}</p><div class="center mt"><button class="btn btn-ghost" id="ask">Receber meus horários no WhatsApp</button></div>`; box.querySelector('#ask').onclick = () => { history.replaceState(null, '', '#meus'); render(); }; return; }
      box.innerHTML = sortBy(list, 'date', 'start').map((b) => {
        const hoursLeft = (new Date(`${b.date}T${b.start}:00`).getTime() - Date.now()) / 3600000;
        const canCancel = hoursLeft >= (Number(S.salon.cancelMinHours) || 0);
        return `<div class="opt" style="cursor:default"><div class="grow"><b>${esc(b.serviceName)}</b><span>${fmtDate(b.date, { long: true })} às ${b.start} · ${esc(b.professionalName)}</span>${b.status === 'aguardando_sinal' ? `<span class="badge warn" style="margin-top:4px">aguardando sinal</span>` : b.status === 'confirmado' ? '<span class="badge ok" style="margin-top:4px">confirmado</span>' : ''}</div>
          ${b.status === 'aguardando_sinal' ? `<button class="btn btn-primary btn-sm" data-pay="${b.apptId}">Pagar sinal</button>` : ''}
          ${canCancel ? `<button class="btn btn-ghost btn-sm" data-cancel="${b.apptId}" style="color:var(--err)">Cancelar</button>` : `<span class="tiny muted" style="max-width:120px;text-align:right">Para cancelar, fale com o salão</span>`}</div>`;
      }).join('') + (S.salon.phone ? `<p class="small muted center mt">Quer remarcar? <a href="${waLink(S.salon.phone, 'Olá! Gostaria de remarcar meu horário.')}" target="_blank" rel="noopener">Fale com a gente</a> ou cancele e agende de novo.</p>` : '');
      box.querySelectorAll('[data-pay]').forEach((btn) => btn.onclick = () => {
        const b = list.find((x) => x.apptId === btn.dataset.pay);
        const grp = b.groupId ? sortBy(list.filter((x) => x.groupId === b.groupId), 'start') : [b];
        const items = grp.map((x) => ({ ...x, id: x.apptId, clientPhone: phone, clientName: '', ...(x.depositAmount ? { deposit: { amount: x.depositAmount, expiresAt: x.expiresAt, mode: x.depositMode, status: 'pendente' } } : {}) }));
        S.result = { ...items[0], items, start: items[0].start, end: items[items.length - 1].end, status: 'aguardando_sinal', deposit: items.find((x) => x.deposit)?.deposit };
        S.view = 'novo'; S.step = 'ok'; history.replaceState(null, '', '#'); render();
      });
      box.querySelectorAll('[data-cancel]').forEach((btn) => btn.onclick = async () => {
        const b = list.find((x) => x.apptId === btn.dataset.cancel);
        const grp = b.groupId ? list.filter((x) => x.groupId === b.groupId) : [b];
        if (!(await confirmDialog({ title: 'Cancelar horário', text: grp.length > 1 ? `Cancelar os ${grp.length} serviços de ${fmtDate(b.date)} (${grp.map((x) => esc(x.serviceName)).join(', ')})?` : `Cancelar <b>${esc(b.serviceName)}</b> em ${fmtDate(b.date)} às ${b.start}?`, ok: 'Sim, cancelar', cancel: 'Manter', danger: true }))) return;
        await busy(btn, async () => {
          try {
            const ops = [];
            for (const x of grp) {
              ops.push({ op: 'update', path: 'appointments', id: x.apptId, data: { status: 'cancelado', cancelledAt: Date.now(), cancelledBy: 'cliente' } });
              ops.push({ op: 'update', path: `clientIndex/${phone}/bookings`, id: x.apptId, data: { status: 'cancelado' } });
              if (x.professionalId && x.duration) {
                const mineIds = new Set(lockIdsFor(x.professionalId, x.date, x.start, x.duration));
                const locks = await S.db.list('publicSlots', { where: [['date', '==', x.date]] }).catch(() => []);
                locks.filter((l) => mineIds.has(l.id) && l.apptId === x.apptId).forEach((l) => ops.push({ op: 'delete', path: 'publicSlots', id: l.id }));
              }
            }
            await S.db.batch(ops);
            S.slots = {}; toast('Horário cancelado.'); load();
          } catch (e) { toast('Não foi possível cancelar. Fale com o salão.', 'err'); console.error(e); }
        });
      });
    } catch (e) { box.innerHTML = `<div class="alert err">${icon('alert')} ${esc(friendlyError(e))}</div>`; }
  };
  load();
}

function renderMineAsk() {
  stage().innerHTML = `<div class="bk-card">
    <div class="bk-h"><h2>Meus horários</h2><p class="muted small">Por segurança, seus horários só abrem pelo link que mandamos no seu WhatsApp.</p></div>
    <form id="mf" class="row" style="align-items:flex-end"><label class="field grow"><span>Seu WhatsApp</span><input name="phone" type="tel" inputmode="tel" autocomplete="off" placeholder="(48) 99999-9999"></label><button class="btn btn-primary" style="height:42px">Receber link</button></form>
    <div id="mine" class="mt"></div></div>`;
  const f = stage().querySelector('#mf');
  maskPhoneInput(f.phone);
  f.onsubmit = async (e) => {
    e.preventDefault();
    const box = stage().querySelector('#mine');
    if (!phoneValid(f.phone.value)) { box.innerHTML = '<p class="small" style="color:var(--err)">Digite o mesmo WhatsApp usado no agendamento, com DDD.</p>'; return; }
    const phone = phoneKey(f.phone.value);
    const btn = f.querySelector('button');
    await busy(btn, async () => {
      try {
        await S.db.add('linkReq', { phone, createdAt: Date.now() });
        f.phone.value = '';
        box.innerHTML = `<div class="alert ok">${icon('whatsapp')} <div>Pronto! Se este número tiver horários marcados, o link chega no WhatsApp em instantes. Abra por lá para ver, pagar o sinal ou cancelar.</div></div>`;
        if (S.demo) {
          // demonstração: não tem robô; mostra o que a cliente receberia
          const list = (await S.db.list(`clientIndex/${phone}/bookings`, {}).catch(() => [])).filter((b) => b.date >= today() && ['agendado', 'confirmado', 'aguardando_sinal'].includes(b.status));
          box.innerHTML += list.length ? `<div class="alert info mt-s small"><div><b>Modo demonstração:</b> a cliente receberia este link no WhatsApp:<br><a href="#h=${phone}.${list.map((b) => b.apptId).join(',')}">Abrir meus horários</a></div></div>` : '<p class="tiny muted mt-s">Modo demonstração: este número não tem horários.</p>';
        }
      } catch (err) { box.innerHTML = `<div class="alert err">${icon('alert')} Não foi possível pedir agora. Tente de novo em instantes.</div>`; }
    });
  };
}

registerSW();
boot().catch((e) => { console.error(e); root().innerHTML = `<div class="center-screen"><div class="alert err">${icon('alert')} Não foi possível carregar. Verifique sua conexão e tente de novo.</div></div>`; });
export { DOW, roundDuration };

// ---------------------------------------------------------------------------
// Vale-presente (público): compra com Pix manual; o salão confirma o pagamento no painel
// ---------------------------------------------------------------------------
const GIFT_ALPH = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const giftCfgP = () => ({ on: false, online: true, values: [50, 100, 150, 200], custom: true, min: 30, max: 1000, days: 180, ...(S.salon.gift || {}) });
function giftSellOn() { const g = giftCfgP(); return S.plan.has('vales') && g.on && g.online && !!S.salon.deposit?.pixKey; }
const fmtGift = (c) => String(c || '').replace(/(.{4})(?=.)/g, '$1-');
function renderGift() {
  stopWatch();
  const code = (location.hash.match(/^#vale=([A-Za-z0-9-]+)/) || [])[1];
  if (code) return renderGiftView(code.toUpperCase().replace(/[^A-Z0-9]/g, ''));
  const g = giftCfgP();
  const back = () => { history.replaceState(null, '', '#'); S.view = 'novo'; render(); };
  if (!giftSellOn()) {
    stage().innerHTML = `<div class="bk-card center"><button class="back" data-back>${icon('chevL', 16)} Voltar</button>${icon('gift', 34)}<h2 class="mt-s">Vale-presente</h2><p class="muted mt-s">No momento a venda pelo site está pausada. Fale com a gente pelo WhatsApp.</p>${S.salon.phone ? `<a class="btn btn-wa mt" href="${waLink(S.salon.phone, 'Olá! Quero comprar um vale-presente.')}" target="_blank" rel="noopener">${icon('whatsapp', 16)} Chamar no WhatsApp</a>` : ''}</div>`;
    stage().querySelector('[data-back]').onclick = back;
    return;
  }
  const vals = (g.values || []).filter((v) => v >= g.min && v <= g.max);
  stage().innerHTML = `<div class="bk-card step-in">
    <button class="back" data-back>${icon('chevL', 16)} Voltar</button>
    <div class="bk-h"><h2>Vale-presente</h2><p>Escolha o valor, escreva uma mensagem e pague no Pix. Você recebe o código para entregar a quem vai ganhar. 🎁</p></div>
    <form id="gf" class="stack" novalidate>
      <div class="field"><span>Valor</span><div class="slot-pick gift-vals" id="gv">${vals.map((v, i) => `<button type="button" data-v="${v}" class="${i === Math.min(1, vals.length - 1) ? 'on' : ''}">${money(v)}</button>`).join('')}${g.custom ? '<button type="button" data-v="outro">Outro valor</button>' : ''}</div></div>
      <label class="field ${vals.length ? 'hidden' : ''}" id="gvo"><span>Valor (de ${money(g.min)} a ${money(g.max)})</span><input name="value" inputmode="decimal" placeholder="Ex.: 120"></label>
      <label class="field"><span>Para quem é <span class="muted">(opcional)</span></span><input name="to" maxlength="80" placeholder="Nome de quem vai ganhar"></label>
      <label class="field"><span>Mensagem <span class="muted">(opcional)</span></span><textarea name="msg" rows="2" maxlength="300" placeholder="Ex.: Feliz aniversário! Você merece 💕"></textarea></label>
      <label class="field"><span>Seu nome completo</span><input name="name" autocomplete="name"></label>
      <label class="field"><span>Seu WhatsApp</span><input name="phone" type="tel" inputmode="tel" autocomplete="tel" placeholder="(11) 99999-9999"></label>
      <p class="tiny muted">Válido por ${g.days} dias depois da compra. O vale é liberado quando o salão confirmar o Pix.</p>
      <p class="err-text" id="err"></p>
      <button class="btn btn-primary btn-lg" id="ggo" type="button">${icon('pix', 18)} Continuar para o Pix</button>
    </form></div>`;
  const f = stage().querySelector('#gf');
  maskPhoneInput(f.phone);
  stage().querySelector('[data-back]').onclick = back;
  let val = vals.length ? vals[Math.min(1, vals.length - 1)] : null;
  stage().querySelectorAll('#gv [data-v]').forEach((b) => b.onclick = () => {
    stage().querySelectorAll('#gv [data-v]').forEach((x) => x.classList.toggle('on', x === b));
    const other = b.dataset.v === 'outro'; stage().querySelector('#gvo').classList.toggle('hidden', !other);
    val = other ? null : Number(b.dataset.v); if (other) f.value.focus();
  });
  stage().querySelector('#ggo').onclick = (e) => busy(e.currentTarget, async () => {
    const err = stage().querySelector('#err'); err.textContent = '';
    const value = Math.round((val ?? Number(String(f.value.value).replace(/\./g, '').replace(',', '.'))) * 100) / 100;
    if (!(value >= g.min && value <= g.max)) { err.textContent = `Escolha um valor entre ${money(g.min)} e ${money(g.max)}.`; return; }
    const prob = nameProblem(f.name.value); if (prob) { err.textContent = prob; return; }
    if (!phoneValid(f.phone.value)) { err.textContent = 'WhatsApp inválido. Use DDD + número.'; return; }
    let id = ''; const rnd = crypto.getRandomValues(new Uint8Array(8)); for (const b of rnd) id += GIFT_ALPH[b % GIFT_ALPH.length];
    const data = { value, balance: value, status: 'aguardando', origin: 'online', fromName: nameClean(f.name.value), fromPhone: phoneKey(f.phone.value), createdAt: Date.now(), expiresAt: addDays(today(), g.days) };
    if (f.to.value.trim()) data.toName = f.to.value.trim().slice(0, 80);
    if (f.msg.value.trim()) data.message = f.msg.value.trim().slice(0, 300);
    try {
      await S.db.set('giftCards', id, data);
      history.replaceState(null, '', `#vale=${id}`);
      renderGiftView(id, { ...data, id }, true);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (e2) { err.textContent = 'Não foi possível gerar o vale: ' + friendlyError(e2); }
  });
}
async function renderGiftView(id, given, fresh = false) {
  stage().innerHTML = '<div class="bk-card center"><div class="spinner" style="margin:30px auto"></div></div>';
  const g = given || await S.db.get('giftCards', id).catch(() => null);
  const back = () => { history.replaceState(null, '', '#'); S.view = 'novo'; S.step = 'servico'; render(); };
  if (!g) { stage().innerHTML = `<div class="bk-card center">${icon('gift', 34)}<h2 class="mt-s">Vale não encontrado</h2><p class="muted mt-s">Confira o código com quem te deu o presente.</p><button class="btn btn-soft mt" id="back2">Ir para o agendamento</button></div>`; stage().querySelector('#back2').onclick = back; return; }
  const cfg = S.salon.deposit || {};
  const st = g.status === 'aguardando' ? 'aguardando' : g.status === 'cancelado' ? 'cancelado' : Number(g.balance) <= 0 ? 'usado' : g.expiresAt && g.expiresAt < today() ? 'vencido' : 'ativo';
  const label = { aguardando: 'Aguardando confirmação do Pix', ativo: 'Pronto para usar', usado: 'Já utilizado', vencido: 'Vencido', cancelado: 'Cancelado' }[st];
  stage().innerHTML = `<div class="bk-card step-in">
    <div class="gift-big"><div class="small">${esc(S.salon.name || '')} · Vale-presente</div><b>${money(g.value)}</b><div class="gift-code">${esc(fmtGift(id))}</div>${g.toName ? `<div class="small">Para ${esc(g.toName)}</div>` : ''}${g.message ? `<div class="gift-msg">“${esc(g.message)}”</div>` : ''}</div>
    <div class="row between mt"><span class="badge ${st === 'ativo' ? 'ok' : st === 'aguardando' ? 'warn' : 'err'}">${label}</span>${st === 'ativo' && Number(g.balance) < Number(g.value) ? `<b>Saldo ${money(g.balance)}</b>` : ''}</div>
    ${g.expiresAt ? `<p class="small muted mt-s">Válido até ${fmtDate(g.expiresAt)}. Para usar: agende o horário e mostre este código no salão.</p>` : ''}
    ${st === 'aguardando' ? `<div id="pix-box" class="pix-box mt"></div>
      <div class="pay-steps mt"><div><b>1</b> Pague o Pix acima</div><div><b>2</b> Mande o comprovante no WhatsApp do salão</div><div><b>3</b> O salão confere e libera o vale</div></div>
      ${S.salon.phone ? `<a class="btn btn-wa btn-block mt-s" target="_blank" rel="noopener" href="${waLink(S.salon.phone, `Olá! Segue o comprovante do Pix do vale-presente de ${money(g.value)}. Código ${fmtGift(id)}`)}">${icon('whatsapp', 16)} Enviar comprovante no WhatsApp</a>` : ''}
      <p class="tiny muted mt-s">Guarde este link: ${fresh ? 'é por ele que você acompanha e mostra o vale.' : 'ele mostra o vale atualizado.'}</p>
      <button class="btn btn-soft btn-block mt-s" id="gcopy">${icon('copy', 16)} Copiar link do vale</button>` : `<button class="btn btn-primary btn-block mt" id="back3">${icon('calendar', 16)} Agendar um horário</button>
      <button class="btn btn-soft btn-block mt-s" id="gcopy">${icon('copy', 16)} Copiar link do vale</button>`}
  </div>`;
  stage().querySelector('#gcopy')?.addEventListener('click', () => copyText(`${bookingUrl()}#vale=${id}`, 'Link copiado!'));
  stage().querySelector('#back3')?.addEventListener('click', back);
  if (st === 'aguardando') {
    try {
      const code = pixPayload({ key: cfg.pixKey, name: cfg.pixName || S.salon.name, city: cfg.pixCity || 'Brasil', amount: g.value, txid: 'VP' + id });
      stage().querySelector('#pix-box').innerHTML = `<div class="qr">${qrSvg(code, { size: 220 })}</div><div class="pix-code"><code>${esc(code)}</code></div>
        <button class="btn btn-primary btn-block mt-s" id="copy">${icon('copy', 16)} Copiar código Pix</button>`;
      stage().querySelector('#copy').onclick = () => copyText(code, 'Código Pix copiado!');
    } catch { stage().querySelector('#pix-box').innerHTML = `<div class="alert err">${icon('alert')} Pix indisponível. Fale com o salão.</div>`; }
    if (fresh) confetti();
  }
}
