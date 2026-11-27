// =====================================================================
// log.js — Καταγραφή. Κάθε σημαντικό γεγονός/σφάλμα πάει:
//   1) στην κονσόλα,  2) σε τοπικό buffer (οθόνη «Logs», δουλεύει και offline),
//   3) στον πίνακα money.app_logs (όταν υπάρχει σύνδεση και login).
// Πιάνει και ΟΛΑ τα ανεπεξέργαστα σφάλματα (window.onerror / unhandledrejection).
// =====================================================================
import { CONFIG } from '../config.js';

const LOCAL_KEY = 'money.logs';
const LOCAL_MAX = 300;
let sink = null;          // συνάρτηση που γράφει στη βάση (ορίζεται από το db.js μετά το login)
const pending = [];       // logs που περιμένουν σύνδεση

function readLocal() {
  try { return JSON.parse(localStorage.getItem(LOCAL_KEY) || '[]'); } catch { return []; }
}
function writeLocal(list) {
  try { localStorage.setItem(LOCAL_KEY, JSON.stringify(list.slice(-LOCAL_MAX))); } catch { /* γεμάτο storage: αγνοούμε */ }
}

/** Ορίζει πού γράφονται τα logs στη βάση και στέλνει όσα περίμεναν. */
export function setRemoteSink(fn) {
  sink = fn;
  flushPending();
}

async function flushPending() {
  if (!sink || !navigator.onLine) return;
  while (pending.length) {
    const entry = pending[0];
    try { await sink(entry); pending.shift(); } catch { return; } // ξαναδοκιμάζουμε αργότερα
  }
}

/** Βασική συνάρτηση: level = debug|info|warn|error, source = π.χ. 'ui.entry' */
export function log(level, source, message, context = {}) {
  const entry = { level, source, message: String(message), context: safe(context),
                  app_version: CONFIG.APP_VERSION, user_agent: navigator.userAgent, at: new Date().toISOString() };
  (console[level] || console.log)(`[${source}] ${message}`, context);
  const list = readLocal(); list.push(entry); writeLocal(list);
  if (level !== 'debug') { pending.push(entry); flushPending(); }
}

export const logInfo  = (src, msg, ctx) => log('info', src, msg, ctx);
export const logWarn  = (src, msg, ctx) => log('warn', src, msg, ctx);
export const logError = (src, err, ctx = {}) =>
  log('error', src, err?.message || String(err), { ...ctx, stack: err?.stack, code: err?.code, details: err?.details, hint: err?.hint });

export const localLogs = () => readLocal().reverse();
export const clearLocalLogs = () => writeLocal([]);

// Το context πρέπει να είναι JSON· κόβουμε κυκλικές αναφορές και τεράστια κείμενα
function safe(obj) {
  try {
    const s = JSON.stringify(obj, (k, v) => (typeof v === 'string' && v.length > 2000 ? v.slice(0, 2000) + '…' : v));
    return s ? JSON.parse(s) : {};
  } catch { return { note: 'context δεν σειριοποιείται' }; }
}

// Ανεπεξέργαστα σφάλματα
window.addEventListener('error', (e) => logError('window.error', e.error || e.message, { file: e.filename, line: e.lineno }));
window.addEventListener('unhandledrejection', (e) => logError('window.promise', e.reason));
window.addEventListener('online', flushPending);
