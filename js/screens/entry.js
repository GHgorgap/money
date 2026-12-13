// =====================================================================
// entry.js — Καταχώρηση / επεξεργασία κίνησης, όπως στο Money Manager:
// πεδία πάνω, πλέγμα επιλογής (λογαριασμοί / κατηγορίες / υποκατηγορίες) κάτω.
// #/entry          → νέα κίνηση
// #/entry/<id>     → επεξεργασία (με Διαγραφή και Επανάληψη)
// #/entry/repeat/<id> → νέα κίνηση γεμάτη από παλιά, με σημερινή ημερομηνία
// =====================================================================
import { h, put, ICON, toast, guard, confirmBox } from '../core/ui.js';
import { txns, notesApi } from '../core/db.js';
import { state, loadRefs, refreshRefs, isImportAccount, accountById, categoryById, mainCategories, subCategories, visibleAccounts } from '../core/store.js';
import { money, plain, dmyLong, parseAmount, athensToIso } from '../core/format.js';
import { todayIso, parts } from '../core/period.js';
import { pickDateTime } from '../core/datepicker.js';
import { go, back, leave } from '../core/router.js';
import { logInfo } from '../core/log.js';
import { deleteWithUndo } from '../core/actions.js';

const KIND_LABEL = { income: 'Έσοδο', expense: 'Έξοδο', transfer: 'Μεταφορά' };

export default {
  tab: 'txns',
  async render(root, ...args) {
    await loadRefs();
    const [a, b] = args;
    const PRESET = new Set(['date', 'd', 'acc', 'cat']);
    const editId = a && a !== 'repeat' && !PRESET.has(a) ? a : null;
    const repeatId = a === 'repeat' ? b : null;
    // Προεπιλογές νέας κίνησης: #/entry[/acc|cat/<id>][/d/<YYYY-MM-DD>]  (και το παλιό #/entry/date/<YYYY-MM-DD>)
    const opt = {};
    if (!editId && !repeatId) for (let i = 0; i + 1 < args.length; i += 2) opt[args[i] === 'date' ? 'd' : args[i]] = args[i + 1];
    const presetDay = /^\d{4}-\d{2}-\d{2}$/.test(opt.d || '') ? opt.d : null;

    // Κατάσταση φόρμας
    // Νέα κίνηση: ΧΩΡΙΣ προεπιλεγμένο λογαριασμό (ο «τελευταίος» έφερνε λάθη) — ανοίγει κατευθείαν η επιλογή λογαριασμού.
    // Εξαίρεση: όταν ανοίγει από την οθόνη ενός λογαριασμού (#/entry/acc/<id>) ή «επανάληψη» κίνησης.
    const f = { kind: 'expense', occurred_at: new Date().toISOString(), account_id: null,
                to_account_id: null, category_id: null, amount: '', note: '' };
    if (opt.acc && accountById(opt.acc)) f.account_id = opt.acc;
    if (!accountById(f.account_id)) f.account_id = null;
    const presetCat = opt.cat ? categoryById(opt.cat) : null;
    if (presetCat) { f.category_id = presetCat.id; f.kind = presetCat.kind === 'income' ? 'income' : 'expense'; }
    if (presetDay && presetDay !== todayIso()) { const p = parts(presetDay); f.occurred_at = athensToIso(p.y, p.m, p.d, 12, 0); }
    const sourceId = editId || repeatId;
    let origin = null;   // αρχική γραμμή λογιστηρίου (μόνο σε επεξεργασία αυτόματης εισαγωγής)
    if (sourceId) {
      const t = await txns.get(sourceId);
      if (editId && t.source === 'import') origin = t.origin;
      Object.assign(f, { kind: t.kind, account_id: t.account_id, to_account_id: t.to_account_id,
        category_id: t.category_id, amount: String(t.amount).replace('.', ','), note: t.note || '' });
      if (editId) f.occurred_at = t.occurred_at;
    }

    let picker = editId ? null : (!f.account_id ? 'account' : f.category_id ? null : 'category');  // τι δείχνει το πλέγμα
    let pickParent = null;     // για υποκατηγορίες
    let showHidden = false;

    // ---- Πεδία ----
    const kindBar = h('div', { class: 'kind-bar' });
    // Ημερομηνία: δικό μας ελληνικό ημερολόγιο (dd/mm/yyyy), όχι του browser
    const dateIn = h('button', { class: 'field-val', onClick: async (e) => {
      e.preventDefault();
      const iso = await pickDateTime(f.occurred_at);
      if (iso) { f.occurred_at = iso; dateIn.textContent = dmyLong(iso); }
    } }, dmyLong(f.occurred_at));
    const accBtn = h('button', { class: 'field-val', onClick: () => openPicker('account') });
    const toBtn = h('button', { class: 'field-val', onClick: () => openPicker('to') });
    const catBtn = h('button', { class: 'field-val', onClick: () => openPicker('category') });
    const amountIn = h('input', { type: 'text', inputmode: 'decimal', placeholder: '0', value: f.amount, 'aria-label': 'Ποσό',
      onInput: () => { f.amount = amountIn.value; markNext(); } });
    const noteIn = h('input', { type: 'text', placeholder: 'Σημείωση', value: f.note, 'aria-label': 'Σημείωση', autocomplete: 'off',
      onInput: () => { f.note = noteIn.value; suggest(); },
      onFocus: () => suggest(),
      onBlur: () => setTimeout(() => { suggBox.hidden = true; }, 200),
      onKeydown: (e) => { if (e.key === 'Enter' || e.key === 'Escape') suggBox.hidden = true; } });
    // Προτάσεις από παλιές σημειώσεις: οι πιο συχνές φορτώνονται μία φορά (άμεση απάντηση στο πληκτρολόγιο)
    // και, λίγο μετά, ο server ψάχνει σε ΟΛΕΣ τις σημειώσεις (και τις σπάνιες/μία φορά) — τα δύο ενώνονται.
    const suggBox = h('div', { class: 'note-sugg', role: 'listbox', 'aria-label': 'Προτάσεις σημειώσεων', hidden: true });
    let suggList = [];
    const loadSugg = (kind) => notesApi.suggestions(kind).then((l) => { if (f.kind === kind) { suggList = prepSugg(l); suggest(); } })
      .catch(() => { suggList = []; });
    let searchSeq = 0, searchTimer = null;
    function suggest() {
      const q = normText(noteIn.value);
      clearTimeout(searchTimer);
      if (q.length < 2 || document.activeElement !== noteIn) { searchSeq++; suggBox.hidden = true; return; }
      showSugg(rankSugg(suggList, q, 5));
      const seq = ++searchSeq, kind = f.kind;
      searchTimer = setTimeout(() => notesApi.search(kind, q).then((l) => {
        if (seq !== searchSeq || f.kind !== kind || document.activeElement !== noteIn) return;
        const seen = new Set(suggList.map((x) => x.k));
        showSugg(rankSugg(suggList.concat(prepSugg(l).filter((x) => !seen.has(x.k))), q, 5));
      }).catch(() => {}), 180);
    }
    function showSugg(hits) {
      put(suggBox, hits.map((sg) => h('button', { class: 'note-sugg-item', role: 'option', type: 'button',
        onPointerdown: (e) => e.preventDefault(),   // να μη χαθεί η εστίαση πριν το πάτημα
        onClick: () => pickSugg(sg) },
        h('span', { class: 'grow' }, sg.note),
        sg.cat && !f.category_id && f.kind !== 'transfer' ? h('span', { class: 'muted small' }, plain(sg.cat.name)) : null)));
      suggBox.hidden = !hits.length;
    }
    function pickSugg(sg) {
      noteIn.value = sg.note; f.note = sg.note; suggBox.hidden = true;
      // κενή κατηγορία → η συνηθισμένη κατηγορία αυτής της σημείωσης (ποτέ δεν αλλάζει κατηγορία που διάλεξε ο χρήστης)
      if (!f.category_id && f.kind !== 'transfer' && sg.cat && !sg.cat.is_hidden) {
        f.category_id = sg.cat.id;
        if (picker === 'category') picker = null;
        paint();
      }
      logInfo('ui.entry', 'Πρόταση σημείωσης', { n: sg.n, withCategory: !!sg.cat });
      noteIn.blur();
    }
    const toRow = field('Προς', toBtn);
    const catRow = field('Κατηγορία', catBtn);
    const accRow = field('Λογαριασμός', accBtn);
    const amountRow = field('Ποσό', amountIn, h('span', { class: 'unit', 'aria-hidden': 'true' }, '€'));
    const grid = h('div', { class: 'picker' });

    const save = h('button', { class: 'btn btn-primary grow', onClick: onSave }, 'Αποθήκευση');
    put(root, 
      h('header', { class: 'top' },
        h('button', { class: 'icon-btn ghost', 'aria-label': 'Πίσω', html: ICON.left, onClick: back }),
        h('h1', {}, editId ? 'Κίνηση' : 'Νέα κίνηση'),
        editId ? h('button', { class: 'icon-btn ghost', 'aria-label': 'Επανάληψη', title: 'Επανάληψη', html: ICON.repeat, onClick: () => go(`entry/repeat/${editId}`) })
               : h('span', { class: 'icon-btn ghost', 'aria-hidden': 'true' })),
      kindBar,
      origin ? h('div', { class: 'origin' },
        h('span', { class: 'imp-badge' }, 'λογιστήριο'),
        h('span', { class: 'grow' }, `${origin.payee || ''} · ${origin.details || ''}`),
        h('b', {}, money(Math.abs(origin.signed_amount)))) : null,
      h('div', { class: 'fields' },
        field('Ημερομηνία', dateIn),
        accRow, toRow, catRow, amountRow,
        field('Σημείωση', noteIn), suggBox),
      h('div', { class: 'actions' },
        editId ? h('button', { class: 'btn btn-danger', 'aria-label': 'Διαγραφή', html: ICON.trash, onClick: onDelete }) : null,
        save),
      grid);

    paint();
    if (!editId && f.account_id && !f.category_id && f.kind !== 'transfer') openPicker('category');

    // ---- Σχεδίαση ----
    loadSugg(f.kind);

    function paint() {
      put(kindBar, ...['income', 'expense', 'transfer'].map((k) =>
        h('button', { class: `kind ${k} ${f.kind === k ? 'on' : ''}`, onClick: () => setKind(k) }, KIND_LABEL[k])));
      accBtn.textContent = accountById(f.account_id)?.name || 'Διάλεξε';
      toBtn.textContent = accountById(f.to_account_id)?.name || 'Διάλεξε';
      const c = categoryById(f.category_id);
      const p = c?.parent_id ? categoryById(c.parent_id) : null;
      catBtn.textContent = c ? (p ? `${plain(p.name)} / ${plain(c.name)}` : plain(c.name)) : 'Διάλεξε';
      toRow.hidden = f.kind !== 'transfer';
      catRow.hidden = f.kind === 'transfer';
      paintPicker();
      markNext();
    }

    /** Τονίζει το πεδίο που περιμένει συμπλήρωση: όποιο έχει ανοιχτή επιλογή, αλλιώς το πρώτο κενό
     *  (Λογαριασμός → Προς/Κατηγορία → Ποσό). Μόνο εμφάνιση· δεν αλλάζει τίποτα στη ροή. */
    function markNext() {
      const missing = !f.account_id ? accRow
        : f.kind === 'transfer' && !f.to_account_id ? toRow
        : f.kind !== 'transfer' && !f.category_id ? catRow
        : !(parseAmount(amountIn.value) > 0) ? amountRow : null;
      const open = { account: accRow, to: toRow, category: catRow }[picker];
      const next = open || missing;
      for (const r of [accRow, toRow, catRow, amountRow]) r.classList.toggle('is-next', r === next);
    }

    function setKind(k) {
      if (k === f.kind) return;
      f.kind = k;
      loadSugg(k);
      if (k === 'transfer' || categoryById(f.category_id)?.kind !== k) f.category_id = null;
      if (k !== 'transfer') f.to_account_id = null;
      // Πρώτα ό,τι λείπει με τη σειρά της φόρμας: λογαριασμός → (προς | κατηγορία)
      picker = !f.account_id ? 'account'
        : k === 'transfer' ? (f.to_account_id ? null : 'to')
        : (f.category_id ? null : 'category');
      pickParent = null;
      paint();
    }

    function openPicker(which) { picker = which; pickParent = null; paintPicker(); markNext(); }

    function paintPicker() {
      if (!picker) { put(grid, ); return; }
      const title = { account: 'Λογαριασμός', to: 'Προς λογαριασμό', category: pickParent ? plain(pickParent.name) : 'Κατηγορία' }[picker];
      let items = [];
      if (picker === 'account' || picker === 'to') {
        items = visibleAccounts(showHidden).filter((a) => picker !== 'to' || a.id !== f.account_id)
          .map((a) => ({ label: a.name, hidden: a.is_hidden, pick: () => {
            if (picker === 'account') { f.account_id = a.id; picker = f.kind === 'transfer' ? 'to' : 'category'; }
            else { f.to_account_id = a.id; picker = null; amountIn.focus(); }
            paint();
          } }));
      } else if (pickParent) {
        const subs = subCategories(pickParent.id, showHidden);
        // Η κύρια κατηγορία έχει ήδη επιλεγεί με το πρώτο πάτημα· εδώ μόνο αν θες υποκατηγορία
        items = [{ label: `✓ Μόνο ${plain(pickParent.name)}`, on: f.category_id === pickParent.id, pick: () => choose(pickParent) },
                 ...subs.map((s) => ({ label: plain(s.name), hidden: s.is_hidden, on: f.category_id === s.id, pick: () => choose(s) }))];
      } else {
        items = mainCategories(f.kind, showHidden).map((c) => ({ label: plain(c.name), hidden: c.is_hidden, pick: () => {
          // Με υποκατηγορίες: η κύρια επιλέγεται αμέσως (αρκεί αυτό) και ανοίγουν οι υποκατηγορίες προαιρετικά
          if (subCategories(c.id, showHidden).length) { f.category_id = c.id; pickParent = c; paint(); } else choose(c);
        } }));
      }
      put(grid, 
        h('div', { class: 'picker-head' },
          pickParent ? h('button', { class: 'icon-btn ghost', 'aria-label': 'Πίσω στις κατηγορίες', html: ICON.left, onClick: () => { pickParent = null; paintPicker(); } }) : null,
          h('b', { class: 'grow' }, title),
          h('button', { class: `chip ${showHidden ? 'on' : ''}`, onClick: () => { showHidden = !showHidden; paintPicker(); } }, 'Κρυφές'),
          h('button', { class: 'icon-btn ghost', 'aria-label': 'Κλείσιμο', html: ICON.close, onClick: () => { picker = null; paintPicker(); markNext(); } })),
        h('div', { class: 'grid3' }, items.map((it) =>
          h('button', { class: `cell ${it.hidden ? 'is-hidden' : ''} ${it.on ? 'on' : ''}`, onClick: it.pick }, it.label))));
    }

    function choose(c) { f.category_id = c.id; picker = null; pickParent = null; paint(); amountIn.focus(); }

    // ---- Αποθήκευση / διαγραφή ----
    async function onSave() {
      const amount = parseAmount(f.amount);
      if (!f.account_id) return toast('Διάλεξε λογαριασμό', 'error');
      if (f.kind === 'transfer' && !f.to_account_id) return toast('Διάλεξε λογαριασμό προορισμού', 'error');
      if (f.kind !== 'transfer' && !f.category_id) return toast('Διάλεξε κατηγορία', 'error');
      if (!(amount > 0)) return toast('Γράψε ποσό', 'error');
      // Υπενθύμιση: οι τραπεζικοί λογαριασμοί έρχονται από το λογιστήριο (κίνδυνος διπλής εγγραφής)
      if (!editId) {
        const auto = [f.account_id, f.kind === 'transfer' ? f.to_account_id : null].filter(isImportAccount);
        if (auto.length && !(await confirmBox(
          `Ο λογαριασμός «${auto.map((id) => accountById(id)?.name).join(', ')}» έρχεται αυτόματα από το λογιστήριο. Σίγουρα να καταχωρηθεί και με το χέρι;`,
          'Ναι, καταχώρηση'))) { logInfo('ui.entry', 'Ακύρωση: λογαριασμός λογιστηρίου', { account: f.account_id }); return; }
      }
      save.disabled = true;
      const payload = { ...f, amount, note: f.note.trim() };
      const r = await guard(() => (editId ? txns.update(editId, payload) : txns.create(payload)),
        editId ? 'Αποθηκεύτηκε' : `${KIND_LABEL[f.kind]} ${money(amount)} καταχωρήθηκε`);
      save.disabled = false;
      if (r === undefined) return;                       // σφάλμα: μένουμε στη φόρμα
      logInfo('ui.entry', editId ? 'Αλλαγή' : 'Νέα', { kind: f.kind, amount });
      if (payload.note) notesApi.forget();               // να εμφανίζεται και η νέα σημείωση στις προτάσεις
      await refreshRefs().catch(() => {});
      leave();                                           // πίσω στη λίστα από όπου ήρθες (κρατά φίλτρο/περίοδο)
    }

    // Ίδια διαγραφή με το swipe: χωρίς ερώτηση, με «Αναίρεση» για 5"
    async function onDelete() {
      await deleteWithUndo(editId, { after: () => leave() });
    }
  },
};

function field(label, control, suffix = null) {
  return h('label', { class: 'field' }, h('span', { class: 'field-label' }, label), control, suffix);
}

// ---------------------------------------------------------------------
// Προτάσεις σημειώσεων: κατάταξη (συχνότητα × πόσο πρόσφατη · πρώτα όσες ξεκινούν με αυτό που γράφεις)
// Η αναζήτηση αγνοεί πεζά/κεφαλαία, τόνους/διαλυτικά, τελικό ς, σειρά λέξεων, και ταιριάζει
// ελληνικά με greeklish/λατινικά (π.χ. «kafes» → «Καφές», «παπαδ» → «Papadakis»).
// ---------------------------------------------------------------------
export const normText = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/ς/g, 'σ').replace(/\s+/g, ' ').trim();
const GR2LAT = { α: 'a', β: 'v', γ: 'g', δ: 'd', ε: 'e', ζ: 'z', η: 'i', θ: 'th', ι: 'i', κ: 'k', λ: 'l', μ: 'm', ν: 'n',
  ξ: 'x', ο: 'o', π: 'p', ρ: 'r', σ: 's', τ: 't', υ: 'i', φ: 'f', χ: 'x', ψ: 'ps', ω: 'o' };
/** «Φωνητικός» σκελετός σε λατινικά: ίδιος για «Καφές», «kafes», «KAFES», «cafes» */
export const latKey = (n) => n.replace(/ου/g, 'u').replace(/[α-ω]/g, (c) => GR2LAT[c] ?? c)
  .replace(/8/g, 'th').replace(/ou/g, 'u').replace(/sh/g, 's').replace(/ch|kh/g, 'x').replace(/h/g, 'x').replace(/ks/g, 'x').replace(/c(?=[eiy])/g, 's')
  .replace(/c/g, 'k').replace(/q/g, 'k').replace(/b/g, 'v').replace(/y/g, 'i').replace(/w/g, 'o').replace(/(.)\1/g, '$1');
function prepSugg(list) {
  const now = Date.now();
  return list.map((x) => {
    const days = (now - Date.parse(x.last_at)) / 86_400_000;
    const w = days <= 365 ? 1 : days <= 3 * 365 ? 0.35 : 0.12;
    const k = normText(x.note);
    return { note: x.note, n: Number(x.n), k, l: latKey(k), score: Number(x.n) * w, cat: x.category_id ? categoryById(x.category_id) : null };
  });
}
/** Θέση ταιριάσματος λέξης-ερωτήματος: πρώτα στο κανονικό κείμενο, μετά στον λατινικό σκελετό */
function hit(s, tok) {
  let i = s.k.indexOf(tok);
  if (i >= 0) return { i, word: i === 0 || s.k[i - 1] === ' ' || /[/·,.-]/.test(s.k[i - 1]) };
  // «φωνητικό» (greeklish) ταίριασμα: από 3 γράμματα και μόνο ελληνικά ↔ λατινικά (ίδιο με money.note_search)
  if (tok.length < 3 || !(/[a-z0-9]/.test(tok) || /[a-z]/.test(s.k))) return null;
  const lt = latKey(tok);
  i = s.l.indexOf(lt);
  if (i < 0) return null;
  return { i, word: i === 0 || /[\s/·,.-]/.test(s.l[i - 1]), fuzzy: true };
}
export function rankSugg(list, q, max = 5) {
  const toks = normText(q).split(' ').filter(Boolean);
  if (!toks.length) return [];
  const qn = toks.join(' ');
  const out = [];
  for (const s of list) {
    if (s.k === qn) continue;
    let mult = 1, ok = true;
    for (const [n, t] of toks.entries()) {
      const r = hit(s, t);
      if (!r) { ok = false; break; }
      mult *= (r.i === 0 && n === 0 ? 4 : r.word ? 2 : 1) * (r.fuzzy ? 0.8 : 1);
    }
    if (ok) out.push({ ...s, rank: s.score * mult });
  }
  return out.sort((a, b) => b.rank - a.rank).slice(0, max);
}
