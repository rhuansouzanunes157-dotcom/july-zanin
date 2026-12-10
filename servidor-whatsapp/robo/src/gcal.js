// Google Agenda por profissional (grátis, sem login do Google no painel):
// a profissional compartilha a agenda dela com o e-mail do robô (a conta de serviço do Firebase) com
// "Fazer alterações nos eventos". O robô cria/atualiza/apaga um evento por atendimento.
// Id do evento = "jz" + hex do id do agendamento (estável: nunca duplica).
// gcalLinks/{proId} = { calendarId } (a agenda escolhida); gcalSync/{apptId} guarda o que já foi enviado; gcalStatus/{proId} mostra no painel se está funcionando.
import { JWT } from 'google-auth-library';

const ACTIVE = ['agendado', 'confirmado', 'aguardando_sinal', 'atendimento', 'concluido'];
const hex = (s) => Buffer.from(String(s)).toString('hex');
export const eventId = (apptId) => `jz${hex(apptId)}`;

export class GCal {
  constructor({ db, log, credentials, panelUrl = '' }) {
    this.db = db; this.log = log; this.panelUrl = panelUrl; this.sync = new Map(); this.ready = false;
    this.base = process.env.GCAL_API_BASE || 'https://www.googleapis.com/calendar/v3';
    this.email = credentials?.client_email || process.env.GCAL_ROBOT_EMAIL || '';
    this.jwt = credentials?.private_key && !process.env.GCAL_API_BASE
      ? new JWT({ email: credentials.client_email, key: credentials.private_key, scopes: ['https://www.googleapis.com/auth/calendar.events'] }) : null;
  }
  async start() {
    if (this.email) await this.db.doc('settings/gcal').set({ robotEmail: this.email, at: Date.now() }, { merge: true });
    const snap = await this.db.collection('gcalSync').get();
    this.sync = new Map(snap.docs.map((d) => [d.id, d.data()]));
    this.db.collection('gcalTests').onSnapshot((s) => s.docChanges().forEach((c) => { if (c.type === 'added') this.test(c.doc).catch((e) => this.log.error('gcal teste', e.message)); }), (e) => this.log.error('gcalTests', e.message));
    this.ready = true;
  }
  async headers() {
    const h = { 'content-type': 'application/json' };
    if (this.jwt) { const t = await this.jwt.getAccessToken(); h.authorization = `Bearer ${t.token}`; }
    return h;
  }
  async call(method, path, body) {
    const r = await fetch(this.base + path, { method, headers: await this.headers(), body: body ? JSON.stringify(body) : undefined });
    if (r.status === 204) return null;
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error(j.error?.message || `Google Agenda ${r.status}`); e.status = r.status; throw e; }
    return j;
  }
  eventOf(a, salonName) {
    const dt = (t) => ({ dateTime: `${a.date}T${t}:00`, timeZone: 'America/Sao_Paulo' });
    const lines = [a.serviceName, a.clientPhone ? `WhatsApp: +${a.clientPhone}` : '', a.notes ? `Obs.: ${a.notes}` : '', a.status === 'aguardando_sinal' ? 'Aguardando sinal' : '', this.panelUrl ? `Painel: ${this.panelUrl}` : ''].filter(Boolean);
    return { id: eventId(a.id), summary: `${a.status === 'concluido' ? '✓ ' : ''}${a.clientName} · ${a.serviceName}`, description: lines.join('\n'), location: salonName || undefined, start: dt(a.start), end: dt(a.end), reminders: { useDefault: true }, transparency: 'opaque', status: 'confirmed' };
  }
  hash(ev, cal) { return JSON.stringify([cal, ev.summary, ev.description, ev.start.dateTime, ev.end.dateTime]); }
  async setStatus(proId, data) { await this.db.doc(`gcalStatus/${proId}`).set({ ...data, at: Date.now() }, { merge: true }); }

  /** Sincroniza os horários (chamado a cada minuto pelo robô). calOf(proId) → id da agenda ou ''. */
  async tick(appts, calOf, salonName, today) {
    if (!this.ready) return;
    const errs = new Map();
    for (const a of appts) {
      if (a.date < today) continue;
      const cal = calOf(a.professionalId);
      const prev = this.sync.get(a.id);
      const want = cal && ACTIVE.includes(a.status);
      try {
        if (want) {
          const ev = this.eventOf(a, salonName); const h = this.hash(ev, cal);
          if (prev?.h === h) continue;
          if (prev?.cal && prev.cal !== cal) await this.call('DELETE', `/calendars/${encodeURIComponent(prev.cal)}/events/${ev.id}`).catch(() => {});
          try { await this.call('PUT', `/calendars/${encodeURIComponent(cal)}/events/${ev.id}`, ev); }
          catch (e) { if (e.status === 404) await this.call('POST', `/calendars/${encodeURIComponent(cal)}/events`, ev); else throw e; }
          const rec = { h, cal, proId: a.professionalId, at: Date.now() };
          this.sync.set(a.id, rec); await this.db.doc(`gcalSync/${a.id}`).set(rec);
        } else if (prev) {
          await this.call('DELETE', `/calendars/${encodeURIComponent(prev.cal)}/events/${eventId(a.id)}`).catch((e) => { if (e.status !== 404 && e.status !== 410) throw e; });
          this.sync.delete(a.id); await this.db.doc(`gcalSync/${a.id}`).delete();
        }
      } catch (e) { errs.set(a.professionalId, e.message); this.log.warn('gcal', a.id, e.message); }
    }
    for (const [pid, m] of errs) await this.setStatus(pid, { ok: false, error: friendly(m) });
  }
  async test(doc) {
    const { proId } = doc.data(); await doc.ref.delete().catch(() => {});
    const cal = await this.calOfFresh(proId);
    if (!cal) return this.setStatus(proId, { ok: false, error: 'Informe o e-mail da agenda primeiro.' });
    try {
      const id = `jztest${Date.now().toString(32)}`;
      const now = new Date(Date.now() + 86400000); const d = now.toISOString().slice(0, 10);
      await this.call('POST', `/calendars/${encodeURIComponent(cal)}/events`, { id, summary: 'Teste do salão', start: { dateTime: `${d}T08:00:00`, timeZone: 'America/Sao_Paulo' }, end: { dateTime: `${d}T08:15:00`, timeZone: 'America/Sao_Paulo' } });
      await this.call('DELETE', `/calendars/${encodeURIComponent(cal)}/events/${id}`);
      await this.setStatus(proId, { ok: true, error: null, calendarId: cal });
    } catch (e) { await this.setStatus(proId, { ok: false, error: friendly(e.message) }); }
  }
  async calOfFresh(proId) { return (await this.db.doc(`gcalLinks/${proId}`).get()).data()?.calendarId || ''; }
}
function friendly(m) {
  if (/not found|notFound|404/i.test(m)) return 'Agenda não encontrada. Confira o e-mail e se ela foi compartilhada com o robô.';
  if (/forbidden|403|writer|permission/i.test(m)) return 'Sem permissão. No compartilhamento, escolha "Fazer alterações nos eventos".';
  if (/has not been used|disabled|accessNotConfigured/i.test(m)) return 'A API do Google Agenda não está ativada no projeto do Firebase (veja o guia).';
  return m.slice(0, 160);
}
