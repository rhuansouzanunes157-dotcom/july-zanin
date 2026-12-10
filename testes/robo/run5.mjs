process.env.TZ ||= 'America/Sao_Paulo';
// Robô v3.2 — notificações no aparelho (push): quem recebe o quê, teste, aparelho que saiu, comprovante de vale.
import { initializeApp } from '/home/user/jz/server/robo/node_modules/firebase-admin/lib/app/index.js';
import { getFirestore } from '/home/user/jz/server/robo/node_modules/firebase-admin/lib/firestore/index.js';
import { spawn } from 'node:child_process';
import http from 'node:http';
process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8085';
initializeApp({ projectId: 'demo-robo5' });
const db = getFirestore();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pad = (n) => String(n).padStart(2, '0');
const local = (ms) => { const d = new Date(ms); return { date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, start: `${pad(d.getHours())}:${pad(Math.floor(d.getMinutes() / 15) * 15)}` }; };
let fail = 0; const ok = (c, m, info) => { console.log(c ? '  ok  ' : '  FAIL', m, !c && info !== undefined ? JSON.stringify(info).slice(0, 600) : ''); if (!c) fail++; };

// servidor que faz o papel do serviço de push (Google/Apple)
const got = []; const gone = new Set(['https://push.exemplo/velho']);
const srv = http.createServer((req, res) => { let b = ''; req.on('data', (d) => (b += d)); req.on('end', () => { const j = JSON.parse(b); got.push(j); res.statusCode = gone.has(j.endpoint) ? 410 : 201; res.end(); }); }).listen(8097);
const to = (ep) => got.filter((g) => g.endpoint === ep).map((g) => g.payload);
const waitGot = async (n, max = 40000) => { const t0 = Date.now(); while (Date.now() - t0 < max) { if (got.length >= n) return true; await sleep(400); } return false; };

for (const c of ['appointments', 'messages', 'waCommands', 'settings', 'clients', 'staffPrivate', 'services', 'professionals', 'proofs', 'waStatus', 'users', 'pushSubs', 'pushTests', 'system', 'giftCards']) { const s = await db.collection(c).get(); for (const d of s.docs) await d.ref.delete(); }
await db.doc('settings/salon').set({ name: 'Studio Teste', phone: '5511900002222', wa: { enabled: true, menu: true, confirm: false, reminder24: false, reminder2h: false, staffNew: false, staffCancel: false, cancel: false, waitlist: false, deposit: true, templates: {} } });
await db.doc('settings/plan').set({ plan: 'plus' });
await db.doc('professionals/p1').set({ name: 'Bia Lima', active: true });
await db.doc('professionals/p2').set({ name: 'Ana Souza', active: true });
await db.doc('users/u_admin').set({ name: 'July', role: 'admin', active: true, professionalId: 'p_july' });
await db.doc('users/u_bia').set({ name: 'Bia', role: 'profissional', active: true, professionalId: 'p1', perms: { agendaEdit: true } });
await db.doc('users/u_ana').set({ name: 'Ana', role: 'profissional', active: true, professionalId: 'p2', perms: { agendaEdit: true } });
await db.doc('users/u_rec').set({ name: 'Recepção', role: 'recepcao', active: true, perms: { agendaAll: true, checkout: true } });
const EP = { admin: 'https://push.exemplo/admin', bia: 'https://push.exemplo/bia', ana: 'https://push.exemplo/ana', rec: 'https://push.exemplo/rec', velho: 'https://push.exemplo/velho' };
const sub = (uid, ep, events = { novo: true, cancel: true, proof: true }) => ({ uid, endpoint: ep, keys: { p256dh: 'x', auth: 'y' }, events, createdAt: Date.now() });
await db.doc('pushSubs/a').set(sub('u_admin', EP.admin));
await db.doc('pushSubs/b').set(sub('u_bia', EP.bia));
await db.doc('pushSubs/c').set(sub('u_ana', EP.ana));
await db.doc('pushSubs/d').set(sub('u_rec', EP.rec, { novo: false, cancel: true, proof: true }));
await db.doc('pushSubs/e').set(sub('u_admin', EP.velho));

const robo = spawn('node', ['/home/user/jz/server/robo/src/index.js'], { env: { ...process.env, EVOLUTION_URL: 'http://127.0.0.1:8090', EVOLUTION_API_KEY: 'k', INSTANCE_NAME: 'teste', WEBHOOK_TOKEN: 'tok', WEBHOOK_BASE: 'http://127.0.0.1:3312', PORT: '3312', GCLOUD_PROJECT: 'demo-robo5', BOOKING_URL: 'https://studio.exemplo/agendar.html', PUSH_MOCK_URL: 'http://127.0.0.1:8097/', TZ: process.env.TZ }, stdio: ['ignore', 'pipe', 'pipe'] });
let logs = ''; robo.stdout.on('data', (d) => (logs += d)); robo.stderr.on('data', (d) => (logs += d));
await sleep(5000);
const pk = (await db.doc('settings/push').get()).data();
const vk = (await db.doc('system/vapid').get()).data();
if (!pk) { console.log('LOGS', logs.slice(-2500)); robo.kill(); srv.close(); process.exit(1); }
ok(pk?.publicKey && vk?.privateKey && pk.publicKey === vk.publicKey && !('privateKey' in pk), '1a. robô cria as chaves e publica só a pública');

// novo agendamento online para a Bia
const now = Date.now(); const t = local(now + 3 * 86400000);
await db.doc('appointments/N1').set({ ...t, end: '23:59', duration: 60, origin: 'online', status: 'agendado', professionalId: 'p1', professionalName: 'Bia Lima', serviceId: 's1', serviceName: 'Corte feminino', clientName: 'Giovana Reis', clientPhone: '5511930000001', reminders: {}, createdAt: Date.now() + 1000 });
await waitGot(3);
await sleep(1500);
ok(to(EP.admin).length === 1 && /Giovana/.test(to(EP.admin)[0].title) && /Corte feminino com Bia/.test(to(EP.admin)[0].body), '2a. admin recebe "Novo agendamento" com cliente, serviço e profissional', to(EP.admin));
ok(to(EP.bia).length === 1, '2b. a profissional do horário recebe', got);
ok(to(EP.ana).length === 0, '2c. outra profissional não recebe');
ok(to(EP.rec).length === 0, '2d. quem desligou "novo agendamento" não recebe');
ok((await db.doc('pushSubs/e').get()).exists === false, '2e. aparelho que saiu (410) é apagado');
ok(!!(await db.doc('appointments/N1').get()).data().reminders?.pushNew, '2f. marca no horário para não repetir');
const before = got.length; await sleep(32000);
ok(got.length === before, '2g. não envia de novo no ciclo seguinte', got.length - before);

// cliente cancela
await db.doc('appointments/N1').update({ status: 'cancelado', cancelledBy: 'cliente', cancelledAt: Date.now() + 1000 });
await waitGot(before + 3);
ok(to(EP.admin).some((p) => /Cancelou/.test(p.title)) && to(EP.bia).some((p) => /Cancelou/.test(p.title)) && to(EP.rec).some((p) => /Cancelou/.test(p.title)), '3a. cancelamento chega para admin, recepção e profissional');

// comprovante pendente: só quem tem financeiro
const b2 = got.length;
await db.doc('proofs/PF1').set({ status: 'pendente', clientName: 'Helena Prado', serviceName: 'Mechas', createdAt: Date.now() + 1000 });
await waitGot(b2 + 1); await sleep(1500);
const pf = got.slice(b2);
ok(pf.length === 1 && pf[0].endpoint === EP.admin && /Comprovante/.test(pf[0].payload.title), '3b. comprovante de Pix só para quem cuida do financeiro', pf);
ok(!!(await db.doc('proofs/PF1').get()).data().pushed, '3c. comprovante marcado como avisado');

// teste pedido pelo painel
const b3 = got.length;
await db.collection('pushTests').add({ uid: 'u_bia', createdAt: Date.now() });
await waitGot(b3 + 1); await sleep(800);
ok(got.slice(b3).length === 1 && got[b3].endpoint === EP.bia && /Teste/.test(got[b3].payload.title), '4a. "Enviar um teste" chega só no aparelho de quem pediu', got.slice(b3));
ok((await db.collection('pushTests').get()).empty, '4b. pedido de teste é apagado');

// plano sem o módulo: não envia
await db.doc('settings/plan').set({ plan: 'plus', modules: { push: false } }); await sleep(800);
const b4 = got.length;
await db.doc('appointments/N2').set({ ...local(now + 4 * 86400000), end: '23:59', duration: 60, origin: 'online', status: 'agendado', professionalId: 'p1', professionalName: 'Bia Lima', serviceId: 's1', serviceName: 'Corte feminino', clientName: 'Karina Melo', clientPhone: '5511930000003', reminders: {}, createdAt: Date.now() + 1000 });
await sleep(33000);
ok(got.length === b4, '5a. com o módulo desligado no plano, não envia', got.slice(b4));

robo.kill(); srv.close();
console.log(fail ? `\n${fail} falha(s)\n--- log do robô ---\n${logs.slice(-3000)}` : '\nTudo ok');
process.exit(fail ? 1 : 0);
