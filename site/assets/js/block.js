// Bloqueio de clientes: a bloqueada não consegue agendar online (recebe aviso para falar com o salão).
// Fica em clients/{id}.blocked + blockLog (histórico) e em blockedPhones/{telefone} (o que a página pública consulta).
import { S, app } from './app.js';
import { esc, fmtDateTime, firstName } from './util.js';
import { modal, toast, icon, busy } from './ui.js';
import { friendlyError } from './data.js';

export const BLOCK_REASONS = ['Faltas repetidas sem avisar', 'Não pagou um atendimento', 'Cancelamentos em cima da hora', 'Comportamento com a equipe', 'Outro motivo'];
export const UNBLOCK_REASONS = ['Conversamos e ela se comprometeu', 'Pagou o que devia', 'Bloqueio foi engano', 'Outro motivo'];

export const blockLimit = () => { const n = Number(S.salon.blockAfterNoShows ?? 3); return Number.isFinite(n) ? n : 3; };
export const isBlocked = (c) => !!c?.blocked;

/** Faltas da cliente (pelo cadastro ou pelo telefone). */
export function noShowsOf(c) {
  if (!c) return 0;
  return S.appts.filter((a) => a.status === 'faltou' && (a.clientId === c.id || (c.phone && a.clientPhone === c.phone))).length;
}
/** Faltas depois da última decisão (desbloqueio ou "não bloquear agora"). */
function freshNoShows(c) {
  const since = Math.max(c.blockDismissedAt || 0, ...(c.blockLog || []).filter((x) => x.action === 'desbloqueio').map((x) => x.at || 0));
  return S.appts.filter((a) => a.status === 'faltou' && (a.clientId === c.id || (c.phone && a.clientPhone === c.phone)) && (a.updatedAt || a.createdAt || 0) > since).length;
}
/** Sugere bloquear quando passou do limite de faltas (configurável; 0 = nunca sugere). */
export function suggestBlock(c) {
  const lim = blockLimit();
  return !!c && !isBlocked(c) && lim > 0 && freshNoShows(c) >= lim;
}
export const suggestedClients = () => S.clients.filter(suggestBlock);

const who = () => ({ by: S.user?.uid || null, byName: S.me?.name || S.user?.email || 'equipe' });

function reasonForm(list, name) {
  return `<div class="stack" style="gap:6px">${list.map((r, i) => `<label class="radio"><input type="radio" name="${name}" value="${esc(r)}" ${i ? '' : 'checked'}> ${esc(r)}</label>`).join('')}</div>
    <input id="${name}-o" placeholder="Detalhe (opcional, fica no histórico)" maxlength="160">`;
}
const readReason = (m, name) => {
  const r = m.$(`input[name=${name}]:checked`).value; const o = m.$(`#${name}-o`).value.trim();
  if (r === 'Outro motivo' && !o) return null;
  return r === 'Outro motivo' ? o : (o ? `${r}: ${o}` : r);
};

export function openBlock(c, onDone) {
  if (!c.phone) return toast('Cadastre o WhatsApp da cliente para bloquear o agendamento online.', 'info', 5000);
  const n = noShowsOf(c);
  const m = modal({ title: `Bloquear ${firstName(c.name)}`, size: 'sm',
    body: `<div class="stack"><p class="small">${esc(c.name)} não vai conseguir marcar pelo link de agendamento. Quando tentar, aparece um aviso para falar com o salão no WhatsApp. A equipe ainda pode agendar por aqui.</p>
      ${n ? `<div class="alert warn small">${icon('alert')} ${n} falta(s) no histórico.</div>` : ''}
      <b class="small">Motivo</b>${reasonForm(BLOCK_REASONS, 'bk')}</div>`,
    footer: '<button class="btn btn-ghost" data-close>Voltar</button><button class="btn btn-danger" id="bk-ok">Bloquear</button>' });
  m.$('#bk-ok').onclick = (e) => busy(e.currentTarget, async () => {
    const reason = readReason(m, 'bk'); if (!reason) return toast('Escreva o motivo.', 'err');
    const now = Date.now(); const w = who();
    const entry = { action: 'bloqueio', reason, at: now, ...w, noShows: n };
    try {
      await S.db.batch([
        { op: 'update', path: 'clients', id: c.id, data: { blocked: { reason, at: now, ...w }, blockLog: [...(c.blockLog || []), entry] } },
        { op: 'set', path: 'blockedPhones', id: c.phone, data: { at: now } },
      ]);
      toast(`${firstName(c.name)} bloqueada para agendar online.`); m.close(); onDone?.();
    } catch (err) { toast(friendlyError(err), 'err'); }
  });
  return m;
}

export function openUnblock(c, onDone) {
  const m = modal({ title: `Desbloquear ${firstName(c.name)}`, size: 'sm',
    body: `<div class="stack">${c.blocked ? `<div class="alert err small">${icon('lock')} <div>Bloqueada em ${fmtDateTime(c.blocked.at)} por ${esc(c.blocked.byName || 'equipe')}.<br>Motivo: ${esc(c.blocked.reason || '—')}</div></div>` : ''}
      <p class="small">Ela volta a agendar pelo link. O motivo fica no histórico.</p><b class="small">Motivo do desbloqueio</b>${reasonForm(UNBLOCK_REASONS, 'ub')}</div>`,
    footer: '<button class="btn btn-ghost" data-close>Voltar</button><button class="btn btn-ok" id="ub-ok">Desbloquear</button>' });
  m.$('#ub-ok').onclick = (e) => busy(e.currentTarget, async () => {
    const reason = readReason(m, 'ub'); if (!reason) return toast('Escreva o motivo.', 'err');
    const now = Date.now(); const w = who();
    try {
      const ops = [{ op: 'update', path: 'clients', id: c.id, data: { blocked: null, blockLog: [...(c.blockLog || []), { action: 'desbloqueio', reason, at: now, ...w }] } }];
      if (c.phone) ops.push({ op: 'delete', path: 'blockedPhones', id: c.phone });
      await S.db.batch(ops);
      toast(`${firstName(c.name)} pode agendar online de novo.`); m.close(); onDone?.();
    } catch (err) { toast(friendlyError(err), 'err'); }
  });
  return m;
}

/** "Agora não": esconde a sugestão até a próxima falta. */
export async function dismissSuggestion(c) {
  try { await S.db.update('clients', c.id, { blockDismissedAt: Date.now() }); } catch (err) { toast(friendlyError(err), 'err'); }
}

export function blockHistory(c) {
  const log = [...(c.blockLog || [])].sort((a, b) => b.at - a.at);
  if (!log.length) return '';
  return `<div class="card card-pad mt"><b class="small">${icon('lock', 14)} Histórico de bloqueios</b><div class="stack mt-s" style="gap:6px">${log.map((x) => `<div class="row small" style="gap:8px;align-items:flex-start"><span class="badge ${x.action === 'bloqueio' ? 'err' : 'ok'}">${x.action === 'bloqueio' ? 'bloqueou' : 'desbloqueou'}</span><span class="grow">${esc(x.reason || '')}<span class="tiny muted" style="display:block">${fmtDateTime(x.at)} · ${esc(x.byName || '')}</span></span></div>`).join('')}</div></div>`;
}
export const canBlock = () => S.isAdmin || app.can('clients');
