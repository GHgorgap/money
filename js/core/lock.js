// =====================================================================
// lock.js — Κλείδωμα εφαρμογής με PIN 4 ή 6 ψηφίων (επιλογή χρήστη, ανά συσκευή).
//   * Ζητείται σε κάθε άνοιγμα και κάθε φορά που επιστρέφεις (εκτός αν έλειψες < GRACE_MS).
//   * Το PIN κρατιέται μόνο ως PBKDF2 hash στη συσκευή. PIN_MAX_FAILS λάθη στη σειρά → αποσύνδεση.
//   * Face ID ΔΕΝ χρησιμοποιείται: σε web εφαρμογή το iOS βγάζει πάντα παράθυρο «Use Passkey»
//     (απόφαση χρήστη 30/11/2026). Παλιό κλειδί Face ID σβήνεται αυτόματα.
// Δεν αλλάζει τίποτα στη βάση ή στη σύνδεση Supabase: είναι πύλη μπροστά από την οθόνη.
// =====================================================================
import { h, ICON } from './ui.js';
import { auth } from './db.js';
import { logInfo, logWarn } from './log.js';

const KEY = 'money.lock';
const PIN_KEY = 'money.lock.pin';
const GRACE_MS = 15_000;
const PIN_LENGTHS = [4, 6], PIN_MAX_FAILS = 5, PIN_ITER = 150_000;
const rnd = (n) => crypto.getRandomValues(new Uint8Array(n));
const toB64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const fromB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const savedPin = () => { try { return JSON.parse(localStorage.getItem(PIN_KEY) || 'null'); } catch { return null; } };

/** PBKDF2-SHA256(pin, salt) → base64 */
async function pinHash(pin, salt) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  return toB64(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: PIN_ITER }, key, 256));
}
export const pinEnabled = () => !!savedPin()?.hash;
export { PIN_LENGTHS };
/** Μήκος του αποθηκευμένου PIN (τα παλιά, πριν την επιλογή, ήταν 6) */
export const pinLength = () => savedPin()?.len || 6;
export async function setPin(pin) {
  if (!PIN_LENGTHS.includes(pin.length) || !/^\d+$/.test(pin)) throw new Error('Το PIN πρέπει να έχει 4 ή 6 ψηφία');
  const salt = rnd(16);
  localStorage.setItem(PIN_KEY, JSON.stringify({ salt: toB64(salt), hash: await pinHash(pin, salt), fails: 0, len: pin.length }));
  logInfo('ui.lock', 'Ορισμός PIN', { len: pin.length });
}
export function removePin() { localStorage.removeItem(PIN_KEY); logInfo('ui.lock', 'Αφαίρεση PIN'); }
/** Έλεγχος PIN → 'ok' | 'wrong' | 'locked' (πάρα πολλά λάθη) */
async function checkPin(pin) {
  const p = savedPin();
  if (!p) return 'wrong';
  if (await pinHash(pin, fromB64(p.salt)) === p.hash) { p.fails = 0; localStorage.setItem(PIN_KEY, JSON.stringify(p)); return 'ok'; }
  p.fails = (p.fails || 0) + 1;
  localStorage.setItem(PIN_KEY, JSON.stringify(p));
  logWarn('ui.lock', 'Λάθος PIN', { fails: p.fails });
  return p.fails >= PIN_MAX_FAILS ? 'locked' : 'wrong';
}

export const lockEnabled = () => pinEnabled();
// Παλιό κλείδωμα Face ID (έως v0.10.3): δεν χρησιμοποιείται πια
try { localStorage.removeItem(KEY); } catch { /* */ }

/** Αριθμητικό πληκτρολόγιο PIN στην οθόνη (το iPhone δεν ανοίγει πληκτρολόγιο μόνο του στο άνοιγμα).
 *  onComplete(pin) → true αν δεχτήκαμε το PIN (αλλιώς καθαρίζει και περιμένει ξανά). */
export function pinPad(onComplete, len = pinLength()) {
  let val = '';
  const dots = h('div', { class: 'pin-dots', 'aria-label': 'PIN' });
  const paint = () => dots.replaceChildren(...Array.from({ length: len }, (_, i) => h('span', { class: i < val.length ? 'on' : '' })));
  const press = async (d) => {
    if (d === 'del') val = val.slice(0, -1);
    else if (val.length < len) val += d;
    paint();
    if (val.length === len) { const v = val; val = ''; const ok = await onComplete(v); if (!ok) paint(); }
  };
  const key = (label, d, cls = '') => h('button', { type: 'button', class: `pin-key ${cls}`, 'aria-label': d === 'del' ? 'Διαγραφή' : label, onClick: () => press(d) }, label);
  paint();
  return h('div', { class: 'pin-pad' }, dots,
    h('div', { class: 'pin-keys' },
      ...'123456789'.split('').map((n) => key(n, n)), h('span'), key('0', '0'), key('⌫', 'del', 'ghost')));
}

let overlay = null;
/** Πλήρης έξοδος: σβήνει το PIN της συσκευής και ζητά email & κωδικό */
async function signOutAll() { removePin(); await auth.signOut(); location.reload(); }

/** Κλειδώνει (αν υπάρχει PIN) και περιμένει ξεκλείδωμα */
export function lockNow() {
  if (!lockEnabled() || overlay) return Promise.resolve();
  return new Promise((resolve) => {
    const msg = h('p', { class: 'lock-msg' }, '');
    const pad = pinPad(async (v) => {
      const r = await checkPin(v);
      if (r === 'ok') { overlay.remove(); overlay = null; resolve(); return true; }
      if (r === 'locked') { msg.textContent = 'Πολλά λάθη — σύνδεση με email & κωδικό.'; setTimeout(signOutAll, 1200); return false; }
      msg.textContent = `Λάθος PIN (απομένουν ${PIN_MAX_FAILS - savedPin().fails}).`;
      return false;
    });
    overlay = h('div', { class: 'lock', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Κλειδωμένο' },
      h('div', { class: 'lock-box' },
        h('span', { class: 'lock-icon', html: ICON.lock }),
        h('h2', {}, 'Οικονομικά'),
        pad, msg,
        h('button', { class: 'btn ghost small', onClick: signOutAll }, 'Ξέχασα το PIN')));
    document.body.append(overlay);
  });
}

/** Κλείδωμα όταν η εφαρμογή επιστρέφει από το παρασκήνιο */
export function watchBackground() {
  let hiddenAt = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { hiddenAt = Date.now(); return; }
    if (hiddenAt && Date.now() - hiddenAt > GRACE_MS) lockNow();
  });
}
