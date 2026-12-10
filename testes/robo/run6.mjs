process.env.TZ ||= 'America/Sao_Paulo';
// Robô v3.2 — Google Agenda por profissional (API do Google simulada): cria, atualiza, apaga, troca de agenda, teste e erro.
import { initializeApp } from '/home/user/jz/server/robo/node_modules/firebase-admin/lib/app/index.js';
import { getFirestore } from '/home/user/jz/server/robo/node_modules/firebase-admin/lib/firestore/index.js';
import { spawn } from 'node:child_process';
import http from 'node:http';
process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8085';
initializeApp({ projectId: 'demo-robo6' });
const db = getFirestore();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pad = (n) => String(n).padStart(2, '0');
const ymd = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
let fail = 0; const ok = (c, m, info) => { console.log(c ? '  ok  ' : '  FAIL', m, !c && info !== undefined ? JSON.stringify(info).slice(0, 600) : ''); if (!c) fail++; };

// Google Agenda de mentira: calendars/{cal}/events/{id}
const cals = { 'bia@gmail.com': new Map(), 'bia2@gmail.com': new Map() }; const calls = [];
const srv = http.createServer((req, res) => {
  let b = ''; req.on('data', (d) => (b += d)); req.on('end', () => {
    const m = /^\/calendars\/([^/]+)\/events(?:\/([^/?]+))?/.exec(req.url); calls.push(`${req.method} ${req.url}`);
    const cal = m && cals[decodeURIComponent(m[1])];
    const send = (st, j) => { res.statusCode = st; res.setHeader('content-type', 'application/json'); res.end(j ? JSON.stringify(j) : ''); };
    if (!cal) return send(404, { error: { message: 'Not Found' } });
    const id = m[2];
    if (req.method === 'POST') { const ev = JSON.parse(b); if (cal.has(ev.id)) return send(409, { error: { message: 'duplicate' } }); cal.set(ev.id, ev); return send(200, ev); }
    if (req.method === 'PUT') { if (!cal.has(id)) return send(404, { error: { message: 'Not Found' } }); cal.set(id, JSON.parse(b)); return send(200, cal.get(id)); }
    if (req.method === 'DELETE') { if (!cal.has(id)) return send(410, { error: { message: 'gone' } }); cal.delete(id); res.statusCode = 204; return res.end(); }
    send(400, {});
  });
}).listen(8098);

for (const c of ['appointments', 'settings', 'staffPrivate', 'professionals', 'waStatus', 'users', 'gcalLinks', 'gcalStatus', 'gcalSync', 'gcalTests', 'waCommands', 'messages']) { const s = await db.collection(c).get(); for (const d of s.docs) await d.ref.delete(); }
await db.doc('settings/salon').set({ name: 'Studio Teste', phone: '5511900002222', wa: { enabled: false, templates: {} } });
await db.doc('settings/plan').set({ plan: 'plus' });
await db.doc('professionals/p1').set({ name: 'Bia Lima', active: true });
await db.doc('professionals/p2').set({ name: 'Ana Souza', active: true });
await db.doc('gcalLinks/p1').set({ calendarId: 'bia@gmail.com', at: Date.now() });
const d1 = ymd(Date.now() + 2 * 86400000);
const ap = (id, extra = {}) => db.doc(`appointments/${id}`).set({ date: d1, start: '10:00', end: '11:00', duration: 60, origin: 'painel', status: 'agendado', professionalId: 'p1', professionalName: 'Bia Lima', serviceName: 'Corte feminino', clientName: 'Giovana Reis', clientPhone: '5511930000001', reminders: {}, createdAt: Date.now(), ...extra });
await ap('A1'); await ap('A2', { professionalId: 'p2', professionalName: 'Ana Souza' }); await ap('A3', { date: ymd(Date.now() - 3 * 86400000) });

const robo = spawn('node', ['/home/user/jz/server/robo/src/index.js'], { env: { ...process.env, EVOLUTION_URL: 'http://127.0.0.1:8090', EVOLUTION_API_KEY: 'k', INSTANCE_NAME: 'teste', WEBHOOK_TOKEN: 'tok', WEBHOOK_BASE: 'http://127.0.0.1:3313', PORT: '3313', GCLOUD_PROJECT: 'demo-robo6', GCAL_API_BASE: 'http://127.0.0.1:8098', GCAL_ROBOT_EMAIL: 'robo@teste.iam.gserviceaccount.com', BOOKING_URL: 'https://studio.exemplo/agendar.html', TZ: process.env.TZ }, stdio: ['ignore', 'pipe', 'pipe'] });
let logs = ''; robo.stdout.on('data', (d) => (logs += d)); robo.stderr.on('data', (d) => (logs += d));
const evOf = (cal, apptId) => cals[cal].get('jz' + Buffer.from(apptId).toString('hex'));
const waitFor = async (f, max = 80000) => { const t0 = Date.now(); while (Date.now() - t0 < max) { if (await f()) return true; await sleep(500); } return false; };

await waitFor(() => evOf('bia@gmail.com', 'A1'));
ok((await db.doc('settings/gcal').get()).data()?.robotEmail === 'robo@teste.iam.gserviceaccount.com', '1a. robô publica o e-mail dele para o painel');
const e1 = evOf('bia@gmail.com', 'A1');
ok(e1 && e1.summary === 'Giovana Reis · Corte feminino' && e1.start.dateTime === `${d1}T10:00:00` && e1.start.timeZone === 'America/Sao_Paulo', '1b. atendimento vira evento na agenda da profissional', e1);
ok(cals['bia@gmail.com'].size === 1, '1c. só a agenda ligada recebe; passado e outra profissional não', [...cals['bia@gmail.com'].keys()]);
const n0 = calls.length; await sleep(62000);
ok(calls.length === n0, '1d. sem mudança, não chama o Google de novo', calls.slice(n0));

// remarcou
await db.doc('appointments/A1').update({ start: '14:00', end: '15:00' });
await waitFor(() => evOf('bia@gmail.com', 'A1')?.start.dateTime.endsWith('14:00:00'));
ok(evOf('bia@gmail.com', 'A1')?.start.dateTime === `${d1}T14:00:00` && cals['bia@gmail.com'].size === 1, '2a. remarcar atualiza o mesmo evento (não duplica)');
// cancelou
await db.doc('appointments/A1').update({ status: 'cancelado', cancelledBy: 'cliente' });
await waitFor(() => !evOf('bia@gmail.com', 'A1'));
ok(!evOf('bia@gmail.com', 'A1') && !(await db.doc('gcalSync/A1').get()).exists, '2b. cancelar apaga o evento');
// troca de agenda
await ap('A4', { start: '16:00', end: '17:00' });
await waitFor(() => evOf('bia@gmail.com', 'A4'));
await db.doc('gcalLinks/p1').set({ calendarId: 'bia2@gmail.com', at: Date.now() });
await waitFor(() => evOf('bia2@gmail.com', 'A4'));
ok(evOf('bia2@gmail.com', 'A4') && !evOf('bia@gmail.com', 'A4'), '3a. trocar a agenda move o evento');
// teste de conexão
await db.collection('gcalTests').add({ proId: 'p1', createdAt: Date.now() });
await waitFor(async () => (await db.doc('gcalStatus/p1').get()).data()?.ok === true, 20000);
const st = (await db.doc('gcalStatus/p1').get()).data();
ok(st?.ok === true && st.calendarId === 'bia2@gmail.com' && cals['bia2@gmail.com'].size === 1, '4a. teste cria e apaga um evento e marca "ligado"', st);
await db.doc('gcalLinks/p2').set({ calendarId: 'naoexiste@gmail.com', at: Date.now() });
await db.collection('gcalTests').add({ proId: 'p2', createdAt: Date.now() });
await waitFor(async () => (await db.doc('gcalStatus/p2').get()).data()?.ok === false, 20000);
ok(/não encontrada/.test((await db.doc('gcalStatus/p2').get()).data()?.error || ''), '4b. agenda não compartilhada mostra erro claro', (await db.doc('gcalStatus/p2').get()).data());
// desligou
await db.doc('gcalLinks/p1').delete();
await waitFor(() => !evOf('bia2@gmail.com', 'A4'));
ok(!evOf('bia2@gmail.com', 'A4'), '5a. desligar o Google Agenda tira os eventos futuros');

robo.kill(); srv.close();
console.log(fail ? `\n${fail} falha(s)\n--- log do robô ---\n${logs.slice(-3000)}` : '\nTudo ok');
process.exit(fail ? 1 : 0);
