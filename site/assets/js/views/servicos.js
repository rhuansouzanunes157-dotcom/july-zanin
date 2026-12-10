import { S } from '../app.js';
import { esc, money, parseMoney, fmtDuration, sortBy, groupBy, today, monthStart, firstName } from '../util.js';
import { icon, empty, modal, toast, busy, confirmDialog, formData } from '../ui.js';
import { SERVICE_CATEGORIES } from '../defaults.js';
import { friendlyError } from '../data.js';

const st = { showInactive: false };

export default {
  id: 'servicos', title: 'Serviços', icon: 'scissors',
  perm: (app) => app.can('catalog'),
  subtitle: () => `${S.services.filter((s) => s.active !== false).length} ativo(s)`,
  actions: () => `<button class="btn btn-primary" id="sv-new">${icon('plus')} <span class="hide-m">Novo serviço</span></button>`,
  bindActions(el, app) { el.querySelector('#sv-new').onclick = () => openServiceForm(app, null); },
  render(el, app) {
    const ms = monthStart(today());
    const list = sortBy(S.services.filter((s) => st.showInactive || s.active !== false), 'category', 'order', 'name');
    const groups = groupBy(list, (s) => s.category || 'Outros');
    const count = (sid) => S.appts.filter((a) => a.serviceId === sid && a.status === 'concluido' && a.date >= ms).length;
    el.innerHTML = `
      <div class="toolbar"><label class="switch"><input type="checkbox" id="sv-inact" ${st.showInactive ? 'checked' : ''}> Mostrar inativos</label></div>
      ${list.length ? [...groups].map(([cat, items]) => `<div class="svc-cat">${esc(cat)}</div>
        <div class="card"><div class="table-wrap"><table class="tbl"><thead><tr><th>Serviço</th><th>Profissionais</th><th class="num">Duração</th><th class="num">Preço</th><th class="num">No mês</th></tr></thead><tbody>
        ${items.map((s) => `<tr class="click" data-s="${s.id}" style="${s.active === false ? 'opacity:.55' : ''}">
          <td><b>${esc(s.name)}</b> ${s.online === false ? '<span class="badge">só no salão</span>' : ''} ${s.active === false ? '<span class="badge">inativo</span>' : ''}${s.description ? `<div class="tiny muted ellipsis" style="max-width:340px">${esc(s.description)}</div>` : ''}</td>
          <td><div class="row" style="gap:4px">${(s.professionalIds || []).map((pid) => app.pro(pid)).filter(Boolean).map((p) => `<span class="dot" title="${esc(p.name)}" style="--c:${p.color};width:14px;height:14px"></span>`).join('') || '<span class="badge warn">ninguém</span>'}</div></td>
          <td class="num">${fmtDuration(s.duration)}</td><td class="num">${s.priceFrom ? '<span class="tiny muted">a partir de</span> ' : ''}${money(s.price)}</td><td class="num">${count(s.id)}</td></tr>`).join('')}
        </tbody></table></div></div>`).join('') : empty('Nenhum serviço cadastrado.', 'scissors', '<button class="btn btn-primary" id="sv-first">Cadastrar serviço</button>')}`;
    el.querySelector('#sv-inact').onchange = (e) => { st.showInactive = e.target.checked; app.refresh(); };
    el.querySelectorAll('[data-s]').forEach((r) => r.onclick = () => openServiceForm(app, r.dataset.s));
    el.querySelector('#sv-first')?.addEventListener('click', () => openServiceForm(app, null));
  },
};

export function openServiceForm(app, id) {
  const s = id ? app.service(id) : { name: '', category: SERVICE_CATEGORIES[0], price: 0, duration: 60, active: true, online: true, professionalIds: [], products: [] };
  const prods = [...(s.products || [])];
  const cats = [...new Set([...SERVICE_CATEGORIES, ...S.services.map((x) => x.category).filter(Boolean)])];
  const m = modal({
    title: id ? 'Editar serviço' : 'Novo serviço', size: 'md',
    body: `<form id="sf" class="stack">
      <label class="field"><span>Nome</span><input name="name" value="${esc(s.name)}" required></label>
      <div class="grid2">
        <label class="field"><span>Categoria</span><input name="category" list="sf-cats" value="${esc(s.category || '')}"><datalist id="sf-cats">${cats.map((c) => `<option value="${esc(c)}">`).join('')}</datalist></label>
        <label class="field"><span>Duração (minutos)</span><input type="number" name="duration" min="5" step="5" value="${s.duration}"></label>
      </div>
      <div class="grid2">
        <label class="field"><span>Preço</span><input name="price" inputmode="decimal" value="${String(s.price).replace('.', ',')}"></label>
        <label class="check" style="align-self:end;padding-bottom:10px"><input type="checkbox" name="priceFrom" ${s.priceFrom ? 'checked' : ''}> Mostrar como "a partir de"</label>
      </div>
      <label class="field"><span>Descrição (aparece no agendamento online)</span><textarea name="description" rows="2">${esc(s.description || '')}</textarea></label>
      <div><div class="label mb">Quem faz este serviço</div><div class="chips">${app.activePros().map((p) => `<label class="chip ${(s.professionalIds || []).includes(p.id) ? 'on' : ''}"><input type="checkbox" class="sr" data-pro="${p.id}" ${(s.professionalIds || []).includes(p.id) ? 'checked' : ''}><span class="dot" style="--c:${p.color}"></span>${esc(firstName(p.name))}</label>`).join('') || '<span class="small muted">Cadastre a equipe primeiro.</span>'}</div></div>
      <div><div class="row between"><div class="label">Produtos usados (baixa automática no estoque)</div><button type="button" class="btn btn-ghost btn-sm" id="sf-addp">${icon('plus', 14)} Produto</button></div><div id="sf-prods" class="stack mt-s" style="gap:6px"></div></div>
      <div class="grid2">
        <label class="field"><span>Retorno ideal (dias)</span><input type="number" name="returnDays" min="0" max="365" value="${s.returnDays || ''}" placeholder="Ex.: 30"><small>O WhatsApp convida a cliente a voltar depois desse prazo. Vazio = não envia.</small></label>
        <label class="check" style="align-self:center"><input type="checkbox" name="depositExempt" ${s.depositExempt ? 'checked' : ''}> Não cobrar sinal neste serviço</label>
      </div>
      <label class="switch"><input type="checkbox" name="online" ${s.online !== false ? 'checked' : ''}> Disponível no agendamento online</label>
      <label class="switch"><input type="checkbox" name="active" ${s.active !== false ? 'checked' : ''}> Serviço ativo</label>
    </form>`,
    footer: `${id ? `<button class="btn btn-ghost" id="sf-del" style="margin-right:auto;color:var(--err)">${icon('trash', 16)} Excluir</button>` : ''}<button class="btn btn-ghost" data-close>Cancelar</button><button class="btn btn-primary" id="sf-ok">Salvar</button>`,
  });
  const f = m.$('#sf');
  m.$$('[data-pro]').forEach((cb) => cb.onchange = () => cb.parentElement.classList.toggle('on', cb.checked));
  const drawProds = () => {
    m.$('#sf-prods').innerHTML = prods.map((x, i) => `<div class="row"><select data-pi="${i}" class="grow">${S.products.map((p) => `<option value="${p.id}" ${p.id === x.productId ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select><input type="number" step="0.1" min="0" value="${x.qty}" data-pq="${i}" style="width:90px"><button type="button" class="icon-btn sm" data-pr="${i}">${icon('x', 16)}</button></div>`).join('') || '<span class="small muted">Nenhum.</span>';
    m.$$('[data-pi]').forEach((e) => e.onchange = () => (prods[e.dataset.pi].productId = e.value));
    m.$$('[data-pq]').forEach((e) => e.oninput = () => (prods[e.dataset.pq].qty = Number(e.value) || 0));
    m.$$('[data-pr]').forEach((e) => e.onclick = () => { prods.splice(e.dataset.pr, 1); drawProds(); });
  };
  drawProds();
  m.$('#sf-addp').onclick = () => { if (!S.products.length) return toast('Cadastre produtos em Estoque primeiro.', 'info'); prods.push({ productId: S.products[0].id, qty: 1 }); drawProds(); };
  m.$('#sf-ok').onclick = (e) => busy(e.currentTarget, async () => {
    const d = formData(f);
    if (!d.name.trim()) return toast('Informe o nome.', 'err');
    const data = {
      name: d.name.trim(), category: d.category.trim() || 'Outros', duration: Math.max(5, Number(d.duration) || 30), price: parseMoney(d.price), priceFrom: d.priceFrom,
      description: d.description.trim(), online: d.online, active: d.active, professionalIds: m.$$('[data-pro]').filter((c) => c.checked).map((c) => c.dataset.pro),
      products: prods.filter((x) => x.productId && x.qty > 0), returnDays: Math.max(0, Number(d.returnDays) || 0), depositExempt: !!d.depositExempt, updatedAt: Date.now(),
    };
    try {
      if (id) await S.db.update('services', id, data); else await S.db.add('services', { ...data, order: S.services.length, createdAt: Date.now() });
      toast('Serviço salvo.'); m.close();
    } catch (err) { toast(friendlyError(err), 'err'); }
  });
  m.$('#sf-del')?.addEventListener('click', async () => {
    const used = S.appts.some((a) => a.serviceId === id);
    if (!(await confirmDialog({ title: 'Excluir serviço', text: used ? 'Este serviço tem histórico. Recomendo <b>desativar</b> em vez de excluir. Excluir mesmo assim?' : 'Excluir este serviço?', ok: 'Excluir', danger: true }))) return;
    try { await S.db.del('services', id); toast('Excluído.'); m.close(); } catch (err) { toast(friendlyError(err), 'err'); }
  });
}
