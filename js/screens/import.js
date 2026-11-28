// =====================================================================
// import.js — Μεταφορά ιστορικού από Money Manager.
// 1) Διαλέγεις το Excel export  2) βλέπεις τι βρέθηκε  3) «Μεταφορά»
// 4) η βάση ελέγχει ότι τα υπόλοιπα ταιριάζουν με το export.
// =====================================================================
import { h, put, ICON, toast, confirmBox } from '../core/ui.js';
import { legacy } from '../core/db.js';
import { refreshRefs } from '../core/store.js';
import { convertExport } from '../core/legacy.js';
import { money, dmyFromLocalIso } from '../core/format.js';
import { back, go } from '../core/router.js';
import { logError, logInfo } from '../core/log.js';

export default {
  tab: 'more',
  async render(root) {
    const out = h('div', { class: 'pad' });
    const file = h('input', { type: 'file', accept: '.xlsx,.xls', id: 'mmfile', onChange: () => onFile(file.files[0]) });

    put(root, 
      h('header', { class: 'top' },
        h('button', { class: 'icon-btn ghost', 'aria-label': 'Πίσω', html: ICON.left, onClick: back }),
        h('h1', {}, 'Μεταφορά από Money Manager'),
        h('span', { class: 'icon-btn ghost', 'aria-hidden': 'true' })),
      h('div', { class: 'scroll' },
        h('ol', { class: 'steps' },
          h('li', {}, 'Στο Money Manager: Περισσότερα → Backup → Export → Excel (όλη η περίοδος).'),
          h('li', {}, 'Διάλεξε το αρχείο εδώ.'),
          h('li', {}, 'Έλεγξε τα νούμερα και πάτα «Μεταφορά».')),
        h('label', { class: 'btn btn-block', for: 'mmfile' }, 'Διάλεξε αρχείο Excel'), file,
        out,
        h('div', { class: 'danger-zone' },
          h('p', { class: 'muted small' }, 'Αν κάτι πάει στραβά: σβήνει όλα τα μεταφερμένα δεδομένα για να ξαναγίνει η μεταφορά. Δεν επιτρέπεται αν έχεις κάνει νέες καταχωρήσεις.'),
          h('button', { class: 'btn btn-danger', onClick: onReset }, 'Επαναφορά μεταφοράς'))));

    async function onFile(f) {
      if (!f) return;
      put(out, h('p', {}, 'Ανάγνωση αρχείου…'));
      try {
        const wb = window.XLSX.read(await f.arrayBuffer(), { type: 'array', cellDates: false });
        const rows = window.XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true });
        const p = convertExport(rows, await legacy.config());
        logInfo('ui.import', 'Αρχείο διαβάστηκε', { file: f.name, ...p.stats });
        const go_ = h('button', { class: 'btn btn-primary btn-block', onClick: () => doImport(p, go_) }, 'Μεταφορά');
        put(out, 
          h('dl', { class: 'facts' },
            fact('Κινήσεις', p.stats.transactions.toLocaleString('el-GR')),
            fact('Έξοδα / Έσοδα / Μεταφορές', `${p.stats.expense} / ${p.stats.income} / ${p.stats.transfer}`),
            fact('Περίοδος', `${dmyFromLocalIso(p.stats.from)} → ${dmyFromLocalIso(p.stats.to)}`),
            fact('Λογαριασμοί', p.accounts.length),
            fact('Κατηγορίες', `${p.categories.length} (κρυφές: ${p.categories.filter((c) => c.hidden).length})`),
            fact('Σύνολο υπολοίπων', money(p.stats.total)),
            p.stats.new_accounts.length ? fact('Νέοι λογαριασμοί', p.stats.new_accounts.join(', ')) : null),
          go_);
      } catch (e) {
        logError('ui.import.read', e, { file: f.name });
        put(out, h('p', { class: 'error' }, e.message));
      }
    }

    async function doImport(p, btn) {
      btn.disabled = true;
      const bar = h('progress', { max: p.rows.length, value: 0 });
      const label = h('p', {}, 'Ξεκινά…');
      btn.replaceWith(h('div', {}, label, bar));
      try {
        const v = await legacy.run(p, (done, total, text) => { bar.value = done; label.textContent = `${text} ${done.toLocaleString('el-GR')} / ${total.toLocaleString('el-GR')}`; });
        await refreshRefs();
        if (v.ok) {
          label.textContent = `✓ Ολοκληρώθηκε: ${v.transactions.toLocaleString('el-GR')} κινήσεις, τα υπόλοιπα ταιριάζουν.`;
          toast('Η μεταφορά ολοκληρώθηκε', 'ok');
          setTimeout(() => go('accounts'), 1500);
        } else {
          label.textContent = `Μεταφέρθηκαν ${v.transactions} κινήσεις αλλά ${v.mismatches.length} υπόλοιπα διαφέρουν — δες τα Logs.`;
          label.className = 'error';
        }
      } catch (e) {
        label.textContent = `Σφάλμα: ${e.message}. Πάτα «Επαναφορά μεταφοράς» και ξαναδοκίμασε.`;
        label.className = 'error';
      }
    }

    async function onReset() {
      if (!(await confirmBox('Να σβηστούν ΟΛΑ τα μεταφερμένα δεδομένα;', 'Σβήσιμο'))) return;
      try { await legacy.reset(); await refreshRefs(); toast('Έγινε επαναφορά', 'ok'); }
      catch (e) { toast(e.message, 'error', 5000); }
    }
  },
};

const fact = (k, v) => [h('dt', {}, k), h('dd', {}, String(v))];
