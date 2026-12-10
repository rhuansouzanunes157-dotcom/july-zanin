// Listas do salão: etiquetas de clientes, categorias e fornecedores.
// Ficam na coleção "lists" ({kind, name, color?, hidden?}); os formulários usam escolha por toque, sem texto livre.
import { S } from './app.js';
import { esc, norm, sortBy } from './util.js';
import { icon, modal, toast, busy, confirmDialog } from './ui.js';
import { friendlyError } from './data.js';
import { INCOME_CATEGORIES, EXPENSE_CATEGORIES, SERVICE_CATEGORIES } from './defaults.js';

export const LIST_KINDS = {
  tag: { label: 'Etiquetas de clientes', one: 'etiqueta', perm: 'clients', color: true },
  svcCat: { label: 'Categorias de serviço', one: 'categoria', perm: 'catalog', defaults: SERVICE_CATEGORIES },
  inCat: { label: 'Categorias de receita', one: 'categoria', perm: 'finance', defaults: INCOME_CATEGORIES, locked: ['Atendimento', 'Sinal', 'Venda de produto', 'Pacote', 'Gorjeta', 'Vale-presente'] },
  outCat: { label: 'Categorias de despesa', one: 'categoria', perm: 'finance', defaults: EXPENSE_CATEGORIES, locked: ['Comissões', 'Devolução de sinal', 'Devolução de pacote', 'Devolução de vale', 'Produtos', 'Taxas de cartão'] },
  supplier: { label: 'Fornecedores', one: 'fornecedor', perm: 'finance' },
};
export const TAG_COLORS = ['#D6336C', '#C99A2E', '#7C5CC4', '#2F9E73', '#2D7FC1', '#E8590C', '#868E96', '#0CA5A5'];
const slug = (s) => norm(s).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'x';
export const listId = (kind, name) => `${kind}_${slug(name)}`;
const canEdit = (kind) => { const k = LIST_KINDS[kind]; return S.isAdmin || !!S.perms?.[k.perm] || !!S.perms?.settings; };

/** Itens ativos de uma lista: padrões + criados, sem os ocultos. Etiquetas usadas em clientes antigas também entram. */
export function listOf(kind) {
  const k = LIST_KINDS[kind];
  const docs = (S.lists || []).filter((x) => x.kind === kind);
  const byKey = new Map();
  (k.defaults || []).forEach((name, i) => byKey.set(norm(name), { id: listId(kind, name), kind, name, order: i, builtin: true }));
  for (const d of docs) byKey.set(norm(d.name), { ...byKey.get(norm(d.name)), ...d });
  if (kind === 'tag') for (const c of S.clients || []) for (const t of c.tags || []) if (t && !byKey.has(norm(t))) byKey.set(norm(t), { id: listId('tag', t), kind, name: t, legacy: true });
  if (kind === 'supplier') for (const f of [...(S.finance || []), ...(S.financePending || []), ...(S.bills || [])]) if (f.supplier && !byKey.has(norm(f.supplier))) byKey.set(norm(f.supplier), { id: listId('supplier', f.supplier), kind, name: f.supplier, legacy: true });
  const all = [...byKey.values()].filter((x) => !x.hidden);
  return kind === 'tag' || kind === 'supplier' ? sortBy(all, 'name') : all.sort((a, b) => (a.order ?? 999) - (b.order ?? 999) || a.name.localeCompare(b.name));
}
export const listNames = (kind) => listOf(kind).map((x) => x.name);
export function tagColor(name) {
  const t = listOf('tag').find((x) => norm(x.name) === norm(name));
  if (t?.color) return t.color;
  let h = 0; for (const ch of norm(name)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return TAG_COLORS[h % TAG_COLORS.length];
}
export const tagBadge = (name) => `<span class="tag" style="--c:${tagColor(name)}">${esc(name)}</span>`;

/** Cria item (ou reativa se estava oculto). Devolve o nome salvo. */
export async function createItem(kind, name, extra = {}) {
  name = String(name || '').trim().replace(/\s+/g, ' ').slice(0, 40);
  if (!name) throw new Error('Informe o nome.');
  const ex = listOf(kind).find((x) => norm(x.name) === norm(name));
  if (ex && !ex.legacy && !extra.color) return ex.name;
  await S.db.set('lists', ex?.id || listId(kind, name), { kind, name: ex?.name || name, hidden: false, order: Date.now(), ...extra, updatedAt: Date.now() }, { merge: true });
  return ex?.name || name;
}

/** Janela para criar item: nome (e cor, para etiqueta). */
export function newItemDialog(kind, { value = '', color } = {}) {
  const k = LIST_KINDS[kind];
  return new Promise((resolve) => {
    let col = color || TAG_COLORS[(listOf('tag').length) % TAG_COLORS.length];
    const m = modal({
      title: `Nova ${k.one}`, size: 'sm', onClose: (r) => resolve(r || null),
      body: `<div class="stack"><label class="field"><span>Nome</span><input id="li-n" maxlength="40" value="${esc(value)}" placeholder="${kind === 'tag' ? 'Ex.: VIP, Noiva, Cacheada' : ''}" autofocus></label>
        ${k.color ? `<div><div class="label mb">Cor</div><div class="swatches" id="li-c">${TAG_COLORS.map((c) => `<button type="button" class="sw ${c === col ? 'on' : ''}" data-col="${c}" style="--c:${c}" aria-label="Cor ${c}"></button>`).join('')}</div></div>
        <div class="small muted">Prévia: <span id="li-pv"></span></div>` : ''}</div>`,
      footer: `<button class="btn btn-ghost" data-close>Cancelar</button><button class="btn btn-primary" id="li-ok">Criar</button>`,
    });
    const inp = m.$('#li-n');
    const pv = () => { const p = m.$('#li-pv'); if (p) p.innerHTML = `<span class="tag" style="--c:${col}">${esc(inp.value.trim() || 'Etiqueta')}</span>`; };
    pv(); inp.oninput = pv; setTimeout(() => inp.focus(), 80);
    m.$$('[data-col]').forEach((b) => b.onclick = () => { col = b.dataset.col; m.$$('[data-col]').forEach((x) => x.classList.toggle('on', x === b)); pv(); });
    const ok = (e) => busy(e?.currentTarget || m.$('#li-ok'), async () => {
      if (!inp.value.trim()) return toast('Informe o nome.', 'err');
      try { const name = await createItem(kind, inp.value, k.color ? { color: col } : {}); toast(`${k.one[0].toUpperCase() + k.one.slice(1)} criada.`); m.close(name); }
      catch (err) { toast(friendlyError(err), 'err'); }
    });
    m.$('#li-ok').onclick = ok;
    inp.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); ok(); } };
  });
}

/** <select> de uma lista com "+ Criar nova…" no fim. Use bindPicks(root) depois de desenhar. */
export function pickSelect(kind, { name, id, value = '', empty = '' } = {}) {
  const items = listNames(kind);
  if (value && !items.some((x) => norm(x) === norm(value))) items.push(value);
  return `<select ${name ? `name="${name}"` : ''} ${id ? `id="${id}"` : ''} data-pick="${kind}">${empty ? `<option value="">${esc(empty)}</option>` : ''}${items.map((x) => `<option value="${esc(x)}" ${norm(x) === norm(value) ? 'selected' : ''}>${esc(x)}</option>`).join('')}${canEdit(kind) ? `<option value="__new">＋ Criar ${LIST_KINDS[kind].one}…</option>` : ''}</select>`;
}
export function bindPicks(root) {
  root.querySelectorAll('select[data-pick]').forEach((sel) => {
    let last = sel.value;
    sel.addEventListener('focus', () => { if (sel.value !== '__new') last = sel.value; });
    sel.addEventListener('change', async () => {
      if (sel.value !== '__new') { last = sel.value; return; }
      const name = await newItemDialog(sel.dataset.pick);
      if (!name) { sel.value = last; return; }
      if (![...sel.options].some((o) => o.value === name)) sel.insertBefore(new Option(name, name), sel.querySelector('option[value="__new"]'));
      sel.value = name; last = name; sel.dispatchEvent(new Event('input', { bubbles: true }));
    });
  });
}

/** Seletor de etiquetas por toque (formulário da cliente). get() devolve os nomes marcados. */
export function tagPicker(box, selected = []) {
  const on = new Set(selected.map(norm));
  const draw = () => {
    const tags = listOf('tag');
    for (const s of selected) if (!tags.some((t) => norm(t.name) === norm(s))) tags.push({ name: s });
    box.innerHTML = `<div class="chips tag-pick">${tags.map((t) => `<button type="button" class="chip tag-chip ${on.has(norm(t.name)) ? 'on' : ''}" data-tg="${esc(t.name)}" style="--c:${tagColor(t.name)}" aria-pressed="${on.has(norm(t.name))}"><span class="dot"></span>${esc(t.name)}</button>`).join('')}${canEdit('tag') ? `<button type="button" class="chip chip-add" data-tg-new>${icon('plus', 14)} Nova etiqueta</button>` : ''}</div>`;
    box.querySelectorAll('[data-tg]').forEach((b) => b.onclick = () => { const k = norm(b.dataset.tg); if (on.has(k)) on.delete(k); else on.add(k); b.classList.toggle('on', on.has(k)); b.setAttribute('aria-pressed', on.has(k)); });
    box.querySelector('[data-tg-new]')?.addEventListener('click', async () => { const n = await newItemDialog('tag'); if (n) { on.add(norm(n)); if (!selected.some((s) => norm(s) === norm(n))) selected.push(n); setTimeout(draw, 60); } });
  };
  draw();
  return { get: () => { const all = [...listOf('tag').map((t) => t.name), ...selected]; return [...new Set(all.filter((n) => on.has(norm(n))))]; }, redraw: draw };
}

/** Gerenciar uma lista: criar, renomear, mudar cor, excluir/ocultar. */
export function openListManager(kind) {
  const k = LIST_KINDS[kind];
  const editable = canEdit(kind);
  const usage = (name) => {
    const n = norm(name);
    if (kind === 'tag') return (S.clients || []).filter((c) => (c.tags || []).some((t) => norm(t) === n)).length;
    if (kind === 'svcCat') return (S.services || []).filter((s) => norm(s.category || '') === n).length;
    if (kind === 'supplier') return [...(S.finance || []), ...(S.financePending || []), ...(S.bills || [])].filter((f) => norm(f.supplier || '') === n).length;
    const type = kind === 'inCat' ? 'in' : 'out';
    return [...(S.finance || []), ...(S.bills || [])].filter((f) => f.type === type && norm(f.category || '') === n).length;
  };
  const m = modal({ title: k.label, size: 'md', body: '<div id="lm"></div>', footer: `<button class="btn btn-ghost" data-close>Fechar</button>${editable ? `<button class="btn btn-primary" id="lm-new">${icon('plus', 16)} Nova ${k.one}</button>` : ''}` });
  const draw = () => {
    const items = listOf(kind);
    m.$('#lm').innerHTML = items.length ? `<div class="list-mgr">${items.map((x) => { const n = usage(x.name); const locked = (k.locked || []).includes(x.name); return `<div class="lm-row" data-li="${esc(x.name)}">
      ${k.color ? `<span class="tag" style="--c:${tagColor(x.name)}">${esc(x.name)}</span>` : `<b>${esc(x.name)}</b>`}
      <span class="grow small muted">${n ? `${n} ${kind === 'tag' ? (n > 1 ? 'clientes' : 'cliente') : kind === 'svcCat' ? (n > 1 ? 'serviços' : 'serviço') : (n > 1 ? 'lançamentos' : 'lançamento')}` : 'sem uso'}${locked ? ' · usada pelo sistema' : ''}</span>
      ${editable ? `${k.color ? `<button class="icon-btn sm" data-lcol title="Mudar cor">${icon('sparkle', 16)}</button>` : ''}${locked ? '' : `<button class="icon-btn sm" data-lren title="Renomear">${icon('edit', 16)}</button><button class="icon-btn sm" data-ldel title="Excluir" style="color:var(--err)">${icon('trash', 16)}</button>`}` : ''}</div>`; }).join('')}</div>` : `<p class="muted">Nenhuma ${k.one} ainda.</p>`;
    m.$$('.lm-row').forEach((row) => {
      const name = row.dataset.li; const item = listOf(kind).find((x) => x.name === name);
      row.querySelector('[data-lcol]')?.addEventListener('click', async () => {
        const i = TAG_COLORS.indexOf(tagColor(name)); const color = TAG_COLORS[(i + 1) % TAG_COLORS.length];
        try { await S.db.set('lists', item.id, { kind, name, color, hidden: false, updatedAt: Date.now() }, { merge: true }); } catch (err) { toast(friendlyError(err), 'err'); }
      });
      row.querySelector('[data-lren]')?.addEventListener('click', () => rename(item));
      row.querySelector('[data-ldel]')?.addEventListener('click', () => remove(item));
    });
  };
  const rename = async (item) => {
    const { promptDialog } = await import('./ui.js');
    const nn = (await promptDialog({ title: `Renomear ${k.one}`, label: 'Novo nome', value: item.name }))?.trim();
    if (!nn || nn === item.name) return;
    if (listOf(kind).some((x) => norm(x.name) === norm(nn) && x.name !== item.name)) return toast('Já existe com esse nome.', 'err');
    const ops = [{ op: 'set', path: 'lists', id: listId(kind, nn), data: { kind, name: nn, color: item.color || (kind === 'tag' ? tagColor(item.name) : null), hidden: false, order: item.order ?? Date.now(), updatedAt: Date.now() } }];
    if (item.id !== listId(kind, nn)) ops.push(item.builtin || item.legacy ? { op: 'set', path: 'lists', id: item.id, data: { kind, name: item.name, hidden: true, updatedAt: Date.now() } } : { op: 'delete', path: 'lists', id: item.id });
    ops.push(...relink(item.name, nn));
    try { await S.db.batch(ops.slice(0, 450)); toast('Renomeado.'); } catch (err) { toast(friendlyError(err), 'err'); }
  };
  const remove = async (item) => {
    const n = usage(item.name);
    const text = kind === 'tag' ? (n ? `A etiqueta <b>${esc(item.name)}</b> sai de ${n} cliente(s).` : `Excluir <b>${esc(item.name)}</b>?`) : (n ? `<b>${esc(item.name)}</b> deixa de aparecer nas opções. Os ${n} registro(s) antigos continuam com esse nome.` : `Excluir <b>${esc(item.name)}</b>?`);
    if (!(await confirmDialog({ title: `Excluir ${k.one}`, text, ok: 'Excluir', danger: true }))) return;
    const ops = [item.builtin || item.legacy || kind !== 'tag' ? { op: 'set', path: 'lists', id: item.id, data: { kind, name: item.name, hidden: true, updatedAt: Date.now() }, merge: true } : { op: 'delete', path: 'lists', id: item.id }];
    if (kind === 'tag') ops.push(...relink(item.name, null));
    try { await S.db.batch(ops.slice(0, 450)); toast('Excluído.'); } catch (err) { toast(friendlyError(err), 'err'); }
  };
  // renomear/excluir etiqueta atualiza as clientes; categoria e fornecedor atualizam só serviços/contas fixas (lançamentos ficam como estão)
  const relink = (from, to) => {
    const f = norm(from); const ops = [];
    if (kind === 'tag') for (const c of S.clients || []) { if (!(c.tags || []).some((t) => norm(t) === f)) continue; const tags = [...new Set((c.tags || []).map((t) => (norm(t) === f ? to : t)).filter(Boolean))]; ops.push({ op: 'update', path: 'clients', id: c.id, data: { tags } }); }
    if (kind === 'svcCat' && to) for (const s of S.services || []) if (norm(s.category || '') === f) ops.push({ op: 'update', path: 'services', id: s.id, data: { category: to } });
    if ((kind === 'inCat' || kind === 'outCat') && to && S.perms?.finance !== false) for (const b of S.bills || []) if (norm(b.category || '') === f && b.type === (kind === 'inCat' ? 'in' : 'out')) ops.push({ op: 'update', path: 'bills', id: b.id, data: { category: to } });
    if (kind === 'supplier' && to) for (const b of S.bills || []) if (norm(b.supplier || '') === f) ops.push({ op: 'update', path: 'bills', id: b.id, data: { supplier: to } });
    return ops;
  };
  m.$('#lm-new')?.addEventListener('click', async () => { await newItemDialog(kind); });
  draw();
  const iv = setInterval(() => { if (!document.body.contains(m.el)) return clearInterval(iv); const sig = JSON.stringify([listOf(kind).map((x) => [x.name, x.color]), (S.clients || []).length]); if (sig !== m._sig) { m._sig = sig; draw(); } }, 500);
  m._sig = JSON.stringify([listOf(kind).map((x) => [x.name, x.color]), (S.clients || []).length]);
  return m;
}
