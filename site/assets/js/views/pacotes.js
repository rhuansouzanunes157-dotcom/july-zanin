import { S, app as APP } from '../app.js';
import { esc, money, parseMoney, sortBy, today, addDays, fmtDate, norm, phoneFmt, PAY_METHODS, round2 } from '../util.js';
import { icon, empty, modal, toast, busy, confirmDialog, avatar } from '../ui.js';
import { packageUsage, packageRemaining, openApptForm, openClient } from '../modals.js';
import { friendlyError } from '../data.js';
import { FID } from '../ledger.js';

const st = { filter: 'ativos' };

export default {
  id: 'pacotes', module: 'pacotes', title: 'Pacotes', icon: 'gift',
  perm: (app) => app.can('clients'),
  actions: (app) => app.can('agendaEdit') ? `<button class="btn btn-primary" id="pk-new">${icon('plus')} <span class="hide-m">Vender pacote</span></button>` : '',
  bindActions(el) { el.querySelector('#pk-new')?.addEventListener('click', () => openPackageForm({})); },
  render(el, app) {
    const all = S.packages.map((p) => ({ ...p, _u: packageUsage(p), _r: packageRemaining(p) }));
    const expired = (p) => p.validUntil && p.validUntil < today();
    const live = (p) => p.status !== 'cancelado';
    const f = {
      ativos: (p) => live(p) && p._u.done < p.sessions && !expired(p),
      agendar: (p) => live(p) && p._r > 0 && !expired(p),
      finalizados: (p) => live(p) && p._u.done >= p.sessions,
      vencidos: (p) => live(p) && expired(p) && p._u.done < p.sessions,
      receber: (p) => live(p) && p.paidStatus === 'pendente',
      cancelados: (p) => !live(p),
    };
    const list = sortBy(all.filter(f[st.filter]), '-createdAt');
    el.innerHTML = `
      <div class="chips mb">${[['ativos', 'Em andamento'], ['agendar', 'Com sessões para agendar'], ['receber', 'A receber'], ['vencidos', 'Vencidos'], ['finalizados', 'Finalizados'], ['cancelados', 'Cancelados']].map(([k, v]) => `<button class="chip ${st.filter === k ? 'on' : ''}" data-f="${k}">${v} <span style="opacity:.7">${all.filter(f[k]).length}</span></button>`).join('')}</div>
      ${list.length ? `<div class="list-cards pro-list">${list.map((p) => `<div class="card pro-card">
        <div class="top-row">${avatar(p.clientName, '#E07A9B', 42)}<div class="grow"><b>${esc(p.clientName)}</b><div class="small muted">${esc(p.serviceName)}</div></div>${p.status === 'cancelado' ? '<span class="badge err">cancelado</span>' : p.paidStatus === 'pendente' ? '<span class="badge warn">a receber</span>' : '<span class="badge ok">pago</span>'}</div>
        <div class="hbar-track" style="height:12px"><div class="hbar-fill" style="width:${(p._u.done / p.sessions) * 100}%"></div></div>
        <div class="stat-row"><div><b>${p._u.done}/${p.sessions}</b><span>realizadas</span></div><div><b>${p._u.scheduled}</b><span>agendadas</span></div><div><b>${p._r}</b><span>a agendar</span></div></div>
        <div class="small muted">${money(p.price)} · ${p.validUntil ? `válido até ${fmtDate(p.validUntil)}${expired(p) ? ' <span class="badge err">vencido</span>' : ''}` : 'sem validade'}</div>
        <div class="row wrap">
          ${live(p) && p._u.done < p.sessions && p._r > 0 && app.can('agendaEdit') ? `<button class="btn btn-primary btn-sm" data-ag="${p.id}">${icon('calendar', 15)} Agendar sessão</button>` : ''}
          ${live(p) && p.paidStatus === 'pendente' && app.can('checkout') ? `<button class="btn btn-ok btn-sm" data-pay="${p.id}">Receber</button>` : ''}
          <button class="btn btn-ghost btn-sm" data-det="${p.id}">Detalhes</button>
        </div></div>`).join('')}</div>` : empty('Nenhum pacote aqui.', 'gift')}`;
    el.querySelectorAll('[data-f]').forEach((b) => b.onclick = () => { st.filter = b.dataset.f; app.refresh(); });
    el.querySelectorAll('[data-ag]').forEach((b) => b.onclick = () => scheduleSession(S.packages.find((p) => p.id === b.dataset.ag)));
    el.querySelectorAll('[data-pay]').forEach((b) => b.onclick = () => payPackage(S.packages.find((p) => p.id === b.dataset.pay)));
    el.querySelectorAll('[data-det]').forEach((b) => b.onclick = () => packageDetails(S.packages.find((p) => p.id === b.dataset.det)));
  },
};

function scheduleSession(p) {
  const svc = APP.service(p.serviceId);
  const proId = (svc?.professionalIds || [])[0];
  const last = sortBy(packageUsage(p).list, '-date')[0];
  openApptForm({ clientId: p.clientId, clientName: p.clientName, clientPhone: p.clientPhone, serviceId: p.serviceId, professionalId: last?.professionalId || proId, packageId: p.id, price: 0, duration: svc?.duration, date: last ? addDays(last.date, 7) > today() ? addDays(last.date, 7) : today() : today() });
}

function packageDetails(p) {
  const u = packageUsage(p);
  const m = modal({
    title: `Pacote — ${p.clientName}`, size: 'md',
    body: `<p><b>${esc(p.serviceName)}</b> · ${p.sessions} sessões · ${money(p.price)}</p>
      <p class="small muted">Vendido em ${fmtDate(new Date(p.createdAt).toISOString().slice(0, 10))}${p.validUntil ? ` · válido até ${fmtDate(p.validUntil)}` : ''}</p>
      ${p.notes ? `<p class="mt-s">${esc(p.notes)}</p>` : ''}
      <h4 class="section-title">Sessões</h4>
      ${u.list.length ? `<table class="tbl"><tbody>${sortBy(u.list, 'date').map((a, i) => `<tr><td>${i + 1}ª</td><td>${fmtDate(a.date)} ${a.start}</td><td>${esc(a.professionalName)}</td><td><span class="badge ${a.status === 'concluido' ? 'ok' : 'info'}">${a.status === 'concluido' ? 'realizada' : 'agendada'}</span></td></tr>`).join('')}</tbody></table>` : '<p class="muted small">Nenhuma sessão agendada ainda.</p>'}`,
    footer: `${S.isAdmin && p.status !== 'cancelado' ? `<button class="btn btn-ghost" id="pkd-del" style="margin-right:auto;color:var(--err)">${icon('x', 16)} Cancelar pacote</button>` : ''}${p.clientId ? '<button class="btn btn-ghost" id="pkd-cli">Ficha da cliente</button>' : ''}<button class="btn btn-primary" data-close>Fechar</button>`,
  });
  m.$('#pkd-cli')?.addEventListener('click', () => { m.close(); openClient(p.clientId); });
  m.$('#pkd-del')?.addEventListener('click', () => { m.close(); cancelPackage(p); });
}

/** Cancelar pacote: devolve o proporcional das sessões não usadas (ou ajusta o que falta receber). Nunca apaga receita já recebida. */
function cancelPackage(p) {
  const u = packageUsage(p);
  const n = Number(p.sessions) || 1; const unit = round2((Number(p.price) || 0) / n);
  const usedValue = round2(Math.min(p.price, unit * u.done));
  const paid = p.paidStatus !== 'pendente';
  const suggested = paid ? round2(Math.max(0, p.price - usedValue)) : 0;
  const future = u.list.filter((a) => a.status !== 'concluido');
  const m = modal({
    title: 'Cancelar pacote', size: 'sm',
    body: `<div class="stack"><p>${esc(p.clientName)} — ${esc(p.serviceName)}: <b>${u.done} de ${n}</b> sessões realizadas (${money(unit)} cada).</p>
      ${paid ? `<label class="field"><span>Valor a devolver</span><input id="pc-v" inputmode="decimal" value="${String(suggested).replace('.', ',')}"><small>Sugestão: sessões não usadas. Coloque 0 se não houver devolução.</small></label>
      <label class="field"><span>Devolvido por</span><select id="pc-m">${Object.entries(PAY_METHODS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>`
      : `<div class="alert warn">${icon('info')} O pacote ainda não foi pago. O valor a receber passa a ser só o das sessões já feitas: <b>${money(usedValue)}</b>.</div>`}
      ${future.length ? `<p class="small muted">${future.length} sessão(ões) agendada(s) continuam na agenda como atendimento avulso, com o preço normal do serviço.</p>` : ''}
    </div>`,
    footer: `<button class="btn btn-ghost" data-close>Voltar</button><button class="btn btn-danger" id="pc-ok">Cancelar pacote</button>`,
  });
  m.$('#pc-ok').onclick = (e) => busy(e.currentTarget, async () => {
    try {
      const now = Date.now();
      const fresh = await S.db.get('packages', p.id).catch(() => null);
      if (fresh?.status === 'cancelado') { toast('Este pacote já foi cancelado.'); m.close(); return; }
      const refund = paid ? round2(Math.min(p.price, Math.max(0, parseMoney(m.$('#pc-v').value)))) : 0;
      const ops = [{ op: 'update', path: 'packages', id: p.id, data: { status: 'cancelado', cancelledAt: now, refund, cancelledBy: S.user.uid } }];
      if (refund > 0) ops.push({ op: 'set', path: 'finance', id: FID.pkgRefund(p.id), data: { type: 'out', category: 'Devolução de pacote', description: `Devolução pacote ${p.serviceName} — ${p.clientName}`, amount: refund, date: today(), method: m.$('#pc-m').value, status: 'pago', packageId: p.id, clientId: p.clientId, clientName: p.clientName, createdAt: now, by: S.user.uid } });
      if (!paid) {
        const fins = (await S.db.list('finance', { where: [['packageId', '==', p.id]] }).catch(() => [])).filter((f) => f.type === 'in' && f.status === 'pendente');
        fins.forEach((f, i) => ops.push(i === 0 && usedValue > 0 ? { op: 'update', path: 'finance', id: f.id, data: { amount: usedValue, description: `${f.description} (cancelado: ${u.done} sessão(ões) feitas)` } } : { op: 'delete', path: 'finance', id: f.id }));
        ops.push({ op: 'update', path: 'packages', id: p.id, data: { price: usedValue } });
      }
      const svc = APP.service(p.serviceId);
      future.forEach((a) => ops.push({ op: 'update', path: 'appointments', id: a.id, data: { packageId: null, price: Number(svc?.price) || 0 } }));
      await S.db.batch(ops); toast('Pacote cancelado.'); m.close();
    } catch (err) { toast(friendlyError(err), 'err'); }
  });
}

async function payPackage(p) {
  const m = modal({
    title: 'Receber pacote', size: 'sm',
    body: `<p class="mb">${esc(p.clientName)} — <b>${money(p.price)}</b></p><label class="field"><span>Forma de pagamento</span><select id="pp-m">${Object.entries(PAY_METHODS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>`,
    footer: `<button class="btn btn-ghost" data-close>Voltar</button><button class="btn btn-ok" id="pp-ok">Confirmar</button>`,
  });
  m.$('#pp-ok').onclick = (e) => busy(e.currentTarget, async () => {
    const method = m.$('#pp-m').value;
    try {
      const fins = await S.db.list('finance', { where: [['packageId', '==', p.id], ['status', '==', 'pendente']] }).catch(() => []);
      await S.db.batch([{ op: 'update', path: 'packages', id: p.id, data: { paidStatus: 'pago', paidAt: Date.now() } }, ...fins.filter((f) => f.status === 'pendente').map((f) => ({ op: 'update', path: 'finance', id: f.id, data: { status: 'pago', method, paidAt: Date.now() } }))]);
      toast('Pagamento registrado.'); m.close();
    } catch (err) { toast(friendlyError(err), 'err'); }
  });
}

export function openPackageForm({ clientId }) {
  const c = clientId ? APP.client(clientId) : null;
  const svcs = sortBy(S.services.filter((s) => s.active !== false), 'name');
  const m = modal({
    title: 'Vender pacote', size: 'md',
    body: `<form id="pkf" class="stack">
      <label class="field ac"><span>Cliente</span><input id="pk-cn" value="${esc(c?.name || '')}" placeholder="Buscar cliente" ${c ? 'readonly' : ''}><div class="ac-list hidden" id="pk-ac"></div></label>
      <label class="field"><span>Serviço</span><select id="pk-s">${svcs.map((s) => `<option value="${s.id}">${esc(s.name)} — ${money(s.price)}</option>`).join('')}</select></label>
      <div class="grid3">
        <label class="field"><span>Nº de sessões</span><input type="number" id="pk-n" min="1" value="4"></label>
        <label class="field"><span>Valor total</span><input id="pk-v" inputmode="decimal"></label>
        <label class="field"><span>Validade</span><input type="date" id="pk-val" value="${addDays(today(), 120)}"></label>
      </div>
      <p class="small muted" id="pk-hint"></p>
      <div class="grid2">
        <label class="field"><span>Pagamento</span><select id="pk-ps"><option value="pago">Pago agora</option><option value="pendente">A receber</option></select></label>
        <label class="field"><span>Forma</span><select id="pk-m">${Object.entries(PAY_METHODS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
      </div>
      <label class="field"><span>Observações</span><input id="pk-o"></label>
    </form>`,
    footer: `<button class="btn btn-ghost" data-close>Cancelar</button><button class="btn btn-primary" id="pk-ok">Vender pacote</button>`,
  });
  let cid = clientId || null;
  const calc = () => {
    const s = APP.service(m.$('#pk-s').value); const n = Number(m.$('#pk-n').value) || 1;
    const full = (s?.price || 0) * n;
    if (!m.$('#pk-v').dataset.touched) m.$('#pk-v').value = String(round2(full * 0.9)).replace('.', ',');
    const v = parseMoney(m.$('#pk-v').value);
    m.$('#pk-hint').textContent = full ? `Avulso sairia ${money(full)} · desconto de ${money(full - v)} (${Math.round((1 - v / full) * 100)}%)` : '';
  };
  m.$('#pk-s').onchange = calc; m.$('#pk-n').oninput = calc; m.$('#pk-v').oninput = () => { m.$('#pk-v').dataset.touched = 1; calc(); }; calc();
  const inp = m.$('#pk-cn'), ac = m.$('#pk-ac');
  inp.oninput = () => {
    cid = null; const q = norm(inp.value);
    const res = q.length < 2 ? [] : S.clients.filter((x) => norm(x.name).includes(q)).slice(0, 6);
    ac.innerHTML = res.map((x) => `<div class="ac-item" data-id="${x.id}"><span>${esc(x.name)}</span><small>${esc(phoneFmt(x.phone))}</small></div>`).join('');
    ac.classList.toggle('hidden', !res.length);
    ac.querySelectorAll('[data-id]').forEach((el) => el.onmousedown = (e) => { e.preventDefault(); cid = el.dataset.id; inp.value = APP.client(cid).name; ac.classList.add('hidden'); });
  };
  inp.onblur = () => setTimeout(() => ac.classList.add('hidden'), 150);
  m.$('#pk-ok').onclick = (e) => busy(e.currentTarget, async () => {
    const cl = cid && APP.client(cid);
    if (!cl) return toast('Escolha uma cliente cadastrada.', 'err');
    const s = APP.service(m.$('#pk-s').value);
    const price = round2(Math.max(0, parseMoney(m.$('#pk-v').value))), status = m.$('#pk-ps').value, method = m.$('#pk-m').value;
    const id = S.db.newId('packages');
    const ops = [{ op: 'set', path: 'packages', id, data: { clientId: cl.id, clientName: cl.name, clientPhone: cl.phone || '', serviceId: s.id, serviceName: s.name, sessions: Number(m.$('#pk-n').value) || 1, price, paidStatus: status, validUntil: m.$('#pk-val').value || '', notes: m.$('#pk-o').value.trim(), createdAt: Date.now(), by: S.user.uid } }];
    if (price > 0) ops.push({ op: 'set', path: 'finance', id: FID.pkg(id), data: { type: 'in', category: 'Pacote', description: `Pacote ${s.name} — ${cl.name}`, amount: price, date: today(), method, status, packageId: id, clientId: cl.id, clientName: cl.name, createdAt: Date.now(), by: S.user.uid } });
    try { await S.db.batch(ops); toast('Pacote vendido!'); m.close(); APP.go('#/pacotes'); } catch (err) { toast(friendlyError(err), 'err'); }
  });
}
