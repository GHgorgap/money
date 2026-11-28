// accounts.js — Οθόνη «Λογαριασμοί»: υπόλοιπα ανά ομάδα, πυκνή λίστα, κρυφοί με ένα πάτημα.
// Πάτημα λογαριασμού → οι κινήσεις του ανά μήνα (#/list/acc/<id>).
import { h, put, ICON, guard } from '../core/ui.js';
import { refs } from '../core/db.js';
import { state, loadRefs, refreshRefs, balanceOf } from '../core/store.js';
import { money } from '../core/format.js';
import { refresh, go } from '../core/router.js';

let editing = false;   // λειτουργία επεξεργασίας: εμφανίζει τα «ματάκια»

export default {
  tab: 'accounts',
  async render(root) {
    const r = await loadRefs();
    const show = state.showHidden || editing;
    const included = r.accounts.filter((a) => a.include_in_totals);
    const assets = included.reduce((s, a) => s + Math.max(balanceOf(a.id), 0), 0);
    const debts = included.reduce((s, a) => s + Math.min(balanceOf(a.id), 0), 0);
    const hiddenCount = r.accounts.filter((a) => a.is_hidden).length;

    put(root, 
      h('header', { class: 'top' },
        h('h1', {}, 'Λογαριασμοί'),
        h('div', { class: 'row-gap' },
          h('button', { class: `chip ${state.showHidden ? 'on' : ''}`, onClick: () => { state.showHidden = !state.showHidden; refresh(); } }, `Κρυφοί (${hiddenCount})`),
          h('button', { class: `chip ${editing ? 'on' : ''}`, onClick: () => { editing = !editing; refresh(); } }, editing ? 'Τέλος' : 'Επεξ.'))),
      h('div', { class: 'totals' },
        h('div', {}, h('span', {}, 'Ενεργητικό'), h('b', { class: 'inc' }, money(assets))),
        h('div', {}, h('span', {}, 'Παθητικό'), h('b', { class: 'exp' }, money(-debts))),
        h('div', {}, h('span', {}, 'Σύνολο'), h('b', {}, money(assets + debts)))),
      h('div', { class: 'scroll' },
        r.groups.map((g) => {
          const list = r.accounts.filter((a) => a.group_id === g.id && (show || !a.is_hidden));
          if (!list.length) return null;
          const total = list.filter((a) => !a.is_hidden).reduce((s, a) => s + balanceOf(a.id), 0);
          return h('section', {},
            h('div', { class: 'group-head' }, h('span', {}, g.name), h('span', { class: total ? 'inc' : '' }, money(total))),
            list.map((a) => accountRow(a)));
        })));
  },
};

function accountRow(a) {
  const bal = balanceOf(a.id);
  const open = () => { if (!editing) go(`list/acc/${a.id}`); };
  return h('div', { class: `acc-row ${a.is_hidden ? 'is-hidden' : ''} ${editing ? '' : 'clickable'}`,
    role: editing ? null : 'button', tabindex: editing ? null : '0',
    onClick: open, onKeydown: (e) => { if (e.key === 'Enter') open(); } },
    h('span', { class: 'grow' }, a.name),
    h('span', { class: bal > 0 ? 'inc' : bal < 0 ? 'exp' : 'muted' }, money(bal)),
    editing ? h('button', { class: 'icon-btn ghost', 'aria-label': a.is_hidden ? 'Εμφάνιση' : 'Απόκρυψη',
      html: a.is_hidden ? ICON.eyeOff : ICON.eye,
      onClick: async (e) => { e.stopPropagation(); await guard(() => refs.setHidden('accounts', a.id, !a.is_hidden)); await refreshRefs(); refresh(); } }) : null);
}
