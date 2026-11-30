// =====================================================================
// stats.js — «Στατιστικά»
//   Κεφαλίδα: περίοδος (Εβδομάδα / Μήνας / Έτος / Περίοδος) — κοινή periodBar.
//   Από κάτω αριστερά: dropdown προβολής
//     • «Όλα»       → σύνολα Εσόδων ή Εξόδων ανά κατηγορία (ποσοστά, μπάρα, γράφημα)
//     • <αναφορά>   → Έσοδα που μετράνε − Έξοδα που αφαιρούνται = <ετικέτα> (+ % επί των εσόδων),
//                     γράφημα του αποτελέσματος, τρεις ενότητες: Έσοδα · Λοιπά έξοδα · Αφαιρούνται
//     • «+ Νέα αναφορά…», «✎ Αλλαγή αναφοράς…»
//   Η επιλεγμένη προβολή θυμάται (localStorage). Πάτημα σημείου γραφήματος = μετάβαση στο διάστημα.
//   Πάτημα κατηγορίας: με υποκατηγορίες → υποκατηγορίες· αλλιώς → κινήσεις (#/list/cat/…).
// =====================================================================
import { h, put, ICON } from '../core/ui.js';
import { stats, reports } from '../core/db.js';
import { loadRefs, categoryById, subCategories } from '../core/store.js';
import { money, plain } from '../core/format.js';
import { current, isoRange, setPeriod } from '../core/period.js';
import { periodBar } from '../core/periodbar.js';
import { refresh, go } from '../core/router.js';
import { monthChart } from '../core/chart.js';
import { logInfo } from '../core/log.js';

let kind = 'expense';
let parent = null;   // id κατηγορίας για ανάλυση σε υποκατηγορίες (μόνο στο «Όλα»)

// Χρώματα ανά είδος, ώστε έσοδα και έξοδα να ξεχωρίζουν με μια ματιά (ίδια σε «Όλα» και αναφορές)
const PALETTE = {
  income:     ['#4d9fff', '#3fc1d8', '#5ccfa0', '#7fb8ff', '#62d6c4', '#9bd17a', '#8aa8ff', '#57b6e0'],
  expense:    ['#ff6b5c', '#f08a4b', '#f0a35a', '#e8765f', '#f0c75a', '#ff8c7a', '#d9624f', '#f2b36b'],
  subtracted: ['#8a909c', '#a1a7b2', '#737a87', '#b5bac3', '#6a707c', '#c3c7cf'],
};
const VIEW_KEY = 'money.stats.view';
const getView = () => { try { return localStorage.getItem(VIEW_KEY) || 'all'; } catch { return 'all'; } };
export const setView = (v) => { try { localStorage.setItem(VIEW_KEY, v); } catch { /* private mode */ } };
const pct = (part, whole) => `${Math.round((100 * part) / (whole || 1))}%`;

export default {
  tab: 'stats',
  async render(root) {
    await loadRefs();
    const period = current();
    const [from, to] = isoRange(period);

    // Αναφορές για το dropdown (offline: από cache)
    let saved = [];
    try { saved = (await reports.list()).data; } catch { /* χωρίς αναφορές */ }
    let view = getView();
    const report = saved.find((r) => r.id === view) || null;
    if (view !== 'all' && !report) { view = 'all'; setView('all'); }   // σβησμένη αναφορά

    const viewSelect = h('select', { class: 'view-select', 'aria-label': 'Προβολή' },
      h('option', { value: 'all', selected: view === 'all' }, 'Όλα'),
      saved.length ? h('optgroup', { label: 'Αναφορές' },
        saved.map((r) => h('option', { value: r.id, selected: r.id === view }, r.name))) : null,
      h('optgroup', { label: '—' },
        h('option', { value: '+new' }, '+ Νέα αναφορά…'),
        report ? h('option', { value: '+edit' }, `✎ Αλλαγή «${report.name}»…`) : null));
    viewSelect.addEventListener('change', () => {
      const v = viewSelect.value;
      if (v === '+new') { viewSelect.value = view; go('report/new'); return; }
      if (v === '+edit') { viewSelect.value = view; go(`report/${report.id}`); return; }
      setView(v); parent = null;
      logInfo('ui.stats', 'Προβολή', { view: v });
      refresh();
    });

    const list = h('div', { class: 'scroll' }, h('p', { class: 'empty' }, 'Φόρτωση…'));
    const chart = monthChart({
      query: report ? { report: report.filters }
        : { kind, categoryIds: parent ? [parent, ...subCategories(parent, true).map((c) => c.id)] : null },
      tone: report ? 'bal' : kind === 'income' ? 'inc' : 'exp',
      onPick: (p) => { setPeriod(p); refresh(); },
    });
    chart.show(period);

    put(root,
      periodBar({ onChange: refresh, onBack: parent ? () => { parent = null; refresh(); } : null }),
      h('div', { class: 'view-row' },
        viewSelect,
        report ? null : h('div', { class: 'seg' },
          h('button', { class: kind === 'income' ? 'on' : '', onClick: () => { kind = 'income'; parent = null; refresh(); } }, 'Έσοδα'),
          h('button', { class: kind === 'expense' ? 'on' : '', onClick: () => { kind = 'expense'; parent = null; refresh(); } }, 'Έξοδα'))),
      parent ? h('button', { class: 'list-title link', onClick: () => go(`list/cat/${parent}`) },
        h('b', {}, plain(categoryById(parent)?.name)), h('span', { class: 'muted small' }, 'Όλες οι κινήσεις ›')) : null,
      chart.el, list);

    try {
      if (report) await renderReport(list, report, from, to);
      else await renderAll(list, from, to);
    } catch (e) {
      put(list, h('p', { class: 'empty' }, e.message));
    }
  },
};

/** Γραμμές κατηγοριών με ποσοστό και μπάρα (κοινό για «Όλα» και αναφορές) */
export function categoryBlock(rows, total, onRow, tone = 'expense') {
  const col = (i) => PALETTE[tone][i % PALETTE[tone].length];
  return [
    h('div', { class: 'bar' }, rows.map((r, i) => h('span', { style: { width: `${(100 * r.total) / (total || 1)}%`, background: col(i) } }))),
    rows.map((r, i) => h('button', { class: 'row stat-row', onClick: () => onRow(r) },
      h('span', { class: 'pct', style: { background: col(i) } }, pct(r.total, total)),
      h('span', { class: 'grow' }, plain(r.name)),
      h('span', {}, money(r.total)), h('span', { class: 'chev', html: ICON.right }))),
  ];
}

/** «Όλα»: όπως πριν — σύνολα Εσόδων ή Εξόδων */
async function renderAll(list, from, to) {
  const rows = await stats.categoryTotals(from, to, kind, parent);
  const total = rows.reduce((s, r) => s + Number(r.total), 0);
  put(list,
    h('div', { class: 'stat-total' }, h('span', {}, kind === 'expense' ? 'Σύνολο εξόδων' : 'Σύνολο εσόδων'), h('b', {}, money(total))),
    categoryBlock(rows, total, openRow, kind),
    rows.length ? null : h('p', { class: 'empty' }, 'Καμία κίνηση'));
}

/** Αναφορά: Έσοδα − Αφαιρούνται = <ετικέτα> (% επί των εσόδων)· ενότητες Έσοδα / Λοιπά έξοδα / Αφαιρούνται */
async function renderReport(list, report, from, to) {
  const { data, offline } = await stats.reportTotals(report.filters, from, to);
  const group = (g) => data.filter((r) => r.grp === g);
  const sum = (rows) => rows.reduce((s, r) => s + Number(r.total), 0);
  const inc = group('income'), other = group('other'), sub = group('subtracted');
  const ti = sum(inc), to2 = sum(other), ts = sum(sub);
  const net = ti - ts;
  const label = report.filters.label || 'Υπόλοιπο';
  const toList = (r) => go(`list/cat/${r.category_id}`);
  /** Ενότητα με χρωματιστή επικεφαλίδα (έσοδα μπλε, έξοδα κόκκινα, αφαιρούμενα γκρι) */
  const section = (tone, title, rows, total, empty) => h('section', { class: `rep-sec tone-${tone}` },
    h('div', { class: 'rep-sec-head' }, h('span', {}, title), h('b', {}, money(total))),
    rows.length ? categoryBlock(rows, total, toList, tone) : h('p', { class: 'empty small' }, empty));
  put(list,
    offline ? h('p', { class: 'offline-note', html: `${ICON.cloudOff} Χωρίς σύνδεση — τελευταία αποθηκευμένα` }) : null,
    h('div', { class: 'rep-summary' },
      h('div', {}, h('span', {}, 'Έσοδα'), h('b', { class: 'inc' }, money(ti))),
      h('div', {}, h('span', {}, 'Αφαιρούνται'), h('b', { class: 'sub' }, money(ts))),
      h('div', { class: 'rep-net' }, h('span', {}, label),
        h('b', { class: net < 0 ? 'exp' : '' }, money(net)),
        ti > 0 ? h('small', {}, `${Math.round((100 * net) / ti)}% των εσόδων`) : null)),
    section('income', 'Έσοδα', inc, ti, 'Κανένα έσοδο'),
    section('expense', 'Λοιπά έξοδα', other, to2, 'Κανένα άλλο έξοδο'),
    section('subtracted', 'Αφαιρούνται', sub, ts, 'Κανένα έξοδο δεν αφαιρείται'));
}

/** Πάτημα γραμμής: ανάλυση σε υποκατηγορίες ή λίστα κινήσεων */
function openRow(r) {
  if (!r.category_id) return;
  if (!parent && subCategories(r.category_id, true).length) { parent = r.category_id; refresh(); return; }
  // Στη λίστα υποκατηγοριών, η γραμμή της ίδιας της κύριας = κινήσεις χωρίς υποκατηγορία
  go(`list/cat/${r.category_id}${parent && r.category_id === parent ? '/only' : ''}`);
}
