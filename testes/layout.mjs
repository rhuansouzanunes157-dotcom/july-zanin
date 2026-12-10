// Varredura de layout: cada tela, aba e janela em 360/390/430/768/1366/1920.
// Procura: página mais larga que a tela, janela mais larga que a tela, elemento saindo pela direita
// (fora de áreas com rolagem própria), botão/campo cortado e texto saindo da caixa.
import { chromium } from '/opt/node22/lib/node_modules/playwright/index.mjs';
import fs from 'node:fs';
const base = 'http://localhost:8099';
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const errors = []; let pass = 0;
const ok = (name, cond, info) => { if (!cond) console.log('FAIL', name, info !== undefined ? JSON.stringify(info).slice(0, 900) : ''); if (!cond) errors.push('FAIL ' + name); else pass++; };
const SIZES = (process.env.SIZES || '360x740,390x844,430x932,768x1024,1366x768,1920x1080').split(',').map((s) => s.split('x').map(Number));
const SHOT = process.env.SHOT; const dir = '/tmp/shots/layout'; fs.mkdirSync(dir, { recursive: true });

const ROUTES = [
  ['inicio'], ['agenda'], ['espera'], ['clientes'], ['pacotes'], ['vales'], ['caixa'],
  ['financeiro', ['resumo', 'lancamentos', 'receber', 'pagar', 'previsao', 'conferencia']],
  ['comissoes'], ['relatorios', null, ['geral', 'recebimentos', 'descontos', 'produtos', 'caixa']], ['equipe'], ['servicos'], ['estoque'],
  ['whatsapp', ['conexao', 'atendimento', 'automacoes', 'mensagens', 'campanhas', 'historico']],
  ['config', ['salao', 'online', 'sinal', 'pagamentos', 'fidelidade', 'listas', 'ficha', 'feriados', 'unidades', 'backup', 'conta', 'plano']], ['ajuda'],
];
// janelas: [rota, como abrir (seletor ou função no navegador), nome]
const MODALS = [
  ['agenda', '#ag-new', 'novo agendamento'], ['agenda', '#ag-block', 'bloquear'],
  ['agenda', 'APPT', 'horário aberto'], ['agenda', 'CHECKOUT', 'finalizar e receber'],
  ['clientes', '#view [data-c]', 'ficha da cliente', ['resumo', 'ficha', 'fotos', 'historico']], ['clientes', '#cl-new', 'nova cliente'], ['clientes', '#cl-tags', 'etiquetas'],
  ['pacotes', '#pk-new', 'vender pacote'], ['espera', '#wl-new', 'lista de espera'],
  ['caixa', '#cx-open', 'abrir caixa'], ['caixa', 'CHECK', 'conferir caixa'],
  ['financeiro', '#fi-in', 'nova receita'], ['comissoes', '#c-vale', 'vale'], ['comissoes', '#view [data-pay]', 'pagar comissão'],
  ['equipe', '#view [data-edit]', 'profissional', ['perfil', 'servicos', 'horarios']], ['equipe', '#view [data-acc]', 'acesso'],
  ['servicos', '#view [data-s]', 'serviço'], ['estoque', '#view [data-p]', 'produto'], ['estoque', '#pr-sell', 'vender produto'], ['estoque', '#view [data-in]', 'entrada estoque'],
  ['inicio', 'PROOFS', 'comprovantes'],
  ['vales', '#gc-new', 'vender vale'], ['vales', 'GIFTPAY', 'confirmar pix do vale'], ['vales', '#view [data-det]', 'detalhes do vale'],
  ['inicio', '#goals-edit', 'metas'], ['equipe', '#view [data-gal]', 'galeria'], ['equipe', '#view [data-gcal]', 'google agenda'],
];

const probe = (W) => () => {
  const vw = innerWidth; const out = [];
  const scrollerOf = (e) => { for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) { const s = getComputedStyle(p); if (/(auto|scroll|hidden)/.test(s.overflowX) && p.scrollWidth > p.clientWidth + 1) return p; } return null; };
  const name = (e) => `${e.tagName.toLowerCase()}${e.id ? '#' + e.id : ''}${e.className && typeof e.className === 'string' ? '.' + e.className.trim().split(/\s+/).slice(0, 2).join('.') : ''} "${(e.textContent || e.value || '').trim().slice(0, 30)}"`;
  if (document.documentElement.scrollWidth > vw + 1) out.push(`página mais larga: ${document.documentElement.scrollWidth}px`);
  const m = [...document.querySelectorAll('.modal')].pop();
  if (m) { const r = m.getBoundingClientRect(); if (r.width > vw + 1) out.push(`janela mais larga: ${Math.round(r.width)}px`); }
  const root = m || document.querySelector('#view') || document.body;
  for (const e of root.querySelectorAll('button, a.btn, input, select, textarea, .badge, .chip, h1, h2, h3, b, .k-val, label, td, th')) {
    const r = e.getBoundingClientRect(); if (!r.width || !r.height) continue;
    if (getComputedStyle(e).visibility === 'hidden') continue;
    if (r.right > vw + 1 && !scrollerOf(e)) out.push(`sai da tela: ${name(e)} right=${Math.round(r.right)}`);
    // botão ou etiqueta com texto cortado (sem reticências de propósito)
    if (/BUTTON|A/.test(e.tagName) || e.classList.contains('badge') || e.classList.contains('chip')) {
      const cs = getComputedStyle(e);
      if (e.scrollWidth > e.clientWidth + 2 && cs.textOverflow !== 'ellipsis' && cs.overflowX !== 'visible' && !e.closest('.tabs')) out.push(`texto cortado: ${name(e)}`);
    }
    if (e.tagName === 'SELECT' && e.selectedOptions?.[0]) {
      const c = document.createElement('canvas').getContext('2d'); const cs = getComputedStyle(e); c.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      const need = c.measureText(e.selectedOptions[0].text).width + 34; if (need > e.clientWidth + 2 && e.clientWidth < 160) out.push(`opção cortada: ${name(e)} "${e.selectedOptions[0].text}" (${Math.round(e.clientWidth)}px)`);
    }
  }
  return [...new Set(out)].slice(0, 12);
};

for (const [W, H] of SIZES) {
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(`[${W}] [pageerror] ${e.message}`));
  await p.goto(base + '/index.html'); await p.evaluate(() => localStorage.clear());
  await p.goto(base + '/index.html'); await p.click('[data-demo="july@demo.com"]'); await p.waitForSelector('#view'); await p.waitForTimeout(1200);
  const go = async (r) => { await p.evaluate(() => { document.querySelectorAll('.modal-wrap').forEach((w) => w.remove()); document.body.classList.remove('no-scroll'); }); await p.evaluate((r) => { location.hash = '#/' + r; }, r); await p.waitForTimeout(450); };
  for (const [r, tabs, rtabs] of ROUTES) {
    await go(r);
    const list = tabs ? tabs.map((t) => ['data-tab', t]) : rtabs ? rtabs.map((t) => ['data-rt', t]) : [[null, null]];
    for (const [attr, t] of list) {
      if (t) { const b = await p.$(`#view [${attr}="${t}"]`); if (!b) continue; await b.evaluate((x) => x.click()); await p.waitForTimeout(350); }
      const issues = await p.evaluate(probe(W));
      ok(`[${W}] ${r}${t ? '/' + t : ''}`, issues.length === 0, issues);
      if (SHOT) await p.screenshot({ path: `${dir}/${W}-${r}${t ? '-' + t : ''}.png`, fullPage: true });
    }
  }
  for (const [r, how, label, mtabs] of MODALS) {
    await go(r);
    if (how === 'APPT' || how === 'CHECKOUT') {
      await p.evaluate(() => import('./assets/js/app.js').then((m) => { const a = m.S.appts.find((x) => ['confirmado', 'agendado', 'atendimento'].includes(x.status) && x.date >= new Date().toISOString().slice(0, 10)); return import('./assets/js/modals.js').then((md) => md.openAppt(a.id)); }));
      await p.waitForTimeout(500);
      if (!(await p.$('.modal'))) { const el = await p.$('#view [data-appt]'); if (el) await el.click(); await p.waitForTimeout(500); }
      if (how === 'CHECKOUT') { const b = await p.$('.modal [data-act="concluir"]'); if (b) { await b.click(); await p.waitForTimeout(900); } }
    } else if (how === 'CHECK') {
      for (let k = 0; k < 7 && !(await p.$('#view [data-check]')); k++) { await p.click('#view [data-d="-1"]'); await p.waitForTimeout(300); }
      const b = await p.$('#view [data-check]'); if (b) { await b.click(); await p.waitForTimeout(600); }
    } else if (how === 'GIFTPAY') {
      await p.click('#view [data-f="aguardando"]'); await p.waitForTimeout(400);
      const b = await p.$('#view [data-pay]'); if (b) { await b.click(); await p.waitForTimeout(600); }
    } else if (how === 'PROOFS') {
      await p.evaluate(() => Promise.all([import('./assets/js/proofs.js'), import('./assets/js/app.js')]).then(([pr, a]) => pr.openProofs(a.app)));
      await p.waitForTimeout(700);
    } else {
      const b = await p.$(how); if (!b) { ok(`[${W}] janela ${label}: botão existe`, false, how); continue; }
      await b.evaluate((x) => x.click()); await p.waitForTimeout(600);
    }
    if (!(await p.$('.modal'))) { ok(`[${W}] janela ${label} abriu`, false); continue; }
    for (const t of mtabs || [null]) {
      if (t) { await p.evaluate((t) => [...document.querySelectorAll('.modal')].pop().querySelector(`[data-tab="${t}"]`)?.click(), t); await p.waitForTimeout(350); }
      const issues = await p.evaluate(probe(W));
      ok(`[${W}] janela ${label}${t ? '/' + t : ''}`, issues.length === 0, issues);
      if (SHOT) await p.screenshot({ path: `${dir}/${W}-m-${label.replace(/\W+/g, '_')}${t ? '-' + t : ''}.png` });
    }
  }
  // página de agendamento
  const b = await ctx.newPage();
  await b.goto(base + '/agendar.html?demo=1'); await b.waitForTimeout(1600);
  let issues = await b.evaluate(probe(W)).catch((e) => [String(e)]);
  ok(`[${W}] agendar: serviços`, issues.length === 0, issues);
  if (SHOT) await b.screenshot({ path: `${dir}/${W}-agendar-1.png`, fullPage: true });
  for (const [hash, label] of [['?demo=1#vale', 'vale-presente'], ['?demo=1&p=p_bia', 'link da profissional']]) {
    await b.goto(base + '/agendar.html' + hash); await b.waitForTimeout(1600);
    issues = await b.evaluate(probe(W)).catch((e) => [String(e)]);
    ok(`[${W}] agendar: ${label}`, issues.length === 0, issues);
    if (SHOT) await b.screenshot({ path: `${dir}/${W}-agendar-${label.replace(/\W+/g, '_')}.png`, fullPage: true });
  }
  await ctx.close();
}
await browser.close();
console.log(errors.length ? `\n${errors.length} problema(s)` : `\nTUDO OK (${pass})`);
process.exit(errors.length ? 1 : 0);
