// Tour guiado: destaca partes da tela, uma de cada vez, com explicação curta.
import { esc } from './util.js';

const visible = (el) => { if (!el) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.right > 4 && r.left < window.innerWidth - 4 && getComputedStyle(el).visibility !== 'hidden'; };
let active = null;

/**
 * steps: [{ sel?: 'css' (ou lista de alternativas), route?: '#/agenda', title, text }]
 * Se o elemento não estiver na tela (ex.: menu fechado no celular), a explicação aparece no centro.
 */
export function startTour(steps, { onEnd } = {}) {
  endTour();
  let i = 0;
  const root = document.createElement('div');
  root.className = 'tour'; root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true');
  root.innerHTML = '<div class="tour-spot"></div><div class="tour-pop" tabindex="-1"></div>';
  document.body.appendChild(root);
  const spot = root.querySelector('.tour-spot'), pop = root.querySelector('.tour-pop');
  const find = (s) => { for (const sel of [].concat(s.sel || [])) { const el = [...document.querySelectorAll(sel)].find(visible); if (el) return el; } return null; };
  const place = () => {
    const s = steps[i]; const el = find(s);
    const vw = window.innerWidth, vh = window.innerHeight;
    if (el) {
      el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      const r = el.getBoundingClientRect(); const pad = 6;
      Object.assign(spot.style, { display: 'block', left: `${r.left - pad}px`, top: `${r.top - pad}px`, width: `${r.width + pad * 2}px`, height: `${r.height + pad * 2}px` });
      const pw = Math.min(340, vw - 24); pop.style.width = `${pw}px`;
      const ph = pop.offsetHeight || 180;
      let left = r.right + 16, top = r.top;
      if (left + pw > vw - 12) { left = Math.max(12, Math.min(r.left, vw - pw - 12)); top = r.bottom + 14; if (top + ph > vh - 12) top = Math.max(12, r.top - ph - 14); }
      if (top + ph > vh - 12) top = Math.max(12, vh - ph - 12);
      Object.assign(pop.style, { left: `${left}px`, top: `${top}px`, transform: 'none' });
      root.classList.remove('centered');
    } else {
      spot.style.display = 'none';
      pop.style.width = `${Math.min(380, vw - 24)}px`;
      Object.assign(pop.style, { left: '50%', top: '50%', transform: 'translate(-50%, -50%)' });
      root.classList.add('centered');
    }
  };
  const show = async () => {
    const s = steps[i];
    if (s.route && location.hash.split('?')[0] !== s.route) { location.hash = s.route; await new Promise((r) => setTimeout(r, 350)); }
    pop.innerHTML = `<div class="tour-n">${i + 1} de ${steps.length}</div><h3>${esc(s.title)}</h3><p>${s.text}</p>
      <div class="tour-dots">${steps.map((_, k) => `<span class="${k === i ? 'on' : ''}"></span>`).join('')}</div>
      <div class="tour-b"><button class="btn btn-ghost btn-sm" data-t="skip">${i === steps.length - 1 ? 'Fechar' : 'Pular tour'}</button><span class="grow"></span>${i ? '<button class="btn btn-soft btn-sm" data-t="prev">Voltar</button>' : ''}<button class="btn btn-primary btn-sm" data-t="next">${i === steps.length - 1 ? 'Concluir' : 'Próximo'}</button></div>`;
    place(); requestAnimationFrame(place);
    pop.querySelector('[data-t="next"]').focus();
  };
  const go = (d) => { i += d; if (i < 0) i = 0; if (i >= steps.length) return endTour(true); show(); };
  root.addEventListener('click', (e) => {
    const t = e.target.closest('[data-t]')?.dataset.t;
    if (t === 'next') go(1); else if (t === 'prev') go(-1); else if (t === 'skip') endTour(false);
  });
  const key = (e) => { if (e.key === 'Escape') endTour(false); else if (e.key === 'ArrowRight') go(1); else if (e.key === 'ArrowLeft') go(-1); };
  const re = () => place();
  window.addEventListener('keydown', key); window.addEventListener('resize', re); window.addEventListener('scroll', re, true);
  active = { root, done: (completed) => { window.removeEventListener('keydown', key); window.removeEventListener('resize', re); window.removeEventListener('scroll', re, true); root.remove(); onEnd?.(completed); } };
  show();
}
export function endTour(completed = false) { if (active) { const a = active; active = null; a.done(completed); } }
export const tourActive = () => !!active;

/** Tour de boas-vindas do painel. */
export function panelTour(app) {
  const nav = (id) => [`.nav a[href="#/${id}"]`, `#bnav a[href="#/${id}"]`];
  const steps = [
    { title: 'Bem-vinda ao seu sistema! 💕', text: 'Em 1 minuto você conhece as partes principais. Use <b>Próximo</b> ou as setas do teclado. Dá para sair quando quiser.' },
    { sel: nav('inicio'), route: '#/inicio', title: 'Início', text: 'O resumo do dia: horários de hoje, quanto entrou, quem ainda não confirmou e os avisos importantes (contas vencendo, sinal para decidir, estoque baixo).' },
    { sel: ['#v-actions .btn-primary', '.top .btn-primary'], route: '#/inicio', title: 'Novo agendamento', text: 'Marque um horário em segundos: cliente, serviço, profissional e horário livre. Se a cliente for nova, o cadastro é criado junto.' },
    { sel: nav('agenda'), title: 'Agenda', text: 'Veja o dia de toda a equipe lado a lado, a semana de uma profissional ou a lista. Clique num espaço vazio para agendar ali e num horário para confirmar, finalizar ou remarcar.' },
    { sel: nav('clientes'), title: 'Clientes', text: 'Ficha completa de cada cliente: histórico, quanto gastou, anamnese, fotos de antes e depois e alertas (alergias, preferências).' },
    ...(app.can('finance') && app.has('financeiro') ? [{ sel: nav('financeiro'), title: 'Financeiro', text: 'Tudo que entra e sai. Os atendimentos finalizados entram sozinhos. Aqui também ficam as <b>contas a pagar e a receber</b>, as contas fixas e a previsão de caixa.' }] : []),
    ...(app.can('whatsapp') && app.has('whatsapp') ? [{ sel: nav('whatsapp'), title: 'WhatsApp', text: 'Confirmações, lembretes e o <b>menu automático</b> que responde preços, horários e endereço. Em "Atendimento" você testa como a cliente vê.' }] : []),
    ...(app.can('settings') ? [{ sel: nav('config'), title: 'Configurações', text: 'Dados do salão, regras do agendamento online, sinal via Pix, ficha de anamnese, feriados e backup.' }] : []),
    { sel: nav('ajuda'), title: 'Manual', text: 'Ficou com dúvida? O <b>Manual</b> explica cada tela passo a passo, com busca e perguntas frequentes. Você pode refazer este tour por lá.' },
  ];
  startTour(steps, { onEnd: () => { try { localStorage.setItem(`jz_tour_${app.S.user?.uid}`, '1'); } catch {} } });
}
