// =====================================================================
// deleted.js — «Διαγραμμένες κινήσεις» (από τα Περισσότερα).
// Η διαγραφή κίνησης δεν τη σβήνει: βάζει deleted_at και η κίνηση κρύβεται από λίστες, υπόλοιπα,
// στατιστικά. Εδώ φαίνονται όλες, με αναζήτηση (σημείωση, λογαριασμός, κατηγορία, ποσό, ημερομηνία)
// και «Επαναφορά».
// =====================================================================
import { h, put, ICON, guard } from '../core/ui.js';
import { txns } from '../core/db.js';
import { loadRefs, refreshRefs, accountById, categoryById } from '../core/store.js';
import { money, plain, dmy, dmyTime } from '../core/format.js';
import { back, refresh } from '../core/router.js';
import { logInfo, logError } from '../core/log.js';

let query = '';

// Σύγκριση χωρίς τόνους/κεφαλαία
const norm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

function catName(t) {
  if (t.kind === 'transfer') return 'Μεταφορά';
  const c = categoryById(t.category_id);
  const p = c?.parent_id ? categoryById(c.parent_id) : null;
  return p ? `${plain(p.name)} › ${plain(c.name)}` : plain(c?.name) || '—';
}
function accName(t) {
  const a = accountById(t.account_id)?.name || '—';
  return t.kind === 'transfer' ? `${a} → ${accountById(t.to_account_id)?.name || '—'}` : a;
}
/** Κείμενο αναζήτησης: ό,τι βλέπει ο χρήστης στη γραμμή + ποσό σε 2 μορφές (200 / 200,00) */
const haystack = (t) => norm([t.note, catName(t), accName(t), dmy(t.occurred_at), money(t.amount),
  Number(t.amount).toFixed(2), String(Number(t.amount)), t.origin?.payee, t.origin?.details].join(' '));

export default {
  tab: 'more',
  async render(root) {
    await loadRefs();
    const list = h('div', { class: 'scroll' }, h('p', { class: 'empty' }, 'Φόρτωση…'));
    const count = h('p', { class: 'section-note' });
    const input = h('input', { type: 'search', class: 'deleted-search', placeholder: 'Αναζήτηση (π.χ. Ελίζα, 200, 15/11/2026)',
      value: query, 'aria-label': 'Αναζήτηση στις διαγραμμένες' });
    put(root,
      h('header', { class: 'top' },
        h('button', { class: 'icon-btn ghost', 'aria-label': 'Πίσω', html: ICON.left, onClick: back }),
        h('h1', {}, 'Διαγραμμένες κινήσεις')),
      h('div', { class: 'manage-bar' }, input),
      count, list);

    let all;
    try { all = await txns.deleted(); } catch (e) {
      logError('ui.deleted', 'Φόρτωση διαγραμμένων', { error: e.message });
      put(list, h('p', { class: 'empty' }, e.message)); return;
    }
    logInfo('ui.deleted', 'Άνοιγμα', { n: all.length });
    const hs = new Map(all.map((t) => [t.id, haystack(t)]));

    const draw = () => {
      const words = norm(query).split(/\s+/).filter(Boolean);
      const shown = words.length ? all.filter((t) => words.every((w) => hs.get(t.id).includes(w))) : all;
      count.textContent = !all.length ? ''
        : words.length ? `${shown.length} από ${all.length} διαγραμμένες` : `${all.length} διαγραμμένες κινήσεις`;
      put(list, !all.length ? h('p', { class: 'empty' }, 'Δεν υπάρχουν διαγραμμένες κινήσεις.')
        : !shown.length ? h('p', { class: 'empty' }, 'Δεν βρέθηκε τίποτα.')
        : shown.slice(0, 300).map(row));
    };
    input.addEventListener('input', () => { query = input.value; draw(); });
    draw();
  },
};

function row(t) {
  const cls = t.kind === 'income' ? 'inc' : t.kind === 'expense' ? 'exp' : 'tr';
  const restore = async () => {
    if ((await guard(() => txns.restore(t.id), 'Επαναφέρθηκε')) === undefined) return;
    logInfo('ui.deleted', 'Επαναφορά', { id: t.id });
    await refreshRefs().catch(() => {});
    refresh();
  };
  return h('div', { class: 'row deleted-row' },
    h('span', { class: 'row-main' },
      h('span', { class: 'row-note' }, t.note || catName(t)),
      h('span', { class: 'row-sub' }, `${dmy(t.occurred_at)} · ${catName(t)} · ${accName(t)}`),
      h('span', { class: 'row-sub muted' }, `Διαγράφηκε ${dmyTime(t.deleted_at)}`)),
    h('span', { class: 'deleted-side' },
      h('span', { class: `row-amt ${cls}` }, money(t.amount)),
      h('button', { class: 'btn btn-small', onClick: restore }, 'Επαναφορά')));
}
