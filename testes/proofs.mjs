// Comprovantes de Pix no painel: aparece no Início, mostra a imagem e o valor, aprovar confirma (grupo todo), recusar guarda o motivo
import { chromium } from '/opt/node22/lib/node_modules/playwright/index.mjs';
const base = 'http://localhost:8099';
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const errors = []; let pass = 0;
const ok = (name, cond, info) => { console.log(cond ? 'OK  ' : 'FAIL', name, info !== undefined && !cond ? JSON.stringify(info) : ''); if (!cond) errors.push('FAIL ' + name); else pass++; };
for (const vp of [{ width: 390, height: 844, isMobile: true, hasTouch: true }, { width: 1366, height: 800 }]) {
  const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, isMobile: !!vp.isMobile, hasTouch: !!vp.hasTouch });
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`[console] ${m.text()}`); });
  page.on('pageerror', (e) => errors.push('[pageerror] ' + e.message));
  const db = () => page.evaluate(() => JSON.parse(localStorage.getItem('jz_demo_db_v4')));
  const W = vp.width;
  await page.goto(base + '/index.html'); await page.evaluate(() => localStorage.clear()); await page.goto(base + '/index.html');
  await page.click('[data-demo="july@demo.com"]'); await page.waitForSelector('#view'); await page.waitForTimeout(1000);
  ok(`[${W}] 1a alerta de comprovante no Início`, !!(await page.$('#in-proofs')) && (await page.textContent('#in-proofs')).includes('comprovante'));
  // grupo: um segundo serviço aguardando sinal no mesmo agendamento
  await page.evaluate(() => import('./assets/js/app.js').then(async (m) => { const a = m.S.appts.find((x) => x.id === 'a_hold'); await m.S.db.batch([{ op: 'update', path: 'appointments', id: 'a_hold', data: { groupId: 'a_hold', groupIndex: 0, groupSize: 2 } }, { op: 'set', path: 'appointments', id: 'a_hold2', data: { ...a, id: undefined, groupId: 'a_hold', groupIndex: 1, groupSize: 2, serviceId: 's7', serviceName: 'Manicure', start: '21:00', end: '21:45', duration: 45, price: 35, deposit: { ...a.deposit, amount: 10 } } }]); }));
  await page.waitForTimeout(400);
  await page.click('#in-proofs'); await page.waitForSelector('.proof');
  await page.waitForSelector('.proof-file img', { timeout: 8000 }).catch(() => {});
  ok(`[${W}] 1b imagem do comprovante aparece`, !!(await page.$('.proof-file img')));
  const t = (await page.textContent('.proof')).replace(/ /g, ' ');
  ok(`[${W}] 1c mostra valor esperado e orientação`, t.includes('R$ 135,00') && t.includes('Só aprove se o dinheiro caiu'));
  const over = await page.evaluate(() => [...document.querySelectorAll('.modal *')].filter((e) => e.scrollWidth > e.clientWidth + 2 && getComputedStyle(e).overflowX === 'visible' && e.getBoundingClientRect().width > 0).length);
  const mw = await page.evaluate(() => document.querySelector('.modal').getBoundingClientRect().right <= innerWidth + 1);
  ok(`[${W}] 1d nada cortado/vazando`, mw, { over });
  await page.screenshot({ path: `/tmp/shots/proof-${W}.png` });
  if (W === 390) {
    await page.click('[data-rej="pf_demo"]'); await page.waitForSelector('#rr-ok');
    await page.check('input[name=rr][value="Valor diferente do sinal"]'); await page.click('#rr-ok'); await page.waitForTimeout(500);
    const s = await db();
    ok('2a recusar grava o motivo e mantém o horário reservado', s.proofs.pf_demo.status === 'recusado' && s.proofs.pf_demo.rejectReason === 'valor diferente do sinal' && s.appointments.a_hold.status === 'aguardando_sinal');
  } else {
    await page.click('[data-ok="pf_demo"]'); await page.waitForTimeout(800);
    const s = await db();
    ok('3a aprovar confirma os 2 serviços do agendamento', s.proofs.pf_demo.status === 'aprovado' && s.appointments.a_hold.status === 'confirmado' && s.appointments.a_hold2.status === 'confirmado');
    ok('3b lança o sinal de cada serviço no financeiro', s.finance.ap_a_hold_sinal?.amount === 135 && s.finance.ap_a_hold2_sinal?.amount === 10);
    ok('3c fila fica vazia', (await page.textContent('#pf-list')).includes('Nenhum comprovante'));
  }
  await ctx.close();
}
console.log(`\n${pass} ok, ${errors.filter((e) => e.startsWith('FAIL')).length} falha(s)`);
const other = errors.filter((e) => !e.startsWith('FAIL'));
console.log(other.length ? other.join('\n') : 'NO ERRORS');
await browser.close();
process.exit(errors.length ? 1 : 0);
