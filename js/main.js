// =====================================================================
// main.js — Εκκίνηση: login → έλεγχος μέλους → καρτέλες → router.
// =====================================================================
import { CONFIG } from './config.js';
import { h, put, ICON } from './core/ui.js';
import { auth, outbox } from './core/db.js';
import { route, start, go } from './core/router.js';
import { logInfo, logError } from './core/log.js';
import { renderLogin } from './screens/login.js';
import transactions from './screens/transactions.js';
import entry from './screens/entry.js';
import stats from './screens/stats.js';
import accounts from './screens/accounts.js';
import more from './screens/more.js';
import importScreen from './screens/import.js';
import logsScreen from './screens/logs.js';

const app = document.getElementById('app');

async function boot() {
  registerServiceWorker();
  const session = await auth.session().catch(() => null);
  if (!session) return renderLogin(app, boot);

  // Πύλη μελών: ελέγχεται μόνο με σύνδεση (offline εμπιστευόμαστε την αποθηκευμένη συνεδρία)
  if (navigator.onLine) {
    try {
      if (!(await auth.isMember())) {
        put(app, h('div', { class: 'login' }, h('h1', {}, 'Χωρίς πρόσβαση'),
          h('p', {}, 'Ο λογαριασμός σου δεν έχει πρόσβαση στην εφαρμογή οικονομικών.'),
          h('button', { class: 'btn', onClick: async () => { await auth.signOut(); location.reload(); } }, 'Αποσύνδεση')));
        return;
      }
    } catch (e) { logError('boot.member', e); }
  }

  const view = h('main', { class: 'view' });
  const tab = (name, label, icon) => h('button', { 'data-tab': name, onClick: () => go(name) }, h('span', { html: icon }), label);
  put(app, view, h('nav', { class: 'tabbar' },
    tab('txns', 'Κινήσεις', ICON.list), tab('stats', 'Στατιστικά', ICON.stats),
    tab('accounts', 'Λογαριασμοί', ICON.accounts), tab('more', 'Περισσότερα', ICON.more)));

  route('txns', transactions); route('entry', entry); route('stats', stats);
  route('accounts', accounts); route('more', more); route('import', importScreen); route('logs', logsScreen);
  logInfo('boot', 'Εκκίνηση', { version: CONFIG.APP_VERSION, online: navigator.onLine });
  outbox.flush().catch(() => {});
  await start(view, 'txns');
}

function registerServiceWorker() {
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('./sw.js').catch((e) => logError('boot.sw', e));
  }
}

boot().catch((e) => {
  logError('boot', e);
  put(app, h('p', { class: 'empty' }, `Σφάλμα εκκίνησης: ${e.message}`));
});
