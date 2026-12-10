// Robô do WhatsApp — July Zanin
// Liga o Firebase (agenda) à Evolution API (WhatsApp): confirmações, lembretes,
// respostas 1/2, avisos à equipe, aniversários, campanhas, conexão por QR code,
// sinal via Pix (Mercado Pago ou chave própria), lista de espera, retorno e pesquisa de satisfação.
import http from 'node:http';
import { readFileSync } from 'node:fs';
import { initializeApp, cert } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { Evolution } from './evolution.js';
import { MercadoPago } from './mercadopago.js';
import { pixPayload } from './pix.js';
import { menuStep, MENU_TEMPLATES } from './menu.js';
import { resolvePlan } from './plans.js';
import { Push } from './push.js';
import { GCal } from './gcal.js';
import { Backup } from './backup.js';

// ---------------------------------------------------------------------------
// Configuração
// ---------------------------------------------------------------------------
const env = (k, d) => process.env[k] ?? d;
const CFG = {
  evoUrl: env('EVOLUTION_URL', 'http://evolution-api:8080'),
  evoKey: env('EVOLUTION_API_KEY'),
  instance: env('INSTANCE_NAME', 'salao'),
  webhookToken: env('WEBHOOK_TOKEN', ''),
  webhookBase: env('WEBHOOK_BASE', 'http://robo:3000'),
  port: Number(env('PORT', 3000)),
  bookingUrl: env('BOOKING_URL', ''),
  credentials: env('GOOGLE_APPLICATION_CREDENTIALS', '/app/service-account.json'),
  campaignDailyCap: Number(env('CAMPAIGN_DAILY_CAP', 150)),
  dryRun: env('DRY_RUN', '') === '1',
  mpToken: env('MP_ACCESS_TOKEN', ''),
  mpPayerEmail: env('MP_PAYER_EMAIL', ''),
  mpBase: env('MP_API_URL', 'https://api.mercadopago.com'),
  defaultPlan: env('PLAN_DEFAULT', 'plus'),
};
if (!CFG.evoKey) { console.error('Falta EVOLUTION_API_KEY'); process.exit(1); }
const EVENTS = ['MESSAGES_UPSERT', 'CONNECTION_UPDATE', 'QRCODE_UPDATED'];

const log = {
  info: (...a) => console.log(new Date().toISOString(), '[info]', ...a),
  warn: (...a) => console.warn(new Date().toISOString(), '[warn]', ...a),
  error: (...a) => console.error(new Date().toISOString(), '[erro]', ...a),
};

const SA = process.env.FIRESTORE_EMULATOR_HOST ? null : JSON.parse(readFileSync(CFG.credentials, 'utf8'));
if (!SA) initializeApp({ projectId: process.env.GCLOUD_PROJECT || 'demo-test' }); // testes locais
else initializeApp({ credential: cert(SA) });
const db = getFirestore();
db.settings({ ignoreUndefinedProperties: true });
const evo = new Evolution({ url: CFG.evoUrl, apiKey: CFG.evoKey, instance: CFG.instance, log });
const backup = new Backup({ db, log });
const push = new Push({ db, log, bookingUrl: CFG.bookingUrl });
const gcal = new GCal({ db, log, credentials: SA, panelUrl: CFG.bookingUrl ? CFG.bookingUrl.replace(/agendar\.html.*$/, 'index.html') : '' });
const mp = new MercadoPago({ token: CFG.mpToken, payerEmail: CFG.mpPayerEmail, log, base: CFG.mpBase });

// ---------------------------------------------------------------------------
// Utilitários (mesma lógica do site)
// ---------------------------------------------------------------------------
const pad = (n) => String(n).padStart(2, '0');
const ymd = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (s, n) => { const [y, m, d] = s.split('-').map(Number); const x = new Date(y, m - 1, d + n); return ymd(x); };
const DOW = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
const fmtDate = (s) => { const [y, m, d] = s.split('-'); return `${d}/${m}/${y}`; };
const apptTime = (a) => new Date(`${a.date}T${a.start}:00`).getTime();
const firstName = (n) => String(n || '').trim().split(/\s+/)[0] || '';
const money = (v) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(v) || 0);
const phoneKey = (s) => { let d = String(s || '').replace(/\D/g, ''); if (d.length === 10 || d.length === 11) d = '55' + d; return d; };
// chave de comparação tolerante ao 9º dígito: DDD + últimos 8 dígitos
const phoneMatch = (s) => { const d = phoneKey(s); return d.length >= 12 ? d.slice(2, 4) + d.slice(-8) : d; };
const render = (tpl, v) => String(tpl || '').replace(/\{(\w+)\}/g, (m, k) => (v[k] != null ? String(v[k]) : m));
const toMin = (t) => { const [h, m] = String(t || '0:0').split(':').map(Number); return h * 60 + (m || 0); };
const daysBetween = (a, b) => Math.round((new Date(`${b}T12:00:00`) - new Date(`${a}T12:00:00`)) / 86400000);
// agendamento com vários serviços: um documento por serviço com o mesmo groupId (o 1º é o "líder")
// link pessoal do horário (número + id aleatório): só quem recebeu no WhatsApp consegue abrir
const mineLink = (phone, ids) => `${CFG.bookingUrl || S.salon.bookingUrl || ''}#h=${phoneKey(phone)}.${ids.join(',')}`;
const groupOf = (a) => (a?.groupId ? [...S.appts.values()].filter((x) => x.groupId === a.groupId).sort((x, y) => (x.groupIndex || 0) - (y.groupIndex || 0)) : [a]);
const companion = (a) => !!a?.groupId && (a.groupIndex || 0) > 0;
const vars = (a, salon) => (a?.groupId && !companion(a) ? groupVars(a, salon) : baseVars(a, salon));
function groupVars(a, salon) {
  const g = groupOf(a).filter((x) => x.status !== 'cancelado'); const v = baseVars(a, salon);
  if (g.length < 2) return v;
  const pros = [...new Set(g.map((x) => x.professionalName).filter(Boolean))];
  return { ...v, link_horario: mineLink(a.clientPhone, g.map((x) => x.id)), servico: a.groupLabel || g.map((x) => x.serviceName).join(' + '), profissional: pros.join(' e '), valor: money(g.reduce((t, x) => t + (Number(x.price) || 0), 0)), valor_sinal: money(g.reduce((t, x) => t + (Number(x.deposit?.amount) || 0), 0)), fim: g[g.length - 1].end || '' };
}
const baseVars = (a, salon) => ({
  nome: firstName(a.clientName), nome_completo: a.clientName || '', servico: a.serviceName || '', profissional: a.professionalName || '',
  data: a.date ? fmtDate(a.date) : '', dia_semana: a.date ? DOW[new Date(`${a.date}T12:00:00`).getDay()] : '', hora: a.start || '',
  valor: a.price != null ? money(a.price) : '', salao: salon.name || '', endereco: salon.address || '', telefone_salao: salon.phone || '',
  link: CFG.bookingUrl || salon.bookingUrl || '',
  valor_sinal: a.deposit?.amount != null ? money(a.deposit.amount) : '',
  link_horario: a.id && a.clientPhone ? mineLink(a.clientPhone, [a.id]) : (CFG.bookingUrl || salon.bookingUrl || ''),
  link_avaliacao: salon.googleReviewUrl || '',
});
const hourNow = () => new Date().getHours() + new Date().getMinutes() / 60;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rand = (a, b) => a + Math.random() * (b - a);

// ---------------------------------------------------------------------------
// Estado em memória (alimentado em tempo real pelo Firestore)
// ---------------------------------------------------------------------------
const DEFAULT_WA = { enabled: false, confirm: true, reminder24: true, reminder2h: true, reminder2hHours: 2, cancel: true, replies: true, afterVisit: false, afterVisitHours: 3, survey: true, birthday: false, returnReminder: false, waitlist: true, deposit: true, staffNew: true, staffCancel: true, menu: true, menuHumanHours: 12, ai: false, templates: {} };
const S = { salon: { name: '' }, wa: DEFAULT_WA, appts: new Map(), staff: new Map(), clients: new Map(), services: new Map(), pros: new Map(), waitlist: new Map(), payments: new Map(), state: 'close', installedAt: null, ready: false };

const waStatusRef = db.doc('settings/waStatus');
async function setStatus(data) { await waStatusRef.set({ ...data, workerSeen: Date.now(), updatedAt: Date.now() }, { merge: true }); }

// O plano contratado desliga recursos sem mudar o código (settings/plan).
let PLAN = resolvePlan(null, CFG.defaultPlan);
function applyWa() {
  const w = { ...DEFAULT_WA, ...(S.salon.wa || {}), templates: { ...(S.salon.wa?.templates || {}) } };
  if (!PLAN.has('waMenu')) w.menu = false;
  if (!PLAN.has('satisfacao')) w.survey = false;
  if (!PLAN.has('campanhas')) { w.birthday = false; w.returnReminder = false; }
  if (!PLAN.has('espera')) w.waitlist = false;
  if (!PLAN.has('pix')) w.deposit = false;
  if (!PLAN.has('whatsapp')) w.enabled = false;
  S.wa = w;
}
function watch() {
  db.doc('settings/plan').onSnapshot((d) => { PLAN = resolvePlan(d.data(), CFG.defaultPlan); applyWa(); }, (e) => log.error('plano', e.message));
  db.doc('settings/salon').onSnapshot((d) => {
    S.salon = d.data() || {};
    applyWa();
  }, (e) => log.error('salon', e.message));
  // agendamentos da última semana em diante (pós-atendimento e pesquisa de satisfação)
  const from = addDays(ymd(), -7);
  db.collection('appointments').where('date', '>=', from).onSnapshot((snap) => {
    for (const ch of snap.docChanges()) {
      if (ch.type === 'removed') S.appts.delete(ch.doc.id);
      else S.appts.set(ch.doc.id, { id: ch.doc.id, ...ch.doc.data() });
    }
    S.ready = true;
  }, (e) => log.error('appointments', e.message));
  db.collection('gcalLinks').onSnapshot((snap) => { S.gcalLinks = new Map(snap.docs.map((d) => [d.id, d.data()])); }, (e) => log.error('gcalLinks', e.message));
  db.collection('staffPrivate').onSnapshot((snap) => { S.staff = new Map(snap.docs.map((d) => [d.id, d.data()])); }, (e) => log.error('staffPrivate', e.message));
  db.collection('clients').onSnapshot((snap) => {
    S.clients = new Map(snap.docs.map((d) => [d.id, { id: d.id, ...d.data() }]));
  }, (e) => log.error('clients', e.message));
  db.collection('services').onSnapshot((snap) => { S.services = new Map(snap.docs.map((d) => [d.id, { id: d.id, ...d.data() }])); }, (e) => log.error('services', e.message));
  db.collection('professionals').onSnapshot((snap) => { S.pros = new Map(snap.docs.map((d) => [d.id, { id: d.id, ...d.data() }])); }, (e) => log.error('professionals', e.message));
  db.collection('waitlist').where('status', 'in', ['ativa', 'avisada']).onSnapshot((snap) => {
    for (const ch of snap.docChanges()) { if (ch.type === 'removed') S.waitlist.delete(ch.doc.id); else S.waitlist.set(ch.doc.id, { id: ch.doc.id, ...ch.doc.data() }); }
  }, (e) => log.error('waitlist', e.message));
  db.collection('linkReq').onSnapshot((snap) => {
    for (const ch of snap.docChanges()) if (ch.type === 'added') onLinkRequest(ch.doc).catch((e) => log.error('link meus horários', e.message));
  }, (e) => log.error('linkReq', e.message));
  db.collection('proofs').where('status', 'in', ['aprovado', 'recusado']).onSnapshot((snap) => {
    for (const ch of snap.docChanges()) if (ch.type !== 'removed' && !ch.doc.data().notified) proofDecided(ch.doc).catch((e) => log.error('comprovante decidido', e.message));
  }, (e) => log.error('proofs', e.message));
  db.collection('proofs').where('status', '==', 'pendente').onSnapshot((snap) => {
    for (const ch of snap.docChanges()) if (ch.type === 'added') proofPushed(ch.doc).catch((e) => log.error('push comprovante', e.message));
  }, (e) => log.error('proofs pendentes', e.message));
  db.collection('waCommands').where('status', '==', 'pendente').onSnapshot((snap) => {
    for (const ch of snap.docChanges()) if (ch.type === 'added') handleCommand(ch.doc).catch((e) => log.error('cmd', e.message));
  }, (e) => log.error('waCommands', e.message));
  db.collection('messages').where('status', '==', 'fila').onSnapshot((snap) => {
    for (const ch of snap.docChanges()) if (ch.type !== 'removed') enqueue({ id: ch.doc.id, ...ch.doc.data() });
  }, (e) => log.error('messages', e.message));
}

// ---------------------------------------------------------------------------
// Fila de envio (uma mensagem por vez, com intervalos humanos)
// ---------------------------------------------------------------------------
const queue = []; const queued = new Set(); let sending = false; let campaignSentToday = { day: ymd(), n: 0 };
function enqueue(m) {
  if (queued.has(m.id)) return;
  queued.add(m.id); queue.push(m);
  queue.sort((a, b) => (a.kind === 'campanha') - (b.kind === 'campanha') || (a.createdAt || 0) - (b.createdAt || 0));
  pump();
}
async function pump() {
  if (sending) return; sending = true;
  try {
    while (queue.length) {
      if (S.state !== 'open') { await sleep(15000); continue; }
      const idx = queue.findIndex((m) => m.kind !== 'campanha' || campaignAllowed());
      if (idx < 0) { await sleep(60000); continue; }
      const m = queue.splice(idx, 1)[0];
      const ok = await sendOne(m);
      queued.delete(m.id);
      await sleep(m.kind === 'campanha' ? rand(20000, 40000) : rand(2500, 6000));
      if (!ok) continue;
    }
  } finally { sending = false; }
}
function campaignAllowed() {
  if (campaignSentToday.day !== ymd()) campaignSentToday = { day: ymd(), n: 0 };
  const h = hourNow();
  return h >= 9 && h < 20 && campaignSentToday.n < CFG.campaignDailyCap;
}
async function sendOne(m) {
  const ref = db.collection('messages').doc(m.id);
  // trava contra envio duplicado
  const claimed = await db.runTransaction(async (tx) => {
    const d = await tx.get(ref);
    if (!d.exists || d.data().status !== 'fila') return false;
    tx.update(ref, { status: 'enviando', claimedAt: Date.now() });
    return true;
  });
  if (!claimed) return false;
  try {
    if (!m.to || !m.text) throw new Error('mensagem sem destino ou texto');
    if (CFG.dryRun) log.info('[DRY_RUN]', m.to, m.text.slice(0, 60));
    else await evo.sendText(phoneKey(m.to), m.text);
    rememberSent(m.to, m.text);
    await ref.update({ status: 'enviado', sentAt: Date.now() });
    if (m.kind === 'campanha') campaignSentToday.n++;
    log.info('enviado', m.kind, m.to);
    return true;
  } catch (e) {
    const tries = (m.tries || 0) + 1;
    const fatal = /exists|não existe|not exist/i.test(e.message);
    log.warn('falha envio', m.to, e.message);
    const msg = fatal ? 'Número sem WhatsApp' : e.message.slice(0, 300);
    if (!fatal && tries < 3) {
      await sleep(30000 * tries);
      await ref.update({ status: 'fila', tries, error: msg }); // volta para a fila (o listener reenfileira)
    } else await ref.update({ status: 'erro', tries, error: msg });
    return false;
  }
}
async function queueMsg(data) {
  return db.collection('messages').add({ status: 'fila', createdAt: Date.now(), by: 'robo', ...data });
}

// ---------------------------------------------------------------------------
// Automações (verificadas a cada minuto)
// ---------------------------------------------------------------------------
function optedOut(a) {
  if (a.notify === false) return true;
  const c = a.clientId ? S.clients.get(a.clientId) : null;
  return !!c?.waOptOut;
}
async function markAndSend(a, flag, msg) {
  // marca primeiro (transação) para nunca enviar duas vezes
  const ref = db.collection('appointments').doc(a.id);
  const ok = await db.runTransaction(async (tx) => {
    const d = await tx.get(ref);
    if (!d.exists || d.data().reminders?.[flag]) return false;
    tx.update(ref, { [`reminders.${flag}`]: Date.now() });
    return true;
  });
  if (!ok) return;
  a.reminders = { ...(a.reminders || {}), [flag]: Date.now() };
  if (msg) await queueMsg({ apptId: a.id, clientId: a.clientId || null, ...msg });
}

// Notificações no aparelho da equipe (independe do WhatsApp estar ligado)
async function pushTick() {
  if (!S.ready || !S.installedAt || !push.ready || !PLAN.has('push')) return;
  const now = Date.now();
  for (const a of S.appts.values()) {
    const r = a.reminders || {}; const at = apptTime(a);
    try {
      if (a.origin === 'online' && ['agendado', 'confirmado', 'aguardando_sinal'].includes(a.status) && !r.pushNew && (a.createdAt || 0) >= S.installedAt && now - (a.createdAt || 0) < 6 * 3600000 && at > now && !companion(a)) {
        await markAndSend(a, 'pushNew', null);
        await push.notify('novo', { proId: a.professionalId, tag: `ap_${a.id}`, title: `Novo agendamento: ${firstName(a.clientName)}`, body: `${a.serviceName} com ${firstName(a.professionalName)} · ${fmtDate(a.date)} às ${a.start}${a.status === 'aguardando_sinal' ? ' (aguardando sinal)' : ''}` });
      }
      if (a.status === 'cancelado' && a.cancelledBy === 'cliente' && !r.pushCancel && (a.cancelledAt || 0) >= S.installedAt && at > now) {
        await markAndSend(a, 'pushCancel', null);
        await push.notify('cancel', { proId: a.professionalId, tag: `ap_${a.id}`, title: `Cancelou: ${firstName(a.clientName)}`, body: `${a.serviceName} · ${fmtDate(a.date)} às ${a.start}. O horário ficou livre.` });
      }
    } catch (e) { log.error('push', a.id, e.message); }
  }
}
async function proofPushed(doc) {
  const p = doc.data();
  if (p.pushed || !push.ready || !PLAN.has('push') || (p.createdAt || 0) < (S.installedAt || 0)) return;
  const ok = await db.runTransaction(async (tx) => { const d = await tx.get(doc.ref); if (!d.exists || d.data().pushed) return false; tx.update(doc.ref, { pushed: Date.now() }); return true; });
  if (ok) await push.notify('proof', { tag: `pf_${doc.id}`, title: 'Comprovante de Pix para conferir', body: `${p.clientName || 'Cliente'}${p.serviceName ? ` · ${p.serviceName}` : ''}. Confira no banco antes de aprovar.` });
}

async function automations() {
  if (!S.ready || !S.wa.enabled || !S.installedAt) return;
  const now = Date.now(); const h = hourNow(); const t = S.wa.templates; const salon = S.salon;
  for (const a of S.appts.values()) {
    const at = apptTime(a); const r = a.reminders || {}; const v = vars(a, salon);
    const active = ['agendado', 'confirmado'].includes(a.status);
    const created = a.createdAt || 0;
    const comp = companion(a); // 2º serviço em diante do mesmo agendamento: a cliente recebe uma mensagem só (a do 1º)
    const fresh = created >= S.installedAt; // nunca dispara para agendamentos antigos à instalação
    try {
      // 1) confirmação ao agendar
      if (S.wa.confirm && !comp && active && fresh && !r.confirm && at > now && a.clientPhone && !optedOut(a) && now - created < 6 * 3600000) {
        await markAndSend(a, 'confirm', { to: a.clientPhone, name: a.clientName, kind: 'confirm', text: render(t.confirm, v) });
      }
      // 2) aviso à profissional (agendamento online)
      if (S.wa.staffNew && active && fresh && a.origin === 'online' && !r.staffNew && at > now) {
        const ph = S.staff.get(a.professionalId)?.phone;
        if (ph) await markAndSend(a, 'staffNew', { to: ph, name: a.professionalName, kind: 'staffNew', text: render(t.staffNew, v) });
        else await markAndSend(a, 'staffNew', null);
      }
      // 3) lembrete da véspera (entre 24h e 3h antes, das 8h às 20h, se não acabou de marcar)
      if (S.wa.reminder24 && !comp && active && !r.r24 && a.clientPhone && !optedOut(a) && at - now <= 24 * 3600000 && at - now > 3 * 3600000 && h >= 8 && h < 20.5) {
        if (at - created < 26 * 3600000) await markAndSend(a, 'r24', null); // marcou há pouco: já recebeu a confirmação
        else await markAndSend(a, 'r24', { to: a.clientPhone, name: a.clientName, kind: 'reminder24', text: render(t.reminder24, v) });
      }
      // 4) lembrete no dia (X horas antes)
      const hh = Math.max(1, Number(S.wa.reminder2hHours) || 2) * 3600000;
      if (S.wa.reminder2h && !comp && active && !r.r2h && a.clientPhone && !optedOut(a) && at - now <= hh && at > now + 15 * 60000) {
        if (at - created < hh + 30 * 60000) await markAndSend(a, 'r2h', null);
        else await markAndSend(a, 'r2h', { to: a.clientPhone, name: a.clientName, kind: 'reminder2h', text: render(t.reminder2h, v) });
      }
      // 5) cancelamento pelo salão
      if (S.wa.cancel && a.status === 'cancelado' && a.cancelledBy === 'salao' && a.notifyCancel && !r.cancel && at > now && a.clientPhone && (a.cancelledAt || 0) >= S.installedAt) {
        await markAndSend(a, 'cancel', { to: a.clientPhone, name: a.clientName, kind: 'cancel', text: render(t.cancel, v) });
      }
      // 6) cancelamento pela cliente → avisa a profissional
      if (S.wa.staffCancel && a.status === 'cancelado' && a.cancelledBy === 'cliente' && !r.staffCancel && at > now && (a.cancelledAt || 0) >= S.installedAt) {
        const ph = S.staff.get(a.professionalId)?.phone;
        await markAndSend(a, 'staffCancel', ph ? { to: ph, name: a.professionalName, kind: 'staffCancel', text: render(t.staffCancel, v) } : null);
      }
      // 7) pós-atendimento (com pesquisa de satisfação)
      const after = Math.max(1, Number(S.wa.afterVisitHours) || 3) * 3600000;
      if (S.wa.afterVisit && !comp && a.status === 'concluido' && !r.after && a.clientPhone && !optedOut(a) && a.completedAt && a.completedAt >= S.installedAt && now - a.completedAt >= after && now - a.completedAt < 36 * 3600000 && h >= 9 && h < 20.5) {
        await markAndSend(a, 'after', { to: a.clientPhone, name: a.clientName, kind: 'afterVisit', text: render(t.afterVisit, v) });
      }
      // 8) sinal via Pix: envia o código para a cliente
      if (S.wa.deposit && !comp && a.status === 'aguardando_sinal' && fresh && !r.depReq && a.clientPhone && a.notify !== false && (a.deposit?.expiresAt || 0) > now + 3 * 60000) {
        const code = await pixCodeFor(a, groupDeposit(a));
        if (code) {
          const left = Math.max(1, Math.round(((a.deposit?.expiresAt || now) - now) / 60000));
          await markAndSend(a, 'depReq', { to: a.clientPhone, name: a.clientName, kind: 'depositRequest', text: render(t.depositRequest, { ...v, pix: code, prazo: left }) });
        }
      }
      // 9) sinal não pago: avisa que o horário foi liberado
      if (S.wa.deposit && !comp && a.status === 'cancelado' && a.cancelledBy === 'sistema' && a.deposit?.status === 'expirado' && !r.depExp && a.clientPhone && a.notify !== false && (a.cancelledAt || 0) >= S.installedAt && at > now) {
        await markAndSend(a, 'depExp', { to: a.clientPhone, name: a.clientName, kind: 'depositExpired', text: render(t.depositExpired, v) });
      }
      // 10) horário cancelado → avisa a lista de espera
      if (S.wa.waitlist && a.status === 'cancelado' && !r.waitlist && at > now + 60 * 60000 && (a.cancelledAt || 0) >= S.installedAt) {
        await markAndSend(a, 'waitlist', null);
        await notifyWaitlist(a).catch((e) => log.error('lista de espera', e.message));
      }
    } catch (e) { log.error('automação', a.id, e.message); }
  }
}

// ---------------------------------------------------------------------------
// Sinal via Pix
// ---------------------------------------------------------------------------
function depositCfg() { return S.salon.deposit || {}; }
/** Sinal do agendamento todo (soma dos serviços do grupo que ainda aguardam). */
function groupDeposit(a) {
  return Math.round(groupOf(a).filter((x) => x.status === 'aguardando_sinal').reduce((t, x) => t + (Number(x.deposit?.amount) || 0), 0) * 100) / 100 || Number(a.deposit?.amount) || 0;
}
async function pixCodeFor(a, amount) {
  const d = depositCfg();
  if (a.deposit?.mode === 'mercadopago') return S.payments.get(a.id)?.qr || null; // espera o Mercado Pago gerar
  try { return pixPayload({ key: d.pixKey, name: d.pixName || S.salon.name, city: d.pixCity || 'Brasil', amount: amount ?? a.deposit?.amount, txid: 'AG' + a.id }); }
  catch (e) { log.warn('pix manual', e.message); return null; }
}
// valor do sinal recalculado no servidor (nunca confia no valor que veio do navegador)
function expectedDeposit(a) {
  const d = depositCfg(); const svc = S.services.get(a.serviceId);
  const price = Number(svc?.price ?? a.price) || 0; const val = Number(d.value) || 0;
  const amt = d.type === 'fixed' ? Math.min(val, price) : Math.round(price * val) / 100;
  return Math.round(amt * 100) / 100;
}
async function confirmDepositPaid(a, info = {}) {
  const now = Date.now();
  const ref = db.collection('appointments').doc(a.id);
  const res = await db.runTransaction(async (tx) => {
    const d = await tx.get(ref);
    if (!d.exists) return 'gone';
    const cur = d.data();
    if (cur.deposit?.status === 'pago' || cur.deposit?.status === 'pago_apos_expirar') return 'done';
    const late = cur.status !== 'aguardando_sinal';
    tx.update(ref, late
      ? { 'deposit.status': 'pago_apos_expirar', 'deposit.paidAt': now, 'deposit.method': 'pix', 'deposit.mpId': info.mpId || null }
      : { status: 'confirmado', 'deposit.status': 'pago', 'deposit.paidAt': now, 'deposit.method': 'pix', 'deposit.mpId': info.mpId || null, confirmedAt: now });
    tx.set(db.collection('finance').doc(`ap_${a.id}_sinal`), { type: 'in', category: 'Sinal', description: `Sinal${late ? ' (pago após expirar — verificar devolução)' : ''} — ${cur.serviceName} — ${cur.clientName}`, amount: Number(info.amount ?? cur.deposit?.amount) || 0, date: ymd(), method: 'pix', status: 'pago', apptId: a.id, clientId: cur.clientId || null, clientName: cur.clientName, professionalId: cur.professionalId, createdAt: now, by: 'robo', mpId: info.mpId || null });
    if (!late && cur.clientPhone) tx.set(db.doc(`clientIndex/${cur.clientPhone}/bookings/${a.id}`), { status: 'confirmado' }, { merge: true });
    return late ? 'late' : 'ok';
  });
  if (res === 'late' && S.salon.phone) await queueMsg({ to: S.salon.phone, name: 'Salão', kind: 'manual', apptId: a.id, text: `⚠️ Pix do sinal de ${a.clientName} caiu depois do prazo (${fmtDate(a.date)} ${a.start}). O horário já tinha sido liberado: verifique se dá para manter ou devolva o valor.` });
  if (res === 'ok' || res === 'late') log.info('sinal pago', a.id, res);
  return res;
}
async function expireHold(a) {
  const now = Date.now();
  const batch = db.batch();
  batch.update(db.collection('appointments').doc(a.id), { status: 'cancelado', cancelledBy: 'sistema', cancelReason: 'Sinal não pago no prazo', cancelledAt: now, 'deposit.status': 'expirado' });
  if (a.clientPhone) batch.set(db.doc(`clientIndex/${a.clientPhone}/bookings/${a.id}`), { status: 'cancelado' }, { merge: true });
  const locks = await db.collection('publicSlots').where('professionalId', '==', a.professionalId).where('date', '==', a.date).get();
  locks.docs.filter((l) => l.data().apptId === a.id).forEach((l) => batch.delete(l.ref));
  await batch.commit();
  log.info('reserva expirada (sinal não pago)', a.id);
}
let depBusy = false;
async function deposits() {
  if (depBusy || !S.ready) return; depBusy = true;
  try {
    const now = Date.now();
    for (const a of S.appts.values()) {
      if (a.status !== 'aguardando_sinal' || !a.deposit) continue;
      const exp = a.deposit.expiresAt || 0;
      if (a.deposit.mode === 'mercadopago') {
        if (!mp.enabled) { if (exp < now - 60000) await expireHold(a); continue; }
        if (companion(a)) {
          const lead = S.appts.get(a.groupId);
          if (lead && ['pago', 'pago_apos_expirar'].includes(lead.deposit?.status)) await confirmDepositPaid(a, { mpId: S.payments.get(lead.id)?.mpId });
          else if (exp < now - 60000) await expireHold(a);
          continue;
        }
        let pay = S.payments.get(a.id);
        if (!pay) { const doc = await db.doc(`payments/${a.id}`).get(); pay = doc.exists ? doc.data() : null; if (pay) S.payments.set(a.id, pay); }
        if (!pay && exp > now + 2 * 60000) {
          try {
            const amount = Math.round(groupOf(a).filter((x) => x.status === 'aguardando_sinal').reduce((t, x) => t + (expectedDeposit(x) || Number(x.deposit?.amount) || 0), 0) * 100) / 100 || expectedDeposit(a) || a.deposit.amount;
            const r = await mp.createPix({ apptId: a.id, amount, description: `Sinal ${a.serviceName} ${fmtDate(a.date)} ${a.start} — ${S.salon.name || ''}`, expiresAt: exp, payerName: a.clientName });
            pay = { mpId: r.id, status: r.status, qr: r.qr, qrBase64: r.qrBase64, amount, expiresAt: exp, createdAt: now };
            await db.doc(`payments/${a.id}`).set(pay);
            S.payments.set(a.id, pay);
            log.info('pix criado', a.id, r.id);
          } catch (e) {
            log.error('mercado pago', a.id, e.message);
            await db.doc(`payments/${a.id}`).set({ error: 'Não foi possível gerar o Pix', createdAt: now }, { merge: true });
            S.payments.set(a.id, { error: true });
          }
          continue;
        }
        if (pay?.mpId) {
          const st = await mp.get(pay.mpId).catch((e) => { log.warn('mp get', e.message); return null; });
          if (st?.status === 'approved') {
            await db.doc(`payments/${a.id}`).set({ status: 'approved', approvedAt: now }, { merge: true });
            S.payments.set(a.id, { ...pay, status: 'approved' });
            const g = groupOf(a);
            await confirmDepositPaid(a, { mpId: pay.mpId, amount: g.length > 1 ? undefined : st.amount });
            for (const x of g) if (x.id !== a.id && x.status === 'aguardando_sinal') await confirmDepositPaid(x, { mpId: pay.mpId });
            continue;
          }
          if (st && st.status !== pay.status) { await db.doc(`payments/${a.id}`).set({ status: st.status }, { merge: true }); pay.status = st.status; }
        }
        if (exp < now - 60000) { if (pay?.mpId) await mp.cancel(pay.mpId); await expireHold(a); }
      } else if (exp && exp < now - 60000) {
        await expireHold(a);
      }
    }
    // Pix aprovado depois que a reserva expirou (corrida rara): ainda registra o dinheiro
    for (const [id, pay] of S.payments) {
      const a = S.appts.get(id);
      if (!pay?.mpId || pay.status === 'approved' || !a || a.status !== 'cancelado' || a.deposit?.status !== 'expirado') continue;
      if (now - (pay.createdAt || 0) > 26 * 3600000) { S.payments.delete(id); continue; }
      const st = await mp.get(pay.mpId).catch(() => null);
      if (st?.status === 'approved') { pay.status = 'approved'; await db.doc(`payments/${id}`).set({ status: 'approved', approvedAt: now }, { merge: true }); await confirmDepositPaid(a, { mpId: pay.mpId, amount: st.amount }); }
      else if (st && ['cancelled', 'rejected', 'expired'].includes(st.status)) S.payments.delete(id);
    }
  } catch (e) { log.error('sinais', e.message); } finally { depBusy = false; }
}

// ---------------------------------------------------------------------------
// Lista de espera: avisa quando um horário compatível é liberado
// ---------------------------------------------------------------------------
const inPeriod = (t, p) => { const m = toMin(t); return p === 'manha' ? m < 720 : p === 'tarde' ? m >= 720 && m < 1080 : p === 'noite' ? m >= 1080 : true; };
function slotStillFree(a, duration) {
  const s = toMin(a.start), e = s + duration;
  for (const b of S.appts.values()) {
    if (b.id === a.id || b.professionalId !== a.professionalId || b.date !== a.date || ['cancelado', 'faltou'].includes(b.status)) continue;
    const bs = toMin(b.start), be = bs + (Number(b.duration) || 0);
    if (bs < e && s < be) return false;
  }
  return true;
}
async function notifyWaitlist(a) {
  const now = Date.now();
  const cands = [...S.waitlist.values()].filter((w) => {
    if (w.status !== 'ativa') return false;
    if (a.date < (w.dateFrom || '') || a.date > (w.dateTo || w.dateFrom || '9999')) return false;
    if (!inPeriod(a.start, w.period)) return false;
    if (w.professionalId && w.professionalId !== 'any' && w.professionalId !== a.professionalId) return false;
    if (phoneMatch(w.phone) === phoneMatch(a.clientPhone)) return false;
    const svc = S.services.get(w.serviceId);
    if (!svc) return false;
    if (w.serviceId !== a.serviceId && !((svc.professionalIds || []).includes(a.professionalId) && Number(svc.duration) <= Number(a.duration))) return false;
    return slotStillFree(a, Number(svc.duration) || Number(a.duration));
  }).sort((x, y) => (x.createdAt || 0) - (y.createdAt || 0)).slice(0, 3);
  for (const w of cands) {
    const svc = S.services.get(w.serviceId);
    const v = vars({ ...a, clientName: w.name, serviceName: svc?.name || w.serviceName }, S.salon);
    await db.collection('waitlist').doc(w.id).update({ status: 'avisada', lastNotifiedAt: now, notified: FieldValue.arrayUnion({ apptId: a.id, date: a.date, start: a.start, professionalId: a.professionalId, at: now }) });
    await queueMsg({ to: w.phone, name: w.name, kind: 'waitlistSlot', text: render(S.wa.templates.waitlistSlot, v) });
    log.info('lista de espera avisada', w.id, a.date, a.start);
  }
}
let lastWaitlistSweep = '';
async function waitlistSweep() {
  const d = ymd(); if (lastWaitlistSweep === d) return; lastWaitlistSweep = d;
  for (const w of S.waitlist.values()) if ((w.dateTo || w.dateFrom || '9999') < d) await db.collection('waitlist').doc(w.id).update({ status: 'expirada', closedAt: Date.now() }).catch(() => {});
}

// ---------------------------------------------------------------------------
// Convite de retorno ("faz 30 dias desde o último")
// ---------------------------------------------------------------------------
let lastReturnRun = '';
async function returnReminders() {
  if (!S.wa.enabled || !S.wa.returnReminder) return;
  const d = ymd(); const h = hourNow();
  if (lastReturnRun === d || h < 9 || h >= 20) return;
  lastReturnRun = d;
  const from = addDays(d, -200);
  const snap = await db.collection('appointments').where('date', '>=', from).get();
  const all = snap.docs.map((x) => ({ id: x.id, ...x.data() }));
  const key = (a) => a.clientId || phoneMatch(a.clientPhone);
  const future = new Set(all.filter((a) => a.date >= d && ['agendado', 'confirmado', 'aguardando_sinal'].includes(a.status)).map(key));
  const last = new Map(); // cliente+serviço → último atendimento concluído
  for (const a of all) {
    if (a.status !== 'concluido' || !a.clientPhone) continue;
    const k = `${key(a)}|${a.serviceId}`;
    const cur = last.get(k);
    if (!cur || a.date > cur.date) last.set(k, a);
  }
  const installedDay = ymd(new Date(S.installedAt));
  let sent = 0;
  for (const a of last.values()) {
    const svc = S.services.get(a.serviceId); const days = Number(svc?.returnDays) || 0;
    if (!days || future.has(key(a)) || a.reminders?.ret) continue;
    const due = addDays(a.date, days);
    if (due > d || due < installedDay || daysBetween(due, d) > 30) continue; // só dentro de 30 dias do vencimento
    const c = a.clientId ? S.clients.get(a.clientId) : null;
    if (c?.waOptOut || a.notify === false) continue;
    await db.collection('appointments').doc(a.id).update({ 'reminders.ret': Date.now() });
    await queueMsg({ to: a.clientPhone, name: a.clientName, clientId: a.clientId || null, apptId: a.id, kind: 'returnReminder', text: render(S.wa.templates.returnReminder, { ...vars(a, S.salon), dias: daysBetween(a.date, d) }) });
    if (++sent >= 40) break; // no máximo 40 convites por dia
  }
  if (sent) log.info('convites de retorno', sent);
}

let lastBirthdayRun = '';
async function birthdays() {
  if (!S.wa.enabled || !S.wa.birthday) return;
  const d = ymd(); if (lastBirthdayRun === d || hourNow() < 9 || hourNow() >= 20) return;
  lastBirthdayRun = d;
  const md = d.slice(5); const year = d.slice(0, 4);
  for (const c of S.clients.values()) {
    const b = String(c.birthday || ''); const k = b.length >= 10 ? b.slice(5, 10) : b.slice(0, 5);
    if (k !== md || !c.phone || c.waOptOut || c.birthdayMsgYear === year) continue;
    await db.collection('clients').doc(c.id).update({ birthdayMsgYear: year });
    await queueMsg({ to: c.phone, name: c.name, clientId: c.id, kind: 'birthday', text: render(S.wa.templates.birthday, { nome: firstName(c.name), nome_completo: c.name, salao: S.salon.name || '', link: CFG.bookingUrl }) });
  }
}

// ---------------------------------------------------------------------------
// Respostas das clientes (1 = confirma, 2 = cancela)
// ---------------------------------------------------------------------------
const YES = /^(1|sim|s|confirmo|confirmado|confirmar|confirmada|ok|okay|pode confirmar|confirma)[\s!.👍❤️💕]*$/i;
const NO = /^(2|n[aã]o|cancelar|cancela|cancelo|desmarcar|n[aã]o vou|n[aã]o posso)[\s!.]*$/i;

const SCORE = /^\s*([1-5])\s*(?:estrelas?|⭐+|\/\s*5)?[\s!.]*$/i;
const STARS = /^\s*(⭐{1,5})\s*$/;
async function onSurvey(phone, clean, pushName) {
  if (!S.wa.enabled || !S.wa.afterVisit || S.wa.survey === false) return false;
  const key = phoneMatch(phone); const now = Date.now();
  // pesquisa pendente: pós-atendimento enviado nas últimas 72h e ainda sem nota
  const pend = [...S.appts.values()].filter((a) => a.status === 'concluido' && a.reminders?.after && !a.reminders?.survey && phoneMatch(a.clientPhone) === key && now - a.reminders.after < 72 * 3600000)
    .sort((a, b) => b.reminders.after - a.reminders.after)[0];
  const m = clean.match(SCORE) || clean.match(STARS);
  if (pend && m) {
    // se depois da pesquisa o salão mandou lembrete de outro horário, a resposta é para o lembrete
    const newer = [...S.appts.values()].some((a) => a.id !== pend.id && phoneMatch(a.clientPhone) === key && ['agendado', 'confirmado'].includes(a.status) && Math.max(a.reminders?.confirm || 0, a.reminders?.r24 || 0, a.reminders?.r2h || 0) > pend.reminders.after);
    if (newer) return false;
    const score = m[1].startsWith('⭐') ? m[1].length : Number(m[1]);
    const ref = db.collection('appointments').doc(pend.id);
    const ok = await db.runTransaction(async (tx) => {
      const d = await tx.get(ref);
      if (!d.exists || d.data().reminders?.survey) return false;
      tx.update(ref, { 'reminders.survey': now });
      tx.set(db.collection('reviews').doc(pend.id), { score, apptId: pend.id, clientId: pend.clientId || null, clientName: pend.clientName, clientPhone: pend.clientPhone, professionalId: pend.professionalId, professionalName: pend.professionalName, serviceId: pend.serviceId, serviceName: pend.serviceName, date: pend.date, createdAt: now });
      return true;
    });
    if (!ok) return true;
    pend.reminders = { ...pend.reminders, survey: now };
    await db.collection('messages').add({ direction: 'in', from: phoneKey(phone), name: pushName || pend.clientName, text: clean.slice(0, 500), kind: 'survey', apptId: pend.id, status: 'recebida', createdAt: now });
    const v = { ...vars(pend, S.salon), nota: score };
    const high = score >= 4 && S.salon.googleReviewUrl;
    await queueMsg({ to: pend.clientPhone, name: pend.clientName, apptId: pend.id, kind: high ? 'surveyThanksHigh' : 'surveyThanks', text: render(high ? S.wa.templates.surveyThanksHigh : score >= 4 ? S.wa.templates.surveyThanksHigh.split('\n')[0] : S.wa.templates.surveyThanks, v) });
    if (score <= 3 && S.salon.phone) await queueMsg({ to: S.salon.phone, name: 'Salão', kind: 'manual', apptId: pend.id, text: `⚠️ Avaliação ${score}★ de ${pend.clientName} — ${pend.serviceName} com ${pend.professionalName} (${fmtDate(pend.date)}). Vale entrar em contato.` });
    log.info('avaliação recebida', pend.id, score);
    return true;
  }
  // comentário logo depois da nota (até 2h): guarda junto da avaliação
  const rated = [...S.appts.values()].filter((a) => a.reminders?.survey && phoneMatch(a.clientPhone) === key && now - a.reminders.survey < 2 * 3600000).sort((a, b) => b.reminders.survey - a.reminders.survey)[0];
  if (rated && clean.length >= 4 && !YES.test(clean) && !NO.test(clean)) {
    const ref = db.collection('reviews').doc(rated.id);
    const d = await ref.get();
    if (d.exists && !d.data().comment) { await ref.update({ comment: clean.slice(0, 600) }); log.info('comentário da avaliação', rated.id); return true; }
  }
  return false;
}

// Respostas 1/2 aos lembretes. Devolve true se a mensagem era isso.
async function onReminderReply(phone, clean, pushName) {
  if (!S.wa.replies) return false;
  const yes = YES.test(clean), no = NO.test(clean);
  if (!yes && !no) return false;
  const key = phoneMatch(phone);
  const now = Date.now();
  // responde ao horário do ÚLTIMO lembrete enviado (não ao próximo da agenda)
  const sentAt = (a) => Math.max(a.reminders?.confirm || 0, a.reminders?.r24 || 0, a.reminders?.r2h || 0);
  const cand = [...S.appts.values()]
    .filter((a) => ['agendado', 'confirmado'].includes(a.status) && !companion(a) && phoneMatch(a.clientPhone) === key && apptTime(a) > now && sentAt(a) > 0)
    .sort((a, b) => sentAt(b) - sentAt(a) || apptTime(a) - apptTime(b));
  const a = cand[0];
  if (!a) return false;
  const group = groupOf(a).filter((x) => ['agendado', 'confirmado'].includes(x.status));
  const minH = Number(S.salon.cancelMinHours ?? 4) || 0;
  if (no && minH && apptTime(a) - now < minH * 3600000) {
    await db.collection('messages').add({ direction: 'in', from: phoneKey(phone), name: pushName || a.clientName, text: clean.slice(0, 500), kind: 'replyCancelLate', apptId: a.id, status: 'recebida', createdAt: now });
    await queueMsg({ to: a.clientPhone, name: a.clientName, apptId: a.id, kind: 'replyCancelLate', text: render(tplOf('replyCancelLate'), { ...vars(a, S.salon), horas: minH }) });
    await handoff(phone, a.clientName, `quer cancelar com menos de ${minH}h`);
    log.info('cancelamento fora do prazo: passado para a equipe', a.id);
    return true;
  }
  await db.collection('messages').add({ direction: 'in', from: phoneKey(phone), name: pushName || a.clientName, text: clean.slice(0, 500), kind: yes ? 'replyConfirmed' : 'replyCancelled', apptId: a.id, status: 'recebida', createdAt: now });
  const v = vars(a, S.salon);
  if (yes) {
    if (a.status !== 'confirmado' || !a.confirmedByClient) {
      for (const x of group) {
        await db.collection('appointments').doc(x.id).update({ status: 'confirmado', confirmedByClient: true, confirmedAt: now });
        await db.doc(`clientIndex/${x.clientPhone}/bookings/${x.id}`).set({ status: 'confirmado' }, { merge: true }).catch(() => {});
      }
    }
    await queueMsg({ to: a.clientPhone, name: a.clientName, apptId: a.id, kind: 'replyConfirmed', text: render(tplOf('replyConfirmed'), v) });
    log.info('cliente confirmou', a.id);
  } else {
    for (const x of group) await cancelByClient(x, 'whatsapp');
    await queueMsg({ to: a.clientPhone, name: a.clientName, apptId: a.id, kind: 'replyCancelled', text: render(tplOf('replyCancelled'), v) });
    log.info('cliente cancelou', a.id);
  }
  return true;
}
const DEFAULT_REPLY = {
  replyConfirmed: 'Perfeito, {nome}! Presença confirmada para {data} às {hora}. Até lá! 💕',
  replyCancelled: 'Tudo bem, {nome}. Cancelamos seu horário de {data} às {hora}.\nQuando quiser remarcar: {link}',
  replyCancelLate: 'Oi, {nome}! Faltam menos de {horas}h para o seu horário de {data} às {hora}, então o cancelamento precisa ser com a equipe. Já avisei aqui e logo alguém fala com você. 💕',
  mineLink: 'Oi, {nome}! Seus próximos horários:\n{horarios}\n\nPara ver, pagar o sinal ou cancelar: {link_horario}',
  proofReceived: 'Recebemos seu comprovante, {nome}! 💕\nAgora a equipe confere o Pix de {valor_sinal} e você recebe a confirmação do horário de {data} às {hora} aqui mesmo.',
  proofNoBooking: 'Oi, {nome}! Recebi sua imagem, mas não achei nenhum horário aguardando sinal no seu número. Se for um comprovante, responda *5* que a equipe confere pra você. 💕',
  proofAlertSalon: '🧾 *Comprovante de Pix recebido*\n{nome_completo} · {servico}\n{data} às {hora} · sinal {valor_sinal}\n\nConfira se o valor caiu e aprove no painel: Início › Comprovantes a conferir.',
  proofApproved: 'Pix conferido, {nome}! ✅ Seu horário de {data} às {hora} está confirmado. Até lá! 💕',
  proofRejected: 'Oi, {nome}. Não conseguimos confirmar o Pix do seu comprovante{motivo}. Pode conferir e mandar de novo? Se precisar, responda *5* para falar com a equipe.',
};
const tplOf = (k) => S.wa.templates?.[k] || MENU_TEMPLATES[k] || DEFAULT_REPLY[k] || '';

async function cancelByClient(a, via) {
  const now = Date.now();
  const batch = db.batch();
  batch.update(db.collection('appointments').doc(a.id), { status: 'cancelado', cancelledBy: 'cliente', cancelledVia: via, cancelledAt: now });
  batch.set(db.doc(`clientIndex/${a.clientPhone}/bookings/${a.id}`), { status: 'cancelado' }, { merge: true });
  const locks = await db.collection('publicSlots').where('professionalId', '==', a.professionalId).where('date', '==', a.date).get();
  locks.docs.filter((l) => l.data().apptId === a.id).forEach((l) => batch.delete(l.ref));
  await batch.commit();
  S.appts.set(a.id, { ...a, status: 'cancelado', cancelledBy: 'cliente', cancelledAt: now });
}

// ---------------------------------------------------------------------------
// Menu automático (sem IA) e passagem para a equipe
// ---------------------------------------------------------------------------
const sentRecently = new Map(); // textos que o próprio robô enviou (para reconhecer quando a equipe digita no celular)
function rememberSent(to, text) {
  const now = Date.now();
  sentRecently.set(`${phoneMatch(to)}|${String(text).slice(0, 80)}`, now);
  for (const [k, t] of sentRecently) if (now - t > 10 * 60000) sentRecently.delete(k);
}
const chatRef = (phone) => db.collection('waChats').doc(phoneKey(phone));
const isStaffNumber = (phone) => {
  const k = phoneMatch(phone);
  if (S.salon.phone && phoneMatch(S.salon.phone) === k) return true;
  for (const st of S.staff.values()) if (st?.phone && phoneMatch(st.phone) === k) return true;
  return false;
};
function upcomingOf(phone) {
  const key = phoneMatch(phone); const now = Date.now();
  return [...S.appts.values()].filter((a) => ['agendado', 'confirmado', 'aguardando_sinal'].includes(a.status) && phoneMatch(a.clientPhone) === key && apptTime(a) > now).sort((a, b) => apptTime(a) - apptTime(b));
}
const clientNameOf = (phone, pushName) => {
  const k = phoneMatch(phone);
  for (const c of S.clients.values()) if (c.phone && phoneMatch(c.phone) === k) return c.name;
  return pushName || '';
};

async function handoff(phone, name, reason) {
  const hours = Math.max(1, Number(S.wa.menuHumanHours) || 12);
  const now = Date.now();
  await chatRef(phone).set({ phone: phoneKey(phone), name: name || '', human: true, humanSince: now, humanUntil: now + hours * 3600000, humanReason: reason, updatedAt: now }, { merge: true });
  if (S.salon.phone && !isStaffNumber(phone) ) {
    await queueMsg({ to: S.salon.phone, name: 'Salão', kind: 'menuAlert', text: render(tplOf('menuAlertSalon'), { nome_completo: name || 'Cliente', telefone_cliente: phoneKey(phone), horas: hours }) });
  }
  log.info('conversa passada para a equipe', phoneKey(phone), reason);
}

async function onIncoming(phone, text, pushName) {
  if (!S.wa.enabled) return;
  const clean = String(text || '').trim();
  if (!clean) return;
  if (await onSurvey(phone, clean, pushName)) return;
  const now = Date.now();
  const menuOn = S.wa.menu !== false && !isStaffNumber(phone);
  const ref = chatRef(phone);
  const chat = menuOn ? ((await ref.get()).data() || {}) : {};
  // equipe atendendo esta conversa: robô fica em silêncio (só registra)
  if (menuOn && chat.humanUntil > now) {
    await ref.set({ lastIn: now, unread: (chat.unread || 0) + 1, updatedAt: now }, { merge: true });
    await db.collection('messages').add({ direction: 'in', from: phoneKey(phone), name: pushName || chat.name || '', text: clean.slice(0, 500), kind: 'humano', status: 'recebida', createdAt: now });
    return;
  }
  // "1"/"2" logo depois do menu são opções do menu; senão, podem ser resposta ao lembrete
  const lastReminder = Math.max(0, ...upcomingOf(phone).map((a) => Math.max(a.reminders?.confirm || 0, a.reminders?.r24 || 0, a.reminders?.r2h || 0)));
  const menuContext = menuOn && chat.lastMenuAt && now - chat.lastMenuAt < 30 * 60000 && chat.lastMenuAt > lastReminder;
  if (!menuContext && await onReminderReply(phone, clean, pushName)) return;
  if (!menuOn) return;
  // trava anti-loop (ex.: outro robô respondendo): no máximo 20 respostas por hora por conversa
  const win = chat.rateAt && now - chat.rateAt < 3600000 ? chat : { rateAt: now, rateN: 0 };
  if ((win.rateN || 0) >= 20) { log.warn('menu: limite por hora atingido', phoneKey(phone)); return; }
  const name = clientNameOf(phone, pushName);
  const step = menuStep({ text: clean, chat, now, salon: S.salon, services: [...S.services.values()], pros: [...S.pros.values()], appts: upcomingOf(phone), link: CFG.bookingUrl || S.salon.bookingUrl || '', name, tpl: tplOf, cancelMinHours: S.salon.cancelMinHours });
  await db.collection('messages').add({ direction: 'in', from: phoneKey(phone), name: name || pushName || '', text: clean.slice(0, 500), kind: 'menu', status: 'recebida', createdAt: now });
  for (const t of step.replies) await queueMsg({ to: phoneKey(phone), name, kind: 'menu', text: t });
  for (const act of step.actions) {
    if (act.type === 'handoff') await handoff(phone, name, act.reason);
    else if (act.type === 'cancel') {
      const a = S.appts.get(act.apptId);
      if (a && ['agendado', 'confirmado', 'aguardando_sinal'].includes(a.status)) {
        await cancelByClient(a, 'whatsapp-menu');
        await queueMsg({ to: a.clientPhone, name: a.clientName, apptId: a.id, kind: 'replyCancelled', text: render(tplOf('replyCancelled'), vars(a, S.salon)) });
        log.info('cliente cancelou pelo menu', a.id);
      }
    }
  }
  const { list, listAt, lastMenuAt, unknownAt, lastIn } = step.chat;
  const sent = step.replies.length + step.actions.filter((a) => a.type === 'cancel').length;
  await ref.set({ phone: phoneKey(phone), name, list: list || null, listAt: listAt || null, lastMenuAt: lastMenuAt || null, unknownAt: unknownAt || null, lastIn, rateAt: win.rateAt, rateN: (win.rateN || 0) + sent, updatedAt: now }, { merge: true });
}

// A equipe respondeu pelo próprio celular: o robô sai da conversa
async function onStaffTyped(phone, text) {
  if (!S.wa.enabled || S.wa.menu === false || isStaffNumber(phone)) return;
  if (sentRecently.has(`${phoneMatch(phone)}|${String(text).slice(0, 80)}`)) return; // foi o próprio robô
  const ref = chatRef(phone); const d = (await ref.get()).data();
  if (!d || !d.lastIn || Date.now() - d.lastIn > 24 * 3600000) return; // só conversas ativas com o robô
  if (d.humanUntil > Date.now()) return;
  const hours = Math.max(1, Number(S.wa.menuHumanHours) || 12);
  await ref.set({ human: true, humanSince: Date.now(), humanUntil: Date.now() + hours * 3600000, humanReason: 'equipe respondeu', updatedAt: Date.now() }, { merge: true });
  log.info('equipe assumiu a conversa', phoneKey(phone));
}

// ---------------------------------------------------------------------------
// Conexão (QR code), comandos do painel e status
// ---------------------------------------------------------------------------
async function ensureInstance() {
  const hook = `${CFG.webhookBase}/webhook/${CFG.webhookToken}`;
  let inst = await evo.fetchInstance();
  if (!inst) { log.info('criando instância', CFG.instance); await evo.createInstance(hook, EVENTS); inst = await evo.fetchInstance(); }
  await evo.setWebhook(hook, EVENTS).catch((e) => log.warn('webhook', e.message));
  await evo.setSettings();
  return inst;
}
async function refreshStatus(extra = {}) {
  let state = 'close'; let info = {};
  try {
    state = await evo.state();
    if (state === 'open') {
      const inst = await evo.fetchInstance().catch(() => null);
      const jid = inst?.ownerJid || inst?.owner || '';
      info = { number: String(jid).split('@')[0].split(':')[0] || null, profileName: inst?.profileName || null, qr: null, pairingCode: null };
    }
  } catch (e) { log.warn('status', e.message); state = 'close'; extra.lastError = 'Evolution API indisponível: ' + e.message.slice(0, 120); }
  if (S.state !== state) log.info('conexão:', S.state, '→', state);
  S.state = state;
  await setStatus({ state, ...info, ...extra });
  if (state === 'open') pump();
}
async function handleCommand(doc) {
  const c = doc.data();
  await doc.ref.update({ status: 'executando' });
  try {
    if (c.cmd === 'connect') {
      await ensureInstance();
      const st = await evo.state().catch(() => 'close');
      if (st === 'open') { await refreshStatus(); }
      else {
        const r = await evo.connect();
        const qr = r?.base64 || r?.qrcode?.base64 || null;
        await setStatus({ state: 'connecting', qr, pairingCode: r?.pairingCode || null, lastError: null });
      }
    } else if (c.cmd === 'logout') {
      await evo.logout().catch((e) => log.warn('logout', e.message));
      await setStatus({ state: 'close', qr: null, number: null, profileName: null });
      S.state = 'close';
    } else if (c.cmd === 'restart') {
      await evo.restart(); await refreshStatus();
    } else {
      await refreshStatus();
    }
    await doc.ref.update({ status: 'ok', doneAt: Date.now() });
  } catch (e) {
    log.error('comando', c.cmd, e.message);
    await doc.ref.update({ status: 'erro', error: e.message.slice(0, 300) });
    await setStatus({ lastError: e.message.slice(0, 200) });
  }
}

// ---------------------------------------------------------------------------
// Webhook da Evolution (rede interna do Docker — não fica exposto na internet)
// ---------------------------------------------------------------------------
function jidToPhone(key = {}) {
  const pick = [key.remoteJid, key.remoteJidAlt, key.senderPn, key.participant].find((j) => j && /@s\.whatsapp\.net$/.test(j));
  return pick ? pick.split('@')[0].split(':')[0] : null;
}
function textOf(msg = {}) {
  return msg.conversation || msg.extendedTextMessage?.text || msg.buttonsResponseMessage?.selectedDisplayText || msg.listResponseMessage?.title || msg.templateButtonReplyMessage?.selectedDisplayText || '';
}
// ---------------------------------------------------------------------------
// Comprovante de Pix enviado pela cliente (foto ou PDF). NUNCA confirma sozinho:
// guarda para a July conferir no painel (Aprovar/Recusar) e avisa as duas.
// ---------------------------------------------------------------------------
function mediaOf(msg = {}) {
  const m = msg.imageMessage || msg.documentMessage || msg.documentWithCaptionMessage?.message?.documentMessage;
  if (!m) return null;
  const mime = m.mimetype || (msg.imageMessage ? 'image/jpeg' : 'application/octet-stream');
  if (!/^image\/|^application\/pdf/.test(mime)) return null;
  return { mime, caption: m.caption || msg.documentWithCaptionMessage?.message?.documentMessage?.caption || '', fileName: m.fileName || '', size: Number(m.fileLength) || 0, base64: msg.base64 || null };
}
const PROOF_PART = 700000; // caracteres por pedaço (documento do Firestore tem limite de 1 MB)
async function onProof(phone, m, media) {
  if (!S.wa.enabled) return;
  const now = Date.now(); const key = phoneMatch(phone);
  const msgId = m.key?.id || `${phoneKey(phone)}_${now}`;
  const ref = db.collection('proofs').doc(String(msgId).replace(/[^\w-]/g, '').slice(0, 120) || String(now));
  if ((await ref.get()).exists) return; // webhook repetido
  const pend = [...S.appts.values()].filter((a) => a.status === 'aguardando_sinal' && !companion(a) && phoneMatch(a.clientPhone) === key && a.deposit?.mode !== 'mercadopago')
    .sort((a, b) => (a.deposit?.expiresAt || 0) - (b.deposit?.expiresAt || 0));
  const a = pend[0];
  const name = clientNameOf(phone, m.pushName) || a?.clientName || m.pushName || '';
  if (!a) {
    // sem horário aguardando sinal: não é comprovante de agendamento; segue o fluxo normal se tiver legenda
    // comprovante de vale-presente pedido pelo link: avisa que recebeu (a July confirma em Vales)
    const gifts = await db.collection('giftCards').where('status', '==', 'aguardando').where('fromPhone', '==', phoneKey(phone)).get().catch(() => null);
    if (gifts && !gifts.empty) {
      const g = gifts.docs[0];
      await queueMsg({ to: phoneKey(phone), name, kind: 'giftProof', text: `Recebemos seu comprovante do vale-presente ${g.id.replace(/(.{4})(?=.)/g, '$1-')}, ${firstName(name)}! 💕 Assim que o salão conferir o Pix, o vale é liberado e você recebe aqui.` });
      if (PLAN.has('push')) await push.notify('proof', { tag: `gc_${g.id}`, title: 'Comprovante de vale-presente', body: `${g.data().fromName} · ${Number(g.data().value).toFixed(2).replace('.', ',')}. Confira o Pix e libere em Vales.` }).catch(() => {});
      return;
    }
    if (media.caption) return onIncoming(phone, media.caption, m.pushName);
    await queueMsg({ to: phoneKey(phone), name, kind: 'proofNoBooking', text: render(tplOf('proofNoBooking'), { nome: firstName(name) }) });
    return;
  }
  let b64 = media.base64;
  if (!b64) b64 = await evo.mediaBase64(m).catch((e) => { log.warn('baixar mídia', e.message); return null; });
  b64 = b64 ? String(b64).replace(/^data:[^,]+,/, '') : null;
  const parts = b64 ? Math.ceil(b64.length / PROOF_PART) : 0;
  const g = groupOf(a).filter((x) => x.status === 'aguardando_sinal');
  const expected = Math.round(g.reduce((t, x) => t + (Number(x.deposit?.amount) || 0), 0) * 100) / 100;
  const batch = db.batch();
  batch.set(ref, { status: 'pendente', apptId: a.id, apptIds: g.map((x) => x.id), groupId: a.groupId || null, phone: phoneKey(phone), clientName: a.clientName, clientId: a.clientId || null, serviceName: a.groupLabel || a.serviceName, professionalName: a.professionalName, date: a.date, start: a.start, expected, mime: media.mime, fileName: media.fileName || null, caption: String(media.caption || '').slice(0, 300), parts, hasFile: parts > 0, expiresAt: a.deposit?.expiresAt || null, createdAt: now });
  for (let i = 0; i < parts; i++) batch.set(ref.collection('parts').doc(String(i)), { i, data: b64.slice(i * PROOF_PART, (i + 1) * PROOF_PART) });
  for (const x of g) batch.update(db.collection('appointments').doc(x.id), { 'deposit.proofId': ref.id, 'deposit.proofAt': now });
  await batch.commit();
  await db.collection('messages').add({ direction: 'in', from: phoneKey(phone), name, text: `[comprovante ${media.mime.startsWith('image') ? 'imagem' : 'PDF'}]${media.caption ? ' ' + media.caption.slice(0, 200) : ''}`, kind: 'proof', apptId: a.id, status: 'recebida', createdAt: now });
  const v = vars(a, S.salon);
  await queueMsg({ to: a.clientPhone, name: a.clientName, apptId: a.id, kind: 'proofReceived', text: render(tplOf('proofReceived'), { ...v, valor_sinal: money(expected) }) });
  if (S.salon.phone && !isStaffNumber(phone)) await queueMsg({ to: S.salon.phone, name: 'Salão', apptId: a.id, kind: 'proofAlert', text: render(tplOf('proofAlertSalon'), { ...v, valor_sinal: money(expected) }) });
  log.info('comprovante recebido', a.id, ref.id, parts ? `${parts} parte(s)` : 'sem arquivo');
}
// "Meus horários": manda o link SÓ para o próprio número e só se ele tiver horário marcado (anti-spam)
const linkSent = new Map();
async function onLinkRequest(doc) {
  const { phone } = doc.data() || {};
  await doc.ref.delete().catch(() => {});
  if (!S.wa.enabled || !phone) return;
  const k = phoneMatch(phone); const now = Date.now();
  const hist = (linkSent.get(k) || []).filter((t) => now - t < 24 * 3600000);
  if (hist.length >= 3 || (hist.length && now - hist[hist.length - 1] < 5 * 60000)) { log.warn('link de horários: limite', phoneKey(phone)); return; }
  const list = upcomingOf(phone);
  if (!list.length) return; // não manda nada para número sem agendamento
  linkSent.set(k, [...hist, now]);
  const leads = list.filter((a) => !companion(a));
  const lines = leads.slice(0, 6).map((a) => { const v = vars(a, S.salon); return `• ${v.servico} · ${v.dia_semana}, ${v.data} às ${v.hora}`; });
  const ids = list.map((a) => a.id);
  const text = render(tplOf('mineLink'), { nome: firstName(list[0].clientName), horarios: lines.join('\n'), link_horario: mineLink(phone, ids.slice(0, 8)) });
  await queueMsg({ to: list[0].clientPhone, name: list[0].clientName, kind: 'mineLink', text });
  log.info('link de horários enviado', phoneKey(phone), ids.length);
}

// Depois que a July decide no painel, o robô avisa a cliente (uma vez)
async function proofDecided(doc) {
  const p = doc.data(); if (p.notified) return;
  const a = S.appts.get(p.apptId) || { clientName: p.clientName, clientPhone: p.phone, date: p.date, start: p.start, serviceName: p.serviceName };
  const ok = await db.runTransaction(async (tx) => { const d = await tx.get(doc.ref); if (d.data()?.notified) return false; tx.update(doc.ref, { notified: Date.now() }); return true; });
  if (!ok || !p.phone) return;
  const v = vars(a, S.salon);
  if (p.status === 'aprovado') await queueMsg({ to: p.phone, name: p.clientName, apptId: p.apptId, kind: 'proofApproved', text: render(tplOf('proofApproved'), v) });
  else if (p.status === 'recusado') await queueMsg({ to: p.phone, name: p.clientName, apptId: p.apptId, kind: 'proofRejected', text: render(tplOf('proofRejected'), { ...v, motivo: p.rejectReason ? ` (${p.rejectReason})` : '' }) });
}

async function onWebhook(body) {
  const ev = String(body?.event || '').toLowerCase().replace(/_/g, '.');
  const data = body?.data || {};
  if (ev === 'qrcode.updated') {
    const qr = data?.qrcode?.base64 || data?.base64 || null;
    if (qr) await setStatus({ state: 'connecting', qr, pairingCode: data?.qrcode?.pairingCode || null });
  } else if (ev === 'connection.update') {
    const state = data?.state || data?.connection;
    if (state) { S.state = state === 'open' ? 'open' : state; await refreshStatus(); }
  } else if (ev === 'messages.upsert') {
    const items = Array.isArray(data) ? data : data?.messages || [data];
    for (const m of items) {
      if (!m?.key) continue;
      if (m.key.fromMe) {
        if (/@g\.us$/.test(m.key.remoteJid || '')) continue;
        const ph = jidToPhone(m.key); const tx = textOf(m.message);
        if (ph && tx) await onStaffTyped(ph, tx).catch((e) => log.warn('equipe digitou', e.message));
        continue;
      }
      if (/@g\.us$/.test(m.key.remoteJid || '')) continue;
      const phone = jidToPhone(m.key);
      const media = mediaOf(m.message);
      if (phone && media) { await onProof(phone, m, media).catch((e) => log.error('comprovante', e.message)); continue; }
      const text = textOf(m.message);
      if (phone && text) await onIncoming(phone, text, m.pushName);
    }
  }
}
http.createServer((req, res) => {
  if (req.method === 'GET' && req.url === '/health') { res.writeHead(200).end(JSON.stringify({ ok: true, state: S.state })); return; }
  if (req.method !== 'POST' || !req.url.startsWith(`/webhook/${CFG.webhookToken}`)) { res.writeHead(404).end(); return; }
  let raw = '';
  req.on('data', (c) => { raw += c; if (raw.length > 5e6) req.destroy(); });
  req.on('end', () => {
    res.writeHead(200).end('ok');
    let body; try { body = JSON.parse(raw); } catch { return; }
    onWebhook(body).catch((e) => log.error('webhook', e.message));
  });
}).listen(CFG.port, () => log.info('webhook ouvindo na porta', CFG.port));

// ---------------------------------------------------------------------------
async function main() {
  log.info('robô iniciando — instância', CFG.instance, CFG.dryRun ? '(DRY_RUN)' : '');
  const st = (await waStatusRef.get()).data() || {};
  S.installedAt = st.installedAt || Date.now();
  if (!st.installedAt) await waStatusRef.set({ installedAt: S.installedAt }, { merge: true });
  watch();
  push.start().catch((e) => log.error('push', e.message));
  gcal.start().catch((e) => log.error('gcal', e.message));
  backup.start();
  setInterval(() => backup.tick(PLAN.has('backup')).catch((e) => log.error('backup', e.message)), 10 * 60000);
  setTimeout(() => backup.tick(PLAN.has('backup')).catch((e) => log.error('backup', e.message)), 60000);
  const gcalTick = () => { if (S.ready && PLAN.has('gcal')) return gcal.tick([...S.appts.values()], (pid) => S.gcalLinks?.get(pid)?.calendarId || '', S.salon?.name || '', ymd()); };
  setInterval(() => gcalTick()?.catch((e) => log.error('gcal', e.message)), 60000);
  setTimeout(() => gcalTick()?.catch(() => {}), 14000);
  setInterval(() => pushTick().catch((e) => log.error('push', e.message)), 30000);
  setTimeout(() => pushTick().catch(() => {}), 12000);
  for (let i = 0; i < 20; i++) { try { await ensureInstance(); break; } catch (e) { log.warn('aguardando Evolution API…', e.message); await sleep(5000); } }
  await refreshStatus();
  setInterval(() => refreshStatus().catch((e) => log.error('heartbeat', e.message)), 60000);
  setInterval(() => automations().catch((e) => log.error('automations', e.message)), 60000);
  setInterval(() => birthdays().catch((e) => log.error('birthdays', e.message)), 10 * 60000);
  setInterval(() => returnReminders().catch((e) => log.error('retorno', e.message)), 10 * 60000);
  setInterval(() => waitlistSweep().catch((e) => log.error('espera', e.message)), 30 * 60000);
  setInterval(() => deposits(), 20000);
  if (mp.enabled) log.info('Mercado Pago ligado (sinal com confirmação automática)');
  setTimeout(() => automations().catch(() => {}), 15000);
  setTimeout(() => { birthdays().catch(() => {}); returnReminders().catch((e) => log.error('retorno', e.message)); waitlistSweep().catch(() => {}); }, 25000);
  // mensagens presas em "enviando" (ex.: robô reiniciou no meio do envio)
  const stuck = await db.collection('messages').where('status', '==', 'enviando').get();
  for (const d of stuck.docs) await d.ref.update({ status: 'fila' });
}
main().catch((e) => { log.error('falha ao iniciar', e); process.exit(1); });
process.on('unhandledRejection', (e) => log.error('unhandled', e?.message || e));
export { FieldValue };
