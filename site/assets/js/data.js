// Camada de dados: mesma interface para Firebase (produção) e LocalStore (demonstração).
import { firebaseConfig, appCheckSiteKey, FIREBASE_SDK, DEMO } from './config.js';
import { uid } from './util.js';

// ---------------------------------------------------------------------------
// Utilidades de filtro (usadas pelo modo demo)
// ---------------------------------------------------------------------------
function getField(obj, path) { return path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj); }
function matches(doc, where = []) {
  return where.every(([f, op, v]) => {
    const x = getField(doc, f);
    switch (op) {
      case '==': return x === v;
      case '!=': return x !== v;
      case '>=': return x >= v;
      case '<=': return x <= v;
      case '>': return x > v;
      case '<': return x < v;
      case 'in': return v.includes(x);
      case 'array-contains': return Array.isArray(x) && x.includes(v);
      default: return true;
    }
  });
}
function setPath(obj, path, value) {
  const ks = path.split('.');
  let o = obj;
  for (let i = 0; i < ks.length - 1; i++) { if (typeof o[ks[i]] !== 'object' || o[ks[i]] == null) o[ks[i]] = {}; o = o[ks[i]]; }
  const last = ks[ks.length - 1];
  if (value === DELETE) delete o[last];
  else if (isInc(value)) o[last] = (Number(o[last]) || 0) + value.__inc;
  else o[last] = value;
}
const DELETE = { __delete: true };
export const INC = (n) => ({ __inc: Number(n) || 0 });
const isInc = (v) => v && typeof v === 'object' && '__inc' in v;
function deepMerge(a, b) {
  const out = { ...(a || {}) };
  for (const [k, v] of Object.entries(b || {})) {
    if (v === DELETE) delete out[k];
    else if (v && typeof v === 'object' && !Array.isArray(v) && typeof out[k] === 'object' && out[k] && !Array.isArray(out[k])) out[k] = deepMerge(out[k], v);
    else out[k] = v;
  }
  return out;
}
const clone = (x) => (x == null ? x : JSON.parse(JSON.stringify(x)));

// ---------------------------------------------------------------------------
// LocalStore (modo demonstração)
// ---------------------------------------------------------------------------
const LS_KEY = 'jz_demo_db_v4';
class LocalStore {
  constructor() {
    this.watchers = new Set();
    this.load();
    window.addEventListener('storage', (e) => { if (e.key === LS_KEY) { this.load(); this.emit(); } });
  }
  load() { try { this.data = JSON.parse(localStorage.getItem(LS_KEY)) || {}; } catch { this.data = {}; } }
  save() { localStorage.setItem(LS_KEY, JSON.stringify(this.data)); }
  isEmpty() { return !Object.keys(this.data).length; }
  reset() { this.data = {}; this.save(); this.emit(); }
  col(path) { return (this.data[path] ||= {}); }
  emit() { queueMicrotask(() => this.watchers.forEach((w) => w())); }
  query(path, opts = {}) {
    let arr = Object.entries(this.data[path] || {}).map(([id, d]) => ({ id, ...clone(d) }));
    arr = arr.filter((d) => matches(d, opts.where));
    return arr;
  }
  apply(ops) {
    this.load(); // outra aba pode ter gravado: parte sempre do estado mais recente (evita uma aba apagar a outra)
    // valida "create" antes de aplicar (atomicidade)
    for (const o of ops) if (o.op === 'create' && this.data[o.path]?.[o.id]) {
      const e = new Error('Documento já existe'); e.code = 'permission-denied'; throw e;
    }
    for (const o of ops) {
      const c = this.col(o.path);
      if (o.op === 'delete') delete c[o.id];
      else if (o.op === 'update') {
        if (!c[o.id]) { const e = new Error('Documento não existe'); e.code = 'not-found'; throw e; }
        const d = c[o.id];
        for (const [k, v] of Object.entries(o.data)) setPath(d, k, v === DELETE || isInc(v) ? v : clone(v));
      } else if (o.op === 'set' && o.merge) c[o.id] = deepMerge(c[o.id], clone(o.data));
      else c[o.id] = clone(o.data);
    }
    this.save(); this.emit();
  }
}

const locked = (fn) => (navigator.locks?.request ? navigator.locks.request('jz-demo-db', async () => fn()) : Promise.resolve().then(fn));
function makeLocalDb() {
  const ls = new LocalStore();
  const delay = (v) => new Promise((r) => setTimeout(() => r(v), 30));
  const db = {
    mode: 'demo',
    store: ls,
    DELETE,
    INC,
    newId: () => uid(20),
    watch(path, opts, cb) {
      const run = () => cb(ls.query(path, opts));
      ls.watchers.add(run); run();
      return () => ls.watchers.delete(run);
    },
    watchDoc(path, id, cb) {
      const run = () => { const d = ls.data[path]?.[id]; cb(d ? { id, ...clone(d) } : null); };
      ls.watchers.add(run); run();
      return () => ls.watchers.delete(run);
    },
    async list(path, opts) { return delay(ls.query(path, opts)); },
    async get(path, id) { const d = ls.data[path]?.[id]; return delay(d ? { id, ...clone(d) } : null); },
    // gravações em fila única entre abas (Web Locks): simula a atomicidade do banco real
    async set(path, id, data, o = {}) { await locked(() => ls.apply([{ op: 'set', path, id, data, merge: o.merge }])); return id; },
    async add(path, data) { const id = uid(20); await locked(() => ls.apply([{ op: 'set', path, id, data }])); return id; },
    async update(path, id, data) { await locked(() => ls.apply([{ op: 'update', path, id, data }])); },
    async del(path, id) { await locked(() => ls.apply([{ op: 'delete', path, id }])); },
    async batch(ops) { await delay(); await locked(() => ls.apply(ops)); },
    /** Cria só se não existir (atômico). Devolve true se criou. */
    async createIfMissing(path, id, data) { try { await locked(() => ls.apply([{ op: 'create', path, id, data }])); return true; } catch (e) { if (e.code === 'permission-denied') return false; throw e; } },
  };
  return db;
}

const DEMO_USERS_KEY = 'jz_demo_auth_v1';
function makeLocalAuth(db) {
  let listeners = new Set();
  let current = null;
  const accounts = () => { try { return JSON.parse(localStorage.getItem(DEMO_USERS_KEY)) || {}; } catch { return {}; } };
  const saveAccounts = (a) => localStorage.setItem(DEMO_USERS_KEY, JSON.stringify(a));
  const sessionKey = 'jz_demo_session';
  const restore = () => {
    const uidS = sessionStorage.getItem(sessionKey);
    const acc = Object.values(accounts()).find((a) => a.uid === uidS);
    current = acc ? { uid: acc.uid, email: acc.email } : null;
  };
  restore();
  return {
    mode: 'demo',
    get currentUser() { return current; },
    onChange(cb) { listeners.add(cb); setTimeout(() => cb(current), 0); return () => listeners.delete(cb); },
    async signIn(email, pass) {
      const a = accounts()[String(email).toLowerCase().trim()];
      if (!a || a.pass !== pass) { const e = new Error('E-mail ou senha incorretos'); e.code = 'auth/invalid-credential'; throw e; }
      current = { uid: a.uid, email: a.email };
      sessionStorage.setItem(sessionKey, a.uid);
      listeners.forEach((l) => l(current));
    },
    async signOut() { current = null; sessionStorage.removeItem(sessionKey); listeners.forEach((l) => l(null)); },
    async resetPassword() { return true; },
    async changePassword(oldPass, newPass) {
      const all = accounts(); const a = Object.values(all).find((x) => x.uid === current?.uid);
      if (!a || a.pass !== oldPass) { const e = new Error('Senha atual incorreta'); e.code = 'auth/wrong-password'; throw e; }
      a.pass = newPass; saveAccounts(all);
    },
    async createAccount(email, pass) {
      const all = accounts(); const k = String(email).toLowerCase().trim();
      if (all[k]) { const e = new Error('E-mail já cadastrado'); e.code = 'auth/email-already-in-use'; throw e; }
      const u = 'u_' + uid(12); all[k] = { uid: u, email: k, pass }; saveAccounts(all);
      return u;
    },
    _seed(list) { const all = {}; for (const a of list) all[a.email] = a; saveAccounts(all); },
  };
}

// ---------------------------------------------------------------------------
// Firebase (produção)
// ---------------------------------------------------------------------------
async function makeFirebase() {
  const base = `https://www.gstatic.com/firebasejs/${FIREBASE_SDK}`;
  const [appM, fsM, authM] = await Promise.all([
    import(`${base}/firebase-app.js`),
    import(`${base}/firebase-firestore.js`),
    import(`${base}/firebase-auth.js`),
  ]);
  const app = appM.initializeApp(firebaseConfig);
  if (appCheckSiteKey) {
    try {
      const ac = await import(`${base}/firebase-app-check.js`);
      ac.initializeAppCheck(app, { provider: new ac.ReCaptchaEnterpriseProvider(appCheckSiteKey), isTokenAutoRefreshEnabled: true });
    } catch (e) { console.warn('App Check não iniciado', e); }
  }
  let fs;
  try {
    fs = fsM.initializeFirestore(app, { ignoreUndefinedProperties: true, localCache: fsM.persistentLocalCache({ tabManager: fsM.persistentMultipleTabManager() }) });
  } catch { fs = fsM.getFirestore(app); }
  const F = fsM;
  const toQuery = (path, opts = {}) => {
    const parts = [F.collection(fs, path)];
    for (const [f, op, v] of opts.where || []) parts.push(F.where(f, op, v));
    return parts.length > 1 ? F.query(...parts) : parts[0];
  };
  const fixDel = (data) => {
    if (!data || typeof data !== 'object') return data;
    const out = Array.isArray(data) ? [] : {};
    for (const [k, v] of Object.entries(data)) out[k] = v === DELETE ? F.deleteField() : isInc(v) ? F.increment(v.__inc) : v;
    return out;
  };
  const snapArr = (snap) => snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  const db = {
    mode: 'firebase',
    DELETE,
    INC,
    newId: (path = 'x') => F.doc(F.collection(fs, path)).id,
    watch(path, opts, cb, onErr) {
      return F.onSnapshot(toQuery(path, opts), (s) => cb(snapArr(s)), (e) => { console.error('watch', path, e); onErr?.(e); });
    },
    watchDoc(path, id, cb, onErr) {
      return F.onSnapshot(F.doc(fs, path, id), (d) => cb(d.exists() ? { id: d.id, ...d.data() } : null), (e) => { console.error('watchDoc', path, e); onErr?.(e); });
    },
    async list(path, opts) { return snapArr(await F.getDocs(toQuery(path, opts))); },
    async get(path, id) { const d = await F.getDoc(F.doc(fs, path, id)); return d.exists() ? { id: d.id, ...d.data() } : null; },
    async set(path, id, data, o = {}) { await F.setDoc(F.doc(fs, path, id), fixDel(data), o.merge ? { merge: true } : {}); return id; },
    async add(path, data) { const r = await F.addDoc(F.collection(fs, path), data); return r.id; },
    async update(path, id, data) { await F.updateDoc(F.doc(fs, path, id), fixDel(data)); },
    async del(path, id) { await F.deleteDoc(F.doc(fs, path, id)); },
    async createIfMissing(path, id, data) {
      const ref = F.doc(fs, path, id);
      return F.runTransaction(fs, async (tx) => { const d = await tx.get(ref); if (d.exists()) return false; tx.set(ref, fixDel(data)); return true; });
    },
    async batch(ops) {
      // "create" = só se ainda não existe (travas de horário). Logado: transação, que falha se outro aparelho criou antes.
      if (auth.currentUser && ops.some((o) => o.op === 'create') && ops.length <= 450) {
        return F.runTransaction(fs, async (tx) => {
          const cr = ops.filter((o) => o.op === 'create');
          const snaps = await Promise.all(cr.map((o) => tx.get(F.doc(fs, o.path, o.id))));
          if (snaps.some((d) => d.exists())) { const e = new Error('Horário já ocupado'); e.code = 'permission-denied'; throw e; }
          for (const o of ops) {
            const ref = F.doc(fs, o.path, o.id);
            if (o.op === 'delete') tx.delete(ref);
            else if (o.op === 'update') tx.update(ref, fixDel(o.data));
            else tx.set(ref, fixDel(o.data), o.merge ? { merge: true } : {});
          }
        });
      }
      // Firestore limita 500 operações por lote
      for (let i = 0; i < ops.length; i += 450) {
        const b = F.writeBatch(fs);
        for (const o of ops.slice(i, i + 450)) {
          const ref = F.doc(fs, o.path, o.id);
          if (o.op === 'delete') b.delete(ref);
          else if (o.op === 'update') b.update(ref, fixDel(o.data));
          else b.set(ref, fixDel(o.data), o.merge ? { merge: true } : {});
        }
        await b.commit();
      }
    },
  };

  const A = authM;
  const auth = A.getAuth(app);
  try { auth.languageCode = 'pt'; } catch {}
  let secondary = null;
  const authApi = {
    mode: 'firebase',
    get currentUser() { return auth.currentUser; },
    onChange(cb) { return A.onAuthStateChanged(auth, cb); },
    signIn: (e, p) => A.signInWithEmailAndPassword(auth, e.trim(), p),
    signOut: () => A.signOut(auth),
    resetPassword: (e) => A.sendPasswordResetEmail(auth, e.trim()),
    async changePassword(oldPass, newPass) {
      const u = auth.currentUser;
      await A.reauthenticateWithCredential(u, A.EmailAuthProvider.credential(u.email, oldPass));
      await A.updatePassword(u, newPass);
    },
    // Cria login de funcionária sem derrubar a sessão da administradora (app secundário)
    async createAccount(email, pass) {
      if (!secondary) secondary = appM.initializeApp(firebaseConfig, 'secundario');
      const a2 = A.getAuth(secondary);
      const cred = await A.createUserWithEmailAndPassword(a2, email.trim(), pass);
      const id = cred.user.uid;
      await A.signOut(a2);
      return id;
    },
  };
  return { db, auth: authApi };
}

let _inst = null;
export async function initData() {
  if (_inst) return _inst;
  if (DEMO) {
    const db = makeLocalDb();
    const auth = makeLocalAuth(db);
    _inst = { db, auth, demo: true };
  } else {
    const fb = await makeFirebase();
    _inst = { ...fb, demo: false };
  }
  return _inst;
}

export function friendlyError(e) {
  const c = e?.code || '';
  const map = {
    'auth/invalid-credential': 'E-mail ou senha incorretos.',
    'auth/wrong-password': 'Senha incorreta.',
    'auth/user-not-found': 'Usuário não encontrado.',
    'auth/invalid-email': 'E-mail inválido.',
    'auth/too-many-requests': 'Muitas tentativas. Aguarde alguns minutos.',
    'auth/email-already-in-use': 'Este e-mail já tem login.',
    'auth/weak-password': 'Senha fraca (mínimo 6 caracteres).',
    'auth/network-request-failed': 'Sem conexão com a internet.',
    'auth/requires-recent-login': 'Por segurança, saia e entre de novo antes de trocar a senha.',
    'permission-denied': 'Sem permissão para esta ação.',
    unavailable: 'Sem conexão. Tente de novo.',
  };
  return map[c] || e?.message || 'Algo deu errado.';
}
