import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc, deleteDoc, collection, query, where, getDocs, writeBatch } from 'firebase/firestore';
import { readFileSync } from 'node:fs';

const env = await initializeTestEnvironment({ projectId: 'demo-jz', firestore: { rules: readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 8085 } });
await env.clearFirestore();
let pass = 0, fail = 0;
async function t(name, p) { try { await p; pass++; console.log('  ok  ', name); } catch (e) { fail++; console.log('  FAIL', name, '—', e.message.split('\n')[0]); } }

// ----- dados iniciais (ignora regras)
const today = new Date().toISOString().slice(0, 10);
await env.withSecurityRulesDisabled(async (c) => {
  const db = c.firestore();
  await setDoc(doc(db, 'settings/salon'), { name: 'July', publicBookingOn: true });
  await setDoc(doc(db, 'professionals/p_bia'), { name: 'Bia', active: true });
  await setDoc(doc(db, 'professionals/p_ana'), { name: 'Ana', active: true });
  await setDoc(doc(db, 'staffPrivate/p_ana'), { phone: '5511999', commission: 50 });
  await setDoc(doc(db, 'staffPrivate/p_bia'), { phone: '5511888', commission: 40 });
  await setDoc(doc(db, 'services/s1'), { name: 'Corte', price: 120, duration: 60, professionalIds: ['p_bia'], active: true, online: true });
  await setDoc(doc(db, 'users/u_admin'), { role: 'admin', active: true, professionalId: null, name: 'July' });
  await setDoc(doc(db, 'users/u_ana'), { role: 'profissional', active: true, professionalId: 'p_ana', perms: { agendaEdit: true, clients: true } });
  await setDoc(doc(db, 'users/u_rec'), { role: 'recepcao', active: true, professionalId: null, perms: { agendaAll: true, agendaEdit: true, checkout: true, clients: true, whatsapp: true } });
  await setDoc(doc(db, 'users/u_off'), { role: 'admin', active: false });
  await setDoc(doc(db, 'appointments/a_ana'), { professionalId: 'p_ana', date: today, start: '10:00', status: 'agendado', clientName: 'X' });
  await setDoc(doc(db, 'appointments/a_bia'), { professionalId: 'p_bia', date: today, start: '11:00', status: 'agendado', clientName: 'Y' });
  await setDoc(doc(db, 'finance/f1'), { type: 'in', amount: 10, status: 'pendente', apptId: 'a_bia', date: today });
  await setDoc(doc(db, 'finance/f2'), { type: 'in', amount: 10, status: 'pago', apptId: 'a_bia', date: today });
  await setDoc(doc(db, 'clients/c1'), { name: 'Cli', phone: '5511912345678' });
});

const pub = env.unauthenticatedContext().firestore();
const admin = env.authenticatedContext('u_admin').firestore();
const ana = env.authenticatedContext('u_ana').firestore();
const rec = env.authenticatedContext('u_rec').firestore();
const off = env.authenticatedContext('u_off').firestore();
const stranger = env.authenticatedContext('u_x').firestore();

function booking(db, id, { start = '14:00', price = 120, duration = 60, pro = 'p_bia', locks = true, phone = '5511912345678', date = '2027-06-10', end: endIn } = {}) {
  const b = writeBatch(db);
  const end = endIn || String(Number(start.slice(0, 2)) + 1).padStart(2, '0') + start.slice(2);
  b.set(doc(db, 'appointments', id), { clientId: null, clientName: 'Maria Silva', clientPhone: phone, clientBirthday: '', professionalId: pro, professionalName: 'Bia', serviceId: 's1', serviceName: 'Corte', date: date, start, end, duration, price, status: 'confirmado', origin: 'online', notes: '', createdAt: Date.now(), notify: true, reminders: {} });
  if (locks) for (const m of ['00', '15', '30', '45']) { const time = start.slice(0, 3) + m; b.set(doc(db, 'publicSlots', `${pro}_${date}_${time.replace(':', '')}`), { professionalId: pro, date: date, time, apptId: id, kind: 'appt' }); }
  b.set(doc(db, `clientIndex/${phone}/bookings`, id), { apptId: id, date: date, start, end, duration, professionalId: pro, serviceName: 'Corte', professionalName: 'Bia', status: 'confirmado' });
  return b.commit();
}

console.log('Público (página de agendamento)');
await t('lê salão, serviços e profissionais', Promise.all([getDoc(doc(pub, 'settings/salon')), getDocs(collection(pub, 'services')), getDocs(collection(pub, 'professionals'))]).then((r) => r));
await t('NÃO lê clientes', assertFails(getDocs(collection(pub, 'clients'))));
await t('NÃO lê agendamentos', assertFails(getDoc(doc(pub, 'appointments/a_bia'))));
await t('NÃO lê staffPrivate (telefone/comissão)', assertFails(getDoc(doc(pub, 'staffPrivate/p_bia'))));
await t('NÃO lê financeiro', assertFails(getDocs(collection(pub, 'finance'))));
await t('agenda online com travas', assertSucceeds(booking(pub, 'on1')));
await t('NÃO agenda horário já ocupado (mesma trava)', assertFails(booking(pub, 'on2')));
await t('NÃO agenda com preço adulterado', assertFails(booking(pub, 'on3', { start: '16:00', price: 1 })));
await t('NÃO agenda sem travas', assertFails(booking(pub, 'on4', { start: '17:00', locks: false })));
await t('NÃO agenda com profissional que não faz o serviço', assertFails(booking(pub, 'on5', { start: '18:00', pro: 'p_ana' })));
await t('NÃO lista "meus horários" só pelo telefone (C1)', assertFails(getDocs(collection(pub, 'clientIndex/5511912345678/bookings'))));
await t('NÃO muda outros campos do agendamento', assertFails(updateDoc(doc(pub, 'appointments/on1'), { price: 0 })));
await t('cancela o próprio horário e libera travas', assertSucceeds((async () => {
  const b = writeBatch(pub);
  b.update(doc(pub, 'appointments/on1'), { status: 'cancelado', cancelledAt: Date.now(), cancelledBy: 'cliente' });
  b.update(doc(pub, 'clientIndex/5511912345678/bookings/on1'), { status: 'cancelado' });
  for (const m of ['00', '15', '30', '45']) b.delete(doc(pub, 'publicSlots', `p_bia_2027-06-10_14${m}`));
  await b.commit();
})()));
await t('horário liberado pode ser reservado de novo', assertSucceeds(booking(pub, 'on6')));
await t('NÃO apaga trava de horário ativo', assertFails(deleteDoc(doc(pub, 'publicSlots/p_bia_2027-06-10_1400'))));
await t('NÃO cria mensagens de WhatsApp', assertFails(setDoc(doc(pub, 'messages/m1'), { status: 'fila', to: '55', text: 'x' })));

console.log('Primeiro acesso');
await t('estranho NÃO vira admin com dono já existente?', (async () => {
  await env.withSecurityRulesDisabled(async (c) => setDoc(doc(c.firestore(), 'settings/owner'), { uid: 'u_admin' }));
  const b = writeBatch(stranger); b.set(doc(stranger, 'users/u_x'), { role: 'admin', active: true }); await assertFails(b.commit());
})());
await t('usuário desativado NÃO lê nada', assertFails(getDocs(collection(off, 'appointments'))));

console.log('Profissional (Ana)');
await t('vê a própria agenda', assertSucceeds(getDocs(query(collection(ana, 'appointments'), where('professionalId', '==', 'p_ana')))));
await t('NÃO vê a agenda de todas', assertFails(getDocs(query(collection(ana, 'appointments'), where('date', '>=', today)))));
await t('NÃO abre agendamento de outra', assertFails(getDoc(doc(ana, 'appointments/a_bia'))));
await t('vê a própria comissão', assertSucceeds(getDoc(doc(ana, 'staffPrivate/p_ana'))));
await t('NÃO vê comissão das outras', assertFails(getDoc(doc(ana, 'staffPrivate/p_bia'))));
await t('NÃO vê financeiro', assertFails(getDocs(collection(ana, 'finance'))));
await t('cria agendamento para si', assertSucceeds(setDoc(doc(ana, 'appointments/x1'), { professionalId: 'p_ana', date: today, start: '15:00', status: 'agendado' })));
await t('NÃO cria agendamento para outra', assertFails(setDoc(doc(ana, 'appointments/x2'), { professionalId: 'p_bia', date: today, start: '15:00' })));
await t('NÃO se dá permissões', assertFails(updateDoc(doc(ana, 'users/u_ana'), { perms: { finance: true } })));
await t('NÃO altera preços', assertFails(updateDoc(doc(ana, 'services/s1'), { price: 1 })));
await t('lança folga na própria agenda', assertSucceeds(updateDoc(doc(ana, 'professionals/p_ana'), { 'dateHours.2027-06-01': { on: false } })));
await t('NÃO muda o nome/horário de outra', assertFails(updateDoc(doc(ana, 'professionals/p_bia'), { 'dateHours.2027-06-01': { on: false } })));

console.log('Recepção');
await t('vê agenda de todas', assertSucceeds(getDocs(query(collection(rec, 'appointments'), where('date', '>=', today)))));
await t('vê só pendências do financeiro (filtrando)', assertSucceeds(getDocs(query(collection(rec, 'finance'), where('apptId', '==', 'a_bia'), where('status', '==', 'pendente')))));
await t('NÃO vê financeiro completo', assertFails(getDocs(collection(rec, 'finance'))));
await t('lança receita de atendimento', assertSucceeds(setDoc(doc(rec, 'finance/fr1'), { type: 'in', amount: 50, status: 'pago', date: today })));
await t('NÃO lança despesa', assertFails(setDoc(doc(rec, 'finance/fr2'), { type: 'out', amount: 50, status: 'pago', date: today })));
await t('coloca mensagem na fila', assertSucceeds(setDoc(doc(rec, 'messages/mr1'), { status: 'fila', to: '5511', text: 'oi' })));
await t('NÃO marca mensagem como enviada', assertFails(updateDoc(doc(rec, 'messages/mr1'), { status: 'enviado' })));
await t('NÃO lê usuários', assertFails(getDocs(collection(rec, 'users'))));
await t('NÃO cria usuário', assertFails(setDoc(doc(rec, 'users/u_new'), { role: 'admin', active: true })));

console.log('Administradora');
await t('lê tudo (financeiro, usuários)', assertSucceeds(Promise.all([getDocs(collection(admin, 'finance')), getDocs(collection(admin, 'users'))])));
await t('cria login de funcionária', assertSucceeds(setDoc(doc(admin, 'users/u_new2'), { role: 'profissional', active: true, perms: {} })));
await t('altera configurações', assertSucceeds(setDoc(doc(admin, 'settings/salon'), { name: 'July Zanin' }, { merge: true })));
await t('NÃO escreve status do WhatsApp (só o robô)', assertFails(setDoc(doc(admin, 'settings/waStatus'), { state: 'open' })));
await t('envia comando ao robô', assertSucceeds(setDoc(doc(admin, 'waCommands/c1'), { cmd: 'connect', status: 'pendente' })));

// ===================== Versão 2 =====================
console.log('V2: sinal via Pix');
await env.withSecurityRulesDisabled(async (c) => {
  const db = c.firestore();
  await setDoc(doc(db, 'services/s4'), { name: 'Mechas', price: 450, duration: 60, professionalIds: ['p_bia'], active: true, online: true });
  await setDoc(doc(db, 'services/s5'), { name: 'Mechas isentas', price: 450, duration: 60, professionalIds: ['p_bia'], active: true, online: true, depositExempt: true });
  await setDoc(doc(db, 'settings/salon'), { deposit: { mode: 'manual', type: 'percent', value: 30, minPrice: 150, holdMinutes: 30, pixKey: '11999998888' } }, { merge: true });
});
function depBooking(db, id, { start = '08:00', svc = 's4', status = 'aguardando_sinal', deposit, phone = '5511912340000', idxStatus } = {}) {
  const b = writeBatch(db);
  const end = String(Number(start.slice(0, 2)) + 1).padStart(2, '0') + start.slice(2);
  const a = { clientId: null, clientName: 'Maria Sinal', clientPhone: phone, clientBirthday: '', professionalId: 'p_bia', professionalName: 'Bia', serviceId: svc, serviceName: 'Mechas', date: '2027-07-10', start, end, duration: 60, price: 450, status, origin: 'online', notes: '', createdAt: Date.now(), notify: true, reminders: {} };
  if (deposit !== null) a.deposit = deposit || { amount: 135, status: 'pendente', mode: 'manual', expiresAt: Date.now() + 30 * 60000 };
  b.set(doc(db, 'appointments', id), a);
  for (const m of ['00', '15', '30', '45']) { const time = start.slice(0, 3) + m; b.set(doc(db, 'publicSlots', `p_bia_2027-07-10_${time.replace(':', '')}`), { professionalId: 'p_bia', date: '2027-07-10', time, apptId: id, kind: 'appt' }); }
  b.set(doc(db, `clientIndex/${phone}/bookings`, id), { apptId: id, date: '2027-07-10', start, end, duration: 60, professionalId: 'p_bia', serviceName: 'Mechas', professionalName: 'Bia', status: idxStatus || status, depositAmount: 135, expiresAt: Date.now() + 30 * 60000, depositMode: 'manual' });
  return b.commit();
}
await t('reserva com sinal correto', assertSucceeds(depBooking(pub, 'd1')));
await t('NÃO pula o sinal (status confirmado)', assertFails(depBooking(pub, 'd2', { start: '09:00', status: 'confirmado', deposit: null })));
await t('NÃO paga sinal menor', assertFails(depBooking(pub, 'd3', { start: '10:00', deposit: { amount: 1, status: 'pendente', mode: 'manual', expiresAt: Date.now() + 30 * 60000 } })));
await t('NÃO se marca como pago', assertFails(depBooking(pub, 'd4', { start: '11:00', deposit: { amount: 135, status: 'pago', mode: 'manual', expiresAt: Date.now() + 30 * 60000 } })));
await t('NÃO segura horário por dias', assertFails(depBooking(pub, 'd5', { start: '12:00', deposit: { amount: 135, status: 'pendente', mode: 'manual', expiresAt: Date.now() + 5 * 86400000 } })));
await t('NÃO grava índice com status diferente', assertFails(depBooking(pub, 'd6', { start: '13:00', idxStatus: 'confirmado' })));
await t('serviço isento agenda sem sinal', assertSucceeds(depBooking(pub, 'd7', { start: '14:00', svc: 's5', status: 'confirmado', deposit: null })));
await t('cliente cancela reserva aguardando sinal', assertSucceeds((async () => {
  const b = writeBatch(pub);
  b.update(doc(pub, 'appointments/d1'), { status: 'cancelado', cancelledAt: Date.now(), cancelledBy: 'cliente' });
  b.update(doc(pub, 'clientIndex/5511912340000/bookings/d1'), { status: 'cancelado' });
  for (const m of ['00', '15', '30', '45']) b.delete(doc(pub, 'publicSlots', `p_bia_2027-07-10_08${m}`));
  await b.commit();
})()));
await t('recepção confirma sinal e lança no financeiro', assertSucceeds((async () => {
  const b = writeBatch(rec);
  b.update(doc(rec, 'appointments/d7'), { status: 'confirmado', 'deposit.status': 'pago' });
  b.set(doc(rec, 'finance/fs1'), { type: 'in', category: 'Sinal', amount: 135, status: 'pago', date: today });
  await b.commit();
})()));
await env.withSecurityRulesDisabled(async (c) => { await setDoc(doc(c.firestore(), 'payments/d1'), { qr: '000201...', status: 'pending' }); });
await t('cliente lê o Pix da própria reserva', assertSucceeds(getDoc(doc(pub, 'payments/d1'))));
await t('NÃO lista os Pix de todas', assertFails(getDocs(collection(pub, 'payments'))));
await t('NÃO aprova o próprio Pix', assertFails(setDoc(doc(pub, 'payments/d1'), { status: 'approved' }, { merge: true })));

console.log('V2: lista de espera e ficha online');
const wl = (o = {}) => ({ name: 'Paula Vieira', phone: '5511974441234', serviceId: 's1', serviceName: 'Corte', professionalId: 'any', professionalName: '', dateFrom: '2027-06-01', dateTo: '2027-06-10', period: 'tarde', notes: '', status: 'ativa', origin: 'online', createdAt: Date.now(), ...o });
await t('entra na lista de espera', assertSucceeds(setDoc(doc(pub, 'waitlist/w1'), wl())));
await t('NÃO entra com profissional que não faz o serviço', assertFails(setDoc(doc(pub, 'waitlist/w2'), wl({ professionalId: 'p_ana' }))));
await t('NÃO entra já "agendada"', assertFails(setDoc(doc(pub, 'waitlist/w3'), wl({ status: 'agendada' }))));
await t('NÃO lê a lista de espera', assertFails(getDoc(doc(pub, 'waitlist/w1'))));
await t('profissional vê a lista de espera', assertSucceeds(getDocs(collection(ana, 'waitlist'))));
const intake = (o = {}) => ({ name: 'Yasmin Ferraz', phone: '5511977774567', birthday: '1996-04-12', answers: { alergia: { v: 'nao' } }, consent: true, applied: false, createdAt: Date.now(), ...o });
await t('envia ficha de anamnese', assertSucceeds(setDoc(doc(pub, 'intake/i1'), intake())));
await t('NÃO envia ficha sem consentimento', assertFails(setDoc(doc(pub, 'intake/i2'), intake({ consent: false }))));
await t('NÃO lê fichas de ninguém', assertFails(getDoc(doc(pub, 'intake/i1'))));
await t('recepção lê e anexa a ficha', assertSucceeds(updateDoc(doc(rec, 'intake/i1'), { applied: true })));

console.log('V2: fotos, avaliações e fechamentos');
await t('recepção salva foto na ficha', assertSucceeds(setDoc(doc(rec, 'clients/c1/photos/ph1'), { kind: 'antes', thumb: 'data:' })));
await t('público NÃO vê fotos', assertFails(getDoc(doc(pub, 'clients/c1/photos/ph1'))));
await t('público NÃO vê foto completa', assertFails(getDoc(doc(pub, 'clients/c1/photoData/ph1'))));
await env.withSecurityRulesDisabled(async (c) => {
  await setDoc(doc(c.firestore(), 'reviews/r1'), { score: 2, professionalId: 'p_bia', date: today });
  await setDoc(doc(c.firestore(), 'reviews/r2'), { score: 5, professionalId: 'p_ana', date: today });
  await setDoc(doc(c.firestore(), 'closings/k1'), { professionalId: 'p_ana', net: 100 });
  await setDoc(doc(c.firestore(), 'closings/k2'), { professionalId: 'p_bia', net: 100 });
});
await t('NÃO inventa avaliação', assertFails(setDoc(doc(rec, 'reviews/r9'), { score: 5 })));
await t('recepção marca avaliação como tratada', assertSucceeds(updateDoc(doc(rec, 'reviews/r1'), { handled: true, handledAt: Date.now(), handledBy: 'u_rec' })));
await t('NÃO altera a nota', assertFails(updateDoc(doc(rec, 'reviews/r1'), { score: 5 })));
await t('profissional vê só as próprias avaliações', assertSucceeds(getDocs(query(collection(ana, 'reviews'), where('professionalId', '==', 'p_ana')))));
await t('profissional NÃO vê avaliações das outras', assertFails(getDoc(doc(ana, 'reviews/r1'))));
await t('profissional vê o próprio fechamento', assertSucceeds(getDoc(doc(ana, 'closings/k1'))));
await t('profissional NÃO vê fechamento das outras', assertFails(getDoc(doc(ana, 'closings/k2'))));
await t('recepção NÃO cria fechamento', assertFails(setDoc(doc(rec, 'closings/k3'), { net: 1 })));
await t('admin cria fechamento', assertSucceeds(setDoc(doc(admin, 'closings/k4'), { professionalId: 'p_ana', net: 1 })));

console.log('Concorrência e financeiro (v3)');
{
  // 8 clientes tentando o mesmo horário ao mesmo tempo: o banco aceita exatamente uma
  const res = await Promise.allSettled(Array.from({ length: 8 }, (_, i) => booking(env.unauthenticatedContext().firestore(), `race${i}`, { start: '16:00', phone: `55119000000${i}` })));
  const okN = res.filter((r) => r.status === 'fulfilled').length;
  await t(`8 reservas simultâneas no mesmo horário: só 1 entra (entraram ${okN})`, okN === 1 ? Promise.resolve() : Promise.reject(new Error('entraram ' + okN)));
}
await t('recepção lança receita do atendimento com id fixo', assertSucceeds(setDoc(doc(rec, 'finance/ap_a_bia_svc'), { type: 'in', category: 'Atendimento', amount: 120, status: 'pago', apptId: 'a_bia', date: today })));
await t('NÃO duplica/reescreve o lançamento (segundo aparelho)', assertFails(setDoc(doc(rec, 'finance/ap_a_bia_svc'), { type: 'in', category: 'Atendimento', amount: 999, status: 'pago', apptId: 'a_bia', date: today })));
await t('recepção NÃO lança saída (devolução) sem permissão de financeiro', assertFails(setDoc(doc(rec, 'finance/ap_a_bia_sinaldev'), { type: 'out', category: 'Devolução de sinal', amount: 10, status: 'pago', apptId: 'a_bia', date: today })));
await t('recepção NÃO apaga receita', assertFails(deleteDoc(doc(rec, 'finance/ap_a_bia_svc'))));
await t('admin desfaz finalização (apaga receita)', assertSucceeds(deleteDoc(doc(admin, 'finance/ap_a_bia_svc'))));

console.log('Contas fixas, conversas do WhatsApp e plano (v4)');
await t('admin cria conta fixa', assertSucceeds(setDoc(doc(admin, 'bills/b1'), { type: 'out', description: 'Aluguel', amount: 2800, day: 5, active: true })));
await t('admin cria lançamento da conta fixa com id fixo', assertSucceeds(setDoc(doc(admin, 'finance/bl_b1_203001'), { type: 'out', description: 'Aluguel', amount: 2800, date: '2027-06-05', status: 'pendente', billId: 'b1' })));
await t('recepção NÃO vê contas fixas', assertFails(getDoc(doc(rec, 'bills/b1'))));
await t('profissional NÃO cria conta fixa', assertFails(setDoc(doc(ana, 'bills/b2'), { amount: 1 })));
await t('público NÃO vê contas fixas', assertFails(getDoc(doc(pub, 'bills/b1'))));
await env.withSecurityRulesDisabled(async (c) => { await setDoc(doc(c.firestore(), 'waChats/5511977776666'), { phone: '5511977776666', name: 'Juliana', human: true, humanUntil: Date.now() + 3600000, unread: 2 }); await setDoc(doc(c.firestore(), 'settings/plan'), { plan: 'plus' }); });
await t('recepção (WhatsApp) vê conversas com a equipe', assertSucceeds(getDoc(doc(rec, 'waChats/5511977776666'))));
await t('recepção devolve a conversa ao robô', assertSucceeds(updateDoc(doc(rec, 'waChats/5511977776666'), { human: false, humanUntil: 0, unread: 0, resumedAt: Date.now(), resumedBy: 'u_rec' })));
await t('NÃO altera outros dados da conversa', assertFails(updateDoc(doc(rec, 'waChats/5511977776666'), { name: 'Outra' })));
await t('NÃO cria conversa pelo painel', assertFails(setDoc(doc(admin, 'waChats/5511900000000'), { human: true })));
await t('profissional sem WhatsApp NÃO vê conversas', assertFails(getDoc(doc(ana, 'waChats/5511977776666'))));
await t('público lê o plano (página de agendamento)', assertSucceeds(getDoc(doc(pub, 'settings/plan'))));
await t('nem a dona do salão altera o próprio plano', assertFails(setDoc(doc(admin, 'settings/plan'), { plan: 'plus' })));
await t('público NÃO altera o plano', assertFails(setDoc(doc(pub, 'settings/plan'), { plan: 'plus' })));

console.log('Caixa do dia');
const cid = `${today}_u_rec`;
await t('recepção abre o próprio caixa', assertSucceeds(setDoc(doc(rec, 'cash', cid), { date: today, uid: 'u_rec', name: 'Rec', opening: 50, status: 'aberto', openedAt: Date.now() })));
await t('NÃO abre caixa em nome de outra pessoa', assertFails(setDoc(doc(rec, 'cash', `${today}_u_admin`), { date: today, uid: 'u_admin', opening: 0, status: 'aberto' })));
await t('NÃO abre caixa já conferido', assertFails(setDoc(doc(rec, 'cash', `${today}x_u_rec`), { date: today, uid: 'u_rec', opening: 0, status: 'conferido' })));
await t('registra sangria no próprio caixa', assertSucceeds(setDoc(doc(rec, 'cashMoves/m1'), { cashId: cid, date: today, uid: 'u_rec', by: 'u_rec', kind: 'sangria', amount: 20, reason: 'motoboy', at: Date.now() })));
await t('NÃO registra movimento com valor negativo', assertFails(setDoc(doc(rec, 'cashMoves/m2'), { cashId: cid, date: today, uid: 'u_rec', by: 'u_rec', kind: 'suprimento', amount: -5, reason: 'x', at: Date.now() })));
await t('NÃO apaga a sangria depois', assertFails(deleteDoc(doc(rec, 'cashMoves/m1'))));
await t('fecha o próprio caixa', assertSucceeds(updateDoc(doc(rec, 'cash', cid), { status: 'fechado', counted: { dinheiro: 25 }, diffTotal: -5, note: 'x', closedAt: Date.now() })));
await t('NÃO se dá conferido sozinha', assertFails(updateDoc(doc(rec, 'cash', cid), { status: 'conferido' })));
await t('NÃO altera quem conferiu', assertFails(updateDoc(doc(rec, 'cash', cid), { checkedBy: 'u_rec' })));
await t('NÃO registra movimento com caixa fechado', assertFails(setDoc(doc(rec, 'cashMoves/m3'), { cashId: cid, date: today, uid: 'u_rec', by: 'u_rec', kind: 'entrega', amount: 5, reason: '', at: Date.now() })));
await t('profissional sem receber NÃO vê o caixa da recepção', assertFails(getDoc(doc(ana, 'cash', cid))));
await t('admin confere', assertSucceeds(updateDoc(doc(admin, 'cash', cid), { status: 'conferido', checkedBy: 'u_admin', checkedAt: Date.now() })));
await t('depois de conferido, a recepção NÃO reabre', assertFails(updateDoc(doc(rec, 'cash', cid), { status: 'aberto' })));
await t('recepção lança receita paga', assertSucceeds(setDoc(doc(rec, 'finance/fr9'), { type: 'in', amount: 30, status: 'pago', date: today, method: 'dinheiro', by: 'u_rec' })));
await t('recepção lê os próprios lançamentos pagos', assertSucceeds(getDoc(doc(rec, 'finance/fr9'))));
await t('recepção NÃO lê lançamento pago de outra pessoa', assertFails(getDoc(doc(rec, 'finance/f2'))));
await t('recepção NÃO fecha o dia', assertFails(setDoc(doc(rec, 'cashDays', today), { date: today, closed: true })));
await t('admin fecha o dia', assertSucceeds(setDoc(doc(admin, 'cashDays', today), { date: today, closed: true, closedAt: Date.now(), reopens: [] })));
await t('dia fechado: recepção NÃO lança receita', assertFails(setDoc(doc(rec, 'finance/fr2'), { type: 'in', amount: 30, status: 'pago', date: today, method: 'pix', by: 'u_rec' })));
await t('dia fechado: nem a admin lança', assertFails(setDoc(doc(admin, 'finance/fr3'), { type: 'out', amount: 30, status: 'pago', date: today, method: 'pix' })));
await t('dia fechado: NÃO altera lançamento do dia', assertFails(updateDoc(doc(admin, 'finance/f2'), { amount: 1 })));
await t('dia fechado: NÃO apaga lançamento do dia', assertFails(deleteDoc(doc(admin, 'finance/f2'))));
await t('dia fechado: NÃO move lançamento para o dia fechado', assertFails(setDoc(doc(admin, 'finance/fr4'), { type: 'in', amount: 1, status: 'pago', date: '2027-06-01' }).then(() => updateDoc(doc(admin, 'finance/fr4'), { date: today }))));
await t('outro dia continua aberto', assertSucceeds(setDoc(doc(admin, 'finance/fr5'), { type: 'in', amount: 1, status: 'pago', date: '2027-06-02' })));
await t('dia fechado: NÃO vende produto', assertFails(setDoc(doc(rec, 'sales/v1'), { date: today, by: 'u_rec', total: 10, lines: [] })));
await t('admin reabre o dia', assertSucceeds(updateDoc(doc(admin, 'cashDays', today), { closed: false, reopens: [{ at: Date.now(), by: 'u_admin', reason: 'faltou venda' }] })));
await t('dia reaberto: lança de novo', assertSucceeds(setDoc(doc(rec, 'finance/fr6'), { type: 'in', amount: 30, status: 'pago', date: today, method: 'pix', by: 'u_rec' })));
await t('venda de produto pela recepção', assertSucceeds(setDoc(doc(rec, 'sales/v2'), { date: today, by: 'u_rec', total: 10, lines: [] })));
await t('NÃO registra venda em nome de outra pessoa', assertFails(setDoc(doc(rec, 'sales/v3'), { date: today, by: 'u_admin', total: 10, lines: [] })));
await t('recepção marca recebido com quem recebeu', assertSucceeds(updateDoc(doc(rec, 'finance/f1'), { status: 'pago', paidAt: Date.now(), paidBy: 'u_rec', updatedAt: Date.now(), date: today })));

console.log('Comprovantes de Pix');
await env.withSecurityRulesDisabled(async (c) => { const d = c.firestore(); await setDoc(doc(d, 'proofs/pf1'), { status: 'pendente', apptId: 'a_bia', expected: 40, hasFile: true, parts: 1 }); await setDoc(doc(d, 'proofs/pf1/parts/0'), { i: 0, data: 'AAAA' }); });
await t('admin vê o comprovante e a imagem', assertSucceeds(Promise.all([getDoc(doc(admin, 'proofs/pf1')), getDoc(doc(admin, 'proofs/pf1/parts/0'))])));
await t('recepção sem financeiro NÃO vê comprovante', assertFails(getDoc(doc(rec, 'proofs/pf1'))));
await t('público NÃO vê comprovante', assertFails(getDoc(doc(pub, 'proofs/pf1/parts/0'))));
await t('ninguém cria comprovante pelo painel', assertFails(setDoc(doc(admin, 'proofs/pf2'), { status: 'aprovado' })));
await t('NÃO troca o valor esperado', assertFails(updateDoc(doc(admin, 'proofs/pf1'), { expected: 1 })));
await t('NÃO troca a imagem', assertFails(setDoc(doc(admin, 'proofs/pf1/parts/0'), { i: 0, data: 'BBBB' })));
await t('admin aprova', assertSucceeds(updateDoc(doc(admin, 'proofs/pf1'), { status: 'aprovado', decidedBy: 'u_admin', decidedAt: Date.now() })));

console.log('Auditoria v3.1 (C1/C2)');
await env.withSecurityRulesDisabled(async (c) => { const d = c.firestore(); await setDoc(doc(d, 'clientIndex/5511955550000/bookings/AbCdEfGhIjKlMnOpQrSt'), { apptId: 'AbCdEfGhIjKlMnOpQrSt', date: '2027-07-01', start: '10:00', status: 'confirmado' }); await setDoc(doc(d, 'publicSlots/p_bia_2027-08-01_1000'), { professionalId: 'p_bia', date: '2027-08-01', time: '10:00', apptId: 'outro', kind: 'appt' }); });
await t('C1 público abre o horário pelo link (id)', assertSucceeds(getDoc(doc(pub, 'clientIndex/5511955550000/bookings/AbCdEfGhIjKlMnOpQrSt'))));
await t('C1 público NÃO lista os horários de um número', assertFails(getDocs(collection(pub, 'clientIndex/5511955550000/bookings'))));
await t('C1 equipe lista', assertSucceeds(getDocs(collection(rec, 'clientIndex/5511955550000/bookings'))));
await t('C1 público pede o link no WhatsApp', assertSucceeds(setDoc(doc(pub, 'linkReq/l1'), { phone: '5511955550000', createdAt: Date.now() })));
await t('C1 pedido com número inválido é recusado', assertFails(setDoc(doc(pub, 'linkReq/l2'), { phone: '123', createdAt: Date.now() })));
await t('C1 ninguém lê os pedidos', assertFails(getDoc(doc(pub, 'linkReq/l1'))));
await t('C2 equipe NÃO sobrescreve trava de outro atendimento', assertFails(setDoc(doc(rec, 'publicSlots/p_bia_2027-08-01_1000'), { professionalId: 'p_bia', date: '2027-08-01', time: '10:00', apptId: 'bloqueio', kind: 'block' })));
await t('C2 equipe cria trava livre', assertSucceeds(setDoc(doc(rec, 'publicSlots/p_bia_2027-08-01_1100'), { professionalId: 'p_bia', date: '2027-08-01', time: '11:00', apptId: 'bloqueio', kind: 'block' })));

console.log('Auditoria v3.1 (C3: agendamento online inválido)');
await env.withSecurityRulesDisabled(async (c) => { await setDoc(doc(c.firestore(), 'professionals/p_bia'), { name: 'Bia', active: true, dateHours: { '2027-06-12': { on: false, reason: 'Folga' } }, hours: { 0: { on: false } } }); });
await t('C3 data no passado é recusada', assertFails(booking(pub, 'c3a', { date: '2026-01-05', start: '09:00' })));
await t('C3 dia de folga é recusado', assertFails(booking(pub, 'c3b', { date: '2027-06-12', start: '09:00' })));
await t('C3 domingo (dia desligado) é recusado', assertFails(booking(pub, 'c3c', { date: '2027-06-13', start: '09:00' })));
await t('C3 fim que não bate com a duração é recusado', assertFails(booking(pub, 'c3d', { date: '2027-06-14', start: '09:00', end: '09:30' })));
await t('C3 data muito distante é recusada', assertFails(booking(pub, 'c3e', { date: '2029-06-14', start: '09:00' })));
await t('C3 dia normal continua funcionando', assertSucceeds(booking(pub, 'c3f', { date: '2027-06-14', start: '09:00' })));

console.log('v3.2: clientes bloqueadas');
await t('bloqueio: recepção bloqueia um telefone', assertSucceeds(setDoc(doc(rec, 'blockedPhones/5511955550001'), { at: Date.now() })));
await t('bloqueio: só guarda a data (sem motivo exposto)', assertFails(setDoc(doc(rec, 'blockedPhones/5511955550002'), { at: Date.now(), reason: 'faltou' })));
await t('bloqueio: visitante NÃO bloqueia nem desbloqueia', assertFails(setDoc(doc(pub, 'blockedPhones/5511955550003'), { at: Date.now() })));
await t('bloqueio: visitante NÃO apaga o bloqueio', assertFails(deleteDoc(doc(pub, 'blockedPhones/5511955550001'))));
await t('bloqueio: página pública confere um número', assertSucceeds(getDoc(doc(pub, 'blockedPhones/5511955550001'))));
await t('bloqueio: visitante NÃO lista os bloqueados', assertFails(getDocs(collection(pub, 'blockedPhones'))));
await t('bloqueio: número bloqueado NÃO agenda online', assertFails(booking(pub, 'bk1', { date: '2027-06-15', start: '09:00', phone: '5511955550001' })));
await t('bloqueio: outro número agenda normal', assertSucceeds(booking(pub, 'bk2', { date: '2027-06-15', start: '10:00', phone: '5511955550009' })));
await t('bloqueio: recepção desbloqueia', assertSucceeds(deleteDoc(doc(rec, 'blockedPhones/5511955550001'))));
await t('bloqueio: desbloqueado volta a agendar', assertSucceeds(booking(pub, 'bk3', { date: '2027-06-15', start: '11:00', phone: '5511955550001' })));

console.log('v3.2: fidelidade, vales, galeria, metas, push, Google Agenda, backup');
await env.withSecurityRulesDisabled(async (c) => {
  const db = c.firestore();
  await setDoc(doc(db, 'settings/salon'), { name: 'July', publicBookingOn: true, gift: { on: true, online: true, min: 30, max: 1000 } });
  await setDoc(doc(db, 'professionals/p_bia'), { name: 'Bia', active: true });
});
const gift = (o = {}) => ({ value: 100, balance: 100, status: 'aguardando', origin: 'online', fromName: 'Fernanda Rocha', fromPhone: '5511912340001', toName: 'Dona Célia', message: 'Feliz dia', createdAt: Date.now(), expiresAt: '2027-06-01', ...o });
await t('vale: cliente pede vale pelo link', assertSucceeds(setDoc(doc(pub, 'giftCards/ABCD2345'), gift())));
await t('vale: pelo link NÃO nasce ativo', assertFails(setDoc(doc(pub, 'giftCards/ABCD2346'), gift({ status: 'ativo' }))));
await t('vale: pelo link NÃO nasce com saldo maior que o valor', assertFails(setDoc(doc(pub, 'giftCards/ABCD2347'), gift({ balance: 500 }))));
await t('vale: valor acima do máximo é recusado', assertFails(setDoc(doc(pub, 'giftCards/ABCD2348'), gift({ value: 5000, balance: 5000 }))));
await t('vale: campo extra é recusado', assertFails(setDoc(doc(pub, 'giftCards/ABCD2349'), gift({ paid: true }))));
await t('vale: código fora do formato é recusado', assertFails(setDoc(doc(pub, 'giftCards/abc'), gift())));
await t('vale: quem tem o código vê o vale', assertSucceeds(getDoc(doc(pub, 'giftCards/ABCD2345'))));
await t('vale: visitante NÃO lista os vales', assertFails(getDocs(collection(pub, 'giftCards'))));
await t('vale: visitante NÃO ativa o vale', assertFails(updateDoc(doc(pub, 'giftCards/ABCD2345'), { status: 'ativo' })));
await t('vale: profissional sem caixa NÃO ativa', assertFails(updateDoc(doc(ana, 'giftCards/ABCD2345'), { status: 'ativo' })));
await t('vale: recepção (caixa) confirma o Pix', assertSucceeds(updateDoc(doc(rec, 'giftCards/ABCD2345'), { status: 'ativo' })));
await t('vale: recepção vende no balcão', assertSucceeds(setDoc(doc(rec, 'giftCards/BALC2345'), { value: 150, balance: 150, status: 'ativo', origin: 'balcao', fromName: 'Ana', createdAt: Date.now() })));
await t('vale: balcão NÃO cria com saldo diferente do valor', assertFails(setDoc(doc(rec, 'giftCards/BALC2346'), { value: 150, balance: 300, status: 'ativo' })));
await t('vale: uso registrado pelo caixa', assertSucceeds(setDoc(doc(rec, 'giftUses/u1'), { giftId: 'BALC2345', amount: 50, apptId: 'a_bia', at: Date.now() })));
await t('vale: profissional NÃO registra uso', assertFails(setDoc(doc(ana, 'giftUses/u2'), { giftId: 'BALC2345', amount: 50 })));
await t('vale: só a admin apaga um vale', assertFails(deleteDoc(doc(rec, 'giftCards/BALC2345'))));
await env.withSecurityRulesDisabled(async (c) => { await setDoc(doc(c.firestore(), 'settings/salon'), { name: 'July', gift: { on: false } }); });
await t('vale: com a venda online desligada, o link não cria', assertFails(setDoc(doc(pub, 'giftCards/OFFX2345'), gift())));

await t('cashback: caixa lança ganho', assertSucceeds(setDoc(doc(rec, 'loyalty/cb_a_g'), { clientId: 'c1', kind: 'ganho', amount: 6, at: Date.now() })));
await t('cashback: recepção NÃO faz ajuste manual', assertFails(setDoc(doc(rec, 'loyalty/aj1'), { clientId: 'c1', kind: 'ajuste', amount: 50 })));
await t('cashback: admin faz ajuste', assertSucceeds(setDoc(doc(admin, 'loyalty/aj2'), { clientId: 'c1', kind: 'ajuste', amount: 50 })));
await t('cashback: valor negativo é recusado', assertFails(setDoc(doc(rec, 'loyalty/x1'), { clientId: 'c1', kind: 'uso', amount: -5 })));
await t('cashback: ninguém altera um lançamento', assertFails(updateDoc(doc(admin, 'loyalty/cb_a_g'), { amount: 600 })));
await t('cashback: visitante NÃO lê saldos', assertFails(getDocs(collection(pub, 'loyalty'))));

const thumb = 'data:image/webp;base64,' + 'A'.repeat(1000);
await t('galeria: visitante vê as miniaturas', assertSucceeds(getDocs(collection(pub, 'gallery'))));
await t('galeria: profissional põe foto própria', assertSucceeds(setDoc(doc(ana, 'gallery/g1'), { professionalId: 'p_ana', thumb, caption: 'Loiro', order: 1 })));
await t('galeria: profissional NÃO põe foto na galeria de outra', assertFails(setDoc(doc(ana, 'gallery/g2'), { professionalId: 'p_bia', thumb, order: 1 })));
await t('galeria: miniatura grande demais é recusada', assertFails(setDoc(doc(ana, 'gallery/g3'), { professionalId: 'p_ana', thumb: 'A'.repeat(70000), order: 1 })));
await t('galeria: foto grande pela equipe', assertSucceeds(setDoc(doc(admin, 'galleryFull/g1'), { professionalId: 'p_ana', data: 'A'.repeat(200000) })));
await t('galeria: foto grande acima de 400 KB é recusada', assertFails(setDoc(doc(admin, 'galleryFull/g9'), { professionalId: 'p_ana', data: 'A'.repeat(450000) })));
await t('galeria: visitante abre uma foto grande', assertSucceeds(getDoc(doc(pub, 'galleryFull/g1'))));
await t('galeria: visitante NÃO lista as fotos grandes', assertFails(getDocs(collection(pub, 'galleryFull'))));
await t('galeria: visitante NÃO apaga', assertFails(deleteDoc(doc(pub, 'gallery/g1'))));
await t('galeria: profissional apaga a própria', assertSucceeds(deleteDoc(doc(ana, 'gallery/g1'))));

await t('metas: equipe logada lê', assertSucceeds(getDoc(doc(ana, 'goals/2027-06'))));
await t('metas: visitante NÃO lê', assertFails(getDoc(doc(pub, 'goals/2027-06'))));
await t('metas: profissional NÃO edita', assertFails(setDoc(doc(ana, 'goals/2027-06'), { salon: 1 })));
await t('metas: admin edita', assertSucceeds(setDoc(doc(admin, 'goals/2027-06'), { salon: 30000, pros: { p_ana: 8000 } })));
await t('metas: id fora do formato é recusado', assertFails(setDoc(doc(admin, 'goals/junho'), { salon: 1 })));

const sub = { uid: 'u_ana', endpoint: 'https://fcm.googleapis.com/fcm/send/abc', keys: { p256dh: 'x', auth: 'y' }, events: ['novo'] };
await t('push: profissional inscreve o próprio aparelho', assertSucceeds(setDoc(doc(ana, 'pushSubs/s1'), sub)));
await t('push: NÃO inscreve aparelho em nome de outra', assertFails(setDoc(doc(ana, 'pushSubs/s2'), { ...sub, uid: 'u_rec' })));
await t('push: endereço sem https é recusado', assertFails(setDoc(doc(ana, 'pushSubs/s3'), { ...sub, endpoint: 'http://x' })));
await t('push: outra pessoa NÃO lê a inscrição', assertFails(getDoc(doc(rec, 'pushSubs/s1'))));
await t('push: desliga o próprio aparelho', assertSucceeds(deleteDoc(doc(ana, 'pushSubs/s1'))));
await t('push: pede teste para si', assertSucceeds(setDoc(doc(ana, 'pushTests/t1'), { uid: 'u_ana', createdAt: Date.now() })));
await t('push: NÃO pede teste para outra', assertFails(setDoc(doc(ana, 'pushTests/t2'), { uid: 'u_rec', createdAt: Date.now() })));
await t('push: visitante NÃO lê a chave', assertFails(getDoc(doc(pub, 'settings/push'))));

await t('gcal: profissional liga a própria agenda', assertSucceeds(setDoc(doc(ana, 'gcalLinks/p_ana'), { calendarId: 'ana@gmail.com', on: true })));
await t('gcal: profissional NÃO mexe na agenda de outra', assertFails(setDoc(doc(ana, 'gcalLinks/p_bia'), { calendarId: 'x@gmail.com' })));
await t('gcal: ninguém escreve a situação (só o robô)', assertFails(setDoc(doc(admin, 'gcalStatus/p_ana'), { ok: true })));
await t('gcal: profissional pede teste da própria', assertSucceeds(setDoc(doc(ana, 'gcalTests/t1'), { proId: 'p_ana', createdAt: Date.now() })));
await t('gcal: visitante NÃO vê os e-mails', assertFails(getDoc(doc(pub, 'gcalLinks/p_ana'))));

await t('backup: admin pede backup agora', assertSucceeds(setDoc(doc(admin, 'backupCmds/b1'), { cmd: 'agora', status: 'pendente', by: 'u_admin', createdAt: Date.now() })));
await t('backup: admin pede restauração de uma data', assertSucceeds(setDoc(doc(admin, 'backupCmds/b2'), { cmd: 'restaurar', date: '2027-06-10', status: 'pendente', by: 'u_admin', createdAt: Date.now() })));
await t('backup: data com caracteres estranhos é recusada', assertFails(setDoc(doc(admin, 'backupCmds/b3'), { cmd: 'restaurar', date: '../../etc', status: 'pendente', by: 'u_admin' })));
await t('backup: comando desconhecido é recusado', assertFails(setDoc(doc(admin, 'backupCmds/b4'), { cmd: 'apagar', status: 'pendente', by: 'u_admin' })));
await t('backup: recepção NÃO restaura', assertFails(setDoc(doc(rec, 'backupCmds/b5'), { cmd: 'restaurar', date: '2027-06-10', status: 'pendente', by: 'u_rec' })));
await t('backup: profissional NÃO vê a lista', assertFails(getDoc(doc(ana, 'settings/backup'))));
await t('backup: admin vê a lista', assertSucceeds(getDoc(doc(admin, 'settings/backup'))));

console.log(`\n${pass} ok, ${fail} falha(s)`);
await env.cleanup();
process.exit(fail ? 1 : 0);
