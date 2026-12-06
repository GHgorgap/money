// more.js — «Περισσότερα»: ειδοποιήσεις, διαχείριση λιστών, μεταφορά από Money Manager, logs, αποσύνδεση.
import { h, put, ICON, guard, toast, confirmBox } from '../core/ui.js';
import { auth, outbox, pushApi, backupApi } from '../core/db.js';
import { pushState, enablePush, disablePush } from '../core/push.js';
import { pinEnabled, setPin, removePin, pinLength, PIN_LENGTHS, pinPad } from '../core/lock.js';
import { loadRefs } from '../core/store.js';
import { dmyLong } from '../core/format.js';
import { go, refresh } from '../core/router.js';
import { CONFIG } from '../config.js';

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
        backupBlock(),
        section('Εργαλεία'),
        h('div', { class: 'menu' },
          menuItem('Βιωσιμότητα', 'Πόσο αντέχει το σπίτι χωρίς έσοδα', () => go('crisis')),
          menuItem('Διαγραμμένες κινήσεις', 'Αναζήτηση και επαναφορά', () => go('deleted')),
          menuItem('Διαχείριση λιστών', 'Λογαριασμοί, ομάδες, κατηγορίες και υποκατηγορίες', () => go('manage')),
          menuItem('Μεταφορά από Money Manager', 'Excel export → όλο το ιστορικό', () => go('import')),
          menuItem('Logs', 'Σφάλματα και ενέργειες της εφαρμογής', () => go('logs')),
          pending ? menuItem(`Αποστολή εκκρεμών (${pending})`, 'Κινήσεις που έγιναν χωρίς internet', async () => {
            await guard(() => outbox.flush(), 'Στάλθηκαν'); refresh(); }) : null),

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

/** Ειδοποιήσεις (push) σε αυτή τη συσκευή: κατάσταση + ενεργοποίηση/δοκιμή/απενεργοποίηση */
/** Backup στο Google Drive: κατάσταση, σύνδεση, «Backup τώρα» */
function backupBlock() {
  const box = h('div', {}, section('Backup'), h('p', { class: 'section-note' }, 'Έλεγχος…'));
  // επιστροφή από τη Google: ?drive=ok|error
  const q = new URLSearchParams(location.search).get('drive');
  if (q) {
    toast(q === 'ok' ? 'Το Google Drive συνδέθηκε και πάρθηκε το πρώτο backup' : 'Η σύνδεση με το Google Drive δεν ολοκληρώθηκε', q === 'ok' ? 'ok' : 'error');
    history.replaceState(null, '', location.pathname + location.hash);
  }
  const paint = async () => {
    const st = await backupApi.status().catch(() => null);
    if (!st) { put(box, section('Backup'), h('p', { class: 'section-note' }, 'Δεν φορτώθηκε η κατάσταση.')); return; }
    const ok = st.connected && st.last_ok && st.last_status?.startsWith('OK');
    const when = st.last_run ? dmyLong(st.last_run) : null;
    put(box,
      section('Backup', st.connected ? (ok ? 'Ενεργό' : 'Πρόβλημα') : 'Ανενεργό', !!ok),
      h('p', { class: 'section-note' }, st.connected
        ? `Κάθε νύχτα στο Google Drive (${st.drive_email || 'συνδεδεμένο'}), φάκελος «Οικονομικά – Backup», κρατά ${st.keep_days} ημέρες.`
        : 'Σύνδεσε το Google Drive για να κρατιέται κάθε νύχτα αντίγραφο των Οικονομικών (τελευταίες 10 ημέρες).'),
      when ? h('p', { class: 'section-note' }, `Τελευταίο: ${when} · ${st.last_status}`) : null,
      !st.connected ? menuItem('Σύνδεση με Google Drive', null, async () => {
        const r = await guard(() => backupApi.authUrl()); if (r?.url) location.href = r.url; }) : null,
      st.connected ? menuItem('Backup τώρα', null, async () => {
        const r = await guard(() => backupApi.run());
        if (r && r !== true) toast(r.ok ? 'Το backup πάρθηκε' : r.status, r.ok ? 'ok' : 'error');
        paint(); }) : null,
      st.connected ? menuItem('Αποσύνδεση Google Drive', 'Τα αρχεία στο Drive μένουν', async () => {
        if (!(await confirmBox('Να σταματήσει το νυχτερινό backup; Τα αρχεία που υπάρχουν ήδη στο Drive μένουν.', 'Αποσύνδεση'))) return;
        await guard(() => backupApi.disconnect(), 'Αποσυνδέθηκε'); paint(); }) : null);
  };
  paint();
  return box;
}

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
  const paint = () => {
    const pin = pinEnabled();
    put(box,
      section('Κλείδωμα με PIN', pin ? 'Ενεργό' : 'Ανενεργό', pin),
      h('p', { class: 'section-note' }, pin ? `PIN ${pinLength()} ψηφίων. Ζητείται σε κάθε άνοιγμα της εφαρμογής σε αυτή τη συσκευή.`
        : 'Ορίστε PIN 4 ή 6 ψηφίων για να κλειδώνει η εφαρμογή σε αυτή τη συσκευή.'),
      menuItem(pin ? 'Αλλαγή PIN' : 'Ορισμός PIN', null, async () => {
        const a = await askPin('Νέο PIN', pin ? pinLength() : 4, true); if (!a) return;
        const b = await askPin('Ξανά το ίδιο PIN', a.length); if (!b) return;
        if (a !== b) { toast('Τα δύο PIN δεν ταιριάζουν', 'error'); return; }
        await guard(() => setPin(a), 'Το PIN ορίστηκε'); paint(); }),
      pin ? menuItem('Αφαίρεση PIN', null, () => { removePin(); toast('Το PIN αφαιρέθηκε', 'ok'); paint(); }) : null);
  };
  paint();
  return box;
}

/** Παράθυρο εισαγωγής PIN (πληκτρολόγιο στην οθόνη) → string ή null */
/** Εισαγωγή PIN. choose=true: λίστα επιλογής «4 / 6 ψηφία» πάνω από το πληκτρολόγιο. */
function askPin(title, len, choose = false) {
  return new Promise((resolve) => {
    const close = (v) => { wrap.remove(); resolve(v); };
    const padBox = h('div', {});
    const drawPad = (n) => put(padBox, pinPad(async (v) => { close(v); return true; }, n));
    const lenSel = choose ? h('select', { class: 'pin-len', 'aria-label': 'Ψηφία PIN',
      onChange: (e) => drawPad(Number(e.target.value)) },
      PIN_LENGTHS.map((n) => h('option', { value: String(n), selected: n === len }, `${n} ψηφία`))) : null;
    drawPad(len);
    const wrap = h('div', { class: 'modal-wrap', onClick: (e) => e.target === wrap && close(null) },
      h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true' },
        h('p', { class: 'center' }, h('b', {}, title)),
        lenSel, padBox,
        h('div', { class: 'modal-actions' }, h('button', { class: 'btn', onClick: () => close(null) }, 'Άκυρο'))));
    document.body.append(wrap);
  });
}
