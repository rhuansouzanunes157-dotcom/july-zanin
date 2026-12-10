import { S } from '../app.js';
import { esc, money, parseMoney, sortBy, today, round2, sum } from '../util.js';
import { icon, empty, modal, toast, busy, confirmDialog, formData } from '../ui.js';
import { friendlyError } from '../data.js';

const st = { q: '' };

export default {
  id: 'estoque', module: 'estoque', title: 'Estoque', icon: 'box',
  perm: (app) => app.can('stock'),
  badge: () => { const n = S.products.filter((p) => p.active !== false && p.controls !== false && Number(p.stock) <= Number(p.minStock || 0)).length; return n ? `<span class="badge warn">${n}</span>` : ''; },
  actions: () => `<button class="btn btn-primary" id="pr-new">${icon('plus')} <span class="hide-m">Novo produto</span></button>`,
  bindActions(el) { el.querySelector('#pr-new').onclick = () => openProductForm(null); },
  render(el, app) {
    const list = sortBy(S.products.filter((p) => !st.q || p.name.toLowerCase().includes(st.q.toLowerCase())), 'name');
    const low = list.filter((p) => p.controls !== false && Number(p.stock) <= Number(p.minStock || 0));
    const value = sum(S.products, (p) => (Number(p.stock) || 0) * (Number(p.cost) || 0));
    el.innerHTML = `
      <div class="kpis mb" style="grid-template-columns:repeat(3,1fr)">
        <div class="card kpi"><span class="k-label">${icon('box')} Produtos</span><span class="k-val">${S.products.length}</span></div>
        <div class="card kpi"><span class="k-label">${icon('alert')} Estoque baixo</span><span class="k-val" style="color:${low.length ? 'var(--warn)' : 'inherit'}">${low.length}</span></div>
        <div class="card kpi"><span class="k-label">${icon('dollar')} Valor em estoque (custo)</span><span class="k-val">${money(value)}</span></div>
      </div>
      <div class="toolbar"><div class="input-icon">${icon('search')}<input id="pr-q" type="search" placeholder="Buscar produto" value="${esc(st.q)}"></div></div>
      <div class="card">${list.length ? `<div class="table-wrap"><table class="tbl"><thead><tr><th>Produto</th><th class="num">Estoque</th><th class="num">Mínimo</th><th class="num">Custo</th><th class="num">Venda</th><th></th></tr></thead><tbody>
        ${list.map((p) => { const isLow = p.controls !== false && Number(p.stock) <= Number(p.minStock || 0); return `<tr>
          <td class="click" data-p="${p.id}" style="cursor:pointer"><b>${esc(p.name)}</b>${p.brand ? ` <span class="tiny muted">${esc(p.brand)}</span>` : ''} ${p.forSale ? '<span class="badge pink">revenda</span>' : ''}</td>
          <td class="num"><b style="color:${isLow ? 'var(--warn)' : 'inherit'}">${p.controls === false ? '—' : `${Number(p.stock) || 0} ${esc(p.unit || 'un')}`}</b>${isLow ? ` ${icon('alert', 14)}` : ''}</td>
          <td class="num">${p.controls === false ? '—' : p.minStock || 0}</td><td class="num">${money(p.cost)}</td><td class="num">${p.forSale ? money(p.price) : '—'}</td>
          <td class="right nowrap">${p.controls !== false ? `<button class="btn btn-soft btn-sm" data-in="${p.id}">+ Entrada</button> <button class="btn btn-ghost btn-sm" data-out="${p.id}">− Saída</button>` : ''}</td></tr>`; }).join('')}
      </tbody></table></div>` : empty('Nenhum produto cadastrado.', 'box')}</div>
      <p class="small muted mt-s">Os produtos vinculados a cada serviço saem do estoque automaticamente quando o atendimento é finalizado.</p>`;
    const q = el.querySelector('#pr-q'); q.oninput = () => { st.q = q.value; app.refresh(); };
    el.querySelectorAll('[data-p]').forEach((r) => r.onclick = () => openProductForm(r.dataset.p));
    el.querySelectorAll('[data-in]').forEach((b) => b.onclick = () => openMove(b.dataset.in, 1));
    el.querySelectorAll('[data-out]').forEach((b) => b.onclick = () => openMove(b.dataset.out, -1));
  },
};

function openMove(id, sign) {
  const p = S.products.find((x) => x.id === id);
  const m = modal({
    title: `${sign > 0 ? 'Entrada' : 'Saída'} — ${p.name}`, size: 'sm',
    body: `<div class="stack"><p class="small muted">Estoque atual: <b>${Number(p.stock) || 0} ${esc(p.unit || 'un')}</b></p>
      <label class="field"><span>Quantidade</span><input type="number" id="mv-q" min="0" step="0.1" value="1"></label>
      ${sign > 0 ? `<label class="field"><span>Custo unitário</span><input id="mv-c" inputmode="decimal" value="${String(p.cost || 0).replace('.', ',')}"></label>
      ${S.perms.finance || S.isAdmin ? '<label class="check"><input type="checkbox" id="mv-f" checked> Lançar como despesa no financeiro</label>' : ''}` : '<label class="field"><span>Motivo</span><input id="mv-r" placeholder="Uso interno, perda, vencido…"></label>'}
    </div>`,
    footer: `<button class="btn btn-ghost" data-close>Cancelar</button><button class="btn btn-primary" id="mv-ok">Confirmar</button>`,
  });
  m.$('#mv-ok').onclick = (e) => busy(e.currentTarget, async () => {
    const q = Number(m.$('#mv-q').value) || 0;
    if (q <= 0) return toast('Informe a quantidade.', 'err');
    const ops = [{ op: 'update', path: 'products', id, data: { stock: S.db.INC(sign * q), ...(sign > 0 ? { cost: parseMoney(m.$('#mv-c').value) } : {}) } }];
    if (sign > 0 && m.$('#mv-f')?.checked) ops.push({ op: 'set', path: 'finance', id: S.db.newId('finance'), data: { type: 'out', category: 'Produtos', description: `Compra: ${p.name} ×${q}`, amount: round2(q * parseMoney(m.$('#mv-c').value)), date: today(), method: 'pix', status: 'pago', createdAt: Date.now(), by: S.user.uid } });
    try { await S.db.batch(ops); toast('Estoque atualizado.'); m.close(); } catch (err) { toast(friendlyError(err), 'err'); }
  });
}

function openProductForm(id) {
  const p = id ? S.products.find((x) => x.id === id) : { name: '', unit: 'un', stock: 0, minStock: 0, cost: 0, price: 0, controls: true, forSale: false };
  const m = modal({
    title: id ? 'Editar produto' : 'Novo produto', size: 'md',
    body: `<form id="pf" class="stack">
      <div class="grid2"><label class="field"><span>Nome</span><input name="name" value="${esc(p.name)}" required></label><label class="field"><span>Marca</span><input name="brand" value="${esc(p.brand || '')}"></label></div>
      <div class="grid3"><label class="field"><span>Unidade</span><input name="unit" value="${esc(p.unit || 'un')}" placeholder="un, ml, dose"></label>
        <label class="field"><span>${id ? 'Estoque atual' : 'Estoque inicial'}</span><input type="number" step="0.1" name="stock" value="${Number(p.stock) || 0}"></label>
        <label class="field"><span>Avisar abaixo de</span><input type="number" step="0.1" name="minStock" value="${Number(p.minStock) || 0}"></label></div>
      <div class="grid2"><label class="field"><span>Custo (unidade)</span><input name="cost" inputmode="decimal" value="${String(p.cost || 0).replace('.', ',')}"></label>
        <label class="field"><span>Preço de venda</span><input name="price" inputmode="decimal" value="${String(p.price || 0).replace('.', ',')}"></label></div>
      <label class="switch"><input type="checkbox" name="forSale" ${p.forSale ? 'checked' : ''}> Vendo para clientes (aparece ao finalizar atendimento)</label>
      <label class="switch"><input type="checkbox" name="controls" ${p.controls !== false ? 'checked' : ''}> Controlar quantidade em estoque</label>
    </form>`,
    footer: `${id ? `<button class="btn btn-ghost" id="pf-del" style="margin-right:auto;color:var(--err)">${icon('trash', 16)}</button>` : ''}<button class="btn btn-ghost" data-close>Cancelar</button><button class="btn btn-primary" id="pf-ok">Salvar</button>`,
  });
  m.$('#pf-ok').onclick = (e) => busy(e.currentTarget, async () => {
    const d = formData(m.$('#pf'));
    if (!d.name.trim()) return toast('Informe o nome.', 'err');
    const data = { name: d.name.trim(), brand: d.brand.trim(), unit: d.unit.trim() || 'un', stock: Number(d.stock) || 0, minStock: Number(d.minStock) || 0, cost: parseMoney(d.cost), price: parseMoney(d.price), forSale: d.forSale, controls: d.controls, active: true, updatedAt: Date.now() };
    try { if (id) await S.db.update('products', id, data); else await S.db.add('products', { ...data, createdAt: Date.now() }); toast('Produto salvo.'); m.close(); }
    catch (err) { toast(friendlyError(err), 'err'); }
  });
  m.$('#pf-del')?.addEventListener('click', async () => {
    if (!(await confirmDialog({ title: 'Excluir produto', text: `Excluir <b>${esc(p.name)}</b>?`, ok: 'Excluir', danger: true }))) return;
    try { await S.db.del('products', id); toast('Excluído.'); m.close(); } catch (err) { toast(friendlyError(err), 'err'); }
  });
}
