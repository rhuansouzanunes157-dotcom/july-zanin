// Notificações no celular/computador (Web Push). O robô na VPS envia; aqui a pessoa liga neste aparelho.
// Inscrição em pushSubs/{id} (id = hash do endereço do aparelho). Chave pública em settings/push.
import { S, app } from './app.js';
import { isIOS, isStandalone } from './util.js';

export const PUSH_EVENTS = [['novo', 'Novo agendamento pelo link'], ['cancel', 'Cliente cancelou'], ['proof', 'Comprovante de Pix chegou']];
export const pushOn = () => app.has('push');
export const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
/** Situação neste aparelho: 'ios-install' | 'unsupported' | 'blocked' | 'off' | 'on' */
export async function pushState() {
  if (isIOS() && !isStandalone()) return 'ios-install';
  if (!pushSupported()) return 'unsupported';
  if (Notification.permission === 'denied') return 'blocked';
  const reg = await navigator.serviceWorker.getRegistration().catch(() => null);
  const sub = await reg?.pushManager.getSubscription().catch(() => null);
  return sub ? 'on' : 'off';
}
const b64u = (s) => { const p = '='.repeat((4 - (s.length % 4)) % 4); const r = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(r, (c) => c.charCodeAt(0)); };
async function subId(endpoint) {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(endpoint));
  return [...new Uint8Array(h)].slice(0, 16).map((b) => b.toString(16).padStart(2, '0')).join('');
}
function myDefaults() {
  const ev = { novo: true, cancel: true, proof: app.can('finance') };
  return ev;
}
/** Liga neste aparelho. Retorna mensagem de erro ou null. */
export async function enablePush(events = myDefaults()) {
  if (S.demo) {
    const perm = 'Notification' in window ? await Notification.requestPermission() : 'denied';
    if (perm !== 'granted') return 'As notificações foram bloqueadas neste navegador.';
    try { localStorage.setItem('jz_demo_push', JSON.stringify(events)); } catch {}
    return null;
  }
  const cfg = await S.db.get('settings', 'push').catch(() => null);
  if (!cfg?.publicKey) return 'O robô da VPS ainda não preparou as notificações. Confira se ele está ligado.';
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') return 'Você não permitiu as notificações. Libere nas configurações do navegador.';
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64u(cfg.publicKey) });
  const j = sub.toJSON();
  await S.db.set('pushSubs', await subId(j.endpoint), { uid: S.user.uid, endpoint: j.endpoint, keys: j.keys, events, ua: navigator.userAgent.slice(0, 160), createdAt: Date.now() });
  return null;
}
export async function disablePush() {
  if (S.demo) { try { localStorage.removeItem('jz_demo_push'); } catch {} return; }
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  if (!sub) return;
  await S.db.del('pushSubs', await subId(sub.endpoint)).catch(() => {});
  await sub.unsubscribe().catch(() => {});
}
export async function savePushEvents(events) {
  if (S.demo) { try { localStorage.setItem('jz_demo_push', JSON.stringify(events)); } catch {} return; }
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  if (sub) await S.db.update('pushSubs', await subId(sub.endpoint), { events });
}
export async function myPushEvents() {
  if (S.demo) { try { return JSON.parse(localStorage.getItem('jz_demo_push') || 'null'); } catch { return null; } }
  const reg = await navigator.serviceWorker.getRegistration().catch(() => null);
  const sub = await reg?.pushManager.getSubscription().catch(() => null);
  if (!sub) return null;
  return (await S.db.get('pushSubs', await subId(sub.endpoint)).catch(() => null))?.events || null;
}
/** Teste: no salão de verdade o robô envia; na demonstração, o próprio navegador mostra. */
export async function testPush() {
  if (S.demo) {
    const reg = await navigator.serviceWorker?.getRegistration().catch(() => null);
    const opt = { body: 'Assim chegam os avisos de novo agendamento, cancelamento e comprovante.', icon: 'assets/img/icon-192.png', badge: 'assets/img/badge-96.png' };
    if (reg) await reg.showNotification('Teste de notificação', opt); else new Notification('Teste de notificação', opt);
    return;
  }
  await S.db.add('pushTests', { uid: S.user.uid, createdAt: Date.now() });
}
