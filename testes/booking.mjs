import { chromium } from '/opt/node22/lib/node_modules/playwright/index.mjs';
const base = 'http://localhost:8099';
const shots = '/tmp/shots';
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
const page = await ctx.newPage();
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(`[console] ${m.text()}`); });
page.on('pageerror', (e) => errors.push('[pageerror] ' + e.message));
await page.goto(base + '/agendar.html');
await page.waitForSelector('[data-svc]');
await page.screenshot({ path: `${shots}/b1-servicos.png`, fullPage: true });
await page.click('[data-svc="s1"]'); // corte: July e Bia
await page.click('#bar [data-cta]');
await page.waitForSelector('[data-pro]');
await page.screenshot({ path: `${shots}/b2-pro.png` });
await page.click('[data-pro="any"]');
await page.waitForSelector('[data-t]', { timeout: 10000 });
await page.screenshot({ path: `${shots}/b3-horario.png`, fullPage: true });
const t = await page.$eval('[data-t]', (e) => e.dataset.t);
await page.click('[data-t]');
await page.click('#bar [data-cta]');
await page.waitForSelector('#f');
await page.fill('[name=phone]', '11912345678'); await page.waitForTimeout(500);
await page.fill('[name=name]', 'Renata Moura Lins');
await page.screenshot({ path: `${shots}/b4-dados.png`, fullPage: true });
await page.click('[data-cta2]');
await page.waitForSelector('.done-ic', { timeout: 10000 });
await page.screenshot({ path: `${shots}/b5-ok.png`, fullPage: true });
// tentar reservar o mesmo horário de novo com mesma profissional deve bloquear
const r = await page.evaluate(async () => {
  const st = JSON.parse(localStorage.getItem('jz_demo_db_v4'));
  const appts = Object.entries(st.appointments).filter(([, a]) => a.clientName === 'Renata Moura Lins');
  const locks = Object.values(st.publicSlots).filter((l) => l.apptId === appts[0][0]);
  return { n: appts.length, appt: appts[0][1], id: appts[0][0], locks: locks.length };
});
console.log('booked', t, JSON.stringify({ n: r.n, pro: r.appt.professionalName, date: r.appt.date, start: r.appt.start, status: r.appt.status, locks: r.locks }));
// meus horários + cancelar (zera a antecedência mínima de cancelamento para o teste)
await page.evaluate(() => { const st = JSON.parse(localStorage.getItem('jz_demo_db_v4')); st.settings.salon.cancelMinHours = 0; localStorage.setItem('jz_demo_db_v4', JSON.stringify(st)); });
await page.evaluate((id) => { location.hash = `#h=5511912345678.${id}`; }, r.id); await page.reload(); await page.waitForTimeout(1000);
await page.waitForSelector('[data-cancel]', { timeout: 10000 });
await page.screenshot({ path: `${shots}/b6-meus.png`, fullPage: true });
await page.click('[data-cancel]');
await page.click('[data-ok]');
await page.waitForTimeout(1200);
const r2 = await page.evaluate(() => {
  const st = JSON.parse(localStorage.getItem('jz_demo_db_v4'));
  const a = Object.entries(st.appointments).find(([, a]) => a.clientName === 'Renata Moura Lins');
  return { status: a[1].status, locks: Object.values(st.publicSlots).filter((l) => l.apptId === a[0]).length };
});
console.log('after cancel', JSON.stringify(r2));
await page.screenshot({ path: `${shots}/b7-cancel.png`, fullPage: true });
console.log(errors.join('\n') || 'NO ERRORS');
await browser.close();
