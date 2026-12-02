// =====================================================================
// pending.js — «Από λογιστήριο»: εκκρεμότητες (ερωτήσεις) + νέες αυτόματες εγγραφές.
// Κάθε απάντηση καταχωρεί αμέσως την κίνηση και «μαθαίνει» τον πληρωτή,
// ώστε την επόμενη φορά να μπει αυτόματα.
// =====================================================================
import { h, put, ICON, guard, toast } from '../core/ui.js';
import { imports, sheetLabels } from '../core/db.js';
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
      const [pending, recent, labels] = await Promise.all([imports.pending(), imports.recent(seenAt), sheetLabels.pending().catch(() => [])]);
      put(body,
        labels.length ? [
          h('div', { class: 'group-head warn' }, h('span', {}, labels.length === 1 ? 'Νέος λογαριασμός στο λογιστήριο' : `Νέοι λογαριασμοί στο λογιστήριο (${labels.length})`)),
          labels.map(labelCard),
        ] : null,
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

/** Νέο όνομα λογαριασμού στο λογιστήριο: αντιστοίχιση σε υπάρχοντα · νέος λογαριασμός · αγνόηση.
 *  Μετά την αντιστοίχιση τρέχει αμέσως συγχρονισμός, ώστε να περάσουν οι κινήσεις του. */
function labelCard(l) {
  const r = state.refs;
  const groups = r.groups.slice().sort((a, b) => a.sort_order - b.sort_order);
  const choice = h('select', { class: 'field-val', 'aria-label': 'Τι να γίνει' },
    h('option', { value: '' }, '— Διαλέξτε —'),
    groups.map((g) => {
      const accs = r.accounts.filter((a) => a.group_id === g.id && !a.is_hidden);
      return accs.length ? h('optgroup', { label: `Αντιστοίχιση: ${g.name}` }, accs.map((a) => h('option', { value: a.id }, a.name))) : null;
    }),
    h('optgroup', { label: 'Άλλο' },
      h('option', { value: '__new' }, '+ Νέος λογαριασμός'),
      h('option', { value: '__ignore' }, 'Αγνόησέ το (να μη διαβάζεται)')));
  const nameIn = h('input', { type: 'text', class: 'field-val', value: l.label, maxlength: '60', 'aria-label': 'Όνομα νέου λογαριασμού' });
  const groupSel = h('select', { class: 'field-val', 'aria-label': 'Ομάδα' }, groups.map((g) => h('option', { value: g.id }, g.name)));
  const newBox = h('div', { hidden: true },
    h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Όνομα'), nameIn),
    h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Ομάδα'), groupSel));
  const hint = h('p', { class: 'muted small' });
  choice.addEventListener('change', () => {
    newBox.hidden = choice.value !== '__new';
    hint.textContent = choice.value === '__ignore' ? 'Δεν θα ξαναρωτήσει και οι κινήσεις του δεν θα περνάνε στην εφαρμογή.'
      : choice.value ? 'Από εδώ και πέρα οι κινήσεις του θα έρχονται αυτόματα από το λογιστήριο.' : '';
  });
  const save = async () => {
    const v = choice.value;
    if (!v) { choice.focus(); return; }
    const action = v === '__ignore' ? 'ignore' : v === '__new' ? 'new' : 'map';
    if (action === 'new' && !nameIn.value.trim()) { nameIn.focus(); return; }
    const ok = await guard(() => sheetLabels.resolve(l.label, action,
      { accountId: action === 'map' ? v : null, name: nameIn.value.trim(), groupId: groupSel.value }),
      action === 'ignore' ? 'Δεν θα ξαναρωτήσει' : 'Αντιστοιχίστηκε');
    if (ok === undefined) return;
    if (action !== 'ignore') {
      toast('Φέρνω τις κινήσεις του από το λογιστήριο…', 'info', 6000);
      const res = await guard(() => sheetLabels.syncNow());
      if (res && res !== true) {
        const got = (res.created ?? 0) + (res.merged ?? 0);
        toast(got || res.pending ? `Πέρασαν ${got} κινήσεις${res.pending ? ` · ${res.pending} θέλουν απόφαση` : ''}` : 'Δεν υπήρχαν νέες κινήσεις', 'ok', 4000);
      }
    }
    await refreshRefs().catch(() => {}); refresh();
  };
  return h('div', { class: 'pending-card' },
    h('div', { class: 'pc-head' }, h('span', { class: 'grow' }, h('b', {}, l.label))),
    h('div', { class: 'row-sub' }, l.n_rows
      ? `${l.n_rows} ${l.n_rows === 1 ? 'κίνηση' : 'κινήσεις'}${l.last_day ? ` · τελευταία ${dmy(l.last_day)}` : ''}`
      : 'Εμφανίζεται στον πίνακα υπολοίπων'),
    h('p', { class: 'pc-q' }, 'Βρήκα στο λογιστήριο λογαριασμό που δεν υπάρχει στην εφαρμογή. Τι να κάνω;'),
    h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Επιλογή'), choice),
    newBox, hint,
    h('div', { class: 'actions' }, h('button', { class: 'btn btn-primary grow', onClick: save }, 'Αποθήκευση')));
}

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
