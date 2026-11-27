// stats.js — «Στατιστικά»: σύνολα μήνα ανά κατηγορία με ποσοστό· πάτημα → υποκατηγορίες.
// (Τα αποθηκευμένα Reports έρχονται στην επόμενη φάση, πάνω στο ίδιο money.run_report.)
import { h, put, ICON } from '../core/ui.js';
import { stats } from '../core/db.js';
import { state, loadRefs, categoryById } from '../core/store.js';
import { money, MONTHS, monthRange, plain } from '../core/format.js';
import { refresh } from '../core/router.js';

let kind = 'expense';
let parent = null;   // id κατηγορίας για ανάλυση σε υποκατηγορίες

const COLORS = ['#ff6b5c', '#f0a35a', '#f0c75a', '#d7e05a', '#8fd17a', '#5ccfc0', '#6cb4ff', '#9b8cff', '#d58cff', '#ff8cc6'];

export default {
  tab: 'stats',
  async render(root) {
    await loadRefs();
    const [from, to] = monthRange(state.y, state.m);
    const shift = (d) => { state.m += d; if (state.m < 0) { state.m = 11; state.y -= 1; } if (state.m > 11) { state.m = 0; state.y += 1; } refresh(); };
    const list = h('div', { class: 'scroll' }, h('p', { class: 'empty' }, 'Φόρτωση…'));

    put(root, 
      h('header', { class: 'top' },
        parent ? h('button', { class: 'icon-btn ghost', 'aria-label': 'Πίσω', html: ICON.left, onClick: () => { parent = null; refresh(); } })
               : h('span', { class: 'icon-btn ghost', 'aria-hidden': 'true' }),
        h('div', { class: 'month-nav' },
          h('button', { class: 'icon-btn ghost', 'aria-label': 'Προηγούμενος', html: ICON.left, onClick: () => shift(-1) }),
          h('div', { class: 'month-title' }, `${MONTHS[state.m]} ${state.y}`),
          h('button', { class: 'icon-btn ghost', 'aria-label': 'Επόμενος', html: ICON.right, onClick: () => shift(1) })),
        h('span', { class: 'icon-btn ghost', 'aria-hidden': 'true' })),
      h('div', { class: 'seg' },
        h('button', { class: kind === 'income' ? 'on' : '', onClick: () => { kind = 'income'; parent = null; refresh(); } }, 'Έσοδα'),
        h('button', { class: kind === 'expense' ? 'on' : '', onClick: () => { kind = 'expense'; parent = null; refresh(); } }, 'Έξοδα')),
      parent ? h('p', { class: 'muted small pad' }, plain(categoryById(parent)?.name)) : null,
      list);

    try {
      const rows = await stats.categoryTotals(from, to, kind, parent);
      const total = rows.reduce((s, r) => s + Number(r.total), 0);
      put(list, 
        h('div', { class: 'stat-total' }, h('span', {}, kind === 'expense' ? 'Σύνολο εξόδων' : 'Σύνολο εσόδων'), h('b', {}, money(total))),
        h('div', { class: 'bar' }, rows.map((r, i) => h('span', { style: { width: `${(100 * r.total) / (total || 1)}%`, background: COLORS[i % COLORS.length] } }))),
        ...rows.map((r, i) => h('button', { class: 'row stat-row', onClick: () => { if (!parent && r.category_id) { parent = r.category_id; refresh(); } } },
          h('span', { class: 'pct', style: { background: COLORS[i % COLORS.length] } }, `${Math.round((100 * r.total) / (total || 1))}%`),
          h('span', { class: 'grow' }, plain(r.name)),
          h('span', {}, money(r.total)))),
        rows.length ? null : h('p', { class: 'empty' }, 'Καμία κίνηση'));
    } catch (e) {
      put(list, h('p', { class: 'empty' }, e.message));
    }
  },
};
