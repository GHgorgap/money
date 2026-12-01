// =====================================================================
// ui.js — Κοινά εργαλεία οθόνης: δημιουργία στοιχείων, μηνύματα, εικονίδια.
// Όλες οι οθόνες χτίζονται με το h(), ώστε να μην υπάρχει innerHTML με δεδομένα
// χρήστη (ασφάλεια απέναντι σε XSS).
// =====================================================================

/** h('div', { class: 'x', onClick: fn }, 'κείμενο', παιδί…) */
export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k === 'html') el.innerHTML = v;          // ΜΟΝΟ για στατικά εικονίδια SVG της εφαρμογής
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

/** Σύντομο μήνυμα στο κάτω μέρος. type: info | error | ok */
export function toast(text, type = 'info', ms = 2600) {
  const el = h('div', { class: `toast toast-${type}`, role: 'status' }, text);
  document.body.append(el);
  requestAnimationFrame(() => el.classList.add('show'));
  setTimeout(() => { el.classList.remove('show'); setTimeout(() => el.remove(), 300); }, ms);
}

/** Μήνυμα με κουμπί ενέργειας (π.χ. «Αναίρεση»). Η ενέργεια τρέχει το πολύ μία φορά. */
export function toastAction(text, label, onAction, ms = 5000) {
  document.querySelectorAll('.toast-action').forEach((t) => t.remove());   // ένα κάθε φορά
  let done = false;
  const close = () => { el.classList.remove('show'); setTimeout(() => el.remove(), 300); };
  const el = h('div', { class: 'toast toast-action', role: 'status' },
    h('span', {}, text),
    h('button', { class: 'toast-btn', onClick: () => { if (done) return; done = true; close(); onAction(); } }, label));
  document.body.append(el);
  requestAnimationFrame(() => el.classList.add('show'));
  setTimeout(close, ms);
}

/** Ερώτηση επιβεβαίωσης χωρίς browser dialog (δεν μπλοκάρει) */
export function confirmBox(text, okLabel = 'Ναι') {
  return new Promise((resolve) => {
    const close = (v) => { wrap.remove(); resolve(v); };
    const wrap = h('div', { class: 'modal-wrap', onClick: (e) => e.target === wrap && close(false) },
      h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true' },
        h('p', {}, text),
        h('div', { class: 'modal-actions' },
          h('button', { class: 'btn', onClick: () => close(false) }, 'Άκυρο'),
          h('button', { class: 'btn btn-primary', onClick: () => close(true) }, okLabel))));
    document.body.append(wrap);
  });
}

/** Εκτελεί async ενέργεια με μήνυμα σφάλματος στον χρήστη (το log το κάνει ήδη το db.js).
 *  Επιτυχία → το αποτέλεσμα (ή true αν δεν επέστρεψε τίποτα). Αποτυχία → undefined. */
export async function guard(fn, okText) {
  try {
    const r = await fn();
    if (r?.queued) toast('Αποθηκεύτηκε χωρίς σύνδεση — θα σταλεί αργότερα', 'info');
    else if (okText) toast(okText, 'ok');
    return r ?? true;
  } catch (e) {
    toast(e.message, 'error', 4000);
    return undefined;
  }
}

// Στατικά εικονίδια (stroke SVG)
const svg = (d, extra = '') => `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" ${extra}>${d}</svg>`;
export const ICON = {
  lock: svg('<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>'),
  list: svg('<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h4"/>'),
  stats: svg('<path d="M4 20V10M10 20V4M16 20v-8M22 20H2"/>'),
  accounts: svg('<ellipse cx="12" cy="6" rx="8" ry="3"/><path d="M4 6v6c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6"/>'),
  more: svg('<circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/>'),
  mic: svg('<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3M9 21h6"/>'),
  plus: svg('<path d="M12 5v14M5 12h14"/>', 'stroke-width="2.4"'),
  search: svg('<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>'),
  left: svg('<path d="M15 18l-6-6 6-6"/>'),
  up: svg('<path d="M6 15l6-6 6 6"/>'),
  down: svg('<path d="M6 9l6 6 6-6"/>'),
  right: svg('<path d="M9 18l6-6-6-6"/>'),
  close: svg('<path d="M6 6l12 12M18 6L6 18"/>'),
  eye: svg('<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'),
  eyeOff: svg('<path d="M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.1 4M6.6 6.6A17 17 0 0 0 2 12s3.5 7 10 7c1.6 0 3-.4 4.3-1"/>'),
  repeat: svg('<path d="M17 2l4 4-4 4"/><path d="M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4"/><path d="M21 13v2a3 3 0 0 1-3 3H3"/>'),
  trash: svg('<path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/>'),
  cloudOff: svg('<path d="M3 3l18 18M17.5 17.5H7a5 5 0 0 1-1.3-9.8M9.6 5.3A6 6 0 0 1 18 10a4 4 0 0 1 2.6 6.6"/>'),
};

/** Αντικαθιστά τα περιεχόμενα ενός στοιχείου, αγνοώντας null/false (το DOM append θα έγραφε «null») */
export function put(el, ...children) {
  el.replaceChildren(...children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}
