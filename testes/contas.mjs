// Contas a pagar/receber: vencimentos, contas fixas, parcelas, atrasadas, previsão de caixa.
import { chromium } from '/opt/node22/lib/node_modules/playwright/index.mjs';
const base = 'http://localhost:8099';
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 1360, height: 880 } });
const page = await ctx.newPage();
const errors = []; let pass = 0;
page.on('pageerror', (e) => errors.push('[pageerror] ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push('[console] ' + m.text()); });
const ok = (name, cond, info) => { console.log(cond ? 'OK  ' : 'FAIL', name, !cond && info !== undefined ? JSON.stringify(info).slice(0, 400) : ''); if (!cond) errors.push('FAIL ' + name); else pass++; };
const db = (p = page) => p.evaluate(() => JSON.parse(localStorage.getItem('jz_demo_db_v4')));
const w = (ms = 400) => page.waitForTimeout(ms);
const closeAll = () => page.evaluate(() => document.querySelectorAll('.modal-wrap').forEach((x) => x.remove()));
const ev = (fn, ...a) => page.evaluate(fn, ...a);
const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const T = ymd(new Date());
const monthAdd = (n) => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() + n); return ymd(d).slice(0, 7); };
const fid = (bill, m) => `bl_${bill}_${m.replace('-', '')}`;

await page.goto(base + '/index.html'); await ev(() => localStorage.clear()); await page.goto(base + '/index.html');
await page.click('[data-demo="july@demo.com"]'); await page.waitForSelector('.kpis'); await w(1500);

// 1. contas fixas geradas sozinhas (mês atual e próximo), sem duplicar
let s = await db();
ok('1a. conta fixa lançada para o próximo mês automaticamente', !!s.finance[fid('bl_aluguel', monthAdd(1))], Object.keys(s.finance).filter((k) => k.startsWith('bl_bl_aluguel')));
ok('1b. lançamento automático vem como pendente com vencimento no dia 5', s.finance[fid('bl_aluguel', monthAdd(1))]?.status === 'pendente' && s.finance[fid('bl_aluguel', monthAdd(1))]?.date === `${monthAdd(1)}-05`);
await page.reload(); await page.waitForSelector('.kpis'); await w(1500);
const s2 = await db();
ok('1c. recarregar não duplica', Object.keys(s2.finance).filter((k) => k.startsWith('bl_')).length === Object.keys(s.finance).filter((k) => k.startsWith('bl_')).length);

// 2. alertas no início
const alerts = await page.$$eval('.alert', (a) => a.map((x) => x.textContent.replace(/\s+/g, ' ')));
ok('2a. início avisa conta atrasada', alerts.some((t) => /atrasada/.test(t) && /Boleto tintas/.test(t)), alerts);
ok('2b. início avisa conta vencendo em 3 dias', alerts.some((t) => /vencendo nos próximos 3 dias/.test(t) && /ar-condicionado/.test(t)), alerts);

// 3. aba A pagar
await page.goto(base + '/index.html#/financeiro?tab=pagar'); await w(800);
ok('3a. KPI de atrasadas em destaque', !!(await page.$('.kpi.k-late')));
const rows = await page.$$eval('.pd-list tbody tr', (r) => r.map((x) => x.textContent.replace(/\s+/g, ' ')));
ok('3b. lista ordenada por vencimento, atrasada primeiro com selo', /atrasada há 3 dias/.test(rows[0] || '') && /Boleto tintas/.test(rows[0] || ''), rows.slice(0, 3));
ok('3c. conta fixa marcada como "fixa" e parcela como x/6', rows.some((r) => /fixa/.test(r)) && rows.some((r) => /\d\/6/.test(r)));
await page.click('[data-due="atrasadas"]'); await w(300);
ok('3d. filtro Atrasadas', (await page.$$('.pd-list tbody tr')).length === 1);
await page.click('[data-due="todas"]'); await w(200);
await page.fill('#pd-q', 'lavatório'); await w(700);
ok('3e. busca por descrição', (await page.$$('.pd-list tbody tr')).length >= 3 && (await page.$$eval('.pd-list tbody tr', (r) => r.every((x) => /lavatório/i.test(x.textContent)))));
ok('3f. campo de busca mantém o foco', await ev(() => document.activeElement?.id === 'pd-q'));
await page.fill('#pd-q', ''); await w(700);

// 4. pagar uma conta
const late = Object.entries((await db()).finance).find(([, f]) => f.description === 'Boleto tintas e descolorantes');
await page.click(`[data-pay="${late[0]}"]`); await w(600);
s = await db(); ok('4. marcar como pago grava situação e data do pagamento', s.finance[late[0]].status === 'pago' && !!s.finance[late[0]].paidAt);
ok('4b. some o destaque de atrasada', !(await page.$('.kpi.k-late')));

// 5. nova conta fixa pelo botão
await page.click('#pd-new'); await page.waitForSelector('#fe');
ok('5a. formulário abre como "conta a pagar" com Vencimento', (await page.textContent('.modal h2, .modal .modal-h')).includes('pagar') && (await page.textContent('#fe-dl')) === 'Vencimento');
await page.fill('#fe [name=description]', 'Salário recepção'); await page.fill('#fe [name=amount]', '1.800,00');
const due = `${T.slice(0, 8)}28`;
await page.fill('#fe [name=date]', due); await page.selectOption('#fe [name=supplier]', { index: 1 });
await page.click('#fe-rep label:has(input[value="mensal"])'); await w(150);
ok('5b. explica o que é conta fixa', !(await page.$eval('#fe-rp', (e) => e.hidden)));
await page.click('#fe-ok'); await w(1800);
s = await db();
const bill = Object.entries(s.bills).find(([, b]) => b.description === 'Salário recepção');
ok('5c. conta fixa criada com dia 28 e valor 1800', bill && bill[1].day === 28 && bill[1].amount === 1800, bill?.[1]);
ok('5d. lançamento deste mês criado (pendente, vencimento certo)', s.finance[fid(bill[0], T.slice(0, 7))]?.status === 'pendente' && s.finance[fid(bill[0], T.slice(0, 7))]?.date === due);
ok('5e. lançamento do próximo mês gerado sozinho', !!s.finance[fid(bill[0], monthAdd(1))]);

// 6. editar conta fixa: valor novo vale para os pendentes futuros; pagos não mudam
await page.click('#pd-bills'); await page.waitForSelector('#bl');
ok('6a. lista de contas fixas mostra total mensal', /Saídas fixas: R\$\s?[\d.]+,\d\d\/mês/.test(await page.textContent('#bl')));
await page.click(`[data-b="bl_aluguel"]`); await page.waitForSelector('#bf');
await page.fill('#bf [name=amount]', '3000'); await page.click('#bf-ok'); await w(700);
s = await db();
ok('6b. aluguel pendente do próximo mês passa a 3000', s.finance[fid('bl_aluguel', monthAdd(1))].amount === 3000);
ok('6c. aluguel já pago de meses anteriores continua 2800', s.finance[fid('bl_aluguel', monthAdd(-1))].amount === 2800 && s.finance[fid('bl_aluguel', monthAdd(-1))].status === 'pago');
await closeAll();

// 7. excluir só o mês: não volta a ser lançado
await page.goto(base + '/index.html#/financeiro?tab=pagar'); await w(600);
const nextNet = fid('bl_net', monthAdd(1));
await ev((id) => import('./assets/js/views/financeiro.js').then((m) => m.openEntry(JSON.parse(localStorage.getItem('jz_demo_db_v4')).finance[id] && { id, ...JSON.parse(localStorage.getItem('jz_demo_db_v4')).finance[id] })), nextNet);
await page.waitForSelector('#fe-del');
ok('7a. conta fixa mostra aviso e botão da conta fixa', !!(await page.$('#fe-bill')));
await page.click('#fe-del'); await page.click('[data-ok]'); await w(600);
await page.reload(); await page.waitForSelector('.page'); await w(2000);
s = await db();
ok('7b. mês excluído não é recriado', !s.finance[nextNet] && s.bills.bl_net.skip?.includes(monthAdd(1)), s.bills.bl_net);

// 8. pausar conta fixa: apaga pendentes futuros e para de lançar
await ev(() => import('./assets/js/views/financeiro.js').then((m) => m.openBills()));
await page.waitForSelector('[data-b="bl_contador"]'); await page.click('[data-b="bl_contador"]'); await page.waitForSelector('#bf');
await page.uncheck('#bf [name=active]'); await page.click('#bf-ok'); await w(700); await closeAll();
s = await db();
const futContador = Object.entries(s.finance).filter(([, f]) => f.billId === 'bl_contador' && f.status === 'pendente' && f.date >= T);
ok('8a. pausar apaga lançamentos pendentes futuros', futContador.length === 0, futContador);
await page.reload(); await page.waitForSelector('.page'); await w(2000);
s = await db();
ok('8b. conta pausada não é recriada', !s.finance[fid('bl_contador', monthAdd(1))]);

// 9. parcelado
await page.goto(base + '/index.html#/financeiro?tab=pagar'); await w(500);
await page.click('#pd-new'); await page.waitForSelector('#fe');
await page.fill('#fe [name=description]', 'Secador profissional'); await page.fill('#fe [name=amount]', '100');
await page.fill('#fe [name=date]', `${T.slice(0, 8)}31`.replace(/-(02|04|06|09|11)-31$/, '-$1-28'));
await page.click('#fe-rep label:has(input[value="parcelas"])'); await page.fill('#fe [name=parts]', '3'); await w(200);
ok('9a. prévia das parcelas', /3× de R\$\s?33,33/.test(await page.textContent('#fe-pv')), await page.textContent('#fe-pv'));
await page.click('#fe-ok'); await w(700);
s = await db();
const parts = Object.values(s.finance).filter((f) => f.description?.startsWith('Secador profissional')).sort((a, b) => a.part - b.part);
ok('9b. 3 parcelas, centavos acertados na última (33,33 + 33,33 + 33,34)', parts.length === 3 && parts.map((p) => p.amount).join() === '33.33,33.33,33.34', parts.map((p) => p.amount));
ok('9c. vencimentos mês a mês', parts.length === 3 && parts[1].date.slice(0, 7) === monthAdd(1) && parts[2].date.slice(0, 7) === monthAdd(2), parts.map((p) => p.date));
ok('9d. soma exata = valor total', Math.round(parts.reduce((x, p) => x + p.amount, 0) * 100) === 10000);

// 10. regras de data
const dd = await ev(() => import('./assets/js/contas.js').then((m) => [m.billDueDate({ day: 31 }, '2027-02-01'), m.billDueDate({ day: 31 }, '2028-02-10'), m.billDueDate({ day: 30 }, '2027-04-01'), m.billActiveIn({ startMonth: '2027-03', active: true }, '2027-02-01'), m.billActiveIn({ startMonth: '2027-01', endMonth: '2027-02', active: true }, '2027-03-01'), m.installments({ total: 1000, n: 3, firstDate: '2027-01-31', description: 'x' }).map((p) => p.date)]));
ok('10a. dia 31 em fevereiro vira o último dia (28 ou 29)', dd[0] === '2027-02-28' && dd[1] === '2028-02-29', dd);
ok('10b. respeita início e fim da conta fixa', dd[2] === '2027-04-30' && dd[3] === false && dd[4] === false);
ok('10c. parcela de 31/jan cai em 28/fev e 31/mar', JSON.stringify(dd[5]) === '["2027-01-31","2027-02-28","2027-03-31"]', dd[5]);

// 11. previsão de caixa
await page.goto(base + '/index.html#/financeiro?tab=previsao'); await w(700);
ok('11a. previsão mostra 3 meses', (await page.$$('.fc-card')).length === 3);
const fc = await ev(() => import('./assets/js/contas.js').then((m) => m.forecast({ months: 3 })));
s = await db();
const pendOut = Object.values(s.finance).filter((f) => f.type === 'out' && f.status === 'pendente');
const mEnd = (m) => { const [y, mo] = m.split('-').map(Number); return ymd(new Date(y, mo, 0)); };
const expect0 = Math.round(pendOut.filter((f) => f.date <= mEnd(T.slice(0, 7))).reduce((x, f) => x + f.amount, 0) * 100) / 100;
ok('11b. contas a pagar do mês batem com os lançamentos pendentes (inclui atrasadas)', Math.abs(fc[0].pay - expect0) < 0.01, { fc: fc[0].pay, expect0 });
const nm = monthAdd(1);
const expect1 = Math.round(pendOut.filter((f) => f.date.startsWith(nm)).reduce((x, f) => x + f.amount, 0) * 100) / 100;
ok('11c. próximo mês bate', Math.abs(fc[1].pay - expect1) < 0.01, { fc: fc[1].pay, expect1 });
const m2 = monthAdd(2);
const expFix2 = Object.entries(s.bills).filter(([id, b]) => b.active !== false && (b.type || 'out') === 'out' && !s.finance[fid(id, m2)] && !(b.skip || []).includes(m2)).reduce((x, [, b]) => x + b.amount, 0);
ok('11d. mês 3 inclui contas fixas ainda não lançadas', Math.abs(fc[2].fixOut - expFix2) < 0.01, { fc: fc[2].fixOut, expFix2 });
ok('11e. resultado = entradas − saídas', fc.every((r) => Math.abs(r.result - (r.totalIn - r.totalOut)) < 0.01));
const agendaExp = Object.values(s.appointments).filter((a) => a.date >= T && a.date <= mEnd(T.slice(0, 7)) && ['agendado', 'confirmado'].includes(a.status) && !a.checkout && !a.packageId).reduce((x, a) => x + Math.max(0, (a.price || 0) - (['pago', 'pago_apos_expirar'].includes(a.deposit?.status) && !['devolvido', 'transferido'].includes(a.deposit?.resolution) ? a.deposit.amount : 0)), 0);
ok('11f. agenda prevista desconta o sinal já pago', Math.abs(fc[0].agenda - agendaExp) < 0.01, { fc: fc[0].agenda, agendaExp });

// 12. duas abas abertas não duplicam a geração
const p2 = await ctx.newPage(); p2.on('pageerror', (e) => errors.push('[pageerror p2] ' + e.message));
await ev(() => { const d = JSON.parse(localStorage.getItem('jz_demo_db_v4')); Object.keys(d.finance).filter((k) => k.startsWith('bl_') && d.finance[k].status === 'pendente' && d.finance[k].date > new Date().toISOString().slice(0, 7) + '-31').forEach((k) => delete d.finance[k]); localStorage.setItem('jz_demo_db_v4', JSON.stringify(d)); });
await p2.goto(base + '/index.html'); if (await p2.$('[data-demo="july@demo.com"]')) { await p2.click('[data-demo="july@demo.com"]'); }
await Promise.all([page.reload(), p2.reload()]);
await Promise.all([page.waitForSelector('.page'), p2.waitForSelector('.page')]); await w(2500);
s = await db();
const nextIds = Object.keys(s.finance).filter((k) => k.startsWith('bl_') && k.endsWith(monthAdd(1).replace('-', '')));
ok('12. duas abas: cada conta fixa gera um só lançamento no mês seguinte', nextIds.length === new Set(nextIds).size && nextIds.length === Object.values(s.bills).filter((b) => b.active !== false && !(b.skip || []).includes(monthAdd(1))).length, nextIds);
await p2.close();

// 13. recepção não vê contas
await page.evaluate(() => document.getElementById('logout')?.click()); await page.click('[data-ok]'); await page.waitForSelector('#login-form');
await page.click('[data-demo="recepcao@demo.com"]'); await page.waitForSelector('.nav'); await w(500);
await page.goto(base + '/index.html#/financeiro?tab=pagar'); await w(600);
ok('13. recepção não acessa contas a pagar', !(await page.$('#pd-new')));

console.log(`\n${pass} ok, ${errors.filter((x) => x.startsWith('FAIL')).length} falha(s)`);
console.log(errors.join('\n') || 'NO ERRORS');
await browser.close();
