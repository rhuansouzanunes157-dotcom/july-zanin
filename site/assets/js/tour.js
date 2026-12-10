// Tour guiado: passa por cada tela, abre os formulários principais e destaca cada botão com explicação.
import { esc } from './util.js';
import { closeAllModals } from './ui.js';

const visible = (el) => { if (!el) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.right > 4 && r.left < window.innerWidth - 4 && getComputedStyle(el).visibility !== 'hidden'; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let active = null;

// ações usadas antes de um passo (abrir formulário, trocar de aba...)
const $ = (sel) => [...document.querySelectorAll(sel)].find(visible) || null;
const click = (sel) => async () => { for (let k = 0; k < 10 && !$(sel); k++) await sleep(100); const el = $(sel); if (el) { el.click(); await sleep(450); } };
const closeModals = async () => { const had = document.querySelector('.modal-wrap'); closeAllModals(); document.getElementById('app')?.classList.remove('nav-open'); if (had) await sleep(230); };
const tab = (k) => async () => { await closeModals(); const t = document.querySelector(`#view .tabs [data-tab="${k}"]`); if (t && !t.classList.contains('on')) { t.click(); await sleep(350); } document.querySelector(`#view .tabs [data-tab="${k}"]`)?.scrollIntoView({ block: 'nearest', inline: 'center' }); };
const clickAny = (sel) => async () => { const el = document.querySelector(sel); if (el) { el.click(); await sleep(450); } };
const seq = (...fns) => async () => { for (const f of fns) await f(); };

// "solto": tem tamanho mas pode estar fora da tela na horizontal (tabela larga, abas roláveis); o tour rola até ele
const loose = (el) => { if (!el || el.closest('#nav')) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden'; };
function findEl(s) {
  let e = null;
  if (s.el) { try { e = s.el(); if (visible(e)) return e; } catch { e = null; } }
  for (const sel of [].concat(s.sel || [])) { const x = [...document.querySelectorAll(sel)].find(visible); if (x) return x; }
  if (loose(e)) return e;
  for (const sel of [].concat(s.sel || [])) { const x = [...document.querySelectorAll(sel)].find(loose); if (x) return x; }
  return null;
}

/**
 * steps: [{ screen?, route?, before?, sel? (texto ou lista), el? (função), title, text }]
 * Se o elemento não aparece na tela (ex.: celular), a explicação aparece no centro.
 */
export function startTour(steps, { onEnd, onStep, start = 0 } = {}) {
  endTour();
  let i = Math.min(Math.max(0, start), steps.length - 1); let token = 0; let dir = 1;
  const chapters = [...new Set(steps.map((s) => s.chapter).filter(Boolean))];
  const root = document.createElement('div');
  root.className = 'tour'; root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true');
  root.innerHTML = '<div class="tour-spot"></div><div class="tour-pop" tabindex="-1"></div>';
  document.body.appendChild(root);
  const spot = root.querySelector('.tour-spot'), pop = root.querySelector('.tour-pop');
  let target = null;
  const place = () => {
    const s = steps[i]; if (!s) return;
    const el = target && document.contains(target) && loose(target) ? target : (target = findEl(s));
    const vw = window.innerWidth, vh = window.innerHeight;
    const narrow = vw < 640;
    pop.classList.toggle('sheet', narrow);
    if (!el) {
      spot.style.display = 'none';
      pop.style.width = `${Math.min(400, vw - 24)}px`;
      Object.assign(pop.style, { left: '50%', top: '50%', transform: 'translate(-50%, -50%)' });
      root.classList.add('centered');
      return;
    }
    root.classList.remove('centered');
    const r = el.getBoundingClientRect(); const pad = 6;
    const sp = { left: Math.max(2, r.left - pad), top: r.top - pad, right: Math.min(vw - 2, r.right + pad), bottom: r.bottom + pad };
    Object.assign(spot.style, { display: 'block', left: `${sp.left}px`, top: `${sp.top}px`, width: `${Math.max(0, sp.right - sp.left)}px`, height: `${sp.bottom - sp.top}px` });
    const pw = narrow ? vw - 16 : Math.min(360, vw - 24); pop.style.width = `${pw}px`;
    const ph = pop.offsetHeight || 220; const m = narrow ? 8 : 12;
    const clampX = (x) => Math.max(m, Math.min(x, vw - pw - m));
    const clampY = (y) => Math.max(m, Math.min(y, vh - ph - m));
    // posições possíveis, na ordem de preferência; fica a primeira que não tampa o destaque
    const cands = narrow
      ? [{ left: m, top: vh - ph - m }, { left: m, top: m }]
      : [{ left: sp.right + 14, top: clampY(r.top) }, { left: sp.left - pw - 14, top: clampY(r.top) },
        { left: clampX(r.left), top: sp.bottom + 12 }, { left: clampX(r.left), top: sp.top - ph - 12 },
        { left: vw - pw - m, top: vh - ph - m }, { left: m, top: vh - ph - m }, { left: vw - pw - m, top: m }];
    const fits = (c) => c.left >= m - 0.5 && c.top >= m - 0.5 && c.left + pw <= vw - m + 0.5 && c.top + ph <= vh - m + 0.5;
    const cover = (c) => Math.max(0, Math.min(c.left + pw, sp.right) - Math.max(c.left, sp.left)) * Math.max(0, Math.min(c.top + ph, sp.bottom) - Math.max(c.top, sp.top));
    let best = null, bestCover = Infinity;
    for (const c of cands) { if (!fits(c)) continue; const k = cover(c); if (k < bestCover) { best = c; bestCover = k; } if (!k) break; }
    if (!best) best = { left: clampX(r.left), top: clampY(sp.bottom + 12) };
    Object.assign(pop.style, { left: `${best.left}px`, top: `${best.top}px`, transform: 'none' });
  };
  const multi = new Set(steps.map((s) => s.screen).filter(Boolean)).size > 1;
  const show = async () => {
    const my = ++token; const s = steps[i];
    pop.classList.add('busy');
    if (s.route && location.hash.split('?')[0] !== s.route) { await closeModals(); location.hash = s.route; await sleep(500); }
    if (my !== token) return;
    if (s.before) { try { await s.before(); } catch (e) { console.warn('tour', e); } }
    if (my !== token) return;
    target = null;
    for (let k = 0; k < 25 && (s.sel || s.el) && !findEl(s); k++) await sleep(100); // espera a tela desenhar
    if (my !== token) return;
    target = findEl(s);
    if (!target && s.optional) { const j = i + dir; if (j >= 0 && j < steps.length) { i = j; return show(); } } // passo opcional sem o elemento na tela: pula
    if (target) { const small = target.getBoundingClientRect().height < window.innerHeight * 0.45; target.style.scrollMarginTop = small ? '72px' : ''; target.scrollIntoView({ block: small ? 'start' : 'center', inline: 'nearest' }); }
    try { onStep?.(i); } catch {}
    const inScreen = s.screen ? steps.filter((x) => x.screen === s.screen) : [];
    const pos = inScreen.indexOf(s) + 1;
    const hasNextScreen = multi && s.screen && steps.slice(i + 1).some((x) => x.screen && x.screen !== s.screen);
    const last = i === steps.length - 1;
    const ch = s.chapter && chapters.length > 1 ? chapters.indexOf(s.chapter) + 1 : 0;
    const leftSec = steps.slice(i).reduce((t, x) => t + stepSecs(x), 0);
    pop.innerHTML = `<div class="tour-n"><div class="tour-c">${s.screen ? `<b>${ch ? `${ch}/${chapters.length} · ` : ''}${esc(s.screen)}</b>${inScreen.length > 1 ? `<i>passo ${pos} de ${inScreen.length}</i>` : ''}` : '<b>Tour guiado</b>'}</div><span>${i === steps.length - 1 ? 'fim' : `faltam ~${fmtMin(leftSec)}`}</span></div>
      <div class="tour-bar"><div style="width:${((i + 1) / steps.length) * 100}%"></div></div>
      <h3>${esc(s.title)}</h3><p>${s.text}</p>
      <div class="tour-b"><button class="btn btn-ghost btn-sm" data-t="skip">${last ? 'Fechar' : 'Sair'}</button>${hasNextScreen ? '<button class="btn btn-ghost btn-sm" data-t="screen" title="Pular para a próxima tela">Próxima tela »</button>' : ''}<span class="grow"></span>${i ? '<button class="btn btn-soft btn-sm" data-t="prev" aria-label="Voltar">‹</button>' : ''}<button class="btn btn-primary btn-sm" data-t="next">${last ? 'Concluir' : 'Próximo'}</button></div>`;
    pop.classList.remove('busy');
    place(); requestAnimationFrame(place);
    pop.querySelector('[data-t="next"]').focus({ preventScroll: true });
  };
  const go = (d) => { dir = d < 0 ? -1 : 1; i += d; if (i < 0) i = 0; if (i >= steps.length) return endTour(true); show(); };
  const nextScreen = () => { dir = 1; const cur = steps[i].screen; let j = i + 1; while (j < steps.length && steps[j].screen === cur) j++; i = j; if (i >= steps.length) return endTour(true); show(); };
  root.addEventListener('click', (e) => {
    const t = e.target.closest('[data-t]')?.dataset.t;
    if (t === 'next') go(1); else if (t === 'prev') go(-1); else if (t === 'skip') endTour(false); else if (t === 'screen') nextScreen();
  });
  const key = (e) => {
    if (e.key === 'Escape') { e.stopImmediatePropagation(); endTour(false); }
    else if (e.key === 'ArrowRight' && !e.target.closest?.('input,textarea,select')) go(1);
    else if (e.key === 'ArrowLeft' && !e.target.closest?.('input,textarea,select')) go(-1);
  };
  const re = () => place();
  const iv = setInterval(place, 400); // a tela pode se redesenhar com dados novos
  window.addEventListener('keydown', key, true); window.addEventListener('resize', re); window.addEventListener('scroll', re, true);
  active = { root, done: (completed) => { token++; clearInterval(iv); window.removeEventListener('keydown', key, true); window.removeEventListener('resize', re); window.removeEventListener('scroll', re, true); root.remove(); closeModals(); onEnd?.(completed); } };
  show();
}
export function endTour(completed = false) { if (active) { const a = active; active = null; a.done(completed); } }
export const tourActive = () => !!active;

// ---------------------------------------------------------------------------
// Roteiro de cada tela (cada tela é um capítulo do tour)
// ---------------------------------------------------------------------------
let APP = null;
const nav = (id) => [`#nav a[href="#/${id}"]`, `#bnav a[href="#/${id}"]`, '#v-title'];
const firstOf = (sel) => () => [...document.querySelectorAll(sel)].find(visible);
const parentOf = (sel) => () => firstOf(sel)()?.parentElement;
const rowOf = (sel) => () => document.querySelector(sel)?.closest('.setting-row');
const top = () => [...document.querySelectorAll('.modal')].pop();
const inModal = (sel) => () => top()?.querySelector(sel);
const fieldOf = (name) => () => top()?.querySelector(`[name="${name}"]`)?.closest('.field, label, .check, .switch');
const afterTabs = () => document.querySelector('#view > .tabs, #view .tabs')?.nextElementSibling;
const mtab = (k) => async () => { const b = top()?.querySelector(`[data-tab="${k}"]`); if (b && !b.classList.contains('on')) { b.click(); await sleep(300); } b?.scrollIntoView({ block: 'nearest', inline: 'center' }); };
const rtab = (k) => async () => { await closeModals(); const b = $(`#view [data-rt="${k}"]`); if (b && !b.classList.contains('on')) { b.click(); await sleep(350); } };
const openProofs = async () => { await closeModals(); const m = await import('./proofs.js'); m.openProofs(APP); await sleep(500); };
/** Abre um horário ainda em aberto (para mostrar o "Finalizar e receber"). */
const openAppt = async () => {
  await closeModals();
  const st = new Map((APP?.S?.appts || []).map((a) => [a.id, a.status]));
  const els = [...document.querySelectorAll('#view [data-appt]')].filter(visible);
  const OPEN = ['confirmado', 'atendimento', 'agendado'];
  const el = els.find((e) => OPEN.includes(st.get(e.dataset.appt)));
  if (el) { el.click(); await sleep(450); return; }
  // hoje já acabou: abre o próximo horário em aberto (amanhã ou depois)
  const t = new Date(); const ymd = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
  const next = (APP?.S?.appts || []).filter((a) => OPEN.includes(a.status) && a.date >= ymd).sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start))[0];
  if (next) { const m = await import('./modals.js'); m.openAppt(next.id); await sleep(450); } else if (els[0]) { els[0].click(); await sleep(450); }
};

export const SCREEN_TOURS = {
  inicio: { title: 'Início', route: '#/inicio', icon: 'home', steps: [
    { sel: nav('inicio'), title: 'Início: o resumo do dia', text: 'Sempre que abrir o sistema você cai aqui. Mostra como estão o dia e o mês e o que precisa da sua atenção.' },
    { sel: '#view .kpis', title: 'Indicadores', text: 'Atendimentos de hoje, <b>faturamento do mês</b> (comparado com o mês passado), quanto entrou hoje e o ticket médio. Embaixo: faltas, satisfação, clientes novas e sinais recebidos.' },
    { el: () => [...document.querySelectorAll('#view .dash-col .stack')].find(visible), title: 'Avisos importantes', text: 'Tudo que precisa de ação aparece aqui: <b>comprovantes de Pix para conferir</b>, contas atrasadas ou vencendo, sinal aguardando, avaliação baixa, estoque acabando. Toque no aviso para resolver.' },
    { sel: '#in-setup', optional: true, when: (app) => app.can('settings'), title: 'Primeiros passos', text: 'Mostra o que ainda falta configurar no salão. Toque num item para ir direto à tela certa. Quando terminar tudo, o cartão some sozinho (ou toque em <b>Ocultar</b>).' },
    { sel: '#in-goals', optional: true, module: 'metas', title: 'Metas do mês', text: 'A meta de faturamento do salão e de cada profissional, com a barra de progresso e <b>quanto falta por dia</b>. A administradora define em <b>Definir</b> ou <b>Editar</b>; cada profissional vê só a dela.' },
    { el: firstOf('#view .appt-list'), title: 'Agenda de hoje', text: 'Os horários do dia em ordem. Toque em um para confirmar, marcar chegada, finalizar e receber.' },
    { sel: '#copy-link', title: 'Link de agendamento', text: 'Copie o link e coloque na bio do Instagram e no WhatsApp. A cliente escolhe os serviços, a profissional e o horário sozinha, 24 horas por dia.' },
    { sel: '#v-actions .btn-primary', title: 'Novo agendamento', text: 'O botão mais usado do sistema: marca um horário em segundos. Ele aparece no alto de várias telas.' },
  ] },
  agenda: { title: 'Agenda', route: '#/agenda', icon: 'calendar', steps: [
    { sel: nav('agenda'), title: 'Agenda', text: 'Aqui você organiza os horários de toda a equipe.' },
    { el: parentOf('#view [data-mode]'), title: 'Dia, Semana ou Lista', text: '<b>Dia</b>: uma coluna por profissional, lado a lado. <b>Semana</b>: os 7 dias de uma profissional. <b>Lista</b>: a mais prática no celular.' },
    { sel: '#view .ag-date', title: 'Trocar o dia', text: 'Use as setas para voltar ou avançar. Toque na data para escolher um dia no calendário.' },
    { el: parentOf('#view [data-pro]'), title: 'Filtrar por profissional', text: 'Mostre só a agenda de uma ou mais profissionais.' },
    { sel: ['#view .ag-wrap', '#view .appt-list', '#view .card'], title: 'Os horários', text: 'Toque num <b>espaço vazio</b> para agendar exatamente ali. Faixas listradas são fora do expediente ou intervalo. Horários tracejados ainda não foram confirmados pela cliente.' },
    { before: seq(closeModals, click('#ag-new')), sel: '#af-name', title: 'Novo agendamento: cliente', text: 'Abrimos o formulário para você ver. Digite o nome: se ela já tem cadastro, aparece na lista. Se for nova, o cadastro é criado junto.' },
    { sel: '#af-phone', title: 'WhatsApp da cliente', text: 'Com o número, ela recebe a confirmação e os lembretes automáticos.' },
    { sel: '#af-svc', title: 'Serviço', text: 'Escolha o serviço. Duração e preço vêm do cadastro, e dá para ajustar só para este horário. Dá para <b>somar mais serviços</b> no mesmo horário (ex.: escova + unha), um depois do outro.' },
    { sel: '.modal [name=professionalId]', title: 'Profissional', text: 'Só aparecem as profissionais que fazem o serviço escolhido.' },
    { sel: '#af-slots', title: 'Horários livres', text: 'O sistema calcula sozinho os horários livres naquele dia. É só tocar em um. Se escolher um horário ocupado, ele avisa e você pode salvar como <b>encaixe</b>.' },
    { sel: '#af-rep', optional: true, el: () => document.querySelector('#af-rep')?.closest('.rep-row, .field') || document.querySelector('#af-rep'), title: 'Repetir (horário fixo)', text: 'Para a cliente que vem toda semana ou a cada 2, 3 ou 4 semanas. Escolha quantas vezes: o sistema confere cada data e avisa antes as que não dão.' },
    { sel: '#af-save', title: 'Salvar', text: 'O horário entra na agenda, some do agendamento online e a cliente recebe a confirmação no WhatsApp. (No tour nada é salvo.)' },
    { before: seq(closeModals, clickAny('#ag-block')), sel: '.modal', title: 'Bloquear horário', text: 'Para almoço, curso, médico. Escolha a profissional ou <b>o salão inteiro</b>, o dia todo ou só um período, e repita toda semana se precisar. Se já tiver cliente marcada ali, o sistema avisa antes.' },
    { before: openAppt, sel: '.modal .ap-actions', title: 'Horário aberto', text: 'Tocando num horário abrem as ações: <b>Confirmar</b>, <b>Cliente chegou</b>, <b>Finalizar e receber</b>, <b>Reagendar</b>, <b>Editar</b>, <b>Faltou</b> e <b>Cancelar</b>. Cancelando, a vaga volta para o agendamento online na hora.' },
    { sel: '.modal a.btn-wa', title: 'Conversar no WhatsApp', text: 'Abre a conversa com a cliente direto no WhatsApp.' },
    { sel: ['.modal [data-act="concluir"]', '.modal [data-act="pagar"]'], title: 'Finalizar e receber', text: 'Fecha a conta da cliente. Vamos abrir para você ver.' },
    { before: click('.modal [data-act="concluir"]'), sel: '#co-total', el: () => document.querySelector('#co-total')?.closest('.co-sec, .co-sum'), title: 'Valor e desconto', text: 'Confira o valor. Desconto em R$ ou %, sempre com o <b>motivo</b> (aparece nos relatórios). Cortesia também tem motivo.' },
    { sel: '#co-mats', el: () => document.querySelector('#co-mats')?.closest('.co-sec'), title: 'Material usado', text: 'O que o serviço gastou (ex.: 30 ml de tinta). Sai do estoque sozinho, mesmo em pedaços do frasco.' },
    { sel: '#co-lines', el: () => document.querySelector('#co-lines')?.closest('.co-sec'), title: 'Produtos vendidos', text: 'Vendeu um shampoo junto? Adicione aqui. Entra na comissão de produto e baixa do estoque.' },
    { sel: '#co-cred', optional: true, when: (app) => app.has('fidelidade') || app.has('vales'), title: 'Cashback e vale-presente', text: 'Se a cliente tem <b>cashback</b>, ele já vem marcado para usar. Se ela trouxe um <b>vale-presente</b>, digite o código e toque em <b>Aplicar</b>. O valor sai do total na hora.' },
    { sel: '#co-pay-sec', title: 'Como ela pagou', text: 'Toque na forma: Pix, dinheiro, débito ou crédito (com parcelas). Dá para <b>dividir</b> em duas formas. No dinheiro, digite quanto ela deu e o troco aparece. A taxa da maquininha é descontada sozinha.' },
    { sel: '#co-ok', title: 'Concluir e receber', text: 'Lança no caixa de quem recebeu, calcula a comissão, baixa o estoque e mostra o recibo para mandar no WhatsApp. (No tour nada é salvo.)' },
  ] },
  comprovantes: { title: 'Comprovantes de Pix', route: '#/inicio', icon: 'pix', module: 'pix', perm: 'finance', steps: [
    { before: openProofs, sel: '#pf-list', title: 'Comprovantes a conferir', text: 'Quando a cliente manda a foto ou o PDF do Pix no WhatsApp, o robô guarda aqui e avisa você. <b>Nada é confirmado sozinho.</b>' },
    { sel: '.modal [data-file]', title: 'O comprovante', text: 'Toque na imagem para ver grande. Ao lado: a cliente, o serviço, o horário e o valor esperado.' },
    { sel: '.modal .proof-actions', title: 'Aprovar ou recusar', text: 'Abra o app do banco. Se o dinheiro caiu, toque em <b>Pix caiu, aprovar</b>: o horário é confirmado e a cliente recebe a mensagem. Se não caiu, <b>Recusar</b> e escolha o motivo; ela é avisada para mandar de novo.' },
  ] },
  espera: { title: 'Lista de espera', route: '#/espera', module: 'espera', icon: 'hourglass', steps: [
    { sel: nav('espera'), title: 'Lista de espera', text: 'Quem queria um horário que estava cheio. Quando abre uma vaga compatível, o sistema avisa.' },
    { sel: '#wl-new', title: 'Adicionar', text: 'Anote nome, WhatsApp, serviço e período preferido. A cliente também pode entrar sozinha pelo link de agendamento.' },
    { el: firstOf('#view [data-w]'), title: 'Cada pessoa da fila', text: 'Dá para <b>avisar</b> a cliente agora ou já <b>agendar</b> com o formulário preenchido. Quando aparece "vaga disponível", é a hora de chamar.' },
  ] },
  clientes: { title: 'Clientes', route: '#/clientes', perm: 'clients', icon: 'users', steps: [
    { sel: nav('clientes'), title: 'Clientes', text: 'Todas as clientes, com histórico, gastos e ficha.' },
    { sel: '#cl-q', title: 'Buscar', text: 'Por nome, telefone ou etiqueta.' },
    { el: parentOf('#view [data-f]'), title: 'Filtros', text: 'Aniversariantes do mês, <b>sumidas há mais de 60 dias</b> (ótimo para chamar de volta), novas, quem costuma faltar e <b>uma opção para cada etiqueta</b>.' },
    { sel: '#cl-tags', title: 'Etiquetas', text: 'Crie as etiquetas do salão (VIP, Noiva, Cacheada...) com nome e cor. Depois é só tocar para marcar a cliente, e cada etiqueta vira um filtro.' },
    { sel: '#cl-new', title: 'Nova cliente', text: 'Nome e WhatsApp bastam. O aniversário ajuda nas mensagens de parabéns.' },
    { before: seq(closeModals, click('#view [data-c]')), sel: '#cl-tabs', title: 'Ficha da cliente', text: 'Abrimos uma ficha. No alto: agendar, WhatsApp, editar e vender pacote. Embaixo, as abas.' },
    { before: mtab('resumo'), el: inModal('#cl-body'), title: 'Resumo', text: 'Quanto ela já gastou, de quanto em quanto tempo volta, serviços preferidos e próximos horários.' },
    { before: mtab('ficha'), el: inModal('#cl-body'), title: 'Anamnese e preferências', text: 'Alergias, química, gestação e o que ela gosta. <b>Alergia aparece em vermelho</b> na agenda. Serviços que pedem ficha mandam as perguntas na hora de agendar.' },
    { before: mtab('fotos'), el: inModal('#cl-body'), title: 'Fotos', text: 'Antes e depois de cada atendimento, para lembrar a cor e mostrar o resultado.' },
    { before: mtab('resumo'), optional: true, sel: ['.modal #cl-blocked', '.modal [data-a="bloquear"]'], title: 'Bloquear online', text: 'Para quem falta muito: a cliente não consegue mais marcar sozinha pelo link e vê a mensagem para falar com o salão. Quem tem 3 faltas aparece como sugestão. Para liberar, <b>Desbloquear</b> com o motivo; tudo fica registrado.' },
    { before: mtab('historico'), el: inModal('#cl-body'), title: 'Histórico', text: 'Todos os atendimentos, com valor, profissional e se faltou ou cancelou.' },
  ] },
  pacotes: { title: 'Pacotes', route: '#/pacotes', module: 'pacotes', icon: 'gift', steps: [
    { sel: nav('pacotes'), title: 'Pacotes', text: 'Venda várias sessões de um serviço (ex.: 4 hidratações) e acompanhe quantas faltam.' },
    { sel: '#pk-new', title: 'Vender pacote', text: 'Escolha a cliente, o serviço, o número de sessões, o valor e se já recebeu ou fica a receber.' },
    { el: parentOf('#view .chip[data-f]'), title: 'Filtros', text: 'Ativos, concluídos, a receber e cancelados.' },
    { el: () => firstOf('#view [data-det]')()?.closest('.card, tr, .pk-card') || firstOf('#view [data-det]')(), title: 'Cada pacote', text: '<b>Agendar</b> marca a próxima sessão já ligada ao pacote (não cobra de novo). <b>Receber</b> dá baixa no pagamento.' },
  ] },
  vales: { title: 'Vales-presente', route: '#/vales', module: 'vales', perm: ['checkout', 'finance'], icon: 'gift', steps: [
    { sel: nav('vales'), title: 'Vales-presente', text: 'Vales com código para dar de presente. O dinheiro entra no caixa na venda; quando a cliente usa, o saldo do vale diminui.' },
    { sel: '#view .kpis', title: 'Resumo', text: 'Quantos vales estão ativos, o saldo que ainda vai ser usado e os pedidos pelo link <b>aguardando Pix</b>.' },
    { sel: '#v-actions .btn-primary', title: 'Vender vale', text: 'Venda no balcão: valor, quem compra, para quem é e a forma de pagamento. O código sai pronto para mandar no WhatsApp.' },
    { sel: '#gc-link', optional: true, title: 'Link para vender', text: 'Copie e divulgue: a cliente escolhe o valor, paga o Pix e manda o comprovante. O vale só vale depois que você confirma.' },
    { el: parentOf('#view .chip[data-f]'), title: 'Filtros', text: 'Ativos, aguardando pagamento, usados, vencidos ou cancelados. Busque por nome ou código.' },
    { el: () => firstOf('#view [data-pay]')() || firstOf('#view [data-det]')(), title: 'Confirmar Pix e detalhes', text: 'Pedido pelo link: confira no banco e toque em <b>Confirmar Pix</b>. Quem comprou recebe o código no WhatsApp. Em <b>Detalhes</b>: usos, reenviar e cancelar (com devolução no caixa).' },
  ] },
  caixa: { title: 'Caixa do dia', route: '#/caixa', module: 'financeiro', perm: ['checkout', 'finance'], icon: 'cash', steps: [
    { sel: nav('caixa'), title: 'Caixa do dia', text: 'Cada pessoa que recebe dinheiro tem o <b>próprio caixa</b>. No fim do dia ela fecha o dela e você confere. Só depois o dia é fechado.' },
    { sel: '#view .ag-date', title: 'Dia', text: 'Veja hoje ou volte para dias anteriores.' },
    { sel: '#cx-mine', title: 'Meu caixa', text: 'Abra com o <b>troco inicial</b> da gaveta. Durante o dia: <b>suprimento</b> (colocou dinheiro), <b>sangria</b> (tirou, com motivo) e <b>entregar dinheiro</b> para a dona. O esperado em cada forma de pagamento aparece sozinho.' },
    { sel: ['#cx-close', '#cx-open', '#cx-mine'], title: 'Fechar meu caixa', text: 'No fim do dia, conte a gaveta e informe quanto tem em cada forma. Se der diferença, o sistema mostra e pede uma observação.' },
    { sel: '#cx-team', title: 'Caixas da equipe', text: 'Só para a administradora: cada atendente, o esperado, o informado e a diferença. Toque em <b>Conferir</b> para ver cada lançamento e confirmar, ou devolver para ela corrigir.' },
    { sel: '#cx-day', title: 'Fechar o dia', text: 'Depois de conferir todos os caixas, feche o dia. Dia fechado <b>trava os lançamentos</b>; só a administradora reabre, e o motivo fica registrado.' },
    { sel: '#cx-hist', title: 'Histórico de diferenças', text: 'Quem fechou com sobra ou falta nos últimos 60 dias, por pessoa.' },
  ] },
  financeiro: { title: 'Financeiro', route: '#/financeiro', module: 'financeiro', perm: 'finance', icon: 'wallet', steps: [
    { sel: nav('financeiro'), title: 'Financeiro', text: 'Tudo que entra e sai do salão. Atendimentos, vendas, sinais, pacotes e comissões entram <b>sozinhos</b>.' },
    { before: tab('resumo'), sel: '#view .tabs', title: 'Abas', text: '<b>Resumo</b> do mês, <b>Lançamentos</b>, <b>A receber</b>, <b>A pagar</b>, <b>Previsão</b> de caixa e <b>Conferência</b>.' },
    { sel: '#view .ag-date', title: 'Mês', text: 'Navegue entre os meses.' },
    { sel: '#view .kpis', title: 'Resumo do mês', text: 'Receitas, despesas, lucro com margem e pendências, comparando com o mês anterior. Embaixo: por forma de pagamento e por categoria.' },
    { sel: '#fi-in', el: () => document.querySelector('#fi-in')?.parentElement, title: '+ Receita e − Despesa', text: 'Para lançar o que não veio da agenda: compra de material, um gasto. Categoria e forma de pagamento são escolhidas em lista.' },
    { before: tab('lancamentos'), el: afterTabs, title: 'Lançamentos', text: 'Cada entrada e saída do mês, com filtro de receitas e despesas. Toque numa linha para editar. Lançamento de dia já fechado fica travado.' },
    { before: tab('receber'), el: afterTabs, title: 'A receber', text: 'O que clientes ainda devem: atendimento fiado, pacote a receber. Toque em <b>Recebido</b> quando pagarem.' },
    { before: tab('pagar'), sel: '#view .kpis', title: 'A pagar', text: '<b>Atrasadas</b> em vermelho, o que vence nos próximos 7 dias, até o fim do mês e o total em aberto.' },
    { sel: '#view .pd-bar', title: 'Filtros e busca', text: 'Veja só as atrasadas, a semana, o mês ou os próximos meses. Busque por conta ou fornecedor.' },
    { sel: '#pd-new', title: 'Nova conta a pagar', text: 'Descrição, valor, vencimento e fornecedor. Em "Repetir": <b>Uma vez</b>, <b>Todo mês</b> (vira conta fixa) ou <b>Parcelado</b>.' },
    { sel: '#pd-bills', title: 'Contas fixas', text: 'Aluguel, luz, internet: o sistema lança sozinho todo mês no dia certo. Se a luz vier diferente, ajuste só aquele mês.' },
    { el: firstOf('#view .pd-list [data-pay]'), title: 'Dar baixa', text: 'Toque em <b>Pago</b> quando pagar. Tocando na linha você edita ou exclui.' },
    { before: tab('previsao'), sel: '#view .fc-grid', title: 'Previsão de caixa', text: 'Quanto deve entrar e sair nos próximos 3 meses. Se algum mês ficar no vermelho, aparece um alerta.' },
    { before: tab('conferencia'), el: afterTabs, title: 'Conferência', text: 'O sistema confere sozinho se a agenda e o caixa batem: atendimento sem pagamento, sinal sem decisão, valores diferentes. Cada item tem o botão para corrigir.' },
  ] },
  comissoes: { title: 'Comissões', route: '#/comissoes', module: 'comissoes', icon: 'percent', steps: [
    { sel: nav('comissoes'), title: 'Comissões', text: 'Quanto cada profissional tem a receber de serviços e de produtos vendidos, com vales e fechamento.' },
    { el: parentOf('#view [data-p]'), title: 'Período', text: 'Semana, quinzenas, mês atual ou anterior, ou datas livres.' },
    { sel: '#c-vale', title: 'Registrar vale', text: 'Adiantamento para a profissional. É descontado sozinho no próximo fechamento.' },
    { el: firstOf('#view [data-pay]'), title: 'Pagar (fechar)', text: 'Confira serviços, produtos, vales e um ajuste se precisar. A despesa entra no caixa e o extrato sai pronto para imprimir ou mandar.' },
    { el: firstOf('#view [data-det]'), title: 'Extrato', text: 'Cada atendimento e venda com o valor da comissão. Errou? No extrato do fechamento tem <b>Desfazer fechamento</b>.' },
  ] },
  relatorios: { title: 'Relatórios', route: '#/relatorios', icon: 'chart', steps: [
    { sel: nav('relatorios'), title: 'Relatórios', text: 'Faturamento, serviços mais vendidos, desempenho de cada profissional, faltas e horários mais cheios.' },
    { el: parentOf('#view [data-p]'), title: 'Período', text: 'Hoje, semana, mês ou datas livres.' },
    { sel: '#r-pro', el: () => document.querySelector('#r-pro')?.closest('.r-filters') || document.querySelector('#r-pro'), title: 'Filtros', text: 'Uma profissional, um serviço, uma forma de pagamento e <b>com ou sem dinheiro</b>. Tudo que aparece embaixo e na exportação respeita os filtros.' },
    { sel: '#r-xlsx', el: () => document.querySelector('#r-xlsx')?.parentElement, title: 'Exportar', text: '<b>Excel</b> (uma aba para cada assunto), <b>PDF</b> (para imprimir ou salvar) e CSV.' },
    { before: rtab('geral'), sel: '#view [data-rt]', el: () => document.querySelector('#view [data-rt]')?.parentElement, title: 'Abas', text: 'Visão geral, Recebimentos, Descontos, Produtos e Caixa.' },
    { before: rtab('recebimentos'), sel: '#view .kpis', title: 'Recebimentos', text: 'Quanto entrou, taxas de cartão, quanto foi em dinheiro e as parcelas. Por forma de pagamento, dia a dia e cada pagamento.' },
    { before: rtab('descontos'), el: () => document.querySelector('#view .tabs')?.nextElementSibling, title: 'Descontos e cortesias', text: 'Quanto foi dado de desconto, por motivo e por profissional.' },
    { before: rtab('produtos'), el: () => document.querySelector('#view .tabs')?.nextElementSibling, title: 'Produtos', text: 'Mais vendidos, quem vendeu e o custo de material de cada serviço.' },
    { before: rtab('caixa'), el: () => document.querySelector('#view .tabs')?.nextElementSibling, title: 'Caixa', text: 'Os dias fechados e o fechamento de cada atendente, com as diferenças.' },
    { before: rtab('geral'), sel: '#sat', title: 'Satisfação', text: 'Notas da pesquisa pós-atendimento. Avaliações baixas ficam em destaque; depois de falar com a cliente, marque como tratada.' },
  ] },
  equipe: { title: 'Equipe', route: '#/equipe', perm: 'team', icon: 'team', steps: [
    { sel: nav('equipe'), title: 'Equipe', text: 'As profissionais do salão, os horários de cada uma e quem pode ver o quê.' },
    { sel: '#eq-new', title: 'Nova profissional', text: 'Abre a ficha da profissional. Vamos ver uma já cadastrada.' },
    { before: seq(closeModals, click('#view [data-edit]'), mtab('perfil')), el: inModal('[data-pane="perfil"]'), title: 'Perfil', text: 'Nome, foto, cargo, WhatsApp e a cor dela na agenda.' },
    { sel: '.modal [name=active]', el: fieldOf('active'), title: 'Ativa', text: 'Desligue quando ela sair ou entrar de férias longas: some da agenda e do agendamento online, mas o histórico fica.' },
    { before: mtab('servicos'), el: inModal('[data-pane="servicos"]'), title: 'Serviços e comissão', text: 'Marque os serviços que ela faz e a comissão: uma padrão ou <b>diferente por serviço</b>, e a comissão de produtos.' },
    { before: mtab('horarios'), el: inModal('[data-pane="horarios"]'), title: 'Horários e folgas', text: 'Dias e horários de trabalho, intervalo e <b>exceções</b> (folga, curso, horário diferente num dia). O agendamento online respeita tudo isso.' },
    { before: closeModals, el: firstOf('#view [data-gal]'), module: 'galeria', title: 'Trabalhos', text: 'Fotos dos trabalhos dela (até 30), que aparecem na página de agendamento em <b>Nossos trabalhos</b>. São comprimidas no celular e não custam nada.' },
    { el: firstOf('#view [data-gcal]'), module: 'gcal', title: 'Google Agenda', text: 'Liga a agenda dela ao Google Agenda do celular: cada horário marcado, remarcado ou cancelado aparece lá em até 1 minuto.' },
    { before: closeModals, el: firstOf('#view [data-acc]'), title: 'Acesso', text: 'Cria o login da profissional e escolhe as permissões. Por padrão ela vê só a própria agenda e comissões, nunca o financeiro do salão.' },
  ] },
  servicos: { title: 'Serviços', route: '#/servicos', perm: 'catalog', icon: 'scissors', steps: [
    { sel: nav('servicos'), title: 'Serviços e preços', text: 'O catálogo que aparece no agendamento online e no menu do WhatsApp. Mudou aqui, muda lá na hora.' },
    { el: firstOf('#view [data-s]'), title: 'Editar', text: 'Toque no serviço para alterar. Vamos abrir um.' },
    { before: seq(closeModals, click('#view [data-s]')), el: fieldOf('price'), title: 'Preço e duração', text: 'Preço ("a partir de" quando varia), duração e retorno ideal em dias (para lembrar a cliente de voltar).' },
    { sel: '#sf-prods', el: () => document.querySelector('#sf-prods')?.closest('.field, .stack, div'), title: 'Material usado', text: 'Quanto de cada produto o serviço gasta. Baixa do estoque sozinho e mostra o custo e o lucro do serviço.' },
    { sel: '.modal [name=intake]', el: fieldOf('intake'), title: 'Pede ficha (anamnese)', text: 'Para química, coloração e afins: a cliente responde as perguntas ao agendar.' },
    { sel: '.modal [name=online]', el: fieldOf('online'), title: 'Agendamento online', text: 'Desmarque para o serviço só ser marcado pelo salão.' },
  ] },
  estoque: { title: 'Estoque', route: '#/estoque', module: 'estoque', icon: 'box', steps: [
    { sel: nav('estoque'), title: 'Estoque', text: 'Produtos de uso e de venda, com alerta de estoque baixo.' },
    { sel: '#pr-new', title: 'Novo produto', text: 'Nome, embalagem (frasco de 1 L, bisnaga de 60 g...), mínimo para avisar, custo e preço de venda.' },
    { el: () => firstOf('#view [data-in]')()?.parentElement, title: 'Entrada e saída', text: '<b>+</b> registra compra, <b>−</b> registra uso ou perda. Material de serviço e produtos vendidos baixam sozinhos.' },
    { sel: '#pr-sell', title: 'Vender produto', text: 'Venda avulsa, sem atendimento. Vamos abrir.' },
    { before: seq(closeModals, click('#pr-sell')), sel: '#sl-lines', el: () => document.querySelector('#sl-prod')?.closest('div'), title: 'Produtos da venda', text: 'Adicione os produtos e as quantidades. Escolha quem vendeu para entrar na comissão.' },
    { sel: '#sl-pay', title: 'Pagamento', text: 'Igual ao do atendimento: Pix, dinheiro com troco, cartão com parcelas ou dividido. Entra no caixa de quem vendeu.' },
    { before: seq(closeModals, click('#view [data-p]')), sel: '.modal [name=size]', el: fieldOf('size'), title: 'Produto fracionado', text: 'Informe o tamanho da embalagem (ex.: 1000 ml). Assim o serviço gasta só uma parte e o estoque mostra quanto sobra.' },
    { sel: '.modal .pf-hist', title: 'Histórico do produto', text: 'Cada entrada, saída, uso em atendimento e venda, com data e quem fez.' },
  ] },
  whatsapp: { title: 'WhatsApp', route: '#/whatsapp', module: 'whatsapp', perm: 'whatsapp', icon: 'whatsapp', steps: [
    { sel: nav('whatsapp'), title: 'WhatsApp', text: 'As mensagens automáticas e o atendimento do salão.' },
    { before: tab('conexao'), sel: '#view .tabs', title: 'Abas', text: '<b>Conexão</b>, <b>Atendimento</b> (menu automático), <b>Automações</b>, <b>Mensagens</b>, <b>Campanhas</b> e <b>Histórico</b>.' },
    { el: afterTabs, title: 'Conexão', text: 'Toque em <b>Conectar</b> e leia o QR code com o celular do salão (WhatsApp → Aparelhos conectados). Fica conectado direto.' },
    { before: tab('atendimento'), el: rowOf('[data-wa="menu"]'), title: 'Menu automático', text: 'Quando a cliente escreve, responde na hora: 1 serviços e preços, 2 agendar, 3 meus horários, 4 endereço, 5 falar com a equipe.' },
    { sel: '#view .wa-phone', title: 'Celular de teste', text: 'Converse como se fosse a cliente e veja exatamente o que ela recebe. Nada é enviado de verdade.' },
    { el: () => document.querySelector('#view [data-resume]')?.closest('.card'), title: 'Conversas com a equipe', text: 'Quem pediu para falar com alguém. O robô fica em silêncio nessa conversa. Quando terminar, toque em <b>Devolver ao robô</b>.' },
    { before: tab('automacoes'), el: rowOf('[data-wa="enabled"]'), title: 'Automações', text: 'Liga ou desliga cada mensagem: confirmação, lembrete na véspera (a cliente responde 1 ou 2), lembrete no dia, pós-atendimento com pesquisa, aniversário, retorno e lista de espera.' },
    { before: tab('mensagens'), sel: '#tp-t', title: 'Textos das mensagens', text: 'Escolha a mensagem e edite com o jeito do salão. Palavras entre chaves, como {nome} e {hora}, são trocadas sozinhas.' },
    { before: tab('campanhas'), el: afterTabs, title: 'Campanhas', text: 'Mande uma mensagem para um grupo de clientes (sumidas, aniversariantes, uma etiqueta), com envio aos poucos para não bloquear o número.' },
    { before: tab('historico'), el: afterTabs, title: 'Histórico', text: 'Tudo que foi enviado e recebido, com erros e respostas das clientes.' },
  ] },
  config: { title: 'Configurações', route: '#/config', perm: 'settings', icon: 'settings', steps: [
    { sel: nav('config'), title: 'Configurações', text: 'As regras do salão, separadas em abas.' },
    { before: tab('salao'), sel: '#cfg', title: 'Salão', text: 'Nome, WhatsApp, endereço, Instagram e link de avaliação do Google. Aparecem no agendamento online e nas mensagens.' },
    { before: tab('online'), el: afterTabs, title: 'Agendamento online', text: 'Antecedência mínima, até quantos dias à frente, intervalo entre horários e até quantas horas antes a cliente ainda pode cancelar sozinha.' },
    { sel: '#cfg-links', optional: true, module: 'online', title: 'Links prontos e QR code', text: 'Link geral, <b>um por profissional</b>, um por serviço e o do vale-presente, todos com botão de copiar. O QR code é para imprimir na recepção. Embaixo, como colocar na bio e nos Stories do Instagram.' },
    { before: tab('sinal'), el: afterTabs, title: 'Sinal via Pix', text: 'Cobra um valor adiantado para reduzir faltas. Informe a chave Pix e confira no QR de teste. Com Mercado Pago a confirmação é automática; no Pix manual, você aprova o comprovante.' },
    { before: tab('pagamentos'), el: afterTabs, title: 'Pagamentos e taxas', text: 'A taxa da maquininha em cada forma (débito, crédito à vista e parcelado). Ela é descontada sozinha no financeiro.' },
    { before: tab('fidelidade'), when: (app) => app.has('fidelidade') || app.has('vales'), el: afterTabs, title: 'Fidelidade e vales', text: '<b>Cashback</b>: a porcentagem que a cliente ganha, em quantos dias vence e quanto da conta pode pagar com ele. <b>Vale-presente</b>: valores, validade e venda pelo link.' },
    { before: tab('listas'), el: afterTabs, title: 'Listas e etiquetas', text: 'Categorias de receita e despesa, formas de pagamento, fornecedores e etiquetas. Viram as opções dos formulários, sem precisar digitar.' },
    { before: tab('ficha'), el: afterTabs, title: 'Ficha de anamnese', text: 'As perguntas que a cliente responde antes de serviços químicos. Dá para mudar, tirar e criar perguntas.' },
    { before: tab('feriados'), el: afterTabs, title: 'Feriados e fechamentos', text: 'Dias em que o salão não abre. Somem do agendamento online.' },
    { before: tab('unidades'), module: 'unidades', el: afterTabs, title: 'Unidades', text: 'Cadastre as filiais. Com duas ou mais, a cliente escolhe a unidade no agendamento online e a agenda ganha um filtro por unidade.' },
    { before: tab('backup'), el: afterTabs, title: 'Backup', text: 'Baixe uma cópia de tudo para guardar.' },
    { sel: '#bk-auto', optional: true, module: 'backup', title: 'Backup automático', text: 'Todo dia de madrugada o servidor guarda uma cópia, e as dos <b>últimos 30 dias</b> ficam aqui. Dá para fazer um agora ou restaurar uma data; antes de restaurar, o estado atual é guardado.' },
    { before: tab('conta'), el: afterTabs, title: 'Minha conta', text: 'Seu nome e a troca de senha.' },
    { sel: '#acc-push', optional: true, module: 'push', title: 'Notificações no celular', text: 'Ligue para receber avisos de <b>novo agendamento online</b>, <b>cancelamento</b> e <b>comprovante de Pix</b>, mesmo com o app fechado. No iPhone, adicione o app à tela de início antes.' },
    { before: tab('plano'), el: afterTabs, title: 'Plano', text: 'O que está incluído no seu plano.' },
  ] },
  ajuda: { title: 'Manual', route: '#/ajuda', icon: 'book', steps: [
    { sel: nav('ajuda'), title: 'Manual', text: 'Ficou com dúvida? O manual explica cada tela passo a passo, com busca e perguntas frequentes.' },
    { sel: '#man-tours', title: 'Tour rápido e explicação de cada tela', text: 'Aqui você refaz o tour rápido ou escolhe uma tela para ver a explicação completa dela. As telas que você já viu ficam marcadas.' },
  ] },
};
export const TOUR_ORDER = ['inicio', 'agenda', 'comprovantes', 'espera', 'clientes', 'pacotes', 'vales', 'caixa', 'financeiro', 'comissoes', 'relatorios', 'equipe', 'servicos', 'estoque', 'whatsapp', 'config', 'ajuda'];

const perms = (app, p) => !p || [].concat(p).some((k) => app.can(k));
const allowedTour = (app, t) => (!t.module || app.has(t.module)) && perms(app, t.perm);
function stepsOf(app, id) {
  const t = SCREEN_TOURS[id]; if (!t || !allowedTour(app, t)) return [];
  return t.steps.filter((s) => (!s.module || app.has(s.module)) && (!s.when || s.when(app))).map((s) => ({ ...s, screen: t.title, chapter: id, route: t.route }));
}
export const hasScreenTour = (app, id) => stepsOf(app, id).length > 1;

// ---------- tempo estimado ----------
const words = (s) => `${s.title} ${s.text}`.replace(/<[^>]+>/g, ' ').split(/\s+/).filter(Boolean).length;
/** Segundos para ler um passo com calma no celular (~150 palavras por minuto) + olhar o destaque e tocar. */
export const stepSecs = (s) => Math.round(5 + words(s) / 2.5 + (s.before ? 1.5 : 0));
export const secsOf = (steps) => steps.reduce((t, s) => t + stepSecs(s), 0);
export const fmtMin = (sec) => (sec < 60 ? 'menos de 1 min' : `${Math.round(sec / 60)} min`);

// ---------- progresso salvo (capítulos feitos e onde parou) ----------
const pkey = (app) => `jz_tour2_${app.S.user?.uid || 'x'}`;
export function tourProgress(app) { try { return { done: {}, at: null, ...JSON.parse(localStorage.getItem(pkey(app)) || '{}') }; } catch { return { done: {}, at: null }; } }
const saveProgress = (app, p) => { try { localStorage.setItem(pkey(app), JSON.stringify(p)); } catch {} };

/** Capítulos que esta pessoa pode ver, com passos e tempo. */
export function tourChapters(app) {
  const p = tourProgress(app);
  return TOUR_ORDER.map((id) => ({ id, ...SCREEN_TOURS[id], steps: stepsOf(app, id) }))
    .filter((c) => c.steps.length).map((c) => ({ ...c, secs: secsOf(c.steps), done: !!p.done[c.id] }));
}
const INTRO = { title: 'Bem-vinda ao seu sistema! 💕', text: 'Vamos passar por <b>cada tela</b>, abrir as janelas e mostrar cada botão. Nada é salvo durante o tour.<br><br>Use <b>Próximo</b> (ou as setas do teclado). <b>Próxima tela</b> pula para o capítulo seguinte. Se sair no meio, dá para <b>continuar de onde parou</b> no Manual.' };
const OUTRO = { title: 'Pronto! 🎉', route: '#/inicio', text: 'Agora você conhece o sistema. Em cada tela, o botão <b>?</b> no alto revê o tour só daquela tela. O manual completo e os capítulos ficam em <b>Manual</b>, no menu.' };
export const fullTourSteps = (app) => [INTRO, ...tourChapters(app).flatMap((c) => c.steps), OUTRO];
export const fullTourSecs = (app) => secsOf(fullTourSteps(app));

function track(app, steps, mode) {
  return (i) => {
    const p = tourProgress(app); const s = steps[i];
    if (s?.chapter) {
      const lastOfCh = !steps.slice(i + 1).some((x) => x.chapter === s.chapter);
      if (lastOfCh) p.done[s.chapter] = Date.now();
    }
    if (mode === 'full') p.at = i > 0 && i < steps.length - 1 ? { i, n: steps.length, chapter: s?.chapter || null } : null;
    saveProgress(app, p);
  };
}

/** Tour completo: passa por todas as telas liberadas no plano e para a pessoa. resume=true continua de onde parou. */
export function panelTour(app, { resume = false } = {}) {
  APP = app;
  const steps = fullTourSteps(app);
  const p = tourProgress(app);
  let start = 0;
  if (resume && p.at) start = Math.max(0, steps.findIndex((s) => s.chapter === p.at.chapter)); // volta ao começo do capítulo (as janelas abrem de novo)
  startTour(steps, { start, onStep: track(app, steps, 'full'), onEnd: () => { try { localStorage.setItem(`jz_tour_${app.S.user?.uid}`, '1'); } catch {} } });
}
/** Tour de uma tela só (botão ? no alto, ou um capítulo no Manual). */
export function screenTour(app, id) {
  APP = app;
  const steps = stepsOf(app, id);
  if (steps.length) startTour(steps, { onStep: track(app, steps, 'screen') });
}

// ---------------------------------------------------------------------------
// Tour rápido do primeiro acesso (2 a 3 min), diferente para cada tipo de acesso.
// A explicação completa de cada tela fica no botão ? (e nos capítulos do Manual).
// ---------------------------------------------------------------------------
export const roleOf = (app) => (app.S.isAdmin ? 'admin' : app.S.me?.role === 'profissional' ? 'profissional' : 'recepcao');
const Q = {
  hello: (who) => ({ title: `Oi, ${who}! 💕`, text: 'Em poucos minutos você vê o essencial do dia a dia. Nada é salvo durante o tour. Depois, o botão <b>?</b> de cada tela explica aquela tela por completo.' }),
  help: { route: '#/inicio', sel: '#tour-btn', title: 'Ficou com dúvida? Toque no ?', text: 'Em qualquer tela, o <b>?</b> explica tudo daquela tela, passo a passo. O <b>Manual</b>, no menu, tem o passo a passo escrito, perguntas frequentes e os vídeos.' },
  end: { route: '#/inicio', title: 'Pronto! 🎉', text: 'É isso. Quando quiser aprender uma tela a fundo, toque no <b>?</b> dela.' },
};
const pick = (id, ...titles) => () => (SCREEN_TOURS[id]?.steps || []).filter((s) => titles.includes(s.title)).map((s) => ({ ...s, route: SCREEN_TOURS[id].route, screen: SCREEN_TOURS[id].title }));
const QUICK = {
  admin: [
    pick('inicio', 'Indicadores'),
    pick('agenda', 'Os horários', 'Novo agendamento: cliente', 'Horário aberto'),
    pick('caixa', 'Caixas da equipe', 'Fechar o dia'),
    pick('equipe', 'Acesso'),
    pick('inicio', 'Link de agendamento', 'Primeiros passos'),
  ],
  recepcao: [
    pick('agenda', 'Os horários', 'Novo agendamento: cliente', 'Horário aberto', 'Valor e desconto', 'Como ela pagou'),
    pick('clientes', 'Buscar', 'Ficha da cliente'),
    pick('caixa', 'Meu caixa', 'Fechar meu caixa'),
  ],
  profissional: [
    pick('agenda', 'Agenda', 'Os horários', 'Novo agendamento: cliente', 'Horário aberto'),
    pick('clientes', 'Ficha da cliente'),
    pick('comissoes', 'Comissões', 'Extrato'),
    pick('inicio', 'Metas do mês'),
  ],
};
export function quickSteps(app) {
  APP = app;
  const r = roleOf(app);
  const first = (app.S.me?.name || '').split(' ')[0] || 'tudo bem';
  const body = QUICK[r].flatMap((f) => f()).filter((s) => { const id = Object.keys(SCREEN_TOURS).find((k) => SCREEN_TOURS[k].route === s.route && SCREEN_TOURS[k].title === s.screen); return (!id || allowedTour(app, SCREEN_TOURS[id])) && (!s.module || app.has(s.module)) && (!s.when || s.when(app)); });
  return [Q.hello(first), ...body, Q.help, Q.end];
}
export const quickSecs = (app) => secsOf(quickSteps(app));
/** Tour do primeiro acesso. */
export function quickTour(app) {
  const steps = quickSteps(app);
  startTour(steps, { onEnd: () => { try { localStorage.setItem(`jz_tour_${app.S.user?.uid}`, '1'); } catch {} } });
}
