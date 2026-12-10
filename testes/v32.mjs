// v3.2: bloqueio de clientes, recorrência, fidelidade, vale-presente, metas, galeria, link do Instagram, notificações, backup.
import { chromium } from '/opt/node22/lib/node_modules/playwright/index.mjs';
const base = 'http://localhost:8099';
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const W = Number(process.env.W || 390);
const ctx = await browser.newContext({ viewport: { width: W, height: W < 640 ? 844 : 800 } });
const errors = []; let pass = 0;
const ok = (name, cond, info) => { console.log(cond ? 'OK  ' : 'FAIL', name, !cond && info !== undefined ? JSON.stringify(info).slice(0, 600) : ''); if (!cond) errors.push('FAIL ' + name); else pass++; };
const watch = (p) => { p.on('pageerror', (e) => errors.push('[pageerror] ' + e.message)); p.on('console', (m) => { if (m.type() === 'error' && !/favicon/.test(m.text())) errors.push('[console] ' + m.text()); }); };
const db = (p) => p.evaluate(() => JSON.parse(localStorage.getItem('jz_demo_db_v4')));
const w = (ms) => new Promise((r) => setTimeout(r, ms));
const only = (process.env.ONLY || '').split(',').filter(Boolean);
const want = (k) => !only.length || only.includes(k);

const page = await ctx.newPage(); watch(page);
await page.goto(base + '/index.html'); await page.evaluate(() => localStorage.clear());
await page.goto(base + '/index.html'); await page.click('[data-demo="july@demo.com"]'); await page.waitForSelector('#view'); await w(1200);
const go = async (r) => { await page.evaluate(() => { document.querySelectorAll('.modal-wrap').forEach((x) => x.remove()); document.body.classList.remove('no-scroll'); }); await page.evaluate((r) => { location.hash = '#/' + r; }, r); await w(500); };
const openClientById = (id) => page.evaluate((id) => { document.querySelectorAll('.modal-wrap').forEach((x) => x.remove()); return import('./assets/js/ficha.js').then((m) => m.openClient(id)); }, id);

// ------------------------------------------------------------------ bloqueio
if (want('bloqueio')) {
  let s = await db(page);
  const blocked = Object.entries(s.clients).find(([, c]) => c.blocked);
  ok('bloqueio: demo já tem uma cliente bloqueada', !!blocked && !!s.blockedPhones?.[blocked[1].phone]);
  // cliente com 3 faltas recebe sugestão
  const cands = Object.entries(s.clients).filter(([, c]) => c.phone && !c.blocked);
  const [cid, cl] = cands[3];
  await page.evaluate(({ cid, cl }) => import('./assets/js/app.js').then((m) => m.S.db.batch([0, 1, 2].map((k) => ({ op: 'set', path: 'appointments', id: `fx${k}`, data: { clientId: cid, clientName: cl.name, clientPhone: cl.phone, professionalId: 'p_bia', professionalName: 'Bia Lima', serviceId: 's1', serviceName: 'Corte feminino', date: `2026-0${k + 3}-10`, start: '10:00', end: '11:00', duration: 60, price: 100, status: 'faltou', origin: 'painel', createdAt: Date.now(), updatedAt: Date.now() + k } })))), { cid, cl });
  await w(400);
  await go('inicio');
  ok('bloqueio: Início avisa clientes com muitas faltas', !!(await page.$('#in-block')));
  await go('clientes?f=bloqueadas');
  const names = await page.$$eval('#view [data-c]', (r) => r.map((x) => x.textContent));
  ok('bloqueio: filtro "Bloqueadas ou a bloquear" mostra as duas', names.some((t) => t.includes(cl.name)) && names.some((t) => t.includes(blocked[1].name)), names.length);
  await openClientById(cid); await page.waitForSelector('#cl-suggest');
  ok('bloqueio: ficha sugere bloquear', (await page.textContent('#cl-suggest')).includes('3 faltas'));
  await page.click('#cl-suggest [data-a="bloquear"]'); await page.waitForSelector('#bk-ok');
  await page.check('input[name=bk][value="Outro motivo"]'); await page.click('#bk-ok'); await w(300);
  ok('bloqueio: "Outro motivo" exige explicação', !!(await page.$('#bk-ok')));
  await page.fill('#bk-o', 'Faltou no casamento'); await page.click('#bk-ok'); await w(700);
  s = await db(page);
  ok('bloqueio: grava na ficha, no histórico e no telefone', s.clients[cid].blocked?.reason === 'Faltou no casamento' && s.clients[cid].blockLog?.length === 1 && !!s.blockedPhones[cl.phone], s.clients[cid].blocked);
  ok('bloqueio: ficha mostra bloqueada', !!(await page.$('#cl-blocked')));
  // página pública
  const pub = await ctx.newPage(); watch(pub);
  await pub.goto(base + '/agendar.html'); await pub.waitForSelector('[data-svc]');
  await pub.click('[data-svc="s1"]'); await pub.click(W < 900 ? '#bar [data-cta]' : '#side [data-cta]');
  await pub.waitForSelector('[data-pro]'); await pub.click('[data-pro="any"]');
  await pub.waitForSelector('[data-t]'); await pub.click('[data-t]'); await pub.click(W < 900 ? '#bar [data-cta]' : '#side [data-cta]'); await pub.waitForSelector('#f');
  const before = Object.keys((await db(pub)).appointments).length;
  await pub.fill('[name=phone]', cl.phone.slice(2)); await w(800);
  ok('bloqueio: agendamento online mostra "fale com o salão"', !!(await pub.$('.blocked-box')) && !!(await pub.$('.blocked-box a.btn-wa')));
  await pub.click('[data-cta2]'); await w(800);
  s = await db(pub);
  ok('bloqueio: não cria o agendamento', Object.keys(s.appointments).length === before, Object.keys(s.appointments).length - before);
  await pub.screenshot({ path: `/tmp/shots/v32-bloqueada-${W}.png` });
  await pub.close();
  // desbloqueio
  await openClientById(cid); await page.waitForSelector('#cl-blocked');
  await page.click('#cl-blocked [data-a="desbloquear"]'); await page.waitForSelector('#ub-ok'); await page.click('#ub-ok'); await w(700);
  s = await db(page);
  ok('bloqueio: desbloqueio registra motivo e libera o telefone', !s.clients[cid].blocked && s.clients[cid].blockLog?.length === 2 && s.clients[cid].blockLog[1].action === 'desbloqueio' && !s.blockedPhones[cl.phone]);
  await page.click('.modal [data-tab="resumo"]').catch(() => {}); await w(200);
  ok('bloqueio: histórico aparece na ficha', /Histórico de bloqueios/.test(await page.textContent('.modal')));
  ok('bloqueio: depois de desbloquear, não sugere de novo com as faltas antigas', !(await page.$('#cl-suggest')));
}

// ------------------------------------------------------------------ recorrente
if (want('recorrente')) {
  const d0 = await page.evaluate(() => { const d = new Date(); d.setDate(d.getDate() + 3); return d.toISOString().slice(0, 10); });
  const add = (d, n) => { const x = new Date(d + 'T12:00:00'); x.setDate(x.getDate() + n); return x.toISOString().slice(0, 10); };
  let s = await db(page);
  const pid = Object.keys(s.professionals || {}).find((k) => s.professionals[k].active !== false) || 'p1';
  await page.evaluate(() => { document.querySelectorAll('.modal-wrap').forEach((x) => x.remove()); });
  // acha um dia útil da profissional e um horário livre
  let day = d0; let start = null;
  for (let i = 0; i < 7 && !start; i++, day = add(day, 1)) {
    await page.evaluate(({ pid, day }) => { document.querySelectorAll('.modal-wrap').forEach((x) => x.remove()); return import('./assets/js/modals.js').then((m) => m.openApptForm({ professionalId: pid, date: day })); }, { pid, day });
    await page.waitForSelector('#af'); await w(300);
    await page.selectOption('#af-svc', { index: 1 }); await w(200);
    const slots = await page.$$eval('#af-slots [data-t]', (b) => b.map((x) => x.dataset.t));
    if (slots.length > 4) start = slots[Math.floor(slots.length / 2)];
    if (start) break;
  }
  ok('recorrente: achou dia com horário', !!start, day);
  // bloqueio na 3ª data para forçar pular
  const skipDate = add(day, 14);
  await page.evaluate(({ pid, skipDate, start }) => import('./assets/js/app.js').then((m) => m.S.db.batch([{ op: 'set', path: 'blocks', id: 'bk_rec', data: { professionalId: pid, date: skipDate, start: '00:00', end: '23:45', reason: 'Curso' } }])), { pid, skipDate, start });
  await w(400);
  await page.fill('#af-name', 'Paula Recorrente Souza'); await page.fill('#af-phone', '48991112233');
  await page.click(`#af-slots [data-t="${start}"]`);
  ok('recorrente: campo Repetir aparece', !!(await page.$('#af-rep')));
  await page.selectOption('#af-rep', '7'); await page.fill('#af-rep-n', '6'); await w(150);
  ok('recorrente: mostra período da série', /6 horários/.test(await page.textContent('#af-rep-info')));
  await page.screenshot({ path: `/tmp/shots/v32-recorrente-${W}.png` });
  await page.click('#af-save'); await page.waitForSelector('.modal [data-ok]', { timeout: 5000 }).catch(() => {});
  const dlg = await page.textContent('.modal-wrap:last-child .modal').catch(() => '');
  ok('recorrente: avisa a data pulada (bloqueio)', /horário bloqueado/.test(dlg), dlg.slice(0, 200));
  const skipped = (dlg.match(/•/g) || []).length;
  await page.click('.modal-wrap:last-child [data-ok]'); await w(900);
  s = await db(page);
  const ser = Object.entries(s.appointments).filter(([, a]) => a.clientName === 'Paula Recorrente Souza').sort((x, y) => x[1].date.localeCompare(y[1].date));
  ok('recorrente: cria os horários menos os pulados', ser.length === 6 - skipped && skipped >= 1, ser.map(([, a]) => a.date));
  ok('recorrente: mesma série, datas semanais, sem a bloqueada', new Set(ser.map(([, a]) => a.seriesId)).size === 1 && !ser.some(([, a]) => a.date === skipDate) && ser.every(([, a]) => (new Date(a.date) - new Date(day)) % (7 * 864e5) === 0));
  ok('recorrente: cada um tem trava de horário', ser.every(([id]) => Object.values(s.publicSlots || {}).some((l) => l.apptId === id)), Object.keys(s).filter((k) => /lock/i.test(k)));
  ok('recorrente: só o 1º manda confirmação (os outros já nascem marcados)', ser.slice(1).every(([, a]) => a.reminders?.confirm && a.reminders.confirm < ser[0][1].reminders.confirm + 1e9) && ser[0][1].seriesIdx === 1);
  // abre o 2º, vê a série e cancela ele e os próximos
  await page.evaluate((id) => { document.querySelectorAll('.modal-wrap').forEach((x) => x.remove()); return import('./assets/js/modals.js').then((m) => m.openAppt(id)); }, ser[1][0]);
  await page.waitForSelector('#ap-series');
  ok('recorrente: detalhes mostram "toda semana · 2 de N"', new RegExp(`toda semana · 2 de ${ser.length}`).test(await page.textContent('#ap-series')), await page.textContent('#ap-series'));
  await page.click('.modal [data-act="cancelar"]'); await page.waitForSelector('#cx-series');
  await page.check('#cx-series'); await page.click('#cx-ok'); await w(900);
  s = await db(page);
  const st = ser.map(([id]) => s.appointments[id].status);
  ok('recorrente: cancela este e os próximos, mantém o 1º', st[0] !== 'cancelado' && st.slice(1).every((x) => x === 'cancelado'), st);
  ok('recorrente: libera as travas dos cancelados', !ser.slice(1).some(([id]) => Object.values(s.publicSlots || {}).some((l) => l.apptId === id)));
}

// ------------------------------------------------------------------ cashback
const mkAppt = (id, cid, cname, price) => page.evaluate(({ id, cid, cname, price }) => import('./assets/js/app.js').then((m) => { const T = new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10); return m.S.db.batch([{ op: 'set', path: 'appointments', id, data: { clientId: cid, clientName: cname, clientPhone: '', professionalId: 'p_bia', professionalName: 'Bia Lima', serviceId: 's1', serviceName: 'Corte feminino', date: T, start: '06:00', end: '07:00', duration: 60, price, status: 'confirmado', origin: 'painel', createdAt: Date.now(), reminders: {} } }]); }), { id, cid, cname, price });
const balOf = (cid) => page.evaluate((cid) => import('./assets/js/loyalty.js').then((m) => m.cashbackOf(cid).balance), cid);
const money = (t) => Number(String(t).replace(/[^\d,]/g, '').replace(',', '.'));
if (want('cashback')) {
  let s = await db(page);
  const byC = {}; for (const e of Object.values(s.loyalty || {})) if (e.kind === 'ganho') byC[e.clientId] = (byC[e.clientId] || 0) + e.amount;
  const cid = Object.keys(byC).sort((a, b) => byC[b] - byC[a])[0];
  const bal = await balOf(cid);
  ok('cashback: demo tem clientes com saldo', bal > 0, bal);
  await openClientById(cid); await page.waitForSelector('#cl-cb');
  ok('cashback: ficha mostra o saldo', money(await page.textContent('#cl-cb .cb-bal')) === bal, await page.textContent('#cl-cb'));
  await page.screenshot({ path: `/tmp/shots/v32-cashback-ficha-${W}.png` });
  await mkAppt('cb1', cid, s.clients[cid].name, 300); await w(300);
  await page.evaluate(() => { document.querySelectorAll('.modal-wrap').forEach((x) => x.remove()); return import('./assets/js/modals.js').then((m) => m.openCheckout('cb1')); });
  await page.waitForSelector('#co-cb');
  const use = Math.min(bal, 300);
  ok('cashback: checkout já oferece usar o saldo', await page.isChecked('#co-cb') && money(await page.textContent('#s-cb')) === use);
  ok('cashback: total desconta o cashback', Math.abs(money(await page.textContent('#co-total')) - (300 - use)) < 0.01, await page.textContent('#co-total'));
  const earn = Math.round((300 - use) * 5) / 100;
  ok('cashback: mostra quanto ela ganha (5% do que pagou)', Math.abs(money(await page.textContent('#s-earn')) - earn) < 0.01, await page.textContent('#s-earn'));
  await w(500); await page.evaluate(() => document.querySelector('#co-cred')?.scrollIntoView({ block: 'center' })); await w(200); await page.screenshot({ path: `/tmp/shots/v32-cashback-checkout-${W}.png` });
  await page.click('#co .pay-line .pm[data-m="pix"]').catch(() => {}); await w(150);
  await page.click('#co-ok'); await w(900);
  s = await db(page);
  const co = s.appointments.cb1.checkout;
  const fin = Object.values(s.finance).filter((f) => f.apptId === 'cb1' && f.type === 'in');
  ok('cashback: grava uso e ganho com ids fixos', s.loyalty.cb_cb1_u?.amount === use && Math.abs(s.loyalty.cb_cb1_g?.amount - earn) < 0.01);
  ok('cashback: financeiro recebe só o que ela pagou', Math.abs(fin.reduce((t, f) => t + f.amount, 0) - (300 - use)) < 0.01, fin);
  ok('cashback: comissão sobre o valor cheio do serviço', Math.abs(co.commissionBase - 300) < 0.01, co.commissionBase);
  ok('cashback: novo saldo = ganho de agora', Math.abs((await balOf(cid)) - earn - (bal - use)) < 0.01);
  ok('cashback: recibo fala do cashback', /Cashback usado/.test(await page.textContent('.receipt')) && /ganhou/.test(await page.textContent('.receipt')));
  const issues = await page.evaluate(() => import('./assets/js/ledger.js').then((m) => m.auditFinance().filter((i) => i.key === 'diverge').flatMap((i) => i.items.map((x) => x.apptId))));
  ok('cashback: conferência do caixa não acusa divergência', !issues.includes('cb1'), [issues, co.credit, co.total, co.deposit, await page.evaluate(() => import('./assets/js/app.js').then((m) => JSON.stringify(m.S.appts.find((x) => x.id === 'cb1')?.checkout)))]);
  // desfazer a finalização devolve tudo
  const ops = await page.evaluate(() => import('./assets/js/app.js').then(async (m) => { const L = await import('./assets/js/ledger.js'); const a = m.S.appts.find((x) => x.id === 'cb1'); const o = await L.reopenOps(a, { by: 'u_july' }); await m.S.db.batch(o); return o.length; }));
  await w(400); s = await db(page);
  ok('cashback: desfazer apaga uso e ganho', !s.loyalty.cb_cb1_u && !s.loyalty.cb_cb1_g && Math.abs((await balOf(cid)) - bal) < 0.01, ops);
  // vencimento
  const exp = await page.evaluate(() => import('./assets/js/loyalty.js').then((m) => m.cashbackOf('x', [{ clientId: 'x', kind: 'ganho', amount: 10, exp: '2020-01-01', at: 1 }, { clientId: 'x', kind: 'ganho', amount: 5, exp: '2999-01-01', at: 2 }, { clientId: 'x', kind: 'uso', amount: 3, date: '2021-01-01', at: 3 }])));
  ok('cashback: saldo vencido não conta e uso consome o lote válido', exp.balance === 2 && exp.expired === 10, exp);
  // desligado: some do checkout
  await page.evaluate(() => import('./assets/js/app.js').then((m) => m.S.db.set('settings', 'salon', { loyalty: { on: false, pct: 5, days: 90, maxPct: 100 } }, { merge: true }))); await w(300);
  await page.evaluate(() => { document.querySelectorAll('.modal-wrap').forEach((x) => x.remove()); return import('./assets/js/modals.js').then((m) => m.openCheckout('cb1')); });
  await page.waitForSelector('#co'); await w(200);
  ok('cashback: desligado não aparece no checkout', !(await page.$('#co-cb')) && !(await page.isVisible('#s-earn-r')), [!!(await page.$('#co-cb')), await page.isVisible('#s-earn-r'), await page.evaluate(() => import('./assets/js/app.js').then((m) => m.S.salon.loyalty))]);
  await page.evaluate(() => import('./assets/js/app.js').then((m) => m.S.db.set('settings', 'salon', { loyalty: { on: true, pct: 5, days: 90, maxPct: 100 } }, { merge: true }))); await w(300);
}

// ------------------------------------------------------------------ vale-presente
if (want('vale')) {
  await go('vales'); await page.waitForSelector('#view .gift-card');
  ok('vale: tela lista o vale ativo do demo', /PRES-ENTE/.test(await page.textContent('#view')));
  await page.click('#view [data-f="aguardando"]'); await w(200);
  ok('vale: pedido do link aparece aguardando', /Dona Célia/.test(await page.textContent('#view')));
  await page.screenshot({ path: `/tmp/shots/v32-vales-${W}.png` });
  // vender no balcão
  await page.click('#gc-new'); await page.waitForSelector('#gcf');
  await page.click('#gcf [data-v="200"]'); await page.fill('#gc-fn', 'Roberto Lima Prado'); await page.fill('#gc-fp', '48991234567'); await page.fill('#gc-tn', 'Camila Prado'); await page.fill('#gc-msg', 'Te amo!');
  await page.click('#gc-ok'); await page.waitForSelector('.gift-big'); await w(300);
  let s = await db(page);
  const sold = Object.entries(s.giftCards).find(([, g]) => g.fromName === 'Roberto Lima Prado');
  ok('vale: venda cria vale ativo de 200 e a receita', sold && sold[1].status === 'ativo' && sold[1].balance === 200 && s.finance[`gc_${sold[0]}`]?.amount === 200 && s.finance[`gc_${sold[0]}`]?.category === 'Vale-presente');
  ok('vale: código de 8 letras/números', /^[A-Z0-9]{8}$/.test(sold?.[0] || ''));
  await page.screenshot({ path: `/tmp/shots/v32-vale-modal-${W}.png` });
  // usar no checkout: R$ 120 de serviço → 120 do vale, saldo 80
  const cid = Object.keys(s.clients)[5];
  await mkAppt('gv1', cid, s.clients[cid].name, 120); await w(300);
  await page.evaluate(() => { document.querySelectorAll('.modal-wrap').forEach((x) => x.remove()); return import('./assets/js/modals.js').then((m) => m.openCheckout('gv1')); });
  await page.waitForSelector('#co-gift');
  if (await page.$('#co-cb')) await page.uncheck('#co-cb');
  await page.fill('#co-gift', 'MAE2026X'); await page.click('#co-gift-ok'); await w(300);
  ok('vale: vale aguardando Pix não pode ser usado', /aguardando/.test(await page.textContent('#co-gift-info')));
  await page.fill('#co-gift', 'XXXX-YYYY'); await page.click('#co-gift-ok'); await w(300);
  ok('vale: código errado avisa', /não encontrado/.test(await page.textContent('#co-gift-info')));
  await page.fill('#co-gift', sold[0].slice(0, 4).toLowerCase() + '-' + sold[0].slice(4)); await page.click('#co-gift-ok'); await w(300);
  ok('vale: aceita código com traço e minúsculas', /saldo R\$\s?200/.test(await page.textContent('#co-gift-info')), await page.textContent('#co-gift-info'));
  ok('vale: total fica zero', money(await page.textContent('#co-total')) === 0 && await page.isHidden('#co-pay-sec'));
  await page.screenshot({ path: `/tmp/shots/v32-vale-checkout-${W}.png` });
  await page.click('#co-ok'); await w(900);
  s = await db(page);
  ok('vale: saldo do vale cai para 80 e registra o uso', s.giftCards[sold[0]].balance === 80 && s.giftUses.gu_gv1?.amount === 120);
  ok('vale: nenhum lançamento novo de receita (já entrou na venda)', !Object.values(s.finance).some((f) => f.apptId === 'gv1' && f.type === 'in'));
  const issues = await page.evaluate(() => import('./assets/js/ledger.js').then((m) => m.auditFinance().filter((i) => i.key === 'diverge').flatMap((i) => i.items.map((x) => x.apptId))));
  ok('vale: conferência não acusa divergência', !issues.includes('gv1'), issues);
  // confirmar o Pix do pedido do link
  await go('vales'); await page.click('#view [data-f="aguardando"]'); await w(200);
  await page.click('#view [data-pay="MAE2026X"]'); await page.waitForSelector('#gp-ok'); await page.click('#gp-ok'); await w(800);
  s = await db(page);
  ok('vale: confirmar Pix ativa o vale, lança a receita e manda no WhatsApp', s.giftCards.MAE2026X.status === 'ativo' && s.finance.gc_MAE2026X?.amount === 100 && !!s.messages?.gc_MAE2026X);
  // página pública: comprar
  const pub = await ctx.newPage(); watch(pub);
  await pub.goto(base + '/agendar.html'); await pub.waitForSelector('#gift-go');
  await pub.click('#gift-go'); await pub.waitForSelector('#gf');
  await pub.click('#gv [data-v="outro"]'); await pub.fill('#gf [name=value]', '20'); await pub.fill('#gf [name=name]', 'Helena Duarte Costa'); await pub.fill('#gf [name=phone]', '48988887777');
  await pub.click('#ggo'); await w(300);
  ok('vale (link): valor abaixo do mínimo é recusado', /entre/.test(await pub.textContent('#err')));
  await pub.fill('#gf [name=value]', '80'); await pub.fill('#gf [name=to]', 'Mãe'); await pub.fill('#gf [name=msg]', 'Feliz dia!');
  await pub.click('#ggo'); await pub.waitForSelector('.gift-big'); await w(400);
  ok('vale (link): mostra o vale, o Pix e o botão do comprovante', !!(await pub.$('#pix-box .qr')) && !!(await pub.$('a.btn-wa')) && /aguardando|Aguardando/.test(await pub.textContent('#stage')));
  const code = (await pub.evaluate(() => location.hash)).replace('#vale=', '');
  s = await db(pub);
  ok('vale (link): grava como aguardando com o valor certo', s.giftCards[code]?.status === 'aguardando' && s.giftCards[code].value === 80 && s.giftCards[code].message === 'Feliz dia!');
  await pub.screenshot({ path: `/tmp/shots/v32-vale-pix-${W}.png`, fullPage: true });
  await pub.goto(base + '/agendar.html#vale=PRESENTE'); await pub.waitForSelector('.gift-big'); await w(300);
  ok('vale (link): link do vale mostra pronto para usar', /Pronto para usar/.test(await pub.textContent('#stage')));
  await pub.close();
}

// ------------------------------------------------------------------ metas
if (want('metas')) {
  await go('inicio'); await page.waitForSelector('#in-goals');
  const rows = await page.$$eval('#in-goals .goal-row', (r) => r.length);
  ok('metas: Início mostra metas do salão e de cada profissional', rows >= 4, rows);
  await page.evaluate(() => document.querySelector('#in-goals').scrollIntoView({ block: 'center' })); await w(900);
  await page.screenshot({ path: `/tmp/shots/v32-metas-${W}.png` });
  await page.click('#goals-edit'); await page.waitForSelector('#gl');
  await page.fill('#gl [name=p_p_bia]', '100'); await page.fill('#gl [name=salon]', '50000'); await page.click('#gl-ok'); await w(600);
  const s = await db(page); const key = Object.keys(s.goals).sort().pop();
  ok('metas: salva a meta editada', s.goals[key].pros.p_bia === 100 && s.goals[key].salon === 50000);
  ok('metas: meta batida aparece comemorada', /Meta batida/.test(await page.textContent('#in-goals')));
  // profissional vê só a dela
  const ctx2 = await browser.newContext({ viewport: { width: W, height: W < 640 ? 844 : 800 } });
  const p2 = await ctx2.newPage(); watch(p2);
  await p2.goto(base + '/index.html'); await p2.evaluate((d) => localStorage.setItem('jz_demo_db_v4', d), JSON.stringify(s));
  await p2.goto(base + '/index.html'); await p2.click('[data-demo="ana@demo.com"]'); await p2.waitForSelector('#view'); await w(1200);
  const t2 = await p2.textContent('#in-goals').catch(() => '');
  ok('metas: profissional vê só a própria meta, sem editar', /Minha meta/.test(t2) && !(await p2.$('#goals-edit')) && (await p2.$$eval('#in-goals .goal-row', (r) => r.length)) === 1, t2.slice(0, 200));
  await ctx2.close();
  // primeiros passos no Início
  await go('inicio');
  const su = await page.$('#in-setup');
  if (su) {
    ok('primeiros passos: cartão mostra progresso', /Primeiros passos · \d+ de \d+/.test(await su.textContent()));
    await page.click('#su-hide'); await w(500);
    ok('primeiros passos: Ocultar esconde o cartão', !(await page.$('#in-setup')));
  } else ok('primeiros passos: tudo feito no demo (cartão oculto)', true);
  await go('inicio?goals=1'); await w(500);
  ok('metas: link ?goals=1 abre a janela de metas', !!(await page.$('#gl')));
}

// ------------------------------------------------------------------ galeria + links
if (want('galeria')) {
  await go('equipe'); await page.waitForSelector('[data-gal="p_july"]');
  await page.click('[data-gal="p_july"]'); await page.waitForSelector('.gal-grid'); await w(300);
  const n0 = await page.$$eval('.gal-grid .gal-item', (x) => x.length);
  ok('galeria: Equipe abre os trabalhos da July', n0 === 3, n0);
  // envia uma foto (gera PNG no navegador)
  const png = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 1200; c.height = 900; const x = c.getContext('2d'); x.fillStyle = '#c2557a'; x.fillRect(0, 0, 1200, 900); return c.toDataURL('image/png').split(',')[1]; });
  page.once('filechooser', () => {});
  await page.setInputFiles('#gal-add', { name: 'foto.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
  await page.waitForSelector('#gal-cap'); await page.fill('#gal-cap', 'Ruivo acobreado'); await page.click('.modal-wrap:last-child [data-ok]');
  await page.waitForFunction((n) => document.querySelectorAll('.gal-grid .gal-item').length === n + 1, n0, { timeout: 8000 }).catch(() => {});
  let s = await db(page);
  const mine = Object.entries(s.gallery).filter(([, g]) => g.caption === 'Ruivo acobreado');
  ok('galeria: foto vira miniatura + foto grande separadas', mine.length === 1 && mine[0][1].thumb.length < 60000 && !!s.galleryFull[mine[0][0]]?.data);
  await page.click('.gal-grid .gal-item'); await page.waitForSelector('.lb img'); await w(300);
  ok('galeria: abre a foto em tela cheia', !!(await page.$('.lb img')));
  await page.keyboard.press('Escape'); await w(200);
  ok('galeria: Esc fecha', !(await page.$('.lb')));
  await page.click(`[data-rm="${mine[0][0]}"]`); await page.click('.modal-wrap:last-child [data-ok]'); await w(600);
  s = await db(page);
  ok('galeria: remover apaga as duas partes', !s.gallery[mine[0][0]] && !s.galleryFull[mine[0][0]]);
  // página pública
  const pub = await ctx.newPage(); watch(pub);
  await pub.goto(base + '/agendar.html'); await pub.waitForSelector('.gal-strip');
  ok('galeria (link): "Nossos trabalhos" na página de agendamento', (await pub.$$eval('.gal-th', (x) => x.length)) >= 8);
  await pub.click('.gal-th'); await pub.waitForSelector('.lb img'); await w(400);
  ok('galeria (link): foto grande carrega', (await pub.getAttribute('.lb img', 'src')).length > 2000);
  await pub.screenshot({ path: `/tmp/shots/v32-galeria-lb-${W}.png` });
  await pub.click('.lb-x'); await pub.evaluate(() => document.querySelector('.gal-strip').scrollIntoView({ block: 'center' })); await w(300);
  await pub.screenshot({ path: `/tmp/shots/v32-galeria-${W}.png` });
  // links prontos
  await pub.goto(base + '/agendar.html?demo=1&p=p_ana'); await pub.waitForSelector('.link-pro');
  const svcN = await pub.$$eval('[data-svc]', (x) => x.length);
  ok('link da profissional: abre "Agendando com Ana" e só os serviços dela', /Ana/.test(await pub.textContent('.link-pro')) && svcN > 0 && svcN < 10, svcN);
  await pub.click('[data-svc]'); await pub.click(W < 900 ? '#bar [data-cta]' : '#side [data-cta]'); await w(400);
  ok('link da profissional: pula a escolha de profissional', !!(await pub.$('#days')), await pub.textContent('#stage').then((t) => t.slice(0, 80)));
  await pub.goto(base + '/agendar.html?demo=1&s=s1&p=p_bia'); await pub.waitForSelector('#days');
  ok('link do serviço + profissional: abre direto nos horários', /Bia/.test(await pub.textContent('#stage')));
  await pub.close();
  await go('config?tab=online'); await page.waitForSelector('#cfg-links');
  ok('links: Configurações mostra links prontos e QR', (await page.$$eval('#cfg-links [data-copy]', (x) => x.length)) >= 5 && !!(await page.$('#lnk-qr svg')));
}

// ------------------------------------------------------------------ unidades
if (want('unidades')) {
  await page.evaluate(() => import('./assets/js/app.js').then((m) => m.S.db.batch([
    { op: 'set', path: 'settings', id: 'salon', data: { units: [{ id: 'un_c', name: 'Centro', address: 'Rua das Flores, 123', phone: '', active: true }, { id: 'un_p', name: 'Praia', address: 'Av. Beira-Mar, 900', phone: '', active: true }] }, merge: true },
    { op: 'update', path: 'professionals', id: 'p_july', data: { unitId: 'un_c' } }, { op: 'update', path: 'professionals', id: 'p_bia', data: { unitId: 'un_c' } },
    { op: 'update', path: 'professionals', id: 'p_ana', data: { unitId: 'un_p' } }, { op: 'update', path: 'professionals', id: 'p_carla', data: { unitId: 'un_p' } },
  ])));
  await w(400);
  await go('config?tab=unidades'); await page.waitForSelector('#un-box');
  ok('unidades: tela lista as 2 unidades', (await page.$$eval('#un-box .un-row', (x) => x.length)) === 2);
  await page.click('#un-add'); await w(400);
  await page.click('#un-save'); await w(300);
  ok('unidades: não salva unidade sem nome', ((await db(page)).settings.salon.units || []).length === 3 && /nome/.test(await page.textContent('#toasts').catch(() => '')));
  await page.locator('#un-box .un-row [data-unrm]').last().click(); await w(300); await page.click('.modal [data-ok]'); await w(500);
  ok('unidades: remove a vazia', (await db(page)).settings.salon.units.length === 2);
  await page.locator('#un-box .un-row [data-unrm]').first().click(); await w(300);
  ok('unidades: não remove unidade com profissionais', (await db(page)).settings.salon.units.length === 2);
  await go('agenda'); await page.waitForSelector('.unit-chips');
  await page.click('[data-unit="un_p"]'); await w(300);
  const names = await page.$$eval('.pro-filter .pro-chip', (x) => x.map((e) => e.textContent.trim()));
  ok('unidades: agenda filtra as profissionais da unidade', names.length === 2 && names.some((n) => /Ana/.test(n)) && !names.some((n) => /July/.test(n)), names);
  await page.click('[data-unit=""]'); await w(200);
  await go('equipe'); await page.click('[data-edit="p_ana"]'); await page.waitForSelector('[name=unitId]');
  ok('unidades: ficha da profissional tem a unidade', (await page.inputValue('[name=unitId]')) === 'un_p');
  const pub = await ctx.newPage(); watch(pub);
  await pub.goto(base + '/agendar.html'); await pub.waitForSelector('.unit-opt');
  ok('unidades (link): pergunta a unidade primeiro', (await pub.$$eval('.unit-opt', (x) => x.length)) === 2);
  await pub.click('[data-unit="un_p"]'); await pub.waitForSelector('[data-svc]');
  const svcs = await pub.$$eval('[data-svc]', (x) => x.map((e) => e.querySelector('b').textContent));
  ok('unidades (link): só serviços de quem atende na unidade', svcs.some((n) => /Manicure/.test(n)) && !svcs.some((n) => /Mechas/.test(n)), svcs);
  await pub.screenshot({ path: `/tmp/shots/v32-unidade-${W}.png` });
  await pub.goto(base + '/agendar.html?demo=1&p=p_july'); await pub.waitForSelector('[data-svc]');
  ok('unidades (link): link da profissional já entra na unidade dela', /Centro/.test(await pub.textContent('#stage')));
  await pub.close();
  await page.evaluate(() => import('./assets/js/app.js').then((m) => m.S.db.set('settings', 'salon', { units: [] }, { merge: true })));
}

await browser.close();
console.log(errors.length ? `\n${errors.length} problema(s):\n${errors.join('\n')}` : `\nTUDO OK (${pass})`);
process.exit(errors.length ? 1 : 0);
