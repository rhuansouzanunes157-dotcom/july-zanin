import { tagBadge } from './lists.js';
// Ficha completa da cliente: resumo, anamnese, preferências, fotos antes/depois e histórico
import { app, S } from './app.js';
import {
  esc, money, phoneFmt, waLink, fmtDate, firstName, birthdayKey, age, sortBy, STATUS, fmtDateTime, compressImage, today, daysBetween, sum,
} from './util.js';
import { icon, modal, toast, confirmDialog, busy, avatar, empty } from './ui.js';
import { friendlyError } from './data.js';
import { openApptForm, openAppt, openClientForm, clientStats, packageRemaining } from './modals.js';
import { anamnesisFields, bindAnamnesis, readAnamnesis } from './anamnese.js';
import { loyOn, cashbackOf } from './loyalty.js';
import { isBlocked, suggestBlock, noShowsOf, openBlock, openUnblock, dismissSuggestion, blockHistory, canBlock } from './block.js';

const PREFS = [
  ['drink', 'Bebida preferida', 'Ex.: café sem açúcar, água com gás'],
  ['chat', 'Estilo de atendimento', 'Ex.: adora conversar / prefere silêncio'],
  ['hair', 'Cabelo', 'Tipo, curvatura, comprimento'],
  ['formula', 'Fórmula de coloração', 'Ex.: 7.1 + 8.0 (1:1) ox 20 vol, 35 min'],
  ['nails', 'Unhas', 'Formato e cores favoritas'],
  ['brows', 'Sobrancelhas e cílios', 'Ex.: henna castanho médio, fio a fio 10mm'],
  ['music', 'Música / ambiente', ''],
  ['other', 'Outras preferências', ''],
];

// Alertas que precisam aparecer em destaque (agenda, atendimento)
export function clientAlerts(c) {
  if (!c) return [];
  const out = [];
  const ans = c.anamnesis?.answers || {};
  const qs = S.salon.anamnesis || [];
  for (const q of qs) {
    const a = ans[q.id];
    if (q.type === 'yesno' && a?.v === 'sim' && ['alergia', 'gestante', 'couro', 'unhas', 'cirurgia'].includes(q.id)) out.push(`${shortQ(q)}${a.d ? `: ${a.d}` : ''}`);
  }
  if (c.notes) out.push(c.notes);
  return out;
}
const SHORT = { alergia: 'Alergia', gestante: 'Gestante/amamentando', quimica: 'Química recente', couro: 'Sensibilidade no couro/pele', medic: 'Medicamento contínuo', unhas: 'Sensibilidade nas unhas', cirurgia: 'Procedimento recente', obs: 'Observação' };
const shortQ = (q) => SHORT[q.id] || q.q.replace(/\?$/, '');

// ---------------------------------------------------------------------------
export function openClient(id, tab = 'resumo') {
  const c = app.client(id);
  if (!c) return toast('Cliente não encontrada.', 'err');
  const st = clientStats(id);
  const ag = age(c.birthday);
  const bk = birthdayKey(c.birthday);
  const alerts = clientAlerts(c);
  const reviews = S.reviews.filter((r) => r.clientId === id || (c.phone && r.clientPhone === c.phone));
  const m = modal({
    title: 'Ficha da cliente', size: 'lg',
    body: `
      <div class="client-head">
        ${avatar(c.name, '#C2557A', 60)}
        <div class="grow">
          <h3 style="font-size:20px">${esc(c.name)}</h3>
          <div class="small muted">${c.phone ? esc(phoneFmt(c.phone)) : 'sem telefone'}${bk ? ` · ${icon('cake', 13)} ${bk.slice(3)}/${bk.slice(0, 2)}${ag != null ? ` (${ag} anos)` : ''}` : ''}${c.instagram ? ` · ${esc(c.instagram)}` : ''}</div>
          <div class="tag-list mt-s">${(c.tags || []).map((t) => tagBadge(t)).join('')}${c.waOptOut ? '<span class="badge">sem mensagens automáticas</span>' : ''}${c.anamnesis ? `<span class="badge ok">${icon('clipboard', 12)} anamnese ${fmtDate(new Date(c.anamnesis.updatedAt).toISOString().slice(0, 10), { short: true })}</span>` : '<span class="badge warn">sem anamnese</span>'}</div>
        </div>
      </div>
      ${alerts.length ? `<div class="alert err mt">${icon('alert')}<div>${alerts.map(esc).join('<br>')}</div></div>` : ''}
      ${isBlocked(c) ? `<div class="alert err mt" id="cl-blocked">${icon('lock')}<div class="grow"><b>Bloqueada para agendar online</b><span class="small" style="display:block">${esc(c.blocked.reason || '')} · ${fmtDateTime(c.blocked.at)} por ${esc(c.blocked.byName || 'equipe')}</span></div>${canBlock() ? '<button class="btn btn-soft btn-sm" data-a="desbloquear">Desbloquear</button>' : ''}</div>`
        : suggestBlock(c) && canBlock() ? `<div class="alert warn mt" id="cl-suggest">${icon('alert')}<div class="grow"><b>${noShowsOf(c)} faltas sem avisar</b><span class="small" style="display:block">Quer bloquear o agendamento online dela? Ela passa a falar com o salão antes de marcar.</span></div><div class="row wrap" style="gap:6px"><button class="btn btn-ghost btn-sm" data-a="naobloq">Agora não</button><button class="btn btn-danger btn-sm" data-a="bloquear">Bloquear</button></div></div>` : ''}
      <div class="row wrap mt">
        ${app.can('agendaEdit') ? `<button class="btn btn-primary btn-sm" data-a="agendar">${icon('plus', 16)} Agendar</button>` : ''}
        ${c.phone ? `<a class="btn btn-wa btn-sm" target="_blank" rel="noopener" href="${waLink(c.phone, `Olá, ${firstName(c.name)}! `)}">${icon('whatsapp', 16)} WhatsApp</a>` : ''}
        <button class="btn btn-ghost btn-sm" data-a="editar">${icon('edit', 16)} Editar</button>
        ${app.can('agendaEdit') ? `<button class="btn btn-ghost btn-sm" data-a="pacote">${icon('gift', 16)} Vender pacote</button>` : ''}
        ${canBlock() && !isBlocked(c) && !suggestBlock(c) ? `<button class="btn btn-ghost btn-sm" data-a="bloquear">${icon('lock', 16)} Bloquear online</button>` : ''}
        ${S.isAdmin ? `<button class="btn btn-ghost btn-sm" data-a="excluir" style="color:var(--err)">${icon('trash', 16)} Excluir</button>` : ''}
      </div>
      <div class="tabs mt" id="cl-tabs">
        ${[['resumo', 'Resumo'], ['ficha', 'Anamnese e preferências'], ['fotos', 'Fotos'], ['historico', `Histórico (${st.list.length})`]].map(([k, v]) => `<button data-tab="${k}" class="${k === tab ? 'on' : ''}">${v}</button>`).join('')}
      </div>
      <div id="cl-body"></div>`,
  });
  const body = m.$('#cl-body');
  const show = (t) => {
    tab = t;
    m.$$('[data-tab]').forEach((b) => b.classList.toggle('on', b.dataset.tab === t));
    if (t === 'resumo') body.innerHTML = resumo(c, st, reviews);
    if (t === 'ficha') { body.innerHTML = ficha(c); bindFicha(); }
    if (t === 'fotos') { body.innerHTML = '<div class="spinner" style="margin:30px auto"></div>'; fotos(c, body, m); }
    if (t === 'historico') { body.innerHTML = historico(st); body.querySelectorAll('[data-appt]').forEach((tr) => tr.onclick = () => { m.close(); openAppt(tr.dataset.appt); }); }
  };
  const bindFicha = () => {
    body.querySelector('#an-edit')?.addEventListener('click', () => openAnamnesis(c, () => { m.close(); openClient(id, 'ficha'); }));
    body.querySelector('#pf-edit')?.addEventListener('click', () => openPrefs(c, () => { m.close(); openClient(id, 'ficha'); }));
  };
  m.$$('[data-tab]').forEach((b) => b.onclick = () => show(b.dataset.tab));
  m.$$('[data-a]').forEach((b) => b.onclick = async () => {
    const x = b.dataset.a;
    if (x === 'agendar') { m.close(); openApptForm({ clientId: c.id, clientName: c.name, clientPhone: c.phone }); }
    else if (x === 'editar') { m.close(); openClientForm(c.id, () => openClient(c.id)); }
    else if (x === 'bloquear') openBlock(c, () => { m.close(); openClient(c.id); });
    else if (x === 'desbloquear') openUnblock(c, () => { m.close(); openClient(c.id); });
    else if (x === 'naobloq') { await dismissSuggestion(c); m.close(); openClient(c.id); }
    else if (x === 'pacote') { m.close(); const mod = await import('./views/pacotes.js'); mod.openPackageForm({ clientId: c.id }); }
    else if (x === 'excluir') {
      if (!(await confirmDialog({ title: 'Excluir cliente', text: `Excluir <b>${esc(c.name)}</b>? O histórico de atendimentos é mantido.`, ok: 'Excluir', danger: true }))) return;
      try { await S.db.del('clients', c.id); toast('Cliente excluída.'); m.close(); } catch (e) { toast(friendlyError(e), 'err'); }
    }
  });
  show(tab);
}

function resumo(c, st, reviews) {
  const pk = S.packages.filter((p) => p.clientId === c.id);
  const lastDays = st.last ? daysBetween(st.last.date, today()) : null;
  const favSvc = [...st.done.reduce((m, a) => m.set(a.serviceName, (m.get(a.serviceName) || 0) + 1), new Map())].sort((a, b) => b[1] - a[1])[0];
  const favPro = [...st.done.reduce((m, a) => m.set(a.professionalName, (m.get(a.professionalName) || 0) + 1), new Map())].sort((a, b) => b[1] - a[1])[0];
  const avgScore = reviews.length ? sum(reviews, (r) => r.score) / reviews.length : null;
  return `
    <div class="stat-row" style="grid-template-columns:repeat(4,1fr)">
      <div><b>${st.visits}</b><span>visitas</span></div>
      <div><b>${money(st.spent)}</b><span>total gasto</span></div>
      <div><b>${money(st.avg)}</b><span>ticket médio</span></div>
      <div><b>${st.noShows}</b><span>faltas</span></div>
    </div>
    <div class="grid2 mt">
      <div class="card card-pad"><div class="small muted">Última visita</div><b>${st.last ? `${fmtDate(st.last.date)} · há ${lastDays} dia(s)` : '—'}</b>${st.last ? `<div class="small muted">${esc(st.last.serviceName)} com ${esc(firstName(st.last.professionalName))}</div>` : ''}</div>
      <div class="card card-pad"><div class="small muted">Próximo horário</div><b>${st.next ? `${fmtDate(st.next.date)} às ${st.next.start}` : 'nenhum marcado'}</b>${st.next ? `<div class="small muted">${esc(st.next.serviceName)}</div>` : ''}</div>
      <div class="card card-pad"><div class="small muted">Serviço favorito</div><b>${favSvc ? esc(favSvc[0]) : '—'}</b>${favPro ? `<div class="small muted">mais atendida por ${esc(firstName(favPro[0]))}</div>` : ''}</div>
      <div class="card card-pad"><div class="small muted">Satisfação</div><b>${avgScore != null ? `${'★'.repeat(Math.round(avgScore))}${'☆'.repeat(5 - Math.round(avgScore))} ${avgScore.toFixed(1)}` : 'sem avaliações'}</b>${reviews.length ? `<div class="small muted">${reviews.length} avaliação(ões)</div>` : ''}</div>
    </div>
    ${loyOn() ? cashbackBox(c) : ''}
    ${pk.length ? `<h4 class="section-title">${icon('gift')} Pacotes</h4>${pk.map((p) => `<div class="row between card card-pad" style="padding:10px 14px;margin-bottom:6px"><span><b>${esc(p.serviceName)}</b> · ${p.sessions} sessões</span><span class="small">${packageRemaining(p)} restantes ${p.paidStatus === 'pendente' ? '<span class="badge warn">a receber</span>' : ''}</span></div>`).join('')}` : ''}
    ${reviews.length ? `<h4 class="section-title">${icon('star')} Avaliações</h4>${sortBy(reviews, '-createdAt').slice(0, 5).map((r) => `<div class="card card-pad" style="padding:10px 14px;margin-bottom:6px"><div class="row between"><b class="stars">${'★'.repeat(r.score)}${'☆'.repeat(5 - r.score)}</b><span class="small muted">${fmtDate(r.date, { short: true })} · ${esc(r.serviceName || '')} · ${esc(firstName(r.professionalName || ''))}</span></div>${r.comment ? `<div class="small mt-s">“${esc(r.comment)}”</div>` : ''}</div>`).join('')}` : ''}${blockHistory(c)}`;
}

function cashbackBox(c) {
  const cb = cashbackOf(c.id);
  const L = { ganho: 'Ganhou', uso: 'Usou', ajuste: 'Ajuste' };
  return `<div class="card card-pad mt cb-box" id="cl-cb"><div class="row between wrap"><div><div class="small muted">${icon('gift', 14)} Cashback</div><b class="cb-bal">${money(cb.balance)}</b>${cb.next ? `<div class="small muted">${money(cb.next.left)} vence em ${fmtDate(cb.next.exp, { short: true })}</div>` : ''}${cb.expired ? `<div class="tiny muted">${money(cb.expired)} já venceu</div>` : ''}</div></div>
    ${cb.list.length ? `<details class="mt-s"><summary class="small">Extrato (${cb.list.length})</summary>${sortBy(cb.list, '-at').slice(0, 30).map((e) => `<div class="row between small" style="padding:4px 0;border-bottom:1px solid var(--line)"><span>${fmtDate(e.date, { short: true })} · ${L[e.kind] || e.kind}</span><b style="color:${e.kind === 'uso' ? 'var(--err)' : 'var(--ok)'}">${e.kind === 'uso' ? '−' : '+'} ${money(e.amount)}</b></div>`).join('')}</details>` : '<p class="tiny muted mt-s">Ela ganha cashback a cada atendimento pago.</p>'}
  </div>`;
}

function ficha(c) {
  const qs = S.salon.anamnesis || [];
  const an = c.anamnesis;
  const p = c.prefs || {};
  const filled = PREFS.filter(([k]) => p[k]);
  return `
    <div class="row between"><h4 class="section-title" style="margin:0">${icon('clipboard')} Anamnese</h4><button class="btn btn-soft btn-sm" id="an-edit">${icon('edit', 15)} ${an ? 'Atualizar' : 'Preencher'}</button></div>
    ${an ? `<div class="small muted mt-s">Preenchida ${an.source === 'online' ? 'pela cliente, online' : 'no salão'} em ${fmtDateTime(an.updatedAt)}${an.signedName ? ` · assinada por ${esc(an.signedName)}` : ''}</div>
      <div class="an-list mt-s">${qs.map((q) => { const a = an.answers?.[q.id]; if (!a || (q.type === 'text' && !a.v)) return ''; const yes = a.v === 'sim'; return `<div class="an-row ${yes ? 'yes' : ''}"><span>${esc(q.q)}</span><b>${q.type === 'yesno' ? (yes ? 'Sim' : 'Não') : esc(a.v)}${a.d ? ` — ${esc(a.d)}` : ''}</b></div>`; }).join('')}</div>`
    : `<p class="small muted mt-s">Ainda não preenchida. Você pode preencher aqui com a cliente ou ela recebe o link da ficha ao agendar online.</p>`}
    <div class="row between mt"><h4 class="section-title" style="margin:0">${icon('heart')} Preferências</h4><button class="btn btn-soft btn-sm" id="pf-edit">${icon('edit', 15)} Editar</button></div>
    ${filled.length ? `<dl class="ap-info mt-s">${filled.map(([k, l]) => `<div><dt>${l}</dt><dd>${esc(p[k])}</dd></div>`).join('')}</dl>` : '<p class="small muted mt-s">Anote o que faz a cliente se sentir em casa: bebida, estilo de conversa, fórmula de coloração…</p>'}
    ${c.notes ? `<h4 class="section-title">${icon('edit')} Observações</h4><p class="small">${esc(c.notes)}</p>` : ''}`;
}

function historico(st) {
  return st.list.length ? `<div class="table-wrap"><table class="tbl"><thead><tr><th>Data</th><th>Serviço</th><th>Profissional</th><th>Status</th><th class="num">Valor</th></tr></thead><tbody>
    ${sortBy(st.list, '-date', '-start').map((a) => `<tr class="click" data-appt="${a.id}"><td class="nowrap">${fmtDate(a.date)} ${a.start}</td><td>${esc(a.serviceName)}</td><td>${esc(a.professionalName)}</td><td><span class="badge ${STATUS[a.status]?.cls}">${STATUS[a.status]?.label}</span></td><td class="num">${money(a.checkout?.total ?? a.price)}</td></tr>`).join('')}
  </tbody></table></div>${!app.can('agendaAll') ? '<p class="tiny muted mt-s">Histórico mostra só os seus atendimentos.</p>' : ''}` : empty('Nenhum atendimento ainda.', 'calendar');
}

// ---------------------------------------------------------------------------
// Anamnese (mesmo formulário do link online)
// ---------------------------------------------------------------------------
export function openAnamnesis(c, onSaved) {
  const qs = S.salon.anamnesis || [];
  const m = modal({
    title: `Anamnese — ${firstName(c.name)}`, size: 'md',
    body: `<form id="anf" class="stack">${anamnesisFields(qs, c.anamnesis?.answers)}
      <label class="field"><span>Assinatura (nome completo da cliente)</span><input name="signed" value="${esc(c.anamnesis?.signedName || '')}" placeholder="${esc(c.name)}"></label>
      <p class="tiny muted">A cliente declara que as informações são verdadeiras e autoriza o uso para a segurança do atendimento (LGPD).</p></form>`,
    footer: `<button class="btn btn-ghost" data-close>Cancelar</button><button class="btn btn-primary" id="an-ok">Salvar anamnese</button>`,
  });
  const f = m.$('#anf');
  bindAnamnesis(f);
  m.$('#an-ok').onclick = (e) => busy(e.currentTarget, async () => {
    const { answers, missing } = readAnamnesis(f, qs);
    if (missing.length) return toast(`Responda: ${missing[0].q}`, 'err', 4000);
    try {
      await S.db.update('clients', c.id, { anamnesis: { answers, updatedAt: Date.now(), by: S.user.uid, source: 'painel', signedName: f.signed.value.trim() }, updatedAt: Date.now() });
      toast('Anamnese salva.'); m.close(); onSaved?.();
    } catch (err) { toast(friendlyError(err), 'err'); }
  });
}

function openPrefs(c, onSaved) {
  const p = c.prefs || {};
  const m = modal({
    title: `Preferências — ${firstName(c.name)}`, size: 'md',
    body: `<form id="pff" class="stack">${PREFS.map(([k, l, ph]) => `<label class="field"><span>${l}</span><input name="${k}" value="${esc(p[k] || '')}" placeholder="${esc(ph)}"></label>`).join('')}</form>`,
    footer: `<button class="btn btn-ghost" data-close>Cancelar</button><button class="btn btn-primary" id="pf-ok">Salvar</button>`,
  });
  m.$('#pf-ok').onclick = (e) => busy(e.currentTarget, async () => {
    const f = m.$('#pff');
    const prefs = Object.fromEntries(PREFS.map(([k]) => [k, f[k].value.trim().slice(0, 300)]).filter(([, v]) => v));
    try { await S.db.update('clients', c.id, { prefs, updatedAt: Date.now() }); toast('Preferências salvas.'); m.close(); onSaved?.(); }
    catch (err) { toast(friendlyError(err), 'err'); }
  });
}

// ---------------------------------------------------------------------------
// Fotos antes/depois (miniatura na lista, foto completa carregada ao abrir)
// ---------------------------------------------------------------------------
const KINDS = { antes: 'Antes', depois: 'Depois', outro: 'Referência' };
async function fotos(c, body, parent) {
  let list = [];
  try { list = sortBy(await S.db.list(`clients/${c.id}/photos`, {}), '-createdAt'); }
  catch (e) { body.innerHTML = `<div class="alert err">${icon('alert')} ${esc(friendlyError(e))}</div>`; return; }
  const groups = new Map();
  for (const p of list) { const k = p.apptId || p.date || 'sem'; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(p); }
  body.innerHTML = `
    <div class="row between wrap"><p class="small muted">Registre o antes e o depois de cada atendimento. As fotos ficam só no painel do salão.</p>
      <button class="btn btn-primary btn-sm" id="ph-add">${icon('camera', 16)} Adicionar fotos</button></div>
    ${list.length ? [...groups].map(([, ps]) => {
      const a = ps[0];
      const hasPair = ps.some((p) => p.kind === 'antes') && ps.some((p) => p.kind === 'depois');
      return `<div class="ph-group"><div class="row between"><b class="small">${a.date ? fmtDate(a.date) : ''} ${a.serviceName ? `· ${esc(a.serviceName)}` : ''}</b>${hasPair ? `<button class="btn btn-ghost btn-sm" data-cmp="${esc(a.apptId || a.date)}">${icon('eye', 15)} Comparar</button>` : ''}</div>
        <div class="ph-grid">${ps.map((p) => `<button class="ph" data-ph="${p.id}"><img src="${p.thumb}" alt="${KINDS[p.kind] || ''}" loading="lazy"><span class="ph-k k-${p.kind}">${KINDS[p.kind] || ''}</span></button>`).join('')}</div></div>`;
    }).join('') : empty('Nenhuma foto ainda.', 'image')}`;
  body.querySelector('#ph-add').onclick = () => addPhotos(c, null, () => fotos(c, body, parent));
  body.querySelectorAll('[data-ph]').forEach((b) => b.onclick = () => viewPhoto(c, list.find((p) => p.id === b.dataset.ph), () => fotos(c, body, parent)));
  body.querySelectorAll('[data-cmp]').forEach((b) => b.onclick = () => compare(c, groups.get(b.dataset.cmp) || []));
}

export function addPhotos(c, appt, onDone) {
  const recent = sortBy(S.appts.filter((a) => a.clientId === c.id && a.date <= today() && a.status !== 'cancelado'), '-date', '-start').slice(0, 12);
  const m = modal({
    title: 'Adicionar fotos', size: 'sm',
    body: `<form id="phf" class="stack">
      <label class="field"><span>Atendimento</span><select name="appt"><option value="">Sem atendimento (referência)</option>${(appt ? [appt, ...recent.filter((a) => a.id !== appt.id)] : recent).map((a) => `<option value="${a.id}" ${appt?.id === a.id ? 'selected' : ''}>${fmtDate(a.date, { short: true })} · ${esc(a.serviceName)}</option>`).join('')}</select></label>
      <div class="field"><span class="label">Tipo</span><div class="seg" id="ph-kind">${Object.entries(KINDS).map(([k, v], i) => `<button type="button" data-k="${k}" class="${i === 0 ? 'on' : ''}">${v}</button>`).join('')}</div></div>
      <label class="field"><span>Legenda (opcional)</span><input name="caption" maxlength="120"></label>
      <label class="btn btn-soft btn-block" style="cursor:pointer">${icon('camera', 16)} Tirar foto ou escolher da galeria<input type="file" accept="image/*,.heic,.heif" multiple name="files" class="hidden"></label>
      <div id="ph-prev" class="ph-grid"></div></form>`,
    footer: `<button class="btn btn-ghost" data-close>Cancelar</button><button class="btn btn-primary" id="ph-ok">Salvar fotos</button>`,
  });
  let kind = 'antes'; let files = [];
  m.$$('#ph-kind [data-k]').forEach((b) => b.onclick = () => { kind = b.dataset.k; m.$$('#ph-kind [data-k]').forEach((x) => x.classList.toggle('on', x === b)); });
  const f = m.$('#phf');
  f.files.onchange = () => {
    files = [...files, ...f.files.files].slice(0, 10); f.files.value = '';
    drawPrev();
  };
  const drawPrev = () => {
    const box = m.$('#ph-prev');
    box.innerHTML = files.map((x, i) => `<div class="ph ph-sel"><img src="${URL.createObjectURL(x)}" alt=""><button type="button" class="ph-rm" data-rm="${i}" aria-label="Tirar esta foto">${icon('x', 14)}</button></div>`).join('')
      + (files.length ? `<p class="tiny muted" style="grid-column:1/-1">${files.length} foto(s). Cada uma é reduzida no celular antes de salvar (cerca de 200 KB).</p>` : '');
    box.querySelectorAll('[data-rm]').forEach((b) => b.onclick = () => { files.splice(Number(b.dataset.rm), 1); drawPrev(); });
  };
  m.$('#ph-ok').onclick = (e) => busy(e.currentTarget, async () => {
    if (!files.length) return toast('Escolha pelo menos uma foto.', 'err');
    const a = S.appts.find((x) => x.id === f.appt.value);
    try {
      for (const file of files) {
        const full = await compressImage(file, S.demo ? { max: 720, quality: 0.6, maxBytes: 90000 } : { max: 1600, quality: 0.78, maxBytes: 220000 });
        const thumb = await compressImage(file, { max: 320, quality: 0.65, maxBytes: 25000 });
        const id = S.db.newId('photos');
        await S.db.batch([
          { op: 'set', path: `clients/${c.id}/photos`, id, data: { kind, thumb: thumb.data, w: full.w, h: full.h, caption: f.caption.value.trim(), apptId: a?.id || null, serviceName: a?.serviceName || '', date: a?.date || today(), professionalId: a?.professionalId || null, createdAt: Date.now(), by: S.user.uid } },
          { op: 'set', path: `clients/${c.id}/photoData`, id, data: { data: full.data } },
        ]);
      }
      toast(files.length > 1 ? `${files.length} fotos salvas.` : 'Foto salva.'); m.close(); onDone?.();
    } catch (err) {
      console.error(err);
      toast(/quota/i.test(err.message) ? 'Sem espaço no modo demonstração. Restaure os dados de exemplo.' : /HEIC/.test(err.message) ? err.message : friendlyError(err), 'err', 8000);
    }
  });
}

async function fullOf(c, p) { const d = await S.db.get(`clients/${c.id}/photoData`, p.id).catch(() => null); return d?.data || p.thumb; }

async function viewPhoto(c, p, onChange) {
  const m = modal({ title: `${KINDS[p.kind] || 'Foto'} · ${fmtDate(p.date)}`, size: 'lg', body: '<div class="spinner" style="margin:40px auto"></div>',
    footer: `${S.isAdmin || app.can('clients') ? `<button class="btn btn-ghost" id="ph-del" style="color:var(--err)">${icon('trash', 16)} Excluir</button>` : ''}<a class="btn btn-ghost" id="ph-dl" download="foto-${esc(firstName(c.name))}-${p.date}.webp">${icon('download', 16)} Baixar</a><button class="btn btn-primary" data-close>Fechar</button>` });
  const src = await fullOf(c, p);
  m.setBody(`<img src="${src}" alt="" class="ph-full">${p.caption ? `<p class="small mt-s">${esc(p.caption)}</p>` : ''}`);
  m.$('#ph-dl').href = src;
  m.$('#ph-del')?.addEventListener('click', async () => {
    if (!(await confirmDialog({ title: 'Excluir foto', text: 'Excluir esta foto definitivamente?', ok: 'Excluir', danger: true }))) return;
    try { await S.db.batch([{ op: 'delete', path: `clients/${c.id}/photos`, id: p.id }, { op: 'delete', path: `clients/${c.id}/photoData`, id: p.id }]); toast('Foto excluída.'); m.close(); onChange?.(); }
    catch (e) { toast(friendlyError(e), 'err'); }
  });
}

async function compare(c, ps) {
  const before = ps.find((p) => p.kind === 'antes'), after = ps.find((p) => p.kind === 'depois');
  const m = modal({ title: 'Antes e depois', size: 'lg', body: '<div class="spinner" style="margin:40px auto"></div>' });
  const [b, a] = await Promise.all([fullOf(c, before), fullOf(c, after)]);
  m.setBody(`<div class="ph-cmp"><figure><img src="${b}" alt="Antes"><figcaption>Antes</figcaption></figure><figure><img src="${a}" alt="Depois"><figcaption>Depois</figcaption></figure></div>
    <p class="small muted center mt-s">${esc(before.serviceName || '')} · ${fmtDate(before.date)} · ${esc(c.name)}</p>`);
}
