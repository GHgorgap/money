// =====================================================================
// transactions.js — Οθόνη «Κινήσεις»: Ημερήσια (ανά μέρα) και Μηνιαία (ανά μήνα της χρονιάς).
// Πάτημα σε κίνηση → επεξεργασία. Αναζήτηση σε όλα τα χρόνια.
// =====================================================================
import { h, put, ICON } from '../core/ui.js';
import { txns, outbox, imports } from '../core/db.js';
import { state, loadRefs, accountById, categoryById } from '../core/store.js';
import { money, MONTHS, MONTHS_SHORT, WEEKDAYS, athensParts, plain, dmy } from '../core/format.js';
import { go, refresh } from '../core/router.js';
import { swipeable } from '../core/swipe.js';
import { deleteWithUndo, repeatTxn } from '../core/actions.js';

let view = 'daily';  // daily | monthly

export default {
  tab: 'txns',
  async render(root) {
    await loadRefs();
    const body = h('div', { class: 'scroll' });
    const totals = h('div', { class: 'totals' });
    const title = h('div', { class: 'month-title' });

    const shift = (d) => {
      if (view === 'monthly') state.y += d;
      else { state.m += d; if (state.m < 0) { state.m = 11; state.y -= 1; } if (state.m > 11) { state.m = 0; state.y += 1; } }
      load();
    };
    const tabs = h('div', { class: 'seg' },
      ['daily', 'monthly'].map((v) => h('button', { class: view === v ? 'on' : '', onClick: () => { view = v; render2(); } },
        v === 'daily' ? 'Ημερήσια' : 'Μηνιαία')));
    const render2 = () => { tabs.querySelectorAll('button').forEach((b, i) => b.classList.toggle('on', ['daily', 'monthly'][i] === view)); load(); };

    put(root, 
      h('header', { class: 'top' },
        h('button', { class: 'icon-btn', 'aria-label': 'Αναζήτηση', html: ICON.search, onClick: () => openSearch(root) }),
        h('div', { class: 'month-nav' },
          h('button', { class: 'icon-btn ghost', 'aria-label': 'Προηγούμενο', html: ICON.left, onClick: () => shift(-1) }),
          title,
          h('button', { class: 'icon-btn ghost', 'aria-label': 'Επόμενο', html: ICON.right, onClick: () => shift(1) })),
        h('span', { class: 'icon-btn ghost', 'aria-hidden': 'true' })),
      tabs, totals, outboxBanner(), importBanner(), body,
      fabs(''));

    async function load() {
      title.textContent = view === 'monthly' ? String(state.y) : `${MONTHS[state.m]} ${state.y}`;
      put(body, h('p', { class: 'empty' }, 'Φόρτωση…'));
      try {
        if (view === 'daily') {
          const { data, offline } = await txns.month(state.y, state.m);
          renderDaily(body, totals, data, offline);
        } else {
          const months = await Promise.all([...Array(12).keys()].map((m) => txns.month(state.y, m).then((r) => r.data).catch(() => [])));
          renderMonthly(body, totals, months);
        }
      } catch (e) {
        put(body, h('p', { class: 'empty' }, e.message));
      }
    }
    await load();
  },
};

export function sums(list) {
  let inc = 0, exp = 0;
  for (const t of list) { if (t.kind === 'income') inc += +t.amount; else if (t.kind === 'expense') exp += +t.amount; }
  return { inc, exp, net: inc - exp };
}

export function totalsBar(el, { inc, exp, net }) {
  put(el, 
    h('div', {}, h('span', {}, 'Έσοδα'), h('b', { class: 'inc' }, money(inc))),
    h('div', {}, h('span', {}, 'Έξοδα'), h('b', { class: 'exp' }, money(exp))),
    h('div', {}, h('span', {}, 'Σύνολο'), h('b', {}, money(net))));
}

function renderDaily(body, totals, list, offline) {
  totalsBar(totals, sums(list));
  if (!list.length) { put(body, h('p', { class: 'empty' }, 'Καμία κίνηση αυτόν τον μήνα')); return; }
  put(body,
    offline ? h('p', { class: 'offline-note', html: `${ICON.cloudOff} Χωρίς σύνδεση — τελευταία αποθηκευμένα` }) : null,
    daySections(list));
}

/** Κινήσεις ομαδοποιημένες ανά ημέρα (κοινό για Κινήσεις, κατηγορία, λογαριασμό).
 *  signFor(t) → 'inc' | 'exp' για τα σύνολα ημέρας (π.χ. μεταφορές ενός λογαριασμού).
 *  endBalance: υπόλοιπο λογαριασμού στο τέλος της πιο πρόσφατης ημέρας της λίστας → σε κάθε ημέρα
 *  φαίνεται το υπόλοιπο στο τέλος της (υπολογίζεται προς τα πίσω από τις κινήσεις).
 *  Πάτημα στη γραμμή ημέρας → νέα κίνηση (φωνή) με αυτή την ημερομηνία· ctx = 'acc/<id>' | 'cat/<id>' για πρόταση. */
// Δύο κουμπιά κάτω δεξιά: «+» → χειροκίνητη καταχώρηση, μικρόφωνο (από πάνω) → φωνητική.
// ctx: '' ή 'acc/<id>' ή 'cat/<id>' ώστε να προεπιλέγεται ο λογαριασμός/κατηγορία.
export function fabs(ctx = '') {
  const tail = ctx ? `/${ctx}` : '';
  return h('div', { class: 'fabs' },
    h('button', { class: 'fab fab-mic', 'aria-label': 'Φωνητική καταχώρηση', html: ICON.mic, onClick: () => go(`voice${tail}`) }),
    h('button', { class: 'fab', 'aria-label': 'Νέα κίνηση', html: ICON.plus, onClick: () => go(`entry${tail}`) }));
}

export function daySections(list, signFor = null, endBalance = null, ctx = '') {
  const days = new Map();
  const multiMonth = new Set(list.map((t) => { const p = athensParts(t.occurred_at); return p.y * 12 + p.m; })).size > 1;
  for (const t of list) {
    const p = athensParts(t.occurred_at);
    const k = `${p.y}-${p.m}-${p.d}`;
    if (!days.has(k)) days.set(k, { p, items: [] });
    days.get(k).items.push(t);
  }
  let running = endBalance;                               // η λίστα είναι νεότερες → παλαιότερες
  return [...days.values()].map(({ p, items }) => {
      const s = signFor ? signedSums(items, signFor) : sums(items);
      const dayEnd = running;
      if (running !== null) running -= s.net;
      return h('section', { class: 'day' },
        h('div', { class: 'day-head', role: 'button', title: 'Νέα κίνηση αυτή την ημέρα',
          onClick: () => go(`entry/${ctx ? `${ctx}/` : ''}d/${p.y}-${String(p.m + 1).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`) },
          h('span', { class: 'day-num' }, p.d),
          h('span', { class: `wd ${p.wd === 6 ? 'sat' : p.wd === 0 ? 'sun' : ''}` }, WEEKDAYS[p.wd]),
          multiMonth ? h('span', { class: 'day-my' }, `${String(p.m + 1).padStart(2, '0')}/${p.y}`) : null,
          dayEnd !== null ? h('span', { class: 'day-bal', title: 'Υπόλοιπο στο τέλος της ημέρας' }, `υπόλ. ${money(dayEnd)}`) : null,
          h('span', { class: 'grow' }),
          s.inc ? h('span', { class: 'inc' }, money(s.inc)) : null,
          s.exp ? h('span', { class: 'exp' }, money(s.exp)) : null),
        items.map((t) => txnRow(t, false, signFor)));
    });
}

/** Σύνολα όπου κάθε κίνηση μετράει ως έσοδο/έξοδο σύμφωνα με signFor (και οι μεταφορές) */
export function signedSums(list, signFor) {
  let inc = 0, exp = 0;
  for (const t of list) { if (signFor(t) === 'inc') inc += +t.amount; else exp += +t.amount; }
  return { inc, exp, net: inc - exp };
}

/** Μία γραμμή κίνησης (κοινή για όλες τις λίστες) με swipe/hover για Διαγραφή & Επανάληψη.
 *  signFor: προαιρετικά, χρώμα ποσού για μεταφορές από τη σκοπιά ενός λογαριασμού. */
export function txnRow(t, withDate = false, signFor = null) {
  const acc = accountById(t.account_id)?.name || '—';
  let catLine1 = 'Μεταφορά', catLine2 = '';
  if (t.kind !== 'transfer') {
    const c = categoryById(t.category_id);
    const parent = c?.parent_id ? categoryById(c.parent_id) : null;
    catLine1 = plain(parent ? parent.name : c?.name);
    catLine2 = parent ? plain(c.name) : '';
  }
  const sub = t.kind === 'transfer' ? `${acc} → ${accountById(t.to_account_id)?.name || '—'}` : acc;
  // Αυτόματη εισαγωγή από λογιστήριο: μπλε φόντο + σημάδι
  const amtClass = signFor ? signFor(t) : t.kind === 'income' ? 'inc' : t.kind === 'expense' ? 'exp' : 'tr';
  const row = h('button', { class: `row ${t.source === 'import' ? 'is-import' : ''}`, onClick: () => go(`entry/${t.id}`),
    title: t.origin ? `Λογιστήριο: ${t.origin.payee || ''} · ${t.origin.details || ''} · ${money(Math.abs(t.origin.signed_amount))}` : null },
    h('span', { class: 'row-cat' }, catLine1, catLine2 ? h('br') : null, catLine2),
    h('span', { class: 'row-main' },
      h('span', { class: 'row-note' }, t.note || (t.kind === 'transfer' ? 'Μεταφορά' : catLine1)),
      h('span', { class: 'row-sub' }, t.source === 'import' ? h('span', { class: 'imp-badge' }, 'λογιστήριο') : null,
        withDate ? `${dmy(t.occurred_at)} · ${sub}` : sub)),
    h('span', { class: `row-amt ${amtClass}` }, money(t.amount)));
  return swipeable(row, { onDelete: () => deleteWithUndo(t.id), onRepeat: () => repeatTxn(t.id) });
}

function renderMonthly(body, totals, months) {
  const all = months.flat();
  totalsBar(totals, sums(all));
  put(body, ...months.map((list, m) => ({ list, m })).reverse()
    .filter(({ list }) => list.length)
    .map(({ list, m }) => {
      const s = sums(list);
      return h('button', { class: 'row month-row', onClick: () => { state.m = m; view = 'daily'; refresh(); } },
        h('span', { class: 'row-main' }, h('span', { class: 'row-note' }, MONTHS[m]), h('span', { class: 'row-sub' }, `${list.length} κινήσεις`)),
        h('span', { class: 'month-sums' }, h('span', { class: 'inc' }, money(s.inc)), h('span', { class: 'exp' }, money(s.exp)),
          h('span', { class: 'muted small' }, `Σύνολο ${money(s.net)}`)));
    }));
  if (!all.length) put(body, h('p', { class: 'empty' }, `Καμία κίνηση το ${MONTHS_SHORT[0]}–${MONTHS_SHORT[11]} ${state.y}`));
}

/** Banner «Μπήκαν Ν νέες εγγραφές από το λογιστήριο» (φορτώνει ασύγχρονα, δεν καθυστερεί τη λίστα) */
/** Ειδοποίηση λογιστηρίου στην αρχική.
 *  Νέες εγγραφές / εκκρεμότητες → «Δες ›» στις Εκκρεμότητες.
 *  Διαφορές υπολοίπου: όχι εδώ (μόνο push + «Σύγκριση με λογιστήριο» στον λογαριασμό). */
function importBanner() {
  const el = h('div', { class: 'import-banner', hidden: true });
  imports.status().then((st) => {
    // προειδοποιήσεις του τελευταίου νυχτερινού ελέγχου (μόνο αν έγινε τις τελευταίες 36 ώρες)
    const last = st?.last_sync && Date.now() - Date.parse(st.last_sync.ran_at) < 36 * 3600e3 ? st.last_sync.result : null;
    // Οι διαφορές υπολοίπου ΔΕΝ εμφανίζονται εδώ (επιλογή χρήστη 30/11/2026): μόνο στο push και στη «Σύγκριση με λογιστήριο»
    const warns = [
      last?.stale ? h('span', { class: 'banner-warn' }, `⚠ Καμία νέα κίνηση από το λογιστήριο εδώ και ${last.stale_days} ημέρες`) : null,
    ].filter(Boolean);
    if (!st || (!st.new_count && !st.pending && !st.labels && !warns.length)) return;
    const parts = [];
    if (st.labels) parts.push(st.labels === 1 ? 'Νέος λογαριασμός στο λογιστήριο' : `${st.labels} νέοι λογαριασμοί στο λογιστήριο`);
    if (st.new_count) parts.push(`Μπήκαν ${st.new_count} νέες εγγραφές από το λογιστήριο`);
    if (st.pending) parts.push(`${st.pending} θέλουν απόφαση`);
    put(el, h('span', { class: 'dot' }),
      h('span', { class: 'grow' },
        parts.length ? h('a', { class: 'banner-main', href: '#/pending' }, parts.join(' · '), h('b', {}, ' Δες ›')) : null,
        warns));
    el.classList.toggle('has-pending', !!st.pending || !!st.labels || warns.length > 0);
    el.hidden = false;
  }).catch(() => {});
  return el;
}

function outboxBanner() {
  const n = outbox.list().length;
  return n ? h('p', { class: 'offline-note', html: `${ICON.cloudOff} ${n} κινήσεις περιμένουν σύνδεση για αποστολή` }) : null;
}

/** Αναζήτηση σε όλα τα χρόνια (στη σημείωση) */
function openSearch(root) {
  const results = h('div', { class: 'scroll' });
  let timer;
  const input = h('input', { type: 'search', placeholder: 'Αναζήτηση σε όλα τα χρόνια…', 'aria-label': 'Αναζήτηση', onInput: () => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      const q = input.value.trim();
      if (q.length < 2) { put(results, ); return; }
      try {
        const list = await txns.search(q);
        const s = sums(list);
        put(results, 
          h('p', { class: 'muted small pad' }, `${list.length} κινήσεις · έξοδα ${money(s.exp)} · έσοδα ${money(s.inc)}`),
          ...list.map((t) => txnRow(t, true)));
      } catch (e) { put(results, h('p', { class: 'empty' }, e.message)); }
    }, 300);
  } });
  put(root, 
    h('header', { class: 'top' },
      h('button', { class: 'icon-btn', 'aria-label': 'Κλείσιμο', html: ICON.close, onClick: () => refresh() }),
      input),
    results);
  input.focus();
}
