// Relatórios: abas, filtros (forma, com/sem dinheiro, profissional, serviço), Excel de verdade, PDF (impressão) e plano Expansão
import { chromium } from '/opt/node22/lib/node_modules/playwright/index.mjs';
import { execFileSync } from 'node:child_process';
const base = 'http://localhost:8099';
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
const page = await ctx.newPage();
const errors = []; let pass = 0;
page.on('console', (m) => { if (m.type() === 'error') errors.push(`[console] ${m.text()}`); });
page.on('pageerror', (e) => errors.push('[pageerror] ' + e.message));
const ok = (name, cond, info) => { console.log(cond ? 'OK  ' : 'FAIL', name, info !== undefined && !cond ? JSON.stringify(info) : ''); if (!cond) errors.push('FAIL ' + name); else pass++; };
const txt = async (sel) => (await page.textContent(sel)).replace(/ /g, ' ');
const money = (s) => Number(String(s).replace(/[^\d,]/g, '').replace(',', '.'));
const shots = '/tmp/shots';

await page.goto(base + '/index.html'); await page.evaluate(() => localStorage.clear()); await page.goto(base + '/index.html');
await page.click('[data-demo="july@demo.com"]'); await page.waitForSelector('#view'); await page.waitForTimeout(900);
await page.evaluate(() => { location.hash = '#/relatorios'; }); await page.waitForSelector('[data-rt]');
await page.click('[data-p="3m"]'); await page.waitForTimeout(300);
ok('1a abas de relatório', (await page.$$('[data-rt]')).length >= 5);

await page.click('[data-rt="recebimentos"]'); await page.waitForTimeout(300);
let t = await txt('#view');
ok('2a recebimentos por forma', t.includes('Por forma de pagamento') && t.includes('Dinheiro') && t.includes('Crédito'));
const total = money((await txt('#view .kpis .kpi:nth-child(1) .k-val')));
const cash = money((await txt('#view .kpis .kpi:nth-child(3) .k-val')));
ok('2b mostra taxas e parcelado', t.includes('Taxas de cartão') && t.includes('Parcelado') && total > 0 && cash > 0, { total, cash });
await page.screenshot({ path: `${shots}/rel-receb.png`, fullPage: true });

await page.click('[data-cf="sem"]'); await page.waitForTimeout(300);
const semCash = money(await txt('#view .kpis .kpi:nth-child(3) .k-val'));
const semTotal = money(await txt('#view .kpis .kpi:nth-child(1) .k-val'));
ok('3a filtro "sem dinheiro": nada em dinheiro', semCash === 0 && semTotal > 0 && semTotal < total, { semCash, semTotal, total });
await page.click('[data-cf="com"]'); await page.waitForTimeout(300);
const comTotal = money(await txt('#view .kpis .kpi:nth-child(1) .k-val'));
ok('3b "com dinheiro" + "sem dinheiro" = tudo', Math.abs(comTotal + semTotal - total) < 0.02, { comTotal, semTotal, total });
ok('3c filtro aparece no cabeçalho de impressão', (await txt('.print-head')).includes('com dinheiro'));
await page.click('#r-clear'); await page.waitForTimeout(200);
await page.selectOption('#r-met', 'credito'); await page.waitForTimeout(300);
t = await txt('#view');
const rows = await page.$$eval('#view > .card:last-of-type tbody tr td:nth-child(5)', (td) => td.map((x) => x.textContent));
ok('3d filtro de forma: só crédito na lista', rows.length > 0 && rows.every((r) => r.startsWith('Crédito')), rows.slice(0, 5));
await page.click('#r-clear'); await page.waitForTimeout(200);
await page.selectOption('#r-pro', 'p_bia'); await page.waitForTimeout(300);
const proRows = await page.$$eval('#view > .card:last-of-type tbody tr td:nth-child(4)', (td) => [...new Set(td.map((x) => x.textContent))]);
ok('3e filtro de profissional', proRows.every((r) => r === 'Bia Lima' || r === ''), proRows);
await page.click('#r-clear'); await page.waitForTimeout(200);

await page.click('[data-rt="descontos"]'); await page.waitForTimeout(300);
t = await txt('#view');
ok('4a descontos e cortesias por motivo', t.includes('Por motivo') && t.includes('Cortesias') && /Desconto: (Cliente fiel|Pacote|Atraso|Primeira|Aniversário)/.test(t));
await page.click('[data-rt="produtos"]'); await page.waitForTimeout(300);
t = await txt('#view');
ok('4b produtos vendidos e material', t.includes('Óleo reparador') && t.includes('Custo de material por serviço') && t.includes('Quem vendeu'));
await page.screenshot({ path: `${shots}/rel-prod.png`, fullPage: true });
await page.click('[data-rt="caixa"]'); await page.waitForTimeout(300);
ok('4c aba caixa do dia', (await txt('#view')).includes('Dias fechados'));

// Excel
const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#r-xlsx')]);
const file = '/tmp/rel.xlsx'; await dl.saveAs(file);
ok('5a nome do arquivo .xlsx', dl.suggestedFilename().endsWith('.xlsx'), dl.suggestedFilename());
let check = '';
try { check = execFileSync('python3', ['-I', '-c', `import openpyxl,sys\nwb=openpyxl.load_workbook(sys.argv[1])\nprint('|'.join(wb.sheetnames))\nws=wb['Recebimentos']\nprint(ws.max_row, type(ws.cell(2,8).value).__name__)\nprint(wb['Resumo'].cell(1,1).font.b)`, file]).toString(); } catch (e) { check = 'ERRO ' + e.message; }
console.log(check.trim());
ok('5b Excel abre e tem as abas', check.includes('Resumo|Atendimentos|Recebimentos|Descontos|Produtos|Material por serviço|Caixa do dia'), check);
ok('5c valores são números (somáveis)', /\n\d+ (float|int)/.test(check), check);
ok('5d cabeçalho em negrito', check.trim().endsWith('True'), check);

// PDF = impressão com cabeçalho do salão
await page.emulateMedia({ media: 'print' });
ok('6a cabeçalho de impressão visível no PDF', await page.$eval('.print-head', (e) => getComputedStyle(e).display !== 'none'));
ok('6b filtros escondidos no PDF', await page.$eval('.r-filters', (e) => getComputedStyle(e).display === 'none'));
await page.pdf({ path: '/tmp/rel.pdf' });
await page.emulateMedia({ media: 'screen' });

// plano Expansão: só resumo
await page.evaluate(() => import('./assets/js/app.js').then((m) => m.S.db.set('settings', 'plan', { plan: 'expansao' })));
await page.waitForTimeout(600);
await page.evaluate(() => { location.hash = '#/inicio'; }); await page.waitForTimeout(200);
await page.evaluate(() => { location.hash = '#/relatorios'; }); await page.waitForTimeout(500);
t = await txt('#view');
ok('7a Expansão vê o resumo', t.includes('Faturamento') && t.includes('Desempenho da equipe'));
ok('7b Expansão sem abas, filtros extras e exportação', !(await page.$('[data-rt]')) && !(await page.$('#r-xlsx')) && !(await page.$('#r-met')) && t.includes('plano Plus'));
await page.screenshot({ path: `${shots}/rel-expansao.png` });

console.log(`\n${pass} ok, ${errors.filter((e) => e.startsWith('FAIL')).length} falha(s)`);
const other = errors.filter((e) => !e.startsWith('FAIL'));
console.log(other.length ? other.join('\n') : 'NO ERRORS');
await browser.close();
process.exit(errors.length ? 1 : 0);
