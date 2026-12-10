// Backup diário automático (grátis, no disco da VPS): todo dia às 3h grava uma cópia completa do banco em
// /backups/AAAA-MM-DD.json.gz e guarda os últimos 30 dias. O painel lista as datas (settings/backup) e a
// administradora pode pedir "Fazer backup agora" ou "Restaurar" (backupCmds). Antes de restaurar, o robô
// sempre faz uma cópia do estado atual ("antes-de-restaurar"), então a restauração também pode ser desfeita.
import { mkdirSync, readdirSync, statSync, unlinkSync, writeFileSync, readFileSync, renameSync } from 'node:fs';
import { gzipSync, gunzipSync } from 'node:zlib';
import { join } from 'node:path';

const SUB = ['photos', 'photoData', 'bookings', 'parts']; // subcoleções usadas pelo sistema
const SKIP = new Set(['system', 'backupCmds', 'pushTests', 'gcalTests']); // chaves do robô e pedidos temporários
const KEEP_ON_RESTORE = new Set(['settings/plan', 'settings/waStatus', 'settings/push', 'settings/gcal', 'settings/backup']);
const pad = (n) => String(n).padStart(2, '0');
const ymd = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export class Backup {
  constructor({ db, log, dir = process.env.BACKUP_DIR || '/backups', keep = Number(process.env.BACKUP_KEEP_DAYS || 30), hour = Number(process.env.BACKUP_HOUR ?? 3) }) {
    this.db = db; this.log = log; this.dir = dir; this.keep = keep; this.hour = hour; this.busy = false;
  }
  start() {
    try { mkdirSync(this.dir, { recursive: true }); } catch (e) { this.log.error('backup: pasta', e.message); }
    this.db.collection('backupCmds').onSnapshot((s) => s.docChanges().forEach((c) => { if (c.type === 'added') this.command(c.doc).catch((e) => this.log.error('backup cmd', e.message)); }), (e) => this.log.error('backupCmds', e.message));
    this.publish().catch(() => {});
  }
  files() {
    try { return readdirSync(this.dir).filter((f) => /\.json\.gz$/.test(f)).map((f) => ({ f, date: f.replace('.json.gz', ''), bytes: statSync(join(this.dir, f)).size, at: statSync(join(this.dir, f)).mtimeMs })).sort((a, b) => b.date.localeCompare(a.date)); } catch { return []; }
  }
  async publish(extra = {}) {
    const list = this.files().map(({ date, bytes, at }) => ({ date, bytes, at: Math.round(at) }));
    await this.db.doc('settings/backup').set({ list, dir: this.dir, keepDays: this.keep, updatedAt: Date.now(), ...extra }, { merge: true });
  }
  /** Chamado a cada 10 minutos: faz o backup do dia depois das 3h, se ainda não fez. */
  async tick(enabled = true) {
    if (!enabled || this.busy) return;
    const now = new Date();
    if (now.getHours() < this.hour) return;
    if (this.files().some((x) => x.date === ymd(now))) return;
    await this.run(ymd(now));
  }
  async dump() {
    const docs = [];
    for (const col of await this.db.listCollections()) {
      if (SKIP.has(col.id)) continue;
      const snap = await col.get();
      for (const d of snap.docs) docs.push({ p: d.ref.path, d: d.data() });
    }
    for (const name of SUB) {
      const snap = await this.db.collectionGroup(name).get();
      for (const d of snap.docs) docs.push({ p: d.ref.path, d: d.data() });
    }
    return docs;
  }
  async run(name, reason = 'diário') {
    this.busy = true;
    try {
      const t0 = Date.now();
      const docs = await this.dump();
      const buf = gzipSync(JSON.stringify({ app: 'july-zanin', version: 2, at: Date.now(), reason, docs }));
      const file = join(this.dir, `${name}.json.gz`); const tmp = `${file}.tmp`;
      writeFileSync(tmp, buf); renameSync(tmp, file);
      this.prune();
      await this.publish({ last: { date: name, at: Date.now(), docs: docs.length, bytes: buf.length, ms: Date.now() - t0, reason }, error: null });
      this.log.info('backup ok', name, docs.length, 'documentos');
      return docs.length;
    } catch (e) {
      await this.publish({ error: { at: Date.now(), message: String(e.message).slice(0, 200) } }).catch(() => {});
      throw e;
    } finally { this.busy = false; }
  }
  prune() {
    const limit = ymd(new Date(Date.now() - this.keep * 86400000));
    for (const x of this.files()) if (/^\d{4}-\d{2}-\d{2}$/.test(x.date) && x.date < limit) { try { unlinkSync(join(this.dir, x.f)); } catch {} }
    // cópias "antes-de-restaurar": guarda as 5 mais novas
    this.files().filter((x) => x.date.startsWith('antes-de-restaurar')).slice(5).forEach((x) => { try { unlinkSync(join(this.dir, x.f)); } catch {} });
  }
  async restore(name) {
    if (!/^[\w-]+$/.test(name)) throw new Error('Nome de backup inválido.');
    const raw = JSON.parse(gunzipSync(readFileSync(join(this.dir, `${name}.json.gz`))).toString());
    if (raw.app !== 'july-zanin' || !Array.isArray(raw.docs)) throw new Error('Arquivo de backup inválido.');
    const stamp = new Date(); const safety = `antes-de-restaurar-${ymd(stamp)}-${pad(stamp.getHours())}${pad(stamp.getMinutes())}${pad(stamp.getSeconds())}`;
    await this.run(safety, `antes de restaurar ${name}`);
    this.busy = true;
    try {
      const want = new Map(raw.docs.filter((x) => !KEEP_ON_RESTORE.has(x.p)).map((x) => [x.p, x.d]));
      const now = await this.dump();
      const ops = [];
      for (const x of now) if (!want.has(x.p) && !KEEP_ON_RESTORE.has(x.p)) ops.push(['del', x.p]);
      for (const [p, d] of want) ops.push(['set', p, d]);
      for (let i = 0; i < ops.length; i += 400) {
        const b = this.db.batch();
        for (const [op, p, d] of ops.slice(i, i + 400)) { const ref = this.db.doc(p); if (op === 'del') b.delete(ref); else b.set(ref, d); }
        await b.commit();
      }
      await this.publish({ restored: { from: name, at: Date.now(), docs: want.size, safety } });
      this.log.info('backup restaurado', name, want.size, 'documentos; cópia anterior em', safety);
      return { docs: want.size, safety };
    } finally { this.busy = false; }
  }
  async command(doc) {
    const c = doc.data(); const ref = doc.ref;
    await ref.update({ status: 'executando', startedAt: Date.now() }).catch(() => {});
    try {
      if (c.cmd === 'agora') { const n = await this.run(ymd(), 'manual'); await ref.update({ status: 'ok', docs: n, doneAt: Date.now() }); }
      else if (c.cmd === 'restaurar') { const r = await this.restore(String(c.date || '')); await ref.update({ status: 'ok', ...r, doneAt: Date.now() }); }
      else await ref.update({ status: 'erro', error: 'comando desconhecido' });
    } catch (e) { await ref.update({ status: 'erro', error: String(e.message).slice(0, 200), doneAt: Date.now() }).catch(() => {}); }
  }
}
