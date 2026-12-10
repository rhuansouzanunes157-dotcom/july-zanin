process.env.TZ ||= 'America/Sao_Paulo';
// Teste de ponta a ponta do robô: emulador do Firestore + Evolution falsa
import { initializeApp } from '/home/user/jz/server/robo/node_modules/firebase-admin/lib/app/index.js';
import { getFirestore } from '/home/user/jz/server/robo/node_modules/firebase-admin/lib/firestore/index.js';
import { spawn } from 'node:child_process';
process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8085';
initializeApp({ projectId: 'demo-robo' });
const db = getFirestore();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pad = (n) => String(n).padStart(2, '0');
const local = (ms) => { const d = new Date(ms); return { date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, start: `${pad(d.getHours())}:${pad(Math.floor(d.getMinutes() / 15) * 15)}` }; };
let fail = 0; const ok = (c, m) => { console.log(c ? '  ok  ' : '  FAIL', m); if (!c) fail++; };

// limpa
for (const c of ['appointments', 'messages', 'waCommands', 'settings', 'clients', 'staffPrivate', 'publicSlots']) { const s = await db.collection(c).get(); for (const d of s.docs) await d.ref.delete(); }
const T = { confirm: 'Olá {nome}, agendado {data} {hora} com {profissional}', reminder24: 'Lembrete amanhã {hora}. 1 confirma 2 cancela', reminder2h: 'Hoje às {hora}', replyConfirmed: 'Confirmado {nome}!', replyCancelled: 'Cancelado {nome}', staffNew: 'Novo: {nome_completo} {hora}', staffCancel: 'Cancelou: {nome_completo}', cancel: 'Salão cancelou {data}' };
await db.doc('settings/salon').set({ name: 'Salão Teste', cancelMinHours: 1, wa: { enabled: true, menu: false, confirm: true, reminder24: true, reminder2h: true, reminder2hHours: 2, replies: true, staffNew: true, staffCancel: true, cancel: true, templates: T } });
await db.doc('staffPrivate/p1').set({ phone: '5511955554444' });

const sentBefore = (await (await fetch('http://127.0.0.1:8090/_sent', { headers: { apikey: 'k' } })).json()).length;
const robo = spawn('node', ['/home/user/jz/server/robo/src/index.js'], { env: { ...process.env, EVOLUTION_URL: 'http://127.0.0.1:8090', EVOLUTION_API_KEY: 'k', INSTANCE_NAME: 'teste', WEBHOOK_TOKEN: 'tok', WEBHOOK_BASE: 'http://127.0.0.1:3311', PORT: '3311', GCLOUD_PROJECT: 'demo-robo', BOOKING_URL: 'https://x/agendar.html', TZ: process.env.TZ || 'America/Sao_Paulo' }, stdio: ['ignore', 'pipe', 'pipe'] });
let logs = ''; robo.stdout.on('data', (d) => (logs += d)); robo.stderr.on('data', (d) => (logs += d));
await sleep(4000);
const now = Date.now();
const old = now - 3 * 86400000;
// A: online, criado agora, amanhã → confirmação + aviso à profissional
const a = local(now + 26 * 3600000);
await db.doc('appointments/A').set({ ...a, end: '23:59', duration: 60, clientName: 'Ana Cliente', clientPhone: '5511911112222', professionalId: 'p1', professionalName: 'Bia', serviceName: 'Corte', status: 'confirmado', origin: 'online', createdAt: Date.now(), notify: true, reminders: {} });
// B: daqui ~1h30, criado há 3 dias → lembrete do dia (e depois cliente responde 2)
const b = local(now + 90 * 60000);
await db.doc('appointments/B').set({ ...b, end: '23:59', duration: 60, clientName: 'Bruna Cliente', clientPhone: '5511933334444', professionalId: 'p1', professionalName: 'Bia', serviceName: 'Escova', status: 'agendado', origin: 'painel', createdAt: old, reminders: {} });
await db.doc(`publicSlots/p1_${b.date}_${b.start.replace(':', '')}`).set({ professionalId: 'p1', date: b.date, time: b.start, apptId: 'B', kind: 'appt' });
// C: daqui ~20h, criado há 3 dias → lembrete da véspera (e depois cliente responde 1)
const c = local(now + 20 * 3600000);
await db.doc('appointments/C').set({ ...c, end: '23:59', duration: 60, clientName: 'Carla Cliente', clientPhone: '5511955556666', professionalId: 'p1', professionalName: 'Bia', serviceName: 'Unha', status: 'agendado', origin: 'painel', createdAt: old, reminders: {} });
// D: notify false → nada
await db.doc('appointments/D').set({ ...a, end: '23:59', duration: 60, clientName: 'Dani', clientPhone: '5511977778888', professionalId: 'p1', professionalName: 'Bia', serviceName: 'Corte', status: 'agendado', origin: 'painel', createdAt: Date.now(), notify: false, reminders: {} });
// comando de conexão
await db.collection('waCommands').add({ cmd: 'connect', status: 'pendente', createdAt: Date.now() });
await sleep(1500);
const st1 = (await db.doc('settings/waStatus').get()).data();
ok(st1?.qr === 'data:image/png;base64,QRFAKE' || st1?.state === 'open', 'QR code gerado para o painel');
await sleep(4000);
const st2 = (await db.doc('settings/waStatus').get()).data();
ok(st2?.state === 'open' && st2?.number === '5511987654321', 'conectado após leitura do QR (número ' + st2?.number + ')');
// mensagem manual com número inválido
await db.collection('messages').add({ to: '5511000000000', text: 'x', kind: 'manual', status: 'fila', createdAt: Date.now() });
console.log('  … aguardando automações (≈40s)');
await sleep(55000);
let sent = (await (await fetch('http://127.0.0.1:8090/_sent', { headers: { apikey: 'k' } })).json()).slice(sentBefore);
const to = (n) => sent.filter((m) => m.number === n).map((m) => m.text);
ok(to('5511911112222').some((t) => t.startsWith('Olá Ana')), 'A: confirmação enviada à cliente');
ok(to('5511955554444').some((t) => t.startsWith('Novo: Ana Cliente')), 'A: profissional avisada do agendamento online');
ok(to('5511933334444').some((t) => t.startsWith('Hoje às')), 'B: lembrete do dia enviado');
ok(to('5511955556666').some((t) => t.startsWith('Lembrete amanhã')), 'C: lembrete da véspera enviado');
ok(!to('5511977778888').length, 'D: cliente sem consentimento não recebe nada');
const bad = (await db.collection('messages').where('to', '==', '5511000000000').get()).docs[0]?.data();
ok(bad?.status === 'erro' && /sem WhatsApp/.test(bad.error), 'número sem WhatsApp marcado como erro');
// respostas
const hook = 'http://127.0.0.1:3311/webhook/tok';
await fetch(hook, { method: 'POST', body: JSON.stringify({ event: 'messages.upsert', data: { key: { remoteJid: '551155556666@s.whatsapp.net', fromMe: false }, pushName: 'Carla', message: { conversation: '1' } } }) }); // sem o 9º dígito
await fetch(hook, { method: 'POST', body: JSON.stringify({ event: 'messages.upsert', data: { key: { remoteJid: '123456@lid', remoteJidAlt: '5511933334444@s.whatsapp.net', fromMe: false }, message: { extendedTextMessage: { text: 'Cancelar' } } } }) });
await fetch(hook, { method: 'POST', body: JSON.stringify({ event: 'messages.upsert', data: { key: { remoteJid: '5511911112222@s.whatsapp.net', fromMe: false }, message: { conversation: 'oi, tudo bem?' } } }) });
await sleep(14000);
const C = (await db.doc('appointments/C').get()).data();
const B = (await db.doc('appointments/B').get()).data();
ok(C.status === 'confirmado' && C.confirmedByClient, 'C: cliente respondeu 1 → confirmado (número sem 9º dígito)');
ok(B.status === 'cancelado' && B.cancelledBy === 'cliente', 'B: cliente respondeu "Cancelar" → cancelado (endereço @lid)');
ok(!(await db.doc(`publicSlots/p1_${b.date}_${b.start.replace(':', '')}`).get()).exists, 'B: horário liberado na agenda online');
sent = (await (await fetch('http://127.0.0.1:8090/_sent', { headers: { apikey: 'k' } })).json()).slice(sentBefore);
ok(to('5511955556666').some((t) => t.startsWith('Confirmado Carla')), 'C: resposta automática de confirmação');
ok(sent.filter((m) => m.number === '5511933334444').some((m) => m.text.startsWith('Cancelado Bruna')), 'B: resposta automática de cancelamento');
ok(sent.filter((m) => m.number === '5511911112222').length === 1, 'mensagem comum ("oi") é ignorada');
const dupe = sent.filter((m) => m.number === '5511911112222' && m.text.startsWith('Olá')).length;
ok(dupe === 1, 'sem mensagens duplicadas');
robo.kill();
console.log(fail ? `\n${fail} falha(s)\n--- log do robô ---\n${logs}` : '\nTudo ok');
process.exit(fail ? 1 : 0);
