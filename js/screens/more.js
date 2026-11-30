// more.js — «Περισσότερα»: ειδοποιήσεις, κρυφές κατηγορίες, μεταφορά από Money Manager, logs, αποσύνδεση.
import { h, put, ICON, guard, toast } from '../core/ui.js';
import { auth, refs, outbox, pushApi } from '../core/db.js';
import { pushState, enablePush, disablePush } from '../core/push.js';
import { lockSupported, lockEnabled, enableLock, disableLock } from '../core/lock.js';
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
        lockBlock(),
        notifyBlock(),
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

/** Ειδοποιήσεις (push) σε αυτή τη συσκευή: κατάσταση + ενεργοποίηση/δοκιμή/απενεργοποίηση */
function notifyBlock() {
  const box = h('div', { class: 'menu notify' }, h('p', { class: 'muted small pad' }, 'Ειδοποιήσεις…'));
  const paint = async () => {
    const st = await pushState().catch(() => 'unsupported');
    const text = {
      on: 'Ενεργές σε αυτή τη συσκευή. Έρχονται μετά τον νυχτερινό έλεγχο του λογιστηρίου (23:00).',
      off: 'Ανενεργές σε αυτή τη συσκευή.',
      denied: 'Τις έχεις απαγορεύσει. Άλλαξέ το από τις Ρυθμίσεις της συσκευής → Ειδοποιήσεις.',
      'needs-home-screen': 'Στο iPhone/iPad πρώτα: Safari → Κοινοποίηση → «Προσθήκη στην οθόνη Αφετηρίας», και άνοιξε την εφαρμογή από εκεί.',
      unsupported: 'Αυτός ο browser δεν υποστηρίζει ειδοποιήσεις.',
    }[st];
    put(box,
      h('div', { class: 'menu-item static' },
        h('span', { class: 'grow' }, h('b', {}, 'Ειδοποιήσεις'), h('span', { class: 'row-sub' }, text)),
        st === 'on' ? h('span', { class: 'ok-dot', 'aria-label': 'ενεργές' }) : null),
      st === 'off' ? menuItem('Ενεργοποίηση σε αυτή τη συσκευή', null, async () => {
        await guard(() => enablePush(), 'Ενεργοποιήθηκαν'); paint(); }) : null,
      st === 'on' ? menuItem('Δοκιμαστική ειδοποίηση', null, async () => {
        const r = await guard(() => pushApi.test());
        if (r && r !== true) toast(r.sent ? `Στάλθηκε σε ${r.sent} ${r.sent === 1 ? 'συσκευή' : 'συσκευές'}` : 'Δεν βρέθηκε συσκευή', r.sent ? 'ok' : 'error'); }) : null,
      st === 'on' ? menuItem('Απενεργοποίηση σε αυτή τη συσκευή', null, async () => {
        await guard(() => disablePush(), 'Απενεργοποιήθηκαν'); paint(); }) : null);
  };
  paint();
  return box;
}

/** Κλείδωμα με Face ID / Touch ID σε αυτή τη συσκευή */
function lockBlock() {
  const box = h('div', { class: 'menu' });
  const paint = async () => {
    const ok = await lockSupported();
    const on = lockEnabled();
    put(box,
      h('div', { class: 'menu-item static' },
        h('span', { class: 'grow' }, h('b', {}, 'Κλείδωμα με Face ID'),
          h('span', { class: 'row-sub' }, !ok ? 'Αυτή η συσκευή/browser δεν υποστηρίζει Face ID / Touch ID.'
            : on ? 'Ενεργό: ζητείται σε κάθε άνοιγμα της εφαρμογής.' : 'Ανενεργό σε αυτή τη συσκευή.')),
        on ? h('span', { class: 'ok-dot', 'aria-label': 'ενεργό' }) : null),
      ok && !on ? menuItem('Ενεργοποίηση σε αυτή τη συσκευή', null, async () => {
        const s = await auth.session();
        await guard(() => enableLock(s?.user?.email), 'Ενεργοποιήθηκε'); paint(); }) : null,
      on ? menuItem('Απενεργοποίηση σε αυτή τη συσκευή', null, () => { disableLock(); toast('Απενεργοποιήθηκε', 'ok'); paint(); }) : null);
  };
  paint();
  return box;
}
