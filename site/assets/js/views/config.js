import { LIST_KINDS, listOf, tagBadge, openListManager } from '../lists.js';
import { S } from '../app.js';
import { esc, today, fmtDate, phoneFmt, phoneKey, maskPhoneInput, downloadFile, sortBy, parseMoney } from '../util.js';
import { icon, toast, busy, confirmDialog, formData, modal, copyText } from '../ui.js';
import { friendlyError } from '../data.js';
import { pixPayload, normalizePixKey } from '../pix.js';
import { qrSvg } from '../qr.js';
import { DEFAULT_SALON } from '../defaults.js';
import { MODULES, PLANS, PLAN_ORDER } from '../plans.js';

const st = { tab: 'salao' };
const BACKUP_COLS = ['settings', 'professionals', 'staffPrivate', 'services', 'clients', 'appointments', 'blocks', 'products', 'packages', 'finance', 'payouts', 'closings', 'reviews', 'waitlist', 'intake', 'users'];

export default {
  id: 'config', title: 'Configurações', icon: 'settings',
  render(el, app) {
    const admin = app.can('settings');
    const tabs = [...(admin ? [['salao', 'Salão'], ['online', 'Agendamento online'], ...(app.has('pix') ? [['sinal', 'Sinal via Pix']] : []), ['pagamentos', 'Pagamentos e taxas'], ['listas', 'Listas e etiquetas'], ['ficha', 'Ficha de anamnese'], ['feriados', 'Feriados e fechamentos'], ['backup', 'Backup']] : []), ['conta', 'Minha conta'], ...(admin ? [['plano', `${icon('crown', 15)} Plano`]] : [])];
    if (!tabs.find(([k]) => k === st.tab)) st.tab = tabs[0][0];
    const s = S.salon;
    let body = '';
    if (st.tab === 'salao') body = `<form id="cfg" class="card card-pad stack" style="max-width:720px">
      <div class="grid2"><label class="field"><span>Nome do salão</span><input name="name" value="${esc(s.name)}"></label><label class="field"><span>Frase / subtítulo</span><input name="tagline" value="${esc(s.tagline || '')}"></label></div>
      <div class="grid2"><label class="field"><span>WhatsApp do salão</span><input name="phone" value="${esc(phoneFmt(s.phone || ''))}"></label><label class="field"><span>Instagram</span><input name="instagram" value="${esc(s.instagram || '')}" placeholder="@"></label></div>
      <label class="field"><span>Endereço</span><input name="address" value="${esc(s.address || '')}"></label>
      <label class="field"><span>Texto de boas-vindas (página de agendamento)</span><textarea name="about" rows="2">${esc(s.about || '')}</textarea></label>
      <label class="field"><span>Link de avaliação no Google</span><input name="googleReviewUrl" value="${esc(s.googleReviewUrl || '')}" placeholder="https://g.page/r/..."><small>Enviado para quem dá nota 4 ou 5 na pesquisa de satisfação. No Perfil da Empresa no Google: "Pedir avaliações".</small></label>
      <div><button class="btn btn-primary" type="submit">Salvar</button></div></form>`;
    else if (st.tab === 'sinal') {
      const d = { ...DEFAULT_SALON.deposit, ...(s.deposit || {}) };
      body = `<form id="cfg-dep" class="card card-pad stack" style="max-width:720px">
        <p class="small muted">Cobre um sinal via Pix no agendamento online para reduzir faltas. O horário fica reservado enquanto a cliente paga; se não pagar no prazo, ele volta a ficar livre. O sinal é descontado ao finalizar o atendimento.</p>
        <label class="field"><span>Cobrança de sinal</span><select name="mode">
          <option value="off" ${d.mode === 'off' ? 'selected' : ''}>Desligada</option>
          <option value="manual" ${d.mode === 'manual' ? 'selected' : ''}>Pix na minha chave (o salão confirma o recebimento)</option>
          ${app.has('mercadopago') || d.mode === 'mercadopago' ? `<option value="mercadopago" ${d.mode === 'mercadopago' ? 'selected' : ''}>Mercado Pago (confirmação automática)</option>` : ''}</select></label>${app.has('mercadopago') ? '' : '<small class="muted">Pix com confirmação automática (Mercado Pago) está no plano Plus.</small>'}
        <div class="grid2">
          <label class="field"><span>Tipo</span><select name="type"><option value="percent" ${d.type === 'percent' ? 'selected' : ''}>Porcentagem do serviço</option><option value="fixed" ${d.type === 'fixed' ? 'selected' : ''}>Valor fixo (R$)</option></select></label>
          <label class="field"><span>Valor</span><input name="value" type="number" min="1" step="0.01" value="${d.value}"></label>
        </div>
        <div class="grid2">
          <label class="field"><span>Só para serviços a partir de (R$)</span><input name="minPrice" type="number" min="0" step="1" value="${d.minPrice}"><small>0 = todos os serviços. Dá para isentar um serviço na tela Serviços.</small></label>
          <label class="field"><span>Prazo para pagar (minutos)</span><input name="holdMinutes" type="number" min="10" max="1440" value="${d.holdMinutes}"><small>No Mercado Pago, mínimo de 30 minutos.</small></label>
        </div>
        <div id="dep-manual" class="stack ${d.mode === 'manual' ? '' : 'hidden'}">
          <div class="grid2"><label class="field"><span>Chave Pix</span><input name="pixKey" value="${esc(d.pixKey)}" placeholder="CPF, CNPJ, e-mail, celular ou aleatória"></label>
            <label class="field"><span>Nome do recebedor</span><input name="pixName" value="${esc(d.pixName)}" maxlength="25" placeholder="Como aparece no banco"></label></div>
          <label class="field"><span>Cidade</span><input name="pixCity" value="${esc(d.pixCity)}" maxlength="15"></label>
          <div class="row wrap" style="align-items:flex-start"><div id="dep-qr"></div><div class="grow small muted" style="min-width:220px">Teste: abra o app do banco, escolha Pix → ler QR code e confira se o nome do recebedor aparece certo. É um Pix de R$ 1,00 — não precisa pagar.</div></div>
        </div>
        <div id="dep-mp" class="alert ${d.mode === 'mercadopago' ? '' : 'hidden'}">${icon('info')}<div>O Mercado Pago gera um Pix único para cada reserva e o robô confirma sozinho quando o dinheiro cai. Coloque o <b>Access Token de produção</b> no arquivo <code>.env</code> do servidor (<code>MP_ACCESS_TOKEN</code>) — ele nunca fica no painel. Veja o Guia de implantação.</div></div>
        <label class="field"><span>Política do sinal (aparece para a cliente)</span><textarea name="policy" rows="2">${esc(d.policy)}</textarea></label>
        <div><button class="btn btn-primary" type="submit">Salvar</button></div></form>`;
    }
    else if (st.tab === 'ficha') {
      const qs = st.qs || (st.qs = JSON.parse(JSON.stringify(s.anamnesis || DEFAULT_SALON.anamnesis)));
      body = `<div class="card card-pad stack" style="max-width:760px">
        <p class="small muted">Perguntas da ficha de anamnese. A cliente pode responder pelo link <b>agendar.html#ficha</b> (aparece também depois que ela agenda) e a equipe vê tudo na ficha da cliente. Respostas "sim" em alergia, gestação e sensibilidade aparecem em vermelho na agenda.</p>
        <div class="stack" id="qs">${qs.map((q, i) => `<div class="q-row" data-i="${i}">
          <input data-f="q" value="${esc(q.q)}" class="grow">
          <select data-f="type" style="width:auto"><option value="yesno" ${q.type === 'yesno' ? 'selected' : ''}>Sim/Não</option><option value="text" ${q.type === 'text' ? 'selected' : ''}>Texto</option></select>
          <label class="check small" title="Pede detalhe quando a resposta é sim"><input type="checkbox" data-f="detail" ${q.detail ? 'checked' : ''}> detalhe</label>
          <button class="icon-btn sm" data-up="${i}" title="Subir" ${i === 0 ? 'disabled' : ''}>${icon('chevL', 15)}</button>
          <button class="icon-btn sm" data-del="${i}" title="Remover">${icon('trash', 15)}</button></div>`).join('')}</div>
        <div class="row wrap" style="gap:8px"><button class="btn btn-ghost btn-sm" id="q-add">${icon('plus', 15)} Nova pergunta</button><span class="grow"></span><button class="btn btn-ghost btn-sm" id="q-reset">Restaurar padrão</button><button class="btn btn-primary" id="q-save">Salvar perguntas</button></div>
        <div class="alert pink">${icon('link')}<div class="grow small ellipsis">${esc(app.bookingUrl().split('#')[0])}#ficha</div><button type="button" class="btn btn-soft btn-sm" id="cp-ficha">${icon('copy', 15)} Copiar link</button></div>
      </div>`;
    }
    else if (st.tab === 'online') body = `<form id="cfg" class="card card-pad stack" style="max-width:720px">
      <div class="alert pink">${icon('link')}<div class="grow"><b>Link para as clientes</b><div class="small ellipsis">${esc(app.bookingUrl())}</div></div><button type="button" class="btn btn-soft btn-sm" id="cp-link">${icon('copy', 15)} Copiar</button><a class="btn btn-ghost btn-sm" target="_blank" href="${esc(app.bookingUrl())}">Abrir</a></div>
      <label class="switch"><input type="checkbox" name="publicBookingOn" ${s.publicBookingOn !== false ? 'checked' : ''}> Agendamento online ligado</label>
      <label class="switch"><input type="checkbox" name="autoConfirm" ${s.autoConfirm ? 'checked' : ''}> Já marcar como "confirmado" (senão fica "agendado" até a cliente confirmar)</label>
      <label class="switch"><input type="checkbox" name="allowAnyPro" ${s.allowAnyPro !== false ? 'checked' : ''}> Permitir "qualquer profissional disponível"</label>
      <div class="grid2">
        <label class="field"><span>Mostrar horários de quantos em quantos minutos</span><select name="bookingStep">${[15, 20, 30, 60].map((n) => `<option ${Number(s.bookingStep) === n ? 'selected' : ''} value="${n}">${n} min</option>`).join('')}</select></label>
        <label class="field"><span>Antecedência mínima</span><select name="minAdvanceMin">${[[0, 'Sem mínimo'], [30, '30 minutos'], [60, '1 hora'], [120, '2 horas'], [240, '4 horas'], [720, '12 horas'], [1440, '1 dia']].map(([v, l]) => `<option value="${v}" ${Number(s.minAdvanceMin) === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      </div>
      <div class="grid2">
        <label class="field"><span>Agenda aberta para os próximos (dias)</span><input type="number" min="1" max="365" name="maxDaysAhead" value="${s.maxDaysAhead}"></label>
        <label class="field"><span>Cliente pode cancelar até (horas antes)</span><input type="number" min="0" max="72" name="cancelMinHours" value="${s.cancelMinHours}"></label>
      </div>
      <label class="field"><span>Aviso na confirmação (regras do salão)</span><textarea name="bookingNotice" rows="3">${esc(s.bookingNotice || '')}</textarea></label>
      <div><button class="btn btn-primary" type="submit">Salvar</button></div></form>`;
    else if (st.tab === 'feriados') {
      const list = sortBy((s.closedDates || []).filter((d) => d >= today()).map((d) => ({ d })), 'd');
      body = `<div class="card card-pad stack" style="max-width:560px">
        <p class="small muted">Dias em que o salão inteiro fica fechado (feriados, férias coletivas). Para folga de uma profissional só, use Equipe → Horários.</p>
        <div class="row"><input type="date" id="cd-new" value="${today()}" style="width:auto"><button class="btn btn-primary btn-sm" id="cd-add">Adicionar</button></div>
        ${list.length ? list.map(({ d }) => `<div class="row between card" style="padding:8px 12px"><span>${fmtDate(d, { long: true })}</span><button class="icon-btn sm" data-rm="${d}">${icon('trash', 15)}</button></div>`).join('') : '<p class="small muted">Nenhum fechamento futuro.</p>'}
      </div>`;
    } else if (st.tab === 'backup') body = `<div class="card card-pad stack" style="max-width:640px">
      <p>Baixe uma cópia de segurança de todos os dados do salão (arquivo .json). O Firebase já guarda tudo na nuvem, mas é bom ter uma cópia sua uma vez por mês.</p>
      <div class="row wrap"><button class="btn btn-primary" id="bk-down">${icon('download', 16)} Baixar backup</button>
      <label class="btn btn-ghost">${icon('upload', 16)} Restaurar backup<input type="file" accept=".json" id="bk-up" class="sr"></label></div>
      <p class="small muted">Restaurar grava os dados do arquivo por cima dos atuais (mesmos IDs). Use só se algo der errado.</p>
      ${s.lastBackupAt ? `<p class="small muted">Último backup: ${new Date(s.lastBackupAt).toLocaleString('pt-BR')}</p>` : ''}
    </div>`;
    else if (st.tab === 'plano') body = planoTab();
    else if (st.tab === 'pagamentos') { const fe = S.salon.payFees || {}; body = `<form id="cfg-pay" class="card card-pad stack" style="max-width:720px">
      <p class="small muted">A taxa da maquininha é descontada para mostrar quanto realmente entra. Ela vira uma despesa "Taxas de cartão" no financeiro, então o lucro fica certo.</p>
      <div class="grid3">${[['pix', 'Pix'], ['debito', 'Débito'], ['credito', 'Crédito à vista'], ['creditoParc', 'Crédito parcelado'], ['dinheiro', 'Dinheiro'], ['outro', 'Outro']].map(([k, v]) => `<label class="field"><span>${v} (%)</span><input name="${k}" inputmode="decimal" value="${String(fe[k] ?? 0).replace('.', ',')}"></label>`).join('')}</div>
      <div class="field"><span>Comissão calculada sobre</span><div class="seg"><label><input type="radio" name="commissionBase" value="bruto" ${S.salon.commissionBase !== 'liquido' ? 'checked' : ''}><span>Valor cobrado (bruto)</span></label><label><input type="radio" name="commissionBase" value="liquido" ${S.salon.commissionBase === 'liquido' ? 'checked' : ''}><span>Valor líquido (sem a taxa)</span></label></div></div>
      <label class="switch"><input type="checkbox" name="discountNeedsAdmin" ${S.salon.discountNeedsAdmin ? 'checked' : ''}> Só a administradora (ou quem vê o financeiro) pode dar desconto e cortesia</label>
      <div><button class="btn btn-primary" type="submit">Salvar</button></div></form>`; }
    else if (st.tab === 'listas') body = `<div class="lists" style="max-width:860px"><p class="small muted mb">Estas listas viram as opções dos formulários: em vez de digitar, a equipe escolhe. Assim os filtros e relatórios ficam certinhos.</p>
      <div class="list-cards">${Object.entries(LIST_KINDS).map(([k, v]) => { const items = listOf(k); return `<button class="card card-pad list-card" data-lk="${k}"><b>${v.label}</b><span class="small muted">${items.length} ${items.length === 1 ? 'item' : 'itens'}</span><div class="lc-prev">${items.slice(0, 6).map((x) => k === 'tag' ? tagBadge(x.name) : `<span class="badge">${esc(x.name)}</span>`).join('')}${items.length > 6 ? `<span class="tiny muted">+${items.length - 6}</span>` : ''}</div></button>`; }).join('')}</div>
      <p class="tiny muted mt">Formas de pagamento: Pix, Dinheiro, Débito, Crédito e Outro (fixas, para o caixa e a conferência baterem).</p></div>`;
    else body = `<form id="pw" class="card card-pad stack" style="max-width:460px">
      <p><b>${esc(S.me?.name)}</b><br><span class="small muted">${esc(S.user?.email || '')}</span></p>
      <label class="field"><span>Senha atual</span><input type="password" name="old" autocomplete="current-password"></label>
      <label class="field"><span>Nova senha</span><input type="password" name="n1" autocomplete="new-password" minlength="6"></label>
      <label class="field"><span>Repita a nova senha</span><input type="password" name="n2" autocomplete="new-password"></label>
      <div><button class="btn btn-primary" type="submit">Trocar senha</button></div></form>`;
    el.innerHTML = `<div class="tabs">${tabs.map(([k, v]) => `<button data-tab="${k}" class="${st.tab === k ? 'on' : ''}">${v}</button>`).join('')}</div>${body}`;
    el.querySelectorAll('[data-tab]').forEach((b) => b.onclick = () => { st.tab = b.dataset.tab; app.refresh(); });
    bindPlano(el);
    const fp = el.querySelector('#cfg-pay');
    if (fp) fp.onsubmit = (e) => { e.preventDefault(); busy(fp.querySelector('[type=submit]'), async () => {
      const d = formData(fp); const payFees = {};
      for (const k of ['pix', 'debito', 'credito', 'creditoParc', 'dinheiro', 'outro']) payFees[k] = Math.min(30, Math.max(0, parseMoney(d[k])));
      try { await S.db.set('settings', 'salon', { payFees, commissionBase: d.commissionBase, discountNeedsAdmin: !!d.discountNeedsAdmin }, { merge: true }); toast('Pagamentos salvos.'); } catch (err) { toast(friendlyError(err), 'err'); }
    }); };
    el.querySelectorAll('[data-lk]').forEach((b) => b.onclick = () => openListManager(b.dataset.lk));
    const f = el.querySelector('#cfg');
    if (f) {
      if (f.phone) maskPhoneInput(f.phone);
      f.onsubmit = (e) => { e.preventDefault(); busy(f.querySelector('[type=submit]'), async () => {
        const d = formData(f);
        if ('phone' in d) d.phone = phoneKey(d.phone);
        ['bookingStep', 'minAdvanceMin', 'maxDaysAhead', 'cancelMinHours'].forEach((k) => { if (k in d) d[k] = Number(d[k]) || 0; });
        try { await S.db.set('settings', 'salon', d, { merge: true }); toast('Configurações salvas.'); } catch (err) { toast(friendlyError(err), 'err'); }
      }); };
    }
    el.querySelector('#cp-link')?.addEventListener('click', () => copyText(app.bookingUrl(), 'Link copiado!'));
    bindDeposit(el); bindQuestions(el, app);
    el.querySelector('#cd-add')?.addEventListener('click', async () => {
      const d = el.querySelector('#cd-new').value; if (!d) return;
      const list = [...new Set([...(S.salon.closedDates || []).filter((x) => x >= today()), d])].sort();
      try { await S.db.set('settings', 'salon', { closedDates: list }, { merge: true }); toast('Fechamento adicionado.'); } catch (e) { toast(friendlyError(e), 'err'); }
    });
    el.querySelectorAll('[data-rm]').forEach((b) => b.onclick = async () => {
      try { await S.db.set('settings', 'salon', { closedDates: (S.salon.closedDates || []).filter((x) => x !== b.dataset.rm && x >= today()) }, { merge: true }); } catch (e) { toast(friendlyError(e), 'err'); }
    });
    el.querySelector('#bk-down')?.addEventListener('click', (e) => busy(e.currentTarget, async () => {
      try {
        const out = { app: 'july-zanin', version: 1, exportedAt: new Date().toISOString(), data: {} };
        for (const c of BACKUP_COLS) out.data[c] = await S.db.list(c, {}).catch(() => []);
        downloadFile(`backup-${(S.salon.name || 'salao').toLowerCase().replace(/\W+/g, '-')}-${today()}.json`, JSON.stringify(out, null, 1));
        await S.db.set('settings', 'salon', { lastBackupAt: Date.now() }, { merge: true });
        toast('Backup baixado.');
      } catch (err) { toast(friendlyError(err), 'err'); }
    }));
    el.querySelector('#bk-up')?.addEventListener('change', async (e) => {
      const file = e.target.files[0]; e.target.value = '';
      if (!file) return;
      let json; try { json = JSON.parse(await file.text()); } catch { return toast('Arquivo inválido.', 'err'); }
      if (json.app !== 'july-zanin' || !json.data) return toast('Este arquivo não é um backup deste sistema.', 'err');
      const n = Object.values(json.data).reduce((s, a) => s + a.length, 0);
      if (!(await confirmDialog({ title: 'Restaurar backup', text: `Gravar ${n} registros de ${new Date(json.exportedAt).toLocaleString('pt-BR')} por cima dos dados atuais?`, ok: 'Restaurar', danger: true }))) return;
      try {
        const ops = [];
        for (const [c, arr] of Object.entries(json.data)) if (BACKUP_COLS.includes(c)) for (const d of arr) { const { id, ...rest } = d; ops.push({ op: 'set', path: c, id, data: rest }); }
        await S.db.batch(ops); toast('Backup restaurado.');
      } catch (err) { toast(friendlyError(err), 'err'); }
    });
    const pw = el.querySelector('#pw');
    if (pw) pw.onsubmit = (e) => { e.preventDefault(); busy(pw.querySelector('[type=submit]'), async () => {
      const d = formData(pw);
      if (d.n1.length < 6) return toast('A nova senha precisa de 6+ caracteres.', 'err');
      if (d.n1 !== d.n2) return toast('As senhas não conferem.', 'err');
      try { await S.auth.changePassword(d.old, d.n1); toast('Senha alterada.'); pw.reset(); } catch (err) { toast(friendlyError(err), 'err'); }
    }); };
  },
};
export { modal };

function bindDeposit(el) {
  const f = el.querySelector('#cfg-dep');
  if (!f) return;
  const drawQr = () => {
    const box = el.querySelector('#dep-qr'); if (!box) return;
    try { box.innerHTML = f.pixKey.value.trim() ? qrSvg(pixPayload({ key: f.pixKey.value, name: f.pixName.value || S.salon.name, city: f.pixCity.value || 'Brasil', amount: 1, txid: 'TESTE' }), { size: 140 }) : ''; }
    catch { box.innerHTML = ''; }
  };
  f.mode.onchange = () => { el.querySelector('#dep-manual').classList.toggle('hidden', f.mode.value !== 'manual'); el.querySelector('#dep-mp').classList.toggle('hidden', f.mode.value !== 'mercadopago'); };
  f.pixKey.oninput = drawQr; f.pixName.oninput = drawQr; f.pixCity.oninput = drawQr; drawQr();
  f.onsubmit = (e) => { e.preventDefault(); busy(f.querySelector('[type=submit]'), async () => {
    const d = formData(f);
    if (d.mode === 'manual' && !normalizePixKey(d.pixKey)) return toast('Informe a chave Pix.', 'err');
    const deposit = { mode: d.mode, type: d.type, value: Math.max(0, Number(d.value) || 0), minPrice: Math.max(0, Number(d.minPrice) || 0), holdMinutes: Math.max(d.mode === 'mercadopago' ? 30 : 10, Number(d.holdMinutes) || 30), pixKey: d.pixKey.trim(), pixName: d.pixName.trim(), pixCity: d.pixCity.trim(), policy: d.policy.trim() };
    if (deposit.type === 'percent' && deposit.value > 100) return toast('A porcentagem vai até 100%.', 'err');
    try { await S.db.set('settings', 'salon', { deposit }, { merge: true }); toast('Sinal configurado.'); } catch (err) { toast(friendlyError(err), 'err'); }
  }); };
}

function bindQuestions(el, app) {
  const box = el.querySelector('#qs'); if (!box) return;
  const sync = () => box.querySelectorAll('.q-row').forEach((r) => { const q = st.qs?.[r.dataset.i]; if (!q) return; q.q = r.querySelector('[data-f=q]').value; q.type = r.querySelector('[data-f=type]').value; q.detail = r.querySelector('[data-f=detail]').checked; });
  box.querySelectorAll('[data-del]').forEach((b) => b.onclick = () => { sync(); st.qs.splice(Number(b.dataset.del), 1); app.refresh(); });
  box.querySelectorAll('[data-up]').forEach((b) => b.onclick = () => { sync(); const i = Number(b.dataset.up); [st.qs[i - 1], st.qs[i]] = [st.qs[i], st.qs[i - 1]]; app.refresh(); });
  el.querySelector('#q-add').onclick = () => { sync(); st.qs.push({ id: 'q' + Date.now().toString(36), q: '', type: 'yesno', detail: true }); app.refresh(); };
  el.querySelector('#q-reset').onclick = () => { st.qs = JSON.parse(JSON.stringify(DEFAULT_SALON.anamnesis)); app.refresh(); };
  el.querySelector('#cp-ficha').onclick = () => copyText(app.bookingUrl().split('#')[0] + '#ficha', 'Link da ficha copiado!');
  el.querySelector('#q-save').onclick = (e) => busy(e.currentTarget, async () => {
    sync();
    if (!st.qs) return;
    const qs = st.qs.filter((q) => q.q.trim()).map((q) => ({ id: q.id, q: q.q.trim().slice(0, 200), type: q.type, ...(q.type === 'yesno' && q.detail ? { detail: true } : {}) }));
    try { await S.db.set('settings', 'salon', { anamnesis: qs }, { merge: true }); st.qs = null; toast('Perguntas salvas.'); } catch (err) { toast(friendlyError(err), 'err'); }
  });
}

// ---------------------------------------------------------------------------
// Plano contratado: o que está incluído (e, na demonstração, trocar de plano para ver a diferença)
function planoTab() {
  const groups = {};
  Object.entries(MODULES).forEach(([k, m]) => { (groups[m.group] ||= []).push([k, m]); });
  const cur = S.plan;
  return `<div class="plan-wrap">
    <div class="card card-pad plan-cur">${icon('crown', 28)}<div><div class="small muted">Seu plano</div><h2>${esc(cur.label)}</h2><p class="small muted">${esc(cur.desc)} ${cur.maxPros < 900 ? `Até ${cur.maxPros} ${cur.maxPros === 1 ? 'profissional' : 'profissionais'} na agenda.` : 'Profissionais ilimitadas.'}</p></div></div>
    ${S.demo ? `<div class="card card-pad mt"><b>Demonstração: veja o sistema em cada plano</b><p class="small muted mt-s">Troque o plano para ver o que aparece para cada tipo de cliente. Isso só muda nesta demonstração.</p><div class="seg mt-s" id="pl-demo">${PLAN_ORDER.map((k) => `<button type="button" data-plan="${k}" class="${cur.id === k ? 'on' : ''}">${esc(PLANS[k].label)}</button>`).join('')}</div></div>` : ''}
    <div class="plan-grid mt">${PLAN_ORDER.map((k) => { const p = PLANS[k]; return `<div class="card plan-card ${cur.id === k ? 'on' : ''}"><div class="card-h"><h3>${esc(p.label)}</h3>${cur.id === k ? '<span class="badge pink">atual</span>' : ''}</div><div class="card-b"><p class="small muted">${esc(p.desc)}</p>
      ${Object.entries(groups).map(([g, list]) => `<div class="plan-g">${esc(g)}</div>${list.map(([mk, m]) => `<div class="plan-f ${p.modules.includes(mk) && !m.soon ? 'yes' : 'no'}">${icon(p.modules.includes(mk) && !m.soon ? 'check' : 'x', 14)} ${esc(m.label)}</div>`).join('')}`).join('')}
      <div class="plan-f yes">${icon('team', 14)} ${p.maxPros >= 900 ? 'Equipe ilimitada' : `Até ${p.maxPros} ${p.maxPros === 1 ? 'profissional' : 'profissionais'}`}</div>
    </div></div>`; }).join('')}</div>
    <p class="small muted mt">Para mudar de plano, fale com o suporte.</p></div>`;
}
export function bindPlano(el) {
  el.querySelectorAll('[data-plan]').forEach((b) => b.onclick = async () => { await S.db.set('settings', 'plan', { plan: b.dataset.plan, updatedAt: Date.now() }); toast(`Demonstração no plano ${PLANS[b.dataset.plan].label}.`); });
}

