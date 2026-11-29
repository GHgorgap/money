// =====================================================================
// reports.js — «Αναφορές»: αποθηκευμένα φίλτρα κινήσεων (Στατιστικά → dropdown → Αναφορές).
//   #/reports         λίστα αποθηκευμένων + «Νέα αναφορά»
//   #/report/new      νέα (ανοιχτά φίλτρα)
//   #/report/<id>     αποτέλεσμα· «Φίλτρα» για αλλαγή
// Φίλτρα (saved_reports.filters):
//   { period: all|this_month|last_month|this_year|last_year|custom, from, to (YYYY-MM-DD, συμπεριλαμβάνεται),
//     kinds: [income|expense|transfer], account_ids: [], category_ids: [], text }
// Η περίοδος αποθηκεύεται ΣΧΕΤΙΚΑ («Φέτος») ώστε η αναφορά να μένει χρήσιμη με τον χρόνο.
// Εκτέλεση: money.run_report + money.report_transactions (κοινά με την Αναζήτηση).
// =====================================================================
import { h, put, ICON, toast, confirmBox, guard } from '../core/ui.js';
import { reports } from '../core/db.js';
import { state, loadRefs, mainCategories, subCategories, categoryById } from '../core/store.js';
import { money, plain } from '../core/format.js';
import { go, back } from '../core/router.js';
import { daySections } from './transactions.js';
import { todayIso, parts, iso, addDays, dmyDay } from '../core/period.js';
import { pickDate } from '../core/datepicker.js';
import { athensParts } from '../core/format.js';
import { logInfo } from '../core/log.js';

const PERIODS = [
  ['all', 'Όλες οι ημερομηνίες'], ['this_month', 'Αυτός ο μήνας'], ['last_month', 'Προηγούμενος μήνας'],
  ['this_year', 'Φέτος'], ['last_year', 'Πέρσι'], ['custom', 'Από – έως…'],
];
const KINDS = [['expense', 'Έξοδα'], ['income', 'Έσοδα'], ['transfer', 'Μεταφορές']];
const EMPTY = { period: 'this_year', kinds: ['expense', 'income'], account_ids: [], category_ids: [], text: '' };

/** Σχετική περίοδος → { from, to } για το report_transactions (to αποκλειστικά) */
export function resolveRange(f) {
  const t = parts(todayIso());
  switch (f.period) {
    case 'this_month': return { from: iso(t.y, t.m, 1), to: iso(t.y, t.m + 1, 1) };
    case 'last_month': return { from: iso(t.y, t.m - 1, 1), to: iso(t.y, t.m, 1) };
    case 'this_year': return { from: iso(t.y, 0, 1), to: iso(t.y + 1, 0, 1) };
    case 'last_year': return { from: iso(t.y - 1, 0, 1), to: iso(t.y, 0, 1) };
    case 'custom': return { from: f.from || null, to: f.to ? addDays(f.to, 1) : null };
    default: return { from: null, to: null };
  }
}
const periodText = (f) => {
  const r = resolveRange(f);
  const name = PERIODS.find(([k]) => k === f.period)?.[1] || '';
  if (!r.from && !r.to) return name;
  return `${f.period === 'custom' ? '' : `${name} · `}${r.from ? dmyDay(r.from) : '…'} – ${r.to ? dmyDay(addDays(r.to, -1)) : '…'}`;
};
/** Φίλτρα για τη βάση */
const toQuery = (f) => ({ ...resolveRange(f), kinds: f.kinds, account_ids: f.account_ids, category_ids: f.category_ids, text: f.text || null });

// ---------------------------------------------------------------------
// Λίστα αναφορών
// ---------------------------------------------------------------------
export const reportsList = {
  tab: 'stats',
  async render(root) {
    const list = h('div', { class: 'scroll' }, h('p', { class: 'empty' }, 'Φόρτωση…'));
    put(root,
      h('header', { class: 'top' },
        h('button', { class: 'icon-btn ghost', 'aria-label': 'Πίσω', html: ICON.left, onClick: () => go('stats') }),
        h('div', { class: 'month-title grow center' }, 'Αναφορές'),
        h('button', { class: 'icon-btn', 'aria-label': 'Νέα αναφορά', html: ICON.plus, onClick: () => go('report/new') })),
      list);
    try {
      const { data } = await reports.list();
      put(list,
        data.map((r) => h('button', { class: 'row', onClick: () => go(`report/${r.id}`) },
          h('span', { class: 'grow' }, h('b', {}, r.name), h('span', { class: 'muted small block' }, summaryLine(r.filters))),
          h('span', { class: 'chev', html: ICON.right }))),
        data.length ? null : h('p', { class: 'empty' }, 'Καμία αποθηκευμένη αναφορά. Πάτα + για νέα.'));
    } catch (e) { put(list, h('p', { class: 'empty' }, e.message)); }
  },
};

function summaryLine(f) {
  const bits = [periodText(f)];
  bits.push((f.kinds?.length ? f.kinds : ['expense', 'income', 'transfer']).map((k) => KINDS.find(([x]) => x === k)?.[1]).join(' + '));
  if (f.category_ids?.length) bits.push(`${f.category_ids.length} κατηγ.`);
  if (f.account_ids?.length) bits.push(`${f.account_ids.length} λογ.`);
  if (f.text) bits.push(`«${f.text}»`);
  return bits.join(' · ');
}

// ---------------------------------------------------------------------
// Μία αναφορά: αποτέλεσμα + φίλτρα
// ---------------------------------------------------------------------
export const reportScreen = {
  tab: 'stats',
  async render(root, id) {
    await loadRefs();
    const isNew = id === 'new';
    let row = { id: null, name: '', filters: { ...EMPTY } };
    if (!isNew) {
      const r = await guard(() => reports.get(id));
      if (!r || r === true) { put(root, h('p', { class: 'empty' }, 'Η αναφορά δεν βρέθηκε')); return; }
      row = { ...r, filters: { ...EMPTY, ...r.filters } };
    }
    const f = structuredClone(row.filters);
    const result = h('div', {});
    const editor = h('div', { class: 'rep-editor' });
    let editing = isNew;

    const title = h('div', { class: 'month-title grow center' }, row.name || 'Νέα αναφορά');
    put(root,
      h('header', { class: 'top' },
        h('button', { class: 'icon-btn ghost', 'aria-label': 'Πίσω', html: ICON.left, onClick: () => go('reports') }),
        title,
        h('button', { class: 'btn small', onClick: () => { editing = !editing; paintEditor(); } }, 'Φίλτρα')),
      h('div', { class: 'scroll' }, editor, result));

    // ---- φίλτρα
    function paintEditor() {
      if (!editing) { put(editor); return; }
      const name = h('input', { type: 'text', value: row.name, placeholder: 'π.χ. Έργο Βεντούρη 2026', 'aria-label': 'Όνομα' });
      const period = h('select', { class: 'field-val', 'aria-label': 'Περίοδος' },
        PERIODS.map(([k, l]) => h('option', { value: k, selected: k === f.period }, l)));
      const customRow = h('div', { class: 'field' });
      const paintCustom = () => {
        if (f.period !== 'custom') { put(customRow); customRow.hidden = true; return; }
        customRow.hidden = false;
        const pick = async (which, heading) => {
          const cur = f[which] || todayIso(); const p = parts(cur);
          const r = await pickDate(new Date(Date.UTC(p.y, p.m, p.d, 10)).toISOString(), heading);
          if (r) { const a = athensParts(r); f[which] = iso(a.y, a.m, a.d); paintCustom(); }
        };
        put(customRow, h('span', { class: 'field-label' }, 'Από – έως'),
          h('button', { class: 'field-val', onClick: () => pick('from', 'Από') }, f.from ? dmyDay(f.from) : 'αρχή'),
          h('span', { class: 'muted' }, '–'),
          h('button', { class: 'field-val', onClick: () => pick('to', 'Έως') }, f.to ? dmyDay(f.to) : 'σήμερα'));
      };
      period.addEventListener('change', () => { f.period = period.value; paintCustom(); });
      paintCustom();

      const kinds = h('div', { class: 'checks' }, KINDS.map(([k, l]) => check(l, f.kinds.includes(k), (on) => toggle(f.kinds, k, on))));
      const text = h('input', { type: 'search', value: f.text || '', placeholder: 'λέξη στη σημείωση (προαιρετικά)', 'aria-label': 'Κείμενο',
        onInput: (e) => { f.text = e.target.value.trim(); } });

      put(editor,
        h('div', { class: 'fields' },
          h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'Όνομα'), name),
          h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'Περίοδος'), period),
          customRow,
          h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'Είδος'), kinds),
          h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'Σημείωση'), text)),
        accountPicker(f), categoryPicker(f),
        h('div', { class: 'actions pad' },
          row.id ? h('button', { class: 'btn btn-danger rep-del', onClick: onDelete }, 'Διαγραφή') : null,
          h('button', { class: 'btn', onClick: () => { editing = false; paintEditor(); runIt(); } }, 'Εκτέλεση'),
          h('button', { class: 'btn btn-primary grow', onClick: () => onSave(name.value.trim()) }, 'Αποθήκευση')));
    }

    async function onSave(name) {
      if (!name) { toast('Γράψε όνομα', 'error'); return; }
      const saved = await guard(() => reports.save({ id: row.id, name, filters: f }), 'Αποθηκεύτηκε');
      if (!saved || saved === true) return;
      row = saved; title.textContent = name; editing = false;
      if (isNew) { go(`report/${saved.id}`); return; }
      paintEditor(); runIt();
    }
    async function onDelete() {
      if (!(await confirmBox(`Διαγραφή της αναφοράς «${row.name}»; Οι κινήσεις δεν επηρεάζονται.`, 'Διαγραφή'))) return;
      if ((await guard(() => reports.remove(row.id), 'Διαγράφηκε')) !== undefined) go('reports');
    }

    // ---- αποτέλεσμα
    async function runIt() {
      put(result, h('p', { class: 'empty' }, 'Υπολογισμός…'));
      try {
        const { data, offline } = await reports.run(toQuery(f));
        const { summary: s, rows } = data;
        logInfo('ui.report', 'Εκτέλεση αναφοράς', { id: row.id, n: rows.length });
        put(result,
          offline ? h('p', { class: 'offline-note', html: `${ICON.cloudOff} Χωρίς σύνδεση — τελευταία αποθηκευμένα` }) : null,
          h('p', { class: 'muted small pad' }, summaryLine(f)),
          h('div', { class: 'totals' },
            h('div', {}, h('span', {}, 'Έσοδα'), h('b', { class: 'inc' }, money(s.income))),
            h('div', {}, h('span', {}, 'Έξοδα'), h('b', { class: 'exp' }, money(s.expense))),
            h('div', {}, h('span', {}, 'Διαφορά'), h('b', {}, money(s.income - s.expense)))),
          s.by_category.length ? h('div', { class: 'rep-cats' },
            s.by_category.map((c) => h('div', { class: 'row stat-row' },
              h('span', { class: 'grow' }, plain(c.category)),
              h('span', { class: 'muted small' }, `${c.n} κιν.`),
              h('b', { class: c.kind === 'income' ? 'inc' : 'exp' }, money(c.total))))) : null,
          h('div', { class: 'section-title' }, `Κινήσεις (${rows.length})`),
          rows.length ? daySections(rows) : h('p', { class: 'empty' }, 'Καμία κίνηση με αυτά τα φίλτρα'));
      } catch (e) { put(result, h('p', { class: 'empty' }, e.message)); }
    }

    paintEditor();
    if (!isNew) runIt();
  },
};

// ---------------------------------------------------------------------
// Επιλογές με checkbox (λίστα, όχι κουμπάκια) — κλειστές, με σύνοψη
// ---------------------------------------------------------------------
function check(label, on, onChange, cls = '') {
  const box = h('input', { type: 'checkbox', checked: on, onChange: (e) => onChange(e.target.checked) });
  return h('label', { class: `check ${cls}` }, box, h('span', {}, label));
}
function toggle(arr, v, on) { const i = arr.indexOf(v); if (on && i < 0) arr.push(v); if (!on && i >= 0) arr.splice(i, 1); }

function accountPicker(f) {
  const groups = state.refs.groups.slice().sort((a, b) => a.sort_order - b.sort_order);
  const sum = h('span', { class: 'muted small' });
  const paintSum = () => { sum.textContent = f.account_ids.length ? `${f.account_ids.length} επιλεγμένοι` : 'Όλοι'; };
  paintSum();
  return h('details', { class: 'picker' },
    h('summary', {}, h('span', { class: 'grow' }, 'Λογαριασμοί'), sum),
    groups.map((g) => {
      const accs = state.refs.accounts.filter((a) => a.group_id === g.id && !a.is_hidden).sort((a, b) => a.sort_order - b.sort_order);
      if (!accs.length) return null;
      return [h('div', { class: 'picker-group' }, g.name),
        accs.map((a) => check(a.name, f.account_ids.includes(a.id), (on) => { toggle(f.account_ids, a.id, on); paintSum(); }))];
    }));
}

function categoryPicker(f) {
  const sum = h('span', { class: 'muted small' });
  const paintSum = () => { sum.textContent = f.category_ids.length ? f.category_ids.map((id) => plain(categoryById(id)?.name)).join(', ') : 'Όλες'; };
  paintSum();
  const kindsShown = ['expense', 'income'];
  return h('details', { class: 'picker' },
    h('summary', {}, h('span', { class: 'grow' }, 'Κατηγορίες'), sum),
    kindsShown.map((k) => [
      h('div', { class: 'picker-group' }, k === 'expense' ? 'Έξοδα' : 'Έσοδα'),
      mainCategories(k).map((c) => {
        const subs = subCategories(c.id);
        return [
          check(plain(c.name) + (subs.length ? ' (όλη)' : ''), f.category_ids.includes(c.id), (on) => { toggle(f.category_ids, c.id, on); paintSum(); }),
          subs.map((sc) => check(plain(sc.name), f.category_ids.includes(sc.id), (on) => { toggle(f.category_ids, sc.id, on); paintSum(); }, 'sub')),
        ];
      }),
    ]));
}

export default reportsList;
