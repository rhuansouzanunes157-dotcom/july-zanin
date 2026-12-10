import { LIST_KINDS, listOf, tagBadge, openListManager } from '../lists.js';
import { S } from '../app.js';
import { firstName, esc, today, fmtDate, phoneFmt, phoneKey, maskPhoneInput, downloadFile, sortBy, parseMoney } from '../util.js';
import { icon, toast, busy, confirmDialog, formData, modal, copyText } from '../ui.js';
import { friendlyError } from '../data.js';
import { pixPayload, normalizePixKey } from '../pix.js';
import { qrSvg } from '../qr.js';
import { DEFAULT_SALON } from '../defaults.js';
import { MODULES, PLANS, PLAN_ORDER } from '../plans.js';
import { loyCfg, giftCfg } from '../loyalty.js';
import { galleryOn, openGallery } from '../gallery.js';
import { gcalOn, openGcal } from '../gcal.js';
import { pushOn, pushState, enablePush, disablePush, testPush, PUSH_EVENTS, myPushEvents, savePushEvents } from '../push.js';

const st = { tab: 'salao' };
const BACKUP_COLS = ['settings', 'professionals', 'staffPrivate', 'services', 'lists', 'clients', 'appointments', 'blocks', 'products', 'stockLog', 'packages', 'finance', 'bills', 'sales', 'cash', 'cashDays', 'cashMoves', 'payouts', 'closings', 'reviews', 'waitlist', 'intake', 'users', 'loyalty', 'giftCards', 'giftUses', 'goals', 'blockedPhones', 'gallery', 'gcalLinks'];

export default {
  id: 'config', title: 'Configurações', icon: 'settings',
  render(el, app, ctx = {}) {
    if (ctx.params?.tab) { st.tab = ctx.params.tab; history.replaceState(null, '', '#/config'); }
    const admin = app.can('settings');
    const tabs = [...(admin ? [['salao', 'Salão'], ['online', 'Agendamento online'], ...(app.has('pix') ? [['sinal', 'Sinal via Pix']] : []), ['pagamentos', 'Pagamentos e taxas'], ...(app.has('fidelidade') || app.has('vales') ? [['fidelidade', 'Fidelidade e vales']] : []), ['listas', 'Listas e etiquetas'], ['ficha', 'Ficha de anamnese'], ['feriados', 'Feriados e fechamentos'], ...(app.has('unidades') ? [['unidades', 'Unidades']] : []), ['backup', 'Backup']] : []), ['conta', 'Minha conta'], ...(admin ? [['plano', `${icon('crown', 15)} Plano`]] : [])];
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
        <label class="field"><span>Sugerir bloqueio depois de quantas faltas <i class="muted">(0 = nunca)</i></span><input type="number" min="0" max="20" name="blockAfterNoShows" value="${s.blockAfterNoShows ?? 3}"></label>
      </div>
      <label class="field"><span>Aviso na confirmação (regras do salão)</span><textarea name="bookingNotice" rows="3">${esc(s.bookingNotice || '')}</textarea></label>
      <div><button class="btn btn-primary" type="submit">Salvar</button></div></form>${linksCard(app)}`;
    else if (st.tab === 'feriados') {
      const list = sortBy((s.closedDates || []).filter((d) => d >= today()).map((d) => ({ d })), 'd');
      body = `<div class="card card-pad stack" style="max-width:560px">
        <p class="small muted">Dias em que o salão inteiro fica fechado (feriados, férias coletivas). Para folga de uma profissional só, use Equipe → Horários.</p>
        <div class="row"><input type="date" id="cd-new" value="${today()}" style="width:auto"><button class="btn btn-primary btn-sm" id="cd-add">Adicionar</button></div>
        ${list.length ? list.map(({ d }) => `<div class="row between card" style="padding:8px 12px"><span>${fmtDate(d, { long: true })}</span><button class="icon-btn sm" data-rm="${d}">${icon('trash', 15)}</button></div>`).join('') : '<p class="small muted">Nenhum fechamento futuro.</p>'}
      </div>`;
    } else if (st.tab === 'backup') body = `${app.has('backup') ? `<div class="card card-pad stack mb" style="max-width:640px" id="bk-auto"><h3 class="row" style="gap:8px;margin:0">${icon('shield', 18)} Backup automático diário</h3><div id="bk-auto-b"><div class="spinner sm"></div></div></div>` : ''}<div class="card card-pad stack" style="max-width:640px"><h3 class="row" style="gap:8px;margin:0">${icon('download', 18)} Cópia no seu aparelho</h3>
      <p>Baixe uma cópia de segurança de todos os dados do salão (arquivo .json). O Firebase já guarda tudo na nuvem, mas é bom ter uma cópia sua uma vez por mês.</p>
      <div class="row wrap"><button class="btn btn-primary" id="bk-down">${icon('download', 16)} Baixar backup</button>
      <label class="btn btn-ghost">${icon('upload', 16)} Restaurar backup<input type="file" accept=".json" id="bk-up" class="sr"></label></div>
      <p class="small muted">Restaurar grava os dados do arquivo por cima dos atuais (mesmos IDs). Use só se algo der errado.</p>
      ${s.lastBackupAt ? `<p class="small muted">Último backup: ${new Date(s.lastBackupAt).toLocaleString('pt-BR')}</p>` : ''}
    </div>`;
    else if (st.tab === 'plano') body = planoTab();
    else if (st.tab === 'fidelidade') body = loyaltyTab(app);
    else if (st.tab === 'unidades') body = unitsTab();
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
      <div><button class="btn btn-primary" type="submit">Trocar senha</button></div></form>${accountExtras(app)}`;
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
        ['bookingStep', 'minAdvanceMin', 'maxDaysAhead', 'cancelMinHours', 'blockAfterNoShows'].forEach((k) => { if (k in d) d[k] = Number(d[k]) || 0; });
        try { await S.db.set('settings', 'salon', d, { merge: true }); toast('Configurações salvas.'); } catch (err) { toast(friendlyError(err), 'err'); }
      }); };
    }
    el.querySelector('#cp-link')?.addEventListener('click', () => copyText(app.bookingUrl(), 'Link copiado!'));
    bindDeposit(el); bindQuestions(el, app); bindLoyalty(el); bindAccount(el, app); bindLinks(el, app); bindAutoBackup(el); bindUnits(el, app);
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


function loyaltyTab(app) {
  const l = loyCfg(), g = giftCfg();
  return `<form id="cfg-loy" class="stack" style="max-width:720px">
    ${app.has('fidelidade') ? `<div class="card card-pad stack">
      <h3 class="row" style="gap:8px;margin:0">${icon('gift', 18)} Cashback (fidelidade)</h3>
      <p class="small muted">A cliente ganha uma porcentagem do que pagou no serviço e usa como desconto na próxima visita. O saldo aparece na ficha, no "Finalizar e receber" e vai no recibo do WhatsApp.</p>
      <label class="switch"><input type="checkbox" name="lOn" ${l.on ? 'checked' : ''}> Cashback ligado</label>
      <div class="grid3">
        <label class="field"><span>Ela ganha (% do serviço)</span><input type="number" name="lPct" min="1" max="50" step="0.5" value="${l.pct}"></label>
        <label class="field"><span>Saldo vale por (dias)</span><input type="number" name="lDays" min="7" max="730" value="${l.days}"></label>
        <label class="field"><span>Pode pagar até (% da conta)</span><input type="number" name="lMax" min="5" max="100" value="${l.maxPct}"></label>
      </div>
      <label class="switch"><input type="checkbox" name="lProd" ${l.products ? 'checked' : ''}> Produtos comprados também dão cashback</label>
      <p class="tiny muted">Exemplo: serviço de R$ 100 com ${l.pct}% = ${'R$ ' + (100 * l.pct / 100).toFixed(2).replace('.', ',')} para usar em até ${l.days} dias. Pacotes e cortesias não dão cashback.</p>
    </div>` : ''}
    ${app.has('vales') ? `<div class="card card-pad stack">
      <h3 class="row" style="gap:8px;margin:0">${icon('gift', 18)} Vale-presente</h3>
      <p class="small muted">Vale digital com código. Pode ser vendido no balcão (tela Vales) e pelo link de agendamento, com Pix. Pelo link, o vale só vale depois que você confirma o pagamento.</p>
      <label class="switch"><input type="checkbox" name="gOn" ${g.on ? 'checked' : ''}> Vale-presente ligado</label>
      <label class="switch"><input type="checkbox" name="gOnline" ${g.online ? 'checked' : ''}> Vender também pelo link de agendamento</label>
      <label class="field"><span>Valores prontos (R$, separados por vírgula)</span><input name="gValues" value="${esc((g.values || []).join(', '))}" inputmode="decimal"></label>
      <div class="grid3">
        <label class="switch" style="align-self:end"><input type="checkbox" name="gCustom" ${g.custom ? 'checked' : ''}> Aceitar outro valor</label>
        <label class="field"><span>Mínimo (R$)</span><input type="number" name="gMin" min="10" value="${g.min}"></label>
        <label class="field"><span>Máximo (R$)</span><input type="number" name="gMax" min="10" value="${g.max}"></label>
      </div>
      <label class="field"><span>Validade do vale (dias)</span><input type="number" name="gDays" min="30" max="730" value="${g.days}"></label>
      ${!S.salon.deposit?.pixKey ? `<div class="alert warn small">${icon('alert', 15)} Para vender pelo link, cadastre a chave Pix em "Sinal via Pix".</div>` : ''}
    </div>` : ''}
    <div><button class="btn btn-primary" type="submit">Salvar</button></div>
  </form>`;
}
function bindLoyalty(el) {
  const f = el.querySelector('#cfg-loy'); if (!f) return;
  f.onsubmit = (e) => { e.preventDefault(); busy(f.querySelector('[type=submit]'), async () => {
    const d = formData(f); const out = {};
    if (f.lPct) out.loyalty = { on: !!d.lOn, pct: Math.min(50, Math.max(0.5, Number(d.lPct) || 5)), days: Math.min(730, Math.max(7, Number(d.lDays) || 90)), maxPct: Math.min(100, Math.max(5, Number(d.lMax) || 100)), products: !!d.lProd };
    if (f.gDays) {
      const values = [...new Set(String(d.gValues).split(/[;,\s]+/).map((x) => Math.round(parseMoney(x))).filter((x) => x >= 10))].sort((a, b) => a - b).slice(0, 8);
      const min = Math.max(10, Number(d.gMin) || 30), max = Math.max(min, Number(d.gMax) || 1000);
      if (!values.length && !d.gCustom) return toast('Informe pelo menos um valor do vale.', 'err');
      out.gift = { on: !!d.gOn, online: !!d.gOnline, values: values.filter((v) => v >= min && v <= max), custom: !!d.gCustom, min, max, days: Math.min(730, Math.max(30, Number(d.gDays) || 180)) };
    }
    try { await S.db.set('settings', 'salon', out, { merge: true }); toast('Fidelidade e vales salvos.'); } catch (err) { toast(friendlyError(err), 'err'); }
  }); };
}

// "Minha conta": extras de cada pessoa (galeria, notificações, Google Agenda)
function accountExtras(app) {
  const out = [];
  if (galleryOn() && S.myPro) out.push(`<div class="card card-pad stack acc-card" id="acc-gal"><div class="row between wrap"><div><b>${icon('image', 17)} Meus trabalhos</b><div class="small muted">Fotos que aparecem para as clientes no agendamento online.</div></div><button class="btn btn-soft btn-sm" id="acc-gal-b">Abrir galeria</button></div></div>`);
  if (gcalOn() && S.myPro) out.push(`<div class="card card-pad stack acc-card" id="acc-gcal"><div class="row between wrap"><div><b>${icon('calendar', 17)} Google Agenda</b><div class="small muted">Seus atendimentos aparecem sozinhos no Google Agenda do celular.</div></div><button class="btn btn-soft btn-sm" id="acc-gcal-b">Configurar</button></div></div>`);
  if (pushOn()) out.push(`<div class="card card-pad stack acc-card" id="acc-push"><div><b>${icon('bell', 17)} Notificações neste aparelho</b><div class="small muted">Avisos na tela do celular ou do computador, mesmo com o app fechado.</div></div><div id="push-box"><div class="spinner sm"></div></div></div>`);
  return out.length ? `<div class="stack mt" style="max-width:640px">${out.join('')}</div>` : '';
}
function bindAccount(el, app) {
  el.querySelector('#acc-gal-b')?.addEventListener('click', () => openGallery(S.myPro));
  el.querySelector('#acc-gcal-b')?.addEventListener('click', () => openGcal(S.myPro));
  const box = el.querySelector('#push-box'); if (!box) return;
  const draw = async () => {
    const st = await pushState();
    const evs = st === 'on' || S.demo ? await myPushEvents() : null;
    const on = st === 'on' || (S.demo && evs);
    const msg = { 'ios-install': 'No iPhone, primeiro instale o app: no Safari toque em Compartilhar → "Adicionar à Tela de Início". Depois abra pelo ícone e volte aqui.', unsupported: 'Este navegador não recebe notificações. Use o Chrome (Android/computador) ou o app instalado no iPhone.', blocked: 'As notificações estão bloqueadas para este site. Libere nas configurações do navegador (cadeado ao lado do endereço).' }[st];
    box.innerHTML = msg && !S.demo ? `<div class="alert warn small">${icon('info', 15)}<div>${msg}</div></div>`
      : `<label class="switch"><input type="checkbox" id="push-on" ${on ? 'checked' : ''}> Receber notificações aqui</label>
        ${on ? `<div class="stack" style="gap:6px;padding-left:4px">${PUSH_EVENTS.filter(([k]) => k !== 'proof' || app.can('finance')).map(([k, l]) => `<label class="check small"><input type="checkbox" data-ev="${k}" ${evs?.[k] !== false ? 'checked' : ''}> ${l}</label>`).join('')}</div>
        <div><button class="btn btn-ghost btn-sm" id="push-test">${icon('bell', 14)} Enviar um teste</button></div>` : ''}`;
    box.querySelector('#push-on')?.addEventListener('change', async (e) => {
      e.target.disabled = true;
      try { const err = e.target.checked ? await enablePush() : (await disablePush(), null); if (err) toast(err, 'err', 6000); else toast(e.target.checked ? 'Notificações ligadas neste aparelho.' : 'Notificações desligadas.'); } catch (err) { toast(friendlyError(err), 'err'); }
      draw();
    });
    box.querySelectorAll('[data-ev]').forEach((c) => c.onchange = async () => { const ev = {}; box.querySelectorAll('[data-ev]').forEach((x) => { ev[x.dataset.ev] = x.checked; }); await savePushEvents(ev).catch((err) => toast(friendlyError(err), 'err')); });
    box.querySelector('#push-test')?.addEventListener('click', async () => { try { await testPush(); toast(S.demo ? 'Teste mostrado.' : 'Teste enviado. Chega em alguns segundos.'); } catch (err) { toast(friendlyError(err), 'err'); } });
  };
  draw();
}

// Links prontos para Instagram, WhatsApp e cartão (com QR para imprimir)
const withQ = (url, q) => url + (url.includes('?') ? '&' : '?') + q;
function linksCard(app) {
  const base = app.bookingUrl();
  const pros = app.activePros().filter((p) => p.bookable !== false);
  const svcs = sortBy(S.services.filter((x) => x.active !== false && x.online !== false), 'name');
  const row = (label, url, id) => `<div class="lnk-row"><div class="grow"><b>${esc(label)}</b><div class="tiny muted ellipsis">${esc(url)}</div></div><button type="button" class="btn btn-soft btn-sm" data-copy="${esc(url)}">${icon('copy', 14)} Copiar</button>${id ? '' : ''}</div>`;
  return `<div class="card card-pad stack mt" style="max-width:720px" id="cfg-links">
    <h3 class="row" style="gap:8px;margin:0">${icon('instagram', 18)} Links prontos para Instagram e WhatsApp</h3>
    <p class="small muted">Cole na bio do Instagram, nos Stories (figurinha "Link") ou mande no WhatsApp. O link da profissional já abre com ela escolhida; o do serviço já abre com o serviço marcado.</p>
    ${row('Agendar (link principal, para a bio)', base)}
    ${pros.map((p) => row(`Agendar com ${firstName(p.name)}`, withQ(base, `p=${p.id}`))).join('')}
    <div class="lnk-row"><label class="field grow" style="margin:0"><span>Link de um serviço</span><select id="lnk-svc">${svcs.map((x) => `<option value="${x.id}">${esc(x.name)}</option>`).join('')}</select></label><button type="button" class="btn btn-soft btn-sm" id="lnk-svc-c" style="align-self:end">${icon('copy', 14)} Copiar</button></div>
    ${app.has('vales') && S.salon.gift?.on ? row('Vale-presente', `${base}#vale`) : ''}
    <div class="lnk-qr"><div id="lnk-qr"></div><div class="stack" style="gap:6px"><b>QR code do agendamento</b><span class="small muted">Para imprimir no balcão, no espelho ou no cartão de visita.</span><button type="button" class="btn btn-ghost btn-sm" id="lnk-qr-d">${icon('download', 14)} Baixar QR</button></div></div>
    <details class="small"><summary>Como colocar no Instagram</summary><ol class="mt-s" style="padding-left:18px;line-height:1.6">
      <li>No Instagram, toque em <b>Editar perfil</b> → <b>Links</b> → <b>Adicionar link externo</b>.</li>
      <li>Cole o link principal e escreva o título "Agende seu horário".</li>
      <li>Nos Stories, use a figurinha <b>Link</b> com o link da profissional ou do serviço da promoção.</li>
      <li>O botão "Reservar" do perfil só aceita parceiros da Meta. O link na bio funciona igual e é grátis.</li></ol></details>
  </div>`;
}
function bindLinks(el, app) {
  const box = el.querySelector('#cfg-links'); if (!box) return;
  box.querySelectorAll('[data-copy]').forEach((b) => b.onclick = () => copyText(b.dataset.copy, 'Link copiado!'));
  box.querySelector('#lnk-svc-c')?.addEventListener('click', () => copyText(withQ(app.bookingUrl(), `s=${box.querySelector('#lnk-svc').value}`), 'Link do serviço copiado!'));
  const svg = qrSvg(app.bookingUrl(), { size: 132 });
  box.querySelector('#lnk-qr').innerHTML = svg;
  box.querySelector('#lnk-qr-d').onclick = () => downloadFile('qr-agendamento.svg', qrSvg(app.bookingUrl(), { size: 800 }), 'image/svg+xml');
}

// Backup automático feito pelo robô na VPS (30 dias), com restauração por data
const fmtBytes = (n) => (n > 1048576 ? `${(n / 1048576).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const bkLabel = (d) => d.startsWith('antes-de-restaurar') ? `Antes da restauração de ${d.slice(19, 29).split('-').reverse().join('/')} ${d.slice(30, 32)}:${d.slice(32, 34)}` : fmtDate(d, { long: true });
let bkStop = null;
function bindAutoBackup(el) {
  bkStop?.(); bkStop = null;
  const box = el.querySelector('#bk-auto-b'); if (!box) return;
  const admin = S.me?.role === 'admin';
  bkStop = S.db.watchDoc('settings', 'backup', (b) => {
    if (!document.body.contains(box)) { bkStop?.(); bkStop = null; return; }
    const list = b?.list || [];
    const last = b?.last;
    const stale = !last || Date.now() - (last.at || 0) > 36 * 3600000;
    box.innerHTML = `<p class="small muted">Todo dia, de madrugada, o robô do salão guarda uma cópia completa de tudo (agenda, clientes, fotos, financeiro) no servidor e mantém os últimos ${b?.keepDays || 30} dias. Se algo for apagado sem querer, dá para voltar ao dia que você escolher.</p>
      ${!b ? `<div class="alert warn small">${icon('info', 15)}<div>O robô ainda não fez nenhum backup. Ele começa sozinho na primeira madrugada depois de ligado.</div></div>`
        : `<div class="alert ${b.error ? 'err' : stale ? 'warn' : 'ok'} small">${icon(b.error ? 'alert' : 'check', 15)}<div>${b.error ? `Último backup falhou: ${esc(b.error.message)}` : last ? `Último backup: <b>${fmtDate(last.date, { long: true })}</b> · ${last.docs} registros · ${fmtBytes(last.bytes)}${stale ? ' · <b>atrasado</b>: confira se o robô está ligado' : ''}` : 'Aguardando o primeiro backup.'}</div></div>`}
      ${b?.restored ? `<p class="tiny muted">Última restauração: ${esc(bkLabel(b.restored.from))} em ${new Date(b.restored.at).toLocaleString('pt-BR')}. A cópia de antes ficou salva na lista.</p>` : ''}
      ${admin ? `<div><button class="btn btn-soft btn-sm" id="bk-now">${icon('shield', 15)} Fazer backup agora</button></div>` : ''}
      ${list.length ? `<details ${list.length <= 3 ? 'open' : ''}><summary class="small"><b>${list.length} cópia(s) guardada(s)</b></summary><div class="bk-list">${list.map((x) => `<div class="row between bk-row"><div><b class="small">${esc(bkLabel(x.date))}</b><div class="tiny muted">${fmtBytes(x.bytes)}</div></div>${admin ? `<button class="btn btn-ghost btn-sm" data-rest="${esc(x.date)}">Restaurar</button>` : ''}</div>`).join('')}</div></details>` : ''}`;
    box.querySelector('#bk-now')?.addEventListener('click', (e) => busy(e.currentTarget, () => backupCmd({ cmd: 'agora' }, 'Backup pedido. Fica pronto em alguns minutos.')));
    box.querySelectorAll('[data-rest]').forEach((btn) => btn.onclick = () => openRestore(btn.dataset.rest));
  }, () => { box.innerHTML = '<p class="small muted">Sem acesso à situação do backup.</p>'; });
}
async function backupCmd(data, msg) {
  try {
    const id = await S.db.add('backupCmds', { ...data, status: 'pendente', by: S.user.uid, createdAt: Date.now() });
    toast(msg, 'info', 5000);
    if (S.demo) setTimeout(() => S.db.set('backupCmds', id, { status: 'ok', demo: true }, { merge: true }).catch(() => {}), 800);
    return id;
  } catch (err) { toast(friendlyError(err), 'err'); }
}
function openRestore(date) {
  const m = modal({
    title: 'Restaurar backup', size: 'sm',
    body: `<div class="stack"><p>Voltar <b>todos os dados</b> do salão para como estavam em <b>${esc(bkLabel(date))}</b>.</p>
      <div class="alert warn small">${icon('alert', 15)}<div>O que foi feito depois disso some (agendamentos, vendas, clientes novas). Antes de restaurar, o robô guarda uma cópia de agora, então dá para desfazer. Senhas de acesso não mudam.</div></div>
      <label class="field"><span>Para confirmar, digite <b>RESTAURAR</b></span><input id="rs-c" autocomplete="off" autocapitalize="characters"></label></div>`,
    footer: `<button class="btn btn-ghost" data-close>Voltar</button><button class="btn btn-danger" id="rs-ok">Restaurar</button>`,
  });
  m.$('#rs-ok').onclick = (e) => busy(e.currentTarget, async () => {
    if (m.$('#rs-c').value.trim().toUpperCase() !== 'RESTAURAR') return toast('Digite RESTAURAR para confirmar.', 'err');
    const id = await backupCmd({ cmd: 'restaurar', date }, S.demo ? 'Na demonstração a restauração é só simulada.' : 'Restauração pedida. O robô avisa aqui quando terminar (alguns minutos).');
    if (id) m.close();
  });
}

// Unidades (filiais)
function unitsTab() {
  const list = S.salon.units || [];
  const n = (u) => S.pros.filter((p) => p.active !== false && p.unitId === u.id).length;
  return `<div class="card card-pad stack" style="max-width:720px" id="un-box">
    <p class="small muted">Para salões com mais de um endereço. Cada profissional fica numa unidade (em Equipe → Editar). Com duas ou mais unidades, a agenda ganha o filtro por unidade e a página de agendamento pergunta onde a cliente quer ser atendida.</p>
    ${list.length ? list.map((u, i) => `<div class="un-row card" data-i="${i}"><div class="grid2"><label class="field"><span>Nome</span><input data-f="name" value="${esc(u.name || '')}" placeholder="Ex.: Centro"></label><label class="field"><span>WhatsApp da unidade</span><input data-f="phone" inputmode="tel" value="${esc(phoneFmt(u.phone || ''))}"></label></div>
      <label class="field"><span>Endereço</span><input data-f="address" value="${esc(u.address || '')}"></label>
      <div class="row between wrap"><label class="switch"><input type="checkbox" data-f="active" ${u.active !== false ? 'checked' : ''}> Ativa</label><span class="small muted">${n(u)} profissional(is)</span><button type="button" class="btn btn-ghost btn-sm" data-unrm="${i}" style="color:var(--err)">${icon('trash', 14)} Remover</button></div></div>`).join('') : '<p class="small muted">Nenhuma unidade cadastrada. Com uma só, nada muda no sistema.</p>'}
    <div class="row wrap"><button type="button" class="btn btn-soft" id="un-add">${icon('plus', 15)} Adicionar unidade</button><button type="button" class="btn btn-primary" id="un-save">Salvar unidades</button></div>
  </div>`;
}
function bindUnits(el, app) {
  const box = el.querySelector('#un-box'); if (!box) return;
  const read = () => [...box.querySelectorAll('.un-row')].map((r, i) => { const old = (S.salon.units || [])[Number(r.dataset.i)] || {}; const v = (f) => r.querySelector(`[data-f=${f}]`); return { id: old.id || `un_${Date.now().toString(36)}${i}`, name: v('name').value.trim(), phone: phoneKey(v('phone').value), address: v('address').value.trim(), active: v('active').checked }; });
  box.querySelectorAll('[data-f=phone]').forEach(maskPhoneInput);
  const save = async (units, msg) => { try { await S.db.set('settings', 'salon', { units }, { merge: true }); toast(msg); } catch (err) { toast(friendlyError(err), 'err'); } };
  box.querySelector('#un-add').onclick = () => save([...read(), { id: `un_${Date.now().toString(36)}`, name: '', phone: '', address: '', active: true }], 'Unidade adicionada. Preencha o nome.');
  box.querySelector('#un-save').onclick = (e) => busy(e.currentTarget, async () => { const u = read(); if (u.some((x) => !x.name)) return toast('Dê um nome para cada unidade.', 'err'); await save(u, 'Unidades salvas.'); });
  box.querySelectorAll('[data-unrm]').forEach((b) => b.onclick = async () => {
    const u = (S.salon.units || [])[Number(b.dataset.unrm)];
    if (u && S.pros.some((p) => p.unitId === u.id && p.active !== false)) return toast('Mude as profissionais desta unidade para outra antes de remover.', 'err', 5000);
    if (!(await confirmDialog({ title: 'Remover unidade', text: `Remover "${esc(u?.name || 'sem nome')}"?`, ok: 'Remover', danger: true }))) return;
    save(read().filter((_, i) => i !== Number(b.dataset.unrm)), 'Unidade removida.');
  });
}
