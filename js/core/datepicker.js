// =====================================================================
// datepicker.js — Ελληνικό ημερολόγιο επιλογής ημερομηνίας/ώρας (αντί για του browser,
// που δείχνει αμερικάνικη μορφή). Μορφή πάντα dd/mm/yyyy, εβδομάδα από Δευτέρα.
//
// Χρήση: const iso = await pickDateTime(currentIso);   // null αν ακυρωθεί
//        const iso = await pickDate(currentIso, 'Από');  // μόνο ημέρα (00:00), με τίτλο
// =====================================================================
import { h, put, ICON } from './ui.js';
import { athensParts, athensToIso, MONTHS } from './format.js';

const WD_MON_FIRST = ['Δε', 'Τρ', 'Τε', 'Πε', 'Πα', 'Σα', 'Κυ'];

/** Μόνο ημέρα (χωρίς ώρα) — για περιόδους */
export const pickDate = (currentIso, heading = 'Ημερομηνία') => pickDateTime(currentIso, { time: false, heading });

export function pickDateTime(currentIso, { time = true, heading = null } = {}) {
  return new Promise((resolve) => {
    const cur = athensParts(currentIso || new Date());
    const today = athensParts(new Date());
    let view = { y: cur.y, m: cur.m };                       // μήνας που φαίνεται
    let sel = { y: cur.y, m: cur.m, d: cur.d };              // επιλεγμένη μέρα

    const hour = h('select', { 'aria-label': 'Ώρα' },
      [...Array(24).keys()].map((i) => h('option', { value: i, selected: i === +cur.hh }, String(i).padStart(2, '0'))));
    const minute = h('select', { 'aria-label': 'Λεπτά' },
      [...Array(60).keys()].map((i) => h('option', { value: i, selected: i === +cur.mi }, String(i).padStart(2, '0'))));
    const title = h('b', { class: 'grow cal-title' });
    const grid = h('div', { class: 'cal-grid' });

    const close = (value) => { wrap.remove(); resolve(value); };
    const done = () => close(athensToIso(sel.y, sel.m, sel.d, time ? +hour.value : 0, time ? +minute.value : 0));
    const shift = (dm) => { const t = view.y * 12 + view.m + dm; view = { y: Math.floor(t / 12), m: t % 12 }; paint(); };
    const quick = (daysAgo) => {
      const p = athensParts(Date.now() - daysAgo * 86400000);
      sel = { y: p.y, m: p.m, d: p.d }; view = { y: p.y, m: p.m }; paint();
    };

    function paint() {
      title.textContent = `${MONTHS[view.m]} ${view.y}`;
      const firstWd = (new Date(Date.UTC(view.y, view.m, 1)).getUTCDay() + 6) % 7;   // Δευτέρα = 0
      const days = new Date(Date.UTC(view.y, view.m + 1, 0)).getUTCDate();
      const cells = [];
      for (let i = 0; i < firstWd; i += 1) cells.push(h('span'));
      for (let d = 1; d <= days; d += 1) {
        const isSel = sel.y === view.y && sel.m === view.m && sel.d === d;
        const isToday = today.y === view.y && today.m === view.m && today.d === d;
        cells.push(h('button', { class: `cal-day ${isSel ? 'sel' : ''} ${isToday ? 'today' : ''}`,
          'aria-label': `${String(d).padStart(2, '0')}/${String(view.m + 1).padStart(2, '0')}/${view.y}`,
          onClick: () => { sel = { y: view.y, m: view.m, d }; paint(); } }, d));
      }
      put(grid, WD_MON_FIRST.map((w) => h('span', { class: 'cal-wd' }, w)), cells);
    }

    const wrap = h('div', { class: 'modal-wrap', onClick: (e) => e.target === wrap && close(null) },
      h('div', { class: 'modal cal', role: 'dialog', 'aria-modal': 'true', 'aria-label': heading || 'Ημερομηνία' },
        heading ? h('b', { class: 'cal-heading' }, heading) : null,
        h('div', { class: 'cal-head' },
          h('button', { class: 'icon-btn ghost', 'aria-label': 'Προηγούμενος μήνας', html: ICON.left, onClick: () => shift(-1) }),
          title,
          h('button', { class: 'icon-btn ghost', 'aria-label': 'Επόμενος μήνας', html: ICON.right, onClick: () => shift(1) })),
        grid,
        h('div', { class: 'cal-quick' },
          h('button', { class: 'chip', onClick: () => quick(0) }, 'Σήμερα'),
          h('button', { class: 'chip', onClick: () => quick(1) }, 'Χθες')),
        time ? h('div', { class: 'cal-time' }, h('span', { class: 'muted grow' }, 'Ώρα'), hour, h('b', {}, ':'), minute) : null,
        h('div', { class: 'modal-actions' },
          h('button', { class: 'btn', onClick: () => close(null) }, 'Άκυρο'),
          h('button', { class: 'btn btn-primary', onClick: done }, 'ΟΚ'))));
    paint();
    document.body.append(wrap);
  });
}
