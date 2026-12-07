// format.js — Μορφοποίηση ποσών και ημερομηνιών (ελληνικά, ώρα Ελλάδας). Μία πηγή για όλη την εφαρμογή.
import { CONFIG } from '../config.js';

const nf2 = new Intl.NumberFormat(CONFIG.LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Ποσό με σύμβολο ευρώ, ελληνική μορφή: 12355 → «12.355 €», 3.5 → «3,50 €», −1395 → «−1.395 €».
 *  ΟΛΑ τα ποσά της εφαρμογής περνούν από εδώ. Πάντα δύο δεκαδικά (επιλογή χρήστη 30/11/2026): 45,00 €.
 *  Το κενό πριν το € είναι αδιάσπαστο (δεν κόβεται σε δύο γραμμές). */
export function money(n) {
  return `${nf2.format(Number(n) || 0)}\u00A0€`;
}

export const MONTHS = ['Ιανουάριος', 'Φεβρουάριος', 'Μάρτιος', 'Απρίλιος', 'Μάιος', 'Ιούνιος',
  'Ιούλιος', 'Αύγουστος', 'Σεπτέμβριος', 'Οκτώβριος', 'Νοέμβριος', 'Δεκέμβριος'];
export const MONTHS_SHORT = ['Ιαν', 'Φεβ', 'Μαρ', 'Απρ', 'Μάι', 'Ιουν', 'Ιουλ', 'Αυγ', 'Σεπ', 'Οκτ', 'Νοε', 'Δεκ'];
export const WEEKDAYS = ['Κυρ', 'Δευ', 'Τρι', 'Τετ', 'Πεμ', 'Παρ', 'Σαβ'];

/** Ημερομηνία στην ώρα Ελλάδας → { y, m (0-11), d, wd, hh, mi } */
export function athensParts(date) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: CONFIG.TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', weekday: 'short', hourCycle: 'h23',
  }).formatToParts(new Date(date));
  const g = (t) => parts.find((p) => p.type === t)?.value;
  const wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(g('weekday'));
  return { y: +g('year'), m: +g('month') - 1, d: +g('day'), wd, hh: g('hour'), mi: g('minute') };
}

/** Αρχή μήνα (ώρα Ελλάδας) ως ISO για φίλτρα: monthRange(2026, 10) → [from, to) */
export function monthRange(y, m) {
  return [athensMidnightIso(y, m, 1), athensMidnightIso(m === 11 ? y + 1 : y, (m + 1) % 12, 1)];
}

/** Μεσάνυχτα ώρας Ελλάδας μιας μέρας → ISO UTC (λαμβάνει υπόψη θερινή ώρα) */
export function athensMidnightIso(y, m, d) {
  const guess = Date.UTC(y, m, d, 0, 0);
  const p = athensParts(guess);
  const offsetH = (Date.UTC(p.y, p.m, p.d, +p.hh, +p.mi) - guess) / 3600000; // +2 ή +3
  return new Date(guess - offsetH * 3600000).toISOString();
}

/** Τιμή για <input type="datetime-local"> σε ώρα Ελλάδας */
export function toLocalInput(date) {
  const p = athensParts(date);
  const pad = (n) => String(n).padStart(2, '0');
  return `${p.y}-${pad(p.m + 1)}-${pad(p.d)}T${p.hh}:${p.mi}`;
}

/** Από <input type="datetime-local"> (ώρα Ελλάδας) → ISO UTC */
export function fromLocalInput(value) {
  const [d, t = '00:00'] = value.split('T');
  const [y, m, day] = d.split('-').map(Number);
  const [hh, mi] = t.split(':').map(Number);
  return new Date(Date.parse(athensMidnightIso(y, m - 1, day)) + (hh * 60 + mi) * 60000).toISOString();
}

/** «12,5» ή «12.5» → 12.5 (δεκτά και τα δύο) */
export function parseAmount(text) {
  const s = String(text).trim().replace(/\s/g, '');
  const normalized = s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s;
  const n = Number(normalized);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : NaN;
}

/** Όνομα για εμφάνιση: κρατά τα emoji και βάζει κενό ανάμεσα σε κείμενο και emoji («Coffee☕️» → «Coffee ☕️»).
 *  Δεν σπάει σύνθετα emoji (ZWJ), γιατί προσθέτει κενό μόνο δίπλα σε γράμμα/αριθμό. */
export const plain = (s) => String(s ?? '')
  .replace(/([\p{L}\p{N}])(\p{Extended_Pictographic})/gu, '$1 $2')
  .replace(/(\p{Extended_Pictographic}\uFE0F?)([\p{L}\p{N}])/gu, '$1 $2')
  .replace(/\s+/g, ' ').trim();
/** Όνομα χωρίς emoji (για σύγκριση/αναζήτηση) */
export const bare = (s) => String(s ?? '').replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu, '').replace(/\s+/g, ' ').trim();

// ---------------------------------------------------------------------
// Ημερομηνίες: ΠΑΝΤΑ dd/mm/yyyy (κανόνας για όλες τις εφαρμογές). Μία πηγή για όλη την εφαρμογή.
// ---------------------------------------------------------------------
const pad2 = (n) => String(n).padStart(2, '0');

/** 27/11/2026 */
export function dmy(date) {
  const p = athensParts(date);
  return `${pad2(p.d)}/${pad2(p.m + 1)}/${p.y}`;
}

/** 27/11/2026 16:40 */
export function dmyTime(date) {
  const p = athensParts(date);
  return `${dmy(date)} ${p.hh}:${p.mi}`;
}

/** Παρ 27/11/2026 · 16:40 (πεδίο ημερομηνίας στην καταχώρηση) */
export function dmyLong(date) {
  const p = athensParts(date);
  return `${WEEKDAYS[p.wd]} ${dmy(date)} · ${p.hh}:${p.mi}`;
}

/** Από τοπικό κείμενο 'YYYY-MM-DDTHH:MM:SS' (ώρα Ελλάδας, όπως στο export) → 27/11/2026 */
export function dmyFromLocalIso(s) {
  if (!s) return '';
  const [y, m, d] = s.slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
}

/** Από ημερομηνία + ώρα στην Ελλάδα → ISO UTC */
export function athensToIso(y, m, d, hh = 0, mi = 0) {
  return new Date(Date.parse(athensMidnightIso(y, m, d)) + (hh * 60 + mi) * 60000).toISOString();
}
