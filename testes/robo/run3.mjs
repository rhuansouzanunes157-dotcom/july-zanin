process.env.TZ ||= 'America/Sao_Paulo';
// Robô — menu automático do WhatsApp (sem IA): opções, cancelamento, passagem para a equipe, anti-spam
import { initializeApp } from '/home/user/jz/server/robo/node_modules/firebase-admin/lib/app/index.js';
import { getFirestore } from '/home/user/jz/server/robo/node_modules/firebase-admin/lib/firestore/index.js';
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8085';
initializeApp({ projectId: 'demo-robo3' });
const db = getFirestore();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pad = (n) => String(n).padStart(2, '0');
const local = (ms) => { const d = new Date(ms); return { date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, start: `${pad(d.getHours())}:${pad(Math.floor(d.getMinutes() / 15) * 15)}` }; };
let fail = 0; const ok = (c, m, info) => { console.log(c ? '  ok  ' : '  FAIL', m, !c && info !== undefined ? JSON.stringify(info).slice(0, 500) : ''); if (!c) fail++; };

ok(readFileSync('/home/user/jz/server/robo/src/menu.js', 'utf8') === readFileSync('/home/user/jz/site/assets/js/wa-menu.js', 'utf8'), 'mesma regra do menu no robô e no simulador do painel (arquivos idênticos)');

for (const c of ['appointments', 'messages', 'waCommands', 'settings', 'clients', 'staffPrivate', 'publicSlots', 'services', 'professionals', 'waChats', 'clientIndex']) { const s = await db.collection(c).get(); for (const d of s.docs) await d.ref.delete(); }
const SALON = '5511900001111';
await db.doc('settings/salon').set({ name: 'Studio Teste', phone: SALON, address: 'Rua das Flores, 100 — Centro', instagram: '@studioteste', cancelMinHours: 4, wa: { enabled: true, menu: true, menuHumanHours: 12, replies: true, confirm: false, reminder24: false, reminder2h: false, staffNew: false, staffCancel: false, cancel: false, waitlist: false, templates: { replyConfirmed: 'Confirmado {nome}!', replyCancelled: 'Cancelado {nome}, {data} {hora}' } } });
const H = { on: true, start: '09:00', end: '19:00' };
await db.doc('professionals/p1').set({ name: 'Bia Lima', active: true, hours: { 0: { on: false }, 1: H, 2: H, 3: H, 4: H, 5: H, 6: { on: true, start: '08:00', end: '17:00' } } });
await db.doc('staffPrivate/p1').set({ phone: '5511955554444' });
await db.doc('services/s1').set({ name: 'Corte feminino', category: 'Cabelo', price: 120, duration: 60, active: true, online: true });
await db.doc('services/s2').set({ name: 'Mechas', category: 'Cabelo', price: 450, priceFrom: true, duration: 180, active: true, online: true });
await db.doc('services/s3').set({ name: 'Uso interno', category: 'Outros', price: 1, duration: 15, active: true, online: false });
await db.doc('services/s4').set({ name: 'Serviço antigo', category: 'Cabelo', price: 99, duration: 30, active: false });
await db.doc('services/s5').set({ name: 'Esmaltação', category: 'Unhas', price: 35, duration: 45, active: true, online: true });
await db.doc('clients/c1').set({ name: 'Rita Souza', phone: '5511920000001' });

const now = Date.now();
const base = { duration: 60, professionalId: 'p1', professionalName: 'Bia Lima', serviceId: 's1', serviceName: 'Corte feminino', price: 120, origin: 'painel', notify: true, reminders: {}, createdAt: now - 86400000 };
const a1 = local(now + 3 * 86400000), a2 = local(now + 5 * 86400000), a3 = local(now + 2 * 3600000);
await db.doc('appointments/R1').set({ ...base, ...a1, end: '23:59', clientName: 'Rita Souza', clientPhone: '5511920000001', clientId: 'c1', status: 'confirmado' });
await db.doc(`publicSlots/p1_${a1.date}_${a1.start.replace(':', '')}`).set({ professionalId: 'p1', date: a1.date, time: a1.start, apptId: 'R1', kind: 'appt' });
await db.doc('appointments/R2').set({ ...base, ...a2, end: '23:59', clientName: 'Rita Souza', clientPhone: '5511920000001', clientId: 'c1', status: 'confirmado', deposit: { amount: 40, status: 'pago', mode: 'manual' } });
await db.doc('appointments/R3').set({ ...base, ...a3, end: '23:59', clientName: 'Rita Souza', clientPhone: '5511920000001', clientId: 'c1', status: 'agendado' });
// Uli: tem lembrete enviado há 1h → "1" confirma; depois do menu, "2" é a opção do menu
const u1 = local(now + 22 * 3600000);
await db.doc('appointments/U1').set({ ...base, ...u1, end: '23:59', clientName: 'Uli Reis', clientPhone: '5511920000005', status: 'agendado', reminders: { r24: now - 3600000 } });

const sentBefore = (await (await fetch('http://127.0.0.1:8090/_sent', { headers: { apikey: 'k' } })).json()).length;
const robo = spawn('node', ['/home/user/jz/server/robo/src/index.js'], { env: { ...process.env, EVOLUTION_URL: 'http://127.0.0.1:8090', EVOLUTION_API_KEY: 'k', INSTANCE_NAME: 'teste', WEBHOOK_TOKEN: 'tok', WEBHOOK_BASE: 'http://127.0.0.1:3311', PORT: '3311', GCLOUD_PROJECT: 'demo-robo3', BOOKING_URL: 'https://studio.exemplo/agendar.html', TZ: process.env.TZ }, stdio: ['ignore', 'pipe', 'pipe'] });
let logs = ''; robo.stdout.on('data', (d) => (logs += d)); robo.stderr.on('data', (d) => (logs += d));
await sleep(4000);
await db.collection('waCommands').add({ cmd: 'connect', status: 'pendente', createdAt: Date.now() });
await sleep(5000);

const hook = 'http://127.0.0.1:3311/webhook/tok';
const say = (phone, text, pushName = '') => fetch(hook, { method: 'POST', body: JSON.stringify({ event: 'messages.upsert', data: { key: { remoteJid: `${phone}@s.whatsapp.net`, fromMe: false }, pushName, message: { conversation: text } } }) });
const echo = (phone, text) => fetch(hook, { method: 'POST', body: JSON.stringify({ event: 'messages.upsert', data: { key: { remoteJid: `${phone}@s.whatsapp.net`, fromMe: true }, message: { conversation: text } } }) });
const sentAll = async () => (await (await fetch('http://127.0.0.1:8090/_sent', { headers: { apikey: 'k' } })).json()).slice(sentBefore);
const to = async (n) => (await sentAll()).filter((m) => m.number === n).map((m) => m.text);
const waitSent = async (n, count, max = 40000) => { const t0 = Date.now(); while (Date.now() - t0 < max) { if ((await to(n)).length >= count) return true; await sleep(500); } return false; };
const RITA = '5511920000001', SOL = '5511920000002', TINA = '5511920000003', ULI = '5511920000005', VIC = '5511920000006', WES = '5511920000007';

// 1. boas-vindas com o nome do cadastro
await say(RITA, 'Oi, bom dia!', 'Ritinha'); await waitSent(RITA, 1);
let r = await to(RITA);
ok(/Olá, Rita!/.test(r[0]) && /\*1\* · Serviços e preços/.test(r[0]) && /\*5\* · Falar com a equipe/.test(r[0]), '1. "Oi, bom dia!" → menu com o nome da cliente (do cadastro)', r[0]);
// 2. serviços e preços
await say(RITA, '1'); await waitSent(RITA, 2); r = await to(RITA);
ok(/\*Cabelo\*/.test(r[1]) && /Corte feminino — R\$\s?120,00 · 1h/.test(r[1]) && /Mechas — a partir de R\$\s?450,00 · 3h/.test(r[1]) && /\*Unhas\*/.test(r[1]), '2a. opção 1 → tabela por categoria, com "a partir de" e duração', r[1]);
ok(!/Uso interno|Serviço antigo/.test(r[1]), '2b. serviços ocultos do online e inativos não aparecem');
// 3. meus horários
await say(RITA, '3'); await waitSent(RITA, 3); r = await to(RITA);
ok(/Seus próximos horários/.test(r[2]) && (r[2].match(/^\*\d\)\*/gm) || []).length === 3, '3. opção 3 → lista os 3 próximos horários', r[2]);
// 4. cancelar o 2º (R1, daqui 3 dias)
await say(RITA, 'cancelar 2'); await waitSent(RITA, 4); await sleep(800); r = await to(RITA);
const R1 = (await db.doc('appointments/R1').get()).data();
ok(R1.status === 'cancelado' && R1.cancelledBy === 'cliente' && R1.cancelledVia === 'whatsapp-menu', '4a. "cancelar 2" cancela o horário certo', R1.status);
ok(!(await db.doc(`publicSlots/p1_${a1.date}_${a1.start.replace(':', '')}`).get()).exists, '4b. vaga liberada na agenda online');
ok(/^Cancelado Rita/.test(r[3]), '4c. resposta de cancelamento (texto do salão)', r[3]);
ok((await db.doc('appointments/R3').get()).data().status === 'agendado' && (await db.doc('appointments/R2').get()).data().status === 'confirmado', '4d. os outros horários continuam marcados');
// 5. horário com sinal pago → passa para a equipe, não cancela
await say(RITA, '3'); await waitSent(RITA, 5);
r = await to(RITA); const idxR2 = (r[4].split('\n').filter((l) => /^\*\d\)\*/.test(l)).findIndex((l) => l.includes(a2.date.slice(8, 10) + '/' + a2.date.slice(5, 7)))) + 1;
await say(RITA, `cancelar ${idxR2}`); await waitSent(RITA, 6); await sleep(1500); r = await to(RITA);
ok(/sinal pago/.test(r[5]) && (await db.doc('appointments/R2').get()).data().status === 'confirmado', '5a. horário com sinal pago não é cancelado pelo robô', r[5]);
let chat = (await db.doc(`waChats/${RITA}`).get()).data();
ok(chat?.human === true && chat.humanUntil > Date.now() + 11 * 3600000, '5b. conversa passa para a equipe por 12h', chat);
await waitSent(SALON, 1);
const alert = (await to(SALON))[0] || '';
ok(/Rita Souza\* pediu atendimento/.test(alert) && alert.includes(`wa.me/${RITA}`), '5c. salão recebe aviso com o link da conversa', alert);
// 6. em atendimento humano o robô não responde
await say(RITA, 'oi? alguém?'); await sleep(7000);
ok((await to(RITA)).length === 6, '6a. com a equipe atendendo, o robô fica em silêncio');
chat = (await db.doc(`waChats/${RITA}`).get()).data();
ok(chat.unread === 1, '6b. mensagem conta como não lida para a equipe');
const inHum = (await db.collection('messages').where('from', '==', RITA).where('kind', '==', 'humano').get()).size;
ok(inHum === 1, '6c. mensagem registrada no histórico');
// 7. painel devolve ao robô → endereço e horário
await db.doc(`waChats/${RITA}`).update({ human: false, humanUntil: 0, unread: 0 });
await say(RITA, '4'); await waitSent(RITA, 7); r = await to(RITA);
ok(/Rua das Flores, 100/.test(r[6]) && /maps\.google\.com/.test(r[6]) && /Segunda a sexta: 09:00 às 19:00/.test(r[6]) && /Sábado: 08:00 às 17:00/.test(r[6]) && /Domingo: fechado/.test(r[6]) && /@studioteste/.test(r[6]), '7. devolvido ao robô; opção 4 → endereço, mapa, horários e Instagram', r[6]);
// 8. texto que o robô não entende: explica uma vez e depois fica quieto
await say(RITA, 'vcs fazem botox capilar?'); await waitSent(RITA, 8); r = await to(RITA);
ok(/não entendi/.test(r[7]), '8a. pergunta livre → explica como usar o menu', r[7]);
await say(RITA, 'e progressiva?'); await sleep(7000);
ok((await to(RITA)).length === 8, '8b. segunda pergunta logo em seguida → não repete (sem spam)');
// 9. cliente sem horários / agendar
await say(SOL, '2', 'Sol'); await waitSent(SOL, 1);
await say(SOL, '3'); await waitSent(SOL, 2); let s = await to(SOL);
ok(s[0].includes('https://studio.exemplo/agendar.html'), '9a. opção 2 → link de agendamento', s[0]);
ok(/Não encontrei horários/.test(s[1]), '9b. opção 3 sem horários → explica e manda o link', s[1]);
// 10. equipe responde pelo celular → robô sai da conversa
await echo(SOL, 'Oi Sol! Aqui é a July, posso te ajudar?'); await sleep(1500);
chat = (await db.doc(`waChats/${SOL}`).get()).data();
ok(chat?.human === true && chat.humanReason === 'equipe respondeu', '10a. equipe digitou no celular → robô sai da conversa', chat);
await say(SOL, '1'); await sleep(7000);
ok((await to(SOL)).length === 2, '10b. robô não interrompe a conversa da equipe');
// 11. eco das mensagens do próprio robô não conta como equipe
await say(TINA, 'Olá'); await waitSent(TINA, 1);
await echo(TINA, (await to(TINA))[0]); await sleep(1500);
await say(TINA, '2'); await waitSent(TINA, 2);
ok((await to(TINA)).length === 2 && !(await db.doc(`waChats/${TINA}`).get()).data()?.human, '11. eco da própria mensagem do robô não pausa o atendimento');
// 12. resposta ao lembrete tem prioridade; depois do menu, "2" é opção do menu
await say(ULI, '1'); await waitSent(ULI, 1); await sleep(800);
ok((await db.doc('appointments/U1').get()).data().status === 'confirmado' && /^Confirmado Uli/.test((await to(ULI))[0]), '12a. "1" depois do lembrete confirma o horário');
await say(ULI, 'menu'); await waitSent(ULI, 2);
await say(ULI, '2'); await waitSent(ULI, 3); await sleep(800);
const U1 = (await db.doc('appointments/U1').get()).data();
ok(U1.status === 'confirmado' && (await to(ULI))[2].includes('agendar.html'), '12b. "2" logo depois do menu = agendar (não cancela o horário!)', { st: U1.status, t: (await to(ULI))[2] });
// 13. número do salão e da equipe não recebem menu
await say(SALON, 'oi'); await say('5511955554444', 'oi'); await sleep(7000);
ok((await to(SALON)).length === 1 && !(await to('5511955554444')).length, '13. salão e equipe não recebem o menu');
// 14. limite anti-loop
await db.doc(`waChats/${VIC}`).set({ phone: VIC, rateAt: Date.now(), rateN: 20 });
await say(VIC, 'oi'); await sleep(6000);
ok(!(await to(VIC)).length, '14. mais de 20 respostas na hora → robô para (proteção contra loop/bloqueio)');
// 15. menu desligado
await db.doc('settings/salon').set({ wa: { menu: false } }, { merge: true }); await sleep(1200);
await say(WES, 'oi'); await sleep(6000);
ok(!(await to(WES)).length, '15. menu desligado no painel → robô não responde');
// 15b. plano sem menu automático: mesmo ligado no painel, o robô não responde
await db.doc('settings/salon').set({ wa: { menu: true } }, { merge: true });
await db.doc('settings/plan').set({ plan: 'individual', modules: { waMenu: false } }); await sleep(1500);
await say('5511920000008', 'oi'); await sleep(6000);
ok(!(await to('5511920000008')).length, '15b. plano sem o módulo de menu → robô não responde');
await db.doc('settings/plan').set({ plan: 'plus' }); await sleep(1500);
await say('5511920000009', 'oi'); await waitSent('5511920000009', 1);
ok((await to('5511920000009')).length === 1, '15c. plano com o módulo → volta a responder');
// 16. intervalo entre envios (anti-bloqueio)
const ts = (await db.collection('messages').where('kind', '==', 'menu').where('status', '==', 'enviado').get()).docs.map((d) => d.data().sentAt).sort((a, b) => a - b);
const gaps = ts.slice(1).map((t, i) => t - ts[i]);
ok(gaps.length > 5 && Math.min(...gaps) >= 2000, `16. envios espaçados (menor intervalo ${Math.min(...gaps)}ms)`);
ok((await sentAll()).every((m) => m.delay >= 1000), '16b. cada envio com "digitando…" (delay)');

robo.kill();
console.log(fail ? `\n${fail} falha(s)\n--- log do robô ---\n${logs.slice(-4000)}` : '\nTudo ok');
process.exit(fail ? 1 : 0);
