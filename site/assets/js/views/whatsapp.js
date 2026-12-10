import { S } from '../app.js';
import { esc, sortBy, today, addDays, fmtDateTime, phoneFmt, phoneKey, renderTemplate, apptVars, firstName, birthdayKey, daysBetween, norm, MONTHS } from '../util.js';
import { icon, empty, modal, toast, busy, confirmDialog } from '../ui.js';
import { TEMPLATES, DEFAULT_SALON } from '../defaults.js';
import { friendlyError } from '../data.js';
import { queueMessage } from '../modals.js';

const st = { tab: 'conexao', tpl: 'confirm', hist: 'todas' };
const KIND = { confirm: 'Confirmação', reminder24: 'Lembrete véspera', reminder2h: 'Lembrete no dia', cancel: 'Cancelamento', replyConfirmed: 'Resposta: confirmou', replyCancelled: 'Resposta: cancelou', afterVisit: 'Pós-atendimento', birthday: 'Aniversário', surveyThanks: 'Pesquisa', surveyThanksHigh: 'Pesquisa', survey: 'Resposta da pesquisa', returnReminder: 'Retorno', waitlistSlot: 'Lista de espera', depositRequest: 'Pedido de sinal', depositExpired: 'Sinal expirado', staffNew: 'Aviso à equipe', staffCancel: 'Aviso à equipe', manual: 'Manual', campanha: 'Campanha' };
const VARS = ['nome', 'nome_completo', 'servico', 'profissional', 'data', 'dia_semana', 'hora', 'valor', 'salao', 'endereco', 'link', 'nota', 'link_avaliacao', 'dias', 'valor_sinal', 'prazo', 'pix'];

function stateOf() {
  const w = S.waStatus;
  if (!w) return { k: 'close', label: 'Robô ainda não instalado', sub: 'Instale o servidor (veja o guia) e volte aqui para conectar.' };
  const stale = !w.workerSeen || Date.now() - w.workerSeen > 10 * 60000;
  if (stale) return { k: 'close', label: 'Robô offline', sub: `Última comunicação: ${w.workerSeen ? fmtDateTime(w.workerSeen) : 'nunca'}. Verifique o servidor.` };
  if (w.state === 'open') return { k: 'open', label: 'Conectado', sub: `${w.profileName ? esc(w.profileName) + ' · ' : ''}${w.number ? phoneFmt(w.number) : ''}` };
  if (w.state === 'connecting' || w.qr) return { k: 'connecting', label: 'Aguardando leitura do QR code', sub: 'Abra o WhatsApp do salão → Aparelhos conectados → Conectar aparelho.' };
  return { k: 'close', label: 'Desconectado', sub: w.lastError ? esc(w.lastError) : 'Toque em Conectar para gerar o QR code.' };
}

async function sendCmd(cmd, extra = {}) {
  await S.db.add('waCommands', { cmd, ...extra, status: 'pendente', createdAt: Date.now(), by: S.user.uid });
  if (S.demo) demoCommand(cmd);
}

export default {
  id: 'whatsapp', title: 'WhatsApp', icon: 'whatsapp',
  perm: (app) => app.can('whatsapp'),
  badge: () => { const s = stateOf(); return S.salon.wa?.enabled && s.k !== 'open' ? '<span class="badge err">!</span>' : ''; },
  render(el, app, { params }) {
    if (params.tab && st._p !== location.hash) { st.tab = params.tab; st._p = location.hash; }
    const tabs = [['conexao', 'Conexão'], ['automacoes', 'Automações'], ['mensagens', 'Textos das mensagens'], ['campanhas', 'Campanhas'], ['historico', 'Histórico']];
    const admin = app.can('settings');
    let body = '';
    if (st.tab === 'conexao') body = conexao(admin);
    else if (st.tab === 'automacoes') body = automacoes(admin);
    else if (st.tab === 'mensagens') body = mensagens(admin, app);
    else if (st.tab === 'campanhas') body = campanhas(app, params);
    else body = historico();
    el.innerHTML = `<div class="tabs">${tabs.map(([k, v]) => `<button data-tab="${k}" class="${st.tab === k ? 'on' : ''}">${v}</button>`).join('')}</div>${body}`;
    el.querySelectorAll('[data-tab]').forEach((b) => b.onclick = () => { st.tab = b.dataset.tab; app.refresh(); });
    bindConexao(el); bindAuto(el); bindMsgs(el, app); bindCamp(el, app); bindHist(el, app);
  },
};

// ---------------------------------------------------------------------------
function conexao(admin) {
  const s = stateOf(); const w = S.waStatus || {};
  const sent = S.messages.filter((m) => m.status === 'enviado' && m.sentAt > Date.now() - 86400000 * 7).length;
  return `<div class="dash-grid">
    <div class="card card-pad stack">
      <div class="wa-status"><span class="wa-dot ${s.k}"></span><div><b style="font-size:17px">${s.label}</b><div class="small muted">${s.sub}</div></div></div>
      ${s.k === 'connecting' && w.qr ? `<div class="wa-qr"><img src="${esc(w.qr)}" alt="QR code do WhatsApp"></div><p class="small muted center">O QR code se renova sozinho. Escaneie com o celular do salão.</p>` : ''}
      ${s.k === 'connecting' && !w.qr ? '<div class="wa-qr"><div class="spinner"></div></div><p class="small muted center">Gerando QR code…</p>' : ''}
      ${w.pairingCode && s.k === 'connecting' ? `<p class="center">Ou use o código: <b style="font-size:20px;letter-spacing:.1em">${esc(w.pairingCode)}</b></p>` : ''}
      <div class="row wrap">
        ${admin && s.k !== 'open' ? `<button class="btn btn-wa" id="wa-con">${icon('whatsapp', 16)} Conectar</button>` : ''}
        ${admin && s.k === 'open' ? `<button class="btn btn-ghost" id="wa-test">${icon('send', 16)} Enviar teste</button><button class="btn btn-ghost" id="wa-off" style="color:var(--err)">Desconectar</button>` : ''}
        <button class="btn btn-ghost" id="wa-ref">${icon('refresh', 16)} Atualizar status</button>
      </div>
      ${!S.salon.wa?.enabled ? `<div class="alert warn">${icon('alert')}<div>As mensagens automáticas estão <b>desligadas</b>. Ative em <a href="#" data-goauto>Automações</a>.</div></div>` : ''}
    </div>
    <div class="dash-col">
      <div class="card card-pad"><b>Últimos 7 dias</b><div class="stat-row mt-s"><div><b>${sent}</b><span>enviadas</span></div><div><b>${S.messages.filter((m) => m.status === 'fila').length}</b><span>na fila</span></div><div><b>${S.messages.filter((m) => m.status === 'erro' && m.createdAt > Date.now() - 7 * 86400000).length}</b><span>com erro</span></div></div></div>
      <div class="card card-pad small" style="color:var(--ink-2)"><b>Dicas para não ter o número bloqueado</b>
        <ul style="padding-left:18px;margin:8px 0 0"><li>Use um chip só do salão, com WhatsApp Business.</li><li>Mensagens automáticas vão para quem marcou horário: baixo risco.</li><li>Em campanhas, o robô espaça os envios (20–40s) e limita por dia.</li><li>Clientes que pedirem para não receber: marque na ficha "não enviar mensagens".</li></ul></div>
    </div></div>`;
}
function bindConexao(el) {
  el.querySelector('[data-goauto]')?.addEventListener('click', (e) => { e.preventDefault(); st.tab = 'automacoes'; window.__app.refresh(); });
  el.querySelector('#wa-con')?.addEventListener('click', (e) => busy(e.currentTarget, async () => { try { await sendCmd('connect'); toast('Gerando QR code…', 'info'); } catch (err) { toast(friendlyError(err), 'err'); } }));
  el.querySelector('#wa-ref')?.addEventListener('click', (e) => busy(e.currentTarget, async () => { try { await sendCmd('status'); toast('Pedido enviado ao robô.', 'info'); } catch (err) { toast(friendlyError(err), 'err'); } }));
  el.querySelector('#wa-off')?.addEventListener('click', async () => { if (await confirmDialog({ title: 'Desconectar WhatsApp', text: 'As mensagens automáticas param até conectar de novo.', ok: 'Desconectar', danger: true })) { try { await sendCmd('logout'); toast('Desconectando…', 'info'); } catch (err) { toast(friendlyError(err), 'err'); } } });
  el.querySelector('#wa-test')?.addEventListener('click', () => {
    const m = modal({ title: 'Mensagem de teste', size: 'sm', body: `<label class="field"><span>Enviar para (WhatsApp)</span><input id="t-to" inputmode="tel" placeholder="(11) 99999-9999"></label>`, footer: '<button class="btn btn-primary" id="t-ok">Enviar</button>' });
    m.$('#t-ok').onclick = (e) => busy(e.currentTarget, async () => { const to = phoneKey(m.$('#t-to').value); if (!to) return; await queueMessage({ to, name: 'Teste', text: `Teste do sistema ${S.salon.name} ✅ Se chegou, está tudo funcionando!`, kind: 'manual' }); toast('Teste na fila de envio.'); m.close(); });
  });
}

// ---------------------------------------------------------------------------
function automacoes(admin) {
  const w = { ...DEFAULT_SALON.wa, ...(S.salon.wa || {}) };
  const row = (k, title, desc, extra = '') => `<div class="setting-row"><div class="txt"><b>${title}</b><span>${desc}</span>${extra}</div><label class="switch"><input type="checkbox" data-wa="${k}" ${w[k] ? 'checked' : ''} ${admin ? '' : 'disabled'}></label></div>`;
  return `<div class="card card-pad">
    <div class="setting-row"><div class="txt"><b style="font-size:16px">Mensagens automáticas</b><span>Liga ou desliga tudo de uma vez.</span></div><label class="switch"><input type="checkbox" data-wa="enabled" ${w.enabled ? 'checked' : ''} ${admin ? '' : 'disabled'}></label></div>
    <div style="${w.enabled ? '' : 'opacity:.5;pointer-events:none'}">
      ${row('confirm', 'Confirmação ao agendar', 'Assim que o horário é marcado (online ou no painel).')}
      ${row('reminder24', 'Lembrete na véspera', 'Enviado ~24h antes, às 9h–20h. A cliente responde 1 para confirmar ou 2 para cancelar.')}
      ${row('reminder2h', 'Lembrete no dia', 'Algumas horas antes do atendimento.', `<div class="row mt-s small">Enviar <input type="number" min="1" max="8" data-wan="reminder2hHours" value="${w.reminder2hHours}" style="width:64px;min-height:32px;padding:4px 8px" ${admin ? '' : 'disabled'}> hora(s) antes</div>`)}
      ${row('replies', 'Entender respostas 1 e 2', 'Confirma ou cancela sozinho e responde a cliente. Cancelamento libera o horário na hora.')}
      ${row('cancel', 'Aviso de cancelamento', 'Quando o salão cancela um horário (você escolhe na hora se avisa).')}
      ${row('afterVisit', 'Agradecimento pós-atendimento', 'Algumas horas depois de finalizado.', `<div class="row mt-s small">Enviar <input type="number" min="1" max="48" data-wan="afterVisitHours" value="${w.afterVisitHours}" style="width:64px;min-height:32px;padding:4px 8px" ${admin ? '' : 'disabled'}> hora(s) depois</div>`)}
      ${row('survey', 'Pesquisa de satisfação (nota de 1 a 5)', 'A mensagem pós-atendimento pede uma nota. A resposta vira avaliação no painel; nota 4–5 recebe o link do Google, nota baixa gera alerta para você.')}
      ${row('birthday', 'Feliz aniversário', 'Às 9h do dia do aniversário (precisa da data na ficha).')}
      ${row('returnReminder', 'Convite de retorno', 'Quando passa o "retorno ideal" do serviço (ex.: 30 dias) e a cliente não marcou de novo. Configure em Serviços.')}
      ${row('waitlist', 'Avisar a lista de espera', 'Quando um horário compatível é cancelado, avisa as 3 primeiras da fila.')}
      ${row('deposit', 'Enviar o Pix do sinal', 'Manda o código Pix copia e cola para quem reservou com sinal (configure em Configurações → Sinal via Pix).')}
      ${row('staffNew', 'Avisar a profissional de novo horário online', 'No WhatsApp cadastrado na Equipe.')}
      ${row('staffCancel', 'Avisar a profissional quando a cliente cancelar', 'No WhatsApp cadastrado na Equipe.')}
    </div>
  </div>`;
}
function bindAuto(el) {
  el.querySelectorAll('[data-wa]').forEach((cb) => cb.onchange = async () => {
    try { await S.db.set('settings', 'salon', { wa: { [cb.dataset.wa]: cb.checked } }, { merge: true }); toast('Salvo.'); } catch (e) { toast(friendlyError(e), 'err'); cb.checked = !cb.checked; }
  });
  el.querySelectorAll('[data-wan]').forEach((i) => i.onchange = async () => {
    try { await S.db.set('settings', 'salon', { wa: { [i.dataset.wan]: Number(i.value) || 1 } }, { merge: true }); toast('Salvo.'); } catch (e) { toast(friendlyError(e), 'err'); }
  });
}

// ---------------------------------------------------------------------------
function sampleVars(app) {
  return apptVars({ clientName: 'Mariana Alves', serviceName: 'Escova modeladora', professionalName: app.activePros()[0]?.name || 'July', date: addDays(today(), 1), start: '14:30', price: 70 }, { ...S.salon, bookingUrl: app.bookingUrl() }, { nota: 5, link_avaliacao: S.salon.googleReviewUrl || 'https://g.page/r/seu-salao/review', dias: 32, valor_sinal: 'R$ 21,00', prazo: 30, pix: '00020126360014br.gov.bcb.pix0114+5511999998888…' });
}
function mensagens(admin, app) {
  const tpls = S.salon.wa?.templates || {};
  const cur = tpls[st.tpl] ?? TEMPLATES[st.tpl].text;
  return `<div class="dash-grid">
    <div class="card card-pad stack">
      <label class="field"><span>Mensagem</span><select id="tp-k">${Object.entries(TEMPLATES).map(([k, v]) => `<option value="${k}" ${k === st.tpl ? 'selected' : ''}>${v.label}</option>`).join('')}</select></label>
      <p class="small muted">${TEMPLATES[st.tpl].help}</p>
      <textarea id="tp-t" rows="9" ${admin ? '' : 'readonly'}>${esc(cur)}</textarea>
      <div><div class="small muted mb">Toque para inserir:</div><div class="tpl-vars">${VARS.map((v) => `<code data-var="${v}">{${v}}</code>`).join('')}</div></div>
      <p class="tiny muted">*texto* deixa em negrito no WhatsApp. Use emojis com moderação.</p>
      ${admin ? `<div class="row"><button class="btn btn-primary" id="tp-save">Salvar texto</button><button class="btn btn-ghost" id="tp-reset">Voltar ao padrão</button></div>` : ''}
    </div>
    <div class="card card-pad"><b>Pré-visualização</b><div class="wa-preview mt-s"><div class="wa-bubble" id="tp-prev"></div></div></div>
  </div>`;
}
function bindMsgs(el, app) {
  const t = el.querySelector('#tp-t'); if (!t) return;
  const prev = () => { el.querySelector('#tp-prev').textContent = renderTemplate(t.value, sampleVars(app)); };
  prev(); t.oninput = prev;
  el.querySelector('#tp-k').onchange = (e) => { st.tpl = e.target.value; app.refresh(); };
  el.querySelectorAll('[data-var]').forEach((c) => c.onclick = () => { const p = t.selectionStart ?? t.value.length; t.value = t.value.slice(0, p) + `{${c.dataset.var}}` + t.value.slice(t.selectionEnd ?? p); t.focus(); prev(); });
  el.querySelector('#tp-save')?.addEventListener('click', (e) => busy(e.currentTarget, async () => { try { await S.db.set('settings', 'salon', { wa: { templates: { [st.tpl]: t.value } } }, { merge: true }); toast('Texto salvo.'); } catch (err) { toast(friendlyError(err), 'err'); } }));
  el.querySelector('#tp-reset')?.addEventListener('click', () => { t.value = TEMPLATES[st.tpl].text; prev(); });
}

// ---------------------------------------------------------------------------
const AUD = {
  inativas: { label: 'Sumidas há mais de 60 dias', fn: (c, s) => s.last && daysBetween(s.last, today()) > 60 && !s.next },
  aniversario: { label: `Aniversariantes de ${MONTHS[new Date().getMonth()].toLowerCase()}`, fn: (c) => birthdayKey(c.birthday).startsWith(today().slice(5, 7)) },
  vip: { label: 'Clientes VIP', fn: (c, s) => (c.tags || []).some((t) => norm(t) === 'vip') || s.spent >= 1500 },
  todas: { label: 'Todas as clientes', fn: () => true },
};
const DEFAULT_CAMPAIGN = 'Oi, {nome}! Sentimos sua falta aqui no {salao} 💕\nQue tal agendar um horário para se cuidar? É rapidinho pelo link: {link}';
function audience(key) {
  const stats = new Map();
  for (const a of S.appts) { if (!a.clientId) continue; const s = stats.get(a.clientId) || { last: '', next: '', spent: 0 }; if (a.status === 'concluido') { if (a.date > s.last) s.last = a.date; s.spent += Number(a.checkout?.total ?? a.price) || 0; } if (['agendado', 'confirmado'].includes(a.status) && a.date >= today()) s.next = a.date; stats.set(a.clientId, s); }
  return S.clients.filter((c) => c.phone && !c.waOptOut && AUD[key].fn(c, stats.get(c.id) || { last: '', next: '', spent: 0 }));
}
function campanhas(app, params) {
  if (params.publico && AUD[params.publico] && st._aud !== params.publico) { st.aud = params.publico; st._aud = params.publico; }
  st.aud ||= 'inativas';
  const list = audience(st.aud);
  return `<div class="dash-grid">
    <div class="card card-pad stack">
      <label class="field"><span>Para quem</span><select id="cp-a">${Object.entries(AUD).map(([k, v]) => `<option value="${k}" ${k === st.aud ? 'selected' : ''}>${v.label}</option>`).join('')}</select></label>
      <p class="small"><b>${list.length}</b> cliente(s) com WhatsApp ${list.length ? `<span class="muted">— ${list.slice(0, 5).map((c) => esc(firstName(c.name))).join(', ')}${list.length > 5 ? '…' : ''}</span>` : ''}</p>
      <label class="field"><span>Mensagem</span><textarea id="cp-t" rows="6">${esc(st.campText || DEFAULT_CAMPAIGN)}</textarea></label>
      <div class="tpl-vars">${['nome', 'salao', 'link'].map((v) => `<code data-cvar="${v}">{${v}}</code>`).join('')}</div>
      <div class="alert warn small">${icon('alert')}<div>Campanhas são enviadas devagar (uma a cada 20–40 segundos, até 150 por dia) para proteger o número. Envie só para quem é cliente.</div></div>
      <button class="btn btn-primary" id="cp-go" ${list.length && S.salon.wa?.enabled ? '' : 'disabled'}>${icon('send', 16)} Enviar para ${list.length} cliente(s)</button>
      ${!S.salon.wa?.enabled ? '<p class="small muted">Ative as mensagens automáticas para usar campanhas.</p>' : ''}
    </div>
    <div class="card card-pad"><b>Pré-visualização</b><div class="wa-preview mt-s"><div class="wa-bubble" id="cp-prev"></div></div></div>
  </div>`;
}
function bindCamp(el, app) {
  const t = el.querySelector('#cp-t'); if (!t) return;
  const prev = () => { st.campText = t.value; el.querySelector('#cp-prev').textContent = renderTemplate(t.value, { nome: 'Mariana', salao: S.salon.name, link: app.bookingUrl() }); };
  prev(); t.oninput = prev;
  el.querySelector('#cp-a').onchange = (e) => { st.aud = e.target.value; app.refresh(); };
  el.querySelectorAll('[data-cvar]').forEach((c) => c.onclick = () => { t.value += `{${c.dataset.cvar}}`; prev(); });
  el.querySelector('#cp-go').onclick = async (e) => {
    const list = audience(st.aud);
    if (!(await confirmDialog({ title: 'Enviar campanha', text: `Enviar para <b>${list.length}</b> cliente(s)? Pode levar algumas horas para todas receberem.`, ok: 'Enviar' }))) return;
    await busy(e.target, async () => {
      try {
        const camp = `c_${Date.now()}`;
        const ops = list.map((c) => ({ op: 'set', path: 'messages', id: S.db.newId('messages'), data: { to: c.phone, name: c.name, clientId: c.id, text: renderTemplate(t.value, { nome: firstName(c.name), nome_completo: c.name, salao: S.salon.name, link: app.bookingUrl() }), kind: 'campanha', campaign: camp, status: 'fila', createdAt: Date.now(), by: S.user.uid } }));
        await S.db.batch(ops);
        toast(`${list.length} mensagem(ns) na fila.`); st.tab = 'historico'; app.refresh();
      } catch (err) { toast(friendlyError(err), 'err'); }
    });
  };
}

// ---------------------------------------------------------------------------
function historico() {
  const f = { todas: () => true, fila: (m) => m.status === 'fila', erro: (m) => m.status === 'erro', recebidas: (m) => m.direction === 'in' };
  const list = sortBy(S.messages.filter(f[st.hist]), '-createdAt').slice(0, 200);
  return `<div class="chips mb">${[['todas', 'Todas'], ['fila', 'Na fila'], ['erro', 'Com erro'], ['recebidas', 'Respostas recebidas']].map(([k, v]) => `<button class="chip ${st.hist === k ? 'on' : ''}" data-h="${k}">${v}</button>`).join('')}
    ${S.messages.some((m) => m.status === 'erro') ? '<button class="btn btn-ghost btn-sm" id="h-retry">Reenviar erros</button>' : ''}${S.messages.some((m) => m.status === 'fila') ? '<button class="btn btn-ghost btn-sm" id="h-cancel" style="color:var(--err)">Cancelar fila</button>' : ''}</div>
    <div class="card">${list.length ? `<div class="table-wrap"><table class="tbl"><tbody>${list.map((m) => `<tr>
      <td class="nowrap small">${fmtDateTime(m.sentAt || m.createdAt)}</td>
      <td><b>${esc(m.name || phoneFmt(m.to || m.from))}</b> <span class="tiny muted">${esc(phoneFmt(m.to || m.from))}</span><div class="small muted ellipsis" style="max-width:520px" title="${esc(m.text)}">${m.direction === 'in' ? '↩ ' : ''}${esc(m.text)}</div>${m.error ? `<div class="tiny" style="color:var(--err)">${esc(m.error)}</div>` : ''}</td>
      <td class="small">${KIND[m.kind] || m.kind || ''}</td>
      <td>${m.direction === 'in' ? '<span class="badge info">recebida</span>' : m.status === 'enviado' ? '<span class="badge ok">enviada</span>' : m.status === 'erro' ? '<span class="badge err">erro</span>' : m.status === 'cancelada' ? '<span class="badge">cancelada</span>' : '<span class="badge warn">na fila</span>'}</td></tr>`).join('')}</tbody></table></div>` : empty('Nenhuma mensagem ainda.', 'whatsapp')}</div>`;
}
function bindHist(el, app) {
  el.querySelectorAll('[data-h]').forEach((b) => b.onclick = () => { st.hist = b.dataset.h; app.refresh(); });
  el.querySelector('#h-retry')?.addEventListener('click', async () => { try { await S.db.batch(S.messages.filter((m) => m.status === 'erro').map((m) => ({ op: 'update', path: 'messages', id: m.id, data: { status: 'fila', error: S.db.DELETE, tries: 0 } }))); toast('Reenviando.'); } catch (e) { toast(friendlyError(e), 'err'); } });
  el.querySelector('#h-cancel')?.addEventListener('click', async () => { if (!(await confirmDialog({ title: 'Cancelar fila', text: 'Cancelar todas as mensagens que ainda não foram enviadas?', ok: 'Cancelar envios', danger: true }))) return; try { await S.db.batch(S.messages.filter((m) => m.status === 'fila').map((m) => ({ op: 'update', path: 'messages', id: m.id, data: { status: 'cancelada' } }))); toast('Fila cancelada.'); } catch (e) { toast(friendlyError(e), 'err'); } });
}

// ---------------------------------------------------------------------------
// Simulação do robô no modo demonstração
// ---------------------------------------------------------------------------
function demoCommand(cmd) {
  const qr = 'data:image/svg+xml;utf8,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 29 29" shape-rendering="crispEdges">${Array.from({ length: 29 * 29 }, (_, i) => ((i * 7919) % 13 < 6 || [0, 1, 2, 3, 4, 5, 6].some((k) => (i % 29 === k || Math.floor(i / 29) === k) && i % 29 < 7 && Math.floor(i / 29) < 7) ? `<rect x="${i % 29}" y="${Math.floor(i / 29)}" width="1" height="1"/>` : '')).join('')}</svg>`);
  if (cmd === 'connect') {
    S.db.set('settings', 'waStatus', { state: 'connecting', qr, workerSeen: Date.now(), updatedAt: Date.now() }, { merge: true });
    setTimeout(() => S.db.set('settings', 'waStatus', { state: 'open', qr: null, number: '5511987654321', profileName: 'July Zanin Beauty', workerSeen: Date.now() }, { merge: true }), 6000);
  } else if (cmd === 'logout') S.db.set('settings', 'waStatus', { state: 'close', qr: null, workerSeen: Date.now() }, { merge: true });
  else S.db.set('settings', 'waStatus', { workerSeen: Date.now() }, { merge: true });
}
export function demoProcessQueue() {
  if (!S.demo) return;
  const q = S.messages.filter((m) => m.status === 'fila');
  if (!q.length || demoProcessQueue.busy) return;
  demoProcessQueue.busy = true;
  setTimeout(async () => {
    const st0 = S.waStatus?.state === 'open';
    await S.db.batch(q.slice(0, 5).map((m) => ({ op: 'update', path: 'messages', id: m.id, data: st0 ? { status: 'enviado', sentAt: Date.now() } : { status: 'erro', error: 'WhatsApp desconectado' } })));
    await S.db.set('settings', 'waStatus', { workerSeen: Date.now() }, { merge: true });
    demoProcessQueue.busy = false; demoProcessQueue();
  }, 1500);
}
