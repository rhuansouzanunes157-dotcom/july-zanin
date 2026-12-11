import { intro, stagger } from './fx.js';
// Painel July Zanin — inicialização, login, estado e navegação
import { initData, friendlyError } from './data.js';
import { BRAND, DEMO, DEFAULT_PLAN } from './config.js';
import { resolvePlan, planFor, PLANS, MODULES } from './plans.js';
import { esc, today, addDays, fmtDate, DOW, registerSW, canInstall, onInstallChange, promptInstall, isStandalone, isIOS } from './util.js';
import { screenTour, hasScreenTour } from './tour.js';
import { icon, toast, modal, avatar, busy, confirmDialog, closeAllModals } from './ui.js';
import { DEFAULT_SALON, DEFAULT_HOURS, ROLES, PERMS } from './defaults.js';
import { seedDemo, DEMO_ACCOUNTS } from './demo-seed.js';

import vInicio from './views/inicio.js';
import vAgenda from './views/agenda.js';
import vClientes from './views/clientes.js';
import vEquipe from './views/equipe.js';
import vServicos from './views/servicos.js';
import vEstoque from './views/estoque.js';
import vPacotes from './views/pacotes.js';
import vFinanceiro from './views/financeiro.js';
import vComissoes from './views/comissoes.js';
import vRelatorios from './views/relatorios.js';
import vWhatsapp from './views/whatsapp.js';
import vConfig from './views/config.js';
import vAjuda from './views/ajuda.js';
import vEspera from './views/espera.js';
import vCaixa from './views/caixa.js';
import vVales from './views/vales.js';
import { lockDeleteOps } from './schedule.js';
import { ensureBills } from './contas.js';
import { demoProcessQueue } from './views/whatsapp.js';
import { renderTemplate, apptVars } from './util.js';

const VIEWS = [vInicio, vAgenda, vEspera, vClientes, vPacotes, vVales, vEquipe, vServicos, vEstoque, vFinanceiro, vCaixa, vComissoes, vRelatorios, vWhatsapp, vConfig, vAjuda];
const NAV = [
  { sec: null, ids: ['inicio', 'agenda', 'espera', 'clientes', 'pacotes', 'vales'] },
  { sec: 'Gestão', ids: ['financeiro', 'caixa', 'comissoes', 'relatorios'] },
  { sec: 'Salão', ids: ['equipe', 'servicos', 'estoque', 'whatsapp', 'config'] },
  { sec: null, ids: ['ajuda'] },
];

// Estado global
export const S = {
  db: null, auth: null, demo: DEMO,
  user: null, me: null, perms: {}, isAdmin: false, myPro: null,
  salon: { ...DEFAULT_SALON }, pros: [], staffPriv: {}, services: [], clients: [], appts: [], blocks: [],
  products: [], lists: [], packages: [], loyalty: [], gifts: [], goals: [], finance: [], payouts: [], messages: [], users: [], waStatus: null,
  reviews: [], waitlist: [], intakes: [], closings: [], bills: [], waChats: [], financePending: [], sales: [], cash: [], cashMoves: [], cashDays: [], proofs: [], stockLog: [],
  loaded: new Set(), since: addDays(today(), -120),
  plan: resolvePlan(null, DEFAULT_PLAN),
};
const subs = [];
let current = null;
let renderQueued = false;

export const app = {
  S,
  can(p) { return S.isAdmin || !!S.perms?.[p]; },
  has(m) { return S.plan.has(m); },
  go(hash) { location.hash = hash; },
  refresh() {
    if (renderQueued) return; renderQueued = true;
    requestAnimationFrame(() => { renderQueued = false; renderView(); });
  },
  pro(id) { return S.pros.find((p) => p.id === id); },
  service(id) { return S.services.find((s) => s.id === id); },
  client(id) { return S.clients.find((c) => c.id === id); },
  proName(id) { return app.pro(id)?.name || '—'; },
  proColor(id) { return app.pro(id)?.color || '#C2557A'; },
  activePros() { return S.pros.filter((p) => p.active !== false).sort((a, b) => (a.order ?? 99) - (b.order ?? 99) || a.name.localeCompare(b.name)); },
  visiblePros() { return app.can('agendaAll') ? app.activePros() : app.activePros().filter((p) => p.id === S.myPro); },
  bookingUrl() {
    if (BRAND.bookingUrl) return BRAND.bookingUrl;
    return new URL('agendar.html', location.href.split('#')[0].split('?')[0]).href + (DEMO ? '?demo=1' : '');
  },
  commissionFor(proId, serviceId) {
    const sp = S.staffPriv[proId] || {};
    const v = sp.serviceCommissions?.[serviceId];
    return Number(v != null && v !== '' ? v : sp.commission) || 0;
  },
};
window.__app = app; // útil para suporte/diagnóstico

// ---------------------------------------------------------------------------
async function boot() {
  const { db, auth, demo } = await initData();
  S.db = db; S.auth = auth; S.demo = demo;
  if (demo && db.store.isEmpty()) seedDemo(db, auth);
  auth.onChange(async (u) => {
    unsubscribeAll();
    S.user = u;
    if (!u) return showLogin();
    try { await loadProfile(); } catch (e) { console.error(e); showFatal(friendlyError(e)); }
  });
}

function unsubscribeAll() { while (subs.length) { try { subs.pop()(); } catch {} } S.loaded.clear(); }

async function loadProfile() {
  const me = await S.db.get('users', S.user.uid);
  if (!me) {
    const owner = await S.db.get('settings', 'owner').catch(() => null);
    if (!owner) return showFirstSetup();
    return showFatal('Seu login ainda não foi liberado. Peça à administradora para liberar seu acesso na tela Equipe.', true);
  }
  if (me.active === false) return showFatal('Seu acesso está desativado. Fale com a administradora.', true);
  applyMe(me);
  showShell();
  startSubscriptions();
}
function applyMe(me) {
  S.me = me;
  S.isAdmin = me.role === 'admin';
  S.perms = S.isAdmin ? ROLES.admin.perms : { ...(ROLES[me.role]?.perms || {}), ...(me.perms || {}) };
  S.myPro = me.professionalId || null;
}

function sub(key, unsub) { subs.push(unsub); }
function loaded(key) { S.loaded.add(key); app.refresh(); if (key === 'clients') setTimeout(syncProfiles, 1500); if (key === 'finance' || key === 'financePending') billsTick(); }
// Contas fixas: gera os lançamentos do mês (atual e próximo) assim que os dados chegam, e de hora em hora.
let billsT = null, billsTimer = null;
function billsTick() {
  if (!['finance', 'financePending', 'bills'].every((k) => S.loaded.has(k)) || !app.has('contas')) return;
  clearTimeout(billsT); billsT = setTimeout(() => ensureBills().catch((e) => console.warn('contas fixas', e)), 600);
  if (!billsTimer) billsTimer = setInterval(billsTick, 3600000);
}

function startSubscriptions() {
  const { db } = S;
  const c = app.can.bind(app);
  const err = (k) => (e) => { console.warn('Sem acesso a', k, e?.code); S.loaded.add(k); app.refresh(); };
  sub('me', db.watchDoc('users', S.user.uid, (d) => { if (d) { applyMe(d); renderNav(); app.refresh(); } }));
  sub('plan', db.watchDoc('settings', 'plan', (d) => { S.plan = resolvePlan(d, DEFAULT_PLAN); loaded('plan'); renderNav(); }, () => loaded('plan')));
  sub('salon', db.watchDoc('settings', 'salon', (d) => { S.salon = { ...DEFAULT_SALON, ...(d || {}), wa: { ...DEFAULT_SALON.wa, ...(d?.wa || {}), templates: { ...DEFAULT_SALON.wa.templates, ...(d?.wa?.templates || {}) } } }; renderBrand(); loaded('salon'); }, err('salon')));
  sub('pros', db.watch('professionals', {}, (a) => { S.pros = a; loaded('pros'); }, err('pros')));
  sub('services', db.watch('services', {}, (a) => { S.services = a; loaded('services'); }, err('services')));
  sub('lists', db.watch('lists', {}, (a) => { S.lists = a; loaded('lists'); }, err('lists')));
  sub('blocks', db.watch('blocks', { where: [['date', '>=', addDays(today(), -60)]] }, (a) => { S.blocks = a; loaded('blocks'); }, err('blocks')));
  sub('products', db.watch('products', {}, (a) => { S.products = a; loaded('products'); }, err('products')));

  if (c('team')) {
    sub('users', db.watch('users', {}, (a) => { S.users = a; loaded('users'); }, err('users')));
  }
  if (c('team') || c('checkout') || c('finance')) {
    sub('staffPriv', db.watch('staffPrivate', {}, (a) => { S.staffPriv = Object.fromEntries(a.map((x) => [x.id, x])); loaded('staffPriv'); }, err('staffPriv')));
  } else if (S.myPro) {
    sub('staffPriv', db.watchDoc('staffPrivate', S.myPro, (d) => { S.staffPriv = d ? { [d.id]: d } : {}; loaded('staffPriv'); }, err('staffPriv')));
  }
  if (c('agendaAll')) {
    sub('appts', db.watch('appointments', { where: [['date', '>=', S.since]] }, (a) => { S.appts = a; loaded('appts'); }, err('appts')));
  } else if (S.myPro) {
    sub('appts', db.watch('appointments', { where: [['professionalId', '==', S.myPro]] }, (a) => { S.appts = a; loaded('appts'); }, err('appts')));
  } else { S.appts = []; S.loaded.add('appts'); }
  if (S.demo) startDemoBot();
  if (c('clients')) {
    sub('clients', db.watch('clients', {}, (a) => { S.clients = a; loaded('clients'); linkOrphans(); }, err('clients')));
    sub('packages', db.watch('packages', {}, (a) => { S.packages = a; loaded('packages'); }, err('packages')));
  }
  sub('goals', db.watch('goals', {}, (a) => { S.goals = a; loaded('goals'); }, err('goals')));
  if ((c('clients') || c('checkout')) && app.has('fidelidade')) sub('loyalty', db.watch('loyalty', {}, (a) => { S.loyalty = a; loaded('loyalty'); }, err('loyalty')));
  if ((c('clients') || c('checkout') || c('finance')) && app.has('vales')) sub('gifts', db.watch('giftCards', {}, (a) => { S.gifts = a; loaded('gifts'); renderNav(); }, err('gifts')));
  if (c('finance')) {
    sub('finance', db.watch('finance', { where: [['date', '>=', S.since]] }, (a) => { S.finance = a; loaded('finance'); }, err('finance')));
    sub('financePending', db.watch('finance', { where: [['status', '==', 'pendente']] }, (a) => { S.financePending = a; loaded('financePending'); }, err('financePending')));
    sub('bills', db.watch('bills', {}, (a) => { S.bills = a; loaded('bills'); billsTick(); }, err('bills')));
  }
  if (c('stock')) sub('stockLog', db.watch('stockLog', { where: [['date', '>=', addDays(today(), -90)]] }, (a) => { S.stockLog = a; loaded('stockLog'); }, err('stockLog')));
  if (c('finance')) sub('proofs', db.watch('proofs', { where: [['status', '==', 'pendente']] }, (a) => { S.proofs = a; loaded('proofs'); renderNav(); }, err('proofs')));
  // caixa do dia: a admin vê todos; quem recebe vê o próprio
  sub('cashDays', db.watch('cashDays', { where: [['date', '>=', addDays(today(), -60)]] }, (a) => { S.cashDays = a; loaded('cashDays'); }, err('cashDays')));
  if (c('finance')) {
    sub('cash', db.watch('cash', { where: [['date', '>=', addDays(today(), -60)]] }, (a) => { S.cash = a; loaded('cash'); }, err('cash')));
    sub('cashMoves', db.watch('cashMoves', { where: [['date', '>=', addDays(today(), -60)]] }, (a) => { S.cashMoves = a; loaded('cashMoves'); }, err('cashMoves')));
    sub('sales', db.watch('sales', { where: [['date', '>=', S.since]] }, (a) => { S.sales = a; loaded('sales'); }, err('sales')));
  } else if (c('checkout')) {
    sub('cash', db.watch('cash', { where: [['uid', '==', S.user.uid]] }, (a) => { S.cash = a; loaded('cash'); }, err('cash')));
    sub('cashMoves', db.watch('cashMoves', { where: [['uid', '==', S.user.uid]] }, (a) => { S.cashMoves = a; loaded('cashMoves'); }, err('cashMoves')));
    sub('finance', db.watch('finance', { where: [['by', '==', S.user.uid]] }, (a) => { S.finance = a; loaded('finance'); }, err('finance')));
  }
  if (c('team') || c('finance')) {
    sub('payouts', db.watch('payouts', {}, (a) => { S.payouts = a; loaded('payouts'); }, err('payouts')));
  } else if (S.myPro) {
    sub('payouts', db.watch('payouts', { where: [['professionalId', '==', S.myPro]] }, (a) => { S.payouts = a; loaded('payouts'); }, err('payouts')));
  }
  if (c('reports') || (c('clients') && c('agendaAll'))) {
    sub('reviews', db.watch('reviews', { where: [['date', '>=', S.since]] }, (a) => { S.reviews = a; loaded('reviews'); }, err('reviews')));
  } else if (S.myPro) {
    sub('reviews', db.watch('reviews', { where: [['professionalId', '==', S.myPro]] }, (a) => { S.reviews = a; loaded('reviews'); }, err('reviews')));
  }
  if (c('agendaEdit')) {
    sub('waitlist', db.watch('waitlist', { where: [['createdAt', '>=', Date.now() - 120 * 86400000]] }, (a) => { S.waitlist = a; loaded('waitlist'); renderNav(); }, err('waitlist')));
  }
  if (c('clients')) {
    sub('intakes', db.watch('intake', { where: [['applied', '==', false]] }, (a) => { S.intakes = a; loaded('intakes'); applyIntakes(); }, err('intakes')));
  }
  if (c('team') || c('finance')) {
    sub('closings', db.watch('closings', {}, (a) => { S.closings = a; loaded('closings'); }, err('closings')));
  } else if (S.myPro) {
    sub('closings', db.watch('closings', { where: [['professionalId', '==', S.myPro]] }, (a) => { S.closings = a; loaded('closings'); }, err('closings')));
  }
  if (c('agendaEdit') && c('agendaAll')) { sweepTimer = setInterval(sweepExpiredDeposits, 60000); subs.push(() => clearInterval(sweepTimer)); setTimeout(sweepExpiredDeposits, 4000); }
  if (c('whatsapp')) {
    sub('messages', db.watch('messages', { where: [['createdAt', '>=', Date.now() - 45 * 86400000]] }, (a) => { S.messages = a; loaded('messages'); demoProcessQueue(); }, err('messages')));
    sub('waChats', db.watch('waChats', { where: [['human', '==', true]] }, (a) => { S.waChats = a; loaded('waChats'); renderNav(); }, err('waChats')));
    sub('waStatus', db.watchDoc('settings', 'waStatus', (d) => { S.waStatus = d; loaded('waStatus'); }, err('waStatus')));
  }
}

// Modo demonstração: simula o robô do servidor (confirmações e "robô online")
let demoTimer = null;
function startDemoBot() {
  if (demoTimer) return;
  const beat = () => { if (S.waStatus?.state === 'open') S.db.set('settings', 'waStatus', { workerSeen: Date.now() }, { merge: true }); };
  beat(); demoTimer = setInterval(beat, 60000);
  subs.push(S.db.watch('appointments', { where: [['date', '>=', today()]] }, (list) => {
    const w = S.salon.wa || {};
    if (!w.enabled || !w.confirm) return;
    const fresh = list.filter((a) => a.notify !== false && !a.reminders?.confirm && a.createdAt > Date.now() - 60000 && a.clientPhone && ['agendado', 'confirmado'].includes(a.status));
    if (!fresh.length) return;
    const ops = [];
    for (const a of fresh) {
      ops.push({ op: 'update', path: 'appointments', id: a.id, data: { 'reminders.confirm': Date.now() } });
      ops.push({ op: 'set', path: 'messages', id: S.db.newId('messages'), data: { to: a.clientPhone, name: a.clientName, apptId: a.id, kind: 'confirm', status: 'fila', createdAt: Date.now(), text: renderTemplate(w.templates.confirm, apptVars(a, { ...S.salon, bookingUrl: app.bookingUrl() })) } });
    }
    S.db.batch(ops).catch(() => {});
  }));
  subs.push(() => { clearInterval(demoTimer); demoTimer = null; });
}

// Agendamentos feitos online chegam sem ficha de cliente: cria/vincula automaticamente
let linking = false;
async function linkOrphans() {
  if (linking || !app.can('clients') || !S.loaded.has('appts')) return;
  const orphans = S.appts.filter((a) => !a.clientId && a.clientPhone);
  if (!orphans.length) return;
  linking = true;
  try {
    const byPhone = new Map(S.clients.map((c) => [c.phone, c]));
    const ops = [];
    for (const a of orphans.slice(0, 50)) {
      let c = byPhone.get(a.clientPhone);
      if (!c) {
        const id = S.db.newId('clients');
        c = { id, name: a.clientName, phone: a.clientPhone, createdAt: Date.now(), source: a.origin === 'online' ? 'online' : 'painel', tags: [] };
        byPhone.set(c.phone, c);
        ops.push({ op: 'set', path: 'clients', id, data: { ...c, id: undefined, ...(a.clientBirthday ? { birthday: a.clientBirthday } : {}) } });
      }
      // cliente reconhecida pelo número na página pública chega como "Ana B.": usa o nome do cadastro
      ops.push({ op: 'update', path: 'appointments', id: a.id, data: { clientId: c.id, ...(c.name && c.name !== a.clientName && /^\S+ \S\.$/.test(a.clientName || '') ? { clientName: c.name } : {}) } });
    }
    await S.db.batch(ops.map((o) => (o.data && 'id' in o.data ? { ...o, data: Object.fromEntries(Object.entries(o.data).filter(([k]) => k !== 'id')) } : o)));
  } catch (e) { console.warn('linkOrphans', e); } finally { linking = false; }
}

// Perfil mínimo público por telefone (clientIndex/{tel}): primeiro nome + inicial e data da ficha.
// Assim a página de agendamento cumprimenta "Olá, Ana B.!" sem expor mais nada da cliente.
let profBusy = false;
async function syncProfiles() {
  if (profBusy || !app.can('clients') || !S.loaded.has('clients')) return;
  const key = `jz_prof_${S.user?.uid}`; let done = {};
  try { done = JSON.parse(localStorage.getItem(key) || '{}'); } catch {}
  const ops = [];
  for (const c of S.clients) {
    if (!c.phone) continue;
    const parts = String(c.name || '').trim().split(/\s+/);
    const prof = { first: parts[0] || '', initial: (parts.length > 1 ? parts[parts.length - 1][0] : '').toUpperCase(), anamnesisAt: c.anamnesis?.updatedAt || 0 };
    const sig = `${prof.first}|${prof.initial}|${prof.anamnesisAt}`;
    if (done[c.phone] === sig) continue;
    ops.push({ op: 'set', path: 'clientIndex', id: c.phone, data: { ...prof, updatedAt: Date.now() }, merge: true });
    done[c.phone] = sig;
    if (ops.length >= (S.demo ? 2000 : 200)) break;
  }
  if (!ops.length) return;
  profBusy = true;
  try { await S.db.batch(ops); localStorage.setItem(key, JSON.stringify(done)); } catch (e) { console.warn('perfis', e?.code || e); } finally { profBusy = false; }
}

// Fichas de anamnese preenchidas online: anexa à cliente pelo WhatsApp
let applying = false;
async function applyIntakes() {
  if (applying || !S.loaded.has('clients') || !S.intakes.length) return;
  applying = true;
  try {
    const byPhone = new Map(S.clients.map((c) => [c.phone, c]));
    const ops = [];
    for (const it of S.intakes.slice(0, 30)) {
      let c = byPhone.get(it.phone);
      let cid = c?.id;
      if (!c) {
        cid = S.db.newId('clients');
        ops.push({ op: 'set', path: 'clients', id: cid, data: { name: it.name, phone: it.phone, birthday: it.birthday || '', createdAt: Date.now(), source: 'online', tags: [] } });
        byPhone.set(it.phone, { id: cid });
      }
      const newer = !c?.anamnesis || (c.anamnesis.updatedAt || 0) < (it.createdAt || 0);
      if (newer) ops.push({ op: c ? 'update' : 'set', path: 'clients', id: cid, ...(c ? { data: { anamnesis: { answers: it.answers || {}, updatedAt: it.createdAt || Date.now(), source: 'online', signedName: it.name, intakeId: it.id } } } : { merge: true, data: { anamnesis: { answers: it.answers || {}, updatedAt: it.createdAt || Date.now(), source: 'online', signedName: it.name, intakeId: it.id } } }) });
      ops.push({ op: 'update', path: 'intake', id: it.id, data: { applied: true, clientId: cid, appliedAt: Date.now() } });
    }
    if (ops.length) await S.db.batch(ops);
  } catch (e) { console.warn('applyIntakes', e); } finally { applying = false; }
}

// Pré-reservas com sinal (Pix manual) que passaram do prazo: libera o horário.
// No modo Mercado Pago quem faz isso é o robô, depois de conferir o pagamento.
let sweepTimer = null; let sweeping = false;
async function sweepExpiredDeposits() {
  if (sweeping || !S.loaded.has('appts')) return;
  const now = Date.now();
  const list = S.appts.filter((a) => a.status === 'aguardando_sinal' && a.deposit?.mode !== 'mercadopago' && a.deposit?.expiresAt && a.deposit.expiresAt < now - 60000);
  if (!list.length) return;
  sweeping = true;
  try {
    for (const a of list.slice(0, 10)) {
      const locks = await S.db.list('publicSlots', { where: [['professionalId', '==', a.professionalId], ['date', '==', a.date]] });
      const ops = [{ op: 'update', path: 'appointments', id: a.id, data: { status: 'cancelado', cancelledBy: 'sistema', cancelReason: 'Sinal não pago no prazo', cancelledAt: now, 'deposit.status': 'expirado' } }, ...lockDeleteOps(a, locks)];
      if (a.clientPhone) ops.push({ op: 'set', path: `clientIndex/${a.clientPhone}/bookings`, id: a.id, data: { status: 'cancelado' }, merge: true });
      await S.db.batch(ops);
    }
  } catch (e) { console.warn('sweepExpiredDeposits', e); } finally { sweeping = false; }
}

// ---------------------------------------------------------------------------
// Telas: login, primeira configuração, erro
// ---------------------------------------------------------------------------
const root = () => document.getElementById('root');
const INTRO = intro({ name: BRAND.name || 'July Zanin', sub: BRAND.tagline, key: 'jz_intro_app', art: !!BRAND.art });
function hideSplash() { document.getElementById('splash')?.remove(); INTRO.done(); }

function showLogin() {
  hideSplash();
  document.body.className = 'login-body';
  root().innerHTML = `
    <div class="login">
      <div class="login-art" aria-hidden="true">
        <div class="art-inner">
          ${BRAND.art ? `<img class="art-logo" src="${BRAND.art.logo}" alt="">` : `<div class="brand-mark big">${esc(initialsOf(BRAND.name))}</div>
          <h2 class="display">${esc(BRAND.name)}</h2>
          <p>${esc(BRAND.tagline)}</p>`}
          <ul class="art-list">
            <li>${icon('calendar')} Agenda de toda a equipe em tempo real</li>
            <li>${icon('whatsapp')} Confirmações e lembretes no WhatsApp</li>
            <li>${icon('chart')} Financeiro, comissões e relatórios</li>
          </ul>
        </div>
      </div>
      <form class="login-card" id="login-form" novalidate>
        <div class="brand">${brandMark(BRAND.name)}<div><div class="brand-name">${esc(BRAND.name)}</div><div class="brand-sub">Painel de gestão</div></div></div>
        <h1>Entrar</h1>
        <label class="field"><span>E-mail</span><input name="email" type="email" autocomplete="username" required></label>
        <label class="field"><span>Senha</span><input name="pass" type="password" autocomplete="current-password" required></label>
        <p class="err-text" id="login-err" role="alert"></p>
        <button class="btn btn-primary btn-lg btn-block" type="submit">Entrar</button>
        <button class="btn btn-ghost btn-block" type="button" id="forgot">Esqueci minha senha</button>
        ${S.demo ? `
          <div class="demo-box">
            <b>${icon('sparkle', 16)} Modo demonstração</b>
            <p class="small muted">Dados de exemplo salvos só neste navegador. Entre como:</p>
            <div class="stack" style="gap:6px">${DEMO_ACCOUNTS.map((a) => `<button type="button" class="btn btn-soft btn-sm btn-block" data-demo="${a.email}">${esc(a.label)}</button>`).join('')}</div>
          </div>` : ''}
      </form>
    </div>`;
  const f = document.getElementById('login-form');
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = f.querySelector('[type=submit]');
    const errEl = document.getElementById('login-err');
    errEl.textContent = '';
    await busy(btn, async () => {
      try { await S.auth.signIn(f.email.value, f.pass.value); }
      catch (err) { errEl.textContent = friendlyError(err); }
    });
  });
  f.querySelectorAll('[data-demo]').forEach((b) => b.addEventListener('click', () => { f.email.value = b.dataset.demo; f.pass.value = 'demo'; f.requestSubmit(); }));
  document.getElementById('forgot').addEventListener('click', async () => {
    const email = f.email.value.trim();
    if (!email) { document.getElementById('login-err').textContent = 'Digite seu e-mail acima e toque em "Esqueci minha senha".'; return; }
    try { await S.auth.resetPassword(email); toast('Enviamos um link de redefinição para o seu e-mail.'); }
    catch (err) { document.getElementById('login-err').textContent = friendlyError(err); }
  });
}
/** Marca do salão: o símbolo da logo quando existe, senão as iniciais. */
function brandMark(name) {
  return BRAND.art ? `<img class="brand-sym" src="${BRAND.art.symbol}" alt="">` : `<div class="brand-mark">${esc(initialsOf(name))}</div>`;
}
function initialsOf(n) { const p = String(n).trim().split(/\s+/); return ((p[0]?.[0] || '') + (p[1]?.[0] || '')).toUpperCase(); }

function showFatal(msg, withLogout) {
  hideSplash();
  root().innerHTML = `<div class="center-screen"><div class="card card-pad stack" style="max-width:440px;text-align:center">
    ${icon('lock', 36, 'pink')}<h2>Acesso pendente</h2><p class="muted">${esc(msg)}</p>
    ${withLogout ? '<button class="btn btn-ghost" id="lo">Sair</button>' : '<button class="btn btn-primary" onclick="location.reload()">Tentar de novo</button>'}
  </div></div>`;
  document.getElementById('lo')?.addEventListener('click', () => S.auth.signOut());
}

function showFirstSetup() {
  hideSplash();
  root().innerHTML = `<div class="center-screen"><form class="card card-pad stack" id="fs" style="max-width:520px;width:100%">
    <div class="brand">${brandMark(BRAND.name)}<div><div class="brand-name">Configuração inicial</div><div class="brand-sub">primeiro acesso</div></div></div>
    <p class="muted">Este login será a <b>administradora</b> do salão, com acesso total. Depois você cadastra a equipe e libera o acesso de cada uma.</p>
    <label class="field"><span>Nome do salão</span><input name="salon" value="${esc(BRAND.name)}" required></label>
    <label class="field"><span>Seu nome</span><input name="name" required placeholder="Ex.: July Zanin"></label>
    <label class="check"><input type="checkbox" name="isPro" checked> Eu também atendo clientes (criar minha agenda)</label>
    <button class="btn btn-primary btn-lg" type="submit">Começar</button>
  </form></div>`;
  const f = document.getElementById('fs');
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    await busy(f.querySelector('button'), async () => {
      try {
        const uid = S.user.uid; const name = f.name.value.trim();
        const proId = f.isPro.checked ? S.db.newId('professionals') : null;
        const ops = [
          { op: 'set', path: 'settings', id: 'owner', data: { uid, createdAt: Date.now() } },
          { op: 'set', path: 'users', id: uid, data: { name, email: S.user.email, role: 'admin', professionalId: proId, active: true, perms: ROLES.admin.perms, createdAt: Date.now() } },
          { op: 'set', path: 'settings', id: 'salon', data: { ...DEFAULT_SALON, name: f.salon.value.trim() } },
        ];
        if (proId) {
          ops.push({ op: 'set', path: 'professionals', id: proId, data: { name, title: 'Proprietária', color: '#E07A9B', active: true, bookable: true, order: 0, hours: DEFAULT_HOURS, dateHours: {}, userUid: uid } });
          ops.push({ op: 'set', path: 'staffPrivate', id: proId, data: { phone: '', commission: 0, serviceCommissions: {} } });
        }
        await S.db.batch(ops);
        await loadProfile();
        toast('Tudo pronto! Agora cadastre serviços e equipe.');
      } catch (err) { toast(friendlyError(err), 'err'); }
    });
  });
}

// ---------------------------------------------------------------------------
// Estrutura do painel
// ---------------------------------------------------------------------------
function showShell() {
  hideSplash();
  document.body.className = '';
  root().innerHTML = `
    ${S.demo ? `<div class="demo-bar">Modo demonstração — os dados ficam só neste navegador. <button id="demo-reset">Restaurar dados de exemplo</button></div>` : ''}
    <div class="app" id="app">
      <aside class="side" id="side">
        <div class="brand" id="brand"></div>
        <nav class="nav" id="nav" aria-label="Menu principal"></nav>
        <div class="side-foot">
          <button class="install-btn hidden" id="install-btn">${icon('install', 17)} Instalar o app neste aparelho</button>
          <div class="me" id="me-box"></div>
        </div>
      </aside>
      <div class="scrim" id="scrim"></div>
      <div class="main">
        <header class="top" id="top">
          <button class="icon-btn menu-btn" id="menu-btn" aria-label="Abrir menu">${icon('menu', 22)}</button>
          <div class="grow"><h1 id="v-title"></h1><div class="sub" id="v-sub"></div></div>
          <div class="actions" id="v-actions"></div>
          <button class="icon-btn help-btn hidden" id="tour-btn" title="Rever o tour desta tela" aria-label="Rever o tour desta tela">?</button>
        </header>
        <main class="page" id="view" tabindex="-1"></main>
      </div>
      <nav class="bottom-nav" id="bnav" aria-label="Atalhos"></nav>
    </div>`;
  document.getElementById('menu-btn').onclick = () => document.getElementById('app').classList.toggle('nav-open');
  document.getElementById('tour-btn').onclick = () => screenTour(app, current?.id);
  document.getElementById('scrim').onclick = () => document.getElementById('app').classList.remove('nav-open');
  document.getElementById('demo-reset')?.addEventListener('click', async () => {
    if (!(await confirmDialog({ title: 'Restaurar demonstração', text: 'Apaga tudo o que você mexeu e volta aos dados de exemplo.', ok: 'Restaurar' }))) return;
    S.db.store.reset(); seedDemo(S.db, S.auth); location.reload();
  });
  window.addEventListener('scroll', () => document.getElementById('top')?.classList.toggle('scrolled', scrollY > 4), { passive: true });
  renderBrand(); renderNav(); setupInstall();
  if (!location.hash || location.hash === '#') location.hash = '#/inicio';
  renderView(true);
}

function setupInstall() {
  const b = document.getElementById('install-btn');
  if (!b || isStandalone() || S.demo && window.self !== window.top) return;
  const upd = () => b.classList.toggle('hidden', !(canInstall() || isIOS()));
  upd(); onInstallChange(upd);
  b.onclick = async () => {
    if (canInstall()) { if (await promptInstall()) toast('App instalado! Procure o ícone na tela inicial.'); return; }
    modal({ title: 'Instalar no iPhone', size: 'sm', body: `<ol class="stack" style="padding-left:18px"><li>Abra este endereço no <b>Safari</b>.</li><li>Toque em <b>Compartilhar</b> (quadrado com seta).</li><li>Escolha <b>Adicionar à Tela de Início</b>.</li></ol>`, footer: '<button class="btn btn-primary" data-close>Entendi</button>' });
  };
}

function renderBrand() {
  const b = document.getElementById('brand');
  if (!b) return;
  b.innerHTML = `${brandMark(S.salon.name || BRAND.name)}<div><div class="brand-name">${esc(S.salon.name || BRAND.name)}</div><div class="brand-sub">${esc(S.salon.tagline || BRAND.tagline)}</div></div>`;
  document.title = `${S.salon.name || BRAND.name} — Painel`;
}

function allowed(v) { return !v.perm || v.perm(app); }
const locked = (v) => v.module && !app.has(v.module);
export function upsell(mod, text = '') {
  const p = PLANS[planFor(mod)];
  return `<div class="card card-pad center upsell">${icon('crown', 40)}<h2 class="mt-s">${esc(MODULES[mod]?.label || 'Recurso')}</h2>
    <p class="muted mt-s">${text || 'Este recurso não faz parte do seu plano atual.'}</p>
    <p class="mt"><span class="badge pink">Disponível no plano ${esc(p.label)}</span></p>
    <p class="small muted mt">Seu plano: <b>${esc(S.plan.label)}</b>. Para mudar de plano, fale com o suporte.</p></div>`;
}

function renderNav() {
  const nav = document.getElementById('nav');
  if (!nav) return;
  const hash = (location.hash.split('/')[1] || 'inicio').split('?')[0];
  const byId = Object.fromEntries(VIEWS.map((v) => [v.id, v]));
  nav.innerHTML = NAV.map((g) => {
    const items = g.ids.map((id) => byId[id]).filter((v) => v && allowed(v));
    if (!items.length) return '';
    return `${g.sec ? `<div class="nav-sec">${g.sec}</div>` : '<div style="height:6px"></div>'}${items.map((v) => locked(v) ? `<a href="#/${v.id}" class="locked ${hash === v.id ? 'on' : ''}" title="Disponível no plano ${PLANS[planFor(v.module)].label}">${icon(v.icon, 19)}<span>${v.title}</span>${icon('crown', 14, 'nav-lock')}</a>` : `<a href="#/${v.id}" class="${hash === v.id ? 'on' : ''}">${icon(v.icon, 19)}<span>${v.title}</span>${v.badge ? v.badge(app) || '' : ''}</a>`).join('')}`;
  }).join('');
  const bn = document.getElementById('bnav');
  const quick = ['inicio', 'agenda', 'clientes', app.can('finance') ? 'financeiro' : 'comissoes'].map((id) => byId[id]).filter((v) => v && allowed(v) && !locked(v));
  bn.innerHTML = quick.map((v) => `<a href="#/${v.id}" class="${hash === v.id ? 'on' : ''}">${icon(v.icon, 22)}<span>${v.short || v.title}</span></a>`).join('') + `<a href="#" id="bn-more">${icon('menu', 22)}<span>Menu</span></a>`;
  document.getElementById('bn-more').onclick = (e) => { e.preventDefault(); document.getElementById('app').classList.add('nav-open'); };
  const me = document.getElementById('me-box');
  const role = ROLES[S.me?.role]?.label || '';
  me.innerHTML = `${avatar(S.me?.name, app.pro(S.myPro)?.color || '#C2557A', 38)}<div class="who"><b class="ellipsis">${esc(S.me?.name || '')}</b><span>${esc(role)}</span></div>
    <button class="icon-btn" id="logout" title="Sair" aria-label="Sair">${icon('logout')}</button>`;
  document.getElementById('logout').onclick = async () => { if (await confirmDialog({ title: 'Sair', text: 'Deseja sair do painel?', ok: 'Sair' })) S.auth.signOut(); };
}

function renderView(scrollTop = false) {
  const el = document.getElementById('view');
  if (!el) return;
  const [, id = 'inicio', ...rest] = location.hash.replace(/\?.*$/, '').split('/');
  const params = Object.fromEntries(new URLSearchParams(location.hash.split('?')[1] || ''));
  let v = VIEWS.find((x) => x.id === id) || vInicio;
  if (!allowed(v)) v = vInicio;
  let fresh = false;
  if (current !== v) { current = v; scrollTop = true; fresh = true; }
  document.getElementById('v-title').textContent = v.title;
  const sub = document.getElementById('v-sub'); sub.textContent = v.subtitle ? v.subtitle(app) : '';
  // preserva foco/cursor durante re-renderização em tempo real
  const ae = document.activeElement;
  const focusId = ae && el.contains(ae) && ae.id ? ae.id : null;
  const selStart = focusId && 'selectionStart' in ae ? ae.selectionStart : null;
  const scrollers = [...el.querySelectorAll('[data-keep-scroll]')].map((s) => [s.dataset.keepScroll, s.scrollTop, s.scrollLeft]);
  try {
    const actions = document.getElementById('v-actions');
    if (locked(v)) { actions.innerHTML = ''; el.innerHTML = upsell(v.module); }
    else {
      actions.innerHTML = v.actions ? v.actions(app) : '';
      v.render(el, app, { rest, params });
      v.bindActions?.(actions, app);
    }
  } catch (e) {
    console.error(e);
    el.innerHTML = `<div class="alert err">${icon('alert')} Erro ao mostrar esta tela: ${esc(e.message)}</div>`;
  }
  for (const [k, t, l] of scrollers) { const s = el.querySelector(`[data-keep-scroll="${k}"]`); if (s) { s.scrollTop = t; s.scrollLeft = l; } }
  if (focusId) { const f = document.getElementById(focusId); if (f) { f.focus(); if (selStart != null) try { f.setSelectionRange(selStart, selStart); } catch {} } }
  if (scrollTop) window.scrollTo(0, 0);
  if (fresh) { el.classList.remove('fx-view'); void el.offsetWidth; el.classList.add('fx-view'); stagger(el, '.kpis > .kpi, .dash-grid > .card', { step: 40, max: 10 }); }
  document.getElementById('tour-btn')?.classList.toggle('hidden', locked(v) || !hasScreenTour(app, v.id));
  renderNav();
  document.getElementById('app')?.classList.remove('nav-open');
}

window.addEventListener('hashchange', () => { closeAllModals(); renderView(true); });
registerSW();
boot().catch((e) => { console.error(e); showFatal('Não foi possível carregar o sistema. Verifique sua conexão. (' + (e.message || e) + ')'); });

export { DOW, fmtDate, PERMS };
