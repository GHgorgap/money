// =====================================================================
// lock.js — Κλείδωμα εφαρμογής με Face ID / Touch ID / κωδικό συσκευής (WebAuthn, passkey της συσκευής).
//   * Ενεργοποίηση ανά συσκευή (Περισσότερα → Κλείδωμα). Δημιουργεί ένα κλειδί «Οικονομικά» στη συσκευή.
//   * Ζητείται σε κάθε άνοιγμα της εφαρμογής και κάθε φορά που επιστρέφεις σε αυτήν
//     (εκτός αν έλειψες λιγότερο από GRACE_MS — π.χ. μια ματιά σε ειδοποίηση).
//   * Αποτυχία/ακύρωση → ξανά δοκιμή ή «Σύνδεση με κωδικό» (αποσύνδεση → email & κωδικός).
// Δεν αλλάζει τίποτα στη βάση ή στη σύνδεση Supabase: είναι πύλη μπροστά από την οθόνη.
// =====================================================================
import { h, ICON } from './ui.js';
import { auth } from './db.js';
import { logInfo, logWarn } from './log.js';

const KEY = 'money.lock';
const GRACE_MS = 15_000;
const rnd = (n) => crypto.getRandomValues(new Uint8Array(n));
const toB64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const fromB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const saved = () => { try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { return null; } };

export const lockSupported = async () =>
  !!window.PublicKeyCredential && await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable().catch(() => false);
export const lockEnabled = () => !!saved()?.id;

/** Ενεργοποίηση: δημιουργεί κλειδί συσκευής (ζητά Face ID). */
export async function enableLock(email) {
  const cred = await navigator.credentials.create({ publicKey: {
    challenge: rnd(32),
    rp: { name: 'Οικονομικά', id: location.hostname },
    user: { id: rnd(16), name: email || 'money', displayName: 'Οικονομικά' },
    pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
    authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'preferred' },
    timeout: 60_000,
  } });
  localStorage.setItem(KEY, JSON.stringify({ id: toB64(cred.rawId), at: Date.now() }));
  logInfo('ui.lock', 'Ενεργοποίηση κλειδώματος');
}
export function disableLock() { localStorage.removeItem(KEY); logInfo('ui.lock', 'Απενεργοποίηση κλειδώματος'); }

/** Έλεγχος ταυτότητας (Face ID). true αν πέτυχε. */
async function verify() {
  const s = saved();
  if (!s) return true;
  try {
    await navigator.credentials.get({ publicKey: {
      challenge: rnd(32), rpId: location.hostname, userVerification: 'required', timeout: 60_000,
      allowCredentials: [{ type: 'public-key', id: fromB64(s.id), transports: ['internal'] }],
    } });
    return true;
  } catch (e) {
    logWarn('ui.lock', 'Αποτυχία ξεκλειδώματος', { error: e.name });
    return false;
  }
}

let overlay = null;
/** Κλειδώνει (αν είναι ενεργό) και περιμένει ξεκλείδωμα */
export function lockNow() {
  if (!lockEnabled() || overlay) return Promise.resolve();
  return new Promise((resolve) => {
    const msg = h('p', { class: 'lock-msg' }, '');
    const tryUnlock = async () => {
      msg.textContent = '';
      if (await verify()) { overlay.remove(); overlay = null; resolve(); }
      else msg.textContent = 'Δεν έγινε ξεκλείδωμα. Δοκίμασε ξανά.';
    };
    overlay = h('div', { class: 'lock', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Κλειδωμένο' },
      h('div', { class: 'lock-box' },
        h('span', { class: 'lock-icon', html: ICON.lock }),
        h('h2', {}, 'Οικονομικά'),
        h('button', { class: 'btn btn-primary', onClick: tryUnlock }, 'Ξεκλείδωμα με Face ID'),
        msg,
        h('button', { class: 'btn ghost small', onClick: async () => { disableLock(); await auth.signOut(); location.reload(); } }, 'Σύνδεση με κωδικό')));
    document.body.append(overlay);
    tryUnlock();      // αυτόματα (όπου ο browser το επιτρέπει χωρίς πάτημα)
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
