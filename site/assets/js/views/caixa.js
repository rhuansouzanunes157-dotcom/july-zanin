// Caixa do dia: o caixa de cada atendente e o fechamento geral do dia pela admin
import { S } from '../app.js';
import { esc, money, parseMoney, round2, sum, today, addDays, fmtDate, fmtDateTime, sortBy, PAY_METHODS } from '../util.js';
import { icon, modal, toast, busy, empty } from '../ui.js';
import { friendlyError } from '../data.js';
import { METHODS, MOVE_KINDS, cashId, dayDoc, dayClosed, expectedOf, diffOf, peopleOf, personName, fmtDiff, entriesOf, dayOf } from '../cash.js';

const st = { date: today() };
const STATUS = { aberto: ['Aberto', 'info'], fechado: ['Fechado, aguardando conferência', 'warn'], conferido: ['Conferido', 'ok'] };
const totalOf = (o) => round2(sum(METHODS, (k) => o?.[k] || 0));

export default {
  id: 'caixa', module: 'financeiro', title: 'Caixa do dia', short: 'Caixa', icon: 'cash',
  perm: (app) => app.can('checkout') || app.can('finance'),
  subtitle: (app) => app.can('finance') ? 'Caixa de cada atendente e fechamento do dia' : 'Abra, movimente e feche o seu caixa',
  render(el, app) {
    const admin = app.can('finance');
    const d = st.date; const day = dayDoc(d); const closed = !!day?.closed;
    const mine = S.cash.find((c) => c.id === cashId(d, S.user.uid));
    const meExp = expectedOf(S.user.uid, d, { cash: mine });
    const people = admin ? peopleOf(d) : [];
    const rows = people.map((uid) => { const c = S.cash.find((x) => x.id === cashId(d, uid)); const e = expectedOf(uid, d, { cash: c }); return { uid, c, e, name: personName(uid), diff: c?.counted ? diffOf(e.exp, c.counted) : null }; });
    const pend = rows.filter((r) => r.c?.status !== 'conferido');
    const dayIn = S.finance.filter((f) => f.status === 'pago' && f.type === 'in' && dayOf(f) === d);
    const dayOut = S.finance.filter((f) => f.status === 'pago' && f.type === 'out' && dayOf(f) === d);
    const hist = sortBy(S.cash.filter((c) => c.counted && (admin || c.uid === S.user.uid) && c.date >= addDays(today(), -60)), '-date');
    const histRows = hist.map((c) => ({ c, diff: c.diffTotal ?? diffOf(expectedOf(c.uid, c.date, { cash: c }).exp, c.counted).total })).filter((x) => Math.abs(x.diff) >= 0.01);
    const byPerson = {}; histRows.forEach((x) => { const k = x.c.name || personName(x.c.uid); (byPerson[k] ||= { n: 0, v: 0 }); byPerson[k].n++; byPerson[k].v = round2(byPerson[k].v + x.diff); });

    el.innerHTML = `
      <div class="ag-toolbar"><div class="ag-date"><button class="icon-btn sm" data-d="-1">${icon('chevL')}</button><span class="lbl" style="cursor:default">${d === today() ? 'Hoje, ' : ''}${fmtDate(d)}</span><button class="icon-btn sm" data-d="1" ${d >= today() ? 'disabled' : ''}>${icon('chevR')}</button></div>
        ${d !== today() ? '<button class="btn btn-ghost btn-sm" data-today>Hoje</button>' : ''}</div>
      ${closed ? `<div class="alert ok mt-s" id="cx-closed">${icon('lock')} <div class="grow"><b>Dia fechado</b> por ${esc(day.byName || 'admin')} ${day.closedAt ? `em ${fmtDateTime(day.closedAt)}` : ''}. Nenhum lançamento deste dia pode ser criado ou alterado.${(day.reopens || []).length ? `<div class="tiny muted">Reaberto ${day.reopens.length}× antes (último motivo: ${esc(day.reopens.at(-1).reason)})</div>` : ''}</div>${admin ? '<button class="btn btn-soft btn-sm" id="cx-reopen-day">Reabrir dia</button>' : ''}</div>` : ''}

      <div class="card card-pad mt" id="cx-mine">
        <div class="row between wrap"><h3 class="cx-h">Meu caixa</h3>${mine ? `<span class="badge ${STATUS[mine.status]?.[1] || ''}">${STATUS[mine.status]?.[0] || mine.status}</span>` : '<span class="badge">Não aberto</span>'}</div>
        ${!mine ? `<p class="muted small">Abra o caixa informando o troco que você tem na gaveta. Se você esquecer, ele abre sozinho com troco R$ 0,00 no primeiro recebimento.</p>
          ${!closed && d === today() ? `<button class="btn btn-primary mt-s" id="cx-open">${icon('cash')} Abrir meu caixa</button>` : ''}` : `
          <div class="cx-grid mt-s">${METHODS.filter((k) => k === 'dinheiro' || meExp.exp[k] || mine.counted?.[k]).map((k) => `<div class="cx-m"><span class="tiny muted">${PAY_METHODS[k]}</span><b>${money(meExp.exp[k])}</b>${mine.counted ? `<span class="tiny">informado ${money(mine.counted[k] || 0)} · ${fmtDiff(round2((mine.counted[k] || 0) - meExp.exp[k]))}</span>` : ''}</div>`).join('')}</div>
          <div class="small muted mt-s">Troco inicial ${money(meExp.opening)}${meExp.supr ? ` · suprimento ${money(meExp.supr)}` : ''}${meExp.sangria ? ` · sangria ${money(meExp.sangria)}` : ''}${meExp.entrega ? ` · entregue à admin ${money(meExp.entrega)}` : ''} · ${meExp.list.length} lançamento(s)</div>
          ${meExp.moves.length ? `<div class="cx-moves mt-s">${sortBy(meExp.moves, 'at').map((m) => `<div class="row small"><span class="nowrap muted">${fmtDateTime(m.at).split(' ').pop()}</span><span class="grow">${esc(MOVE_KINDS[m.kind] || m.kind)}${m.reason ? ` — ${esc(m.reason)}` : ''}</span><b class="nowrap">${m.kind === 'suprimento' ? '+' : '−'} ${money(m.amount)}</b></div>`).join('')}</div>` : ''}
          ${mine.checkNote ? `<div class="alert info mt-s small">${icon('info')} ${esc(mine.checkNote)}</div>` : ''}
          <div class="row wrap mt" style="gap:8px">${mine.status === 'aberto' && !closed ? `
            <button class="btn btn-ghost btn-sm" id="cx-opening">Troco inicial</button>
            <button class="btn btn-ghost btn-sm" data-mv="suprimento">+ Suprimento</button>
            <button class="btn btn-ghost btn-sm" data-mv="sangria">− Sangria</button>
            <button class="btn btn-ghost btn-sm" data-mv="entrega">Entregar dinheiro</button>
            <button class="btn btn-primary" id="cx-close">${icon('lock')} Fechar meu caixa</button>` : ''}
            ${mine.status === 'fechado' && !closed ? '<button class="btn btn-soft btn-sm" id="cx-reopen">Reabrir para corrigir</button>' : ''}</div>`}
      </div>

      ${admin ? `<div class="card card-pad mt" id="cx-team"><div class="row between wrap"><h3 class="cx-h">Caixas da equipe</h3><span class="small muted">${rows.length ? `${rows.length - pend.length} de ${rows.length} conferido(s)` : ''}</span></div>
        ${rows.length ? `<div class="table-wrap mt-s"><table class="tbl"><thead><tr><th>Quem recebeu</th><th>Situação</th><th class="num">Esperado</th><th class="num">Informado</th><th class="num">Diferença</th><th></th></tr></thead><tbody>
          ${rows.map((r) => `<tr><td><b>${esc(r.name)}</b><div class="tiny muted">${r.e.list.length} lançamento(s)</div></td><td><span class="badge ${STATUS[r.c?.status]?.[1] || 'warn'}">${r.c ? STATUS[r.c.status]?.[0] : 'Sem caixa aberto'}</span></td>
            <td class="num">${money(totalOf(r.e.exp))}</td><td class="num">${r.c?.counted ? money(totalOf(r.c.counted)) : '—'}</td><td class="num">${r.diff ? fmtDiff(r.diff.total) : '—'}</td>
            <td class="num"><button class="btn btn-soft btn-sm" data-check="${r.uid}">${r.c?.status === 'conferido' ? 'Ver' : 'Conferir'}</button></td></tr>`).join('')}
        </tbody></table></div>` : empty('Ninguém recebeu nada neste dia.', 'cash')}
      </div>

      <div class="card card-pad mt" id="cx-day"><h3 class="cx-h">Fechamento do dia</h3>
        <div class="cx-grid mt-s">${METHODS.map((k) => { const v = round2(sum(dayIn.filter((f) => (f.method || 'outro') === k), (f) => f.amount)); return v ? `<div class="cx-m"><span class="tiny muted">${PAY_METHODS[k]}</span><b>${money(v)}</b></div>` : ''; }).join('')}
          <div class="cx-m"><span class="tiny muted">Entradas</span><b>${money(sum(dayIn, (f) => f.amount))}</b></div><div class="cx-m"><span class="tiny muted">Saídas</span><b>${money(sum(dayOut, (f) => f.amount))}</b></div></div>
        <div class="small muted mt-s">Inclui sinais pagos por Pix e lançamentos feitos direto no financeiro.</div>
        ${closed ? '' : pend.length ? `<div class="alert warn mt-s">${icon('alert')} Para fechar o dia, confira antes: ${pend.map((r) => esc(r.name)).join(', ')}.</div>` : ''}
        ${closed ? '' : `<button class="btn btn-primary mt" id="cx-close-day" ${pend.length ? 'disabled' : ''}>${icon('lock')} Fechar o dia ${fmtDate(d, { short: true })}</button>`}
      </div>` : ''}

      <div class="card card-pad mt" id="cx-hist"><h3 class="cx-h">Histórico de diferenças (60 dias)</h3>
        ${Object.keys(byPerson).length ? `<div class="row wrap mt-s" style="gap:8px">${Object.entries(byPerson).map(([n, x]) => `<span class="chip">${esc(n)}: ${x.n}× · ${fmtDiff(x.v)}</span>`).join('')}</div>
          <div class="table-wrap mt-s"><table class="tbl"><thead><tr><th>Dia</th><th>Quem</th><th class="num">Diferença</th><th>Observação</th></tr></thead><tbody>
          ${histRows.slice(0, 40).map((x) => `<tr><td class="nowrap">${fmtDate(x.c.date, { short: true })}</td><td>${esc(x.c.name || personName(x.c.uid))}</td><td class="num">${fmtDiff(x.diff)}</td><td class="small">${esc(x.c.note || '')}${x.c.checkNote ? ` <span class="muted">· admin: ${esc(x.c.checkNote)}</span>` : ''}</td></tr>`).join('')}</tbody></table></div>`
        : '<p class="small muted mt-s">Nenhuma sobra ou falta de caixa nos últimos 60 dias.</p>'}
      </div>`;

    el.querySelectorAll('[data-d]').forEach((b) => b.onclick = () => { st.date = addDays(st.date, Number(b.dataset.d)); app.refresh(); });
    el.querySelector('[data-today]')?.addEventListener('click', () => { st.date = today(); app.refresh(); });
    el.querySelector('#cx-open')?.addEventListener('click', () => openOpening(null));
    el.querySelector('#cx-opening')?.addEventListener('click', () => openOpening(mine));
    el.querySelectorAll('[data-mv]').forEach((b) => b.onclick = () => openMove(b.dataset.mv, mine));
    el.querySelector('#cx-close')?.addEventListener('click', () => openClose(mine));
    el.querySelector('#cx-reopen')?.addEventListener('click', (e) => busy(e.currentTarget, async () => { try { await S.db.update('cash', mine.id, { status: 'aberto', reopenedAt: Date.now() }); toast('Caixa reaberto.'); } catch (err) { toast(friendlyError(err), 'err'); } }));
    el.querySelectorAll('[data-check]').forEach((b) => b.onclick = () => openCheck(app, rows.find((r) => r.uid === b.dataset.check)));
    el.querySelector('#cx-close-day')?.addEventListener('click', () => closeDay(d, rows, dayIn, dayOut));
    el.querySelector('#cx-reopen-day')?.addEventListener('click', () => reopenDay(day));
  },
};

function openOpening(c) {
  const m = modal({ title: c ? 'Troco inicial' : 'Abrir meu caixa', size: 'sm',
    body: `<label class="field"><span>Quanto tem de troco na gaveta agora?</span><input id="cx-op" inputmode="decimal" value="${c ? String(c.opening || 0).replace('.', ',') : ''}" placeholder="0,00"></label>`,
    footer: '<button class="btn btn-ghost" data-close>Cancelar</button><button class="btn btn-primary" id="cx-op-ok">Salvar</button>' });
  m.$('#cx-op').focus();
  m.$('#cx-op-ok').onclick = (e) => busy(e.currentTarget, async () => {
    const opening = Math.max(0, parseMoney(m.$('#cx-op').value));
    try {
      if (c) await S.db.update('cash', c.id, { opening });
      else await S.db.set('cash', cashId(today(), S.user.uid), { date: today(), uid: S.user.uid, name: S.me?.name || '', proId: S.myPro || null, opening, status: 'aberto', openedAt: Date.now() });
      m.close(); toast(c ? 'Troco atualizado.' : 'Caixa aberto.');
    } catch (err) { toast(friendlyError(err), 'err'); }
  });
}

function openMove(kind, c) {
  const m = modal({ title: MOVE_KINDS[kind], size: 'sm',
    body: `<form id="mv" class="stack"><label class="field"><span>Valor em dinheiro</span><input name="amount" inputmode="decimal" placeholder="0,00"></label>
      <label class="field"><span>Motivo</span><input name="reason" maxlength="120" placeholder="${kind === 'sangria' ? 'Ex.: pagamento do motoboy' : kind === 'suprimento' ? 'Ex.: troco trazido pela July' : 'Ex.: entregue para a July no fim do turno'}"></label></form>`,
    footer: '<button class="btn btn-ghost" data-close>Cancelar</button><button class="btn btn-primary" id="mv-ok">Registrar</button>' });
  m.$('#mv-ok').onclick = (e) => busy(e.currentTarget, async () => {
    const f = m.$('#mv'); const amount = parseMoney(f.amount.value); const reason = f.reason.value.trim();
    if (!(amount > 0)) return toast('Informe o valor.', 'err');
    if (kind !== 'entrega' && reason.length < 3) return toast('Diga o motivo, ele aparece na conferência.', 'err');
    try { await S.db.add('cashMoves', { cashId: c.id, date: c.date, uid: S.user.uid, kind, amount, reason, at: Date.now(), by: S.user.uid }); m.close(); toast('Registrado.'); } catch (err) { toast(friendlyError(err), 'err'); }
  });
}

function countForm(exp, counted = {}) {
  return `<div class="stack" style="gap:8px">${METHODS.filter((k) => k === 'dinheiro' || exp[k]).map((k) => `<div class="cx-count"><span><b>${PAY_METHODS[k]}</b><div class="tiny muted">esperado ${money(exp[k])}</div></span><input data-cnt="${k}" inputmode="decimal" value="${counted[k] != null ? String(counted[k]).replace('.', ',') : ''}" placeholder="0,00"><span class="cx-dif" data-dif="${k}"></span></div>`).join('')}</div>`;
}

function openClose(c) {
  const e = expectedOf(c.uid, c.date, { cash: c });
  const m = modal({ title: 'Fechar meu caixa', size: 'md',
    body: `<p class="small muted">Conte o dinheiro da gaveta e confira na maquininha e no app do banco. Digite o que você <b>tem</b>, não o que o sistema diz.</p>
      ${countForm(e.exp)}
      <div class="row between mt"><span>Diferença total</span><b id="cx-tot"></b></div>
      <label class="field mt-s"><span>Observação <i class="muted">(obrigatória se tiver diferença)</i></span><input id="cx-note" maxlength="200"></label>`,
    footer: '<button class="btn btn-ghost" data-close>Cancelar</button><button class="btn btn-primary" id="cx-ok">Fechar caixa</button>' });
  const read = () => Object.fromEntries(METHODS.map((k) => [k, round2(parseMoney(m.$(`[data-cnt="${k}"]`)?.value || '0'))]));
  const calc = () => { const d = diffOf(e.exp, read()); m.$$('[data-dif]').forEach((s) => s.innerHTML = m.$(`[data-cnt="${s.dataset.dif}"]`).value ? fmtDiff(d[s.dataset.dif]) : ''); m.$('#cx-tot').innerHTML = fmtDiff(d.total); return d; };
  m.$$('[data-cnt]').forEach((i) => i.oninput = calc); calc();
  m.$('#cx-ok').onclick = (ev) => busy(ev.currentTarget, async () => {
    if (m.$$('[data-cnt]').some((i) => !i.value.trim())) return toast('Preencha todas as formas (pode ser 0).', 'err');
    const d = calc(); const note = m.$('#cx-note').value.trim();
    if (Math.abs(d.total) >= 0.01 && note.length < 3) return toast('Tem diferença: explique na observação.', 'err');
    try { await S.db.update('cash', c.id, { status: 'fechado', counted: read(), expected: e.exp, diffTotal: d.total, note, closedAt: Date.now() }); m.close(); toast('Caixa fechado. Agora a administração confere.'); } catch (err) { toast(friendlyError(err), 'err'); }
  });
}

function openCheck(app, r) {
  const { c, e } = r; const done = c?.status === 'conferido';
  const d = c?.counted ? diffOf(e.exp, c.counted) : null;
  const m = modal({ title: `Caixa de ${r.name}`, size: 'lg',
    body: `${!c ? `<div class="alert warn">${icon('alert')} ${esc(r.name)} recebeu sem abrir o caixa. Você pode conferir direto pelo que tem em mãos.</div>` : ''}
      ${c?.status === 'aberto' ? `<div class="alert info">${icon('clock')} Ainda não fechou o caixa. Se ela já foi embora, informe você o que recebeu dela.</div>` : ''}
      <div class="table-wrap"><table class="tbl"><thead><tr><th>Forma</th><th class="num">Esperado</th><th class="num">Informado</th><th class="num">Diferença</th></tr></thead><tbody>
        ${METHODS.filter((k) => k === 'dinheiro' || e.exp[k] || c?.counted?.[k]).map((k) => `<tr><td>${PAY_METHODS[k]}</td><td class="num">${money(e.exp[k])}</td><td class="num">${c?.counted ? money(c.counted[k] || 0) : '—'}</td><td class="num">${d ? fmtDiff(d[k]) : '—'}</td></tr>`).join('')}
      </tbody></table></div>
      <div class="small muted">Troco inicial ${money(e.opening)} · suprimento ${money(e.supr)} · sangria ${money(e.sangria)} · entregue à admin ${money(e.entrega)}</div>
      ${c?.note ? `<div class="alert info mt-s small">Observação dela: ${esc(c.note)}</div>` : ''}
      ${e.moves.length ? `<div class="label mt">Movimentos</div>${e.moves.map((mv) => `<div class="row small"><span class="grow">${esc(MOVE_KINDS[mv.kind])}${mv.reason ? ` — ${esc(mv.reason)}` : ''}</span><b>${money(mv.amount)}</b></div>`).join('')}` : ''}
      <details class="mt"><summary class="small">Lançamentos (${e.list.length})</summary>${e.list.map((f) => `<div class="row small"><span class="grow">${esc(f.description || f.category)}</span><span class="muted">${PAY_METHODS[f.method] || ''}</span><b class="nowrap">${f.type === 'out' ? '−' : ''}${money(f.amount)}</b></div>`).join('') || '<span class="small muted">Nenhum</span>'}</details>
      ${!done && (!c || c.status === 'aberto') ? `<div class="label mt">O que ela entregou / tem em mãos</div>${countForm(e.exp)}` : ''}
      ${!done ? '<label class="field mt"><span>Observação da conferência</span><input id="ck-note" maxlength="200" placeholder="Ex.: faltaram R$ 5, combinado descontar"></label>' : c.checkNote ? `<div class="small mt">Conferido por ${esc(c.checkedByName || 'admin')}: ${esc(c.checkNote)}</div>` : ''}`,
    footer: done ? '<button class="btn btn-ghost" id="ck-undo">Desfazer conferência</button><button class="btn btn-primary" data-close>Fechar</button>'
      : `<button class="btn btn-ghost" data-close>Cancelar</button>${c?.status === 'fechado' ? '<button class="btn btn-soft" id="ck-back">Devolver para corrigir</button>' : ''}<button class="btn btn-ok" id="ck-ok">${icon('check')} Confirmar caixa</button>`,
  });
  const read = () => Object.fromEntries(METHODS.map((k) => [k, round2(parseMoney(m.$(`[data-cnt="${k}"]`)?.value || '0'))]));
  m.$$('[data-cnt]').forEach((i) => i.oninput = () => { const dd = diffOf(e.exp, read()); m.$$('[data-dif]').forEach((s) => s.innerHTML = fmtDiff(dd[s.dataset.dif])); });
  const id = cashId(st.date, r.uid);
  m.$('#ck-ok')?.addEventListener('click', (ev) => busy(ev.currentTarget, async () => {
    const note = m.$('#ck-note').value.trim(); const now = Date.now();
    const counted = c?.counted && c.status === 'fechado' ? c.counted : read();
    const dd = diffOf(e.exp, counted);
    if (Math.abs(dd.total) >= 0.01 && note.length < 3 && !c?.note) return toast('Tem diferença: escreva o que foi combinado.', 'err');
    const data = { date: st.date, uid: r.uid, name: c?.name || r.name, opening: c?.opening || 0, status: 'conferido', counted, expected: e.exp, diffTotal: dd.total, checkNote: note, checkedBy: S.user.uid, checkedByName: S.me?.name || '', checkedAt: now, ...(c?.closedAt ? {} : { closedAt: now }) };
    try { await S.db.set('cash', id, data, { merge: true }); m.close(); toast('Caixa conferido.'); } catch (err) { toast(friendlyError(err), 'err'); }
  }));
  m.$('#ck-back')?.addEventListener('click', (ev) => busy(ev.currentTarget, async () => {
    const note = m.$('#ck-note').value.trim(); if (note.length < 3) return toast('Diga o que ela precisa corrigir.', 'err');
    try { await S.db.update('cash', id, { status: 'aberto', checkNote: note }); m.close(); toast('Devolvido. Ela vê sua observação no caixa dela.'); } catch (err) { toast(friendlyError(err), 'err'); }
  }));
  m.$('#ck-undo')?.addEventListener('click', (ev) => busy(ev.currentTarget, async () => {
    if (dayClosed(st.date)) return toast('O dia está fechado. Reabra o dia primeiro.', 'err');
    try { await S.db.update('cash', id, { status: 'fechado' }); m.close(); } catch (err) { toast(friendlyError(err), 'err'); }
  }));
}

function closeDay(d, rows, dayIn, dayOut) {
  const m = modal({ title: `Fechar o dia ${fmtDate(d, { short: true })}`, size: 'sm',
    body: `<p>Depois de fechado, ninguém consegue lançar ou alterar nada com data de ${fmtDate(d, { short: true })}. Só você pode reabrir, informando o motivo.</p>
      <div class="row between"><span>Entradas</span><b>${money(sum(dayIn, (f) => f.amount))}</b></div><div class="row between"><span>Saídas</span><b>${money(sum(dayOut, (f) => f.amount))}</b></div>
      <div class="row between"><span>Diferenças de caixa</span><b>${fmtDiff(round2(sum(rows, (r) => r.c?.diffTotal || 0)))}</b></div>`,
    footer: '<button class="btn btn-ghost" data-close>Cancelar</button><button class="btn btn-primary" id="cd-ok">Fechar o dia</button>' });
  m.$('#cd-ok').onclick = (e) => busy(e.currentTarget, async () => {
    const prev = dayDoc(d);
    const totals = Object.fromEntries(METHODS.map((k) => [k, round2(sum(dayIn.filter((f) => (f.method || 'outro') === k), (f) => f.amount))]));
    try {
      await S.db.set('cashDays', d, { date: d, closed: true, closedAt: Date.now(), by: S.user.uid, byName: S.me?.name || '', totals, in: round2(sum(dayIn, (f) => f.amount)), out: round2(sum(dayOut, (f) => f.amount)), people: rows.map((r) => ({ uid: r.uid, name: r.name, diff: r.c?.diffTotal || 0 })), reopens: prev?.reopens || [] });
      m.close(); toast('Dia fechado.');
    } catch (err) { toast(friendlyError(err), 'err'); }
  });
}

function reopenDay(day) {
  const m = modal({ title: 'Reabrir o dia', size: 'sm',
    body: '<label class="field"><span>Por que precisa reabrir?</span><input id="rd-r" maxlength="160" placeholder="Ex.: faltou lançar a venda de um shampoo"></label><p class="small muted">Fica registrado quem reabriu, quando e o motivo.</p>',
    footer: '<button class="btn btn-ghost" data-close>Cancelar</button><button class="btn btn-primary" id="rd-ok">Reabrir</button>' });
  m.$('#rd-ok').onclick = (e) => busy(e.currentTarget, async () => {
    const reason = m.$('#rd-r').value.trim(); if (reason.length < 5) return toast('Escreva o motivo.', 'err');
    try { await S.db.update('cashDays', day.id, { closed: false, reopens: [...(day.reopens || []), { at: Date.now(), by: S.user.uid, name: S.me?.name || '', reason }] }); m.close(); toast('Dia reaberto. Lembre de fechar de novo.'); } catch (err) { toast(friendlyError(err), 'err'); }
  });
}

export { entriesOf };
