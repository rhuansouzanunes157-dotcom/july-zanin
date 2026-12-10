// Comprovantes de Pix que as clientes mandam no WhatsApp. O robô guarda; aqui a July confere
// (o valor caiu na conta?) e aprova ou recusa. Aprovar confirma o horário (o grupo todo) e lança o sinal.
import { S } from './app.js';
import { esc, money, fmtDate, fmtDateTime } from './util.js';
import { icon, modal, toast, busy } from './ui.js';
import { friendlyError } from './data.js';
import { confirmDeposit } from './modals.js';

export const REJECT_REASONS = ['O valor não caiu na conta', 'Valor diferente do sinal', 'Comprovante ilegível', 'Comprovante de outro pagamento', 'Outro motivo'];
export const pendingProofs = () => S.proofs.filter((p) => p.status === 'pendente').sort((a, b) => a.createdAt - b.createdAt);

async function fileOf(p) {
  if (!p.hasFile) return null;
  const parts = await S.db.list(`proofs/${p.id}/parts`, {});
  const b64 = parts.sort((a, b) => a.i - b.i).map((x) => x.data).join('');
  return `data:${p.mime};base64,${b64}`;
}

function left(p) {
  const appts = (p.apptIds || [p.apptId]).map((id) => S.appts.find((a) => a.id === id)).filter(Boolean);
  const gone = appts.length && appts.every((a) => a.status !== 'aguardando_sinal');
  const paid = appts.length && appts.every((a) => ['pago', 'pago_apos_expirar'].includes(a.deposit?.status));
  const ms = (p.expiresAt || 0) - Date.now();
  return { appts, gone, paid, ms };
}

export function openProofs(app, only) {
  const draw = (m) => {
    const list = only ? pendingProofs().filter((p) => p.id === only) : pendingProofs();
    m.$('#pf-list').innerHTML = list.length ? list.map((p) => {
      const L = left(p);
      return `<div class="proof card card-pad" data-pf="${p.id}">
        <div class="proof-file" data-file="${p.id}">${p.hasFile ? `<div class="spinner"></div>` : `<span class="small muted">${icon('image', 28)}<br>Arquivo não chegou. Peça para reenviar.</span>`}</div>
        <div class="proof-info">
          <div class="row between wrap"><b class="proof-name">${esc(p.clientName)}</b><span class="tiny muted">${fmtDateTime(p.createdAt)}</span></div>
          <div class="small">${esc(p.serviceName)}${p.professionalName ? ` · ${esc(p.professionalName)}` : ''}</div>
          <div class="small">${fmtDate(p.date)} às ${esc(p.start || '')}</div>
          <div class="proof-exp">Sinal esperado <b>${money(p.expected)}</b></div>
          ${p.caption ? `<div class="small muted">“${esc(p.caption)}”</div>` : ''}
          ${L.paid ? `<div class="alert ok small">${icon('check')} O sinal já foi registrado. Pode só arquivar.</div>` : L.gone ? `<div class="alert err small">${icon('alert')} O prazo do sinal venceu e o horário foi liberado. Se o Pix caiu, aprove e reagende a cliente.</div>` : L.ms > 0 ? `<div class="small muted">${icon('clock', 14)} O horário fica reservado por mais ${Math.max(1, Math.round(L.ms / 60000))} min</div>` : ''}
          <p class="tiny muted">Abra o app do banco e confira se entrou <b>${money(p.expected)}</b> de ${esc(p.clientName)}. Só aprove se o dinheiro caiu.</p>
          <div class="row wrap proof-actions"><button class="btn btn-ghost" data-rej="${p.id}">Recusar</button><button class="btn btn-ok grow" data-ok="${p.id}">${icon('check')} ${L.paid ? 'Arquivar' : 'Pix caiu, aprovar'}</button></div>
        </div></div>`;
    }).join('') : `<div class="center muted" style="padding:30px">${icon('check', 32)}<p>Nenhum comprovante esperando conferência.</p></div>`;
    list.forEach(async (p) => {
      const box = m.$(`[data-file="${p.id}"]`); if (!box || !p.hasFile) return;
      try {
        const url = await fileOf(p);
        if (p.mime.startsWith('image/')) box.innerHTML = `<img src="${url}" alt="Comprovante de ${esc(p.clientName)}" class="click">`;
        else box.innerHTML = `<button class="btn btn-soft" type="button">${icon('file')} Abrir PDF</button>`;
        box.firstElementChild.onclick = () => { const w = window.open(); if (w) w.document.write(p.mime.startsWith('image/') ? `<img src="${url}" style="max-width:100%">` : `<iframe src="${url}" style="border:0;width:100%;height:100vh"></iframe>`); };
      } catch { box.innerHTML = '<span class="small muted">Não foi possível abrir o arquivo.</span>'; }
    });
    m.$$('[data-ok]').forEach((b) => b.onclick = () => busy(b, () => approve(list.find((p) => p.id === b.dataset.ok), m, draw)));
    m.$$('[data-rej]').forEach((b) => b.onclick = () => reject(list.find((p) => p.id === b.dataset.rej), m, draw));
  };
  const m = modal({ title: 'Comprovantes a conferir', size: 'lg', body: '<div id="pf-list" class="stack"></div>', footer: '<button class="btn btn-primary" data-close>Fechar</button>' });
  draw(m);
  return m;
}

async function approve(p, m, draw) {
  const L = left(p);
  try {
    let confirmed = true;
    if (!L.paid) {
      const lead = L.appts.find((a) => a.status === 'aguardando_sinal');
      if (lead) confirmed = await confirmDeposit(lead, { silent: true });
      else if (!L.gone) confirmed = false;
    }
    if (!confirmed) return;
    await S.db.update('proofs', p.id, { status: 'aprovado', decidedBy: S.user.uid, decidedAt: Date.now() });
    toast(L.gone && !L.paid ? 'Comprovante aprovado. O horário tinha sido liberado: reagende a cliente.' : 'Pix aprovado. Horário confirmado e a cliente vai receber a confirmação.', 'ok', 5000);
    S.proofs = S.proofs.map((x) => (x.id === p.id ? { ...x, status: 'aprovado' } : x));
    draw(m);
  } catch (err) { toast(friendlyError(err), 'err'); }
}

function reject(p, m, draw) {
  const d = modal({ title: 'Recusar comprovante', size: 'sm',
    body: `<div class="stack"><p class="small">${esc(p.clientName)} vai receber uma mensagem pedindo para conferir e mandar de novo. O horário continua reservado até o prazo do sinal.</p>
      <div class="stack" style="gap:6px">${REJECT_REASONS.map((r, i) => `<label class="radio"><input type="radio" name="rr" value="${esc(r)}" ${i ? '' : 'checked'}> ${esc(r)}</label>`).join('')}</div>
      <input id="rr-o" placeholder="Explique (opcional)" maxlength="120"></div>`,
    footer: '<button class="btn btn-ghost" data-close>Voltar</button><button class="btn btn-danger" id="rr-ok">Recusar</button>' });
  d.$('#rr-ok').onclick = (e) => busy(e.currentTarget, async () => {
    const r = d.$('input[name=rr]:checked').value; const o = d.$('#rr-o').value.trim();
    const reason = r === 'Outro motivo' ? o || 'outro motivo' : (o ? `${r.toLowerCase()}: ${o}` : r.toLowerCase());
    try {
      await S.db.update('proofs', p.id, { status: 'recusado', rejectReason: reason, decidedBy: S.user.uid, decidedAt: Date.now() });
      d.close(); toast('Recusado. A cliente vai ser avisada.');
      S.proofs = S.proofs.map((x) => (x.id === p.id ? { ...x, status: 'recusado' } : x)); draw(m);
    } catch (err) { toast(friendlyError(err), 'err'); }
  });
}
