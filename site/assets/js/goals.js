// Metas da equipe: meta de faturamento do mês para o salão e para cada profissional, com progresso e ritmo.
// Documento goals/{AAAA-MM}: { salon: valor, pros: { proId: valor } }.
import { S, app } from './app.js';
import { esc, money, today, monthStart, monthEnd, addDays, addMonths, sum, round2, firstName, parseMoney, MONTHS, parseYmd } from './util.js';
import { icon, modal, toast, busy } from './ui.js';
import { friendlyError } from './data.js';
import { hoursFor } from './schedule.js';

export const monthKey = (d = today()) => d.slice(0, 7);
export const goalsOn = () => app.has('metas');
export const goalOf = (key = monthKey()) => (S.goals || []).find((g) => g.id === key) || null;

const revenueOf = (list) => round2(sum(list, (a) => a.checkout?.total ?? a.price ?? 0));
/** Faturamento (serviço + produto) dos atendimentos concluídos no mês, de uma profissional ou do salão. */
export function progress(proId, key = monthKey()) {
  const from = `${key}-01`, to = monthEnd(from);
  const list = S.appts.filter((a) => a.status === 'concluido' && a.date >= from && a.date <= to && (!proId || a.professionalId === proId));
  return revenueOf(list);
}
/** Dias de trabalho que faltam no mês (a partir de hoje, inclusive), para a profissional ou para o salão. */
function workDaysLeft(pro, key) {
  const end = monthEnd(`${key}-01`); let n = 0;
  for (let d = today(); d <= end; d = addDays(d, 1)) {
    if (pro) { if (hoursFor(pro, d, S.salon).on) n++; }
    else if (S.pros.some((p) => p.active !== false && hoursFor(p, d, S.salon).on)) n++;
  }
  return n;
}
function row({ label, color, goal, done, pro, key }) {
  const p = goal ? Math.min(100, (done / goal) * 100) : 0;
  const left = round2(Math.max(0, goal - done));
  const days = key === monthKey() ? workDaysLeft(pro, key) : 0;
  const hit = goal && done >= goal;
  const sub = !goal ? 'sem meta' : hit ? `🎉 Meta batida! ${money(done - goal)} acima` : days ? `faltam ${money(left)} · ${money(left / days)}/dia em ${days} dias` : `faltaram ${money(left)}`;
  return `<div class="goal-row ${hit ? 'hit' : ''}"><div class="row between"><b class="ellipsis">${color ? `<span class="dot" style="--c:${color}"></span> ` : ''}${esc(label)}</b><span class="small nowrap">${money(done)}${goal ? ` <span class="muted">de ${money(goal)}</span>` : ''}</span></div>
    <div class="goal-track"><div class="goal-fill" style="width:${p}%"></div></div><div class="tiny muted">${goal ? `${Math.round((done / goal) * 100)}% · ` : ''}${sub}</div></div>`;
}
/** Card de metas para o Início. Admin (team) vê todas e edita; profissional vê só a própria. */
export function goalsCard() {
  if (!goalsOn()) return '';
  const key = monthKey(); const g = goalOf(key) || {};
  const admin = app.can('team');
  const pros = admin ? app.activePros() : app.activePros().filter((p) => p.id === S.myPro);
  const rows = [];
  if (admin && (g.salon || !pros.some((p) => g.pros?.[p.id]))) rows.push(row({ label: 'Salão (total)', goal: Number(g.salon) || 0, done: progress(null, key), key }));
  for (const p of pros) if (admin || g.pros?.[p.id]) rows.push(row({ label: admin ? firstName(p.name) : 'Minha meta', color: admin ? p.color : null, goal: Number(g.pros?.[p.id]) || 0, done: progress(p.id, key), pro: p, key }));
  if (!rows.length) return '';
  const none = !g.salon && !Object.values(g.pros || {}).some(Boolean);
  return `<div class="card" id="in-goals"><div class="card-h"><h3>${icon('target')} Metas de ${MONTHS[parseYmd(`${key}-01`).getMonth()].toLowerCase()}</h3>${admin ? `<button class="btn btn-soft btn-sm" id="goals-edit">${icon('edit', 14)} ${none ? 'Definir' : 'Editar'}</button>` : ''}</div>
    <div class="card-b">${none && admin ? `<p class="small muted mb">Defina quanto o salão e cada profissional querem faturar no mês. A barra enche sozinha a cada atendimento finalizado.</p>` : ''}<div class="goal-list">${rows.join('')}</div></div></div>`;
}
export function bindGoals(el) { el.querySelector('#goals-edit')?.addEventListener('click', () => openGoals()); }

export function openGoals(key = monthKey()) {
  const g = goalOf(key) || {};
  const prev = goalOf(monthKey(addMonths(`${key}-01`, -1))) || null;
  const pros = app.activePros();
  const v = (n) => (n ? String(n).replace('.', ',') : '');
  const m = modal({
    title: `Metas de ${MONTHS[parseYmd(`${key}-01`).getMonth()].toLowerCase()}`, size: 'sm',
    body: `<form id="gl" class="stack">
      <label class="field"><span>Meta do salão (total)</span><input name="salon" inputmode="decimal" placeholder="Ex.: 30000" value="${v(g.salon)}"></label>
      <div class="label">Meta de cada profissional</div>
      ${pros.map((p) => `<label class="field goal-in"><span><span class="dot" style="--c:${p.color}"></span> ${esc(p.name)} <i class="muted tiny">mês passado: ${money(progress(p.id, monthKey(addMonths(`${key}-01`, -1))))}</i></span><input name="p_${p.id}" inputmode="decimal" value="${v(g.pros?.[p.id])}"></label>`).join('')}
      ${prev ? '<button type="button" class="link-btn" id="gl-copy">Copiar as metas do mês passado</button>' : ''}
      <p class="tiny muted">Conta o faturamento dos atendimentos finalizados (serviço + produtos). Deixe em branco para não ter meta.</p>
    </form>`,
    footer: `<button class="btn btn-ghost" data-close>Cancelar</button><button class="btn btn-primary" id="gl-ok">${icon('check')} Salvar metas</button>`,
  });
  const f = m.$('#gl');
  m.$('#gl-copy')?.addEventListener('click', () => { f.salon.value = v(prev.salon); for (const p of pros) f[`p_${p.id}`].value = v(prev.pros?.[p.id]); });
  m.$('#gl-ok').onclick = (e) => busy(e.currentTarget, async () => {
    const out = { month: key, salon: round2(Math.max(0, parseMoney(f.salon.value))), pros: {}, updatedAt: Date.now(), by: S.user.uid };
    for (const p of pros) { const n = round2(Math.max(0, parseMoney(f[`p_${p.id}`].value))); if (n) out.pros[p.id] = n; }
    try { await S.db.set('goals', key, out); toast('Metas salvas.'); m.close(); } catch (err) { toast(friendlyError(err), 'err'); }
  });
}
