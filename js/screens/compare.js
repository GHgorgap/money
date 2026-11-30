// =====================================================================
// compare.js — «Σύγκριση με λογιστήριο»: υπόλοιπο ανά ημέρα Excel ↔ εφαρμογή για έναν λογαριασμό.
//   #/compare/<accountId>   — περίοδος από την κοινή κεφαλίδα (Ημέρα/Εβδομάδα/Μήνας/Έτος/Περίοδος)
// Η εφαρμογή στρογγυλεύει στο 5, οπότε μικρή διαφορά είναι αναμενόμενη. Τονίζονται (κόκκινα) οι ημέρες
// όπου η διαφορά αλλάζει περισσότερο απ' όσο εξηγεί η στρογγυλοποίηση· η ΠΡΩΤΗ είναι το πιθανό λάθος.
// Πάτημα ημέρας → οι κινήσεις του λογαριασμού εκείνη την ημέρα.
// =====================================================================
import { h, put, ICON } from '../core/ui.js';
import { compareApi } from '../core/db.js';
import { loadRefs, accountById } from '../core/store.js';
import { money } from '../core/format.js';
import { back, refresh, go } from '../core/router.js';
import { current, setPeriod, periodOf, parts, dmyDay } from '../core/period.js';
import { periodBar } from '../core/periodbar.js';
import { WEEKDAYS } from '../core/format.js';
import { logInfo } from '../core/log.js';

const wd = (day) => { const p = parts(day); return WEEKDAYS[new Date(Date.UTC(p.y, p.m, p.d)).getUTCDay()]; };

export default {
  tab: 'accounts',
  async render(root, id) {
    await loadRefs();
    const acc = accountById(id);
    const body = h('div', { class: 'scroll' }, h('p', { class: 'empty' }, 'Διαβάζω το Excel του λογιστηρίου…'));
    put(root,
      periodBar({ onChange: refresh, onBack: back }),
      h('div', { class: 'list-title' }, h('b', {}, acc?.name || 'Λογαριασμός'), h('span', { class: 'muted small' }, 'Excel ↔ εφαρμογή')),
      body);
    const p = current();
    try {
      const r = await compareApi.account(id, p.start, p.end);
      logInfo('ui.compare', 'Σύγκριση', { id, period: p, days: r.days.length, firstFlag: r.firstFlag });
      const head = h('div', { class: 'cmp-row cmp-head' },
        h('span', {}, 'Ημέρα'), h('span', {}, 'Excel'), h('span', {}, 'Εφαρμογή'), h('span', {}, 'Διαφορά'));
      const open = r.opening.sheet === null ? null : h('div', { class: 'cmp-row cmp-open' },
        h('span', {}, 'Αρχή'), h('span', {}, money(r.opening.sheet)), h('span', {}, money(r.opening.app)), h('span', {}, money(r.opening.diff)));
      put(body,
        h('p', { class: `cmp-verdict ${r.firstFlag ? 'bad' : 'good'}` },
          r.firstFlag ? `⚠ Η διαφορά αλλάζει απότομα στις ${dmyDay(r.firstFlag)} — εκεί είναι πιθανότατα το λάθος.`
            : r.days.length ? '✓ Καμία απότομη αλλαγή στη διαφορά σε αυτή την περίοδο (μόνο στρογγυλοποιήσεις).'
            : 'Καμία κίνηση σε αυτή την περίοδο.'),
        head, open,
        r.days.map((d) => h('button', { class: `cmp-row ${d.flag ? 'flag' : ''} ${d.day === r.firstFlag ? 'first' : ''}`,
          onClick: () => { setPeriod(periodOf('day', d.day)); go(`list/acc/${id}`); } },
          h('span', {}, `${wd(d.day)} ${dmyDay(d.day).slice(0, 5)}`),
          h('span', {}, money(d.sheet)), h('span', {}, money(d.app)),
          h('span', { class: 'cmp-diff' }, money(d.diff), d.delta ? h('small', {}, `${d.delta > 0 ? '+' : ''}${money(d.delta)}`) : null))),
        h('p', { class: 'muted small pad' }, 'Η εφαρμογή στρογγυλεύει τα ποσά στο 5, οπότε μικρή διαφορά είναι φυσιολογική. Κόκκινο = αλλαγή μεγαλύτερη από όσο εξηγεί η στρογγυλοποίηση.'));
    } catch (e) {
      put(body, h('p', { class: 'empty' }, e.message));
    }
  },
};
