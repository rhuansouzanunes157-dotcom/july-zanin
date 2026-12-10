import { S } from '../app.js';
import { esc, money, parseMoney, sortBy, today, round2, sum, norm, addDays, fmtDateTime } from '../util.js';
import { MEASURES, PACKS, psize, pmeasure, fractional, pack, unitCost, fmtStock, fmtQty, isLow, usage, stockBar, stockLogOps, LOG_KINDS } from '../stock.js';
import { pickSelect, bindPicks } from '../lists.js';
import { openSale } from '../modals.js';
import { icon, empty, modal, toast, busy, confirmDialog, formData } from '../ui.js';
import { friendlyError } from '../data.js';

const st = { q: '' };

export default {
  id: 'estoque', module: 'estoque', title: 'Estoque', icon: 'box',
  perm: (app) => app.can('stock'),
  badge: () => { const n = S.products.filter(isLow).length; return n ? `<span class="badge warn">${n}</span>` : ''; },
  actions: (app) => `${S.products.some((p) => p.forSale && p.active !== false) && app.can('checkout') ? `<button class="btn btn-soft" id="pr-sell">${icon('tag')} <span class="hide-m">Vender produto</span></button>` : ''}<button class="btn btn-primary" id="pr-new">${icon('plus')} <span class="hide-m">Novo produto</span></button>`,
  bindActions(el, app) { el.querySelector('#pr-new').onclick = () => openProductForm(null); el.querySelector('#pr-sell')?.addEventListener('click', () => openSale(app)); },
  render(el, app) {
    const all = S.products.filter((p) => p.active !== false);
    const list = sortBy(all.filter((p) => !st.q || norm(p.name).includes(norm(st.q))), 'name');
    const low = all.filter(isLow);
    const value = sum(all, (p) => Math.max(0, Number(p.stock) || 0) * unitCost(p));
    const from = addDays(today(), -30);
    const matMonth = sum(S.appts.filter((a) => a.status === 'concluido' && a.date >= from && a.checkout?.stock), (a) => sum(Object.entries(a.checkout.stock), ([pid, q]) => { const p = S.products.find((x) => x.id === pid); return p ? q * unitCost(p) : 0; }));
    el.innerHTML = `
      <div class="kpis mb">
        <div class="card kpi"><span class="k-label">${icon('box')} Produtos</span><span class="k-val">${all.length}</span></div>
        <div class="card kpi"><span class="k-label">${icon('alert')} Repor</span><span class="k-val" style="color:${low.length ? 'var(--warn)' : 'inherit'}">${low.length}</span></div>
        <div class="card kpi"><span class="k-label">${icon('dollar')} Valor em estoque</span><span class="k-val">${money(value)}</span></div>
        <div class="card kpi"><span class="k-label">${icon('scissors')} Material gasto (30 dias)</span><span class="k-val">${money(matMonth)}</span></div>
      </div>
      <div class="toolbar"><div class="input-icon">${icon('search')}<input id="pr-q" type="search" placeholder="Buscar produto" value="${esc(st.q)}"></div></div>
      <div class="card">${list.length ? `<div class="table-wrap"><table class="tbl st-tbl"><thead><tr><th>Produto</th><th>Em estoque</th><th class="hide-m">Rende</th><th class="num hide-m">Custo</th><th></th></tr></thead><tbody>
        ${list.map((p) => { const lowP = isLow(p); const u = usage(p); return `<tr>
          <td class="click" data-p="${p.id}" style="cursor:pointer"><b>${esc(p.name)}</b>${p.brand ? ` <span class="tiny muted">${esc(p.brand)}</span>` : ''} ${p.forSale ? '<span class="badge pink">revenda</span>' : ''}<div class="tiny muted">${fractional(p) ? `${esc(pack(p))} de ${fmtQty(p, psize(p))}` : 'por unidade'}</div></td>
          <td>${p.controls === false ? '<span class="muted">não controla</span>' : `<b style="color:${lowP ? 'var(--warn)' : 'inherit'}">${fmtStock(p)}</b>${lowP ? ` ${icon('alert', 14)}` : ''}${stockBar(p)}<div class="tiny muted">avisar em ${fmtStock(p, Number(p.minStock) || 0)}</div>`}</td>
          <td class="hide-m small">${p.controls === false ? '—' : `${u.yields != null ? `<b>~${u.yields}</b> atendimentos` : '<span class="muted">sem serviço ligado</span>'}${u.daysLeft != null ? `<div class="tiny muted">dura ~${u.daysLeft} dias no ritmo atual</div>` : ''}`}</td>
          <td class="num hide-m">${money(p.cost)}${fractional(p) ? `<div class="tiny muted">${money(unitCost(p))}/${esc(MEASURES[pmeasure(p)] || pmeasure(p))}</div>` : ''}${p.forSale ? `<div class="tiny muted">venda ${money(p.price)}</div>` : ''}</td>
          <td class="right nowrap">${p.controls !== false ? `<button class="btn btn-soft btn-sm" data-in="${p.id}" title="Entrada (compra)" aria-label="Entrada (compra)">+<span class="hide-m"> Entrada</span></button> <button class="btn btn-ghost btn-sm" data-out="${p.id}" title="Saída (uso, perda)" aria-label="Saída (uso, perda)">−<span class="hide-m"> Saída</span></button>` : ''}</td></tr>`; }).join('')}
      </tbody></table></div>` : empty('Nenhum produto cadastrado.', 'box')}</div>
      <p class="small muted mt-s">${icon('info', 14)} Cada serviço diz quanto gasta de cada produto (ex.: manicure usa 0,5 ml de esmalte). Ao finalizar o atendimento, só essa quantidade sai do estoque. A profissional pode ajustar na hora se usou mais ou menos.</p>`;
    const q = el.querySelector('#pr-q'); q.oninput = () => { st.q = q.value; app.refresh(); };
    el.querySelectorAll('[data-p]').forEach((r) => r.onclick = () => openProductForm(r.dataset.p));
    el.querySelectorAll('[data-in]').forEach((b) => b.onclick = () => openMove(b.dataset.in, 1));
    el.querySelectorAll('[data-out]').forEach((b) => b.onclick = () => openMove(b.dataset.out, -1));
  },
};

function openMove(id, sign) {
  const p = S.products.find((x) => x.id === id);
  const fr = fractional(p); const mu = MEASURES[pmeasure(p)] || pmeasure(p);
  const m = modal({
    title: `${sign > 0 ? 'Entrada' : 'Saída'}: ${p.name}`, size: 'sm',
    body: `<div class="stack"><p class="small muted">Em estoque: <b>${fmtStock(p)}</b></p>
      ${sign > 0 ? `<label class="field"><span>Quantas ${fr ? `${esc(pack(p))}s` : 'unidades'} chegaram</span><input type="number" id="mv-q" min="0" step="1" value="1"></label>
      <label class="field"><span>Custo de cada ${fr ? esc(pack(p)) : 'unidade'}</span><input id="mv-c" inputmode="decimal" value="${String(p.cost || 0).replace('.', ',')}"></label>
      ${S.perms.finance || S.isAdmin ? `<label class="check"><input type="checkbox" id="mv-f" checked> Lançar como despesa no financeiro</label><label class="field" id="mv-sw"><span>Fornecedor <i class="muted">(opcional)</i></span>${pickSelect('supplier', { id: 'mv-s', value: p.supplier || '', empty: 'Nenhum' })}</label>` : ''}`
      : `<div class="grid2"><label class="field"><span>Quantidade</span><input type="number" id="mv-q" min="0" step="${fr ? '0.5' : '1'}" value="1"></label>
        ${fr ? `<label class="field"><span>Em</span><select id="mv-u"><option value="m">${esc(mu)}</option><option value="p">${esc(pack(p))}s inteiros</option></select></label>` : '<div></div>'}</div>
        <label class="field"><span>Motivo</span><select id="mv-r"><option>Uso interno</option><option>Perda / quebrou</option><option>Vencido</option><option>Acerto de contagem</option><option>Outro</option></select></label>`}
      <p class="small muted" id="mv-pv"></p>
    </div>`,
    footer: `<button class="btn btn-ghost" data-close>Cancelar</button><button class="btn btn-primary" id="mv-ok">Confirmar</button>`,
  });
  bindPicks(m.el);
  const qty = () => { const q = Number(m.$('#mv-q').value) || 0; return sign > 0 ? q * psize(p) : (m.$('#mv-u')?.value === 'p' ? q * psize(p) : q); };
  const pv = () => { m.$('#mv-pv').innerHTML = `Fica com <b>${fmtStock(p, (Number(p.stock) || 0) + sign * qty())}</b>.`; };
  m.$$('input,select').forEach((x) => x.addEventListener('input', pv)); pv();
  m.$('#mv-ok').onclick = (e) => busy(e.currentTarget, async () => {
    const q = round2(qty()); const packs = Number(m.$('#mv-q').value) || 0;
    if (q <= 0) return toast('Informe a quantidade.', 'err');
    const supplier = m.$('#mv-s')?.value && m.$('#mv-s').value !== '__new' ? m.$('#mv-s').value : '';
    const ops = [{ op: 'update', path: 'products', id, data: { stock: S.db.INC(sign * q), ...(sign > 0 ? { cost: parseMoney(m.$('#mv-c').value), ...(supplier ? { supplier } : {}) } : {}) } }];
    if (sign > 0 && m.$('#mv-f')?.checked) ops.push({ op: 'set', path: 'finance', id: S.db.newId('finance'), data: { type: 'out', category: 'Produtos', description: `Compra: ${p.name} ×${packs}`, amount: round2(packs * parseMoney(m.$('#mv-c').value)), date: today(), method: 'pix', status: 'pago', supplier, createdAt: Date.now(), by: S.user.uid } });
    const why = sign > 0 ? `Compra${supplier ? ` — ${supplier}` : ''}` : m.$('#mv-r')?.value || '';
    ops.push(...stockLogOps({ [id]: q }, sign, sign > 0 ? 'entrada' : /contagem/i.test(why) ? 'ajuste' : 'saida', { reason: why }));
    try { await S.db.batch(ops); toast('Estoque atualizado.'); m.close(); } catch (err) { toast(friendlyError(err), 'err'); }
  });
}

function openProductForm(id) {
  const p = id ? S.products.find((x) => x.id === id) : { name: '', measure: 'ml', size: 0, pack: 'frasco', stock: 0, minStock: 0, cost: 0, price: 0, controls: true, forSale: false };
  const size0 = id ? psize(p) : 0;
  const full = size0 ? Math.floor(Math.max(0, Number(p.stock) || 0) / size0 + 1e-9) : 0;
  const rest = size0 ? round2(Math.max(0, Number(p.stock) || 0) - full * size0) : 0;
  const minPk = size0 ? round2((Number(p.minStock) || 0) / size0) : 0;
  const m = modal({
    title: id ? 'Editar produto' : 'Novo produto', size: 'md',
    body: `<form id="pf" class="stack">
      <div class="grid2"><label class="field"><span>Nome</span><input name="name" value="${esc(p.name)}" required placeholder="Ex.: Esmalte vermelho, Tintura 7.0"></label><label class="field"><span>Marca</span><input name="brand" value="${esc(p.brand || '')}"></label></div>
      <div class="pf-box"><div class="label mb">Como o produto vem</div>
        <div class="grid3"><label class="field"><span>Embalagem</span><select name="pack">${PACKS.map((x) => `<option ${x === (p.pack || (fractional(p) ? 'frasco' : 'unidade')) ? 'selected' : ''}>${x}</option>`).join('')}</select></label>
          <label class="field"><span>Conteúdo</span><input type="number" name="size" min="0" step="0.01" value="${id ? psize(p) : ''}" placeholder="Ex.: 9" required></label>
          <label class="field"><span>Medida</span><select name="measure">${Object.entries(MEASURES).map(([k, v]) => `<option value="${k}" ${k === pmeasure(p) ? 'selected' : ''}>${v}</option>`).join('')}</select></label></div>
        <p class="tiny muted">Ex.: esmalte = frasco de 9 ml; tintura = tubo de 60 g; luva = caixa de 100 un. Se usa a embalagem inteira de uma vez, coloque conteúdo 1 e medida "un".</p></div>
      <div class="grid3"><label class="field"><span id="pf-l1">${id ? 'Em estoque' : 'Estoque inicial'} (fechados)</span><input type="number" step="1" min="0" name="full" value="${full}"></label>
        <label class="field"><span>+ aberto <span class="pf-mu"></span></span><input type="number" step="0.01" min="0" name="rest" value="${rest}"></label>
        <label class="field"><span>Avisar quando restar (embalagens)</span><input type="number" step="0.5" min="0" name="minPk" value="${minPk}"></label></div>
      <div class="grid2"><label class="field"><span>Custo da embalagem</span><input name="cost" inputmode="decimal" value="${String(p.cost || 0).replace('.', ',')}"></label>
        <label class="field"><span>Preço de venda (embalagem)</span><input name="price" inputmode="decimal" value="${String(p.price || 0).replace('.', ',')}"></label></div>
      <p class="small pf-calc" id="pf-calc"></p>
      <label class="switch"><input type="checkbox" name="forSale" ${p.forSale ? 'checked' : ''}> Vendo para clientes (aparece ao finalizar atendimento)</label>
      <label class="switch"><input type="checkbox" name="controls" ${p.controls !== false ? 'checked' : ''}> Controlar quantidade em estoque</label>
      ${id ? `<details class="pf-hist"><summary>${icon('clock', 15)} Histórico de movimentações</summary><div class="stack mt-s" style="gap:4px">${sortBy(S.stockLog.filter((x) => x.productId === id), '-at').slice(0, 40).map((x) => `<div class="row small" style="gap:8px"><span class="nowrap muted">${fmtDateTime(x.at)}</span><span class="grow">${esc(LOG_KINDS[x.kind] || x.kind)}${x.reason ? ` · ${esc(x.reason)}` : ''}${x.byName ? ` <span class="muted">· ${esc(x.byName)}</span>` : ''}</span><b class="nowrap" style="color:var(${x.qty < 0 ? '--err' : '--ok'})">${x.qty > 0 ? '+' : '−'}${esc(fmtQty(p, Math.abs(x.qty)))}</b></div>`).join('') || '<span class="small muted">Nenhuma movimentação registrada ainda.</span>'}</div></details>` : ''}
    </form>`,
    footer: `${id ? `<button class="btn btn-ghost" id="pf-del" style="margin-right:auto;color:var(--err)">${icon('trash', 16)}</button>` : ''}<button class="btn btn-ghost" data-close>Cancelar</button><button class="btn btn-primary" id="pf-ok">Salvar</button>`,
  });
  const f = m.$('#pf');
  const calc = () => {
    const size = Number(f.size.value) || 0; const mu = MEASURES[f.measure.value] || f.measure.value;
    m.$$('.pf-mu').forEach((x) => (x.textContent = `(${mu})`));
    const cost = parseMoney(f.cost.value);
    const used = S.services.filter((s) => (s.products || []).some((x) => x.productId === id));
    m.$('#pf-calc').innerHTML = size > 0 ? `Custo por ${mu}: <b>${money(cost / size)}</b>.${used.length ? ` Usado em: ${used.map((s) => { const q = s.products.find((x) => x.productId === id).qty; return `${esc(s.name)} (${String(q).replace('.', ',')} ${mu} = ${money(q * cost / size)}, rende ${Math.floor(size / q)} por ${f.pack.value})`; }).join('; ')}.` : ' Ligue este produto aos serviços em <b>Serviços</b> para baixar sozinho.'}` : '';
  };
  m.$$('input,select').forEach((x) => x.addEventListener('input', calc)); calc();
  m.$('#pf-ok').onclick = (e) => busy(e.currentTarget, async () => {
    const d = formData(f);
    if (!d.name.trim()) return toast('Informe o nome.', 'err');
    const size = Number(d.size) || 0;
    if (!(size > 0)) return toast('Informe o conteúdo da embalagem (ex.: 9 ml).', 'err');
    const stock = round2((Number(d.full) || 0) * size + (Number(d.rest) || 0));
    const data = { name: d.name.trim(), brand: d.brand.trim(), pack: d.pack, size, measure: d.measure, unit: d.measure, stock, minStock: round2((Number(d.minPk) || 0) * size), cost: parseMoney(d.cost), price: parseMoney(d.price), forSale: d.forSale, controls: d.controls, active: true, updatedAt: Date.now() };
    try { if (id) await S.db.update('products', id, data); else await S.db.add('products', { ...data, createdAt: Date.now() }); toast('Produto salvo.'); m.close(); }
    catch (err) { toast(friendlyError(err), 'err'); }
  });
  m.$('#pf-del')?.addEventListener('click', async () => {
    if (!(await confirmDialog({ title: 'Excluir produto', text: `Excluir <b>${esc(p.name)}</b>?`, ok: 'Excluir', danger: true }))) return;
    try { await S.db.del('products', id); toast('Excluído.'); m.close(); } catch (err) { toast(friendlyError(err), 'err'); }
  });
}
