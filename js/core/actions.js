// =====================================================================
// actions.js — Κοινές ενέργειες πάνω σε κινήσεις (ίδια συμπεριφορά παντού:
// swipe, κουμπιά hover, οθόνη κίνησης).
// =====================================================================
import { toastAction, guard } from './ui.js';
import { txns } from './db.js';
import { refreshRefs } from './store.js';
import { go, refresh } from './router.js';
import { logInfo } from './log.js';

/** Διαγραφή χωρίς ερώτηση, με «Αναίρεση» για 5". Επιστρέφει true αν έγινε. */
export async function deleteWithUndo(id, { after = refresh } = {}) {
  const r = await guard(() => txns.remove(id));
  if (r === undefined) { refresh(); return false; }       // σφάλμα: η γραμμή ξαναεμφανίζεται
  logInfo('ui.txn', 'Διαγραφή', { id });
  await refreshRefs().catch(() => {});
  after();
  if (r?.queued) return true;                              // offline: αναίρεση μόνο με σύνδεση
  toastAction('Η κίνηση διαγράφηκε', 'Αναίρεση', async () => {
    if ((await guard(() => txns.restore(id), 'Επαναφέρθηκε')) === undefined) return;
    logInfo('ui.txn', 'Αναίρεση διαγραφής', { id });
    await refreshRefs().catch(() => {});
    refresh();
  });
  return true;
}

/** Επανάληψη: νέα κίνηση γεμάτη από την παλιά, με σημερινή ημερομηνία */
export const repeatTxn = (id) => go(`entry/repeat/${id}`);
