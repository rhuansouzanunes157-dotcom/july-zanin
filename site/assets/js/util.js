// Utilitários compartilhados (painel e página pública)

export const DOW = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
export const DOW_SHORT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
export const MONTHS = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
export const MONTHS_SHORT = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

export const PAY_METHODS = { pix: 'Pix', dinheiro: 'Dinheiro', debito: 'Débito', credito: 'Crédito', outro: 'Outro' };
export const STATUS = {
  aguardando_sinal: { label: 'Aguardando sinal', cls: 'st-sinal' },
  agendado: { label: 'Agendado', cls: 'st-agendado' },
  confirmado: { label: 'Confirmado', cls: 'st-confirmado' },
  atendimento: { label: 'Em atendimento', cls: 'st-atendimento' },
  concluido: { label: 'Concluído', cls: 'st-concluido' },
  cancelado: { label: 'Cancelado', cls: 'st-cancelado' },
  faltou: { label: 'Faltou', cls: 'st-faltou' },
};
export const ACTIVE_STATUSES = ['agendado', 'confirmado', 'atendimento', 'concluido'];

// ---------- texto / html ----------
export function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
export function norm(s) {
  return String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}
export function initials(name) {
  const p = String(name || '?').trim().split(/\s+/);
  return ((p[0]?.[0] || '') + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase();
}
export function firstName(name) {
  return String(name || '').trim().split(/\s+/)[0] || '';
}

// ---------- dinheiro ----------
const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
export function money(v) { return BRL.format(Number(v) || 0); }
export function parseMoney(s) {
  if (typeof s === 'number') return s;
  const t = String(s ?? '').replace(/[^\d,.-]/g, '');
  if (!t) return 0;
  // aceita 1.234,56 / 1234,56 / 1234.56
  const n = t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t;
  const v = parseFloat(n);
  return isFinite(v) ? Math.round(v * 100) / 100 : 0;
}
export function round2(v) { return Math.round((Number(v) || 0) * 100) / 100; }
export function pct(v) { return `${(Number(v) || 0).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`; }

// ---------- telefone ----------
export function phoneDigits(s) { return String(s ?? '').replace(/\D/g, ''); }
// Chave canônica: só dígitos com DDI 55 (ex.: 5511999998888)
export function phoneKey(s) {
  let d = phoneDigits(s);
  if (!d) return '';
  if (d.startsWith('0')) d = d.replace(/^0+/, '');
  if (d.length === 10 || d.length === 11) d = '55' + d;
  return d;
}
export function phoneFmt(s) {
  let d = phoneDigits(s);
  if (d.startsWith('55') && d.length > 11) d = d.slice(2);
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return s || '';
}
const DDDS = new Set('11 12 13 14 15 16 17 18 19 21 22 24 27 28 31 32 33 34 35 37 38 41 42 43 44 45 46 47 48 49 51 53 54 55 61 62 63 64 65 66 67 68 69 71 73 74 75 77 79 81 82 83 84 85 86 87 88 89 91 92 93 94 95 96 97 98 99'.split(' '));
/** Celular/fixo do Brasil: DDD existente; com 9 dígitos começa com 9; com 8 dígitos começa de 2 a 9. Sem números repetidos (99999-9999). */
export function phoneValid(s) {
  const k = phoneKey(s);
  if (!/^55\d{10,11}$/.test(k)) return false;
  const ddd = k.slice(2, 4), n = k.slice(4);
  if (!DDDS.has(ddd)) return false;
  if (n.length === 9 && n[0] !== '9') return false;
  if (n.length === 8 && !/[2-9]/.test(n[0])) return false;
  if (/^(\d)\1+$/.test(n) || /^9?(\d)\1{7}$/.test(n)) return false;
  return true;
}
/** Nome e sobrenome de verdade: 2+ palavras, só letras, sem sequência de teclado. Devolve mensagem de erro ou ''. */
export function nameProblem(raw) {
  const name = String(raw || '').trim().replace(/\s+/g, ' ');
  if (name.length < 5) return 'Digite seu nome e sobrenome.';
  if (name.length > 60) return 'Nome muito longo.';
  if (!/^[A-Za-zÀ-ÖØ-öø-ÿ' .-]+$/.test(name)) return 'Use só letras no nome.';
  const words = name.split(' ').filter((w) => w.replace(/[.'-]/g, '').length);
  if (words.length < 2) return 'Digite também o sobrenome.';
  if (new Set(words.map((w) => norm(w))).size === 1) return 'Confira seu nome e sobrenome.';
  const small = new Set(['da', 'de', 'do', 'das', 'dos', 'e', 'di', 'du']);
  for (const w0 of words) {
    const w = norm(w0).replace(/[^a-z]/g, '');
    if (small.has(w)) continue;
    if (w.length < 2 || w.length > 20) return 'Confira seu nome e sobrenome.';
    if (!/[aeiouy]/.test(w)) return 'Confira seu nome e sobrenome.';
    if (/(.)\1\1/.test(w)) return 'Confira seu nome e sobrenome.';
    if (/[^aeiouyh]{4}/.test(w)) return 'Confira seu nome e sobrenome.';
    if (/(..+)\1\1/.test(w)) return 'Confira seu nome e sobrenome.';
  }
  if (/^(teste?|test|asdf|qwer|aaa|xxx|fulan[oa])\b/i.test(norm(name))) return 'Digite seu nome de verdade.';
  return '';
}
export const nameClean = (raw) => String(raw || '').trim().replace(/\s+/g, ' ').toLowerCase().replace(/(^|[\s'-])([a-zà-ÿ])/g, (m, a, b) => a + b.toUpperCase()).replace(/ (Da|De|Do|Das|Dos|E) /g, (m) => m.toLowerCase());
export function maskPhoneInput(el) {
  el.addEventListener('input', () => {
    let d = phoneDigits(el.value).slice(0, 11);
    let out = d;
    if (d.length > 2) out = `(${d.slice(0, 2)}) ${d.slice(2)}`;
    if (d.length > 7) out = `(${d.slice(0, 2)}) ${d.slice(2, d.length === 11 ? 7 : 6)}-${d.slice(d.length === 11 ? 7 : 6)}`;
    el.value = out;
  });
}
export function waLink(phone, text = '') {
  return `https://wa.me/${phoneKey(phone)}${text ? `?text=${encodeURIComponent(text)}` : ''}`;
}

// ---------- datas (sempre no fuso local do aparelho; datas como 'YYYY-MM-DD') ----------
const pad = (n) => String(n).padStart(2, '0');
export function ymd(d = new Date()) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
export function today() { return ymd(new Date()); }
export function parseYmd(s) { const [y, m, d] = String(s).split('-').map(Number); return new Date(y, m - 1, d); }
export function addDays(s, n) { const d = parseYmd(s); d.setDate(d.getDate() + n); return ymd(d); }
export function addMonths(s, n) { const d = parseYmd(s); d.setDate(1); d.setMonth(d.getMonth() + n); return ymd(d); }
export function monthStart(s) { return s.slice(0, 8) + '01'; }
export function monthEnd(s) { const d = parseYmd(monthStart(s)); d.setMonth(d.getMonth() + 1); d.setDate(0); return ymd(d); }
export function weekStart(s, firstDow = 0) { const d = parseYmd(s); const diff = (d.getDay() - firstDow + 7) % 7; d.setDate(d.getDate() - diff); return ymd(d); }
export function dow(s) { return parseYmd(s).getDay(); }
export function daysBetween(a, b) { return Math.round((parseYmd(b) - parseYmd(a)) / 86400000); }
export function fmtDate(s, opts = {}) {
  if (!s) return '';
  const d = parseYmd(s);
  if (opts.long) return `${DOW[d.getDay()]}, ${d.getDate()} de ${MONTHS[d.getMonth()].toLowerCase()}`;
  if (opts.short) return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}`;
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
}
export function fmtDateRel(s) {
  const t = today();
  if (s === t) return 'Hoje';
  if (s === addDays(t, 1)) return 'Amanhã';
  if (s === addDays(t, -1)) return 'Ontem';
  const d = parseYmd(s);
  return `${DOW_SHORT[d.getDay()]}, ${pad(d.getDate())}/${pad(d.getMonth() + 1)}`;
}
export function monthLabel(s) { const d = parseYmd(s); return `${MONTHS[d.getMonth()]} ${d.getFullYear()}`; }
export function toMin(hhmm) { if (!hhmm) return 0; const [h, m] = String(hhmm).split(':').map(Number); return h * 60 + (m || 0); }
export function toHHMM(min) { min = Math.max(0, Math.round(min)); return `${pad(Math.floor(min / 60) % 24)}:${pad(min % 60)}`; }
export function nowMin() { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); }
export function fmtDuration(min) {
  min = Number(min) || 0;
  const h = Math.floor(min / 60), m = min % 60;
  if (!h) return `${m} min`;
  return m ? `${h}h${pad(m)}` : `${h}h`;
}
export function birthdayKey(b) { // aceita 'YYYY-MM-DD' ou 'MM-DD'
  if (!b) return '';
  const s = String(b);
  return s.length >= 10 ? s.slice(5, 10) : s.slice(0, 5);
}
export function age(b) {
  if (!b || String(b).length < 10) return null;
  const d = parseYmd(b), n = new Date();
  let a = n.getFullYear() - d.getFullYear();
  if (n.getMonth() < d.getMonth() || (n.getMonth() === d.getMonth() && n.getDate() < d.getDate())) a--;
  return a;
}
export function tsToDate(ts) {
  if (!ts) return null;
  if (ts instanceof Date) return ts;
  if (typeof ts === 'number') return new Date(ts);
  if (typeof ts.toDate === 'function') return ts.toDate();
  if (ts.seconds != null) return new Date(ts.seconds * 1000);
  const d = new Date(ts);
  return isNaN(d) ? null : d;
}
export function fmtDateTime(ts) {
  const d = tsToDate(ts);
  if (!d) return '';
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// ---------- mensagens (modelos com {variaveis}) ----------
export function renderTemplate(tpl, vars) {
  return String(tpl || '').replace(/\{(\w+)\}/g, (m, k) => (vars[k] != null ? String(vars[k]) : m));
}
export function apptVars(a, salon = {}, extra = {}) {
  return {
    nome: firstName(a.clientName),
    nome_completo: a.clientName || '',
    servico: a.serviceName || '',
    profissional: a.professionalName || '',
    data: fmtDate(a.date),
    dia_semana: a.date ? DOW[dow(a.date)].toLowerCase() : '',
    hora: a.start || '',
    valor: a.price != null ? money(a.price) : '',
    salao: salon.name || '',
    endereco: salon.address || '',
    telefone_salao: phoneFmt(salon.phone || ''),
    link: salon.bookingUrl || '',
    ...extra,
  };
}

// ---------- diversos ----------
export function uid(n = 20) {
  const c = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let s = '';
  const a = crypto.getRandomValues(new Uint8Array(n));
  for (const x of a) s += c[x % c.length];
  return s;
}
export function debounce(fn, ms = 200) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }
export function groupBy(arr, fn) { const m = new Map(); for (const x of arr) { const k = fn(x); if (!m.has(k)) m.set(k, []); m.get(k).push(x); } return m; }
export function sum(arr, fn = (x) => x) { return arr.reduce((s, x) => s + (Number(fn(x)) || 0), 0); }
export function sortBy(arr, ...keys) {
  return [...arr].sort((a, b) => {
    for (const k of keys) {
      const desc = k.startsWith('-'); const f = desc ? k.slice(1) : k;
      const va = a[f] ?? '', vb = b[f] ?? '';
      if (va < vb) return desc ? 1 : -1;
      if (va > vb) return desc ? -1 : 1;
    }
    return 0;
  });
}
export function downloadFile(name, content, type = 'application/json') {
  const blob = content instanceof Blob ? content : new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 1000);
}
export function toCSV(rows) {
  const q = (v) => { const s = String(v ?? ''); return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return '﻿' + rows.map((r) => r.map(q).join(';')).join('\n');
}
export const PRO_COLORS = ['#E07A9B', '#9B7AE0', '#5FA8D3', '#4DB6AC', '#F0A35E', '#C77DBA', '#7FB069', '#E57373', '#8D99AE', '#D4A373'];

// ---------- imagens (fotos antes/depois) ----------
// Reduz a foto no próprio aparelho antes de salvar (cabe no Firestore e carrega rápido).
// Gira a foto conforme o EXIF (foto deitada do celular) e converte HEIC quando o navegador sabe abrir.
export const isHeic = (file) => /hei[cf]$/i.test(file?.type || '') || /\.hei[cf]$/i.test(file?.name || '');
export async function compressImage(file, { max = 1600, quality = 0.78, maxBytes = 220000 } = {}) {
  let img = null;
  if (window.createImageBitmap) { try { img = await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch { img = null; } }
  if (!img) {
    const src = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(file); });
    img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error(isHeic(file) ? 'Esta foto está em HEIC e este navegador não abre esse formato. No iPhone, escolha pela galeria (o iPhone converte sozinho) ou ajuste Ajustes > Câmera > Formatos > Mais compatível.' : 'Arquivo de imagem inválido')); i.src = src; });
  }
  const nw = img.naturalWidth || img.width, nh = img.naturalHeight || img.height;
  const scale = Math.min(1, max / Math.max(nw, nh));
  const w = Math.max(1, Math.round(nw * scale)), h = Math.max(1, Math.round(nh * scale));
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  const ctx = cv.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h); ctx.drawImage(img, 0, 0, w, h);
  const enc = (q) => { const d = cv.toDataURL('image/webp', q); return d.startsWith('data:image/webp') ? d : cv.toDataURL('image/jpeg', q); };
  let q = quality, out = enc(q);
  while (out.length * 0.75 > maxBytes && q > 0.3) { q -= 0.1; out = enc(q); }
  img.close?.();
  return { data: out, w, h, bytes: Math.round(out.length * 0.75) };
}

// ---------- app instalável (PWA) ----------
export function registerSW() {
  if (!('serviceWorker' in navigator) || location.protocol === 'file:' || window.self !== window.top) return;
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}
let installEvt = null;
const installCbs = new Set();
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e; installCbs.forEach((f) => f(true)); });
  window.addEventListener('appinstalled', () => { installEvt = null; installCbs.forEach((f) => f(false)); });
}
export const isStandalone = () => window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;
export const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export function canInstall() { return !!installEvt; }
export function onInstallChange(f) { installCbs.add(f); return () => installCbs.delete(f); }
export async function promptInstall() {
  if (!installEvt) return false;
  installEvt.prompt();
  const r = await installEvt.userChoice.catch(() => null);
  installEvt = null; installCbs.forEach((f) => f(false));
  return r?.outcome === 'accepted';
}
