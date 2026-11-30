// =====================================================================
// push.js — Ενεργοποίηση push ειδοποιήσεων σε αυτή τη συσκευή.
//   iPhone/iPad: δουλεύει ΜΟΝΟ όταν η εφαρμογή έχει μπει στην αρχική οθόνη (iOS 16.4+).
//   Η εγγραφή: άδεια → PushManager.subscribe(VAPID) → money.push_subscriptions.
// =====================================================================
import { pushApi } from './db.js';
import { logInfo, logWarn } from './log.js';

const isIos = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const standalone = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

/** Κατάσταση για την οθόνη: unsupported | needs-home-screen | denied | off | on */
export async function pushState() {
  if (isIos() && !standalone()) return 'needs-home-screen';
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  const reg = await navigator.serviceWorker.ready;
  return (await reg.pushManager.getSubscription()) ? 'on' : 'off';
}

/** «iPhone · Safari» κ.λπ. — μόνο για να ξεχωρίζουν οι συσκευές στη λίστα */
function deviceName() {
  const ua = navigator.userAgent;
  const dev = /iPad/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) ? 'iPad'
    : /iPhone/.test(ua) ? 'iPhone' : /Android/.test(ua) ? 'Android' : /Mac/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : 'Συσκευή';
  const br = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : '';
  return [dev, standalone() ? 'εφαρμογή' : br].filter(Boolean).join(' · ');
}

const b64ToBytes = (b64) => {
  const s = atob((b64 + '='.repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
};

/** Ενεργοποίηση (ζητά άδεια). Επιστρέφει την κατάσταση μετά. */
export async function enablePush() {
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') { logWarn('ui.push', 'Άρνηση άδειας', { perm }); return pushState(); }
  const reg = await navigator.serviceWorker.ready;
  const key = await pushApi.publicKey();
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(key) });
  await pushApi.save(sub, deviceName());
  logInfo('ui.push', 'Ενεργοποίηση ειδοποιήσεων', { device: deviceName() });
  return 'on';
}

export async function disablePush() {
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.getSubscription();
  if (sub) { await pushApi.remove(sub.endpoint).catch(() => {}); await sub.unsubscribe(); }
  logInfo('ui.push', 'Απενεργοποίηση ειδοποιήσεων');
  return 'off';
}
