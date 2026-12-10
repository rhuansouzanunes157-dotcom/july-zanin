// Testes das funções da versão 2 (modo demonstração)
import { chromium } from '/opt/node22/lib/node_modules/playwright/index.mjs';
const base = 'http://localhost:8099';
const shots = '/tmp/shots';
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } });
const page = await ctx.newPage();
const errors = [];
const watchErr = (p) => { p.on('console', (m) => { if (m.type() === 'error') errors.push(`[console] ${m.text()}`); }); p.on('pageerror', (e) => errors.push('[pageerror] ' + e.message)); };
watchErr(page);
const db = (p = page) => p.evaluate(() => JSON.parse(localStorage.getItem('jz_demo_db_v4')));
const ok = (name, cond, info) => { console.log(cond ? 'OK  ' : 'FAIL', name, info !== undefined ? JSON.stringify(info) : ''); if (!cond) errors.push('FAIL ' + name); };
const closeModals = async () => { await page.evaluate(() => document.querySelectorAll('.modal-wrap [data-close]').forEach((b) => b.click())); await page.waitForTimeout(300); };

await page.goto(base + '/index.html');
await page.click('[data-demo="july@demo.com"]');
await page.waitForSelector('.kpis');
await page.evaluate(() => import('./assets/js/app.js').then((m) => m.S.db.update('settings', 'salon', { loyalty: { on: false } }))); await page.waitForTimeout(300); // valores sem cashback (o cashback tem teste próprio em v32.mjs)
await page.waitForTimeout(1200);

// 1) ficha online anexada sozinha
let s = await db();
const yas = Object.entries(s.clients).find(([, c]) => c.name === 'Yasmin Ferraz');
ok('anamnese online vira ficha', yas && yas[1].anamnesis?.answers?.alergia?.v === 'sim' && s.intake.in1.applied === true, { client: !!yas, applied: s.intake.in1.applied });

// 2) ficha da cliente com alerta + fotos
await page.evaluate(() => import('./assets/js/modals.js').then((m) => m.openClient('c3', 'ficha')));
await page.waitForSelector('.an-list');
ok('alerta de alergia na ficha', (await page.textContent('.modal .alert.err')).includes('Amônia'));
await page.screenshot({ path: `${shots}/v2-ficha.png` });
await page.click('[data-tab="fotos"]');
await page.waitForSelector('#ph-add');
await page.click('#ph-add');
await page.waitForSelector('#phf');
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP4z8DAwMDAxMDAwMDAAAANHQEDK+mmyAAAAABJRU5ErkJggg==', 'base64');
await page.setInputFiles('#phf input[type=file]', { name: 'antes.png', mimeType: 'image/png', buffer: png });
await page.click('#ph-ok');
await page.waitForTimeout(1200);
s = await db();
ok('foto salva (miniatura + completa)', Object.keys(s['clients/c3/photos'] || {}).length === 1 && Object.keys(s['clients/c3/photoData'] || {}).length === 1);
await page.waitForSelector('.ph-grid .ph');
await page.screenshot({ path: `${shots}/v2-fotos.png` });
await closeModals();

// 3) sinal recebido + checkout descontando o sinal
await page.evaluate(() => import('./assets/js/modals.js').then((m) => m.openAppt('a_hold')));
await page.waitForSelector('[data-act="sinal"]');
await page.screenshot({ path: `${shots}/v2-sinal.png` });
await page.click('[data-act="sinal"]');
await page.click('[data-ok]');
await page.waitForTimeout(800);
s = await db();
const finSinal = Object.values(s.finance).filter((f) => f.apptId === 'a_hold' && f.category === 'Sinal');
ok('sinal confirmado', s.appointments.a_hold.status === 'confirmado' && s.appointments.a_hold.deposit.status === 'pago' && finSinal.length === 1 && finSinal[0].amount === 135 && s['clientIndex/' + s.appointments.a_hold.clientPhone + '/bookings'].a_hold.status === 'confirmado');
await page.evaluate(() => import('./assets/js/modals.js').then((m) => m.openCheckout('a_hold')));
await page.waitForSelector('#co-ok');
ok('total mostra desconto do sinal', (await page.textContent('#co-total')).includes('315'));
await page.click('#co-ok');
await page.waitForTimeout(800);
s = await db();
const finAt = Object.values(s.finance).filter((f) => f.apptId === 'a_hold' && f.category === 'Atendimento');
ok('financeiro: restante após sinal', finAt.length === 1 && finAt[0].amount === 315 && s.appointments.a_hold.commissionValue === 0, finAt.map((f) => f.amount));

// 4) fechamento mensal da Ana com vale
await page.goto(base + '/index.html#/comissoes');
await page.waitForSelector('[data-pay="p_ana"]');
await page.screenshot({ path: `${shots}/v2-comissoes.png`, fullPage: true });
await page.click('[data-pay="p_ana"]');
await page.waitForSelector('#py-ok');
await page.fill('#py-adj', '50');
await page.dispatchEvent('#py-adj', 'input');
await page.click('#py-ok');
await page.waitForSelector('.stmt', { timeout: 5000 });
await page.screenshot({ path: `${shots}/v2-extrato.png` });
s = await db();
const cl = Object.values(s.closings || {})[0];
ok('fechamento salvo', cl && cl.advances === 200 && cl.adjustment === 50 && Math.abs(cl.net - (cl.commission + cl.productCommission - 200 + 50)) < 0.01 && s.payouts.v1.closingId, cl && { net: cl.net, comm: cl.commission, prod: cl.productCommission });
await closeModals();

// 5) telas novas
for (const [h, sel] of [['#/config', '[data-tab="sinal"]'], ['#/relatorios', '#sat']]) { await page.goto(base + '/index.html' + h); await page.waitForSelector(sel); }
await page.click('[data-tab="sinal"]').catch(() => {});
await page.goto(base + '/index.html#/config'); await page.click('[data-tab="sinal"]'); await page.waitForSelector('#dep-qr svg');
await page.screenshot({ path: `${shots}/v2-config-sinal.png`, fullPage: true });
await page.click('[data-tab="ficha"]'); await page.waitForSelector('.q-row');
await page.goto(base + '/index.html#/relatorios'); await page.waitForSelector('#sat');
await page.screenshot({ path: `${shots}/v2-relatorios.png`, fullPage: true });

// 6) página pública: agendamento com sinal
const m = await ctx.newPage(); watchErr(m);
await m.setViewportSize({ width: 390, height: 844 });
await m.goto(base + '/agendar.html');
await m.waitForSelector('[data-svc="s4"]');
await m.click('[data-svc="s4"]'); await m.click('#bar [data-cta]');
await m.waitForSelector('[data-pro]');
ok('etapa de profissional aparece mesmo com uma só', (await m.$$('[data-pro]')).length === 1);
await m.click('[data-pro]');
await m.waitForSelector('[data-t]', { timeout: 10000 });
await m.screenshot({ path: `${shots}/v2-b-horarios.png`, fullPage: true });
ok('botão lista de espera aparece', !!(await m.$('[data-wl]')));
await m.click('[data-t]');
await m.click('[data-cta] >> visible=true');
await m.waitForSelector('.dep-box');
await m.fill('[name=phone]', '11955554444'); await m.waitForTimeout(400);
await m.fill('[name=name]', 'Cliente Sinal Teste');
await m.screenshot({ path: `${shots}/v2-b-dados.png`, fullPage: true });
for (const b of await m.$$('#intake [data-v="nao"]')) await b.click();
await m.check('#intake [name=iconsent]');
await m.click('[data-cta2]');
await m.waitForSelector('.pix-box svg', { timeout: 8000 });
const code = await m.textContent('.pix-code code');
await m.screenshot({ path: `${shots}/v2-b-pix.png`, fullPage: true });
s = await db(m);
const ap = Object.entries(s.appointments).find(([, a]) => a.clientName === 'Cliente Sinal Teste');
ok('reserva aguardando sinal', ap && ap[1].status === 'aguardando_sinal' && ap[1].deposit.amount === 135 && code.startsWith('000201') && code.includes('5406135.00'), { st: ap?.[1].status, code: code.slice(0, 30) });
await m.click('#demo-pay');
await m.waitForSelector('.done-ic', { timeout: 8000 });
await m.screenshot({ path: `${shots}/v2-b-confirmado.png`, fullPage: true });
s = await db(m);
ok('pagamento confirma o horário', s.appointments[ap[0]].status === 'confirmado');

// 7) lista de espera pública
await m.click('#again');
await m.click('[data-svc="s13"]'); await m.click('#bar [data-cta]');
await m.waitForSelector('[data-pro]'); await m.click('[data-pro]');
await m.waitForSelector('[data-wl]', { timeout: 10000 });
await m.click('[data-wl]');
await m.waitForSelector('#wf');
await m.fill('#wf [name=name]', 'Cliente Sinal Teste'); const wph = await m.$('#wf [name=phone]'); if (wph) await wph.fill('11955554444');
await m.screenshot({ path: `${shots}/v2-b-espera.png`, fullPage: true });
await m.click('#wgo');
await m.waitForSelector('text=Você está na lista', { timeout: 6000 }).catch(async () => { console.log('WLERR', await m.textContent('#err').catch(() => '?')); });
await m.waitForFunction(() => Object.values(JSON.parse(localStorage.getItem('jz_demo_db_v4')).waitlist).some((w) => w.name === 'Cliente Sinal Teste'), null, { timeout: 5000 }).catch(() => {});
s = await db(m);
if (!Object.values(s.waitlist).some((w) => w.name === 'Cliente Sinal Teste')) console.log('WLDBG', (await m.textContent('body')).replace(/\s+/g, ' ').slice(0, 900));
ok('entrou na lista de espera', Object.values(s.waitlist).some((w) => w.name === 'Cliente Sinal Teste' && w.origin === 'online' && w.serviceId === 's13'));

// 8) ficha de anamnese pública
await m.goto(base + '/agendar.html#ficha');
await m.waitForSelector('#inf');
await m.fill('#inf [name=name]', 'Nova Ficha Online');
await m.fill('#inf [name=phone]', '11944443333');
for (const q of await m.$$('.an-q')) await (await q.$('[data-v="nao"]')).click();
await m.click('#inf [name=consent]');
await m.screenshot({ path: `${shots}/v2-b-ficha.png`, fullPage: true });
await m.click('#igo');
await m.waitForSelector('.done-ic');
s = await db(m);
ok('ficha online enviada', Object.values(s.intake).some((x) => x.name === 'Nova Ficha Online' && x.applied === false && x.answers.alergia.v === 'nao'));

// painel do mesmo navegador anexa a ficha nova
await page.waitForTimeout(1500);
s = await db();
ok('painel anexa a ficha nova', Object.values(s.clients).some((c) => c.name === 'Nova Ficha Online' && c.anamnesis));

console.log(errors.length ? errors.join('\n') : 'NO ERRORS');
await browser.close();
