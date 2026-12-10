process.env.TZ ||= 'America/Sao_Paulo';
// Robô v3.1 — agendamento com vários serviços (uma mensagem só), comprovante de Pix pelo WhatsApp
// (nunca confirma sozinho), resposta ao lembrete no horário certo e prazo de cancelamento.
import { initializeApp } from '/home/user/jz/server/robo/node_modules/firebase-admin/lib/app/index.js';
import { getFirestore } from '/home/user/jz/server/robo/node_modules/firebase-admin/lib/firestore/index.js';
import { spawn } from 'node:child_process';
process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8085';
initializeApp({ projectId: 'demo-robo4' });
const db = getFirestore();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pad = (n) => String(n).padStart(2, '0');
const local = (ms) => { const d = new Date(ms); return { date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, start: `${pad(d.getHours())}:${pad(Math.floor(d.getMinutes() / 15) * 15)}` }; };
let fail = 0; const ok = (c, m, info) => { console.log(c ? '  ok  ' : '  FAIL', m, !c && info !== undefined ? JSON.stringify(info).slice(0, 600) : ''); if (!c) fail++; };

for (const c of ['appointments', 'messages', 'waCommands', 'settings', 'clients', 'staffPrivate', 'publicSlots', 'services', 'professionals', 'waChats', 'clientIndex', 'proofs', 'finance', 'waStatus']) { const s = await db.collection(c).get(); for (const d of s.docs) await d.ref.delete(); }
const SALON = '5511900002222';
await db.doc('settings/salon').set({ name: 'Studio Teste', phone: SALON, cancelMinHours: 4, deposit: { pixKey: 'salao@exemplo.com', pixName: 'Studio Teste', pixCity: 'Sao Paulo' },
  wa: { enabled: true, menu: true, replies: true, confirm: true, reminder24: false, reminder2h: false, staffNew: false, staffCancel: false, cancel: false, waitlist: false, deposit: true,
    templates: { confirm: 'Agendado {nome}: {servico} com {profissional}, {data} {hora}, total {valor}', depositRequest: 'Sinal {valor_sinal} para {servico}: {pix} ({prazo} min)', replyConfirmed: 'Confirmado {nome}!', replyCancelled: 'Cancelado {nome}, {data} {hora}' } } });
await db.doc('settings/plan').set({ plan: 'plus' });
await db.doc('professionals/p1').set({ name: 'Bia Lima', active: true });
await db.doc('professionals/p2').set({ name: 'Ana Souza', active: true });
await db.doc('services/s1').set({ name: 'Corte feminino', price: 120, duration: 60, active: true, online: true });
await db.doc('services/s5').set({ name: 'Esmaltação', price: 35, duration: 45, active: true, online: true });

const robo = spawn('node', ['/home/user/jz/server/robo/src/index.js'], { env: { ...process.env, EVOLUTION_URL: 'http://127.0.0.1:8090', EVOLUTION_API_KEY: 'k', INSTANCE_NAME: 'teste', WEBHOOK_TOKEN: 'tok', WEBHOOK_BASE: 'http://127.0.0.1:3311', PORT: '3311', GCLOUD_PROJECT: 'demo-robo4', BOOKING_URL: 'https://studio.exemplo/agendar.html', TZ: process.env.TZ }, stdio: ['ignore', 'pipe', 'pipe'] });
let logs = ''; robo.stdout.on('data', (d) => (logs += d)); robo.stderr.on('data', (d) => (logs += d));
await sleep(4000);
await db.collection('waCommands').add({ cmd: 'connect', status: 'pendente', createdAt: Date.now() });
await sleep(5000);
const sentBefore = (await (await fetch('http://127.0.0.1:8090/_sent', { headers: { apikey: 'k' } })).json()).length;
const hook = 'http://127.0.0.1:3311/webhook/tok';
const say = (phone, text) => fetch(hook, { method: 'POST', body: JSON.stringify({ event: 'messages.upsert', data: { key: { remoteJid: `${phone}@s.whatsapp.net`, fromMe: false, id: 'T' + Math.random().toString(36).slice(2) }, message: { conversation: text } } }) });
const img = (phone, id, caption = '') => fetch(hook, { method: 'POST', body: JSON.stringify({ event: 'messages.upsert', data: { key: { remoteJid: `${phone}@s.whatsapp.net`, fromMe: false, id }, pushName: 'Gi', message: { imageMessage: { mimetype: 'image/jpeg', caption, fileLength: 2000 }, base64: 'A'.repeat(1500000) } } }) });
const sentAll = async () => (await (await fetch('http://127.0.0.1:8090/_sent', { headers: { apikey: 'k' } })).json()).slice(sentBefore);
const to = async (n) => (await sentAll()).filter((m) => m.number === n).map((m) => m.text);
const waitSent = async (n, count, max = 45000) => { const t0 = Date.now(); while (Date.now() - t0 < max) { if ((await to(n)).length >= count) return true; await sleep(500); } return false; };

const now = Date.now();
const GI = '5511930000001', HE = '5511930000002', KA = '5511930000003', LU = '5511930000004', MO = '5511930000005';
const base = { origin: 'online', notify: true, reminders: {}, createdAt: Date.now() + 1000 };
// 1) grupo aguardando sinal: corte (Bia) + esmaltação (Ana)
const g = local(now + 2 * 86400000);
await db.doc('appointments/G1').set({ ...base, ...g, end: '15:00', duration: 60, professionalId: 'p1', professionalName: 'Bia Lima', serviceId: 's1', serviceName: 'Corte feminino', price: 120, clientName: 'Giovana Prado', clientPhone: GI, status: 'aguardando_sinal', groupId: 'G1', groupIndex: 0, groupSize: 2, groupLabel: 'Corte feminino + Esmaltação', deposit: { amount: 36, status: 'pendente', mode: 'manual', expiresAt: now + 30 * 60000 } });
await db.doc('appointments/G2').set({ ...base, ...g, start: '15:00', end: '15:45', duration: 45, professionalId: 'p2', professionalName: 'Ana Souza', serviceId: 's5', serviceName: 'Esmaltação', price: 35, clientName: 'Giovana Prado', clientPhone: GI, status: 'aguardando_sinal', groupId: 'G1', groupIndex: 1, groupSize: 2, groupLabel: 'Corte feminino + Esmaltação', deposit: { amount: 10.5, status: 'pendente', mode: 'manual', expiresAt: now + 30 * 60000 } });
// 2) grupo sem sinal: confirmação única
await db.doc('appointments/H1').set({ ...base, ...g, start: '10:00', end: '11:00', duration: 60, professionalId: 'p1', professionalName: 'Bia Lima', serviceId: 's1', serviceName: 'Corte feminino', price: 120, clientName: 'Helena Dias', clientPhone: HE, status: 'agendado', groupId: 'H1', groupIndex: 0, groupSize: 2, groupLabel: 'Corte feminino + Esmaltação' });
await db.doc('appointments/H2').set({ ...base, ...g, start: '11:00', end: '11:45', duration: 45, professionalId: 'p2', professionalName: 'Ana Souza', serviceId: 's5', serviceName: 'Esmaltação', price: 35, clientName: 'Helena Dias', clientPhone: HE, status: 'agendado', groupId: 'H1', groupIndex: 1, groupSize: 2, groupLabel: 'Corte feminino + Esmaltação' });

await waitSent(GI, 1); await waitSent(HE, 1); await sleep(4000);
let gi = await to(GI), he = await to(HE);
ok(gi.length === 1 && /Sinal R\$\s?46,50 para Corte feminino \+ Esmaltação/.test(gi[0]), '1a. grupo: UM pedido de sinal com a soma (36 + 10,50) e os dois serviços', gi);
ok(he.length === 1 && /Corte feminino \+ Esmaltação com Bia Lima e Ana Souza/.test(he[0]) && /R\$\s?155,00/.test(he[0]), '1b. grupo: UMA confirmação com os dois serviços, as duas profissionais e o total', he);

// 3) comprovante
await img(GI, 'IMG1', 'segue o pix');
await waitSent(GI, 2); await waitSent(SALON, 1);
let pf = (await db.collection('proofs').get()).docs.map((d) => ({ id: d.id, ...d.data() }));
const parts = pf[0] ? (await db.collection(`proofs/${pf[0].id}/parts`).get()).docs.map((d) => d.data()) : [];
ok(pf.length === 1 && pf[0].status === 'pendente' && pf[0].expected === 46.5 && pf[0].apptIds.join() === 'G1,G2', '2a. comprovante guardado para conferir, com o valor do grupo', pf[0]);
ok(parts.length === 3 && parts.map((p) => p.data).join('').length === 1500000, '2b. imagem grande dividida em partes (limite de 1 MB do Firestore)', parts.map((p) => p.data.length));
const G1 = (await db.doc('appointments/G1').get()).data();
ok(G1.status === 'aguardando_sinal' && G1.deposit.proofId === pf[0]?.id, '2c. NÃO confirma sozinho: continua aguardando a July', G1.status);
gi = await to(GI);
ok(/Recebemos seu comprovante, Giovana/.test(gi[1]) && /R\$\s?46,50/.test(gi[1]), '2d. cliente recebe "recebemos, aguardando confirmação"', gi[1]);
ok((await to(SALON)).some((t) => /Comprovante de Pix recebido/.test(t) && /Giovana Prado/.test(t)), '2e. salão é avisado');
await img(GI, 'IMG1'); await sleep(3000);
ok((await db.collection('proofs').get()).size === 1, '2f. webhook repetido não duplica');
// aprovação no painel → cliente avisada
await db.doc(`proofs/${pf[0].id}`).update({ status: 'aprovado', decidedBy: 'u_admin', decidedAt: Date.now() });
await waitSent(GI, 3);
ok(/Pix conferido, Giovana/.test((await to(GI))[2] || ''), '2g. depois que a July aprova, a cliente recebe a confirmação', await to(GI));
// imagem sem horário aguardando sinal
await img(MO, 'IMG2'); await waitSent(MO, 1);
ok(/não achei nenhum horário aguardando sinal/.test((await to(MO))[0] || ''), '2h. imagem sem reserva pendente: orienta e não cria comprovante', await to(MO));
ok((await db.collection('proofs').get()).size === 1, '2i. nenhum comprovante novo');

// 4) resposta ao lembrete: vale para o horário que recebeu o lembrete
const k1 = local(now + 5 * 86400000), k2 = local(now + 2 * 86400000);
await db.doc('appointments/K1').set({ ...base, ...k1, end: '23:59', duration: 60, professionalId: 'p1', professionalName: 'Bia Lima', serviceId: 's1', serviceName: 'Corte feminino', price: 120, clientName: 'Karina Melo', clientPhone: KA, status: 'agendado', createdAt: now - 86400000, reminders: { confirm: now - 3600000 } });
await db.doc('appointments/K2').set({ ...base, ...k2, end: '23:59', duration: 60, professionalId: 'p1', professionalName: 'Bia Lima', serviceId: 's1', serviceName: 'Corte feminino', price: 120, clientName: 'Karina Melo', clientPhone: KA, status: 'agendado', createdAt: now - 86400000 });
await sleep(1500);
await say(KA, '2'); await waitSent(KA, 1);
const K1 = (await db.doc('appointments/K1').get()).data(), K2 = (await db.doc('appointments/K2').get()).data();
ok(K1.status === 'cancelado' && K2.status === 'agendado', '3a. "2" cancela o horário do lembrete, não o mais próximo', { K1: K1.status, K2: K2.status });
// 5) prazo de cancelamento
const l1 = local(now + 2 * 3600000);
await db.doc('appointments/L1').set({ ...base, ...l1, end: '23:59', duration: 60, professionalId: 'p1', professionalName: 'Bia Lima', serviceId: 's1', serviceName: 'Corte feminino', price: 120, clientName: 'Luana Reis', clientPhone: LU, status: 'confirmado', createdAt: now - 86400000, reminders: { r2h: now - 600000 } });
await sleep(1500);
await say(LU, '2'); await waitSent(LU, 1);
const L1 = (await db.doc('appointments/L1').get()).data();
ok(L1.status === 'confirmado' && /menos de 4h/.test((await to(LU))[0] || ''), '4a. com menos de 4h, "2" não cancela e passa para a equipe', { st: L1.status, msg: await to(LU) });
const chat = (await db.doc(`waChats/${LU}`).get()).data();
ok(chat?.human === true, '4b. conversa fica com a equipe', chat);

robo.kill();
console.log(fail ? `\n${fail} falha(s)\n--- log do robô ---\n${logs.slice(-3000)}` : '\nTudo ok');
process.exit(fail ? 1 : 0);
