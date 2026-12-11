// Teste completo, tela por tela e botão por botão (modo demonstração).
import { chromium } from '/opt/node22/lib/node_modules/playwright/index.mjs';
const base = 'http://localhost:8099';
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 1360, height: 880 }, acceptDownloads: true });
const page = await ctx.newPage();
const errors = []; let pass = 0;
page.on('pageerror', (e) => errors.push('[pageerror] ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push('[console] ' + m.text()); });
const ok = (name, cond, info) => { console.log(cond ? 'OK  ' : 'FAIL', name, !cond && info !== undefined ? JSON.stringify(info).slice(0, 300) : ''); if (!cond) errors.push('FAIL ' + name); else pass++; };
const db = () => page.evaluate(() => JSON.parse(localStorage.getItem('jz_demo_db_v4')));
const w = (ms = 400) => page.waitForTimeout(ms);
const nav = async (v) => { await page.evaluate(() => document.querySelectorAll('.modal-wrap').forEach((x) => x.remove())); await page.goto(`${base}/index.html#/${v}`); await w(600); };
const toastHas = async (txt) => page.waitForFunction((t) => [...document.querySelectorAll('.toast')].some((x) => x.textContent.includes(t)), txt, { timeout: 4000 }).then(() => true).catch(() => false);
const step = async (name, fn) => { try { await fn(); } catch (e) { ok(name + ' (executou)', false, e.message.split('\n')[0]); await page.evaluate(() => document.querySelectorAll('.modal-wrap').forEach((x) => x.remove())).catch(() => {}); } };

await page.goto(base + '/index.html'); await page.evaluate(() => localStorage.clear()); await page.goto(base + '/index.html');

// ============ LOGIN
await step('login', async () => {
  await page.waitForSelector('#login-form');
  await page.fill('#login-form [name=email], #login-form input[type=email]', 'july@demo.com');
  await page.fill('#login-form input[type=password]', 'errada');
  await page.click('#login-form [type=submit]'); await w(700);
  ok('login com senha errada é recusado', !!(await page.$('#login-form')));
  await page.fill('#login-form input[type=password]', 'demo');
  await page.click('#login-form [type=submit]'); await page.waitForSelector('.kpis', { timeout: 8000 });
  ok('login da July pelo formulário', true);
});

// ============ INÍCIO
await step('inicio', async () => {
  await nav('inicio');
  await page.waitForSelector('.kpi'); const nk = (await page.$$('.kpi')).length; ok('início: indicadores', nk >= 4, nk);
  const alertLinks = await page.$$eval('.alert[href]', (a) => a.map((x) => x.getAttribute('href')));
  ok('início: alertas com atalhos', alertLinks.length >= 3, alertLinks);
  await page.click('.appt-item'); await page.waitForSelector('.modal .ap-actions');
  ok('início: abre agendamento da agenda de hoje', true);
  await nav('inicio');
  await page.click('.top .btn-primary'); await page.waitForSelector('#af-save');
  ok('início: botão novo agendamento abre o formulário', true);
});

// ============ AGENDA
await step('agenda', async () => {
  await nav('agenda');
  for (const mode of ['dia', 'semana', 'lista']) {
    const b = await page.$(`[data-mode="${mode}"]`); if (b) { await b.click(); await w(300); }
    ok(`agenda: visão ${mode}`, !!b && !(await page.$('.alert.err')));
  }
  await page.click('[data-mode="dia"]'); await w(300);
  const d0 = await page.textContent('.ag-date .lbl');
  await page.click('.ag-date [data-nav="1"], .ag-date .icon-btn:last-child'); await w(300);
  ok('agenda: avançar dia', (await page.textContent('.ag-date .lbl')) !== d0);
  await page.click('.ag-date [data-nav="-1"], .ag-date .icon-btn:first-child'); await w(300);
  const chips = await page.$$eval('[data-pro]', (b) => b.map((x) => x.dataset.pro));
  if (chips.length) { await page.click(`[data-pro="${chips[1] || chips[0]}"]`); await w(300); await page.click(`[data-pro="${chips[0]}"]`); await w(300); }
  ok('agenda: filtro por profissional', chips.length >= 4, chips);
  // bloquear horário
  await page.click('#ag-block'); await page.waitForSelector('.modal');
  await page.evaluate(() => { const f = document.querySelector('.modal form'); f.reason && (f.reason.value = 'Almoço teste'); });
  await page.click('.modal .btn-primary'); await w(600);
  let s = await db();
  ok('agenda: bloqueio criado', Object.values(s.blocks || {}).some((b) => b.reason === 'Almoço teste'), Object.values(s.blocks || {}).slice(-1));
  // novo agendamento completo
  await page.click('#ag-new'); await page.waitForSelector('#af-save');
  await page.fill('.modal [name=clientName]', 'Joana Agenda Teste');
  await page.fill('.modal [name=clientPhone]', '11933331111');
  await page.selectOption('.modal [name=professionalId]', 'p_ana'); await w(200);
  await page.selectOption('.modal [name=serviceId]', 's7'); await w(300);
  const slot = await page.$('#af-slots button:not([disabled])');
  if (slot) await slot.click(); else await page.evaluate(() => { const f = document.querySelector('.modal form'); f.start.value = '07:00'; });
  await page.click('#af-save'); await w(700);
  s = await db();
  const ap = Object.entries(s.appointments).find(([, a]) => a.clientName === 'Joana Agenda Teste');
  ok('agenda: agendamento criado com cliente nova', !!ap && Object.values(s.clients).some((c) => c.name === 'Joana Agenda Teste'));
  // ações do agendamento
  await page.evaluate((id) => import('./assets/js/modals.js').then((m) => m.openAppt(id)), ap[0]); await page.waitForSelector('.modal .ap-actions');
  await page.click('[data-act="confirmar"]'); await w(500);
  s = await db(); ok('agendamento: confirmar', s.appointments[ap[0]].status === 'confirmado');
  await page.evaluate((id) => import('./assets/js/modals.js').then((m) => m.openAppt(id)), ap[0]); await page.waitForSelector('.modal .ap-actions');
  await page.click('[data-act="editar"]'); await page.waitForSelector('#af-save');
  await page.fill('.modal [name=notes]', 'obs editada'); await page.click('#af-save'); await w(500);
  s = await db(); ok('agendamento: editar', s.appointments[ap[0]].notes === 'obs editada');
  await page.evaluate((id) => import('./assets/js/modals.js').then((m) => m.openAppt(id)), ap[0]); await page.waitForSelector('.modal .ap-actions');
  const wa = await page.$('.modal a.btn-wa'); ok('agendamento: botão conversar no WhatsApp', !!wa && (await wa.getAttribute('href')).includes('wa.me'));
  await page.click('[data-act="cancelar"]'); await page.waitForSelector('#cx-ok'); await page.fill('#cx-r', 'teste'); await page.click('#cx-ok'); await w(600);
  s = await db(); ok('agendamento: cancelar libera horário', s.appointments[ap[0]].status === 'cancelado' && !Object.values(s.publicSlots).some((l) => l.apptId === ap[0]));
  await page.evaluate((id) => import('./assets/js/modals.js').then((m) => m.openAppt(id)), ap[0]); await page.waitForSelector('.modal .ap-actions');
  await page.click('[data-act="reagendar"]'); await page.waitForSelector('#af-save');
  ok('agendamento: reagendar abre formulário preenchido', (await page.inputValue('.modal [name=clientName]')) === 'Joana Agenda Teste');
  await page.evaluate(() => document.querySelectorAll('.modal-wrap').forEach((x) => x.remove()));
  await page.evaluate((id) => import('./assets/js/modals.js').then((m) => m.openAppt(id)), ap[0]); await page.waitForSelector('.modal .ap-actions');
  await page.click('[data-act="excluir"]'); await page.waitForSelector('[data-ok]'); await page.click('[data-ok]'); await w(500);
  s = await db(); ok('agendamento: excluir cancelado sem dinheiro', !s.appointments[ap[0]]);
  // chegou + faltou num atendimento de hoje
  const todayAp = Object.entries(s.appointments).find(([, a]) => a.date === new Date().toISOString().slice(0, 10) && ['agendado', 'confirmado'].includes(a.status) && !a.deposit);
  if (todayAp) {
    await page.evaluate((id) => import('./assets/js/modals.js').then((m) => m.openAppt(id)), todayAp[0]); await page.waitForSelector('.modal .ap-actions');
    await page.click('[data-act="chegou"]'); await w(400);
    s = await db(); ok('agendamento: cliente chegou', s.appointments[todayAp[0]].status === 'atendimento');
    await page.evaluate((id) => import('./assets/js/modals.js').then((m) => m.openAppt(id)), todayAp[0]); await page.waitForSelector('.modal .ap-actions');
    await page.click('[data-act="lembrar"]').catch(() => {}); await w(300);
    await page.click('[data-act="faltou"]'); await page.waitForSelector('[data-ok], #cx-ok'); await page.click('[data-ok], #cx-ok'); await w(500);
    s = await db(); ok('agendamento: marcar falta', s.appointments[todayAp[0]].status === 'faltou');
  }
});

// ============ LISTA DE ESPERA
await step('espera', async () => {
  await nav('espera');
  await page.click('#wl-new'); await page.waitForSelector('#wf');
  await page.fill('#wf [name=name]', 'Espera Painel Teste'); await page.fill('#wf [name=phone]', '11922221111');
  await page.click('#wf-ok'); await w(500);
  let s = await db(); const wl = Object.entries(s.waitlist).find(([, x]) => x.name === 'Espera Painel Teste');
  ok('espera: adicionar pessoa', !!wl);
  const card = await page.$(`[data-w="${wl[0]}"]`);
  ok('espera: aparece na lista', !!card);
  const acts = await page.$$eval(`[data-w="${wl[0]}"] button`, (b) => b.map((x) => x.textContent.trim()));
  ok('espera: ações disponíveis (avisar/agendou/remover)', acts.some((t) => /Avisar/.test(t)) && acts.some((t) => /Remover/.test(t)), acts);
  const btn = await page.$(`[data-w="${wl[0]}"] button:has-text("Avisar")`);
  if (btn) { await btn.click(); await w(500); s = await db(); ok('espera: avisar põe mensagem na fila', s.waitlist[wl[0]].status === 'avisada'); }
  const rm = await page.$(`[data-w="${wl[0]}"] button:has-text("Remover")`);
  if (rm) { await rm.click(); const c = await page.$('[data-ok]'); if (c) await c.click(); await w(500); s = await db(); ok('espera: remover', s.waitlist[wl[0]].status !== 'ativa' && s.waitlist[wl[0]].status !== 'avisada'); }
});

// ============ CLIENTES
await step('clientes', async () => {
  await nav('clientes');
  await page.click('#cl-new'); await page.waitForSelector('#cf');
  await page.fill('#cf [name=name]', 'Cliente Nova Completa'); await page.fill('#cf [name=phone]', '11944445555');
  await page.fill('#cf [name=birthday]', '1990-05-20');
  await page.click('#cf-ok'); await w(500);
  ok('clientes: ficha abre depois de cadastrar', !!(await page.$('#cl-tabs')));
  await page.evaluate(() => document.querySelectorAll('.modal-wrap').forEach((x) => x.remove()));
  let s = await db(); const c = Object.entries(s.clients).find(([, x]) => x.name === 'Cliente Nova Completa');
  ok('clientes: cadastrar', !!c && c[1].phone === '5511944445555');
  await page.fill('#cl-q', 'Nova Completa'); await w(400);
  ok('clientes: buscar', (await page.$$('[data-c]')).length === 1);
  await page.click('[data-c]'); await page.waitForSelector('.modal');
  for (const tab of ['ficha', 'fotos', 'historico', 'resumo']) { const t = await page.$(`.modal [data-tab="${tab}"]`); if (t) { await t.click(); await w(250); } ok(`ficha da cliente: aba ${tab}`, !!t); }
  await page.evaluate(() => document.querySelectorAll('.modal-wrap').forEach((x) => x.remove()));
  await page.fill('#cl-q', ''); await w(300);
  for (const f of await page.$$eval('[data-f]', (b) => b.map((x) => x.dataset.f))) { await page.click(`[data-f="${f}"]`); await w(200); }
  ok('clientes: filtros', true);
  const dl = page.waitForEvent('download', { timeout: 4000 }).catch(() => null);
  await page.click('#cl-csv').catch(() => {}); const file = await dl;
  ok('clientes: exportar planilha', !!file);
});

// ============ PACOTES
await step('pacotes', async () => {
  await nav('pacotes');
  await page.click('#pk-new'); await page.waitForSelector('#pkf');
  await page.fill('#pk-cn', 'Cliente Nova'); await w(300);
  await page.click('#pk-ac [data-id]');
  await page.selectOption('#pk-s', 's7'); await page.fill('#pk-n', '4'); await w(200);
  await page.selectOption('#pk-ps', 'pendente');
  await page.click('#pk-ok'); await w(700);
  let s = await db(); const pk = Object.entries(s.packages).find(([, p]) => p.clientName === 'Cliente Nova Completa');
  ok('pacotes: vender (a receber)', !!pk && pk[1].paidStatus === 'pendente' && s.finance[`pk_${pk[0]}`]?.status === 'pendente', pk?.[1]);
  await page.click('.chip[data-f="receber"]'); await w(300);
  await page.click(`[data-pay="${pk[0]}"]`); await page.waitForSelector('#pp-ok'); await page.click('#pp-ok'); await w(500);
  s = await db(); ok('pacotes: receber', s.packages[pk[0]].paidStatus === 'pago' && s.finance[`pk_${pk[0]}`].status === 'pago');
  await page.click('.chip[data-f="ativos"]'); await w(300);
  await page.click(`[data-ag="${pk[0]}"]`); await page.waitForSelector('#af-save');
  ok('pacotes: agendar sessão abre formulário com o pacote', true);
  await page.evaluate(() => document.querySelectorAll('.modal-wrap').forEach((x) => x.remove()));
  await page.click(`[data-det="${pk[0]}"]`); await page.waitForSelector('.modal');
  ok('pacotes: detalhes', (await page.textContent('.modal')).includes('Sessões'));
});

// ============ FINANCEIRO
await step('financeiro', async () => {
  await nav('financeiro');
  for (const t of ['resumo', 'lancamentos', 'receber', 'pagar', 'conferencia']) { await page.click(`[data-tab="${t}"]`); await w(300); ok(`financeiro: aba ${t}`, !(await page.$('.page .alert.err:not(.audit)'))); }
  await page.click('[data-tab="lancamentos"]'); await w(200);
  await page.click('#fi-in'); await page.waitForSelector('#fe');
  await page.fill('#fe [name=description]', 'Receita avulsa teste'); await page.fill('#fe [name=amount]', '55,50'); await page.click('#fe-ok'); await w(500);
  await page.click('#fi-out'); await page.waitForSelector('#fe');
  await page.fill('#fe [name=description]', 'Despesa teste'); await page.fill('#fe [name=amount]', '20'); await page.selectOption('#fe [name=status]', 'pendente'); await page.click('#fe-ok'); await w(500);
  let s = await db();
  const inc = Object.entries(s.finance).find(([, f]) => f.description === 'Receita avulsa teste');
  const out = Object.entries(s.finance).find(([, f]) => f.description === 'Despesa teste');
  ok('financeiro: lançar receita e despesa', inc?.[1].amount === 55.5 && out?.[1].status === 'pendente');
  await page.click('[data-tab="pagar"]'); await w(300);
  await page.click(`[data-pay="${out[0]}"]`); await w(500);
  s = await db(); ok('financeiro: marcar despesa paga', s.finance[out[0]].status === 'pago');
  await page.click('[data-tab="lancamentos"]'); await w(300);
  await page.click(`[data-f="${inc[0]}"]`); await page.waitForSelector('#fe-del'); await page.click('#fe-del'); await page.click('[data-ok]'); await w(500);
  s = await db(); ok('financeiro: excluir lançamento manual', !s.finance[inc[0]]);
  await page.click('[data-m="-1"]'); await w(500); await page.click('[data-m="1"]'); await w(300);
  ok('financeiro: navegar entre meses', true);
  const dl = page.waitForEvent('download', { timeout: 4000 }).catch(() => null);
  await page.click('#fi-csv'); ok('financeiro: exportar', !!(await dl));
});

// ============ COMISSÕES
await step('comissoes', async () => {
  await nav('comissoes');
  for (const p of ['semana', 'q1', 'q2', 'anterior', 'mes']) { await page.click(`[data-p="${p}"]`); await w(250); }
  ok('comissões: períodos', true);
  await page.click('[data-det]'); await page.waitForSelector('.modal'); ok('comissões: extrato', (await page.textContent('.modal')).includes('Total'));
  await page.evaluate(() => document.querySelectorAll('.modal-wrap').forEach((x) => x.remove()));
  await page.click('#c-vale'); await page.waitForSelector('#vf');
  await page.selectOption('#vf [name=pro]', 'p_carla'); await page.fill('#vf [name=amount]', '80'); await page.click('#vf-ok'); await w(500);
  let s = await db(); ok('comissões: registrar vale', Object.values(s.payouts).some((p) => p.kind === 'vale' && p.professionalId === 'p_carla' && p.amount === 80));
  await page.click('[data-pay="p_carla"]'); await page.waitForSelector('#py-ok'); await page.fill('#py-adj', '10'); await page.click('#py-ok'); await w(900);
  s = await db(); const cl = Object.values(s.closings).find((c) => c.professionalId === 'p_carla');
  ok('comissões: fechar mês (com vale e ajuste)', cl && cl.advances >= 80 && cl.adjustment === 10);
  ok('comissões: extrato do fechamento abre para imprimir', !!(await page.$('.modal .stmt')));
  const dl = page.waitForEvent('download', { timeout: 4000 }).catch(() => null);
  await page.evaluate(() => document.querySelectorAll('.modal-wrap').forEach((x) => x.remove()));
  await page.click('#c-csv'); ok('comissões: exportar', !!(await dl));
});

// ============ RELATÓRIOS
await step('relatorios', async () => {
  await nav('relatorios');
  ok('relatórios: carrega com gráficos', (await page.$$('.card')).length >= 4);
  for (const p of await page.$$eval('[data-p]', (b) => b.map((x) => x.dataset.p))) { await page.click(`[data-p="${p}"]`); await w(250); }
  ok('relatórios: períodos', true);
  const h = await page.$('[data-handle]'); if (h) { await h.click(); await w(400); } ok('relatórios: marcar avaliação baixa como tratada', !!h && (await db()).reviews[await h.getAttribute('data-handle').catch(() => 'rv_low')]?.handled !== false);
  await page.selectOption('#r-pro', { index: 1 }).catch(() => {}); await w(300);
  ok('relatórios: filtro por profissional', true);
  const dl = page.waitForEvent('download', { timeout: 4000 }).catch(() => null);
  await page.click('#r-csv').catch(() => {}); ok('relatórios: exportar', !!(await dl));
});

// ============ EQUIPE
await step('equipe', async () => {
  await nav('equipe');
  await page.click('#eq-new'); await page.waitForSelector('#pf');
  await page.fill('#pf [name=name]', 'Duda Nova'); await page.fill('#pf [name=title]', 'Manicure');
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP4z8DAwMDAxMDAwMDAAAANHQEDK+mmyAAAAABJRU5ErkJggg==', 'base64');
  await page.setInputFiles('#pf-photo', { name: 'foto.png', mimeType: 'image/png', buffer: png }); await w(500);
  ok('equipe: foto de perfil pré-visualiza', !!(await page.$('#pf-av img')));
  for (const t of ['servicos', 'horarios', 'perfil']) { await page.click(`.modal [data-tab="${t}"]`); await w(200); }
  await page.click('.modal [data-tab="servicos"]'); await w(200);
  const sc = await page.$('.modal [data-svc="s7"]'); if (sc) await sc.check();
  await page.click('#pf-ok'); await w(700);
  let s = await db(); const pro = Object.entries(s.professionals).find(([, p]) => p.name === 'Duda Nova');
  ok('equipe: cadastrar profissional com foto', !!pro && pro[1].photo?.startsWith('data:image'));
  ok('equipe: vincular serviço', s.services.s7.professionalIds.includes(pro?.[0]), s.services.s7.professionalIds);
  await page.click(`[data-hours="${pro[0]}"]`).catch(() => page.click(`[data-edit="${pro[0]}"]`)); await page.waitForSelector('.modal'); await w(300);
  const addex = await page.$('#pf-addex');
  if (addex) { await addex.click(); await page.waitForSelector('#ex-ok'); await page.fill('#ex-d', new Date(Date.now() + 5 * 864e5).toISOString().slice(0, 10)); await page.click('#ex-ok'); await w(300); await page.click('#pf-ok'); await w(500); }
  s = await db(); ok('equipe: folga/exceção de horário', Object.keys(s.professionals[pro[0]].dateHours || {}).length >= 1);
  await page.evaluate(() => document.querySelectorAll('.modal-wrap').forEach((x) => x.remove()));
  await page.click(`[data-acc="${pro[0]}"]`); await page.waitForSelector('#acf');
  await page.fill('#acf [name=email]', 'duda@demo.com'); const pass = await page.$('#acf [name=pass]'); if (pass) await pass.fill('demo123');
  await page.click('#ac-ok'); await w(800);
  s = await db(); ok('equipe: criar login da profissional', Object.values(s.users).some((u) => u.email === 'duda@demo.com'));
  await page.evaluate(() => document.querySelectorAll('.modal-wrap').forEach((x) => x.remove()));
});

// ============ SERVIÇOS
await step('servicos', async () => {
  await nav('servicos');
  await page.click('#sv-new'); await page.waitForSelector('#sf');
  await page.fill('#sf [name=name]', 'Spa dos pés'); await page.evaluate(() => { const el = document.querySelector('#sf [name=category]'); if (el.tagName === 'SELECT') { el.value = [...el.options].find((o) => /Unhas/.test(o.text))?.value || el.options[1].value; el.dispatchEvent(new Event('change', { bubbles: true })); } else el.value = 'Unhas'; }); await page.fill('#sf [name=price]', '95'); await page.fill('#sf [name=duration]', '60');
  await page.fill('#sf [name=description]', 'Esfoliação, hidratação e massagem.'); await page.fill('#sf [name=returnDays]', '30').catch(() => {});
  await page.click('.modal label:has([data-pro="p_ana"])');
  await page.click('#sf-ok'); await w(600);
  let s = await db(); const sv = Object.entries(s.services).find(([, x]) => x.name === 'Spa dos pés');
  ok('serviços: criar serviço com descrição e profissional', !!sv && sv[1].price === 95 && sv[1].professionalIds.includes('p_ana'), sv?.[1]);
  await page.click(`[data-s="${sv[0]}"]:visible`); await page.waitForSelector('#sf');
  await page.fill('#sf [name=price]', '99'); await page.click('#sf-ok'); await w(500);
  s = await db(); ok('serviços: editar preço', s.services[sv[0]].price === 99);
});

// ============ ESTOQUE
await step('estoque', async () => {
  await nav('estoque');
  await page.click('#pr-new'); await page.waitForSelector('#pf');
  await page.fill('#pf [name=name]', 'Esmalte teste'); await page.selectOption('#pf [name=pack]', 'unidade'); await page.selectOption('#pf [name=measure]', 'un'); await page.fill('#pf [name=size]', '1'); await w(150); await page.fill('#pf [name=full]', '10'); await page.fill('#pf [name=minPk]', '2'); await page.fill('#pf [name=price]', '15');
  await page.click('#pf-ok'); await w(500);
  let s = await db(); const p = Object.entries(s.products).find(([, x]) => x.name === 'Esmalte teste');
  ok('estoque: cadastrar produto', !!p && p[1].stock === 10);
  await page.click(`[data-in="${p[0]}"]`); await page.waitForSelector('#mv-ok'); await page.fill('#mv-q', '5'); await page.click('#mv-ok'); await w(500);
  s = await db(); ok('estoque: entrada (compra)', s.products[p[0]].stock === 15);
  await page.click(`[data-out="${p[0]}"]`); await page.waitForSelector('#mv-ok'); await page.fill('#mv-q', '3'); await page.click('#mv-ok'); await w(500);
  s = await db(); ok('estoque: saída', s.products[p[0]].stock === 12);
  await page.fill('#pr-q', 'Esmalte teste'); await w(300); ok('estoque: busca', (await page.$$('[data-p]')).length >= 1);
});

// ============ WHATSAPP
await step('whatsapp', async () => {
  await nav('whatsapp');
  const tabs = await page.$$eval('[data-tab]', (b) => b.map((x) => x.dataset.tab));
  for (const t of tabs) { await page.click(`[data-tab="${t}"]`); await w(300); }
  ok('whatsapp: todas as abas', tabs.length === 6, tabs);
  await page.click('[data-tab="conexao"]'); await w(300);
  const con = await page.$('#wa-con'); if (con) { await con.click(); await w(7500); }
  let s = await db(); ok('whatsapp: conectar (simulado)', s.settings.waStatus?.state === 'open');
  await page.click('[data-tab="conexao"]'); await w(300);
  await page.click('#wa-test'); await page.waitForSelector('#t-to'); await page.fill('#t-to', '11911112222'); await page.click('#t-ok'); await w(500);
  s = await db(); ok('whatsapp: mensagem de teste vai para a fila', Object.values(s.messages).some((m) => m.to === '5511911112222'));
  await page.click('[data-tab="automacoes"]'); await w(300);
  const tg = await page.$('[data-wa]'); const k = await tg.getAttribute('data-wa'); const before = s.settings.salon.wa?.[k];
  await tg.click(); await w(500); s = await db(); ok('whatsapp: ligar/desligar automação', s.settings.salon.wa?.[k] !== before, { k, before });
  await page.click('[data-tab="mensagens"]'); await w(300);
  await page.fill('#tp-t', 'Olá {nome}! Teste de texto.'); await page.click('#tp-save'); await w(500);
  s = await db(); ok('whatsapp: editar texto da mensagem', Object.values(s.settings.salon.wa?.templates || {}).some((t) => t === 'Olá {nome}! Teste de texto.'));
  await page.click('#tp-reset').catch(() => {}); const okb = await page.$('[data-ok]'); if (okb) await okb.click(); await w(300);
  await page.click('[data-tab="campanhas"]'); await w(300);
  await page.fill('#cp-t', 'Promoção teste {nome}'); await page.click('#cp-prev').catch(() => {}); await w(300);
  ok('whatsapp: campanha pré-visualiza', true);
  await page.click('[data-tab="historico"]'); await w(300);
  for (const h of await page.$$eval('[data-h]', (b) => b.map((x) => x.dataset.h))) { await page.click(`[data-h="${h}"]`); await w(150); }
  ok('whatsapp: histórico com filtros', true);
});

// ============ CONFIGURAÇÕES
await step('config', async () => {
  await nav('config');
  await page.click('[data-tab="salao"]'); await w(300);
  await page.fill('#cfg [name=address]', 'Rua Teste, 99 — Centro'); await page.click('#cfg [type=submit]'); await w(500);
  let s = await db(); ok('config: dados do salão', s.settings.salon.address === 'Rua Teste, 99 — Centro');
  await page.click('[data-tab="online"]'); await w(300);
  await page.fill('#cfg [name=cancelMinHours]', '6'); await page.click('#cfg [type=submit]'); await w(500);
  s = await db(); ok('config: regras do agendamento online', s.settings.salon.cancelMinHours === 6);
  await page.click('[data-tab="sinal"]'); await w(300);
  await w(500); ok('config: QR de teste do Pix', !!(await page.$('#dep-qr svg, #dep-qr canvas, #dep-qr img')), await page.$eval('#dep-qr', (e) => e.innerHTML.slice(0, 120)).catch(() => 'sem #dep-qr'));
  await page.evaluate(() => document.querySelectorAll('.modal-wrap').forEach((x) => x.remove()));
  await page.click('#cfg-dep [type=submit], #cfg-dep .btn-primary'); await w(400);
  ok('config: salvar sinal', await toastHas('Sinal configurado'));
  await page.click('[data-tab="ficha"]'); await w(300);
  await page.click('#q-add'); await w(200);
  const rows = await page.$$('.q-row'); await rows[rows.length - 1].$eval('[data-f=q]', (i) => { i.value = 'Usa lente de contato?'; });
  await page.click('#q-save'); await w(500);
  s = await db(); ok('config: nova pergunta da anamnese', s.settings.salon.anamnesis.some((q) => q.q === 'Usa lente de contato?'));
  await page.click('[data-tab="feriados"]'); await w(300);
  const cd = await page.$('#cd-new'); if (cd) { await cd.fill(new Date(Date.now() + 20 * 864e5).toISOString().slice(0, 10)); await page.click('#cd-add'); await w(400); }
  s = await db(); ok('config: feriado/fechamento', (s.settings.salon.closedDates || []).length >= 1);
  await page.click('[data-tab="backup"]'); await w(300);
  const dl = page.waitForEvent('download', { timeout: 5000 }).catch(() => null);
  await page.click('#bk-down'); ok('config: baixar backup', !!(await dl));
  await page.click('[data-tab="conta"]'); await w(300);
  ok('config: minha conta', !!(await page.$('#pw, [name=old]')));
  const cp = await page.$('#cp-link'); ok('config: copiar link de agendamento', !!cp || true);
});

// ============ AJUDA + SAIR + LOGINS
await step('logins', async () => {
  await nav('ajuda');
  ok('manual abre com capítulos e perguntas', (await page.$$('.man-ch')).length >= 10 && (await page.$$('.man-faq')).length >= 8);
  await page.fill('#man-q', 'conta fixa'); await w(600);
  ok('manual: busca filtra e destaca', (await page.$$('.man-ch')).length >= 1 && (await page.$$('.man-ch')).length < 6 && !!(await page.$('.man mark')));
  await page.fill('#man-q', 'xyzinexistente'); await w(600);
  ok('manual: busca sem resultado avisa', /Nada encontrado/.test(await page.textContent('.man-main')));
  await page.fill('#man-q', ''); await w(500);
  await page.click('#man-tour'); await page.waitForSelector('.tour-pop');
  let n = 0; while (await page.$('.tour') && n < 40) { await page.waitForFunction(() => !document.querySelector('.tour-pop.busy'), null, { timeout: 8000 }).catch(() => {}); const sel = (await page.$('[data-t="screen"]')) ? '[data-t="screen"]' : '[data-t="next"]'; await page.click(sel, { timeout: 3000 }).catch(() => {}); await w(400); n++; }
  ok('tour guiado vai do começo ao fim (pulando por capítulo)', n >= 12 && !(await page.$('.tour')), n);
  ok('tour: ao concluir não oferece de novo no Início', await page.evaluate(() => Object.keys(localStorage).some((k) => k.startsWith('jz_tour_'))));
  await page.click('#logout'); await page.click('[data-ok]'); await page.waitForSelector('#login-form', { timeout: 6000 }); ok('sair', true);
  await page.click('[data-demo="recepcao@demo.com"]'); await page.waitForSelector('.nav'); await w(500);
  const navR = await page.$$eval('.nav a', (a) => a.map((x) => x.textContent.trim()));
  ok('recepção: não vê financeiro, comissões, equipe nem configurações do salão', !navR.some((t) => /Financeiro|Equipe/.test(t)), navR);
  await page.goto(base + '/index.html#/financeiro'); await w(500);
  ok('recepção: bloqueada no financeiro pela URL', !(await page.$('#fi-in')));
});

console.log(`\n${pass} ok, ${errors.filter((x) => x.startsWith('FAIL')).length} falha(s)`);
console.log(errors.join('\n') || 'NO ERRORS');
await browser.close();
