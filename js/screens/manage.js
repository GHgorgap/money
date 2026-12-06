// manage.js — «Διαχείριση λιστών» (από τα Περισσότερα): λογαριασμοί, ομάδες λογαριασμών,
// κατηγορίες/υποκατηγορίες εξόδων και εσόδων. Προσθήκη, μετονομασία, μετακίνηση, απόκρυψη, διαγραφή.
// Διαγραφή: η βάση την εμποδίζει όταν υπάρχουν κινήσεις (FK RESTRICT) → φιλικό μήνυμα «κάντε απόκρυψη».
// Οι λογαριασμοί του λογιστηρίου συνδέονται με ξεχωριστά ψευδώνυμα (account_aliases), άρα η μετονομασία δεν τους επηρεάζει.
import { h, put, ICON, guard, confirmBox } from '../core/ui.js';
import { refs, sheetLabels } from '../core/db.js';
import { state, loadRefs, refreshRefs, mainCategories, subCategories, balanceOf } from '../core/store.js';
import { plain, money } from '../core/format.js';
import { back, refresh } from '../core/router.js';
import { logInfo } from '../core/log.js';
import { TIERS, ACC_TIERS } from '../core/crisis.js';

const LISTS = [
  ['accounts', 'Λογαριασμοί'], ['groups', 'Ομάδες λογαριασμών'],
  ['expense', 'Κατηγορίες εξόδων'], ['income', 'Κατηγορίες εσόδων'],
];
let list = 'accounts';
let ordering = false;   // λειτουργία «Σειρά»: βελάκια πάνω/κάτω αντί για άνοιγμα φόρμας

export default {
  tab: 'more',
  async render(root, which) {
    if (LISTS.some(([k]) => k === which)) list = which;
    const r = await loadRefs();
    const select = h('select', { class: 'manage-select', 'aria-label': 'Λίστα',
      onChange: (e) => { list = e.target.value; refresh(); } },
      LISTS.map(([k, t]) => h('option', { value: k, selected: k === list }, t)));
    const addLabel = { accounts: 'Νέος λογαριασμός', groups: 'Νέα ομάδα', expense: 'Νέα κατηγορία', income: 'Νέα κατηγορία' }[list];
    put(root,
      h('header', { class: 'top' },
        h('button', { class: 'icon-btn ghost', 'aria-label': 'Πίσω', html: ICON.left, onClick: back }),
        h('h1', {}, 'Διαχείριση λιστών')),
      h('div', { class: 'manage-bar' }, select,
        ordering ? null : h('button', { class: 'btn btn-primary', onClick: () => openEdit(list, null) }, `+ ${addLabel}`),
        h('button', { class: `btn ${ordering ? 'btn-primary' : ''}`, onClick: () => { ordering = !ordering; refresh(); } },
          ordering ? 'Τέλος σειράς' : 'Αλλαγή σειράς')),
      h('div', { class: 'scroll' },
        h('p', { class: 'section-note' }, ordering
          ? 'Με τα βελάκια μετακινείτε μια γραμμή πάνω ή κάτω. Κάθε αλλαγή αποθηκεύεται αμέσως.'
          : 'Πατήστε μια γραμμή για αλλαγή ονόματος, μετακίνηση, απόκρυψη ή διαγραφή.'),
        list === 'accounts' ? r.groups.map((g) => {
          const accs = r.accounts.filter((a) => a.group_id === g.id).sort(bySort);
          return h('section', {}, h('div', { class: 'group-head' }, h('span', {}, g.name)),
            accs.length ? accs.map((a, i) => row(a.name, a.is_hidden, () => openEdit('accounts', a), money(balanceOf(a.id)), null, false,
                { table: 'accounts', siblings: accs, i }))
              : h('p', { class: 'empty small' }, 'Κανένας λογαριασμός'));
        })
        : list === 'groups' ? r.groups.slice().sort(bySort).map((g, i, all) => row(g.name, false, () => openEdit('groups', g),
            `${r.accounts.filter((a) => a.group_id === g.id).length} λογ.`, null, false, { table: 'account_groups', siblings: all, i }))
        : mainCategories(list, true).flatMap((c, i, mains) => {
            const subs = subCategories(c.id, true);
            return [
              row(plain(c.name), c.is_hidden, () => openEdit(list, c), null,
                h('button', { class: 'icon-btn ghost', 'aria-label': 'Νέα υποκατηγορία', title: 'Νέα υποκατηγορία', html: ICON.plus,
                  onClick: (e) => { e.stopPropagation(); openEdit(list, null, c.id); } }), false,
                { table: 'categories', siblings: mains, i }),
              ...subs.map((s, j) => row(plain(s.name), s.is_hidden, () => openEdit(list, s), null, null, true,
                { table: 'categories', siblings: subs, i: j })),
            ];
          })));
  },
};

const bySort = (a, b) => a.sort_order - b.sort_order;

/** Γραμμή λίστας. ord = { table, siblings, i } για τα βελάκια σειράς. */
function row(name, hidden, onOpen, right = null, extra = null, sub = false, ord = null) {
  if (ordering && ord) {
    const { table, siblings, i } = ord;
    return h('div', { class: `acc-row ${sub ? 'sub' : ''} ${hidden ? 'is-hidden' : ''}` },
      h('span', { class: 'grow' }, name),
      h('button', { class: 'icon-btn ghost', 'aria-label': 'Πάνω', html: ICON.up, disabled: i === 0,
        onClick: () => move(table, siblings, i, -1) }),
      h('button', { class: 'icon-btn ghost', 'aria-label': 'Κάτω', html: ICON.down, disabled: i === siblings.length - 1,
        onClick: () => move(table, siblings, i, 1) }));
  }
  return h('div', { class: `acc-row clickable ${sub ? 'sub' : ''} ${hidden ? 'is-hidden' : ''}`, role: 'button', tabindex: '0',
    onClick: onOpen, onKeydown: (e) => { if (e.key === 'Enter') onOpen(); } },
    h('span', { class: 'grow' }, name, hidden ? h('span', { class: 'muted small' }, ' · κρυφό') : null),
    right ? h('span', { class: 'muted' }, right) : null,
    extra,
    h('span', { html: ICON.right, 'aria-hidden': 'true', class: 'muted' }));
}

/** Μετακίνηση μίας θέσης: ξαναριθμεί τα «αδέλφια» 1..n και στέλνει μόνο όσα άλλαξαν.
 *  Η οθόνη αλλάζει αμέσως (τοπικά)· αν αποτύχει η αποθήκευση, ξαναφορτώνει από τη βάση. */
let moving = false;
async function move(table, siblings, i, dir) {
  const j = i + dir;
  if (moving || j < 0 || j >= siblings.length) return;
  moving = true;
  const order = siblings.slice();
  [order[i], order[j]] = [order[j], order[i]];
  const changed = [];
  order.forEach((x, k) => { if (x.sort_order !== k + 1) { x.sort_order = k + 1; changed.push(x); } });   // x: αντικείμενο του state.refs
  refresh();
  const ok = await guard(() => Promise.all(changed.map((x) => refs.update(table, x.id, { sort_order: x.sort_order }))));
  if (!ok) await refreshRefs();
  else { logInfo('ui.manage', 'Αλλαγή σειράς', { table, id: siblings[i].id, dir, updated: changed.length }); await refreshRefs(); }
  moving = false;
  refresh();
}

const nextSort = (items) => items.reduce((m, x) => Math.max(m, x.sort_order || 0), 0) + 1;

/** Φόρμα νέου/αλλαγής. kind: accounts | groups | expense | income. item null = νέο. */
function openEdit(kind, item, presetParent = null) {
  const r = state.refs;
  const isCat = kind === 'expense' || kind === 'income';
  const table = isCat ? 'categories' : kind === 'groups' ? 'account_groups' : 'accounts';
  const nameIn = h('input', { type: 'text', value: item ? item.name : '', placeholder: 'Όνομα', maxlength: '60', 'aria-label': 'Όνομα' });
  const fields = [field('Όνομα', nameIn)];
  let groupSel = null, parentSel = null, totalsChk = null, hiddenChk = null, syncChk = null, tabIn = null, crisisSel = null;

  if (kind === 'accounts') {
    groupSel = h('select', { 'aria-label': 'Ομάδα' }, r.groups.map((g) =>
      h('option', { value: g.id, selected: item ? item.group_id === g.id : false }, g.name)));
    fields.push(field('Ομάδα', groupSel));
    totalsChk = h('input', { type: 'checkbox', checked: item ? item.include_in_totals : true });
    fields.push(h('label', { class: 'check' }, totalsChk, h('span', {}, 'Μετράει στα σύνολα')));
  }
  if (isCat) {
    const hasSubs = item && !item.parent_id && subCategories(item.id, true).length > 0;
    const current = item ? item.parent_id : presetParent;
    parentSel = h('select', { 'aria-label': 'Υπάγεται σε', disabled: hasSubs },
      h('option', { value: '' }, '— Κύρια κατηγορία —'),
      mainCategories(kind, true).filter((c) => c.id !== item?.id).map((c) =>
        h('option', { value: c.id, selected: current === c.id }, plain(c.name))));
    fields.push(field('Υπάγεται σε', parentSel));
    if (hasSubs) fields.push(h('p', { class: 'muted small' }, 'Έχει υποκατηγορίες, οπότε μένει κύρια κατηγορία.'));
  }
  // «Σε κρίση» (οθόνη Βιωσιμότητα): κατηγορίες εξόδων και λογαριασμοί
  if (kind === 'expense') {
    const isSub = !!(item ? item.parent_id : presetParent);
    crisisSel = h('select', { 'aria-label': 'Σε κρίση' },
      isSub ? h('option', { value: '', selected: !item?.crisis }, 'Όπως η κύρια') : null,
      TIERS.map(([k, l]) => h('option', { value: k, selected: item?.crisis ? item.crisis === k : !isSub && k === 'reducible' }, l)));
    fields.push(field('Σε κρίση', crisisSel));
  }
  if (kind === 'accounts') {
    crisisSel = h('select', { 'aria-label': 'Σε κρίση' },
      ACC_TIERS.map(([k, l]) => h('option', { value: k, selected: (item?.crisis || 'liquid') === k }, l)));
    fields.push(field('Σε κρίση', crisisSel));
  }
  if (item && kind !== 'groups') {
    hiddenChk = h('input', { type: 'checkbox', checked: item.is_hidden });
    fields.push(h('label', { class: 'check' }, hiddenChk, h('span', {}, 'Κρυφό (δεν εμφανίζεται στις επιλογές)')));
  }
  if (kind === 'accounts') fields.push(sheetBlock());

  // Λογιστήριο: συγχρονισμός, καρτέλα Sheet, ονόματα με τα οποία εμφανίζεται (aliases — αποθηκεύονται αμέσως)
  function sheetBlock() {
    syncChk = h('input', { type: 'checkbox', checked: !!item?.auto_import });
    tabIn = h('input', { type: 'text', value: item?.sheet_tab || '', placeholder: 'π.χ. ΑΤΟΜΙΚΗ', maxlength: '60', 'aria-label': 'Καρτέλα στο Sheet' });
    const list = h('div', { class: 'alias-list' });
    const addIn = h('input', { type: 'text', placeholder: 'Όνομα όπως γράφεται στο λογιστήριο', maxlength: '60', 'aria-label': 'Νέο όνομα λογιστηρίου' });
    const load = async () => {
      if (!item) return;
      try {
        const al = await sheetLabels.aliases(item.id);
        put(list, al.length ? al.map((a) => h('div', { class: 'alias-row' }, h('span', { class: 'grow' }, a.alias),
          h('button', { class: 'icon-btn ghost', 'aria-label': `Αφαίρεση ${a.alias}`, html: ICON.close,
            onClick: async () => { if (await guard(() => sheetLabels.removeAlias(a.id), 'Αφαιρέθηκε')) load(); } })))
          : h('p', { class: 'muted small' }, 'Κανένα όνομα ακόμα.'));
      } catch (e) { put(list, h('p', { class: 'muted small' }, e.message)); }
    };
    const add = async () => {
      const v = addIn.value.trim();
      if (!v) { addIn.focus(); return; }
      if (await guard(() => sheetLabels.addAlias(item.id, v), 'Προστέθηκε')) { addIn.value = ''; load(); }
    };
    load();
    return h('div', { class: 'sheet-block' },
      h('div', { class: 'sheet-block-head' }, 'Λογιστήριο'),
      h('label', { class: 'check' }, syncChk, h('span', {}, 'Οι κινήσεις του έρχονται από το λογιστήριο')),
      h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Καρτέλα στο Sheet'), tabIn),
      item ? [
        h('p', { class: 'muted small' }, 'Ονόματα με τα οποία γράφεται στο λογιστήριο (αλλάζουν αμέσως):'),
        list,
        h('div', { class: 'alias-add' }, addIn, h('button', { class: 'btn', onClick: add }, 'Προσθήκη')),
      ] : h('p', { class: 'muted small' }, 'Τα ονόματα του λογιστηρίου προστίθενται αφού αποθηκευτεί ο λογαριασμός.'),
      item?.auto_import ? h('p', { class: 'muted small' }, 'Η αλλαγή του ονόματος του λογαριασμού δεν επηρεάζει τον συγχρονισμό.') : null);
  }

  const title = item ? 'Αλλαγή' : kind === 'accounts' ? 'Νέος λογαριασμός' : kind === 'groups' ? 'Νέα ομάδα'
    : presetParent ? 'Νέα υποκατηγορία' : 'Νέα κατηγορία';
  const close = () => wrap.remove();

  async function save() {
    const name = nameIn.value.trim();
    if (!name) { nameIn.focus(); return; }
    const row = { name };
    if (kind === 'accounts') {
      row.group_id = groupSel.value; row.include_in_totals = totalsChk.checked;
      row.auto_import = syncChk.checked; row.sheet_tab = tabIn.value.trim() || null;
    }
    if (isCat) { row.parent_id = parentSel.value || null; }
    if (crisisSel) row.crisis = kind === 'accounts' ? (crisisSel.value === 'liquid' ? null : crisisSel.value) : (crisisSel.value || null);
    if (hiddenChk) row.is_hidden = hiddenChk.checked;
    let ok;
    if (item) {
      ok = await guard(() => refs.update(table, item.id, row), 'Αποθηκεύτηκε');
    } else {
      if (isCat) { row.kind = kind; row.sort_order = nextSort(r.categories.filter((c) => c.kind === kind && c.parent_id === row.parent_id)); }
      if (kind === 'accounts') row.sort_order = nextSort(r.accounts.filter((a) => a.group_id === row.group_id));
      if (kind === 'groups') row.sort_order = nextSort(r.groups);
      ok = await guard(() => refs.create(table, row), 'Προστέθηκε');
    }
    if (!ok) return;
    close(); await refreshRefs(); refresh();
  }

  async function remove() {
    if (!(await confirmBox(`Διαγραφή του «${plain(item.name)}»; Γίνεται μόνο αν δεν έχει καμία κίνηση.`, 'Διαγραφή'))) return;
    const ok = await guard(() => refs.remove(table, item.id), 'Διαγράφηκε');
    if (!ok) return;
    close(); await refreshRefs(); refresh();
  }

  const wrap = h('div', { class: 'modal-wrap', onClick: (e) => e.target === wrap && close() },
    h('div', { class: 'modal manage-edit', role: 'dialog', 'aria-modal': 'true' },
      h('h2', {}, title),
      fields,
      h('div', { class: 'modal-actions' },
        item ? h('button', { class: 'btn btn-danger manage-del', onClick: remove }, 'Διαγραφή') : null,
        h('button', { class: 'btn', onClick: close }, 'Άκυρο'),
        h('button', { class: 'btn btn-primary', onClick: save }, 'Αποθήκευση'))));
  document.body.append(wrap);
  logInfo('ui.manage', 'Άνοιγμα φόρμας', { kind, id: item?.id || null });
  if (!item) setTimeout(() => nameIn.focus(), 50);
}

function field(label, control) {
  return h('label', { class: 'field' }, h('span', { class: 'field-label' }, label), control);
}
