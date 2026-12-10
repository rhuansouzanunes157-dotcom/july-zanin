import { unitsOf } from '../units.js';
import { gcalOn, openGcal } from '../gcal.js';
import { galleryOn, openGallery } from '../gallery.js';
import { S } from '../app.js';
import { compressImage, esc, money, today, monthStart, sum, sortBy, phoneFmt, phoneKey, phoneValid, maskPhoneInput, DOW, PRO_COLORS, fmtDate, firstName } from '../util.js';
import { icon, empty, avatar, modal, toast, busy, confirmDialog, formData } from '../ui.js';
import { DEFAULT_HOURS, ROLES, PERMS } from '../defaults.js';
import { friendlyError } from '../data.js';

export default {
  id: 'equipe', title: 'Equipe', icon: 'team',
  perm: (app) => app.can('team'),
  subtitle: () => `${S.pros.filter((p) => p.active !== false).length} profissional(is) ativa(s)`,
  actions: () => `${!S.plan.has('equipe') ? '' : '<button class="btn btn-ghost hide-m" id="eq-acc">' + icon('lock') + ' Acesso sem agenda</button>'}<button class="btn btn-primary" id="eq-new">${icon('plus')} <span class="hide-m">Nova profissional</span></button>`,
  bindActions(el, app) {
    el.querySelector('#eq-new').onclick = () => {
      const n = S.pros.filter((p) => p.active !== false).length;
      if (n >= S.plan.maxPros) return toast(`Seu plano (${S.plan.label}) permite até ${S.plan.maxPros} ${S.plan.maxPros === 1 ? 'profissional' : 'profissionais'} na agenda. Fale com o suporte para ampliar.`, 'err', 5000);
      openProForm(app, null);
    };
    if (el.querySelector('#eq-acc')) el.querySelector('#eq-acc').onclick = () => openAccessForm(app, { role: 'recepcao' });
  },
  render(el, app) {
    const ms = monthStart(today());
    const pros = sortBy(S.pros, 'order', 'name');
    const usersNoPro = S.users.filter((u) => !u.professionalId);
    el.innerHTML = `
      <div class="list-cards pro-list">
        ${pros.map((p) => {
          const done = S.appts.filter((a) => a.professionalId === p.id && a.status === 'concluido' && a.date >= ms);
          const rev = sum(done, (a) => a.checkout?.total ?? a.price);
          const comm = sum(done, (a) => a.commissionValue || 0);
          const user = S.users.find((u) => u.id === p.userUid);
          const sp = S.staffPriv[p.id] || {};
          const nSvc = S.services.filter((s) => (s.professionalIds || []).includes(p.id)).length;
          const days = Object.entries(p.hours || {}).filter(([, h]) => h.on).map(([d]) => DOW[d].slice(0, 3)).join(', ');
          return `<div class="card pro-card" style="${p.active === false ? 'opacity:.6' : ''}">
            <div class="top-row">${avatar(p.name, p.color, 50, p.photo)}<div class="grow"><b style="font-size:16px">${esc(p.name)}</b><div class="small muted">${esc(p.title || '')}</div></div></div>
            <div class="meta">
              ${p.active === false ? '<span class="badge">inativa</span>' : ''}
              ${p.bookable !== false && p.active !== false ? '<span class="badge ok">agenda online</span>' : '<span class="badge">fora do online</span>'}
              ${user ? `<span class="badge ${user.active === false ? 'err' : 'info'}">${icon('lock', 12)} ${ROLES[user.role]?.label || user.role}${user.active === false ? ' (bloqueado)' : ''}</span>` : '<span class="badge warn">sem login</span>'}
              <span class="badge pink">${sp.commission ?? 0}% comissão</span>
            </div>
            <div class="small muted">${nSvc} serviço(s) · ${days || 'sem dias definidos'}</div>
            <div class="stat-row"><div><b>${done.length}</b><span>atend. no mês</span></div><div><b>${money(rev)}</b><span>faturou</span></div><div><b>${money(comm)}</b><span>comissão</span></div></div>
            <div class="row wrap">
              <button class="btn btn-soft btn-sm" data-edit="${p.id}">${icon('edit', 15)} Editar</button>
              <button class="btn btn-ghost btn-sm" data-hours="${p.id}">${icon('clock', 15)} Horários</button>
              ${!S.plan.has('equipe') ? '' : `<button class="btn btn-ghost btn-sm" data-acc="${p.id}">${icon('lock', 15)} Acesso</button>`}
              ${galleryOn() ? `<button class="btn btn-ghost btn-sm" data-gal="${p.id}">${icon('image', 15)} Trabalhos</button>` : ''}
              ${gcalOn() ? `<button class="btn btn-ghost btn-sm" data-gcal="${p.id}">${icon('calendar', 15)} Google Agenda</button>` : ''}
            </div>
          </div>`;
        }).join('') || empty('Cadastre a primeira profissional.', 'team')}
      </div>
      ${usersNoPro.length ? `<h3 class="section-title">${icon('lock')} Acessos sem agenda (recepção/gestão)</h3>
      <div class="card"><table class="tbl"><tbody>${usersNoPro.map((u) => `<tr class="click" data-user="${u.id}"><td><b>${esc(u.name)}</b><div class="tiny muted">${esc(u.email || '')}</div></td><td>${ROLES[u.role]?.label || u.role}</td><td>${u.active === false ? '<span class="badge err">bloqueado</span>' : '<span class="badge ok">ativo</span>'}</td></tr>`).join('')}</tbody></table></div>` : ''}
      <div class="alert mt">${icon('info')}<div><b>Como funciona o acesso da equipe:</b> cada profissional pode ter login próprio. Por padrão ela vê só a própria agenda, os próprios atendimentos e comissões. Você decide o que cada uma pode ver em <b>Acesso</b>.</div></div>`;
    el.querySelectorAll('[data-edit]').forEach((b) => b.onclick = () => openProForm(app, b.dataset.edit));
    el.querySelectorAll('[data-hours]').forEach((b) => b.onclick = () => openProForm(app, b.dataset.hours, 'horarios'));
    el.querySelectorAll('[data-gal]').forEach((b) => b.onclick = () => openGallery(b.dataset.gal));
    el.querySelectorAll('[data-gcal]').forEach((b) => b.onclick = () => openGcal(b.dataset.gcal));
    el.querySelectorAll('[data-acc]').forEach((b) => b.onclick = () => {
      const p = app.pro(b.dataset.acc); const u = S.users.find((x) => x.id === p.userUid);
      openAccessForm(app, u ? { userId: u.id } : { professionalId: p.id, name: p.name, role: 'profissional' });
    });
    el.querySelectorAll('[data-user]').forEach((r) => r.onclick = () => openAccessForm(app, { userId: r.dataset.user }));
  },
};

// ---------------------------------------------------------------------------
function hoursTable(hours) {
  return `<table class="hours-tbl"><thead><tr><th></th><th class="small muted">Entrada</th><th class="small muted">Saída</th><th class="small muted brk">Intervalo</th><th class="small muted brk">até</th></tr></thead><tbody>
    ${[1, 2, 3, 4, 5, 6, 0].map((d) => { const h = hours[d] || { on: false, start: '09:00', end: '18:00' }; return `<tr data-day="${d}">
      <td><label class="check"><input type="checkbox" data-k="on" ${h.on ? 'checked' : ''}> ${DOW[d]}</label></td>
      <td><input type="time" data-k="start" value="${h.start || '09:00'}"></td><td><input type="time" data-k="end" value="${h.end || '18:00'}"></td>
      <td class="brk"><input type="time" data-k="breakStart" value="${h.breakStart || ''}"></td><td class="brk"><input type="time" data-k="breakEnd" value="${h.breakEnd || ''}"></td></tr>`; }).join('')}
  </tbody></table>`;
}
function readHours(root) {
  const out = {};
  root.querySelectorAll('[data-day]').forEach((tr) => {
    const g = (k) => tr.querySelector(`[data-k="${k}"]`);
    out[tr.dataset.day] = { on: g('on').checked, start: g('start').value || '09:00', end: g('end').value || '18:00', ...(g('breakStart').value && g('breakEnd').value ? { breakStart: g('breakStart').value, breakEnd: g('breakEnd').value } : {}) };
  });
  return out;
}

export function openProForm(app, id, tab = 'perfil') {
  const p = id ? app.pro(id) : { name: '', title: '', color: PRO_COLORS[S.pros.length % PRO_COLORS.length], active: true, bookable: true, hours: DEFAULT_HOURS, dateHours: {} };
  const sp = (id && S.staffPriv[id]) || { phone: '', commission: 40, serviceCommissions: {} };
  const dateHours = { ...(p.dateHours || {}) };
  const svcs = sortBy(S.services.filter((s) => s.active !== false), 'category', 'name');
  const m = modal({
    title: id ? p.name : 'Nova profissional', size: 'lg',
    body: `
      <div class="tabs">${[['perfil', 'Perfil'], ['servicos', 'Serviços e comissão'], ['horarios', 'Horários e folgas']].map(([k, v]) => `<button data-tab="${k}" class="${k === tab ? 'on' : ''}">${v}</button>`).join('')}</div>
      <form id="pf">
        <section data-pane="perfil" class="stack">
          <div class="photo-pick"><span id="pf-av">${avatar(p.name || '?', p.color, 72, p.photo)}</span><div class="stack" style="gap:6px"><b class="small">Foto de perfil</b><span class="tiny muted">Aparece para as clientes na página de agendamento.</span><div class="row"><label class="btn btn-soft btn-sm">${icon('camera', 15)} Escolher foto<input type="file" accept="image/*,.heic,.heif" id="pf-photo" hidden></label><button type="button" class="btn btn-ghost btn-sm ${p.photo ? '' : 'hidden'}" id="pf-photo-rm">Remover</button></div></div></div>
          <div class="grid2">
            <label class="field"><span>Nome</span><input name="name" value="${esc(p.name)}" required></label>
            <label class="field"><span>Especialidade / cargo</span><input name="title" value="${esc(p.title || '')}" placeholder="Ex.: Manicure"></label>
          </div>
          <div class="grid2">
            <label class="field"><span>WhatsApp (avisos de novos horários)</span><input name="phone" inputmode="tel" value="${esc(phoneFmt(sp.phone || ''))}"></label>
            <label class="field"><span>Cor na agenda</span><div class="row"><input type="color" name="color" value="${esc(p.color)}"><div class="chips">${PRO_COLORS.map((c) => `<button type="button" class="dot" data-color="${c}" style="--c:${c};width:22px;height:22px;border:0;cursor:pointer"></button>`).join('')}</div></div></label>
          </div>
          ${app.has('unidades') && unitsOf(S.salon).length ? `<label class="field"><span>Unidade</span><select name="unitId"><option value="">Sem unidade definida</option>${unitsOf(S.salon).map((u) => `<option value="${u.id}" ${p.unitId === u.id ? 'selected' : ''}>${esc(u.name)}</option>`).join('')}</select></label>` : ''}
          <label class="switch"><input type="checkbox" name="active" ${p.active !== false ? 'checked' : ''}> Ativa (aparece na agenda)</label>
          <label class="switch"><input type="checkbox" name="bookable" ${p.bookable !== false ? 'checked' : ''}> Aparece no agendamento online</label>
          <label class="field"><span>Observações internas</span><textarea name="notes" rows="2">${esc(sp.notes || '')}</textarea></label>
        </section>
        <section data-pane="servicos" class="stack hidden">
          <div class="grid2"><label class="field"><span>Comissão padrão (%)</span><input type="number" min="0" max="100" step="0.5" name="commission" value="${sp.commission ?? 0}"></label>
          <label class="field"><span>Comissão sobre produtos vendidos (%)</span><input type="number" min="0" max="100" step="0.5" name="productCommission" value="${sp.productCommission ?? 0}"></label></div>
          <p class="small muted">Marque os serviços que ela faz. Se algum serviço tiver comissão diferente, preencha ao lado (em branco = padrão).</p>
          <div class="table-wrap"><table class="tbl"><thead><tr><th>Faz?</th><th>Serviço</th><th class="num">Preço</th><th class="num">Comissão %</th></tr></thead><tbody>
            ${svcs.map((s) => `<tr><td><input type="checkbox" data-svc="${s.id}" ${(s.professionalIds || []).includes(id) ? 'checked' : ''}></td><td>${esc(s.name)} <span class="tiny muted">${esc(s.category || '')}</span></td><td class="num">${money(s.price)}</td><td class="num"><input type="number" min="0" max="100" step="0.5" data-sc="${s.id}" value="${sp.serviceCommissions?.[s.id] ?? ''}" placeholder="padrão" style="width:90px;min-height:34px;padding:4px 8px"></td></tr>`).join('') || '<tr><td colspan="4" class="muted">Cadastre serviços primeiro.</td></tr>'}
          </tbody></table></div>
        </section>
        <section data-pane="horarios" class="stack hidden">
          <div class="label">Horário semanal</div>
          <div id="pf-hours">${hoursTable(p.hours || DEFAULT_HOURS)}</div>
          <div class="divider"></div>
          <div class="row between"><div class="label">Folgas e horários especiais por data</div><button type="button" class="btn btn-soft btn-sm" id="pf-addex">${icon('plus', 15)} Adicionar</button></div>
          <div id="pf-ex"></div>
          <p class="small muted">Exceções valem só para a data escolhida e têm prioridade sobre o horário semanal.</p>
        </section>
      </form>`,
    footer: `${id && S.isAdmin ? `<button class="btn btn-ghost" id="pf-del" style="margin-right:auto;color:var(--err)">${icon('trash', 16)} Excluir</button>` : ''}<button class="btn btn-ghost" data-close>Cancelar</button><button class="btn btn-primary" id="pf-ok">Salvar</button>`,
  });
  const f = m.$('#pf');
  maskPhoneInput(f.phone);
  const showTab = (k) => { m.$$('[data-tab]').forEach((b) => b.classList.toggle('on', b.dataset.tab === k)); m.$$('[data-pane]').forEach((s) => s.classList.toggle('hidden', s.dataset.pane !== k)); };
  m.$$('[data-tab]').forEach((b) => b.onclick = () => showTab(b.dataset.tab));
  showTab(tab);
  m.$$('[data-color]').forEach((b) => b.onclick = () => (f.color.value = b.dataset.color));
  let photo = p.photo || '';
  const drawAv = () => { m.$('#pf-av').innerHTML = avatar(f.name.value || '?', f.color.value, 72, photo); m.$('#pf-photo-rm').classList.toggle('hidden', !photo); };
  m.$('#pf-photo').onchange = async (e) => { const file = e.target.files[0]; if (!file) return; try { photo = (await compressImage(file, { max: 360, quality: 0.8, maxBytes: 60000 })).data; drawAv(); } catch (err) { toast(err.message, 'err'); } };
  m.$('#pf-photo-rm').onclick = () => { photo = ''; drawAv(); };
  const drawEx = () => {
    const keys = Object.keys(dateHours).filter((k) => k >= today()).sort();
    m.$('#pf-ex').innerHTML = keys.length ? keys.map((k) => { const x = dateHours[k]; return `<div class="row between card" style="padding:8px 12px"><span><b>${fmtDate(k)}</b> — ${x.on ? `${x.start}–${x.end}` : `Folga${x.reason ? ` (${esc(x.reason)})` : ''}`}</span><button type="button" class="icon-btn sm" data-rmex="${k}">${icon('trash', 15)}</button></div>`; }).join('') : '<p class="small muted">Nenhuma exceção futura.</p>';
    m.$$('[data-rmex]').forEach((b) => b.onclick = () => { dateHours[b.dataset.rmex] = null; delete dateHours[b.dataset.rmex]; removed.add(b.dataset.rmex); drawEx(); });
  };
  const removed = new Set();
  drawEx();
  m.$('#pf-addex').onclick = () => {
    const mm = modal({
      title: 'Exceção de horário', size: 'sm',
      body: `<div class="stack"><label class="field"><span>Data</span><input type="date" id="ex-d" value="${today()}"></label>
        <label class="check"><input type="checkbox" id="ex-off" checked> Folga (não atende)</label>
        <div class="grid2 hidden" id="ex-t"><label class="field"><span>Entrada</span><input type="time" id="ex-s" value="09:00"></label><label class="field"><span>Saída</span><input type="time" id="ex-e" value="18:00"></label></div>
        <label class="field"><span>Motivo</span><input id="ex-r" placeholder="Ex.: feriado, curso"></label></div>`,
      footer: `<button class="btn btn-primary" id="ex-ok">Adicionar</button>`,
    });
    mm.$('#ex-off').onchange = (e) => mm.$('#ex-t').classList.toggle('hidden', e.target.checked);
    mm.$('#ex-ok').onclick = () => {
      const d = mm.$('#ex-d').value; if (!d) return;
      dateHours[d] = mm.$('#ex-off').checked ? { on: false, reason: mm.$('#ex-r').value.trim() } : { on: true, start: mm.$('#ex-s').value, end: mm.$('#ex-e').value, reason: mm.$('#ex-r').value.trim() };
      removed.delete(d); drawEx(); mm.close();
    };
  };
  m.$('#pf-ok').onclick = (e) => busy(e.currentTarget, async () => {
    const d = formData(f);
    if (!d.name.trim()) { showTab('perfil'); return toast('Informe o nome.', 'err'); }
    if (d.phone && !phoneValid(d.phone)) { showTab('perfil'); return toast('WhatsApp inválido.', 'err'); }
    const pid = id || S.db.newId('professionals');
    const hours = readHours(m.$('#pf-hours'));
    const proData = { name: d.name.trim(), title: d.title.trim(), color: d.color, photo, active: d.active, bookable: d.bookable, hours, updatedAt: Date.now() };
    if ('unitId' in d) proData.unitId = d.unitId || null;
    const ops = [];
    if (id) {
      const upd = { ...proData };
      for (const [k, v] of Object.entries(dateHours)) upd[`dateHours.${k}`] = v;
      for (const k of removed) upd[`dateHours.${k}`] = S.db.DELETE;
      ops.push({ op: 'update', path: 'professionals', id: pid, data: upd });
    } else ops.push({ op: 'set', path: 'professionals', id: pid, data: { ...proData, dateHours, order: S.pros.length, userUid: null, createdAt: Date.now() } });
    const serviceCommissions = {};
    m.$$('[data-sc]').forEach((i) => { if (i.value !== '') serviceCommissions[i.dataset.sc] = Number(i.value); });
    ops.push({ op: 'set', path: 'staffPrivate', id: pid, data: { phone: phoneKey(d.phone), commission: Number(d.commission) || 0, productCommission: Number(d.productCommission) || 0, serviceCommissions, notes: d.notes.trim() } });
    m.$$('[data-svc]').forEach((cb) => {
      const s = app.service(cb.dataset.svc); const has = (s.professionalIds || []).includes(pid);
      if (cb.checked !== has) ops.push({ op: 'update', path: 'services', id: s.id, data: { professionalIds: cb.checked ? [...(s.professionalIds || []), pid] : (s.professionalIds || []).filter((x) => x !== pid) } });
    });
    try { await S.db.batch(ops); toast('Profissional salva.'); m.close(); }
    catch (err) { toast(friendlyError(err), 'err'); }
  });
  m.$('#pf-del')?.addEventListener('click', async () => {
    const future = S.appts.filter((a) => a.professionalId === id && a.date >= today() && ['agendado', 'confirmado'].includes(a.status)).length;
    if (future) return toast(`Ela tem ${future} agendamento(s) futuro(s). Remarque ou cancele antes, ou apenas desative.`, 'err', 5000);
    if (!(await confirmDialog({ title: 'Excluir profissional', text: `Excluir <b>${esc(p.name)}</b>? O histórico de atendimentos continua nos relatórios. Dica: você pode só desativar.`, ok: 'Excluir', danger: true }))) return;
    try {
      const ops = [{ op: 'delete', path: 'professionals', id }, { op: 'delete', path: 'staffPrivate', id }];
      S.services.filter((s) => (s.professionalIds || []).includes(id)).forEach((s) => ops.push({ op: 'update', path: 'services', id: s.id, data: { professionalIds: s.professionalIds.filter((x) => x !== id) } }));
      if (p.userUid) ops.push({ op: 'update', path: 'users', id: p.userUid, data: { active: false, professionalId: null } });
      await S.db.batch(ops); toast('Excluída.'); m.close();
    } catch (err) { toast(friendlyError(err), 'err'); }
  });
}

// ---------------------------------------------------------------------------
// Acesso (login + permissões)
// ---------------------------------------------------------------------------
export function openAccessForm(app, { userId, professionalId, name = '', role = 'profissional' }) {
  const u = userId ? S.users.find((x) => x.id === userId) : null;
  const isSelf = u && u.id === S.user.uid;
  const r = u?.role || role;
  const perms = { ...(ROLES[r]?.perms || {}), ...(u?.perms || {}) };
  const m = modal({
    title: u ? `Acesso — ${u.name}` : 'Criar acesso', size: 'md',
    body: `<form id="acf" class="stack">
      ${u ? `<div class="alert">${icon('lock')}<div>Login: <b>${esc(u.email || '')}</b>${u.active === false ? ' — <b>bloqueado</b>' : ''}</div></div>` : `
        <div class="grid2"><label class="field"><span>Nome</span><input name="name" value="${esc(name)}" required></label>
        <label class="field"><span>E-mail de login</span><input name="email" type="email" required></label></div>
        <label class="field"><span>Senha provisória</span><input name="pass" type="text" value="${Math.random().toString(36).slice(2, 8)}${Math.floor(Math.random() * 90 + 10)}" minlength="6"><small>Envie para ela e peça para trocar em Configurações → Minha conta.</small></label>`}
      <label class="field"><span>Perfil</span><select name="role" ${isSelf ? 'disabled' : ''}>${Object.entries(ROLES).map(([k, v]) => `<option value="${k}" ${k === r ? 'selected' : ''}>${v.label}</option>`).join('')}</select></label>
      <div id="ac-perms">
        <div class="label mb">Permissões</div>
        <div class="perm-list">${PERMS.map(([k, label]) => `<label class="check"><input type="checkbox" data-perm="${k}" ${perms[k] ? 'checked' : ''}> ${label}</label>`).join('')}</div>
      </div>
    </form>`,
    footer: `${u && !isSelf ? `<button class="btn btn-ghost" id="ac-block" style="margin-right:auto;color:${u.active === false ? 'var(--ok)' : 'var(--err)'}">${u.active === false ? 'Desbloquear' : 'Bloquear acesso'}</button>` : ''}<button class="btn btn-ghost" data-close>Cancelar</button><button class="btn btn-primary" id="ac-ok">${u ? 'Salvar' : 'Criar login'}</button>`,
  });
  const f = m.$('#acf');
  const syncRole = () => {
    const rr = f.role.value; const isAdm = rr === 'admin';
    m.$('#ac-perms').style.opacity = isAdm ? .5 : 1;
    m.$$('[data-perm]').forEach((cb) => { cb.disabled = isAdm; if (isAdm) cb.checked = true; });
  };
  f.role.onchange = () => { const def = ROLES[f.role.value].perms; m.$$('[data-perm]').forEach((cb) => (cb.checked = !!def[cb.dataset.perm])); syncRole(); };
  syncRole();
  const readPerms = () => Object.fromEntries(m.$$('[data-perm]').map((cb) => [cb.dataset.perm, cb.checked]));
  m.$('#ac-ok').onclick = (e) => busy(e.currentTarget, async () => {
    try {
      if (u) {
        await S.db.update('users', u.id, { role: isSelf ? u.role : f.role.value, perms: readPerms(), updatedAt: Date.now() });
        toast('Permissões salvas.'); m.close(); return;
      }
      const d = formData(f);
      if (!d.name.trim() || !d.email.trim()) return toast('Preencha nome e e-mail.', 'err');
      if ((d.pass || '').length < 6) return toast('A senha precisa de 6+ caracteres.', 'err');
      const uid = await S.auth.createAccount(d.email, d.pass);
      const ops = [{ op: 'set', path: 'users', id: uid, data: { name: d.name.trim(), email: d.email.trim().toLowerCase(), role: d.role, professionalId: professionalId || null, active: true, perms: readPerms(), createdAt: Date.now(), createdBy: S.user.uid } }];
      if (professionalId) ops.push({ op: 'update', path: 'professionals', id: professionalId, data: { userUid: uid } });
      await S.db.batch(ops);
      m.close();
      const link = location.href.split('#')[0];
      modal({ title: 'Login criado ✨', size: 'sm', body: `<div class="stack"><p>Envie para <b>${esc(firstName(d.name))}</b>:</p><div class="card card-pad" style="background:var(--surface-2);white-space:pre-wrap;font-size:14px" id="cred">Acesse: ${esc(link)}\nE-mail: ${esc(d.email.trim())}\nSenha provisória: ${esc(d.pass)}</div></div>`, footer: `<button class="btn btn-primary" id="cp">${icon('copy', 16)} Copiar</button>` })
        .$('#cp').onclick = () => navigator.clipboard?.writeText(`Acesse: ${link}\nE-mail: ${d.email.trim()}\nSenha provisória: ${d.pass}`).then(() => toast('Copiado!'));
    } catch (err) { toast(friendlyError(err), 'err'); }
  });
  m.$('#ac-block')?.addEventListener('click', async () => {
    const block = u.active !== false;
    if (block && !(await confirmDialog({ title: 'Bloquear acesso', text: `${esc(u.name)} não conseguirá mais entrar no painel. O histórico continua.`, ok: 'Bloquear', danger: true }))) return;
    try { await S.db.update('users', u.id, { active: !block }); toast(block ? 'Acesso bloqueado.' : 'Acesso liberado.'); m.close(); } catch (err) { toast(friendlyError(err), 'err'); }
  });
}
