import { chromium } from '/opt/node22/lib/node_modules/playwright/index.mjs';
const base = process.argv[2] || 'http://localhost:8099';
const shots = process.argv[3] || '/tmp/shots';
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
const page = await ctx.newPage();
const errors = [];
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`[${m.type()}] ${m.text()}`); });
page.on('pageerror', (e) => errors.push('[pageerror] ' + e.message));
await page.goto(base + '/index.html');
await page.waitForSelector('#login-form', { timeout: 10000 });
await page.screenshot({ path: `${shots}/01-login.png` });
await page.click('[data-demo="july@demo.com"]');
await page.waitForSelector('.kpis', { timeout: 10000 });
await page.waitForTimeout(800);
await page.screenshot({ path: `${shots}/02-inicio.png`, fullPage: true });
for (const v of ['agenda', 'espera', 'clientes', 'pacotes', 'financeiro', 'comissoes', 'relatorios', 'equipe', 'servicos', 'estoque', 'whatsapp', 'config', 'ajuda']) {
  await page.goto(base + '/index.html#/' + v);
  await page.waitForTimeout(600);
  const err = await page.$('.alert.err');
  if (err && v !== 'whatsapp' && v !== 'inicio') errors.push(`[view ${v}] ` + (await err.textContent()));
  await page.screenshot({ path: `${shots}/v-${v}.png`, fullPage: v !== 'agenda' });
}
console.log(errors.join('\n') || 'NO ERRORS');
await browser.close();
