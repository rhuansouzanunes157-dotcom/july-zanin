// Agendamento com vários serviços, horários encadeados, cliente reconhecida, validações e sobreposição
import { chromium } from '/opt/node22/lib/node_modules/playwright/index.mjs';
const base = 'http://localhost:8099';
const shots = '/tmp/shots';
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
let fails = 0; const ok = (c, m) => { console.log(c ? 'ok  ' : 'FAIL', m); if (!c) fails++; };
const errors = [];
const mk = async (mobile) => { const ctx = await browser.newContext(mobile ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : { viewport: { width: 1300, height: 900 } }); const p = await ctx.newPage(); p.on('console', (m) => { if (m.type() === 'error') errors.push(`[console] ${m.text()}`); }); p.on('pageerror', (e) => errors.push('[pageerror] ' + e.message)); return p; };
const db = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('jz_demo_db_v4')));

const page = await mk(true);
await page.goto(base + '/agendar.html');
await page.waitForSelector('[data-svc]');
// 1) marcar vários sem pular de tela
await page.click('[data-svc="s1"]'); await page.waitForTimeout(250);
ok(await page.$('[data-svc]') && (await page.$eval('[data-svc="s1"]', (e) => e.classList.contains('sel'))), 'serviço marcado e continua na lista');
ok((await page.textContent('#bar')).includes('Corte'), 'barra de resumo aparece');
await page.click('[data-svc="s2"]'); await page.waitForTimeout(250);
const barTxt = await page.textContent('#bar');
ok(barTxt.includes('2 serviços') && barTxt.includes('1h45') && barTxt.includes('190'), `barra: ${barTxt.replace(/\s+/g, ' ').trim()}`);
await page.click('[data-svc="s2"]'); await page.waitForTimeout(200);
ok(!(await page.textContent('#bar')).includes('2 serviços'), 'desmarcar tira do resumo');
await page.click('[data-svc="s2"]'); await page.click('[data-svc="s7"]'); await page.waitForTimeout(200); // corte + escova + manicure (Ana)
await page.screenshot({ path: `${shots}/m1-carrinho.png` });
await page.click('#bar [data-cta]');
await page.waitForSelector('.per-svc');
ok(!(await page.$('[data-all="p_july"]')), 'sem "uma para tudo" quando ninguém faz os 3');
await page.click('[data-all="any"]');
await page.waitForSelector('[data-t]', { timeout: 10000 });
await page.click('[data-t]');
await page.waitForTimeout(300);
const chain = await page.$$eval('#chain .chain > div', (els) => els.map((e) => e.textContent.trim()));
ok(chain.length === 3, `sequência de 3: ${chain.join(' | ')}`);
const times = chain.map((c) => c.match(/(\d\d:\d\d)–(\d\d:\d\d)/).slice(1));
ok(times[1][0] === times[0][1] && times[2][0] === times[1][1], 'cada serviço começa quando o anterior termina');
ok(chain[2].includes('Ana'), 'manicure com a Ana');
await page.screenshot({ path: `${shots}/m2-sequencia.png`, fullPage: true });
await page.click('#bar [data-cta]');
await page.waitForSelector('#f');
ok(await page.$eval('[name=phone]', (e) => e.value === ''), 'WhatsApp vem vazio (nada pré-preenchido)');
ok(await page.$eval('#more', (e) => e.hidden), 'nome só aparece depois do número');
// número inválido
await page.fill('[name=phone]', '48484984894');
await page.click('[data-cta2]'); await page.waitForTimeout(200);
ok((await page.textContent('#err')).includes('inválido'), 'recusa (48) 48498-4894');
// cliente nova: nome lixo recusado
await page.fill('[name=phone]', '11955554444'); await page.waitForTimeout(500);
ok(await page.$eval('#more', (e) => !e.hidden), 'cliente nova: pede nome');
await page.fill('[name=name]', 'ewqrrewrerewewr sadasdsa');
await page.click('[data-cta2]'); await page.waitForTimeout(200);
ok((await page.textContent('#err')).length > 5, `nome lixo recusado: ${await page.textContent('#err')}`);
await page.fill('[name=name]', 'paula de andrade');
await page.click('[data-cta2]');
await page.waitForSelector('.done-ic', { timeout: 10000 });
await page.screenshot({ path: `${shots}/m3-ok.png`, fullPage: true });
let st = await db(page);
const mine = Object.entries(st.appointments).filter(([, a]) => a.clientPhone === '5511955554444');
ok(mine.length === 3, `3 agendamentos criados (${mine.length})`);
ok(mine.every(([, a]) => a.clientName === 'Paula de Andrade'), 'nome arrumado: Paula de Andrade');
const lead = mine.find(([, a]) => a.groupIndex === 0);
ok(lead && mine.every(([, a]) => a.groupId === lead[0] && a.groupSize === 3), 'mesmo grupo');
const locks = Object.values(st.publicSlots).filter((l) => mine.some(([id]) => id === l.apptId));
ok(locks.length === (60 + 45 + 45) / 15, `travas: ${locks.length}`);
ok(!localStorage_has(await page.evaluate(() => Object.keys(localStorage))), 'não guarda dados da cliente no aparelho');
function localStorage_has(keys) { return keys.includes('jz_client') || keys.includes('jz_last_phone'); }

// 2) cliente cadastrada reconhecida pelo número
await page.goto(base + '/agendar.html'); await page.waitForSelector('[data-svc]');
await page.click('[data-svc="s11"]'); await page.click('#bar [data-cta]');
await page.waitForSelector('[data-pro]'); await page.click('[data-pro="p_carla"]');
await page.waitForSelector('[data-t]'); await page.click('[data-t]'); await page.click('#bar [data-cta]');
await page.waitForSelector('#f');
const c1 = Object.entries(st.clients).find(([, c]) => c.phone);
await page.fill('[name=phone]', c1[1].phone.slice(2)); await page.waitForTimeout(600);
const hello = await page.textContent('#who');
const first = c1[1].name.split(' ')[0];
ok(hello.includes(`Olá, ${first}`) && !hello.includes(c1[1].name.split(' ').slice(-1)[0] + ' '), `reconhece só "Olá, ${first} X." (${hello.trim().slice(0, 40)})`);
await page.click('[data-cta2]');
await page.waitForSelector('.done-ic', { timeout: 10000 });
st = await db(page);
const kn = Object.values(st.appointments).find((a) => a.clientPhone === c1[1].phone && a.serviceId === 's11' && a.origin === 'online');
ok(!!kn, 'agendou com cliente reconhecida');

// 3) painel não deixa marcar por cima (14:30 de 60 min ocupa 14:30–15:30)
const pp = await mk(false);
const dump = await page.evaluate(() => localStorage.getItem('jz_demo_db_v4'));
await pp.goto(base + '/index.html');
await pp.evaluate((d) => localStorage.setItem('jz_demo_db_v4', d), dump); await pp.reload();
await pp.waitForSelector('#login-form');
await pp.fill('#login-form input[type=email]', 'july@demo.com'); await pp.fill('#login-form input[type=password]', 'demo'); await pp.click('#login-form [type=submit]');
await pp.waitForSelector('#nav', { timeout: 15000 });
st = await db(pp);
const kn2 = Object.entries(st.appointments).find(([, a]) => a.clientPhone === c1[1].phone && a.serviceId === 's11' && a.origin === 'online');
ok(kn2 && kn2[1].clientName === c1[1].name || (await pp.waitForTimeout(2500), (await db(pp)).appointments[kn2[0]].clientName === c1[1].name), 'painel troca "Ana B." pelo nome do cadastro');
const day = (() => { const d = new Date(); d.setDate(d.getDate() + 3); while (d.getDay() === 0 || d.getDay() === 1) d.setDate(d.getDate() + 1); return d.toISOString().slice(0, 10); })();
const tryBook = async (start, fit = false) => {
  await pp.evaluate(() => { location.hash = '#/agenda'; });
  await pp.waitForTimeout(400);
  await pp.click('#ag-new'); await pp.waitForSelector('#af-name');
  await pp.fill('#af-name', 'Teste Sobreposicao'); await pp.fill('#af-phone', '11977771234');
  await pp.selectOption('[name=professionalId]', 'p_july');
  await pp.selectOption('#af-svc', 's1');
  await pp.fill('[name=date]', day); await pp.dispatchEvent('[name=date]', 'change');
  await pp.fill('[name=start]', start); await pp.dispatchEvent('[name=start]', 'change');
  await pp.waitForTimeout(200);
  if (fit) await pp.check('#af-fit');
  await pp.click('#af-save'); await pp.waitForTimeout(700);
  return !(await pp.$('#af-save'));
};
// limpa o dia da July e marca 14:30
await pp.evaluate((day) => { const st = JSON.parse(localStorage.getItem('jz_demo_db_v4')); for (const [id, a] of Object.entries(st.appointments)) if (a.professionalId === 'p_july' && a.date === day) delete st.appointments[id]; for (const [id, l] of Object.entries(st.publicSlots)) if (l.professionalId === 'p_july' && l.date === day) delete st.publicSlots[id]; localStorage.setItem('jz_demo_db_v4', JSON.stringify(st)); }, day);
await pp.reload(); await pp.waitForSelector('#nav');
ok(await tryBook('14:30'), 'marca 14:30 (60 min)');
ok(!(await tryBook('15:00')), 'recusa 15:00 (dentro de 14:30–15:30)');
const warn = await pp.textContent('#af-warn'); ok(warn.includes('ocupado'), 'mostra "Horário ocupado"');
await pp.click('.modal [data-close]'); await pp.waitForTimeout(250);
ok(!(await tryBook('14:00')), 'recusa 14:00 (termina 15:00, cruza)');
await pp.click('.modal [data-close]'); await pp.waitForTimeout(250);
ok(await tryBook('15:30'), 'aceita 15:30 (logo depois)');
ok(await tryBook('15:00', true), 'encaixe só marcando a opção');
st = await db(pp);
const dayAp = Object.values(st.appointments).filter((a) => a.professionalId === 'p_july' && a.date === day);
ok(dayAp.length === 3 && dayAp.filter((a) => a.fit).length === 1, 'encaixe marcado como encaixe');
const lk = Object.values(st.publicSlots).filter((l) => l.professionalId === 'p_july' && l.date === day);
const owner = Object.fromEntries(lk.map((l) => [l.time, l.apptId]));
const a1430 = Object.entries(st.appointments).find(([, a]) => a.professionalId === 'p_july' && a.date === day && a.start === '14:30')[0];
ok(owner['14:30'] === a1430 && owner['15:15'] === a1430, 'encaixe não rouba a trava do horário original');

// 4) página pública não oferece horário dentro de 14:30–15:30
const pg = await pp.context().newPage();
await pg.goto(base + '/agendar.html'); await pg.waitForSelector('[data-svc]');
await pg.click('[data-svc="s2"]'); await pg.click('#side [data-cta]');
await pg.waitForSelector('[data-pro]'); await pg.click('[data-pro="p_july"]');
await pg.waitForSelector('[data-day]'); await pg.click(`[data-day="${day}"]`); await pg.waitForTimeout(300);
const offered = await pg.$$eval('[data-t]', (els) => els.map((e) => e.dataset.t));
const bad = offered.filter((t) => { const m = +t.slice(0, 2) * 60 + +t.slice(3); return m < 16 * 60 + 30 && m + 45 > 14 * 60 + 30; });
ok(!bad.length, `online não oferece horário que cruza 14:30–16:30 (${bad.join(',') || 'nenhum'})`);
await pg.screenshot({ path: `${shots}/m4-desk.png`, fullPage: true });

console.log(errors.length ? errors.join('\n') : 'NO ERRORS');
console.log(fails ? `${fails} FALHA(S)` : 'TUDO OK');
await browser.close();
