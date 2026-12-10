// Formulário de anamnese (usado no painel e no link público)
import { esc } from './util.js';

export function anamnesisFields(qs, answers = {}) {
  return qs.map((q) => {
    const a = answers[q.id] || {};
    if (q.type === 'text') return `<label class="field"><span>${esc(q.q)}</span><textarea name="an_${q.id}" rows="2">${esc(a.v || '')}</textarea></label>`;
    return `<div class="an-q" data-q="${q.id}"><div class="an-qt">${esc(q.q)}</div>
      <div class="seg an-seg"><button type="button" data-v="nao" class="${a.v === 'nao' ? 'on' : ''}">Não</button><button type="button" data-v="sim" class="${a.v === 'sim' ? 'on' : ''}">Sim</button></div>
      ${q.detail ? `<input name="an_${q.id}_d" class="an-detail ${a.v === 'sim' ? '' : 'hidden'}" placeholder="Qual? Conte um pouco" value="${esc(a.d || '')}">` : ''}</div>`;
  }).join('');
}
export function bindAnamnesis(root) {
  root.querySelectorAll('.an-q').forEach((box) => box.querySelectorAll('[data-v]').forEach((b) => b.onclick = () => {
    box.querySelectorAll('[data-v]').forEach((x) => x.classList.toggle('on', x === b));
    box.dataset.v = b.dataset.v;
    box.querySelector('.an-detail')?.classList.toggle('hidden', b.dataset.v !== 'sim');
  }));
  root.querySelectorAll('.an-q').forEach((box) => { const on = box.querySelector('[data-v].on'); if (on) box.dataset.v = on.dataset.v; });
}
export function readAnamnesis(root, qs) {
  const answers = {}; const missing = [];
  for (const q of qs) {
    if (q.type === 'text') { const v = root.querySelector(`[name="an_${q.id}"]`)?.value.trim() || ''; if (v) answers[q.id] = { v: v.slice(0, 500) }; continue; }
    const box = root.querySelector(`.an-q[data-q="${q.id}"]`);
    const v = box?.dataset.v;
    if (!v) { missing.push(q); continue; }
    const d = root.querySelector(`[name="an_${q.id}_d"]`)?.value.trim() || '';
    answers[q.id] = v === 'sim' && d ? { v, d: d.slice(0, 300) } : { v };
  }
  return { answers, missing };
}
