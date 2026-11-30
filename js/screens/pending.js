// =====================================================================
// pending.js — «Από λογιστήριο»: εκκρεμότητες (ερωτήσεις) + νέες αυτόματες εγγραφές.
// Κάθε απάντηση καταχωρεί αμέσως την κίνηση και «μαθαίνει» τον πληρωτή,
// ώστε την επόμενη φορά να μπει αυτόματα.
// =====================================================================
import { h, put, ICON, guard } from '../core/ui.js';
import { imports } from '../core/db.js';
import { state, loadRefs, refreshRefs, accountById, mainCategories, subCategories } from '../core/store.js';
import { money, plain, dmy } from '../core/format.js';
import { back, refresh } from '../core/router.js';
import { txnRow } from './transactions.js';

export default {
  tab: 'txns',
  async render(root) {
    await loadRefs();
    const body = h('div', { class: 'scroll' }, h('p', { class: 'empty' }, 'Φόρτωση…'));
    put(root,
      h('header', { class: 'top' },
        h('button', { class: 'icon-btn ghost', 'aria-label': 'Πίσω', html: ICON.left, onClick: back }),
        h('h1', {}, 'Από λογιστήριο'),
        h('span', { class: 'icon-btn ghost', 'aria-hidden': 'true' })),
      body);

    try {
      const seenAt = await imports.seenAt();
      const [pending, recent] = await Promise.all([imports.pending(), imports.recent(seenAt)]);
      put(body,
        pending.length ? [
          h('div', { class: 'group-head warn' }, h('span', {}, `Θέλουν απόφαση (${pending.length})`)),
          pending.map(pendingCard),
        ] : null,
        h('div', { class: 'group-head' }, h('span', {}, recent.length ? `Νέες αυτόματες εγγραφές (${recent.length})` : 'Δεν υπάρχουν νέες εγγραφές')),
        recent.map((t) => txnRow(t, true)),
        recent.length ? h('div', { class: 'pad' },
          h('button', { class: 'btn btn-block', onClick: async () => { await guard(() => imports.markSeen(), 'Εντάξει'); back(); } }, 'Τα είδα')) : null);
    } catch (e) {
      put(body, h('p', { class: 'empty' }, e.message));
    }
  },
};

/** Μία εκκρεμότητα: τι ήρθε από το λογιστήριο, η ερώτηση, και οι επιλογές */
function pendingCard(it) {
  if (it.sheet_missing) return missingCard(it);
  if (it.transfer) return transferCard(it);
  const kind = it.signed_amount < 0 ? 'expense' : 'income';
  const small = Math.abs(it.signed_amount) < 5;
  const select = categorySelect(kind, it.category_id);
  const amountIn = h('input', { type: 'text', inputmode: 'decimal', value: String(it.final_amount ?? 5).replace('.', ','), 'aria-label': 'Τελικό ποσό' });

  const done = async (action) => {
    const amount = Number(String(amountIn.value).replace(',', '.'));
    if (action === 'create' && !select.value) { select.focus(); return; }
    const r = await guard(() => imports.resolve(it.id, action, select.value || null, amount > 0 ? amount : null),
      { skip: 'Παραλείφθηκε', same: 'Ενώθηκε με την υπάρχουσα', create: 'Καταχωρήθηκε' }[action]);
    if (r !== undefined) { await refreshRefs().catch(() => {}); refresh(); }
  };

  // Μοιάζει με κίνηση που πέρασες με το χέρι → «Ίδια» ή «Νέα»
  const maybeSame = !!it.duplicate_of_txn_id;
  return h('div', { class: 'pending-card' },
    h('div', { class: 'pc-head' },
      h('span', { class: 'grow' }, h('b', {}, it.payee || '—'), ' · ', it.details || ''),
      h('span', { class: kind === 'income' ? 'inc' : 'exp' }, money(Math.abs(it.signed_amount)))),
    h('div', { class: 'row-sub' }, `${dmy(it.occurred_on)} · ${accountById(it.account_id)?.name || it.bank_label}`),
    h('p', { class: 'pc-q' }, it.question || 'Τι κάνουμε;'),
    h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Κατηγορία'), select),
    h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Ποσό'), amountIn, h('span', { class: 'unit' }, '€')),
    maybeSame ? h('div', { class: 'actions' },
      h('button', { class: 'btn', onClick: () => done('skip') }, 'Παράλειψη'),
      h('button', { class: 'btn', onClick: () => done('same') }, 'Ίδια'),
      h('button', { class: 'btn btn-primary grow', onClick: () => done('create') }, 'Νέα')) :
    h('div', { class: 'actions' },
      h('button', { class: 'btn', onClick: () => done('skip') }, 'Παράλειψη'),
      small ? h('button', { class: 'btn', onClick: () => { amountIn.value = '5'; done('create'); } }, "Κάν' το 5") : null,
      h('button', { class: 'btn btn-primary grow', onClick: () => done('create') }, 'Καταχώρηση')));
}

/** Λίστα επιλογών κατηγορίας: κύριες κατηγορίες με τις υποκατηγορίες τους από κάτω */
function categorySelect(kind, selectedId) {
  return h('select', { class: 'field-val', 'aria-label': 'Κατηγορία' },
    h('option', { value: '' }, '— Διάλεξε —'),
    mainCategories(kind).map((c) => {
      const subs = subCategories(c.id);
      return subs.length
        ? h('optgroup', { label: plain(c.name) },
            h('option', { value: c.id, selected: c.id === selectedId }, `${plain(c.name)} (γενικά)`),
            subs.map((s) => h('option', { value: s.id, selected: s.id === selectedId }, plain(s.name))))
        : h('option', { value: c.id, selected: c.id === selectedId }, plain(c.name));
    }));
}

/** Γραμμή που έσβησε το λογιστήριο από το Sheet: «Κράτα» ή «Σβήσε» την κίνηση */
function missingCard(it) {
  const kind = it.signed_amount < 0 ? 'expense' : 'income';
  const done = async (action) => {
    const r = await guard(() => imports.resolveMissing(it.id, action), action === 'delete' ? 'Σβήστηκε' : 'Κρατήθηκε');
    if (r !== undefined) { await refreshRefs().catch(() => {}); refresh(); }
  };
  return h('div', { class: 'pending-card missing' },
    h('div', { class: 'pc-head' },
      h('span', { class: 'grow' }, h('b', {}, it.payee || '—'), ' · ', it.details || ''),
      h('span', { class: kind === 'income' ? 'inc' : 'exp' }, money(Math.abs(it.signed_amount)))),
    h('div', { class: 'row-sub' }, `${dmy(it.occurred_on)} · ${accountById(it.account_id)?.name || it.bank_label}`),
    h('p', { class: 'pc-q' }, it.question),
    h('div', { class: 'actions' },
      h('button', { class: 'btn', onClick: () => done('keep') }, 'Κράτα'),
      h('button', { class: 'btn btn-danger grow', onClick: () => done('delete') }, 'Σβήσε')));
}

/** Μεταφορά χωρίς τη δεύτερη πλευρά στο λογιστήριο (π.χ. ΙΔΙΟΣ → ανάληψη): ποιος είναι ο άλλος λογαριασμός; */
function transferCard(it) {
  const out = it.signed_amount < 0;
  const cash = state.refs.accounts.find((a) => /^cash$/i.test(a.name));
  const select = h('select', { class: 'field-val', 'aria-label': out ? 'Προς λογαριασμό' : 'Από λογαριασμό' },
    state.refs.groups.slice().sort((a, b) => a.sort_order - b.sort_order).map((g) => {
      const accs = state.refs.accounts.filter((a) => a.group_id === g.id && !a.is_hidden && a.id !== it.account_id);
      return accs.length ? h('optgroup', { label: g.name }, accs.map((a) => h('option', { value: a.id, selected: a.id === cash?.id }, a.name))) : null;
    }));
  const done = async (accountId) => {
    const r = await guard(() => imports.resolveTransfer(it.id, accountId), accountId ? 'Καταχωρήθηκε η μεταφορά' : 'Εντάξει — διάλεξε κατηγορία');
    if (r !== undefined) { await refreshRefs().catch(() => {}); refresh(); }
  };
  return h('div', { class: 'pending-card transfer' },
    h('div', { class: 'pc-head' },
      h('span', { class: 'grow' }, h('b', {}, it.payee || '—'), ' · ', it.details || ''),
      h('span', { class: 'tr' }, money(Math.abs(it.signed_amount)))),
    h('div', { class: 'row-sub' }, `${dmy(it.occurred_on)} · ${accountById(it.account_id)?.name || it.bank_label}`),
    h('p', { class: 'pc-q' }, it.question),
    h('label', { class: 'field' }, h('span', { class: 'field-label' }, out ? 'Προς' : 'Από'), select),
    h('div', { class: 'actions' },
      h('button', { class: 'btn', onClick: () => done(null) }, 'Δεν είναι μεταφορά'),
      h('button', { class: 'btn btn-primary grow', onClick: () => done(select.value) }, 'Μεταφορά')));
}
