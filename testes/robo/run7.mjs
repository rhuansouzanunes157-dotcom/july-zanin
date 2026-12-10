process.env.TZ ||= 'America/Sao_Paulo';
// Robô v3.2 — backup diário na VPS: cria o arquivo do dia, guarda 30 dias, backup manual, restaurar por data (com cópia de segurança).
import { initializeApp } from '/home/user/jz/server/robo/node_modules/firebase-admin/lib/app/index.js';
import { getFirestore } from '/home/user/jz/server/robo/node_modules/firebase-admin/lib/firestore/index.js';
import { spawn } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync, readdirSync, readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8085';
initializeApp({ projectId: 'demo-robo7' });
const db = getFirestore();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pad = (n) => String(n).padStart(2, '0');
const ymd = (ms = Date.now()) => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
let fail = 0; const ok = (c, m, info) => { console.log(c ? '  ok  ' : '  FAIL', m, !c && info !== undefined ? JSON.stringify(info).slice(0, 600) : ''); if (!c) fail++; };
const waitFor = async (f, max = 90000) => { const t0 = Date.now(); while (Date.now() - t0 < max) { if (await f()) return true; await sleep(500); } return false; };

const DIR = '/tmp/jz-backups-test';
rmSync(DIR, { recursive: true, force: true }); mkdirSync(DIR, { recursive: true });
writeFileSync(`${DIR}/${ymd(Date.now() - 40 * 86400000)}.json.gz`, 'velho');
writeFileSync(`${DIR}/${ymd(Date.now() - 10 * 86400000)}.json.gz`, 'recente');
for (const c of ['appointments', 'settings', 'clients', 'professionals', 'waStatus', 'backupCmds', 'system', 'clientIndex', 'finance']) { const s = await db.collection(c).get(); for (const d of s.docs) await db.recursiveDelete(d.ref); }
await db.doc('settings/salon').set({ name: 'Studio Teste', phone: '5511900002222', wa: { enabled: false, templates: {} } });
await db.doc('settings/plan').set({ plan: 'plus' });
await db.doc('clients/c1').set({ name: 'Giovana Reis', phone: '5511930000001' });
await db.doc('clients/c1/photos/f1').set({ thumb: 'data:x', at: 1 });
await db.doc('clientIndex/5511930000001/bookings/A1').set({ status: 'agendado' });
await db.doc('finance/f1').set({ amount: 100, type: 'in' });

const robo = spawn('node', ['/home/user/jz/server/robo/src/index.js'], { env: { ...process.env, EVOLUTION_URL: 'http://127.0.0.1:8090', EVOLUTION_API_KEY: 'k', INSTANCE_NAME: 'teste', WEBHOOK_TOKEN: 'tok', WEBHOOK_BASE: 'http://127.0.0.1:3314', PORT: '3314', GCLOUD_PROJECT: 'demo-robo7', BACKUP_DIR: DIR, BACKUP_HOUR: '0', TZ: process.env.TZ }, stdio: ['ignore', 'pipe', 'pipe'] });
let logs = ''; robo.stdout.on('data', (d) => (logs += d)); robo.stderr.on('data', (d) => (logs += d));

const today = ymd();
await waitFor(() => readdirSync(DIR).includes(`${today}.json.gz`));
const files = readdirSync(DIR);
ok(files.includes(`${today}.json.gz`), '1a. faz o backup do dia sozinho', files);
const raw = JSON.parse(gunzipSync(readFileSync(`${DIR}/${today}.json.gz`)).toString());
const paths = raw.docs.map((x) => x.p);
ok(paths.includes('clients/c1') && paths.includes('clients/c1/photos/f1') && paths.includes('clientIndex/5511930000001/bookings/A1') && paths.includes('finance/f1'), '1b. inclui subcoleções (fotos, horários da cliente)', paths);
ok(!paths.some((p) => p.startsWith('system/')), '1c. não guarda as chaves do robô (system)');
ok(!files.includes(`${ymd(Date.now() - 40 * 86400000)}.json.gz`) && files.includes(`${ymd(Date.now() - 10 * 86400000)}.json.gz`), '1d. apaga cópias com mais de 30 dias e mantém as recentes', files);
await waitFor(async () => (await db.doc('settings/backup').get()).data()?.last?.date === today, 10000);
const st = (await db.doc('settings/backup').get()).data();
ok(st?.last?.docs >= 5 && st.list.some((x) => x.date === today), '1e. painel recebe a lista e o último backup', st);

// mexe nos dados depois do backup
await db.doc('clients/c1').update({ name: 'NOME ERRADO' });
await db.doc('clients/c2').set({ name: 'Cliente nova' });
await db.doc('finance/f1').delete();
await db.doc('settings/plan').set({ plan: 'expansao' });
const cmd = await db.collection('backupCmds').add({ cmd: 'restaurar', date: today, status: 'pendente', by: 'u_admin', createdAt: Date.now() });
await waitFor(async () => ['ok', 'erro'].includes((await cmd.get()).data()?.status), 60000);
const c = (await cmd.get()).data();
ok(c.status === 'ok', '2a. restauração termina ok', c);
ok((await db.doc('clients/c1').get()).data()?.name === 'Giovana Reis' && (await db.doc('finance/f1').get()).exists, '2b. dados voltam como estavam na data');
ok(!(await db.doc('clients/c2').get()).exists, '2c. o que foi criado depois sai');
ok((await db.doc('settings/plan').get()).data()?.plan === 'expansao', '2d. plano contratado não é mexido pela restauração');
ok((await db.doc('clients/c1/photos/f1').get()).exists, '2e. fotos continuam');
const safety = readdirSync(DIR).find((f) => f.startsWith('antes-de-restaurar'));
ok(!!safety && c.safety && safety.startsWith(c.safety), '2f. antes de restaurar guarda uma cópia de como estava', readdirSync(DIR));
const sraw = JSON.parse(gunzipSync(readFileSync(`${DIR}/${safety}`)).toString());
ok(sraw.docs.some((x) => x.p === 'clients/c2'), '2g. a cópia de segurança tem os dados novos (dá para desfazer)');
// pedido inválido
const bad = await db.collection('backupCmds').add({ cmd: 'restaurar', date: '../../etc', status: 'pendente', by: 'u_admin', createdAt: Date.now() });
await waitFor(async () => (await bad.get()).data()?.status === 'erro', 20000);
ok((await bad.get()).data()?.status === 'erro', '3a. nome de backup inválido é recusado');

robo.kill();
console.log(fail ? `\n${fail} falha(s)\n--- log do robô ---\n${logs.slice(-3000)}` : '\nTudo ok');
process.exit(fail ? 1 : 0);
