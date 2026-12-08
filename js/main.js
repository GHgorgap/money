// =====================================================================
// main.js — Εκκίνηση: login → έλεγχος μέλους → καρτέλες → router.
// =====================================================================
import { CONFIG } from './config.js';
import { h, put, ICON, toast } from './core/ui.js';
import { auth, outbox, cacheCleanup } from './core/db.js';
import { route, start, go } from './core/router.js';
import { logInfo, logError, logWarn } from './core/log.js';
import { lockNow, watchBackground } from './core/lock.js';
import { fitViewport } from './core/viewport.js';
fitViewport();
cacheCleanup();   // σβήνει παλιά αντίγραφα που γέμιζαν τον χώρο του Safari (καθυστέρηση)
import { renderLogin } from './screens/login.js';
import transactions from './screens/transactions.js';
import entry from './screens/entry.js';
import manageScreen from './screens/manage.js';
import deletedScreen from './screens/deleted.js';
import crisisScreen from './screens/crisis.js';
import stats from './screens/stats.js';
import accounts from './screens/accounts.js';
import more from './screens/more.js';
import importScreen from './screens/import.js';
import logsScreen from './screens/logs.js';
import pendingScreen from './screens/pending.js';
import listScreen from './screens/list.js';
import reportScreen from './screens/reports.js';
import compareScreen from './screens/compare.js';
import voiceScreen from './screens/voice.js';

const app = document.getElementById('app');

async function boot() {
  registerServiceWorker();
  const session = await auth.session().catch(() => null);
  if (!session) return renderLogin(app, boot);
  await lockNow();                       // Face ID, αν είναι ενεργό σε αυτή τη συσκευή
  watchBackground();

  // Πύλη μελών: ελέγχεται μόνο με σύνδεση (offline εμπιστευόμαστε την αποθηκευμένη συνεδρία)
  if (navigator.onLine) {
    try {
      // Στο άνοιγμα από την αρχική οθόνη το δίκτυο του iPhone συχνά δεν είναι έτοιμο το πρώτο κλάσμα
      // του δευτερολέπτου («Load failed») → μία επανάληψη πριν το θεωρήσουμε σφάλμα.
      const member = await auth.isMember().catch(() => new Promise((r) => setTimeout(r, 1200)).then(() => auth.isMember()));
      if (!member) {
        put(app, h('div', { class: 'login' }, h('h1', {}, 'Χωρίς πρόσβαση'),
          h('p', {}, 'Ο λογαριασμός σου δεν έχει πρόσβαση στην εφαρμογή οικονομικών.'),
          h('button', { class: 'btn', onClick: async () => { await auth.signOut(); location.reload(); } }, 'Αποσύνδεση')));
        return;
      }
    } catch (e) { logWarn('boot.member', 'Έλεγχος μέλους απέτυχε (συνεχίζουμε με την αποθηκευμένη σύνδεση)', { error: e.message }); }
  }

  const view = h('main', { class: 'view' });
  const detail = h('aside', { class: 'detail', 'aria-label': 'Λεπτομέρειες' });
  const tab = (name, label, icon) => h('button', { 'data-tab': name, onClick: () => go(name) }, h('span', { html: icon }), label);
  put(app, view, detail, h('nav', { class: 'tabbar' },
    tab('txns', 'Κινήσεις', ICON.list), tab('stats', 'Στατιστικά', ICON.stats),
    tab('accounts', 'Λογαριασμοί', ICON.accounts), tab('more', 'Περισσότερα', ICON.more)));

  route('txns', transactions); route('entry', entry, { detail: true }); route('stats', stats);
  route('accounts', accounts); route('more', more); route('import', importScreen); route('logs', logsScreen); route('pending', pendingScreen); route('list', listScreen); route('report', reportScreen); route('compare', compareScreen); route('voice', voiceScreen, { detail: true }); route('manage', manageScreen); route('deleted', deletedScreen); route('crisis', crisisScreen);
  announceUpdate();
  logInfo('boot', 'Εκκίνηση', { version: CONFIG.APP_VERSION, online: navigator.onLine });
  outbox.flush().catch(() => {});
  await start(view, detail, 'txns');
}

function registerServiceWorker() {
  if (!('serviceWorker' in navigator) || location.protocol !== 'https:') return;
  navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' })
    .then((reg) => reg.update())
    .catch((e) => logError('boot.sw', e));
  // Όταν εγκατασταθεί νέα έκδοση, ξαναφορτώνουμε ΜΙΑ φορά για να τρέχει ο νέος κώδικας
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloaded) return;
    reloaded = true;
    sessionStorage.setItem('money.updated', '1');
    location.reload();
  });
}

/** Μετά από ενημέρωση: μήνυμα με τη νέα έκδοση */
function announceUpdate() {
  const last = localStorage.getItem('money.version');
  if (last && last !== CONFIG.APP_VERSION) toast(`Ενημερώθηκε στην έκδοση ${CONFIG.APP_VERSION}`, 'ok', 4000);
  localStorage.setItem('money.version', CONFIG.APP_VERSION);
}

boot().catch((e) => {
  logError('boot', e);
  put(app, h('p', { class: 'empty' }, `Σφάλμα εκκίνησης: ${e.message}`));
});
