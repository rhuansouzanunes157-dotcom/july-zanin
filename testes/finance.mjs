// Auditoria financeira: cada furo possível vira um teste. Roda no modo demonstração, pela interface.
import { chromium } from '/opt/node22/lib/node_modules/playwright/index.mjs';
const base = 'http://localhost:8099';
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } });
const page = await ctx.newPage();
const errors = [];
const watch = (p) => { p.on('console', (m) => { if (m.type() === 'error') errors.push(`[console] ${m.text()}`); }); p.on('pageerror', (e) => { console.log('PAGEERROR', e.message, e.stack?.split('\n').slice(0,4).join(' | ')); errors.push('[pageerror] ' + e.message); }); };
watch(page);
let pass = 0;
const ok = (name, cond, info) => { console.log(cond ? 'OK  ' : 'FAIL', name, info !== undefined && !cond ? JSON.stringify(info) : ''); if (!cond) errors.push('FAIL ' + name); else pass++; };
const db = (p = page) => p.evaluate(() => JSON.parse(localStorage.getItem('jz_demo_db_v4')));
const wait = (ms = 350) => page.waitForTimeout(ms);
const closeAll = async (p = page) => { await p.evaluate(() => document.querySelectorAll('.modal-wrap').forEach((w) => w.remove())); await p.evaluate(() => document.body.classList.remove('no-scroll')); };
const run = (fn, arg, p = page) => p.evaluate(fn, arg);
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const T = today();
const fin = (s, apptId) => Object.entries(s.finance).filter(([, f]) => f.apptId === apptId).map(([id, f]) => ({ id, ...f }));
const put = (id, data, p = page) => run(([id, data]) => import('./assets/js/app.js').then((m) => m.S.db.batch([{ op: 'set', path: 'appointments', id, data }])), [id, data], p);
const openAppt = async (id, p = page) => { await closeAll(p); await run((id) => import('./assets/js/modals.js').then((m) => m.openAppt(id)), id, p); await p.waitForSelector('.modal .ap-actions'); };
const act = (name, p = page) => p.click(`.modal [data-act="${name}"]`);
const confirmOk = async (p = page) => { await p.waitForSelector('.modal [data-ok]'); await p.click('.modal [data-ok]'); await p.waitForTimeout(500); };
const audit = () => run(() => import('./assets/js/ledger.js').then((m) => m.auditFinance().map((i) => i.key)));
const base1 = { clientId: 'c2', clientName: 'Cliente Teste', clientPhone: '5511900001111', professionalId: 'p_bia', professionalName: 'Bia Lima', serviceId: 's5', serviceName: 'Hidratação profunda', date: T, start: '07:00', end: '07:45', duration: 45, price: 110, status: 'confirmado', origin: 'painel', notes: '', createdAt: Date.now(), reminders: {} };

await page.goto(base + '/index.html');
await page.evaluate(() => localStorage.clear());
await page.goto(base + '/index.html');
await page.click('[data-demo="july@demo.com"]');
await page.waitForSelector('.kpis');
await page.evaluate(() => import('./assets/js/app.js').then((m) => m.S.db.update('settings', 'salon', { loyalty: { on: false } }))); await page.waitForTimeout(300); // estes testes conferem valores sem cashback (o cashback tem teste próprio em v32.mjs)
await wait(1000);

// ---------------------------------------------------------------- 1. checkout + clique duplo
await put('f1', { ...base1 });
let s = await db();
const stock0 = s.products.pr3.stock;
await openAppt('f1'); await act('concluir'); await page.waitForSelector('#co');
await page.fill('#co [name=discount]', '10');
await page.evaluate(() => { const b = document.querySelector('#co-ok'); b.click(); b.click(); b.click(); });
await wait(900);
s = await db();
let e = fin(s, 'f1');
ok('1a checkout lança 1 receita (clique triplo não duplica)', e.length === 1 && e[0].amount === 100 && e[0].id === 'ap_f1_svc', e);
const used = s.appointments.f1.checkout.stock?.pr3;
ok('1b estoque baixa uma vez só (material do serviço na medida)', used > 0 && s.products.pr3.stock === stock0 - used, { antes: stock0, depois: s.products.pr3.stock });
ok('1c comissão 40% sobre valor com desconto', s.appointments.f1.commissionValue === 40, s.appointments.f1.commissionValue);

// ---------------------------------------------------------------- 2. desfazer finalização
await openAppt('f1'); await act('reabrir'); await confirmOk(); await wait(500);
s = await db();
ok('2a desfazer apaga a receita', fin(s, 'f1').length === 0, fin(s, 'f1'));
ok('2b desfazer devolve o estoque', s.products.pr3.stock === stock0, s.products.pr3.stock);
ok('2c desfazer volta status e zera comissão', s.appointments.f1.status === 'confirmado' && !s.appointments.f1.checkout && s.appointments.f1.commissionValue === undefined, s.appointments.f1);
await openAppt('f1'); await act('concluir'); await page.waitForSelector('#co');
await page.selectOption('#co [name=paidStatus]', 'pendente');
await page.click('#co-ok'); await wait(700);
s = await db();
ok('2d refinalizar como pendente', fin(s, 'f1').length === 1 && fin(s, 'f1')[0].status === 'pendente' && s.appointments.f1.checkout.paidStatus === 'pendente');

// ---------------------------------------------------------------- 3. pago/pendente sincronizado (o furo citado)
await closeAll();
await run(() => import('./assets/js/views/financeiro.js').then((m) => m.openEntry(JSON.parse(localStorage.getItem('jz_demo_db_v4')).finance.ap_f1_svc && { id: 'ap_f1_svc', ...JSON.parse(localStorage.getItem('jz_demo_db_v4')).finance.ap_f1_svc })));
await page.waitForSelector('#fe');
ok('3a valor de lançamento automático travado', await page.$eval('#fe [name=amount]', (i) => i.readOnly));
ok('3b lançamento automático não tem botão excluir', !(await page.$('#fe-del')));
await page.selectOption('#fe [name=status]', 'pago'); await page.click('#fe-ok'); await wait(600);
s = await db();
ok('3c marcar recebido no caixa marca o atendimento como pago', s.finance.ap_f1_svc.status === 'pago' && s.appointments.f1.checkout.paidStatus === 'pago');
await run(() => import('./assets/js/views/financeiro.js').then((m) => m.openEntry({ id: 'ap_f1_svc', ...JSON.parse(localStorage.getItem('jz_demo_db_v4')).finance.ap_f1_svc })));
await page.waitForSelector('#fe');
await page.selectOption('#fe [name=status]', 'pendente'); await page.click('#fe-ok'); await wait(600);
s = await db();
ok('3d desmarcar pago volta o atendimento para pendente', s.finance.ap_f1_svc.status === 'pendente' && s.appointments.f1.checkout.paidStatus === 'pendente' && !s.finance.ap_f1_svc.paidAt, { f: s.finance.ap_f1_svc.status, a: s.appointments.f1.checkout.paidStatus });
await openAppt('f1'); await act('pagar'); await page.click('#pp-ok'); await wait(600);
s = await db();
ok('3e registrar pagamento pelo atendimento marca o caixa', s.finance.ap_f1_svc.status === 'pago' && s.appointments.f1.checkout.paidStatus === 'pago');

// ---------------------------------------------------------------- 4. sinal: confirmar 2x + cancelar devolvendo
await put('f4', { ...base1, start: '08:00', end: '08:45', status: 'aguardando_sinal', deposit: { amount: 33, status: 'pendente', mode: 'manual', expiresAt: Date.now() + 1800000 } });
await openAppt('f4'); await act('sinal'); await confirmOk();
await run(() => import('./assets/js/modals.js').then((m) => m.confirmDeposit({ id: 'f4', ...JSON.parse(localStorage.getItem('jz_demo_db_v4')).appointments.f4, status: 'aguardando_sinal', deposit: { amount: 33, status: 'pendente' } }, { silent: true })));
await wait(400);
s = await db();
ok('4a sinal confirmado duas vezes gera um lançamento só', fin(s, 'f4').filter((f) => f.category === 'Sinal').length === 1 && s.finance.ap_f4_sinal?.amount === 33, fin(s, 'f4'));
await openAppt('f4'); await act('cancelar'); await page.waitForSelector('#cx-ok');
ok('4b cancelar com sinal pede decisão', !!(await page.$('.modal [name=dep][value=devolvido]')));
await page.check('.modal [name=dep][value=devolvido]'); await page.click('#cx-ok'); await wait(700);
s = await db();
ok('4c devolução lançada como saída', s.finance.ap_f4_sinaldev?.type === 'out' && s.finance.ap_f4_sinaldev.amount === 33 && s.appointments.f4.deposit.resolution === 'devolvido' && s.appointments.f4.status === 'cancelado', s.appointments.f4.deposit);
ok('4d não pede para reagendar usando sinal devolvido', !(await (async () => { await openAppt('f4'); const b = await page.$('.modal [data-act=reagendar]'); if (!b) return false; await b.click(); await wait(500); return !!(await page.$('#af-carry')); })()));
await closeAll();

// ---------------------------------------------------------------- 5. sinal: decidir depois + reagendar usando o sinal
await put('f5', { ...base1, start: '09:00', end: '09:45', status: 'aguardando_sinal', deposit: { amount: 40, status: 'pendente', mode: 'manual', expiresAt: Date.now() + 1800000 } });
await openAppt('f5'); await act('sinal'); await confirmOk();
await openAppt('f5'); await act('cancelar'); await page.waitForSelector('#cx-ok');
await page.check('.modal [name=dep][value=""]'); await page.click('#cx-ok'); await wait(700);
let keys = await audit();
ok('5a sinal sem decisão aparece na conferência', keys.includes('sinal'), keys);
await openAppt('f5'); await act('reagendar'); await page.waitForSelector('#af-carry');
await page.fill('#af input[name=start]', '19:00').catch(() => {});
await page.evaluate(() => { const f = document.querySelector('.modal form'); f.start.value = '19:00'; f.date.value = new Date(Date.now() + 86400000 * 2).toISOString().slice(0, 10); f.date.dispatchEvent(new Event('change', { bubbles: true })); });
await wait(400); await page.evaluate(() => { const x = document.querySelector('#af-fit'); if (x) x.checked = true; });
await page.click('#af-save'); await wait(800);
s = await db();
const novo = Object.entries(s.appointments).find(([, a]) => a.deposit?.fromApptId === 'f5');
if (!novo) console.log('TOASTS', await page.$$eval('.toast', (t) => t.map((x) => x.textContent)), await page.$$eval('.modal .alert', (t) => t.map((x) => x.textContent)));
ok('5b novo horário herda o sinal', novo && novo[1].deposit.status === 'pago' && novo[1].deposit.amount === 40 && s.appointments.f5.deposit.resolution === 'transferido', novo?.[1]?.deposit);
keys = await audit();
ok('5c conferência limpa após transferir', !keys.includes('sinal') && !keys.includes('sinalsem'), keys);
await openAppt(novo[0]); await act('concluir'); await page.waitForSelector('#co'); await page.click('#co-ok'); await wait(700);
s = await db();
ok('5d checkout desconta o sinal transferido', s.finance[`ap_${novo[0]}_svc`]?.amount === 70 && s.appointments[novo[0]].checkout.deposit === 40, fin(s, novo[0]));

// ---------------------------------------------------------------- 6. falta retém sinal / 7. excluir bloqueado
await put('f6', { ...base1, start: '10:00', end: '10:45', status: 'aguardando_sinal', deposit: { amount: 25, status: 'pendente', mode: 'manual', expiresAt: Date.now() + 1800000 } });
await openAppt('f6'); await act('sinal'); await confirmOk();
await openAppt('f6'); await act('faltou'); await page.waitForSelector('#cx-ok'); await page.click('#cx-ok'); await wait(700);
s = await db();
ok('6a falta: sinal fica como receita', s.appointments.f6.status === 'faltou' && s.appointments.f6.deposit.resolution === 'retido' && s.finance.ap_f6_sinal && !s.finance.ap_f6_sinaldev);
await openAppt('f6'); await act('excluir'); await wait(600);
s = await db();
ok('7a excluir agendamento com sinal é bloqueado', !!s.appointments.f6);
await closeAll();

// ---------------------------------------------------------------- 8. concluído sem pagamento
await put('f8', { ...base1, start: '11:00', end: '11:45', status: 'concluido' });
keys = await audit();
ok('8a concluído sem pagamento aparece na conferência', keys.includes('semcheckout'), keys);
await openAppt('f8'); await act('concluir'); await page.waitForSelector('#co'); await page.click('#co-ok'); await wait(700);
keys = await audit(); s = await db();
ok('8b registrar pagamento depois resolve', !keys.includes('semcheckout') && s.finance.ap_f8_svc?.amount === 110, keys);

// ---------------------------------------------------------------- 9. pacote: comissão da sessão + cancelar com devolução
await closeAll();
await run(() => import('./assets/js/app.js').then((m) => m.S.db.batch([
  { op: 'set', path: 'packages', id: 'pkT', data: { clientId: 'c2', clientName: 'Cliente Teste', clientPhone: '5511900001111', serviceId: 's5', serviceName: 'Hidratação profunda', sessions: 4, price: 400, paidStatus: 'pago', validUntil: '', createdAt: Date.now() } },
  { op: 'set', path: 'finance', id: 'pk_pkT', data: { type: 'in', category: 'Pacote', description: 'Pacote teste', amount: 400, date: new Date().toISOString().slice(0, 10), method: 'pix', status: 'pago', packageId: 'pkT', clientId: 'c2', clientName: 'Cliente Teste', createdAt: Date.now() } },
])));
await put('f9', { ...base1, start: '12:00', end: '12:45', packageId: 'pkT', price: 0 });
await put('f9b', { ...base1, date: '2099-01-10', start: '12:00', end: '12:45', packageId: 'pkT', price: 0 });
await wait(400);
await openAppt('f9'); await act('concluir'); await page.waitForSelector('#co'); await page.click('#co-ok'); await wait(700);
s = await db();
ok('9a sessão de pacote: sem receita nova, comissão sobre R$100', fin(s, 'f9').length === 0 && s.appointments.f9.commissionValue === 40, s.appointments.f9.commissionValue);
await page.goto(base + '/index.html#/pacotes'); await wait(700);
await page.click('.chip[data-f="ativos"]').catch(() => {}); await wait(200);
await run(() => document.querySelector('[data-det="pkT"]')?.click()); await page.waitForSelector('#pkd-del');
await page.click('#pkd-del'); await page.waitForSelector('#pc-v');
ok('9b devolução sugerida = 3 sessões não usadas', (await page.inputValue('#pc-v')) === '300');
await page.click('#pc-ok'); await wait(800);
s = await db();
ok('9c cancelar pacote: receita fica, devolução sai', s.finance.pk_pkT?.amount === 400 && s.finance.pk_pkT_dev?.amount === 300 && s.packages.pkT.status === 'cancelado', { dev: s.finance.pk_pkT_dev });
ok('9d sessão futura vira avulsa com preço normal', s.appointments.f9b.packageId === null && s.appointments.f9b.price === 110);

// ---------------------------------------------------------------- 10. fechamento + desfazer / 11. vale
await page.goto(base + '/index.html#/comissoes'); await wait(800);
await page.click('[data-p="mes"]'); await wait(300);
await run(() => import('./assets/js/app.js').then((m) => m.S.db.batch([{ op: 'set', path: 'payouts', id: 'valeT', data: { kind: 'vale', professionalId: 'p_bia', amount: 50, date: new Date().toISOString().slice(0, 10), note: 'teste', method: 'pix', paidAt: Date.now(), closingId: null } }, { op: 'set', path: 'finance', id: 'valeTf', data: { type: 'out', category: 'Comissões', description: 'Vale teste', amount: 50, date: new Date().toISOString().slice(0, 10), method: 'pix', status: 'pago', payoutId: 'valeT', professionalId: 'p_bia', createdAt: Date.now() } }])));
await wait(500);
await page.click('[data-pay="p_bia"]'); await page.waitForSelector('#py-ok');
await page.evaluate(() => { const b = document.querySelector('#py-ok'); b.click(); b.click(); });
await wait(1200); await closeAll();
s = await db();
const closing = Object.entries(s.closings).find(([, c]) => c.professionalId === 'p_bia' && c.valeIds?.includes('valeT'));
const biaOpen = Object.values(s.appointments).filter((a) => a.professionalId === 'p_bia' && a.status === 'concluido' && a.date >= T.slice(0, 8) + '01' && a.date <= T && !a.payoutId && a.checkout?.paidStatus !== 'pendente' && !(a.packageId && s.packages?.[a.packageId]?.paidStatus === 'pendente'));
const pays = Object.values(s.payouts).filter((p) => p.kind !== 'vale' && p.professionalId === 'p_bia' && p.closingId === closing?.[0]);
ok('10a fechamento pago uma vez (clique duplo)', closing && pays.length === 1 && biaOpen.length === 0 && s.payouts.valeT.closingId === closing[0], { pays: pays.length, open: biaOpen.length });
ok('10b despesa do fechamento no caixa', !!s.finance[`po_${closing[1].payoutId}`]);
await run((id) => import('./assets/js/app.js').then((m) => m.S.db.get('closings', id)).then((c) => import('./assets/js/views/comissoes.js').then(() => c)), closing[0]);
await page.goto(base + '/index.html#/comissoes'); await wait(700);
await page.click(`[data-cl="${closing[0]}"]`); await page.waitForSelector('#st-undo'); await page.click('#st-undo'); await confirmOk(); await wait(700);
s = await db();
ok('10c desfazer fechamento: atendimentos voltam a aberto, vale volta, despesa sai', !s.closings[closing[0]] && !s.finance[`po_${closing[1].payoutId}`] && s.payouts.valeT.closingId === null && !Object.values(s.appointments).some((a) => a.payoutId === closing[1].payoutId));
await page.goto(base + '/index.html#/comissoes'); await wait(700);
await page.click('[data-delvale="valeT"]'); await confirmOk(); await wait(500);
s = await db();
ok('11a excluir vale remove a saída do caixa', !s.payouts.valeT && !s.finance.valeTf);
await page.click('[data-pay="p_bia"]'); await page.waitForSelector('#py-ok'); await page.click('#py-ok'); await wait(900); await closeAll();
s = await db();
const cl2 = Object.values(s.closings).filter((c) => c.professionalId === 'p_bia');
await openAppt('f1');
ok('11b atendimento com comissão paga não pode ser desfeito', !(await page.$('.modal [data-act=reabrir]')) || await (async () => { await act('reabrir'); await confirmOk(); const x = await db(); return x.appointments.f1.status === 'concluido'; })());
await closeAll();

// ---------------------------------------------------------------- 12. sinal maior que o total
await put('f12', { ...base1, professionalId: 'p_july', professionalName: 'July Zanin', start: '13:00', end: '13:45', status: 'confirmado', deposit: { amount: 135, status: 'pago', mode: 'manual', paidAt: Date.now() } });
await run(() => import('./assets/js/app.js').then((m) => m.S.db.batch([{ op: 'set', path: 'finance', id: 'ap_f12_sinal', data: { type: 'in', category: 'Sinal', description: 'Sinal', amount: 135, date: new Date().toISOString().slice(0, 10), method: 'pix', status: 'pago', apptId: 'f12', createdAt: Date.now() } }])));
await openAppt('f12'); await act('concluir'); await page.waitForSelector('#co'); await page.fill('#co [name=price]', '100'); await wait(200);
ok('12a aviso de troco no checkout', (await page.textContent('#co-exc')).includes('35'));
await page.click('#co-ok'); await wait(700);
s = await db();
ok('12b devolução da diferença fica a pagar', s.finance.ap_f12_sinalexc?.amount === 35 && s.finance.ap_f12_sinalexc.status === 'pendente' && !s.finance.ap_f12_svc);

// ---------------------------------------------------------------- 13. entradas inválidas
await put('f13', { ...base1, start: '14:00', end: '14:45' });
await openAppt('f13'); await act('concluir'); await page.waitForSelector('#co');
await page.fill('#co [name=price]', '-50'); await page.fill('#co [name=discount]', '999'); await page.click('#co-ok'); await wait(700);
s = await db();
ok('13a valor negativo / desconto maior que o preço não gera receita negativa', !Object.values(s.finance).some((f) => f.amount < 0) && (s.finance.ap_f13_svc === undefined));
await closeAll();
await run(() => import('./assets/js/views/financeiro.js').then((m) => m.openEntry({ type: 'in' }))); await page.waitForSelector('#fe');
await page.fill('#fe [name=description]', 'x'); await page.fill('#fe [name=amount]', '0'); await page.click('#fe-ok'); await wait(400);
s = await db();
ok('13b lançamento manual com valor zero é recusado', !Object.values(s.finance).some((f) => f.description === 'x'));
await closeAll();
await run(() => import('./assets/js/views/financeiro.js').then((m) => m.openEntry({ type: 'in' }))); await page.waitForSelector('#fe');
await page.fill('#fe [name=description]', 'arred'); await page.fill('#fe [name=amount]', '10,005'); await page.click('#fe-ok'); await wait(400);
s = await db();
const arr = Object.values(s.finance).find((f) => f.description === 'arred');
ok('13c valores arredondados em centavos', arr && Math.round(arr.amount * 100) === arr.amount * 100, arr?.amount);

// ---------------------------------------------------------------- 14. dois aparelhos ao mesmo tempo
await closeAll();
await put('f14', { ...base1, start: '15:00', end: '15:45' });
const page2 = await ctx.newPage(); watch(page2);
await page2.goto(base + '/index.html'); await page2.waitForSelector('.kpis, #login-form'); if (await page2.$('#login-form')) { await page2.click('[data-demo="july@demo.com"]'); await page2.waitForSelector('.kpis'); } await page2.waitForTimeout(900);
s = await db();
const st14 = s.products.pr3.stock;
await openAppt('f14'); await act('concluir'); await page.waitForSelector('#co');
await openAppt('f14', page2); await act('concluir', page2); await page2.waitForSelector('#co');
await page.click('#co-ok'); await wait(600);
await page2.click('#co-ok'); await page2.waitForTimeout(900);
s = await db();
ok('14a dois aparelhos finalizando o mesmo atendimento: um lançamento, estoque baixa 1 vez', fin(s, 'f14').length === 1 && s.products.pr3.stock === st14 - (s.appointments.f14.checkout?.stock?.pr3 || 0) && s.appointments.f14.checkout?.stock?.pr3 > 0, { n: fin(s, 'f14').length, est: [st14, s.products.pr3.stock] });
await put('f14b', { ...base1, start: '16:00', end: '16:45' });
await page.waitForTimeout(300);
await openAppt('f14b'); await act('cancelar'); await page.waitForSelector('#cx-ok');
await openAppt('f14b', page2); await act('concluir', page2); await page2.waitForSelector('#co');
await page.click('#cx-ok'); await wait(600);
await page2.click('#co-ok'); await page2.waitForTimeout(900);
s = await db();
ok('14b cancelado num aparelho não é finalizado no outro', s.appointments.f14b.status === 'cancelado' && fin(s, 'f14b').length === 0, s.appointments.f14b.status);
await page2.close();

// ---------------------------------------------------------------- 15. invariantes globais
s = await db();
const ids = Object.keys(s.finance);
const appts = s.appointments;
const bad = [];
for (const [id, a] of Object.entries(appts)) {
  if (a.status !== 'concluido' || !a.checkout) continue;
  const got = Object.values(s.finance).filter((f) => f.apptId === id && f.type === 'in' && ['Atendimento', 'Venda de produto'].includes(f.category)).reduce((x, f) => x + f.amount, 0);
  const exp = Math.max(0, a.checkout.total - (a.checkout.deposit || 0));
  if (Math.abs(got - exp) > 0.009) bad.push({ id, got, exp });
}
ok('15a todo atendimento concluído bate com o caixa', !bad.length, bad.slice(0, 5));
ok('15b nenhum valor negativo ou NaN no caixa', Object.values(s.finance).every((f) => Number.isFinite(f.amount) && f.amount > 0));
ok('15c nenhum lançamento com centavo quebrado', Object.values(s.finance).every((f) => Math.abs(Math.round(f.amount * 100) - f.amount * 100) < 1e-6));
const orphan = Object.values(s.finance).filter((f) => f.apptId && !appts[f.apptId]);
ok('15d nenhum lançamento órfão', !orphan.length, orphan.length);
keys = await audit();
ok('15e conferência final só com pendências esperadas', !keys.includes('diverge') && !keys.includes('orfao') && !keys.includes('sinalsem'), keys);
await page.goto(base + '/index.html#/financeiro?tab=conferencia'); await wait(800);
await page.screenshot({ path: '/tmp/shots/fin-conferencia.png', fullPage: true });

console.log(`\n${pass} ok, ${errors.filter((x) => x.startsWith('FAIL')).length} falha(s)`);
console.log(errors.join('\n') || 'NO ERRORS');
await browser.close();
