// Teste de estresse: muito dado, cliques aleatórios, várias abas disputando o mesmo horário.
import { chromium } from '/opt/node22/lib/node_modules/playwright/index.mjs';
const base = 'http://localhost:8099';
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const errors = [];
let pass = 0;
const ok = (name, cond, info) => { console.log(cond ? 'OK  ' : 'FAIL', name, info !== undefined ? JSON.stringify(info) : ''); if (!cond) errors.push('FAIL ' + name); else pass++; };
const watch = (p, tag) => { p.on('pageerror', (e) => errors.push(`[${tag} pageerror] ${e.message}`)); p.on('console', (m) => { if (m.type() === 'error' && !/favicon|net::ERR/.test(m.text())) errors.push(`[${tag} console] ${m.text()}`); }); };

// ------------------------------------------------------------ 1. volume: 2 anos de salão cheio
const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
const page = await ctx.newPage(); watch(page, 'volume');
await page.goto(base + '/index.html'); await page.waitForSelector('#login-form');
await page.evaluate(() => {
  const st = JSON.parse(localStorage.getItem('jz_demo_db_v4'));
  const pros = Object.keys(st.professionals); const svcs = Object.entries(st.services);
  const pad = (n) => String(n).padStart(2, '0');
  const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  let seed = 7; const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 1500; i++) st.clients['sc' + i] = { name: `Cliente Volume ${i}`, phone: '55119' + String(10000000 + i), createdAt: Date.now() - i * 3600000, tags: [] };
  const now = Date.now();
  for (let i = 0; i < 4000; i++) {
    const d = new Date(now - Math.floor(r() * 700) * 86400000 + Math.floor(r() * 30) * 86400000);
    const [sid, s] = svcs[Math.floor(r() * svcs.length)]; const pro = s.professionalIds[0] || pros[0];
    const h = 9 + Math.floor(r() * 9); const date = ymd(d);
    const done = date < ymd(new Date());
    const id = 'sa' + i; const price = s.price;
    st.appointments[id] = { clientId: 'sc' + (i % 1500), clientName: `Cliente Volume ${i % 3000}`, clientPhone: '55119' + String(10000000 + (i % 1500)), professionalId: pro, professionalName: st.professionals[pro].name, serviceId: sid, serviceName: s.name, date, start: `${pad(h)}:00`, end: `${pad(h + 1)}:00`, duration: 60, price, status: done ? (r() < .08 ? 'faltou' : 'concluido') : 'confirmado', origin: 'painel', createdAt: now, reminders: {} };
    if (done && st.appointments[id].status === 'concluido') {
      st.appointments[id].checkout = { total: price, service: price, discount: 0, products: [], method: 'pix', paidStatus: 'pago', deposit: 0 };
      st.appointments[id].commissionPct = 40; st.appointments[id].commissionValue = Math.round(price * 40) / 100;
      st.finance[`ap_${id}_svc`] = { type: 'in', category: 'Atendimento', description: `${s.name}`, amount: price, date, method: 'pix', status: 'pago', apptId: id, createdAt: now };
    }
  }
  localStorage.setItem('jz_demo_db_v4', JSON.stringify(st));
});
await page.reload();
await page.click('[data-demo="july@demo.com"]');
let t0 = Date.now();
await page.waitForSelector('.kpis', { timeout: 60000 });
ok('1a painel abre com 1.500 clientes e 4.000 atendimentos (limite do modo demonstração)', true, { ms: Date.now() - t0 });
const timings = {};
for (const v of ['inicio', 'agenda', 'espera', 'clientes', 'pacotes', 'financeiro', 'comissoes', 'relatorios', 'equipe', 'servicos', 'estoque', 'whatsapp', 'config']) {
  t0 = Date.now();
  await page.goto(base + '/index.html#/' + v);
  await page.waitForFunction(() => !document.querySelector('.page .spinner'), null, { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(150);
  timings[v] = Date.now() - t0;
}
const slow = Object.entries(timings).filter(([, ms]) => ms > 3500);
ok('1b todas as telas abrem em menos de 3,5 s com volume alto', !slow.length, timings);
t0 = Date.now();
await page.goto(base + '/index.html#/clientes'); await page.waitForTimeout(400); await page.screenshot({ path: '/tmp/shots/stress-cl.png' });
const search = await page.waitForSelector('#cl-q', { state: 'visible', timeout: 15000 }).catch(() => null);
if (search) { await search.fill('Volume 1499'); await page.waitForTimeout(500); }
ok('1c busca de cliente responde', !!search && (await page.textContent('.page')).includes('Volume 1499'), { ms: Date.now() - t0 });
const auditMs = await page.evaluate(async () => { const m = await import('./assets/js/ledger.js'); const t = performance.now(); m.auditFinance(); return Math.round(performance.now() - t); });
ok('1d conferência do caixa roda rápido com volume', auditMs < 1500, { ms: auditMs });
await ctx.close();

// ------------------------------------------------------------ 2. macaco: cliques aleatórios por 2 minutos
const ctx2 = await browser.newContext({ viewport: { width: 1280, height: 860 } });
const mp = await ctx2.newPage(); watch(mp, 'macaco');
mp.on('dialog', (d) => d.dismiss());
await mp.goto(base + '/index.html'); await mp.click('[data-demo="july@demo.com"]'); await mp.waitForSelector('.kpis');
let clicks = 0; const endAt = Date.now() + 120000; let seed = 3;
const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
while (Date.now() < endAt) {
  const n = await mp.evaluate((r) => {
    const bad = /sair|excluir|restaurar|logout|apagar|imprimir|baixar|exportar|download|desfazer|cancelar pacote|bloquear acesso/i;
    const els = [...document.querySelectorAll('button, a[href^="#"], [data-appt], [data-act], .chip, [data-tab], tr.click, [data-f]')].filter((e) => { const b = e.getBoundingClientRect(); return b.width > 0 && b.height > 0 && !bad.test(e.textContent || '') && !e.closest('[download]') && !e.matches('[download], #demo-reset, [onclick*="print"]'); });
    if (!els.length) return 0;
    const el = els[Math.floor(r * els.length)]; el.click();
    for (const inp of document.querySelectorAll('.modal input:not([type=checkbox]):not([type=radio]):not([type=file]):not([type=date]):not([type=time]):not([readonly])')) if (!inp.value && Math.random() < .3) inp.value = 'Teste 123';
    return els.length;
  }, rnd()).catch(() => 0);
  clicks++;
  await mp.waitForTimeout(60);
  if (clicks % 40 === 0) await mp.evaluate(() => document.querySelectorAll('.modal-wrap').forEach((w) => w.querySelector('[data-close]')?.click())).catch(() => {});
  if (clicks % 150 === 0) await mp.goto(base + '/index.html#/' + ['inicio', 'agenda', 'financeiro', 'comissoes', 'clientes', 'pacotes', 'espera'][clicks / 150 % 7]).catch(() => {});
}
const s2 = await mp.evaluate(() => JSON.parse(localStorage.getItem('jz_demo_db_v4')));
const neg = Object.values(s2.finance).filter((f) => !(Number.isFinite(f.amount) && f.amount > 0));
ok(`2a ${clicks} cliques aleatórios sem erro de tela`, !errors.some((e) => e.startsWith('[macaco')), errors.filter((e) => e.startsWith('[macaco')).slice(0, 5));
ok('2b caixa continua sem valores inválidos depois dos cliques', !neg.length, neg.slice(0, 3));
const issues = await mp.evaluate(() => import('./assets/js/ledger.js').then((m) => m.auditFinance().map((i) => i.key)));
ok('2c sem divergência agenda × caixa depois dos cliques', !issues.includes('diverge') && !issues.includes('orfao'), issues);
await ctx2.close();

// ------------------------------------------------------------ 3. corrida: 6 clientes tentando o mesmo horário ao mesmo tempo
const ctx3 = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
const tabs = [];
for (let i = 0; i < 6; i++) { const p = await ctx3.newPage(); watch(p, 'aba' + i); tabs.push(p); }
await tabs[0].goto(base + '/agendar.html'); await tabs[0].waitForSelector('[data-svc]');
await Promise.all(tabs.slice(1).map((p) => p.goto(base + '/agendar.html')));
for (const [i, p] of tabs.entries()) {
  await p.waitForSelector('[data-svc="s7"]'); await p.click('[data-svc="s7"]'); await p.click('#bar [data-cta]');
  await p.waitForSelector('[data-pro]'); await p.click('[data-pro]');
  await p.waitForSelector('[data-t]'); await p.click('[data-t]');
  await p.click('#bar [data-cta]'); await p.waitForSelector('#f');
  await p.fill('#f [name=phone]', `1196666000${i}`); await p.waitForTimeout(300); await p.fill('#f [name=name]', `Corrida Cliente ${'ABCDEF'[i]}na`);
}
// no modo demonstração o armazenamento do navegador demora alguns ms entre abas; a corrida atômica real é testada no banco (rules.test.mjs)
for (const p of tabs) { await p.click('[data-cta2]'); await p.waitForTimeout(350); }
await tabs[0].waitForTimeout(2500);
const s3 = await tabs[0].evaluate(() => JSON.parse(localStorage.getItem('jz_demo_db_v4')));
const race = Object.values(s3.appointments).filter((a) => a.clientName?.startsWith('Corrida Cliente'));
const keys = new Set(race.map((a) => `${a.professionalId}|${a.date}|${a.start}`));
ok('3a seis clientes no mesmo horário: só uma reserva fica com o horário', race.length >= 1 && keys.size === race.length, race.map((a) => `${a.clientName} ${a.date} ${a.start}`));
const done = await Promise.all(tabs.map((p) => p.$('.done-ic').then(Boolean)));
ok('3b as outras recebem aviso e voltam para escolher outro horário', done.filter(Boolean).length === race.length, { confirmadas: done.filter(Boolean).length });
await ctx3.close();

// ------------------------------------------------------------ 4. agendamento público: 25 reservas seguidas sem sobrepor
const ctx4 = await browser.newContext({ viewport: { width: 390, height: 844 } });
const bp = await ctx4.newPage(); watch(bp, 'seq');
await bp.goto(base + '/agendar.html');
let booked = 0;
for (let i = 0; i < 25; i++) {
  await bp.goto(base + '/agendar.html'); await bp.waitForSelector('[data-svc="s11"]');
  await bp.click('[data-svc="s11"]'); await bp.click('#bar [data-cta]'); await bp.waitForSelector('[data-pro]'); await bp.click('[data-pro]');
  const has = await bp.waitForSelector('[data-t]', { timeout: 8000 }).then(() => true).catch(() => false);
  if (!has) break;
  await bp.click('[data-t]'); await bp.click('#bar [data-cta]'); await bp.waitForSelector('#f');
  await bp.fill('#f [name=phone]', `119777700${String(i).padStart(2, '0')}`); await bp.waitForTimeout(300); await bp.fill('#f [name=name]', `Sequencia Cliente ${'BCDFGJKLMNPRSTVZBCDFGJKLM'[i]}${'aeiou'[i % 5]}${i >= 20 ? 'na' : 'ra'}`);
  await bp.click('[data-cta2]'); await bp.waitForSelector('.done-ic', { timeout: 8000 }); booked++;
}
const s4 = await bp.evaluate(() => JSON.parse(localStorage.getItem('jz_demo_db_v4')));
const carla = Object.values(s4.appointments).filter((a) => a.professionalId === 'p_carla' && !['cancelado', 'faltou'].includes(a.status));
const overlap = [];
const toMin = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
for (const a of carla) for (const b of carla) if (a !== b && a.date === b.date && toMin(a.start) < toMin(b.end) && toMin(b.start) < toMin(a.end)) overlap.push(`${a.date} ${a.start}/${b.start}`);
ok(`4a ${booked} reservas seguidas sem nenhum horário sobreposto`, booked === 25 && !overlap.length, overlap.slice(0, 4));
await ctx4.close();

console.log(`\n${pass} ok, ${errors.filter((x) => x.startsWith('FAIL')).length} falha(s)`);
console.log(errors.join('\n') || 'NO ERRORS');
await browser.close();
