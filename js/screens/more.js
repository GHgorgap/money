// more.js — «Περισσότερα»: ειδοποιήσεις, κρυφές κατηγορίες, μεταφορά από Money Manager, logs, αποσύνδεση.
import { h, put, ICON, guard, toast } from '../core/ui.js';
import { auth, refs, outbox, pushApi } from '../core/db.js';
import { pushState, enablePush, disablePush } from '../core/push.js';
import { lockSupported, faceEnabled, pinEnabled, enableLock, disableLock, setPin, removePin, PIN_LENGTH } from '../core/lock.js';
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
        section('Εργαλεία'),
        h('div', { class: 'menu' },
          menuItem('Μεταφορά από Money Manager', 'Excel export → όλο το ιστορικό', () => go('import')),
          menuItem('Logs', 'Σφάλματα και ενέργειες της εφαρμογής', () => go('logs')),
          pending ? menuItem(`Αποστολή εκκρεμών (${pending})`, 'Κινήσεις που έγιναν χωρίς internet', async () => {
            await guard(() => outbox.flush(), 'Στάλθηκαν'); refresh(); }) : null),

        section('Κατηγορίες — εμφάνιση / απόκρυψη'),
        h('div', { class: 'seg' },
          h('button', { class: catKind === 'expense' ? 'on' : '', onClick: () => { catKind = 'expense'; refresh(); } }, 'Έξοδα'),
          h('button', { class: catKind === 'income' ? 'on' : '', onClick: () => { catKind = 'income'; refresh(); } }, 'Έσοδα')),
        mainCategories(catKind, true).flatMap((c) => [catRow(c, false), ...subCategories(c.id, true).map((s) => catRow(s, true))]),

        section('Λογαριασμός'),
        h('div', { class: 'menu' },
          menuItem('Αποσύνδεση', null, async () => { await auth.signOut(); location.reload(); })),
        null));
  },
};

/** Τίτλος ενότητας (ξεχωρίζει τις ομάδες ρυθμίσεων) */
const section = (title, status = null, on = false) => h('div', { class: 'group-head section-head' },
  h('span', {}, title), status ? h('span', { class: `section-status ${on ? 'on' : ''}` }, status) : null);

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
  const box = h('div', { class: 'notify' }, section('Ειδοποιήσεις'), h('p', { class: 'section-note' }, 'Έλεγχος…'));
  const paint = async () => {
    const st = await pushState().catch(() => 'unsupported');
    const text = {
      on: 'Σε αυτή τη συσκευή. Έρχονται μετά τον νυχτερινό έλεγχο του λογιστηρίου (23:00).',
      off: 'Ανενεργές σε αυτή τη συσκευή.',
      denied: 'Τις έχεις απαγορεύσει. Άλλαξέ το από τις Ρυθμίσεις της συσκευής → Ειδοποιήσεις.',
      'needs-home-screen': 'Στο iPhone/iPad πρώτα: Safari → Κοινοποίηση → «Προσθήκη στην οθόνη Αφετηρίας», και άνοιξε την εφαρμογή από εκεί.',
      unsupported: 'Αυτός ο browser δεν υποστηρίζει ειδοποιήσεις.',
    }[st];
    put(box,
      section('Ειδοποιήσεις', st === 'on' ? 'Ενεργές' : 'Ανενεργές', st === 'on'),
      h('p', { class: 'section-note' }, text),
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
  const box = h('div', {}, section('Κλείδωμα'));
  const paint = async () => {
    const ok = await lockSupported();
    const on = faceEnabled(), pin = pinEnabled();
    put(box,
      section('Κλείδωμα', on || pin ? 'Ενεργό' : 'Ανενεργό', on || pin),
      h('p', { class: 'section-note' }, [
        !ok ? 'Face ID: δεν υποστηρίζεται εδώ' : on ? 'Face ID: ενεργό' : 'Face ID: ανενεργό',
        pin ? 'PIN: ενεργό' : 'PIN: ανενεργό'].join(' · ')),
      ok && !on ? menuItem('Ενεργοποίηση Face ID σε αυτή τη συσκευή', null, async () => {
        const s = await auth.session();
        await guard(() => enableLock(s?.user?.email), 'Ενεργοποιήθηκε'); paint(); }) : null,
      on ? menuItem('Απενεργοποίηση Face ID σε αυτή τη συσκευή', null, () => { disableLock(); toast('Απενεργοποιήθηκε', 'ok'); paint(); }) : null,
      menuItem(pin ? 'Αλλαγή PIN' : 'Ορισμός PIN', `${PIN_LENGTH} ψηφία — όταν δεν δουλεύει το Face ID`, async () => {
        const a = await askPin('Νέο PIN'); if (!a) return;
        const b = await askPin('Ξανά το ίδιο PIN'); if (!b) return;
        if (a !== b) { toast('Τα δύο PIN δεν ταιριάζουν', 'error'); return; }
        await guard(() => setPin(a), 'Το PIN ορίστηκε'); paint(); }),
      pin ? menuItem('Αφαίρεση PIN', null, () => { removePin(); toast('Το PIN αφαιρέθηκε', 'ok'); paint(); }) : null);
  };
  paint();
  return box;
}

/** Παράθυρο εισαγωγής PIN (αριθμητικό πληκτρολόγιο) → string ή null */
function askPin(title) {
  return new Promise((resolve) => {
    const close = (v) => { wrap.remove(); resolve(v); };
    const inp = h('input', { class: 'pin-input', type: 'password', inputmode: 'numeric', pattern: '[0-9]*', maxlength: String(PIN_LENGTH),
      autocomplete: 'off', 'aria-label': title, placeholder: '••••••',
      onInput: (e) => { e.target.value = e.target.value.replace(/\D/g, '').slice(0, PIN_LENGTH); if (e.target.value.length === PIN_LENGTH) close(e.target.value); } });
    const wrap = h('div', { class: 'modal-wrap', onClick: (e) => e.target === wrap && close(null) },
      h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true' },
        h('p', {}, h('b', {}, title)), inp,
        h('div', { class: 'modal-actions' }, h('button', { class: 'btn', onClick: () => close(null) }, 'Άκυρο'))));
    document.body.append(wrap);
    inp.focus();
  });
}
