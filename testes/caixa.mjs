// Caixa do dia: atendente abre, recebe, faz sangria, fecha; admin confere e fecha o dia; dia fechado trava lançamentos.
// Também: venda de produto avulsa e comissão de quem vendeu.
import { chromium } from '/opt/node22/lib/node_modules/playwright/index.mjs';
const base = 'http://localhost:8099';
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const errors = [];
let pass = 0;
const ok = (name, cond, info) => { console.log(cond ? 'OK  ' : 'FAIL', name, info !== undefined && !cond ? JSON.stringify(info) : ''); if (!cond) errors.push('FAIL ' + name); else pass++; };
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const T = today();
const shots = '/tmp/shots';
async function login(email) {
  const p = await ctx.newPage();
  p.on('console', (m) => { if (m.type() === 'error') errors.push(`[console] ${m.text()}`); });
  p.on('pageerror', (e) => errors.push('[pageerror] ' + e.message));
  await p.goto(base + '/index.html'); await p.click(`[data-demo="${email}"]`); await p.waitForSelector('#view'); await p.waitForTimeout(900);
  await p.evaluate(() => import('./assets/js/app.js').then((m) => m.S.db.update('settings', 'salon', { loyalty: { on: false } }))); await p.waitForTimeout(300); // valores sem cashback
  return p;
}
const db = (p) => p.evaluate(() => JSON.parse(localStorage.getItem('jz_demo_db_v4')));
const toasts = (p) => p.$$eval('.toast', (t) => t.map((x) => x.textContent.replace(/\u00a0/g, ' ')));
const txt = async (p, sel) => (await p.textContent(sel)).replace(/\u00a0/g, ' ');
const closeAll = (p) => p.evaluate(() => { document.querySelectorAll('.modal-wrap').forEach((w) => w.remove()); document.body.classList.remove('no-scroll'); });

// semente limpa
const boot = await ctx.newPage();
await boot.goto(base + '/index.html'); await boot.evaluate(() => localStorage.clear()); await boot.close();

// ---------------------------------------------------------------- recepção
const r = await login('recepcao@demo.com');
// o demo já vem com recebimentos de hoje da Recepção e da July; o teste parte de um caixa vazio
await r.evaluate(() => { const st = JSON.parse(localStorage.getItem('jz_demo_db_v4')); for (const f of Object.values(st.finance)) if (f.by === 'u_recep' || (f.by === 'u_july' && f.apptId)) delete f.by; localStorage.setItem('jz_demo_db_v4', JSON.stringify(st)); });
await r.reload(); await r.waitForSelector('#view'); await r.waitForTimeout(900);
await r.evaluate(() => { location.hash = '#/caixa'; }); await r.waitForSelector('#cx-mine');
ok('1a recepção vê o Caixa do dia', (await r.textContent('#cx-mine')).includes('Meu caixa'));
ok('1b recepção não vê caixas da equipe', !(await r.$('#cx-team')));
await r.click('#cx-open'); await r.fill('#cx-op', '50'); await r.click('#cx-op-ok'); await r.waitForTimeout(500);
let s = await db(r);
ok('1c caixa aberto com troco 50', s.cash?.[`${T}_u_recep`]?.opening === 50 && s.cash[`${T}_u_recep`].status === 'aberto', s.cash);

// atendimento de hoje finalizado pela recepção: 60 dinheiro (cliente deu 100) + 40 pix
await r.evaluate((T) => import('./assets/js/app.js').then((m) => m.S.db.batch([{ op: 'set', path: 'appointments', id: 'cx1', data: { clientId: 'c2', clientName: 'Cliente Caixa', clientPhone: '5548999990000', professionalId: 'p_bia', professionalName: 'Bia Lima', serviceId: 's1', serviceName: 'Corte feminino', date: T, start: '06:00', end: '07:00', duration: 60, price: 100, status: 'confirmado', origin: 'painel', createdAt: Date.now(), reminders: {} } }])), T);
await r.waitForTimeout(300);
await r.evaluate(() => import('./assets/js/modals.js').then((m) => m.openCheckout('cx1')));
await r.waitForSelector('#co');
await r.click('#co .pay-line .pm[data-m="dinheiro"]');
await r.fill('#co .pay-line [data-a]', '60'); await r.dispatchEvent('#co .pay-line [data-a]', 'blur');
await r.waitForTimeout(200);
await r.click('#co [data-add]'); await r.waitForTimeout(200);
await r.click('#co .pay-line[data-i="1"] .pm[data-m="pix"]'); await r.waitForTimeout(150);
await r.fill('#co .pay-line[data-i="0"] [data-r]', '100'); await r.waitForTimeout(150);
ok('2a troco aparece ao digitar quanto a cliente deu', (await txt(r, '#co')).includes('Troco: R$ 40,00'));
await r.screenshot({ path: `${shots}/cx-checkout.png`, fullPage: false });
await r.click('#co-ok'); await r.waitForTimeout(900);
s = await db(r);
const ents = Object.entries(s.finance).filter(([, f]) => f.apptId === 'cx1');
ok('2b dois lançamentos (dinheiro 60 + pix 40), com data de hoje e quem recebeu', ents.length === 2 && ents.every(([, f]) => f.by === 'u_recep' && f.date === T) && ents.map(([, f]) => `${f.method}:${f.amount}`).sort().join() === 'dinheiro:60,pix:40', ents.map(([i, f]) => [i, f.method, f.amount, f.by]));
ok('2c troco guardado no atendimento', s.appointments.cx1.checkout.payments.find((l) => l.method === 'dinheiro')?.change === 40);
await closeAll(r);

// sangria
await r.evaluate(() => { location.hash = '#/inicio'; }); await r.waitForTimeout(200);
await r.evaluate(() => { location.hash = '#/caixa'; }); await r.waitForSelector('[data-mv="sangria"]');
await r.click('[data-mv="sangria"]'); await r.fill('#mv [name=amount]', '20');
await r.click('#mv-ok'); await r.waitForTimeout(300);
ok('3a sangria sem motivo é recusada', (await toasts(r)).some((t) => t.includes('motivo')));
await r.fill('#mv [name=reason]', 'Pagamento do motoboy'); await r.click('#mv-ok'); await r.waitForTimeout(500);
s = await db(r);
ok('3b sangria registrada', Object.values(s.cashMoves || {}).some((m) => m.kind === 'sangria' && m.amount === 20 && m.uid === 'u_recep'));
const expTxt = await txt(r, '#cx-mine');
ok('3c esperado em dinheiro = 50 + 60 − 20 = 90 e pix 40', expTxt.includes('DinheiroR$ 90,00') && expTxt.includes('PixR$ 40,00'), expTxt.replace(/\s+/g, ' ').slice(0, 300));
await r.screenshot({ path: `${shots}/cx-meu.png`, fullPage: true });

// fechar com falta de 5
await r.click('#cx-close'); await r.waitForSelector('[data-cnt="dinheiro"]');
await r.fill('[data-cnt="dinheiro"]', '85'); await r.fill('[data-cnt="pix"]', '40');
await r.waitForTimeout(150);
ok('4a mostra falta de R$ 5 ao digitar', (await txt(r, '#cx-tot')).includes('falta R$ 5,00'));
await r.click('#cx-ok'); await r.waitForTimeout(300);
ok('4b diferença sem explicação é recusada', (await toasts(r)).some((t) => t.includes('explique')));
await r.fill('#cx-note', 'Dei troco errado'); await r.click('#cx-ok'); await r.waitForTimeout(600);
s = await db(r);
const rc = s.cash[`${T}_u_recep`];
ok('4c caixa fechado com diferença −5', rc.status === 'fechado' && rc.diffTotal === -5 && rc.counted.dinheiro === 85, rc);

// caixa fechado: não recebe mais
await r.evaluate((T) => import('./assets/js/app.js').then((m) => m.S.db.batch([{ op: 'set', path: 'appointments', id: 'cx2', data: { clientId: 'c3', clientName: 'Outra Cliente', clientPhone: '5548999990001', professionalId: 'p_bia', professionalName: 'Bia Lima', serviceId: 's1', serviceName: 'Corte feminino', date: T, start: '06:00', end: '07:00', duration: 60, price: 80, status: 'confirmado', origin: 'painel', createdAt: Date.now(), reminders: {} } }])), T);
await r.waitForTimeout(300);
await r.evaluate(() => import('./assets/js/modals.js').then((m) => m.openCheckout('cx2'))); await r.waitForSelector('#co');
await r.click('#co-ok'); await r.waitForTimeout(600);
s = await db(r);
ok('5a com o caixa fechado, não lança recebimento', !Object.values(s.finance).some((f) => f.apptId === 'cx2') && (await toasts(r)).some((t) => t.includes('caixa de hoje já foi fechado')));
await closeAll(r);

// ---------------------------------------------------------------- admin
const j = await login('july@demo.com');
await j.evaluate(() => { location.hash = '#/caixa'; }); await j.waitForSelector('#cx-team');
const team = await txt(j, '#cx-team');
ok('6a July vê o caixa da Recepção com falta de 5', team.includes('Recepção') && team.includes('falta R$ 5,00'), team.replace(/\s+/g, ' ').slice(0, 300));
ok('6b fechar o dia bloqueado até conferir todos', await j.$eval('#cx-close-day', (b) => b.disabled));
await j.screenshot({ path: `${shots}/cx-admin.png`, fullPage: true });
// confere todos (Recepção e quem mais recebeu hoje)
for (let i = 0; i < 6; i++) {
  const btn = j.locator('#cx-team [data-check]:text("Conferir")').first();
  if (!(await btn.count())) break;
  await btn.click(); await j.waitForSelector('#ck-ok');
  if (await j.$('[data-cnt]')) { for (const inp of await j.$$('[data-cnt]')) { const k = await inp.getAttribute('data-cnt'); const exp = await j.evaluate((k) => document.querySelector(`[data-cnt="${k}"]`).closest('.cx-count').querySelector('.tiny').textContent.replace(/[^\d,]/g, ''), k); await inp.fill(exp); } }
  await j.fill('#ck-note', 'Combinado descontar no vale'); await j.click('#ck-ok'); await j.waitForTimeout(500);
}
s = await db(j);
ok('6c caixa da Recepção conferido pela July', s.cash[`${T}_u_recep`].status === 'conferido' && s.cash[`${T}_u_recep`].checkedBy === 'u_july');
ok('6d agora pode fechar o dia', !(await j.$eval('#cx-close-day', (b) => b.disabled)));
await j.click('#cx-close-day'); await j.click('#cd-ok'); await j.waitForTimeout(600);
s = await db(j);
ok('6e dia fechado com totais', s.cashDays?.[T]?.closed === true && s.cashDays[T].totals.dinheiro >= 60, s.cashDays?.[T]);
ok('6f histórico mostra a diferença da Recepção', (await j.textContent('#cx-hist')).includes('Recepção'));

// dia fechado: financeiro não aceita lançamento com a data de hoje
await j.evaluate(() => { location.hash = '#/financeiro'; }); await j.waitForSelector('#fi-in');
await j.click('#fi-in'); await j.waitForSelector('#fe-ok');
await j.fill('.modal [name=description]', 'Teste dia fechado'); await j.fill('.modal [name=amount]', '10');
await j.click('#fe-ok'); await j.waitForTimeout(500);
s = await db(j);
ok('7a lançamento em dia fechado é recusado', !Object.values(s.finance).some((f) => f.description === 'Teste dia fechado') && (await toasts(j)).some((t) => t.includes('fechado')));
await closeAll(j);

// reabrir com motivo
await j.evaluate(() => { location.hash = '#/caixa'; }); await j.waitForSelector('#cx-reopen-day');
await j.click('#cx-reopen-day'); await j.fill('#rd-r', 'abc'); await j.click('#rd-ok'); await j.waitForTimeout(300);
ok('8a reabrir sem motivo é recusado', (await db(j)).cashDays[T].closed === true);
await j.fill('#rd-r', 'Faltou lançar a venda de um shampoo'); await j.click('#rd-ok'); await j.waitForTimeout(500);
s = await db(j);
ok('8b dia reaberto e motivo registrado', s.cashDays[T].closed === false && s.cashDays[T].reopens?.[0]?.reason.includes('shampoo'));

// ---------------------------------------------------------------- venda de produto avulsa
await j.evaluate(() => { location.hash = '#/estoque'; }); await j.waitForSelector('#pr-sell');
await j.click('#pr-sell'); await j.waitForSelector('#sl');
const opt = await j.$$eval('#sl-prod option', (o) => o.filter((x) => x.value && !x.disabled).map((x) => x.value));
await j.selectOption('#sl-prod', opt[0]); await j.waitForTimeout(150);
await j.fill('#sl [data-q="0"]', '2'); await j.waitForTimeout(150);
await j.selectOption('#sl [name=seller]', 'p_bia');
await j.fill('#sl [name=client]', 'Cliente Balcão');
const stock0 = (await db(j)).products[opt[0]].stock;
await j.screenshot({ path: `${shots}/cx-venda.png` });
await j.click('#sl-ok'); await j.waitForTimeout(800);
s = await db(j);
const sale = Object.entries(s.sales || {})[0];
const p0 = s.products[opt[0]];
ok('9a venda gravada com 2 unidades e vendedora', sale && sale[1].lines[0].qty === 2 && sale[1].sellerId === 'p_bia' && sale[1].total === p0.price * 2, sale);
ok('9b receita lançada no financeiro', Object.values(s.finance).some((f) => f.saleId === sale?.[0] && f.type === 'in' && f.category === 'Venda de produto'));
ok('9c estoque baixou 2 embalagens', p0.stock === stock0 - 2 * (Number(p0.size) || 1), { antes: stock0, depois: p0.stock });
ok('9c2 histórico de estoque registra a venda', Object.values(s.stockLog || {}).some((x) => x.productId === opt[0] && x.kind === 'venda' && x.qty === -2 * (Number(p0.size) || 1) && x.byName === 'July Zanin'));
ok('9d recibo mostrado', (await j.textContent('.modal')).includes('Venda concluída'));
await closeAll(j);
await j.evaluate(() => { location.hash = '#/comissoes'; }); await j.waitForTimeout(800);
const cm = await j.textContent('#view');
const bia = await j.evaluate(() => [...document.querySelectorAll('#view .card')].find((c) => c.textContent.includes('Bia'))?.textContent.replace(/\u00a0/g, ' ') || '');
ok('9e venda entra na comissão de produto da Bia', /em produtos/.test(bia), bia.replace(/\s+/g, ' ').slice(0, 300));

console.log(`\n${pass} ok, ${errors.filter((e) => e.startsWith('FAIL')).length} falha(s)`);
const other = errors.filter((e) => !e.startsWith('FAIL'));
console.log(other.length ? other.join('\n') : 'NO ERRORS');
await browser.close();
process.exit(errors.length ? 1 : 0);
