// =====================================================================
// periodbar.js — Κεφαλίδα περιόδου: [πίσω] ‹ τίτλος › [Μήνας ▾]
// Κοινή για Στατιστικά και κινήσεις κατηγορίας/λογαριασμού, ώστε να συμπεριφέρονται ίδια.
// Dropdown (όχι κουμπάκια): Εβδομάδα / Μήνας / Έτος / Περίοδος…
// =====================================================================
import { h, ICON } from './ui.js';
import { UNITS, current, shift, changeUnit, label, addDays, iso, parts, setPeriod, periodOf } from './period.js';
import { pickDate } from './datepicker.js';
import { athensParts } from './format.js';

/** Επιλογή «Περίοδος…»: Από και Έως με το ελληνικό ημερολόγιο. null αν ακυρωθεί. */
export async function askCustomRange() {
  const cur = current();
  const isoOf = (day) => { const p = parts(day); return new Date(Date.UTC(p.y, p.m, p.d, 10)).toISOString(); };
  const from = await pickDate(isoOf(cur.start), 'Από');
  if (!from) return null;
  const to = await pickDate(isoOf(addDays(cur.end, -1)), 'Έως');
  if (!to) return null;
  const f = athensParts(from), t = athensParts(to);
  let start = iso(f.y, f.m, f.d), last = iso(t.y, t.m, t.d);
  if (last < start) [start, last] = [last, start];
  return { start, end: addDays(last, 1) };
}

/**
 * @param {object} o
 * @param {Function} o.onChange    καλείται μετά από κάθε αλλαγή περιόδου
 * @param {Function} [o.onBack]    κουμπί «πίσω» αριστερά (αλλιώς κενό)
 */
export function periodBar({ onChange, onBack = null }) {
  const p = current();
  // μεγάλος τίτλος (εβδομάδα/περίοδος) → σπάει σε δύο γραμμές μετά την παύλα
  const text = label(p);
  const long = text.length > 14;
  const title = h('div', { class: `month-title${long ? ' long' : ''}` }, long ? text.replace(' – ', ' –\n') : text);
  const select = h('select', { class: 'period-select', 'aria-label': 'Περίοδος' },
    UNITS.map((u) => h('option', { value: u.id, selected: u.id === p.unit }, u.id === 'custom' ? 'Περίοδος…' : u.label)));

  select.addEventListener('change', async () => {
    const v = select.value;
    if (v === 'custom') {
      const r = await askCustomRange();
      if (!r) { select.value = current().unit; return; }
      changeUnit('custom', r);
    } else {
      changeUnit(v);
    }
    onChange();
  });

  return h('header', { class: 'top' },
    onBack ? h('button', { class: 'icon-btn ghost', 'aria-label': 'Πίσω', html: ICON.left, onClick: onBack }) : null,
    h('div', { class: 'month-nav' },
      h('button', { class: 'icon-btn ghost', 'aria-label': 'Προηγούμενη', html: ICON.left, onClick: () => { shift(-1); onChange(); } }),
      // πάτημα στον τίτλο σε Περίοδο: αλλαγή ημερομηνιών
      h('button', { class: 'month-title-btn', onClick: async () => {
        const u = current().unit;
        if (u === 'day') {                                   // Ημέρα: διάλεξε ημερομηνία
          const p = parts(current().start);
          const r = await pickDate(new Date(Date.UTC(p.y, p.m, p.d, 10)).toISOString(), 'Ημέρα');
          if (r) { const a = athensParts(r); setPeriod(periodOf('day', iso(a.y, a.m, a.d))); onChange(); }
          return;
        }
        if (u !== 'custom') return;
        const r = await askCustomRange(); if (r) { changeUnit('custom', r); onChange(); }
      } }, title),
      h('button', { class: 'icon-btn ghost', 'aria-label': 'Επόμενη', html: ICON.right, onClick: () => { shift(1); onChange(); } })),
    select);
}
