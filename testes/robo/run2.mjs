process.env.TZ ||= 'America/Sao_Paulo';
// Robô — funções da versão 2: sinal Pix (manual e Mercado Pago), lista de espera, pesquisa e retorno
import http from 'node:http';
import { initializeApp } from '/home/user/jz/server/robo/node_modules/firebase-admin/lib/app/index.js';
import { getFirestore } from '/home/user/jz/server/robo/node_modules/firebase-admin/lib/firestore/index.js';
import { spawn } from 'node:child_process';
process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8085';
initializeApp({ projectId: 'demo-robo2' });
const db = getFirestore();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pad = (n) => String(n).padStart(2, '0');
const ymd = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
let fail = 0; const ok = (c, m) => { console.log(c ? '  ok  ' : '  FAIL', m); if (!c) fail++; };

// Mercado Pago falso
let mpStatus = 'pending'; const mpCalls = [];
http.createServer((req, res) => {
  let raw = ''; req.on('data', (c) => (raw += c)); req.on('end', () => {
    mpCalls.push({ m: req.method, u: req.url, auth: req.headers.authorization, idem: req.headers['x-idempotency-key'], body: raw ? JSON.parse(raw) : null });
    res.writeHead(200, { 'Content-Type': 'application/json' });
    if (req.method === 'POST') return res.end(JSON.stringify({ id: 9001, status: 'pending', point_of_interaction: { transaction_data: { qr_code: '00020101MPQRCODE', qr_code_base64: 'QkFTRTY0' } } }));
    if (req.method === 'GET') return res.end(JSON.stringify({ id: 9001, status: mpStatus, transaction_amount: 135 }));
    res.end(JSON.stringify({ id: 9001, status: 'cancelled' }));
  });
}).listen(8091);

for (const c of ['appointments', 'messages', 'waCommands', 'settings', 'clients', 'staffPrivate', 'publicSlots', 'services', 'waitlist', 'reviews', 'payments', 'finance']) { const s = await db.collection(c).get(); for (const d of s.docs) await d.ref.delete(); }
const T = { confirm: 'Confirmado {nome} {data} {hora}', depositRequest: 'Sinal {valor_sinal} em {prazo} min: {pix}', depositExpired: 'Liberamos {data} {hora}', waitlistSlot: 'Vaga {servico} {data} {hora} {profissional}', afterVisit: 'Obrigada {nome}! Nota de 1 a 5?', surveyThanks: 'Obrigada pela sinceridade {nome}', surveyThanksHigh: 'Que alegria {nome}! Nota {nota}\nAvalie: {link_avaliacao}', returnReminder: 'Faz {dias} dias do {servico}', replyConfirmed: 'ok', replyCancelled: 'ok', reminder24: 'r24', reminder2h: 'r2h', staffNew: 'novo', staffCancel: 'cancelou', cancel: 'c' };
await db.doc('settings/salon').set({ name: 'Salão Teste', phone: '5511900001111', googleReviewUrl: 'https://g.page/r/teste/review',
  deposit: { mode: 'manual', type: 'percent', value: 30, minPrice: 150, holdMinutes: 30, pixKey: '11999998888', pixName: 'Salao Teste', pixCity: 'Sao Paulo' },
  wa: { enabled: true, menu: false, confirm: true, reminder24: false, reminder2h: false, replies: true, staffNew: false, staffCancel: false, cancel: false, afterVisit: true, afterVisitHours: 1, survey: true, returnReminder: true, waitlist: true, deposit: true, templates: T } });
await db.doc('services/sv1').set({ name: 'Mechas', price: 450, duration: 60, professionalIds: ['p1'], returnDays: 30 });

// robô "instalado" há 10 dias (pesquisa e retorno só valem para atendimentos depois da instalação)
await db.doc('settings/waStatus').set({ installedAt: Date.now() - 10 * 86400000 });
const sentBefore = (await (await fetch('http://127.0.0.1:8090/_sent', { headers: { apikey: 'k' } })).json()).length;
const robo = spawn('node', ['/home/user/jz/server/robo/src/index.js'], { env: { ...process.env, EVOLUTION_URL: 'http://127.0.0.1:8090', EVOLUTION_API_KEY: 'k', INSTANCE_NAME: 'teste', WEBHOOK_TOKEN: 'tok', WEBHOOK_BASE: 'http://127.0.0.1:3311', PORT: '3311', GCLOUD_PROJECT: 'demo-robo2', BOOKING_URL: 'https://x/agendar.html', MP_ACCESS_TOKEN: 'TEST-TOKEN', MP_PAYER_EMAIL: 'pagador@teste.com', MP_API_URL: 'http://127.0.0.1:8091', TZ: process.env.TZ || 'America/Sao_Paulo' }, stdio: ['ignore', 'pipe', 'pipe'] });
let logs = ''; robo.stdout.on('data', (d) => (logs += d)); robo.stderr.on('data', (d) => (logs += d));
await sleep(4000);
await db.collection('waCommands').add({ cmd: 'connect', status: 'pendente', createdAt: Date.now() });
await sleep(6000);
const now = Date.now();
const in2d = ymd(now + 2 * 86400000);
const base = { duration: 60, professionalId: 'p1', professionalName: 'Bia', serviceId: 'sv1', serviceName: 'Mechas', price: 450, origin: 'online', notify: true, reminders: {} };
// E: sinal manual pendente
await db.doc('appointments/E').set({ ...base, date: in2d, start: '09:00', end: '10:00', clientName: 'Eva Sinal', clientPhone: '5511910000001', status: 'aguardando_sinal', createdAt: Date.now(), deposit: { amount: 135, status: 'pendente', mode: 'manual', expiresAt: now + 20 * 60000 } });
// F: sinal manual vencido → libera horário
await db.doc('appointments/F').set({ ...base, date: in2d, start: '11:00', end: '12:00', clientName: 'Fabi Vencida', clientPhone: '5511910000002', status: 'aguardando_sinal', createdAt: Date.now(), deposit: { amount: 135, status: 'pendente', mode: 'manual', expiresAt: now - 3 * 60000 } });
await db.doc(`publicSlots/p1_${in2d}_1100`).set({ professionalId: 'p1', date: in2d, time: '11:00', apptId: 'F', kind: 'appt' });
// G: Mercado Pago
await db.doc('appointments/G').set({ ...base, date: in2d, start: '14:00', end: '15:00', clientName: 'Gabi Pix', clientPhone: '5511910000003', status: 'aguardando_sinal', createdAt: Date.now(), deposit: { amount: 1, status: 'pendente', mode: 'mercadopago', expiresAt: now + 40 * 60000 } });
// W: lista de espera + H cancelado
await db.doc('waitlist/W').set({ name: 'Wanda Espera', phone: '5511910000004', serviceId: 'sv1', serviceName: 'Mechas', professionalId: 'any', dateFrom: ymd(now), dateTo: ymd(now + 5 * 86400000), period: 'qualquer', status: 'ativa', origin: 'online', createdAt: now - 3600000 });
await db.doc('appointments/H').set({ ...base, date: in2d, start: '16:00', end: '17:00', clientName: 'Helo', clientPhone: '5511910000005', status: 'cancelado', cancelledBy: 'cliente', cancelledAt: Date.now(), createdAt: Date.now() - 86400000 });
// I e J: atendimentos concluídos há 2h (pesquisa)
const today = ymd(now);
await db.doc('appointments/I').set({ ...base, origin: 'painel', date: today, start: '07:00', end: '08:00', clientName: 'Iris Nota', clientPhone: '5511910000006', status: 'concluido', completedAt: Date.now(), createdAt: now - 5 * 86400000 });
await db.doc('appointments/J').set({ ...base, origin: 'painel', date: today, start: '07:00', end: '08:00', clientName: 'Julia Nota', clientPhone: '5511910000007', status: 'concluido', completedAt: Date.now(), createdAt: now - 5 * 86400000 });
// K: concluído há 32 dias (retorno de 30 dias)
await db.doc('appointments/K').set({ ...base, origin: 'painel', date: ymd(now - 32 * 86400000), start: '10:00', end: '11:00', clientName: 'Kelly Retorno', clientPhone: '5511910000008', status: 'concluido', completedAt: now - 32 * 86400000, createdAt: now - 40 * 86400000 });
// o pós-atendimento sai 1h depois: simula que já passou
await sleep(1000);
await db.doc('appointments/I').update({ completedAt: Date.now() - 2 * 3600000 });
await db.doc('appointments/J').update({ completedAt: Date.now() - 2 * 3600000 });

console.log('  … aguardando automações (≈75s)');
await sleep(75000);
const sent = async () => (await (await fetch('http://127.0.0.1:8090/_sent', { headers: { apikey: 'k' } })).json()).slice(sentBefore);
let S = await sent(); const to = (n) => S.filter((m) => m.number === n).map((m) => m.text);
const get = async (id) => (await db.doc('appointments/' + id).get()).data();

ok(to('5511910000001').some((t) => t.startsWith('Sinal R$') && t.includes('000201') && t.includes('5406135.00')), 'E: Pix copia e cola enviado (valor do sinal)');
const F = await get('F');
ok(F.status === 'cancelado' && F.deposit.status === 'expirado' && F.cancelledBy === 'sistema', 'F: sinal vencido → horário cancelado');
ok(!(await db.doc(`publicSlots/p1_${in2d}_1100`).get()).exists, 'F: horário liberado na agenda online');
ok(to('5511910000002').some((t) => t.startsWith('Liberamos')), 'F: cliente avisada que o horário foi liberado');
const pay = (await db.doc('payments/G').get()).data();
const post = mpCalls.find((c) => c.m === 'POST');
ok(pay?.qr === '00020101MPQRCODE' && pay.qrBase64 === 'QkFTRTY0', 'G: Mercado Pago gerou o Pix e a página recebe o QR');
ok(post?.auth === 'Bearer TEST-TOKEN' && post.idem === 'sinal-G' && post.body.transaction_amount === 135 && post.body.payment_method_id === 'pix' && post.body.payer.email === 'pagador@teste.com', 'G: cobrança com valor recalculado no servidor (135, não 1) e chave de idempotência');
ok(to('5511910000003').some((t) => t.includes('00020101MPQRCODE')), 'G: código do Mercado Pago enviado no WhatsApp');
ok(to('5511910000004').some((t) => t.startsWith('Vaga Mechas')), 'W: lista de espera avisada da vaga');
ok((await db.doc('waitlist/W').get()).data().status === 'avisada', 'W: marcada como avisada');
ok(to('5511910000006').some((t) => t.startsWith('Obrigada Iris')), 'I: pós-atendimento com pesquisa enviado');
ok(to('5511910000008').some((t) => /^Faz 3\d dias do Mechas/.test(t)), 'K: convite de retorno enviado');

// pagamento aprovado no Mercado Pago
mpStatus = 'approved';
// respostas da pesquisa
const hook = 'http://127.0.0.1:3311/webhook/tok';
const say = (phone, text) => fetch(hook, { method: 'POST', body: JSON.stringify({ event: 'messages.upsert', data: { key: { remoteJid: phone + '@s.whatsapp.net', fromMe: false }, pushName: 'X', message: { conversation: text } } }) });
await say('5511910000006', '5');
await sleep(1500);
await say('5511910000006', 'Amei demais o resultado!');
await say('5511910000007', '2');
await sleep(65000);
S = await sent();
const G = await get('G');
const finG = (await db.collection('finance').where('apptId', '==', 'G').get()).docs.map((d) => d.data());
ok(G.status === 'confirmado' && G.deposit.status === 'pago' && finG.length === 1 && finG[0].category === 'Sinal' && finG[0].amount === 135, 'G: Pix aprovado → horário confirmado e sinal no financeiro');
ok(to('5511910000003').some((t) => t.startsWith('Confirmado Gabi')), 'G: confirmação enviada depois do pagamento');
const rI = (await db.doc('reviews/I').get()).data();
const rJ = (await db.doc('reviews/J').get()).data();
ok(rI?.score === 5 && rI.comment === 'Amei demais o resultado!', 'I: nota 5 e comentário salvos');
ok(to('5511910000006').some((t) => t.includes('https://g.page/r/teste/review')), 'I: nota alta recebe o link do Google');
ok(rJ?.score === 2 && to('5511910000007').some((t) => t.startsWith('Obrigada pela sinceridade')), 'J: nota baixa registrada e respondida');
ok(to('5511900001111').some((t) => t.includes('Avaliação 2★')), 'J: salão alertado da nota baixa');
const dup = to('5511910000001').filter((t) => t.startsWith('Sinal')).length;
ok(dup === 1, 'sem Pix duplicado');
robo.kill();
console.log(fail ? `\n${fail} falha(s)\n--- log do robô ---\n${logs}` : '\nTudo ok');
process.exit(fail ? 1 : 0);
