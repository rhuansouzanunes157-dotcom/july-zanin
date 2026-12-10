import { S } from '../app.js';
import { esc, money, today, addDays, fmtDate, norm, phoneFmt, birthdayKey, sortBy, toCSV, downloadFile, daysBetween, MONTHS } from '../util.js';
import { icon, empty, avatar } from '../ui.js';
import { openClient, openClientForm } from '../modals.js';
import { listOf, tagBadge, tagColor, openListManager } from '../lists.js';
import { isBlocked, suggestBlock } from '../block.js';

const st = { q: '', filter: 'todas', sort: 'name', limit: 60 };

function statsMap() {
  const m = new Map();
  for (const a of S.appts) {
    if (!a.clientId) continue;
    let s = m.get(a.clientId); if (!s) m.set(a.clientId, (s = { visits: 0, spent: 0, last: '', next: '', noShows: 0 }));
    if (a.status === 'concluido') { s.visits++; s.spent += Number(a.checkout?.total ?? a.price) || 0; if (a.date > s.last) s.last = a.date; }
    if (a.status === 'faltou') s.noShows++;
    if (['agendado', 'confirmado'].includes(a.status) && a.date >= today() && (!s.next || a.date < s.next)) s.next = a.date;
  }
  return m;
}

export default {
  id: 'clientes', title: 'Clientes', short: 'Clientes', icon: 'users',
  perm: (app) => app.can('clients'),
  subtitle: () => `${S.clients.length} cadastrada(s)`,
  actions: () => `<button class="btn btn-ghost hide-m" id="cl-csv">${icon('download')} Exportar</button><button class="btn btn-primary" id="cl-new">${icon('plus')} <span class="hide-m">Nova cliente</span></button>`,
  bindActions(el) {
    el.querySelector('#cl-new').onclick = () => openClientForm(null, (id) => openClient(id));
    el.querySelector('#cl-csv').onclick = () => {
      const sm = statsMap();
      const rows = [['Nome', 'WhatsApp', 'Nascimento', 'E-mail', 'Etiquetas', 'Visitas', 'Total gasto', 'Última visita', 'Observações']];
      sortBy(S.clients, 'name').forEach((c) => { const s = sm.get(c.id) || {}; rows.push([c.name, phoneFmt(c.phone), c.birthday || '', c.email || '', (c.tags || []).join(', '), s.visits || 0, (s.spent || 0).toFixed(2).replace('.', ','), s.last ? fmtDate(s.last) : '', c.notes || '']); });
      downloadFile(`clientes-${today()}.csv`, toCSV(rows), 'text/csv;charset=utf-8');
    };
  },
  render(el, app, ctx = {}) {
    if (ctx.params?.f && ctx.params.f !== st._pf) { st.filter = ctx.params.f; st._pf = ctx.params.f; }
    const sm = statsMap();
    const t = today();
    const month = t.slice(5, 7);
    let list = S.clients.map((c) => ({ ...c, _s: sm.get(c.id) || { visits: 0, spent: 0, last: '', noShows: 0 } }));
    const q = norm(st.q), qd = st.q.replace(/\D/g, '');
    if (q) list = list.filter((c) => norm(c.name).includes(q) || (qd.length >= 3 && (c.phone || '').includes(qd)) || (c.tags || []).some((x) => norm(x).includes(q)));
    const filters = {
      todas: () => true,
      aniversario: (c) => birthdayKey(c.birthday).startsWith(month),
      inativas: (c) => c._s.last && daysBetween(c._s.last, t) > 60 && !c._s.next,
      novas: (c) => c.createdAt && c.createdAt > Date.now() - 30 * 86400000,
      faltosas: (c) => c._s.noShows >= 2,
      bloqueadas: (c) => isBlocked(c) || suggestBlock(c),
    };
    const tags = listOf('tag');
    for (const tg of tags) filters[`tag:${tg.name}`] = (c) => (c.tags || []).some((x) => norm(x) === norm(tg.name));
    if (!filters[st.filter]) st.filter = 'todas';
    list = list.filter(filters[st.filter] || filters.todas);
    const sorters = { name: (a, b) => a.name.localeCompare(b.name), spent: (a, b) => b._s.spent - a._s.spent, last: (a, b) => (b._s.last || '').localeCompare(a._s.last || ''), visits: (a, b) => b._s.visits - a._s.visits, bday: (a, b) => birthdayKey(a.birthday).localeCompare(birthdayKey(b.birthday)) };
    list.sort(sorters[st.sort] || sorters.name);
    const total = list.length;
    const shown = list.slice(0, st.limit);
    const counts = Object.fromEntries(Object.keys(filters).map((k) => [k, S.clients.map((c) => ({ ...c, _s: sm.get(c.id) || { visits: 0, spent: 0, last: '', noShows: 0 } })).filter(filters[k]).length]));
    el.innerHTML = `
      <div class="toolbar">
        <div class="input-icon">${icon('search')}<input id="cl-q" type="search" placeholder="Buscar por nome, telefone ou etiqueta" value="${esc(st.q)}"></div>
        <select id="cl-sort" style="width:auto">${[['name', 'Nome (A-Z)'], ['last', 'Última visita'], ['spent', 'Quem mais gasta'], ['visits', 'Mais visitas'], ['bday', 'Aniversário']].map(([k, v]) => `<option value="${k}" ${st.sort === k ? 'selected' : ''}>${v}</option>`).join('')}</select>
      </div>
      <div class="chips mb cl-filters">${[['todas', 'Todas'], ['aniversario', `Aniversariantes de ${MONTHS[Number(month) - 1].toLowerCase()}`], ['inativas', 'Sumidas há +60 dias'], ['novas', 'Novas (30 dias)'], ['faltosas', 'Com faltas'], ...(counts.bloqueadas || st.filter === 'bloqueadas' ? [['bloqueadas', 'Bloqueadas ou a bloquear']] : [])].map(([k, v]) => `<button class="chip ${st.filter === k ? 'on' : ''}" data-f="${k}">${v} <span style="opacity:.7">${counts[k]}</span></button>`).join('')}
        <span class="chip-sep"></span>${tags.map((tg) => `<button class="chip tag-chip ${st.filter === `tag:${tg.name}` ? 'on' : ''}" data-f="tag:${esc(tg.name)}" style="--c:${tagColor(tg.name)}"><span class="dot"></span>${esc(tg.name)} <span style="opacity:.7">${counts[`tag:${tg.name}`]}</span></button>`).join('')}
        <button class="chip chip-add" id="cl-tags" title="Criar e organizar etiquetas">${icon('edit', 14)} Etiquetas</button></div>
      ${st.filter === 'inativas' && total && app.can('whatsapp') ? `<div class="alert pink mb">${icon('whatsapp')}<div>Quer chamar essas clientes de volta? <a href="#/whatsapp?tab=campanhas&publico=inativas">Enviar campanha no WhatsApp</a></div></div>` : ''}
      ${st.filter === 'aniversario' && total && app.can('whatsapp') ? `<div class="alert pink mb">${icon('cake')}<div>Mande um mimo de aniversário: <a href="#/whatsapp?tab=campanhas&publico=aniversario">criar campanha</a></div></div>` : ''}
      <div class="card">${total ? `<div class="table-wrap"><table class="tbl"><thead><tr><th>Cliente</th><th>WhatsApp</th><th class="num">Visitas</th><th>Última visita</th><th class="num">Total gasto</th></tr></thead><tbody>
        ${shown.map((c) => `<tr class="click" data-c="${c.id}"><td><div class="row">${avatar(c.name, '#E07A9B', 32)}<div><b>${esc(c.name)}</b>${isBlocked(c) ? ` <span class="badge err">${icon('lock', 11)} bloqueada</span>` : suggestBlock(c) ? ' <span class="badge warn">muitas faltas</span>' : ''}${(c.tags || []).map((t) => ` ${tagBadge(t)}`).join('')}${c.notes ? ` <span title="${esc(c.notes)}" style="color:var(--warn)">${icon('alert', 14)}</span>` : ''}${c._s.next ? `<div class="tiny muted">próximo: ${fmtDate(c._s.next, { short: true })}</div>` : ''}</div></div></td>
          <td class="nowrap">${esc(phoneFmt(c.phone))}</td><td class="num">${c._s.visits}</td><td class="nowrap">${c._s.last ? `${fmtDate(c._s.last)} <span class="tiny muted">(${daysBetween(c._s.last, t)}d)</span>` : '<span class="muted">—</span>'}</td><td class="num">${money(c._s.spent)}</td></tr>`).join('')}
      </tbody></table></div>${total > st.limit ? `<div class="center" style="padding:14px"><button class="btn btn-ghost btn-sm" id="cl-more">Mostrar mais (${total - st.limit})</button></div>` : ''}`
        : empty(S.clients.length ? 'Nenhuma cliente encontrada.' : 'Nenhuma cliente cadastrada ainda. Elas também entram sozinhas quando agendam online.', 'users')}</div>
      ${!app.can('agendaAll') ? '<p class="tiny muted mt-s">Visitas e valores consideram só os seus atendimentos.</p>' : ''}`;
    const qi = el.querySelector('#cl-q');
    qi.oninput = () => { st.q = qi.value; st.limit = 60; app.refresh(); };
    el.querySelector('#cl-sort').onchange = (e) => { st.sort = e.target.value; app.refresh(); };
    el.querySelectorAll('[data-f]').forEach((b) => b.onclick = () => { st.filter = b.dataset.f; st.limit = 60; app.refresh(); });
    el.querySelectorAll('[data-c]').forEach((r) => r.onclick = () => openClient(r.dataset.c));
    el.querySelector('#cl-tags').onclick = () => openListManager('tag');
    el.querySelector('#cl-more')?.addEventListener('click', () => { st.limit += 100; app.refresh(); });
  },
};
export { addDays };
