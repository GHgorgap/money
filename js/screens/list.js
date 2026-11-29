// =====================================================================
// list.js — Κινήσεις μίας κατηγορίας ή ενός λογαριασμού, ανά μήνα.
//   #/list/cat/<id>        κατηγορία (+ οι υποκατηγορίες της)
//   #/list/cat/<id>/only   μόνο η ίδια η κατηγορία (όχι οι υποκατηγορίες)
//   #/list/acc/<id>        λογαριασμός (και μεταφορές προς/από αυτόν)
// Πάνω: γράφημα ανά μήνα (σύνολο κατηγορίας ή υπόλοιπο λογαριασμού στο τέλος μήνα).
// Δεδομένα από την ίδια cache μήνα με τις Κινήσεις → δουλεύει και offline.
// =====================================================================
import { h, put, ICON } from '../core/ui.js';
import { txns } from '../core/db.js';
import { state, loadRefs, categoryById, accountById, subCategories, balanceOf } from '../core/store.js';
import { money, MONTHS, plain } from '../core/format.js';
import { back } from '../core/router.js';
import { daySections, signedSums, sums, totalsBar } from './transactions.js';
import { logInfo } from '../core/log.js';
import { monthChart } from '../core/chart.js';

const screen = {
  tab: 'stats',
  async render(root, type, id, only) {
    await loadRefs();
    const isAcc = type === 'acc';
    screen.tab = isAcc ? 'accounts' : 'stats';           // ενεργή καρτέλα στο μενού
    const acc = isAcc ? accountById(id) : null;
    const cat = isAcc ? null : categoryById(id);
    if (!acc && !cat) { put(root, h('p', { class: 'empty' }, 'Δεν βρέθηκε')); return; }

    // Ποιες κινήσεις ανήκουν εδώ
    const catIds = cat ? new Set([cat.id, ...(only ? [] : subCategories(cat.id, true).map((c) => c.id))]) : null;
    const belongs = isAcc ? (t) => t.account_id === id || t.to_account_id === id : (t) => catIds.has(t.category_id);
    // Από τη σκοπιά του λογαριασμού: μεταφορά προς αυτόν = μπαίνουν χρήματα
    const signFor = isAcc ? (t) => (t.kind === 'income' || (t.kind === 'transfer' && t.to_account_id === id) ? 'inc' : 'exp') : null;

    const parent = cat?.parent_id ? categoryById(cat.parent_id) : null;
    const name = isAcc ? acc.name : parent ? `${plain(parent.name)} / ${plain(cat.name)}` : `${plain(cat.name)}${only ? ' (γενικά)' : ''}`;
    const title = h('div', { class: 'month-title' });
    const totals = h('div', { class: 'totals' });
    const body = h('div', { class: 'scroll' });
    const chart = monthChart({
      query: isAcc ? { accountId: id } : { kind: cat.kind, categoryIds: [...catIds] },
      tone: isAcc ? 'bal' : cat.kind === 'income' ? 'inc' : 'exp',
      onPick: (y, m) => { state.y = y; state.m = m; load(); },
    });
    const shift = (d) => { state.m += d; if (state.m < 0) { state.m = 11; state.y -= 1; } if (state.m > 11) { state.m = 0; state.y += 1; } load(); };

    put(root,
      h('header', { class: 'top' },
        h('button', { class: 'icon-btn ghost', 'aria-label': 'Πίσω', html: ICON.left, onClick: back }),
        h('div', { class: 'month-nav' },
          h('button', { class: 'icon-btn ghost', 'aria-label': 'Προηγούμενος', html: ICON.left, onClick: () => shift(-1) }),
          title,
          h('button', { class: 'icon-btn ghost', 'aria-label': 'Επόμενος', html: ICON.right, onClick: () => shift(1) })),
        h('span', { class: 'icon-btn ghost', 'aria-hidden': 'true' })),
      h('div', { class: 'list-title' }, h('b', {}, name),
        isAcc ? h('span', { class: 'muted small' }, `Υπόλοιπο σήμερα ${money(balanceOf(id))}`) : null),
      totals, chart.el, body);

    async function load() {
      title.textContent = `${MONTHS[state.m]} ${state.y}`;
      chart.show(state.y, state.m);
      put(body, h('p', { class: 'empty' }, 'Φόρτωση…'));
      try {
        const { data, offline } = await txns.month(state.y, state.m);
        const list = data.filter(belongs);
        if (isAcc) {
          const s = signedSums(list, signFor);
          put(totals,
            h('div', {}, h('span', {}, 'Εισροές'), h('b', { class: 'inc' }, money(s.inc))),
            h('div', {}, h('span', {}, 'Εκροές'), h('b', { class: 'exp' }, money(s.exp))),
            h('div', {}, h('span', {}, 'Διαφορά'), h('b', {}, money(s.net))));
        } else {
          totalsBar(totals, sums(list));
        }
        put(body,
          offline ? h('p', { class: 'offline-note', html: `${ICON.cloudOff} Χωρίς σύνδεση — τελευταία αποθηκευμένα` }) : null,
          list.length ? daySections(list, signFor) : h('p', { class: 'empty' }, 'Καμία κίνηση αυτόν τον μήνα'));
        logInfo('ui.list', 'Λίστα', { type, id, n: list.length });
      } catch (e) {
        put(body, h('p', { class: 'empty' }, e.message));
      }
    }
    await load();
  },
};
export default screen;
