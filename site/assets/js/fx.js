import { LOGO_INTRO } from './brand-art.js';
// Efeitos visuais leves (abertura, confete, entrada em cascata). Tudo respeita "reduzir movimento".
export const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** Tela de abertura com o monograma. Aparece uma vez por sessão; some sozinha quando a página fica pronta. */
export function intro({ name = 'July Zanin', sub = 'Studio de Beleza', key = 'jz_intro', art = false } = {}) {
  let seen = false; try { seen = !!sessionStorage.getItem(key); sessionStorage.setItem(key, '1'); } catch {}
  if (seen || reduced()) return { done: () => {} };
  const ini = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
  const el = document.createElement('div');
  el.className = 'fx-intro'; el.setAttribute('aria-hidden', 'true');
  if (art) el.classList.add('fx-art');
  el.innerHTML = art ? `<div class="fx-glow"></div>${LOGO_INTRO}` : `<div class="fx-glow"></div><div class="fx-mark"><svg viewBox="0 0 120 120"><circle class="fx-ring" cx="60" cy="60" r="54"/></svg><span>${ini}</span></div>
    <div class="fx-name">${[...name].map((ch, i) => `<i style="--d:${0.35 + i * 0.035}s">${ch === ' ' ? '&nbsp;' : ch}</i>`).join('')}</div><div class="fx-sub">${sub}</div>`;
  document.body.appendChild(el);
  const t0 = performance.now();
  let closed = false;
  const done = () => {
    if (closed) return; closed = true;
    const wait = Math.max(0, (art ? 2050 : 1150) - (performance.now() - t0));
    setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 650); }, wait);
  };
  setTimeout(done, art ? 3400 : 2600); // garantia: nunca prende a tela
  return { done };
}

/** Confete rosa delicado (canvas). */
export function confetti({ count = 120, colors = ['#E8A3BD', '#C2557A', '#F6C9D8', '#F3D9A4', '#FFFFFF', '#D98AA8'] } = {}) {
  if (reduced()) return;
  const c = document.createElement('canvas'); c.className = 'fx-confetti';
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const W = innerWidth, H = innerHeight; c.width = W * dpr; c.height = H * dpr;
  document.body.appendChild(c);
  const ctx = c.getContext('2d'); ctx.scale(dpr, dpr);
  const parts = Array.from({ length: count }, (_, i) => {
    const side = i % 2 ? 1 : -1;
    return { x: W / 2 + side * (W * 0.18), y: H * 0.42, vx: side * -(2 + Math.random() * 6) + (Math.random() - 0.5) * 4, vy: -(7 + Math.random() * 7), r: 4 + Math.random() * 5, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 0.3, c: colors[i % colors.length], shape: i % 3 };
  });
  const t0 = performance.now();
  const frame = (t) => {
    const k = (t - t0) / 1000;
    ctx.clearRect(0, 0, W, H);
    for (const p of parts) {
      p.vy += 0.28; p.vx *= 0.99; p.x += p.vx; p.y += p.vy; p.rot += p.vr;
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.globalAlpha = Math.max(0, 1 - k / 2.6); ctx.fillStyle = p.c;
      if (p.shape === 0) { ctx.beginPath(); ctx.arc(0, 0, p.r * 0.6, 0, 6.3); ctx.fill(); }
      else if (p.shape === 1) ctx.fillRect(-p.r / 2, -p.r / 4, p.r, p.r / 2);
      else { ctx.beginPath(); ctx.moveTo(0, -p.r * 0.7); ctx.bezierCurveTo(p.r, -p.r, p.r * 0.6, p.r * 0.5, 0, p.r * 0.7); ctx.bezierCurveTo(-p.r * 0.6, p.r * 0.5, -p.r, -p.r, 0, -p.r * 0.7); ctx.fill(); }
      ctx.restore();
    }
    if (k < 2.8) requestAnimationFrame(frame); else c.remove();
  };
  requestAnimationFrame(frame);
}

/** Entrada em cascata dos itens (cada um recebe um pequeno atraso). */
export function stagger(root, sel, { step = 35, max = 14 } = {}) {
  if (!root || reduced()) return;
  root.querySelectorAll(sel).forEach((el, i) => { el.classList.add('fx-in'); el.style.setProperty('--fx-d', `${Math.min(i, max) * step}ms`); });
}

/** Brilho que sai do ponto tocado (botões de escolha). */
export function ripple(el, ev) {
  if (!el || reduced()) return;
  const r = el.getBoundingClientRect();
  const s = document.createElement('span'); s.className = 'fx-ripple';
  const x = (ev?.clientX ?? r.left + r.width / 2) - r.left, y = (ev?.clientY ?? r.top + r.height / 2) - r.top;
  s.style.left = `${x}px`; s.style.top = `${y}px`;
  el.appendChild(s); setTimeout(() => s.remove(), 600);
}
