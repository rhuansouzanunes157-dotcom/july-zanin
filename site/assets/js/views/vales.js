// Vale-presente: vender no balcão, confirmar os pedidos do link (Pix), enviar pelo WhatsApp e acompanhar o saldo.
import { S, app as APP } from '../app.js';
import { esc, money, parseMoney, sortBy, today, addDays, fmtDate, fmtDateTime, phoneFmt, phoneKey, phoneValid, maskPhoneInput, waLink, PAY_METHODS, round2, norm } from '../util.js';
import { icon, empty, modal, toast, busy, confirmDialog } from '../ui.js';
import { friendlyError } from '../data.js';
import { ensureOpen } from '../cash.js';
import { giftCfg, giftCode, fmtCode, cleanCode, giftState, GIFT_STATUS, giftText } from '../loyalty.js';

const st = { filter: 'ativos', q: '' };
const FILTERS = [['ativos', 'Ativos'], ['aguardando', 'Aguardando Pix'], ['usados', 'Usados'], ['vencidos', 'Vencidos'], ['todos', 'Todos']];

export const pendingGifts = () => (S.gifts || []).filter((g) => g.status === 'aguardando');

export default {
  id: 'vales', module: 'vales', title: 'Vales-presente', icon: 'gift',
  perm: (app) => app.can('checkout') || app.can('finance'),
  badge: () => { const n = pendingGifts().length; return n ? `<span class="nav-badge">${n}</span>` : ''; },
  actions: () => `<button class="btn btn-primary" id="gc-new">${icon('plus')} <span class="hide-m">Vender vale</span></button>`,
  bindActions(el) { el.querySelector('#gc-new')?.addEventListener('click', () => openGiftForm()); },
  render(el, app) {
    const cfg = giftCfg();
    const all = (S.gifts || []).map((g) => ({ ...g, _s: giftState(g) }));
    const f = {
      ativos: (g) => g._s === 'ativo', aguardando: (g) => g._s === 'aguardando', usados: (g) => g._s === 'usado',
      vencidos: (g) => g._s === 'vencido' || g._s === 'cancelado', todos: () => true,
    };
    const q = norm(st.q); const qc = cleanCode(st.q);
    const list = sortBy(all.filter(f[st.filter]).filter((g) => !q || norm(`${g.fromName} ${g.toName}`).includes(q) || (qc.length >= 3 && g.id.includes(qc))), '-createdAt');
    const live = all.filter((g) => g._s === 'ativo');
    el.innerHTML = `
      ${!cfg.on ? `<div class="alert warn mb">${icon('alert')}<div class="grow">O vale-presente está desligado. ${app.can('settings') ? '<a href="#/config?tab=fidelidade">Ligar em Configurações</a>' : 'Peça para a administradora ligar.'}</div></div>` : ''}
      <div class="kpis k3 mb">
        <div class="card kpi"><span class="k-label">${icon('gift')} Vales ativos</span><span class="k-val">${live.length}</span></div>
        <div class="card kpi"><span class="k-label">${icon('wallet')} Saldo a usar</span><span class="k-val">${money(round2(live.reduce((t, g) => t + (Number(g.balance) || 0), 0)))}</span></div>
        <div class="card kpi"><span class="k-label">${icon('pix')} Aguardando Pix</span><span class="k-val" style="color:var(--primary-600)">${all.filter((g) => g._s === 'aguardando').length}</span></div>
      </div>
      <div class="row wrap mb" style="gap:8px"><input id="gc-q" class="grow" placeholder="Buscar por nome ou código" value="${esc(st.q)}" style="min-width:180px">
      ${cfg.on && cfg.online ? `<button class="btn btn-ghost btn-sm" id="gc-link">${icon('link', 15)} Link para vender</button>` : ''}</div>
      <div class="chips mb">${FILTERS.map(([k, v]) => `<button class="chip ${st.filter === k ? 'on' : ''}" data-f="${k}">${v}${k === 'aguardando' && pendingGifts().length ? ` <b>${pendingGifts().length}</b>` : ''}</button>`).join('')}</div>
      ${list.length ? `<div class="list-cards pro-list">${list.map(card).join('')}</div>` : empty(st.filter === 'aguardando' ? 'Nenhum pedido aguardando pagamento.' : 'Nenhum vale aqui.', 'gift')}`;
    el.querySelectorAll('[data-f]').forEach((b) => b.onclick = () => { st.filter = b.dataset.f; app.refresh(); });
    const qi = el.querySelector('#gc-q'); qi.oninput = () => { st.q = qi.value; clearTimeout(qi._t); qi._t = setTimeout(() => { app.refresh(); const n = document.querySelector('#gc-q'); n?.focus(); n?.setSelectionRange(n.value.length, n.value.length); }, 250); };
    el.querySelector('#gc-link')?.addEventListener('click', () => { navigator.clipboard?.writeText(`${APP.bookingUrl()}#vale`).catch(() => {}); toast('Link copiado! Cole no Instagram ou no WhatsApp.'); });
    el.querySelectorAll('[data-pay]').forEach((b) => b.onclick = () => openConfirm(S.gifts.find((g) => g.id === b.dataset.pay)));
    el.querySelectorAll('[data-det]').forEach((b) => b.onclick = () => openGift(b.dataset.det));
  },
};

function card(g) {
  const s = GIFT_STATUS[g._s];
  const used = round2((Number(g.value) || 0) - (Number(g.balance) || 0));
  return `<div class="card pro-card gift-card" data-gc="${g.id}">
    <div class="top-row"><div class="gift-ic">${icon('gift', 22)}</div><div class="grow"><b>${esc(g.toName || g.fromName)}</b><div class="small muted">${g.toName ? `de ${esc(g.fromName)}` : 'comprou para si'} · ${g.origin === 'online' ? 'pelo link' : 'no balcão'}</div></div><span class="badge ${s.cls}">${s.label}</span></div>
    <div class="row between"><span class="gift-code">${esc(fmtCode(g.id))}</span><b class="gift-val">${money(g.balance)}${used > 0 ? `<span class="tiny muted"> de ${money(g.value)}</span>` : ''}</b></div>
    <div class="small muted">${g.expiresAt ? `válido até ${fmtDate(g.expiresAt)}` : ''}</div>
    <div class="row wrap">
      ${g._s === 'aguardando' ? `<button class="btn btn-ok btn-sm" data-pay="${g.id}">${icon('check', 15)} Confirmar Pix</button>` : ''}
      <button class="btn btn-ghost btn-sm" data-det="${g.id}">Detalhes</button>
    </div></div>`;
}

export function openGiftForm() {
  const cfg = giftCfg();
  if (!cfg.on) return toast('Ligue o vale-presente em Configurações → Fidelidade e vales.', 'err', 5000);
  const vals = cfg.values || [];
  const m = modal({
    title: 'Vender vale-presente', size: 'md',
    body: `<form id="gcf" class="stack">
      <div class="field"><span>Valor</span><div class="slot-pick gift-vals">${vals.map((v, i) => `<button type="button" data-v="${v}" class="${i === 1 || vals.length === 1 ? 'on' : ''}">${money(v)}</button>`).join('')}${cfg.custom ? '<button type="button" data-v="outro">Outro</button>' : ''}</div></div>
      <label class="field ${vals.length ? 'hidden' : ''}" id="gc-vf"><span>Outro valor (R$ ${cfg.min} a ${cfg.max})</span><input id="gc-v" inputmode="decimal"></label>
      <div class="grid2">
        <label class="field"><span>Quem está comprando</span><input id="gc-fn" required placeholder="Nome"></label>
        <label class="field"><span>WhatsApp de quem comprou</span><input id="gc-fp" inputmode="tel" placeholder="(48) 99999-9999"></label>
      </div>
      <label class="field"><span>Para quem é o presente <i class="muted">(opcional)</i></span><input id="gc-tn" placeholder="Nome de quem vai usar"></label>
      <label class="field"><span>Mensagem no vale <i class="muted">(opcional)</i></span><textarea id="gc-msg" rows="2" maxlength="300" placeholder="Ex.: Feliz aniversário!"></textarea></label>
      <div class="grid2">
        <label class="field"><span>Forma de pagamento</span><select id="gc-m">${Object.entries(PAY_METHODS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
        <label class="field"><span>Validade</span><input type="date" id="gc-exp" value="${addDays(today(), cfg.days)}"></label>
      </div>
    </form>`,
    footer: `<button class="btn btn-ghost" data-close>Cancelar</button><button class="btn btn-primary" id="gc-ok">${icon('check')} Vender e gerar código</button>`,
  });
  maskPhoneInput(m.$('#gc-fp'));
  let val = vals.length ? vals[Math.min(1, vals.length - 1)] : null;
  m.$$('[data-v]').forEach((b) => b.onclick = () => {
    m.$$('[data-v]').forEach((x) => x.classList.toggle('on', x === b));
    const other = b.dataset.v === 'outro';
    m.$('#gc-vf').classList.toggle('hidden', !other);
    val = other ? null : Number(b.dataset.v);
    if (other) m.$('#gc-v').focus();
  });
  m.$('#gc-ok').onclick = (e) => busy(e.currentTarget, async () => {
    const value = round2(val ?? parseMoney(m.$('#gc-v').value));
    const fromName = m.$('#gc-fn').value.trim(); const fp = m.$('#gc-fp').value;
    if (!(value >= cfg.min && value <= cfg.max)) return toast(`O valor vai de ${money(cfg.min)} a ${money(cfg.max)}.`, 'err');
    if (fromName.length < 3) return toast('Informe o nome de quem está comprando.', 'err');
    if (fp && !phoneValid(fp)) return toast('WhatsApp inválido. Use DDD + número.', 'err');
    const why = await ensureOpen(); if (why) return toast(why, 'err', 6000);
    const id = giftCode(); const now = Date.now(); const method = m.$('#gc-m').value;
    const g = { value, balance: value, status: 'ativo', origin: 'balcao', fromName, fromPhone: fp ? phoneKey(fp) : '', toName: m.$('#gc-tn').value.trim(), message: m.$('#gc-msg').value.trim(), createdAt: now, paidAt: now, method, expiresAt: m.$('#gc-exp').value || addDays(today(), cfg.days), by: S.user.uid };
    try {
      await S.db.batch([
        { op: 'set', path: 'giftCards', id, data: g },
        { op: 'set', path: 'finance', id: `gc_${id}`, data: { type: 'in', category: 'Vale-presente', description: `Vale-presente ${fmtCode(id)} — ${fromName}`, amount: value, date: today(), method, status: 'pago', giftId: id, createdAt: now, by: S.user.uid } },
      ]);
      m.close(); toast('Vale vendido!'); openGift(id, { ...g, id });
    } catch (err) { toast(friendlyError(err), 'err'); }
  });
}

function openConfirm(g) {
  if (!g) return;
  const m = modal({
    title: 'Confirmar pagamento do vale', size: 'sm',
    body: `<div class="stack"><p><b>${esc(g.fromName)}</b> pediu um vale de <b>${money(g.value)}</b>${g.toName ? ` para ${esc(g.toName)}` : ''} pelo link.</p>
      <div class="alert warn small">${icon('alert', 15)} Só confirme depois de ver o Pix na conta do salão. O comprovante sozinho não garante o pagamento.</div>
      <label class="field"><span>Recebido por</span><select id="gp-m">${Object.entries(PAY_METHODS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
      ${S.salon.wa?.enabled && APP.can('whatsapp') && g.fromPhone ? '<label class="check"><input type="checkbox" id="gp-wa" checked> Enviar o vale pelo WhatsApp automático</label>' : ''}</div>`,
    footer: `<button class="btn btn-ghost" id="gp-no" style="color:var(--err)">Recusar</button><button class="btn btn-ok" id="gp-ok">${icon('check')} Pagamento recebido</button>`,
  });
  m.$('#gp-ok').onclick = (e) => busy(e.currentTarget, async () => {
    const fresh = await S.db.get('giftCards', g.id).catch(() => null);
    if (fresh?.status !== 'aguardando') { toast('Este vale já foi confirmado ou cancelado em outro aparelho.', 'err'); m.close(); return; }
    const why = await ensureOpen(); if (why) return toast(why, 'err', 6000);
    const now = Date.now(); const method = m.$('#gp-m').value;
    const ops = [
      { op: 'update', path: 'giftCards', id: g.id, data: { status: 'ativo', paidAt: now, method, confirmedBy: S.user.uid, updatedAt: now } },
      { op: 'set', path: 'finance', id: `gc_${g.id}`, data: { type: 'in', category: 'Vale-presente', description: `Vale-presente ${fmtCode(g.id)} — ${g.fromName} (pelo link)`, amount: g.value, date: today(), method, status: 'pago', giftId: g.id, createdAt: now, by: S.user.uid } },
    ];
    if (m.$('#gp-wa')?.checked && g.fromPhone) ops.push({ op: 'set', path: 'messages', id: `gc_${g.id}`, data: { status: 'fila', createdAt: now, by: S.user.uid, to: g.fromPhone, name: g.fromName, kind: 'gift', text: giftText({ ...g, status: 'ativo' }) } });
    try { await S.db.batch(ops); toast('Vale liberado!'); m.close(); } catch (err) { toast(friendlyError(err), 'err'); }
  });
  m.$('#gp-no').onclick = async () => {
    if (!(await confirmDialog({ title: 'Recusar pedido', text: 'O Pix não chegou? O vale fica cancelado e não pode ser usado.', ok: 'Recusar', danger: true }))) return;
    try { await S.db.update('giftCards', g.id, { status: 'cancelado', cancelledAt: Date.now(), cancelledBy: S.user.uid, cancelReason: 'Pix não recebido' }); toast('Pedido recusado.'); m.close(); } catch (err) { toast(friendlyError(err), 'err'); }
  };
}

export async function openGift(id, given) {
  const g = given || S.gifts.find((x) => x.id === id) || await S.db.get('giftCards', id).catch(() => null);
  if (!g) return toast('Vale não encontrado.', 'err');
  const s = giftState(g);
  const uses = await S.db.list('giftUses', { where: [['giftId', '==', g.id]] }).catch(() => []);
  const text = giftText(g);
  const m = modal({
    title: 'Vale-presente', size: 'sm',
    body: `<div class="stack">
      <div class="gift-big"><div class="small">${esc(S.salon.name || '')}</div><b>${money(g.value)}</b><div class="gift-code">${esc(fmtCode(g.id))}</div>${g.toName ? `<div class="small">para ${esc(g.toName)}</div>` : ''}</div>
      <div class="row between"><span class="badge ${GIFT_STATUS[s].cls}">${GIFT_STATUS[s].label}</span><b>Saldo ${money(g.balance)}</b></div>
      <div class="small muted">Comprado por ${esc(g.fromName)}${g.fromPhone ? ` · ${esc(phoneFmt(g.fromPhone))}` : ''} em ${fmtDateTime(g.createdAt)}${g.expiresAt ? ` · válido até ${fmtDate(g.expiresAt)}` : ''}</div>
      ${g.message ? `<div class="alert pink small">“${esc(g.message)}”</div>` : ''}
      ${uses.length ? `<div><div class="label">Usos</div>${sortBy(uses, '-at').map((u) => `<div class="row between small" style="padding:4px 0;border-bottom:1px solid var(--line)"><span>${fmtDate(u.date, { short: true })} · ${esc(u.clientName || '')}</span><b>− ${money(u.amount)}</b></div>`).join('')}</div>` : ''}
    </div>`,
    footer: `${APP.can('settings') && ['ativo', 'aguardando'].includes(s) && round2(g.balance) === round2(g.value) ? '<button class="btn btn-ghost" id="gd-cancel" style="color:var(--err)">Cancelar vale</button>' : ''}${g.fromPhone && s !== 'aguardando' ? `<a class="btn btn-wa" target="_blank" rel="noopener" href="${waLink(g.fromPhone, text)}">${icon('whatsapp', 16)} Enviar</a>` : ''}<button class="btn btn-soft" id="gd-copy">${icon('copy', 15)} Copiar</button>`,
  });
  m.$('#gd-copy').onclick = () => { navigator.clipboard?.writeText(text).catch(() => {}); toast('Texto do vale copiado.'); };
  m.$('#gd-cancel')?.addEventListener('click', async () => {
    const paid = g.status === 'ativo';
    if (!(await confirmDialog({ title: 'Cancelar vale', text: paid ? `O vale não poderá mais ser usado. Lança a devolução de ${money(g.value)} como saída do caixa.` : 'O pedido é cancelado.', ok: 'Cancelar vale', danger: true }))) return;
    const now = Date.now();
    const ops = [{ op: 'update', path: 'giftCards', id: g.id, data: { status: 'cancelado', balance: 0, cancelledAt: now, cancelledBy: S.user.uid } }];
    if (paid) ops.push({ op: 'set', path: 'finance', id: `gc_${g.id}_dev`, data: { type: 'out', category: 'Devolução de vale', description: `Devolução do vale ${fmtCode(g.id)} — ${g.fromName}`, amount: g.value, date: today(), method: g.method || 'pix', status: 'pago', giftId: g.id, createdAt: now, by: S.user.uid } });
    try { await S.db.batch(ops); toast('Vale cancelado.'); m.close(); } catch (err) { toast(friendlyError(err), 'err'); }
  });
}
