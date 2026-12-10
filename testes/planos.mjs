// Planos Individual / Expansão / Plus: o que cada um mostra e bloqueia.
import { chromium } from '/opt/node22/lib/node_modules/playwright/index.mjs';
import { readFileSync } from 'node:fs';
const base = 'http://localhost:8099';
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 1360, height: 880 } });
const page = await ctx.newPage();
const errors = []; let pass = 0;
page.on('pageerror', (e) => errors.push('[pageerror] ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push('[console] ' + m.text()); });
const ok = (name, cond, info) => { console.log(cond ? 'OK  ' : 'FAIL', name, !cond && info !== undefined ? JSON.stringify(info).slice(0, 300) : ''); if (!cond) errors.push('FAIL ' + name); else pass++; };
const w = (ms = 400) => page.waitForTimeout(ms);
const go = async (h) => { await page.evaluate(() => document.querySelectorAll('.modal-wrap').forEach((x) => x.remove())); await page.goto(`${base}/index.html#/${h}`); await w(600); };
const tabs = () => page.$$eval('.tabs [data-tab]', (b) => b.map((x) => x.dataset.tab));
const locked = () => page.$$eval('.nav a.locked', (a) => a.map((x) => x.getAttribute('href').slice(2)));
const setPlan = async (k) => { await go('config'); await page.click('[data-tab="plano"]'); await w(300); await page.click(`[data-plan="${k}"]`); await w(700); };

ok('mesmo arquivo de planos no painel e no robô', readFileSync('/home/user/jz/site/assets/js/plans.js', 'utf8') === readFileSync('/home/user/jz/server/robo/src/plans.js', 'utf8'));

await page.goto(base + '/index.html'); await page.evaluate(() => localStorage.clear()); await page.goto(base + '/index.html');
await page.click('[data-demo="july@demo.com"]'); await page.waitForSelector('.kpis'); await w(800);

// regras do plano
const r = await page.evaluate(() => import('./assets/js/plans.js').then((m) => {
  const a = m.resolvePlan({ plan: 'individual', modules: { estoque: true, waMenu: false }, maxPros: 2 });
  const b = m.resolvePlan(null, 'plus'); const c = m.resolvePlan({ plan: 'xyz' }, 'expansao');
  return { a: [a.id, a.has('estoque'), a.has('waMenu'), a.maxPros, a.has('comissoes')], plusIa: b.has('ia'), plusMp: b.has('mercadopago'), c: c.id, pf: [m.planFor('comissoes'), m.planFor('mercadopago'), m.planFor('agenda')] };
}));
ok('plano com ajustes avulsos (liga estoque, desliga menu, 2 profissionais)', JSON.stringify(r.a) === '["individual",true,false,2,false]', r.a);
ok('IA fica desligada em todos os planos por enquanto', r.plusIa === false && r.plusMp === true);
ok('plano desconhecido cai no padrão', r.c === 'expansao');
ok('convite aponta o menor plano com o recurso', JSON.stringify(r.pf) === '["expansao","plus","individual"]', r.pf);

// July: Plus, tudo liberado
ok('July (Plus): nada bloqueado no menu', (await locked()).length === 0, await locked());
await go('config'); await page.click('[data-tab="plano"]'); await w(300);
ok('aba Plano mostra o plano atual', /Seu plano\s*Plus/.test(await page.textContent('.plan-cur')));
ok('comparativo dos 3 planos', (await page.$$('.plan-card')).length === 3);

// Individual
await setPlan('individual');
const L = await locked();
ok('Individual: bloqueia comissões, estoque, pacotes e espera (relatórios só o resumo)', ['comissoes', 'estoque', 'pacotes', 'espera'].every((x) => L.includes(x)) && !L.includes('relatorios'), L);
ok('Individual: agenda, clientes, financeiro e WhatsApp continuam', !['agenda', 'clientes', 'financeiro', 'whatsapp'].some((x) => L.includes(x)));
await go('comissoes');
ok('Individual: tela bloqueada mostra convite do plano certo', /Disponível no plano Expansão/.test(await page.textContent('.upsell')));
await go('financeiro');
ok('Individual: financeiro sem previsão de caixa', !(await tabs()).includes('previsao'));
await page.click('[data-tab="pagar"]'); await w(300);
ok('Individual: sem contas fixas', !(await page.$('#pd-bills')));
await page.click('#pd-new'); await page.waitForSelector('#fe');
ok('Individual: nova conta sem "repetir/parcelar"', !(await page.$('#fe-rep')));
await page.fill('#fe [name=description]', 'Teste individual'); await page.fill('#fe [name=amount]', '10'); await page.click('#fe-ok'); await w(500);
ok('Individual: conta a pagar simples continua funcionando', await page.evaluate(() => Object.values(JSON.parse(localStorage.getItem('jz_demo_db_v4')).finance).some((f) => f.description === 'Teste individual')));
await go('whatsapp');
const wt = await tabs();
ok('Individual: WhatsApp com menu automático, sem campanhas', wt.includes('atendimento') && !wt.includes('campanhas'), wt);
await page.click('[data-tab="automacoes"]'); await w(300);
ok('Individual: sem automações de aniversário, espera e sinal', !(await page.$('[data-wa="birthday"]')) && !(await page.$('[data-wa="waitlist"]')) && !(await page.$('[data-wa="deposit"]')));
await go('config');
ok('Individual: sem aba de sinal Pix', !(await tabs()).includes('sinal'));
await go('equipe');
ok('Individual: sem acessos para equipe', !(await page.$('#eq-acc')) && !(await page.$('[data-acc]')));
await page.click('#eq-new'); await w(400);
ok('Individual: limite de 1 profissional', !(await page.$('#pf')) && /permite até 1 profissional/.test(await page.textContent('.toast-wrap, body')));
// página pública
const pub = await ctx.newPage(); pub.on('pageerror', (e) => errors.push('[pageerror pub] ' + e.message));
await pub.goto(base + '/agendar.html?demo=1'); await pub.waitForSelector('.svc'); await pub.click('.svc'); await pub.waitForTimeout(400);
await pub.click('#bar [data-cta], #side [data-cta]').catch(() => {}); await pub.waitForTimeout(400);
await pub.click('.pro').catch(() => {}); await pub.click('#bar [data-cta], #side [data-cta]').catch(() => {}); await pub.waitForTimeout(800);
ok('Individual: página de agendamento sem lista de espera', !(await pub.$('.wl-cta')));
await pub.close();

// Expansão
await setPlan('expansao');
const lk = await locked(); console.log('locked', JSON.stringify(lk));
ok('Expansão: libera comissões, estoque, espera e relatórios (pacotes e vales-presente só no Plus)', lk.length === 2 && /pacote/i.test(lk.join()) && /vale/i.test(lk.join()), lk);
await go('relatorios');
ok('Expansão: relatórios só com o resumo (sem abas nem exportação)', !(await page.$('#view [data-rt]')) && !(await page.$('#r-xlsx')) && !!(await page.$('#view .kpis')));
await go('whatsapp');
ok('Expansão: campanhas só no Plus', !(await tabs()).includes('campanhas'));
await go('config'); await page.click('[data-tab="sinal"]'); await w(300);
ok('Expansão: sinal Pix manual, sem Mercado Pago', !(await page.$('option[value="mercadopago"]')) && !!(await page.$('option[value="manual"]')));
await go('equipe'); await page.click('#eq-new'); await w(400);
ok('Expansão: com 4 profissionais, ainda pode cadastrar a 5ª', !!(await page.$('#pf')));

// Plus de volta
await setPlan('plus');
await go('config'); await page.click('[data-tab="sinal"]'); await w(300);
ok('Plus: Mercado Pago disponível', !!(await page.$('option[value="mercadopago"]')));
await go('relatorios');
ok('Plus: relatórios completos com abas e Excel', !!(await page.$('#view [data-rt]')) && !!(await page.$('#r-xlsx')));

console.log(`\n${pass} ok, ${errors.filter((x) => x.startsWith('FAIL')).length} falha(s)`);
console.log(errors.join('\n') || 'NO ERRORS');
await browser.close();
