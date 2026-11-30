// =====================================================================
// lock.js — Κλείδωμα εφαρμογής με Face ID / Touch ID / κωδικό συσκευής (WebAuthn, passkey της συσκευής).
//   * Ενεργοποίηση ανά συσκευή (Περισσότερα → Κλείδωμα). Δημιουργεί ένα κλειδί «Οικονομικά» στη συσκευή.
//   * Ζητείται σε κάθε άνοιγμα της εφαρμογής και κάθε φορά που επιστρέφεις σε αυτήν
//     (εκτός αν έλειψες λιγότερο από GRACE_MS — π.χ. μια ματιά σε ειδοποίηση).
//   * Αποτυχία/ακύρωση → ξανά δοκιμή, PIN (αν έχει οριστεί) ή «Σύνδεση με κωδικό» (αποσύνδεση → email & κωδικός).
//   * PIN 6 ψηφίων: εφεδρικό για όταν δεν δουλεύει το Face ID (ή μόνο του, σε συσκευή χωρίς Face ID).
//     Κρατιέται μόνο ως PBKDF2 hash στη συσκευή. PIN_MAX_FAILS λάθη στη σειρά → αποσύνδεση.
// Δεν αλλάζει τίποτα στη βάση ή στη σύνδεση Supabase: είναι πύλη μπροστά από την οθόνη.
// =====================================================================
import { h, ICON } from './ui.js';
import { auth } from './db.js';
import { logInfo, logWarn } from './log.js';

const KEY = 'money.lock';
const PIN_KEY = 'money.lock.pin';
const GRACE_MS = 15_000;
const PIN_LEN = 6, PIN_MAX_FAILS = 5, PIN_ITER = 150_000;
const rnd = (n) => crypto.getRandomValues(new Uint8Array(n));
const toB64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const fromB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const saved = () => { try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { return null; } };
const savedPin = () => { try { return JSON.parse(localStorage.getItem(PIN_KEY) || 'null'); } catch { return null; } };

/** PBKDF2-SHA256(pin, salt) → base64 */
async function pinHash(pin, salt) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  return toB64(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: PIN_ITER }, key, 256));
}
export const pinEnabled = () => !!savedPin()?.hash;
export const PIN_LENGTH = PIN_LEN;
export async function setPin(pin) {
  if (!new RegExp(`^\\d{${PIN_LEN}}$`).test(pin)) throw new Error(`Το PIN πρέπει να έχει ${PIN_LEN} ψηφία`);
  const salt = rnd(16);
  localStorage.setItem(PIN_KEY, JSON.stringify({ salt: toB64(salt), hash: await pinHash(pin, salt), fails: 0 }));
  logInfo('ui.lock', 'Ορισμός PIN');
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

export const lockSupported = async () =>
  !!window.PublicKeyCredential && await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable().catch(() => false);
export const faceEnabled = () => !!saved()?.id;
export const lockEnabled = () => faceEnabled() || pinEnabled();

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
  if (!s) return false;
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
/** Πλήρης έξοδος: σβήνει κλείδωμα & PIN της συσκευής και ζητά email & κωδικό */
async function signOutAll() { disableLock(); removePin(); await auth.signOut(); location.reload(); }

/** Κλειδώνει (αν είναι ενεργό) και περιμένει ξεκλείδωμα */
export function lockNow() {
  if (!lockEnabled() || overlay) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => { overlay.remove(); overlay = null; resolve(); };
    const msg = h('p', { class: 'lock-msg' }, '');
    const pinIn = h('input', { class: 'pin-input', type: 'password', inputmode: 'numeric', pattern: '[0-9]*', maxlength: String(PIN_LEN),
      autocomplete: 'off', 'aria-label': 'PIN', placeholder: '••••••',
      onInput: async (e) => {
        const v = e.target.value.replace(/\D/g, '').slice(0, PIN_LEN);
        e.target.value = v;
        if (v.length < PIN_LEN) return;
        const r = await checkPin(v);
        if (r === 'ok') return done();
        e.target.value = '';
        if (r === 'locked') { msg.textContent = 'Πολλά λάθη — σύνδεση με email & κωδικό.'; setTimeout(signOutAll, 1200); return; }
        msg.textContent = `Λάθος PIN (απομένουν ${PIN_MAX_FAILS - savedPin().fails}).`;
      } });
    const pinBox = h('div', { class: 'pin-box', hidden: faceEnabled() }, pinIn);
    const showPin = () => { pinBox.hidden = false; pinBtn && (pinBtn.hidden = true); msg.textContent = ''; pinIn.focus(); };
    const tryFace = async () => {
      msg.textContent = '';
      if (await verify()) done();
      else msg.textContent = pinEnabled() ? 'Δεν έγινε ξεκλείδωμα. Δοκίμασε ξανά ή βάλε PIN.' : 'Δεν έγινε ξεκλείδωμα. Δοκίμασε ξανά.';
    };
    const pinBtn = faceEnabled() && pinEnabled() ? h('button', { class: 'btn', onClick: showPin }, 'Με PIN') : null;
    overlay = h('div', { class: 'lock', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Κλειδωμένο' },
      h('div', { class: 'lock-box' },
        h('span', { class: 'lock-icon', html: ICON.lock }),
        h('h2', {}, 'Οικονομικά'),
        faceEnabled() ? h('button', { class: 'btn btn-primary', onClick: tryFace }, 'Ξεκλείδωμα με Face ID') : null,
        pinBtn, pinBox, msg,
        h('button', { class: 'btn ghost small', onClick: signOutAll }, 'Σύνδεση με email & κωδικό')));
    document.body.append(overlay);
    if (faceEnabled()) tryFace();      // αυτόματα (όπου ο browser το επιτρέπει χωρίς πάτημα)
    else pinIn.focus();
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
