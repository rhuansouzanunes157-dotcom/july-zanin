import { chromium } from '/opt/node22/lib/node_modules/playwright/index.mjs';
const base = 'http://localhost:8099';
const shots = '/tmp/shots';
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } });
const page = await ctx.newPage();
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(`[console] ${m.text()}`); });
page.on('pageerror', (e) => errors.push('[pageerror] ' + e.message));
const dbq = (fn, arg) => page.evaluate(fn, arg);
await page.goto(base + '/index.html');
await page.click('[data-demo="july@demo.com"]');
await page.waitForSelector('.kpis');
await page.evaluate(() => import('./assets/js/app.js').then((m) => m.S.db.update('settings', 'salon', { loyalty: { on: false } }))); await page.waitForTimeout(300); // valores sem cashback (o cashback tem teste próprio em v32.mjs)

// 1) novo agendamento com cliente nova
await page.goto(base + '/index.html#/agenda');
await page.click('#ag-new');
await page.waitForSelector('#af');
await page.fill('#af-name', 'Joana Teste Nova');
await page.fill('#af-phone', '11988887777');
await page.selectOption('[name=professionalId]', 'p_carla');
await page.selectOption('[name=serviceId]', 's11');
const tomorrow = await dbq(() => { const d = new Date(Date.now() + 86400000); return d.toISOString().slice(0, 10); });
await page.fill('[name=date]', tomorrow);
await page.dispatchEvent('[name=date]', 'change');
await page.waitForTimeout(300);
await page.click('#af-slots [data-t]');
await page.screenshot({ path: `${shots}/f1-novo.png` });
await page.click('#af-save');
await page.waitForTimeout(800);
let r = await dbq(() => { const s = JSON.parse(localStorage.getItem('jz_demo_db_v4')); const a = Object.entries(s.appointments).find(([, x]) => x.clientName === 'Joana Teste Nova'); const c = Object.values(s.clients).find((x) => x.name === 'Joana Teste Nova'); const locks = Object.values(s.publicSlots).filter((l) => l.apptId === a?.[0]).length; const msg = Object.values(s.messages).find((m) => m.apptId === a?.[0]); return { appt: !!a, id: a?.[0], clientLinked: a?.[1].clientId === Object.entries(s.clients).find(([, x]) => x.name === 'Joana Teste Nova')?.[0], locks, msg: msg?.status, idx: !!s[`clientIndex/${a?.[1].clientPhone}/bookings`]?.[a?.[0]] }; });
console.log('novo agendamento', JSON.stringify(r));
const apptId = r.id;

// 2) checkout de um atendimento de hoje
const todayAppt = await dbq(() => { const s = JSON.parse(localStorage.getItem('jz_demo_db_v4')); const t = new Date(); const d = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`; return Object.entries(s.appointments).find(([, a]) => a.date === d && ['agendado', 'confirmado'].includes(a.status))?.[0]; });
// à noite o demo já tem todos os horários de hoje finalizados: cria um em aberto para o teste
const openId = todayAppt || await page.evaluate(() => import('./assets/js/app.js').then((m) => { const t = new Date(); const d = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`; return m.S.db.batch([{ op: 'set', path: 'appointments', id: 'ft1', data: { clientId: 'c3', clientName: 'Juliana Ribeiro', clientPhone: '5548999990003', professionalId: 'p_bia', professionalName: 'Bia Lima', serviceId: 's1', serviceName: 'Corte feminino', date: d, start: '06:00', end: '07:00', duration: 60, price: 120, status: 'confirmado', origin: 'painel', createdAt: Date.now(), reminders: {} } }]).then(() => 'ft1'); }));
await page.waitForTimeout(300);
await page.evaluate((id) => import('./assets/js/modals.js').then((m) => m.openAppt(id)), openId);
await page.waitForSelector('[data-act="concluir"]');
await page.screenshot({ path: `${shots}/f2-detalhe.png` });
await page.click('[data-act="concluir"]');
await page.waitForSelector('#co');
await page.selectOption('#co-prod', 'pr5');
await page.fill('[name=discount]', '5');
await page.screenshot({ path: `${shots}/f3-checkout.png` });
const stockBefore = await dbq(() => JSON.parse(localStorage.getItem('jz_demo_db_v4')).products.pr5.stock);
await page.click('#co-ok');
await page.waitForTimeout(800);
r = await dbq((id) => { const s = JSON.parse(localStorage.getItem('jz_demo_db_v4')); const a = s.appointments[id]; const fins = Object.values(s.finance).filter((f) => f.apptId === id); return { status: a.status, total: a.checkout?.total, comm: a.commissionValue, pct: a.commissionPct, fins: fins.map((f) => f.category + ':' + f.amount), stock: s.products.pr5.stock }; }, openId);
console.log('checkout', JSON.stringify(r), 'estoque antes', stockBefore);

// 3) cancelar agendamento novo (libera travas)
await page.evaluate((id) => import('./assets/js/modals.js').then((m) => m.openAppt(id)), apptId);
await page.click('[data-act="cancelar"]');
await page.waitForSelector('#cx-ok');
await page.click('#cx-ok');
await page.waitForTimeout(700);
r = await dbq((id) => { const s = JSON.parse(localStorage.getItem('jz_demo_db_v4')); return { status: s.appointments[id].status, by: s.appointments[id].cancelledBy, locks: Object.values(s.publicSlots).filter((l) => l.apptId === id).length }; }, apptId);
console.log('cancelado', JSON.stringify(r));

// 4) criar acesso de profissional (Bia)
await page.goto(base + '/index.html#/equipe');
await page.waitForTimeout(400);
await page.click('[data-acc="p_bia"]');
await page.waitForSelector('#acf');
await page.fill('[name=email]', 'bia@demo.com');
await page.screenshot({ path: `${shots}/f4-acesso.png` });
await page.click('#ac-ok');
await page.waitForTimeout(700);
await page.screenshot({ path: `${shots}/f5-acesso-ok.png` });
r = await dbq(() => { const s = JSON.parse(localStorage.getItem('jz_demo_db_v4')); const u = Object.entries(s.users).find(([, x]) => x.email === 'bia@demo.com'); return { user: !!u, pro: s.professionals.p_bia.userUid === u?.[0], role: u?.[1].role }; });
console.log('acesso criado', JSON.stringify(r));

// 5) WhatsApp conectar (simulado) + pagar comissão
await page.goto(base + '/index.html#/whatsapp');
await page.waitForTimeout(300);
await page.screenshot({ path: `${shots}/f6-wa.png` });
await page.goto(base + '/index.html#/comissoes');
await page.waitForTimeout(400);
await page.click('[data-pay="p_ana"]');
await page.click('#py-ok');
await page.waitForTimeout(700);
r = await dbq(() => { const s = JSON.parse(localStorage.getItem('jz_demo_db_v4')); return { payouts: Object.keys(s.payouts || {}).length, fin: Object.values(s.finance).filter((f) => f.category === 'Comissões').length }; });
console.log('comissão paga', JSON.stringify(r));

// 6) login como profissional Ana: só vê o dela
await page.waitForTimeout(600); await page.evaluate(() => document.querySelectorAll('.modal-wrap [data-close]').forEach((b) => b.click())); await page.waitForTimeout(300);
await page.click('#logout'); await page.click('[data-ok]');
await page.waitForSelector('#login-form');
await page.click('[data-demo="ana@demo.com"]');
await page.waitForSelector('.kpis');
await page.screenshot({ path: `${shots}/f7-ana.png`, fullPage: true });
const nav = await page.$$eval('#nav a span', (els) => els.map((e) => e.textContent));
console.log('menu da Ana', nav.join(', '));
// 7) mobile
await page.setViewportSize({ width: 390, height: 844 });
await page.goto(base + '/index.html#/agenda');
await page.waitForTimeout(500);
await page.screenshot({ path: `${shots}/f8-mobile-agenda.png` });
console.log(errors.join('\n') || 'NO ERRORS');
await browser.close();
