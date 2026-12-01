// =====================================================================
// list.js — Κινήσεις μίας κατηγορίας ή ενός λογαριασμού για την επιλεγμένη περίοδο.
//   #/list/cat/<id>        κατηγορία (+ οι υποκατηγορίες της)
//   #/list/cat/<id>/only   μόνο η ίδια η κατηγορία (όχι οι υποκατηγορίες)
//   #/list/acc/<id>        λογαριασμός (και μεταφορές προς/από αυτόν)
// Περίοδος: ίδια με τα Στατιστικά (Εβδομάδα / Μήνας / Έτος / Περίοδος), κοινή κεφαλίδα periodBar.
// Πάνω: γράφημα (σύνολο κατηγορίας ή υπόλοιπο λογαριασμού στο τέλος κάθε διαστήματος).
// =====================================================================
import { h, put, ICON } from '../core/ui.js';
import { txns, stats } from '../core/db.js';
import { loadRefs, categoryById, accountById, subCategories, balanceOf } from '../core/store.js';
import { money, plain } from '../core/format.js';
import { back, refresh, go } from '../core/router.js';
import { daySections, signedSums, sums, totalsBar } from './transactions.js';
import { logInfo } from '../core/log.js';
import { monthChart } from '../core/chart.js';
import { current, isoRange, setPeriod, addDays, dmyDay, todayIso } from '../core/period.js';
import { periodBar } from '../core/periodbar.js';
import { categoryBlock } from './stats.js';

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
    // Από τη σκοπιά του λογαριασμού: μεταφορά προς αυτόν = εισροή
    const signFor = isAcc ? (t) => (t.kind === 'income' || (t.kind === 'transfer' && t.to_account_id === id) ? 'inc' : 'exp') : null;

    const parent = cat?.parent_id ? categoryById(cat.parent_id) : null;
    const name = isAcc ? acc.name : parent ? `${plain(parent.name)} / ${plain(cat.name)}` : `${plain(cat.name)}${only ? ' (γενικά)' : ''}`;
    const totals = h('div', { class: 'totals' });
    const balLine = h('span', { class: 'muted small' });
    const body = h('div', { class: 'scroll' }, h('p', { class: 'empty' }, 'Φόρτωση…'));
    const chart = monthChart({
      query: isAcc ? { accountId: id } : { kind: cat.kind, categoryIds: [...catIds] },
      tone: isAcc ? 'bal' : cat.kind === 'income' ? 'inc' : 'exp',
      onPick: (p) => { setPeriod(p); refresh(); },
    });

    put(root,
      periodBar({ onChange: refresh, onBack: back }),
      h('div', { class: 'list-title' }, h('b', {}, name), balLine),
      // Λογαριασμός λογιστηρίου (ρύθμιση στη βάση, όχι στον κώδικα): σύγκριση με το Excel
      isAcc && acc.auto_import && acc.sheet_tab
        ? h('button', { class: 'compare-link', onClick: () => go(`compare/${id}`) }, 'Σύγκριση με λογιστήριο ›') : null,
      totals, chart.el, body,
      // + → φωνή, με αυτόν τον λογαριασμό/κατηγορία ως πρόταση όταν δεν ειπωθεί άλλος
      h('button', { class: 'fab', 'aria-label': 'Νέα κίνηση', html: ICON.plus, onClick: () => go(`voice/${isAcc ? 'acc' : 'cat'}/${id}`) }));

    const p = current();
    chart.show(p);
    try {
      const [from, to] = isoRange(p);
      const { data, offline } = await txns.range(from, to);
      const list = data.filter(belongs);
      // Λογαριασμός: υπόλοιπο στο τέλος της περιόδου (ή σήμερα, αν η περίοδος συνεχίζεται) + ανά ημέρα
      let endBal = null;
      if (isAcc) {
        const lastDay = addDays(p.end, -1) < todayIso() ? addDays(p.end, -1) : todayIso();
        endBal = Number((await stats.balanceAt(id, to).catch(() => ({ data: balanceOf(id) }))).data);
        balLine.textContent = `Υπόλοιπο στις ${dmyDay(lastDay)}: ${money(endBal)}`;
      }
      if (isAcc) {
        const s = signedSums(list, signFor);
        put(totals,
          h('div', {}, h('span', {}, 'Εισροές'), h('b', { class: 'inc' }, money(s.inc))),
          h('div', {}, h('span', {}, 'Εκροές'), h('b', { class: 'exp' }, money(s.exp))),
          h('div', {}, h('span', {}, 'Διαφορά'), h('b', {}, money(s.net))));
      } else {
        totalsBar(totals, sums(list));
      }
      // Κύρια κατηγορία με υποκατηγορίες: ανάλυση ανά υποκατηγορία (όπως στο Money Manager)·
      // πάτημα → κινήσεις της υποκατηγορίας («γενικά» = κινήσεις απευθείας στην κύρια)
      const subs = !isAcc && !only ? subCategories(cat.id, true) : [];
      let content;
      if (subs.length && list.length) {
        const by = new Map();
        for (const t of list) by.set(t.category_id, (by.get(t.category_id) || 0) + Number(t.amount));
        const rows = [...subs.map((s) => ({ category_id: s.id, name: s.name, total: by.get(s.id) || 0 })),
                      { category_id: cat.id, name: `${plain(cat.name)} (γενικά)`, total: by.get(cat.id) || 0, only: true }]
          .filter((r) => r.total > 0).sort((a, b) => b.total - a.total);
        const total = rows.reduce((s, r) => s + r.total, 0);
        content = h('div', { class: 'sub-breakdown' },
          categoryBlock(rows, total, (r) => go(`list/cat/${r.category_id}${r.only ? '/only' : ''}`), cat.kind));
      } else {
        content = list.length ? daySections(list, signFor, endBal, `${isAcc ? 'acc' : 'cat'}/${id}`) : h('p', { class: 'empty' }, 'Καμία κίνηση σε αυτή την περίοδο');
      }
      put(body,
        offline ? h('p', { class: 'offline-note', html: `${ICON.cloudOff} Χωρίς σύνδεση — τελευταία αποθηκευμένα` }) : null,
        content);
      logInfo('ui.list', 'Λίστα', { type, id, period: p, n: list.length });
    } catch (e) {
      put(body, h('p', { class: 'empty' }, e.message));
    }
  },
};
export default screen;
