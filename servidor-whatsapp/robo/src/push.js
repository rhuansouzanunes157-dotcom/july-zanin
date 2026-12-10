// Notificações no aparelho da equipe (Web Push, grátis): novo agendamento online, cancelamento pela cliente
// e comprovante de Pix. As chaves VAPID nascem aqui na 1ª vez e ficam em system/vapid (o site não lê);
// a pública vai para settings/push.
import * as webpush from 'web-push';

export class Push {
  constructor({ db, log, bookingUrl = '' }) {
    this.db = db; this.log = log; this.subs = new Map(); this.users = new Map(); this.ready = false;
    // testes: PUSH_MOCK_URL recebe as notificações por HTTP em vez de ir para o Google/Apple
    this.sender = process.env.PUSH_MOCK_URL
      ? async (sub, body) => { const r = await fetch(process.env.PUSH_MOCK_URL, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ endpoint: sub.endpoint, payload: JSON.parse(body) }) }); if (r.status >= 400) { const e = new Error('push ' + r.status); e.statusCode = r.status; throw e; } }
      : (sub, body, opt) => webpush.sendNotification(sub, body, opt);
    this.panelUrl = bookingUrl ? bookingUrl.replace(/agendar\.html.*$/, 'index.html') : './index.html';
  }
  async start() {
    const ref = this.db.doc('system/vapid');
    let keys = (await ref.get()).data();
    if (!keys?.publicKey) { keys = webpush.generateVAPIDKeys(); await ref.set({ ...keys, createdAt: Date.now() }); this.log.info('push: chaves criadas'); }
    // a Apple recusa "assunto" inválido: usa o endereço do site (https) ou PUSH_SUBJECT do .env
    let subject = process.env.PUSH_SUBJECT || '';
    if (!subject) { try { const u = new URL(this.panelUrl); if (u.protocol === 'https:') subject = u.origin; } catch {} }
    webpush.setVapidDetails(subject || 'mailto:suporte@example.com', keys.publicKey, keys.privateKey);
    await this.db.doc('settings/push').set({ publicKey: keys.publicKey, ready: true, at: Date.now() }, { merge: true });
    this.db.collection('pushSubs').onSnapshot((s) => { this.subs = new Map(s.docs.map((d) => [d.id, d.data()])); }, (e) => this.log.error('pushSubs', e.message));
    this.db.collection('users').onSnapshot((s) => { this.users = new Map(s.docs.map((d) => [d.id, d.data()])); }, (e) => this.log.error('users', e.message));
    this.db.collection('pushTests').onSnapshot((s) => s.docChanges().forEach((c) => { if (c.type === 'added') this.test(c.doc).catch((e) => this.log.error('push teste', e.message)); }), (e) => this.log.error('pushTests', e.message));
    this.ready = true;
  }
  can(u, p) { return !!u && u.active !== false && (u.role === 'admin' || u.perms?.[p] === true); }
  /** Quem recebe: event = novo|cancel|proof; proId = profissional do horário. */
  targets(event, proId) {
    const out = [];
    for (const [id, s] of this.subs) {
      const u = this.users.get(s.uid);
      if (!u || u.active === false || s.events?.[event] === false) continue;
      const ok = event === 'proof' ? this.can(u, 'finance') : (this.can(u, 'agendaAll') || (proId && u.professionalId === proId));
      if (ok) out.push([id, s]);
    }
    return out;
  }
  async send(list, payload) {
    const body = JSON.stringify(payload);
    await Promise.all(list.map(async ([id, s]) => {
      try { await this.sender({ endpoint: s.endpoint, keys: s.keys }, body, { TTL: 6 * 3600 }); }
      catch (e) {
        if (e.statusCode === 404 || e.statusCode === 410) { await this.db.collection('pushSubs').doc(id).delete().catch(() => {}); this.subs.delete(id); }
        else this.log.warn('push falhou', e.statusCode || e.message);
      }
    }));
  }
  notify(event, { proId, title, body, tag }) {
    if (!this.ready) return Promise.resolve();
    const list = this.targets(event, proId);
    return list.length ? this.send(list, { title, body, tag, url: `${this.panelUrl}#/${event === 'proof' ? 'inicio' : 'agenda'}` }) : Promise.resolve();
  }
  async test(doc) {
    const { uid } = doc.data();
    await doc.ref.delete().catch(() => {});
    const list = [...this.subs].filter(([, s]) => s.uid === uid);
    await this.send(list, { title: 'Teste de notificação', body: 'Tudo certo! Os avisos do salão vão chegar assim.', url: this.panelUrl });
  }
}
