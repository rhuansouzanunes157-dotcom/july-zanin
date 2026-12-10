import { S } from '../app.js';
import { esc, money, sortBy, today, fmtDate, monthStart, monthEnd, addDays, addMonths, sum, round2, PAY_METHODS, firstName, toCSV, downloadFile, monthLabel, parseMoney } from '../util.js';
import { icon, empty, modal, toast, busy, avatar, confirmDialog } from '../ui.js';
import { friendlyError } from '../data.js';
import { undoClosingOps } from '../ledger.js';

const st = { from: monthStart(today()), to: monthEnd(today()), preset: 'mes' };

function setPreset(p) {
  const t = today();
  st.preset = p;
  if (p === 'mes') { st.from = monthStart(t); st.to = monthEnd(t); }
  if (p === 'anterior') { const m = addMonths(t, -1); st.from = monthStart(m); st.to = monthEnd(m); }
  if (p === 'q1') { st.from = monthStart(t); st.to = st.from.slice(0, 8) + '15'; }
  if (p === 'q2') { st.from = monthStart(t).slice(0, 8) + '16'; st.to = monthEnd(t); }
  if (p === 'semana') { st.from = addDays(t, -6); st.to = t; }
}

export default {
  id: 'comissoes', module: 'comissoes', title: 'Comissões', short: 'Comissão', icon: 'percent',
  perm: (app) => app.can('team') || app.can('finance') || !!S.myPro,
  subtitle: (app) => (app.can('team') || app.can('finance')) ? 'Quanto cada profissional tem a receber' : 'Seus ganhos',
  render(el, app) {
    const admin = app.can('team') || app.can('finance');
    const pros = admin ? app.activePros().concat(S.pros.filter((p) => p.active === false)) : S.pros.filter((p) => p.id === S.myPro);
    const done = S.appts.filter((a) => a.status === 'concluido' && a.date >= st.from && a.date <= st.to);
    const rows = pros.map((p) => {
      // só entra comissão do que a cliente já pagou (fiado e pacote não pago ficam esperando)
      const all = done.filter((a) => a.professionalId === p.id);
      const unpaid = (a) => !a.payoutId && (a.checkout?.paidStatus === 'pendente' || (a.packageId && S.packages.find((k) => k.id === a.packageId)?.paidStatus === 'pendente'));
      const waiting = all.filter(unpaid);
      const list = all.filter((a) => !unpaid(a));
      const comm = sum(list, (a) => a.commissionValue || 0);
      const paid = sum(list.filter((a) => a.payoutId), (a) => a.commissionValue || 0);
      const ppct = Number(S.staffPriv[p.id]?.productCommission) || 0;
      const openList = list.filter((a) => !a.payoutId);
      const sales = S.sales.filter((x) => x.sellerId === p.id && !x.payoutId && x.date >= st.from && x.date <= st.to);
      const prodSold = round2(sum(openList, (a) => sum(a.checkout?.products || [], (l) => l.price * l.qty)) + sum(sales, (x) => x.total));
      const prodComm = round2(prodSold * ppct / 100);
      const vales = S.payouts.filter((x) => x.kind === 'vale' && x.professionalId === p.id && !x.closingId);
      const valesSum = round2(sum(vales, (x) => x.amount));
      const open = round2(comm - paid);
      return { p, list, openList, waiting, waitComm: round2(sum(waiting, (a) => a.commissionValue || 0)), n: list.length, rev: sum(list, (a) => a.checkout?.commissionBase ?? a.checkout?.service ?? a.price), comm, paid, open, ppct, prodSold, prodComm, sales, vales, valesSum, net: round2(open + prodComm - valesSum) };
    }).filter((r) => r.n || r.p.active !== false);
    const payouts = sortBy(S.payouts.filter((x) => (admin || x.professionalId === S.myPro) && x.kind !== 'vale'), '-paidAt').slice(0, 30);
    const vales = sortBy(S.payouts.filter((x) => (admin || x.professionalId === S.myPro) && x.kind === 'vale'), '-paidAt').slice(0, 30);
    const closings = sortBy(S.closings.filter((x) => admin || x.professionalId === S.myPro), '-month', 'professionalName').slice(0, 40);
    const isMonth = st.from === monthStart(st.from) && st.to === monthEnd(st.from);
    el.innerHTML = `
      <div class="toolbar">
        <div class="chips">${[['semana', '7 dias'], ['q1', '1ª quinzena'], ['q2', '2ª quinzena'], ['mes', 'Este mês'], ['anterior', 'Mês anterior']].map(([k, v]) => `<button class="chip ${st.preset === k ? 'on' : ''}" data-p="${k}">${v}</button>`).join('')}</div>
        <div class="row date-range"><input type="date" id="c-from" value="${st.from}" style="width:auto"><span class="muted">até</span><input type="date" id="c-to" value="${st.to}" style="width:auto"></div>
        ${admin ? `<button class="btn btn-ghost btn-sm" id="c-csv">${icon('download', 15)} Exportar</button><button class="btn btn-ghost btn-sm" id="c-vale">${icon('wallet', 15)} Registrar vale</button>` : ''}
      </div>
      ${admin && isMonth ? `<div class="alert pink mb">${icon('clipboard')}<div class="grow"><b>Fechamento de ${monthLabel(st.from).toLowerCase()}</b><div class="small">Gera o extrato de cada profissional com serviços, produtos e vales descontados, pronto para imprimir e assinar.</div></div></div>` : ''}
      <div class="kpis mb k3" style="grid-template-columns:repeat(3,minmax(0,1fr))">
        <div class="card kpi"><span class="k-label">${icon('scissors')} Atendimentos</span><span class="k-val">${sum(rows, (r) => r.n)}</span><span class="k-sub">${fmtDate(st.from, { short: true })} a ${fmtDate(st.to, { short: true })}</span></div>
        <div class="card kpi"><span class="k-label">${icon('percent')} Comissões geradas</span><span class="k-val">${money(sum(rows, (r) => r.comm))}</span></div>
        <div class="card kpi"><span class="k-label">${icon('wallet')} ${admin ? 'A pagar' : 'A receber'}</span><span class="k-val" style="color:var(--primary-600)">${money(sum(rows, (r) => r.open))}</span><span class="k-sub">já pago: ${money(sum(rows, (r) => r.paid))}</span></div>
      </div>
      <div class="list-cards pro-list">${rows.map((r) => `<div class="card pro-card">
        <div class="top-row">${avatar(r.p.name, r.p.color, 44)}<div class="grow"><b>${esc(r.p.name)}</b><div class="small muted">${S.staffPriv[r.p.id]?.commission ?? '—'}% padrão</div></div></div>
        <div class="stat-row"><div><b>${r.n}</b><span>atendimentos</span></div><div><b>${money(r.rev)}</b><span>em serviços</span></div><div><b>${money(r.comm)}</b><span>comissão</span></div></div>
        ${r.waiting.length ? `<div class="small" style="color:var(--warn)">${icon('clock', 13)} ${money(r.waitComm)} aguardando a cliente pagar (${r.waiting.length} atend.)</div>` : ''}
        ${r.prodComm || r.valesSum ? `<div class="small muted">${[r.prodComm ? `+ ${money(r.prodComm)} em produtos (${r.ppct}%)` : '', r.valesSum ? `− ${money(r.valesSum)} em vales` : ''].filter(Boolean).join(' · ')}</div>` : ''}
        <div class="row between wrap" style="gap:8px"><span>${r.net > 0 ? `<b style="color:var(--primary-600)">${money(r.net)}</b> <span class="small muted">${admin ? 'a pagar' : 'a receber'}</span>` : r.open > 0 || r.prodComm ? `<span class="small muted">vales cobrem o saldo</span>` : '<span class="badge ok">tudo pago</span>'}</span>
          <div class="row"><button class="btn btn-ghost btn-sm" data-det="${r.p.id}">Extrato</button>${admin && (r.open > 0 || r.prodComm > 0) ? `<button class="btn btn-primary btn-sm" data-pay="${r.p.id}">${isMonth ? 'Fechar mês' : 'Pagar'}</button>` : ''}</div></div>
      </div>`).join('') || empty('Sem profissionais.', 'team')}</div>
      ${closings.length ? `<h3 class="section-title">${icon('clipboard')} Fechamentos</h3>
      <div class="card table-wrap"><table class="tbl"><tbody>${closings.map((x) => `<tr class="click" data-cl="${x.id}"><td class="nowrap">${monthLabel(x.from)}</td><td>${esc(x.professionalName || app.proName(x.professionalId))}</td><td class="small muted">${x.count} atend. · comissão ${money(x.commission)}${x.productCommission ? ` + produtos ${money(x.productCommission)}` : ''}${x.advances ? ` − vales ${money(x.advances)}` : ''}</td><td class="num"><b>${money(x.net)}</b></td><td><span class="badge ok">pago</span></td></tr>`).join('')}</tbody></table></div>` : ''}
      ${vales.length ? `<h3 class="section-title">${icon('wallet')} Vales e adiantamentos</h3>
      <div class="card table-wrap"><table class="tbl"><tbody>${vales.map((x) => `<tr><td class="nowrap">${fmtDate(x.date)}</td><td>${esc(app.proName(x.professionalId))}</td><td class="small muted">${esc(x.note || '')}</td><td class="num"><b>${money(x.amount)}</b></td><td>${x.closingId ? '<span class="badge">descontado</span>' : '<span class="badge warn">a descontar</span>'}</td><td class="right">${admin && !x.closingId ? `<button class="icon-btn sm" data-delvale="${x.id}" title="Excluir vale">${icon('trash', 15)}</button>` : ''}</td></tr>`).join('')}</tbody></table></div>` : ''}
      <h3 class="section-title">${icon('clock')} Pagamentos realizados</h3>
      <div class="card table-wrap">${payouts.length ? `<table class="tbl"><tbody>${payouts.map((x) => `<tr><td class="nowrap">${fmtDate(new Date(x.paidAt).toISOString().slice(0, 10))}</td><td>${esc(app.proName(x.professionalId))}</td><td class="small muted">${fmtDate(x.from, { short: true })}–${fmtDate(x.to, { short: true })} · ${x.apptIds?.length || 0} atend. · ${PAY_METHODS[x.method] || ''}</td><td class="num"><b>${money(x.amount)}</b></td></tr>`).join('')}</tbody></table>` : empty('Nenhum pagamento registrado.', 'wallet')}</div>`;
    el.querySelectorAll('[data-p]').forEach((b) => b.onclick = () => { setPreset(b.dataset.p); app.refresh(); });
    el.querySelector('#c-from').onchange = (e) => { st.from = e.target.value; st.preset = ''; app.refresh(); };
    el.querySelector('#c-to').onchange = (e) => { st.to = e.target.value; st.preset = ''; app.refresh(); };
    el.querySelectorAll('[data-det]').forEach((b) => b.onclick = () => extrato(app, rows.find((r) => r.p.id === b.dataset.det)));
    el.querySelectorAll('[data-pay]').forEach((b) => b.onclick = () => pay(app, rows.find((r) => r.p.id === b.dataset.pay), isMonth));
    el.querySelector('#c-vale')?.addEventListener('click', () => openVale(app));
    el.querySelectorAll('[data-delvale]').forEach((b) => b.onclick = async () => {
      const v = S.payouts.find((x) => x.id === b.dataset.delvale); if (!v) return;
      if (!(await confirmDialog({ title: 'Excluir vale', text: `Excluir o vale de <b>${money(v.amount)}</b> de ${esc(app.proName(v.professionalId))}? A saída do caixa também é removida.`, ok: 'Excluir', danger: true }))) return;
      await busy(b, async () => {
        try {
          const fresh = await S.db.get('payouts', v.id).catch(() => null);
          if (fresh?.closingId) return toast('Esse vale já foi descontado num fechamento. Desfaça o fechamento antes.', 'err');
          const fins = await S.db.list('finance', { where: [['payoutId', '==', v.id]] }).catch(() => S.finance.filter((f) => f.payoutId === v.id));
          await S.db.batch([{ op: 'delete', path: 'payouts', id: v.id }, ...fins.map((f) => ({ op: 'delete', path: 'finance', id: f.id }))]);
          toast('Vale excluído.');
        } catch (e) { toast(friendlyError(e), 'err'); }
      });
    });
    el.querySelectorAll('[data-cl]').forEach((b) => b.onclick = () => statement(app, S.closings.find((x) => x.id === b.dataset.cl)));
    el.querySelector('#c-csv')?.addEventListener('click', () => {
      const out = [['Profissional', 'Data', 'Cliente', 'Serviço', 'Valor', '%', 'Comissão', 'Pago']];
      rows.forEach((r) => sortBy(r.list, 'date').forEach((a) => out.push([r.p.name, fmtDate(a.date), a.clientName, a.serviceName, String(a.checkout?.commissionBase ?? a.checkout?.service ?? a.price).replace('.', ','), a.commissionPct, String(a.commissionValue || 0).replace('.', ','), a.payoutId ? 'sim' : 'não'])));
      downloadFile(`comissoes-${st.from}-a-${st.to}.csv`, toCSV(out), 'text/csv;charset=utf-8');
    });
  },
};

function extrato(app, r) {
  modal({
    title: `Extrato — ${r.p.name}`, size: 'lg',
    body: `<p class="small muted mb">${fmtDate(st.from)} a ${fmtDate(st.to)}</p>
      ${r.list.length ? `<div class="table-wrap"><table class="tbl"><thead><tr><th>Data</th><th>Cliente</th><th>Serviço</th><th class="num">Valor</th><th class="num">%</th><th class="num">Comissão</th><th></th></tr></thead><tbody>
      ${sortBy(r.list, 'date', 'start').map((a) => `<tr><td class="nowrap">${fmtDate(a.date, { short: true })}</td><td>${esc(a.clientName)}</td><td>${esc(a.serviceName)}</td><td class="num">${money(a.checkout?.commissionBase ?? a.checkout?.service ?? a.price)}</td><td class="num">${a.commissionPct ?? 0}%</td><td class="num"><b>${money(a.commissionValue || 0)}</b></td><td>${a.payoutId ? '<span class="badge ok">pago</span>' : '<span class="badge warn">aberto</span>'}</td></tr>`).join('')}
      </tbody></table></div>
      <div class="row between mt"><span>Total</span><b style="font-size:18px">${money(r.comm)}</b></div>` : empty('Nenhum atendimento concluído no período.', 'calendar')}`,
    footer: '<button class="btn btn-ghost no-print" onclick="window.print()">Imprimir</button><button class="btn btn-primary" data-close>Fechar</button>',
  });
}

function pay(app, r, isMonth) {
  const open = r.openList.filter((a) => a.commissionValue || a.checkout?.products?.length);
  const m = modal({
    title: `${isMonth ? 'Fechar mês' : 'Pagar comissão'} — ${firstName(r.p.name)}`, size: 'sm',
    body: `<div class="stack"><p>${open.length} atendimento(s) de ${fmtDate(st.from, { short: true })} a ${fmtDate(st.to, { short: true })}</p>
      <div class="card card-pad stack" style="background:var(--surface-2);gap:6px">
        <div class="row between small"><span>Comissão de serviços</span><b>${money(r.open)}</b></div>
        ${r.prodComm ? `<div class="row between small"><span>Produtos vendidos (${r.ppct}% de ${money(r.prodSold)})</span><b>+ ${money(r.prodComm)}</b></div>` : ''}
        ${r.valesSum ? `<div class="row between small"><span>Vales/adiantamentos</span><b style="color:var(--err)">− ${money(r.valesSum)}</b></div>` : ''}
        <label class="field"><span>Ajuste (+ bônus / − desconto)</span><input id="py-adj" inputmode="decimal" value="0"></label>
        <input id="py-adjn" placeholder="Motivo do ajuste (opcional)">
        <div class="row between" style="border-top:1px solid var(--line);padding-top:8px"><span>Total a pagar</span><b id="py-net" style="font-size:22px"></b></div></div>
      <label class="field"><span>Forma de pagamento</span><select id="py-m">${Object.entries(PAY_METHODS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
      <p class="small muted">Os atendimentos ficam marcados como pagos, os vales como descontados e a despesa entra no financeiro. O extrato fica salvo para imprimir.</p></div>`,
    footer: `<button class="btn btn-ghost" data-close>Cancelar</button><button class="btn btn-primary" id="py-ok">Confirmar pagamento</button>`,
  });
  const net = () => round2(r.open + r.prodComm - r.valesSum + parseMoney(m.$('#py-adj').value));
  const draw = () => { m.$('#py-net').textContent = money(Math.max(0, net())); };
  m.$('#py-adj').oninput = draw; draw();
  m.$('#py-ok').onclick = (e) => busy(e.currentTarget, async () => {
    const id = S.db.newId('payouts'); const method = m.$('#py-m').value; const total = Math.max(0, net());
    // dois aparelhos fechando ao mesmo tempo: confere se nada já foi pago
    const already = (await Promise.all(open.map((a) => S.db.get('appointments', a.id).catch(() => null)))).filter((x) => x?.payoutId);
    if (already.length) { toast('Parte destes atendimentos já foi paga em outro aparelho. Atualize a tela.', 'err', 5000); m.close(); return; }
    const adj = parseMoney(m.$('#py-adj').value);
    const closingId = `${st.from.slice(0, 7)}_${r.p.id}_${id.slice(0, 6)}`;
    const items = sortBy(open, 'date', 'start').map((a) => ({ id: a.id, date: a.date, start: a.start, client: a.clientName, service: a.serviceName, value: a.checkout?.commissionBase ?? a.checkout?.service ?? a.price, pct: a.commissionPct ?? 0, commission: a.commissionValue || 0, products: round2(sum(a.checkout?.products || [], (l) => l.price * l.qty)) }));
    const ops = [
      { op: 'set', path: 'payouts', id, data: { professionalId: r.p.id, from: st.from, to: st.to, amount: total, apptIds: open.map((a) => a.id), method, paidAt: Date.now(), by: S.user.uid, closingId } },
      { op: 'set', path: 'closings', id: closingId, data: { professionalId: r.p.id, professionalName: r.p.name, month: st.from.slice(0, 7), from: st.from, to: st.to, count: open.length, services: round2(sum(items, (x) => x.value)), commission: r.open, productSales: r.prodSold, productPct: r.ppct, productCommission: r.prodComm, advances: r.valesSum, valeIds: r.vales.map((v) => v.id), saleIds: r.sales.map((x) => x.id), adjustment: adj, adjustmentNote: m.$('#py-adjn').value.trim(), net: total, items, payoutId: id, method, paidAt: Date.now(), by: S.user.uid } },
      ...open.map((a) => ({ op: 'update', path: 'appointments', id: a.id, data: { payoutId: id } })),
      ...r.vales.map((v) => ({ op: 'update', path: 'payouts', id: v.id, data: { closingId } })),
      ...r.sales.map((x) => ({ op: 'update', path: 'sales', id: x.id, data: { payoutId: id } })),
    ];
    if (total > 0) ops.push({ op: 'set', path: 'finance', id: `po_${id}`, data: { type: 'out', category: 'Comissões', description: `Comissão ${r.p.name} (${fmtDate(st.from, { short: true })}–${fmtDate(st.to, { short: true })})`, amount: total, date: today(), method, status: 'pago', payoutId: id, professionalId: r.p.id, createdAt: Date.now(), by: S.user.uid } });
    try {
      await S.db.batch(ops); toast('Comissão paga e lançada no financeiro.'); m.close();
      setTimeout(() => { const c = S.closings.find((x) => x.id === closingId); if (c) statement(app, c); }, 300);
    } catch (err) { toast(friendlyError(err), 'err'); }
  });
}

function openVale(app) {
  const m = modal({
    title: 'Registrar vale / adiantamento', size: 'sm',
    body: `<form id="vf" class="stack">
      <label class="field"><span>Profissional</span><select name="pro">${app.activePros().map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select></label>
      <div class="grid2"><label class="field"><span>Valor</span><input name="amount" inputmode="decimal" placeholder="0,00"></label><label class="field"><span>Data</span><input type="date" name="date" value="${today()}"></label></div>
      <label class="field"><span>Forma</span><select name="method">${Object.entries(PAY_METHODS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
      <label class="field"><span>Observação</span><input name="note" placeholder="Ex.: adiantamento quinzenal"></label>
      <p class="small muted">O vale sai do caixa agora e é descontado automaticamente no próximo fechamento.</p></form>`,
    footer: `<button class="btn btn-ghost" data-close>Cancelar</button><button class="btn btn-primary" id="vf-ok">Registrar</button>`,
  });
  m.$('#vf-ok').onclick = (e) => busy(e.currentTarget, async () => {
    const f = m.$('#vf'); const amount = parseMoney(f.amount.value);
    if (!(amount > 0)) return toast('Informe o valor.', 'err');
    const id = S.db.newId('payouts'); const pro = app.pro(f.pro.value);
    try {
      await S.db.batch([
        { op: 'set', path: 'payouts', id, data: { kind: 'vale', professionalId: pro.id, amount, date: f.date.value, note: f.note.value.trim(), method: f.method.value, paidAt: Date.now(), closingId: null, by: S.user.uid } },
        { op: 'set', path: 'finance', id: S.db.newId('finance'), data: { type: 'out', category: 'Comissões', description: `Vale — ${pro.name}${f.note.value.trim() ? ` (${f.note.value.trim()})` : ''}`, amount, date: f.date.value, method: f.method.value, status: 'pago', payoutId: id, professionalId: pro.id, createdAt: Date.now(), by: S.user.uid } },
      ]);
      toast('Vale registrado.'); m.close();
    } catch (err) { toast(friendlyError(err), 'err'); }
  });
}

function statement(app, c) {
  if (!c) return;
  const mm = modal({
    title: `Fechamento — ${c.professionalName}`, size: 'lg',
    body: `<div class="stmt">
      <div class="row between"><div><h3 class="display" style="font-size:22px">${esc(S.salon.name)}</h3><div class="small muted">Extrato de comissão · ${monthLabel(c.from)}${c.from !== monthStart(c.from) || c.to !== monthEnd(c.from) ? ` (${fmtDate(c.from)} a ${fmtDate(c.to)})` : ''}</div></div>
        <div style="text-align:right"><b>${esc(c.professionalName)}</b><div class="small muted">Pago em ${fmtDate(new Date(c.paidAt).toISOString().slice(0, 10))} · ${PAY_METHODS[c.method] || ''}</div></div></div>
      <div class="table-wrap mt"><table class="tbl"><thead><tr><th>Data</th><th>Cliente</th><th>Serviço</th><th class="num">Valor</th><th class="num">%</th><th class="num">Comissão</th></tr></thead><tbody>
        ${(c.items || []).map((x) => `<tr><td class="nowrap">${fmtDate(x.date, { short: true })}</td><td>${esc(x.client)}</td><td>${esc(x.service)}</td><td class="num">${money(x.value)}</td><td class="num">${x.pct}%</td><td class="num">${money(x.commission)}</td></tr>`).join('')}
      </tbody></table></div>
      <div class="stmt-tot">
        <div><span>${c.count} atendimento(s) · ${money(c.services)} em serviços</span><b>${money(c.commission)}</b></div>
        ${c.productCommission ? `<div><span>Produtos vendidos: ${money(c.productSales)} × ${c.productPct}%</span><b>+ ${money(c.productCommission)}</b></div>` : ''}
        ${c.advances ? `<div><span>Vales e adiantamentos</span><b>− ${money(c.advances)}</b></div>` : ''}
        ${c.adjustment ? `<div><span>Ajuste${c.adjustmentNote ? ` (${esc(c.adjustmentNote)})` : ''}</span><b>${c.adjustment > 0 ? '+' : '−'} ${money(Math.abs(c.adjustment))}</b></div>` : ''}
        <div class="big"><span>Total pago</span><b>${money(c.net)}</b></div>
      </div>
      <div class="sign"><div>${esc(S.salon.name)}</div><div>${esc(c.professionalName)}</div></div>
    </div>`,
    footer: `${app.can('finance') || app.can('team') ? `<button class="btn btn-ghost no-print" id="st-undo" style="margin-right:auto;color:var(--err)">${icon('undo', 16)} Desfazer fechamento</button>` : ''}<button class="btn btn-ghost" onclick="window.print()">${icon('print', 16)} Imprimir / PDF</button><button class="btn btn-primary" data-close>Fechar</button>`,
  });
  mm.$('#st-undo')?.addEventListener('click', async () => {
    if (!(await confirmDialog({ title: 'Desfazer fechamento', text: `Os ${c.count} atendimento(s) voltam a ficar em aberto, os vales voltam a descontar e a saída de <b>${money(c.net)}</b> sai do caixa. Use se o pagamento foi lançado errado.`, ok: 'Desfazer', danger: true }))) return;
    try { await S.db.batch(await undoClosingOps(c)); toast('Fechamento desfeito.'); mm.close(); } catch (e) { toast(friendlyError(e), 'err'); }
  });
}
