// Tour guiado completo: cada passo acha o que destaca, abre as janelas certas, cabe na tela (celular e notebook),
// não salva nada, marca capítulos feitos, continua de onde parou e mede o tempo.
import { chromium } from '/opt/node22/lib/node_modules/playwright/index.mjs';
const base = 'http://localhost:8099';
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const errors = []; let pass = 0;
const ok = (name, cond, info) => { console.log(cond ? 'OK  ' : 'FAIL', name, info !== undefined && !cond ? JSON.stringify(info).slice(0, 1500) : ''); if (!cond) errors.push('FAIL ' + name); else pass++; };
const shots = '/tmp/shots/tour'; await import('node:fs').then((fs) => fs.mkdirSync(shots, { recursive: true }));
const SIZES = (process.env.SIZES || '390x844,1366x768').split(',').map((s) => s.split('x').map(Number)).filter(([w]) => w);
const SHOT = process.env.SHOT === '1';

for (const [W, H] of SIZES) {
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  p.on('console', (m) => { if (m.type() === 'error') errors.push(`[${W}] [console] ${m.text()}`); });
  p.on('pageerror', (e) => errors.push(`[${W}] [pageerror] ${e.message}`));
  await p.goto(base + '/index.html'); await p.evaluate(() => localStorage.clear());
  await p.goto(base + '/index.html'); await p.click('[data-demo="july@demo.com"]'); await p.waitForSelector('#view'); await p.waitForTimeout(900);
  await p.evaluate(() => { location.hash = '#/ajuda'; }); await p.waitForSelector('#man-tours');
  const chs = await p.$$eval('#man-tours [data-ch]', (b) => b.map((x) => x.dataset.ch));
  ok(`[${W}] manual lista os capítulos (${chs.length})`, chs.length >= 14 && chs.includes('caixa') && chs.includes('comprovantes'), chs);
  const est = await p.evaluate(() => import('./assets/js/tour.js').then(async (t) => { const app = (await import('./assets/js/app.js')); return null; }));
  const dbBefore = await p.evaluate(() => localStorage.getItem('jz_demo_db_v4'));
  await p.click('#man-tour'); await p.waitForSelector('.tour-pop');
  const t0 = Date.now(); const bad = []; const off = []; const seen = []; let n = 0; let stopAt = 0;
  while (await p.$('.tour') && n < 260) {
    await p.waitForFunction(() => !document.querySelector('.tour-pop.busy'), null, { timeout: 8000 }).catch(() => {});
    await p.waitForTimeout(450);
    const info = await p.evaluate(() => {
      const pop = document.querySelector('.tour-pop'); const r = pop.getBoundingClientRect();
      const spot = document.querySelector('.tour-spot'); const sr = spot.style.display === 'none' ? null : spot.getBoundingClientRect();
      const ov = sr ? Math.max(0, Math.min(r.bottom, sr.bottom) - Math.max(r.top, sr.top)) * (Math.min(r.right, sr.right) > Math.max(r.left, sr.left) ? 1 : 0) : 0;
      return { title: pop.querySelector('h3')?.textContent, hdr: pop.querySelector('.tour-n')?.textContent, centered: document.querySelector('.tour').classList.contains('centered'),
        inView: r.left >= 0 && r.top >= 0 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1, spotH: sr ? Math.round(sr.height) : 0, overlap: Math.round(ov), spotTop: sr ? Math.round(sr.top) : null, hash: location.hash };
    });
    seen.push(info);
    if (info.centered && !/Bem-vinda|Pronto/.test(info.title)) bad.push(`${info.hdr} | ${info.title}`);
    if (!info.inView) off.push(info.title);
    if (SHOT) await p.screenshot({ path: `${shots}/${W}-${String(n).padStart(3, '0')}.png` });
    if (n === 40) { // sai no meio para testar o "continuar"
      stopAt = n; await p.click('[data-t="skip"]'); await p.waitForTimeout(400);
      await p.evaluate(() => { location.hash = '#/ajuda'; }); await p.waitForSelector('#man-resume');
      const lbl = await p.textContent('#man-resume');
      ok(`[${W}] Manual oferece "Continuar" no capítulo onde parou`, lbl.includes('Continuar') && lbl.includes(info.hdr.split('·')[1]?.trim().split('passo')[0].trim() || '???'), { lbl, hdr: info.hdr });
      const doneMarks = await p.$$eval('#man-tours .man-chb.done', (b) => b.map((x) => x.dataset.ch));
      ok(`[${W}] capítulos já vistos ficam marcados`, doneMarks.includes('inicio') && doneMarks.includes('agenda'), doneMarks);
      await p.click('#man-resume'); await p.waitForSelector('.tour-pop'); await p.waitForTimeout(900);
      const h = await p.textContent('.tour-n');
      ok(`[${W}] continua no mesmo capítulo`, h.split('passo')[0].trim() === info.hdr.split('passo')[0].trim(), { h, was: info.hdr });
      n++; continue;
    }
    await p.click('[data-t="next"]'); n++;
  }
  const secs = (Date.now() - t0) / 1000;
  ok(`[${W}] tour vai do começo ao fim (${n} passos, ${secs.toFixed(0)}s só de transições)`, n > 120 && !(await p.$('.tour')), n);
  ok(`[${W}] todo passo acha o que mostra`, bad.length === 0, bad);
  ok(`[${W}] a explicação cabe na tela`, off.length === 0, off);
  const covered = seen.filter((x) => x.overlap > 30 && x.spotH < H * 0.45);
  ok(`[${W}] a explicação não tampa o destaque`, covered.length === 0, covered.map((x) => `${x.title} ov=${x.overlap} h=${x.spotH}`));
  const dbAfter = await p.evaluate(() => localStorage.getItem('jz_demo_db_v4'));
  const diff = (() => { const a = JSON.parse(dbBefore || '{}'), b = JSON.parse(dbAfter || '{}'); const out = []; for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) { const x = a[k] || {}, y = b[k] || {}; for (const id of new Set([...Object.keys(x), ...Object.keys(y)])) if (k !== 'clientIndex' && !(k === 'settings' && id === 'waStatus') && JSON.stringify(x[id]) !== JSON.stringify(y[id])) out.push(`${k}/${id}: ${JSON.stringify(x[id])?.slice(0, 150)} => ${JSON.stringify(y[id])?.slice(0, 250)}`); } return out; })();
  ok(`[${W}] o tour não salvou nada`, diff.length === 0, diff.slice(0, 8));
  ok(`[${W}] sem janelas abertas no fim`, !(await p.$('.modal-wrap')));
  await p.evaluate(() => { location.hash = '#/ajuda'; }); await p.waitForSelector('#man-tours'); await p.waitForTimeout(300);
  const marks = await p.$$eval('#man-tours .man-chb.done', (b) => b.length);
  ok(`[${W}] no fim todos os capítulos ficam marcados`, marks === chs.length, { marks, all: chs.length });
  ok(`[${W}] sem "Continuar" depois de terminar`, !(await p.$('#man-resume')));
  // tempo estimado
  const est2 = await p.evaluate(() => Promise.all([import('./assets/js/tour.js'), import('./assets/js/app.js')]).then(([t, a]) => ({ total: t.fullTourSecs({ S: a.S, has: (m) => a.S.plan.has(m), can: (k) => a.S.isAdmin || !!a.S.perms?.[k] }) })).catch((e) => String(e)));
  console.log(`[${W}] tempo estimado de leitura:`, JSON.stringify(est2), `· transições medidas: ${secs.toFixed(0)}s em ${n} passos`);
  // botão ? de uma tela
  await p.evaluate(() => { location.hash = '#/caixa'; }); await p.waitForSelector('#cx-mine'); await p.waitForTimeout(300);
  await p.click('#tour-btn'); await p.waitForSelector('.tour-pop');
  ok(`[${W}] botão ? revê o tour só da tela`, (await p.textContent('.tour-n')).includes('Caixa do dia'));
  await p.keyboard.press('Escape'); await p.waitForTimeout(300);
  ok(`[${W}] Esc fecha o tour`, !(await p.$('.tour')));
  await ctx.close();
}
// tour rápido por tipo de acesso
for (const [email, must, mustNot] of [['july@demo.com', ['Caixas da equipe', 'Acesso', 'Link de agendamento'], []], ['recepcao@demo.com', ['Meu caixa', 'Buscar', 'Como ela pagou'], ['Caixas da equipe', 'Equipe']], ['ana@demo.com', ['Comissões', 'Horário aberto'], ['Caixas da equipe', 'Meu caixa']]]) {
  for (const [W, H] of [[390, 844], [1366, 768]]) {
    const ctx = await browser.newContext({ viewport: { width: W, height: H } }); const p = await ctx.newPage();
    p.on('pageerror', (e) => errors.push(`[quick ${email} ${W}] ${e.message}`));
    await p.goto(base + '/index.html'); await p.evaluate(() => localStorage.clear());
    await p.goto(base + '/index.html'); await p.click(`[data-demo="${email}"]`); await p.waitForSelector('#view'); await p.waitForTimeout(900);
    ok(`[${W}] ${email}: Início oferece o tour rápido`, !!(await p.$('#tour-go')));
    await p.click('#tour-go'); await p.waitForSelector('.tour-pop');
    const titles = []; const lost = []; let n = 0;
    while (await p.$('.tour') && n < 40) {
      await p.waitForFunction(() => !document.querySelector('.tour-pop.busy'), null, { timeout: 8000 }).catch(() => {}); await p.waitForTimeout(450);
      const i = await p.evaluate(() => ({ t: document.querySelector('.tour-pop h3')?.textContent, c: document.querySelector('.tour').classList.contains('centered'), hdr: document.querySelector('.tour-n')?.textContent }));
      titles.push(i.t); if (i.c && !/Oi,|Pronto/.test(i.t)) lost.push(i.t);
      if (n === 0) ok(`[${W}] ${email}: tour rápido leva 2 a 3 min`, /faltam ~[23] min/.test(i.hdr), i.hdr);
      await p.click('[data-t="next"]').catch(() => {}); n++;
    }
    ok(`[${W}] ${email}: tour rápido termina (${n} passos)`, n >= 6 && n <= 16 && !(await p.$('.tour')), titles);
    ok(`[${W}] ${email}: mostra o que é do acesso`, must.every((x) => titles.includes(x)) && !mustNot.some((x) => titles.includes(x)), titles);
    ok(`[${W}] ${email}: todo passo acha o que mostra`, !lost.length, lost);
    await p.reload(); await p.waitForSelector('#view'); await p.waitForTimeout(600);
    ok(`[${W}] ${email}: não oferece de novo depois de feito`, !(await p.$('#tour-go')));
    await ctx.close();
  }
}
await browser.close();
console.log(errors.length ? `\n${errors.length} problema(s):\n${errors.join('\n')}` : `\nTUDO OK (${pass})`);
process.exit(errors.length ? 1 : 0);
