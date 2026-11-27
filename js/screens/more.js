// more.js — «Περισσότερα»: κρυφές κατηγορίες, μεταφορά από Money Manager, logs, αποσύνδεση.
import { h, put, ICON, guard } from '../core/ui.js';
import { auth, refs, outbox } from '../core/db.js';
import { loadRefs, refreshRefs, mainCategories, subCategories } from '../core/store.js';
import { plain } from '../core/format.js';
import { go, refresh } from '../core/router.js';
import { CONFIG } from '../config.js';

let catKind = 'expense';

export default {
  tab: 'more',
  async render(root) {
    await loadRefs();
    const pending = outbox.list().length;
    put(root, 
      h('header', { class: 'top' }, h('h1', {}, 'Περισσότερα')),
      h('p', { class: 'version' }, `Έκδοση ${CONFIG.APP_VERSION} · ${CONFIG.APP_DATE}`),
      h('div', { class: 'scroll' },
        h('div', { class: 'menu' },
          menuItem('Μεταφορά από Money Manager', 'Excel export → όλο το ιστορικό', () => go('import')),
          menuItem('Logs', 'Σφάλματα και ενέργειες της εφαρμογής', () => go('logs')),
          pending ? menuItem(`Αποστολή εκκρεμών (${pending})`, 'Κινήσεις που έγιναν χωρίς internet', async () => {
            await guard(() => outbox.flush(), 'Στάλθηκαν'); refresh(); }) : null),

        h('div', { class: 'group-head' }, h('span', {}, 'Κατηγορίες — εμφάνιση / απόκρυψη')),
        h('div', { class: 'seg' },
          h('button', { class: catKind === 'expense' ? 'on' : '', onClick: () => { catKind = 'expense'; refresh(); } }, 'Έξοδα'),
          h('button', { class: catKind === 'income' ? 'on' : '', onClick: () => { catKind = 'income'; refresh(); } }, 'Έσοδα')),
        mainCategories(catKind, true).flatMap((c) => [catRow(c, false), ...subCategories(c.id, true).map((s) => catRow(s, true))]),

        h('div', { class: 'menu' },
          menuItem('Αποσύνδεση', null, async () => { await auth.signOut(); location.reload(); })),
        null));
  },
};

function menuItem(title, sub, onClick) {
  return h('button', { class: 'menu-item', onClick },
    h('span', { class: 'grow' }, h('b', {}, title), sub ? h('span', { class: 'row-sub' }, sub) : null),
    h('span', { html: ICON.right, 'aria-hidden': 'true' }));
}

function catRow(c, isSub) {
  return h('div', { class: `acc-row ${isSub ? 'sub' : ''} ${c.is_hidden ? 'is-hidden' : ''}` },
    h('span', { class: 'grow' }, plain(c.name)),
    h('button', { class: 'icon-btn ghost', 'aria-label': c.is_hidden ? 'Εμφάνιση' : 'Απόκρυψη', html: c.is_hidden ? ICON.eyeOff : ICON.eye,
      onClick: async () => { await guard(() => refs.setHidden('categories', c.id, !c.is_hidden)); await refreshRefs(); refresh(); } }));
}
