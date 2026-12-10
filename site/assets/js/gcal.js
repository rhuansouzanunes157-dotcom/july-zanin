// Google Agenda por profissional: ela compartilha a agenda dela com o e-mail do robô e os
// atendimentos aparecem lá sozinhos (novo, remarcado, cancelado). Sem senha do Google aqui.
import { S, app } from './app.js';
import { esc, fmtDateTime, firstName } from './util.js';
import { icon, modal, toast, busy, copyText, confirmDialog } from './ui.js';
import { friendlyError } from './data.js';

export const gcalOn = () => app.has('gcal');
export const canGcal = (proId) => app.can('team') || (proId && proId === S.myPro);
const okEmail = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);

export async function openGcal(proId) {
  const pro = app.pro(proId); if (!pro) return;
  const [cfg, link, st] = await Promise.all([
    S.db.get('settings', 'gcal').catch(() => null), S.db.get('gcalLinks', proId).catch(() => null), S.db.get('gcalStatus', proId).catch(() => null),
  ]);
  const robot = cfg?.robotEmail || (S.demo ? 'robo-salao@seu-projeto.iam.gserviceaccount.com' : '');
  const m = modal({
    title: `Google Agenda de ${firstName(pro.name)}`, size: 'md',
    body: `<div class="stack">
      <p class="small muted">Os atendimentos de ${esc(firstName(pro.name))} aparecem sozinhos no Google Agenda do celular dela: novo, remarcado ou cancelado. Só vai daqui para lá (o que for marcado direto no Google não entra no salão).</p>
      ${robot ? `<ol class="gc-steps">
        <li>No computador, abra <b>calendar.google.com</b> com a conta Google de ${esc(firstName(pro.name))}.</li>
        <li>Na agenda dela: <b>⋮ → Configurações e compartilhamento → Compartilhar com pessoas específicas → Adicionar pessoas</b>.</li>
        <li>Cole este e-mail do robô e escolha <b>"Fazer alterações nos eventos"</b>:
          <div class="gc-robot"><code>${esc(robot)}</code><button type="button" class="btn btn-soft btn-sm" id="gc-copy">${icon('copy', 14)} Copiar</button></div></li>
        <li>Volte aqui, informe o Gmail dela e toque em <b>Salvar e testar</b>.</li></ol>`
        : `<div class="alert warn small">${icon('alert', 15)}<div>O robô da VPS ainda não informou o e-mail dele. Confira se o robô está ligado e atualizado.</div></div>`}
      <label class="field"><span>E-mail da agenda (Gmail)</span><input id="gc-cal" type="email" inputmode="email" autocomplete="off" placeholder="nome@gmail.com" value="${esc(link?.calendarId || '')}"></label>
      <div id="gc-st">${statusHtml(st, link)}</div>
    </div>`,
    footer: `${link ? '<button class="btn btn-ghost" id="gc-off" style="color:var(--err)">Desligar</button>' : ''}<button class="btn btn-ghost" data-close>Fechar</button><button class="btn btn-primary" id="gc-ok">${icon('check')} Salvar e testar</button>`,
  });
  m.$('#gc-copy')?.addEventListener('click', () => copyText(robot, 'E-mail do robô copiado!'));
  let stop = S.db.watchDoc('gcalStatus', proId, (d) => { const b = m.$('#gc-st'); if (b) b.innerHTML = statusHtml(d, { calendarId: m.$('#gc-cal')?.value }); }, () => {});
  const close0 = m.close; m.close = (r) => { stop?.(); stop = null; close0(r); };
  m.$('#gc-ok').onclick = (e) => busy(e.currentTarget, async () => {
    const cal = m.$('#gc-cal').value.trim().toLowerCase();
    if (!okEmail(cal)) return toast('Informe o e-mail da agenda (ex.: nome@gmail.com).', 'err');
    try {
      await S.db.set('gcalLinks', proId, { calendarId: cal, by: S.user.uid, at: Date.now() });
      if (S.demo) await S.db.set('gcalStatus', proId, { ok: true, error: null, calendarId: cal, at: Date.now(), demo: true });
      else await S.db.add('gcalTests', { proId, createdAt: Date.now() });
      m.$('#gc-st').innerHTML = `<div class="alert small">${icon('clock', 15)}<div>Testando a ligação com o Google… leva alguns segundos.</div></div>`;
    } catch (err) { toast(friendlyError(err), 'err'); }
  });
  m.$('#gc-off')?.addEventListener('click', async () => {
    if (!(await confirmDialog({ title: 'Desligar Google Agenda', text: 'Os atendimentos param de ir para a agenda dela e os eventos futuros saem de lá em até 1 minuto.', ok: 'Desligar', danger: true }))) return;
    try { await S.db.del('gcalLinks', proId); toast('Google Agenda desligado.'); m.close(); } catch (err) { toast(friendlyError(err), 'err'); }
  });
}
function statusHtml(st, link) {
  if (!link?.calendarId && !st) return '';
  if (!st) return `<div class="alert small">${icon('clock', 15)}<div>Aguardando o primeiro teste.</div></div>`;
  return st.ok ? `<div class="alert ok small">${icon('check', 15)}<div><b>Ligado</b> · os atendimentos vão para ${esc(st.calendarId || link?.calendarId || '')}. ${st.at ? `<span class="muted">Conferido ${fmtDateTime(st.at)}.</span>` : ''}${st.demo ? ' <span class="muted">(na demonstração não envia de verdade)</span>' : ''}</div></div>`
    : `<div class="alert err small">${icon('alert', 15)}<div><b>Não conectou:</b> ${esc(st.error || 'erro desconhecido')}</div></div>`;
}
