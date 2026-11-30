// =====================================================================
// reports.js — Ορισμός αναφοράς (προβολή των Στατιστικών).
//   #/report/new   νέα      #/report/<id>   αλλαγή / διαγραφή
// Ανοίγει από τα Στατιστικά → dropdown προβολής → «+ Νέα αναφορά…» / «✎ Αλλαγή…».
// Μια αναφορά ΔΕΝ έχει περίοδο: την παίρνει από την επιλογή πάνω δεξιά στα Στατιστικά.
// filters (v:2): { label, income_ids: null|[], expense_ids: [], account_ids: [] }
//   income_ids null = όλα τα έσοδα · κύρια κατηγορία = και οι υποκατηγορίες της
// Υπολογισμός: money.report_view_totals / report_view_series (βλ. 012).
// =====================================================================
import { h, put, ICON, toast, confirmBox, guard } from '../core/ui.js';
import { reports } from '../core/db.js';
import { state, loadRefs, mainCategories, subCategories, categoryById } from '../core/store.js';
import { plain } from '../core/format.js';
import { go } from '../core/router.js';
import { setView } from './stats.js';
import { logInfo } from '../core/log.js';

const EMPTY = { v: 2, label: 'Υπόλοιπο', income_ids: null, expense_ids: [], account_ids: [] };

export default {
  tab: 'stats',
  async render(root, id) {
    await loadRefs();
    const isNew = !id || id === 'new';
    let row = { id: null, name: '', filters: structuredClone(EMPTY) };
    if (!isNew) {
      const r = await guard(() => reports.get(id));
      if (!r || r === true) { put(root, h('p', { class: 'empty' }, 'Η αναφορά δεν βρέθηκε')); return; }
      row = { ...r, filters: { ...structuredClone(EMPTY), ...r.filters } };
    }
    const f = row.filters;

    const name = h('input', { type: 'text', value: row.name, placeholder: 'π.χ. Για το σπίτι', 'aria-label': 'Όνομα' });
    const label = h('input', { type: 'text', value: f.label, placeholder: 'Υπόλοιπο', 'aria-label': 'Ετικέτα αποτελέσματος' });

    put(root,
      h('header', { class: 'top' },
        h('button', { class: 'icon-btn ghost', 'aria-label': 'Πίσω', html: ICON.left, onClick: () => go('stats') }),
        h('div', { class: 'month-title grow center' }, isNew ? 'Νέα αναφορά' : 'Αλλαγή αναφοράς'),
        h('span', { class: 'icon-btn ghost', 'aria-hidden': 'true' })),
      h('div', { class: 'scroll rep-editor' },
        h('p', { class: 'muted small pad' }, 'Έσοδα που μετράνε − Έξοδα που αφαιρούνται = αποτέλεσμα. Η περίοδος είναι αυτή που διαλέγεις πάνω δεξιά στα Στατιστικά.'),
        h('div', { class: 'fields' },
          h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'Όνομα'), name),
          h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'Αποτέλεσμα'), label)),
        incomePicker(f), expensePicker(f), accountPicker(f),
        h('div', { class: 'actions pad' },
          row.id ? h('button', { class: 'btn btn-danger rep-del', onClick: onDelete }, 'Διαγραφή') : null,
          h('button', { class: 'btn', onClick: () => go('stats') }, 'Άκυρο'),
          h('button', { class: 'btn btn-primary grow', onClick: onSave }, 'Αποθήκευση'))));

    async function onSave() {
      const n = name.value.trim();
      if (!n) { toast('Γράψε όνομα', 'error'); name.focus(); return; }
      if (!f.expense_ids.length && !(await confirmBox('Δεν διάλεξες έξοδα που αφαιρούνται. Να αποθηκευτεί έτσι;', 'Αποθήκευση'))) return;
      f.label = label.value.trim() || 'Υπόλοιπο';
      const saved = await guard(() => reports.save({ id: row.id, name: n, filters: f }), 'Αποθηκεύτηκε');
      if (!saved || saved === true) return;
      logInfo('ui.report', 'Αποθήκευση αναφοράς', { id: saved.id, filters: f });
      setView(saved.id);            // ανοίγει αμέσως στα Στατιστικά
      go('stats');
    }
    async function onDelete() {
      if (!(await confirmBox(`Διαγραφή της αναφοράς «${row.name}»; Οι κινήσεις δεν επηρεάζονται.`, 'Διαγραφή'))) return;
      if ((await guard(() => reports.remove(row.id), 'Διαγράφηκε')) === undefined) return;
      setView('all');
      go('stats');
    }
  },
};

// ---------------------------------------------------------------------
// Λίστες με checkbox (όχι κουμπάκια), κλειστές με σύνοψη
// ---------------------------------------------------------------------
function check(text, on, onChange, cls = '') {
  return h('label', { class: `check ${cls}` },
    h('input', { type: 'checkbox', checked: on, onChange: (e) => onChange(e.target.checked) }), h('span', {}, text));
}
function toggle(arr, v, on) { const i = arr.indexOf(v); if (on && i < 0) arr.push(v); if (!on && i >= 0) arr.splice(i, 1); }
const names = (ids) => ids.map((id) => plain(categoryById(id)?.name)).join(', ');

/** Κατηγορίες ενός τύπου: κύρια («όλη») + υποκατηγορίες */
function categoryChecks(kind, ids, onChange) {
  return mainCategories(kind).map((c) => {
    const subs = subCategories(c.id);
    return [
      check(plain(c.name) + (subs.length ? ' (όλη)' : ''), ids.includes(c.id), (on) => { toggle(ids, c.id, on); onChange(); }),
      subs.map((sc) => check(plain(sc.name), ids.includes(sc.id), (on) => { toggle(ids, sc.id, on); onChange(); }, 'sub')),
    ];
  });
}

function incomePicker(f) {
  const sum = h('span', { class: 'muted small' });
  const list = h('div', {});
  const paint = () => {
    sum.textContent = f.income_ids === null ? 'Όλα' : f.income_ids.length ? names(f.income_ids) : 'Κανένα';
    put(list, f.income_ids === null ? null : categoryChecks('income', f.income_ids, paint));
  };
  const all = check('Όλα τα έσοδα', f.income_ids === null, (on) => { f.income_ids = on ? null : []; paint(); }, 'all');
  paint();
  return h('details', { class: 'picker', open: true },
    h('summary', {}, h('span', { class: 'grow' }, 'Έσοδα που μετράνε'), sum), all, list);
}

function expensePicker(f) {
  const sum = h('span', { class: 'muted small' });
  const paint = () => { sum.textContent = f.expense_ids.length ? names(f.expense_ids) : 'Κανένα'; };
  paint();
  return h('details', { class: 'picker', open: true },
    h('summary', {}, h('span', { class: 'grow' }, 'Έξοδα που αφαιρούνται'), sum),
    categoryChecks('expense', f.expense_ids, paint));
}

function accountPicker(f) {
  const groups = state.refs.groups.slice().sort((a, b) => a.sort_order - b.sort_order);
  const sum = h('span', { class: 'muted small' });
  const paint = () => { sum.textContent = f.account_ids.length ? `${f.account_ids.length} επιλεγμένοι` : 'Όλοι'; };
  paint();
  return h('details', { class: 'picker' },
    h('summary', {}, h('span', { class: 'grow' }, 'Λογαριασμοί'), sum),
    groups.map((g) => {
      const accs = state.refs.accounts.filter((a) => a.group_id === g.id && !a.is_hidden).sort((a, b) => a.sort_order - b.sort_order);
      return accs.length ? [h('div', { class: 'picker-group' }, g.name),
        accs.map((a) => check(a.name, f.account_ids.includes(a.id), (on) => { toggle(f.account_ids, a.id, on); paint(); }))] : null;
    }));
}
