// =====================================================================
// period.js — Επιλεγμένη περίοδος (Εβδομάδα / Μήνας / Έτος / Περίοδος από–έως).
// Μία πηγή για Στατιστικά, κινήσεις κατηγορίας/λογαριασμού και γράφημα.
//   state.period = { unit, start, end }   start/end: 'YYYY-MM-DD' (ώρα Ελλάδας), end ΑΠΟΚΛΕΙΣΤΙΚΑ
// Ο Μήνας κρατά συγχρονισμένα τα state.y / state.m (κοινά με τις Κινήσεις).
// Οι ημερομηνίες εδώ είναι «σκέτες» μέρες: υπολογισμοί σε UTC χωρίς ώρες → χωρίς θέματα θερινής ώρας.
// =====================================================================
import { state } from './store.js';
import { MONTHS, athensMidnightIso, athensParts } from './format.js';
import { logInfo } from './log.js';

export const UNITS = [
  { id: 'week', label: 'Εβδομάδα' },
  { id: 'month', label: 'Μήνας' },
  { id: 'year', label: 'Έτος' },
  { id: 'custom', label: 'Περίοδος' },
];

// ---- βοηθητικά για 'YYYY-MM-DD'
const pad = (n) => String(n).padStart(2, '0');
export const iso = (y, m, d) => { const t = new Date(Date.UTC(y, m, d)); return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`; };
export const parts = (s) => { const [y, m, d] = s.split('-').map(Number); return { y, m: m - 1, d }; };
export const addDays = (s, n) => { const p = parts(s); return iso(p.y, p.m, p.d + n); };
const daysBetween = (a, b) => (Date.parse(`${b}T00:00Z`) - Date.parse(`${a}T00:00Z`)) / 86400000;
/** 'YYYY-MM-DD' → 'dd/mm/yyyy' */
export const dmyDay = (s) => { const p = parts(s); return `${pad(p.d)}/${pad(p.m + 1)}/${p.y}`; };
export const todayIso = () => { const p = athensParts(new Date()); return iso(p.y, p.m, p.d); };

/** Περίοδος της μονάδας που περιέχει την ημέρα day */
export function periodOf(unit, day) {
  const p = parts(day);
  if (unit === 'week') {
    const wd = (new Date(Date.UTC(p.y, p.m, p.d)).getUTCDay() + 6) % 7;   // Δευτέρα = 0
    const start = iso(p.y, p.m, p.d - wd);
    return { unit, start, end: addDays(start, 7) };
  }
  if (unit === 'year') return { unit, start: iso(p.y, 0, 1), end: iso(p.y + 1, 0, 1) };
  return { unit: 'month', start: iso(p.y, p.m, 1), end: iso(p.y, p.m + 1, 1) };
}

/** Τρέχουσα περίοδος (αρχικά: ο μήνας των Κινήσεων) */
export function current() {
  const p = state.period;
  if (!p || (p.unit === 'month' && p.start !== iso(state.y, state.m, 1))) {
    state.period = periodOf('month', iso(state.y, state.m, 1));
  }
  return state.period;
}

/** Ορίζει περίοδο· ο μήνας συγχρονίζει τις Κινήσεις */
export function setPeriod(p) {
  state.period = p;
  if (p.unit === 'month') { const s = parts(p.start); state.y = s.y; state.m = s.m; }
  logInfo('ui.period', 'Περίοδος', p);
  return p;
}

/** Αλλαγή μονάδας κρατώντας την ίδια χρονική θέση */
export function changeUnit(unit, custom = null) {
  if (unit === 'custom') return setPeriod({ unit, ...custom });
  const cur = current();
  // από Περίοδο/Έτος σε μικρότερη μονάδα: η τελευταία μέρα (ή σήμερα αν είναι μέσα)
  const last = addDays(cur.end, -1);
  const t = todayIso();
  const day = cur.unit === 'week' || cur.unit === 'month' ? cur.start : (t >= cur.start && t < cur.end ? t : last);
  return setPeriod(periodOf(unit, day));
}

/** ‹ › : προηγούμενη/επόμενη περίοδος (η Περίοδος μετακινείται κατά το μήκος της) */
export function shift(dir) {
  const p = current();
  if (p.unit === 'custom') {
    const len = daysBetween(p.start, p.end);
    return setPeriod({ unit: 'custom', start: addDays(p.start, dir * len), end: addDays(p.end, dir * len) });
  }
  const s = parts(p.start);
  const day = p.unit === 'week' ? addDays(p.start, dir * 7)
    : p.unit === 'year' ? iso(s.y + dir, 0, 1) : iso(s.y, s.m + dir, 1);
  return setPeriod(periodOf(p.unit, day));
}

/** Τίτλος: «Νοέμβριος 2026», «23/11 – 29/11/2026», «2026», «01/01/2026 – 29/11/2026» */
export function label(p = current()) {
  const s = parts(p.start), e = parts(addDays(p.end, -1));
  if (p.unit === 'month') return `${MONTHS[s.m]} ${s.y}`;
  if (p.unit === 'year') return String(s.y);
  if (p.unit === 'week') return `${pad(s.d)}/${pad(s.m + 1)}${s.y !== e.y ? `/${s.y}` : ''} – ${pad(e.d)}/${pad(e.m + 1)}/${e.y}`;
  return `${dmyDay(p.start)} – ${dmyDay(addDays(p.end, -1))}`;
}

/** [fromIso, toIso) σε UTC για τα ερωτήματα */
export function isoRange(p = current()) {
  const s = parts(p.start), e = parts(p.end);
  return [athensMidnightIso(s.y, s.m, s.d), athensMidnightIso(e.y, e.m, e.d)];
}

/** Παράμετροι γραφήματος για την περίοδο: μονάδα, πόσα διαστήματα, ποια ημέρα είναι το τελευταίο */
export function chartSpec(p = current()) {
  if (p.unit === 'custom') {
    const s = parts(p.start), e = parts(addDays(p.end, -1));
    const months = (e.y - s.y) * 12 + e.m - s.m + 1;
    return { unit: 'month', count: Math.min(Math.max(months, 2), 60), end: addDays(p.end, -1) };
  }
  const count = { week: 12, month: 18, year: 6 }[p.unit];
  const t = todayIso();
  // τελευταίο διάστημα: το τρέχον, ή το επιλεγμένο αν είναι μελλοντικό
  return { unit: p.unit, count, end: p.start > t ? p.start : t };
}
