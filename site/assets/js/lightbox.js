// Visualizador de fotos em tela cheia (painel e página pública)
import { esc } from './util.js';
import { icon } from './ui.js';

export function lightbox(list, i, db) {
  const el = document.createElement('div');
  el.className = 'lb'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Foto');
  document.body.appendChild(el);
  const show = async () => {
    const g = list[i];
    el.innerHTML = `<button class="lb-x" aria-label="Fechar">${icon('x', 22)}</button>${list.length > 1 ? `<button class="lb-p" aria-label="Anterior">${icon('chevL', 26)}</button><button class="lb-n" aria-label="Próxima">${icon('chevR', 26)}</button>` : ''}
      <figure><img src="${g.thumb}" alt="${esc(g.caption || 'Trabalho')}">${g.caption || g.proName ? `<figcaption>${esc(g.caption || '')}${g.proName ? `<span>${esc(g.proName)}</span>` : ''}</figcaption>` : ''}</figure><div class="lb-c">${i + 1} / ${list.length}</div>`;
    el.querySelector('.lb-x').onclick = close;
    el.querySelector('.lb-p')?.addEventListener('click', (e) => { e.stopPropagation(); i = (i - 1 + list.length) % list.length; show(); });
    el.querySelector('.lb-n')?.addEventListener('click', (e) => { e.stopPropagation(); i = (i + 1) % list.length; show(); });
    const full = g._full || await db.get('galleryFull', g.id).then((d) => d?.data).catch(() => null);
    if (full) { g._full = full; const img = el.querySelector('img'); if (img && list[i] === g) img.src = full; }
  };
  const key = (e) => { if (['Escape', 'ArrowLeft', 'ArrowRight'].includes(e.key)) { e.stopImmediatePropagation(); e.preventDefault(); } if (e.key === 'Escape') close(); else if (e.key === 'ArrowLeft') el.querySelector('.lb-p')?.click(); else if (e.key === 'ArrowRight') el.querySelector('.lb-n')?.click(); };
  let x0 = null;
  el.addEventListener('touchstart', (e) => { x0 = e.touches[0].clientX; }, { passive: true });
  el.addEventListener('touchend', (e) => { if (x0 == null) return; const dx = e.changedTouches[0].clientX - x0; x0 = null; if (Math.abs(dx) > 50) el.querySelector(dx > 0 ? '.lb-p' : '.lb-n')?.click(); });
  el.addEventListener('click', (e) => { if (e.target === el) close(); });
  function close() { document.removeEventListener('keydown', key, true); el.remove(); }
  document.addEventListener('keydown', key, true);
  show();
}
