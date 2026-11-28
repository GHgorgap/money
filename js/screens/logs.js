// logs.js — Οθόνη «Logs»: τοπικά (και offline) + από τη βάση. Για γρήγορο εντοπισμό προβλημάτων.
import { h, put, ICON } from '../core/ui.js';
import { logs } from '../core/db.js';
import { localLogs, clearLocalLogs } from '../core/log.js';
import { back, refresh } from '../core/router.js';
import { dmyTime } from '../core/format.js';

let source = 'local';
let onlyErrors = true;

export default {
  tab: 'more',
  async render(root) {
    const list = h('div', { class: 'scroll' }, h('p', { class: 'empty' }, 'Φόρτωση…'));
    put(root, 
      h('header', { class: 'top' },
        h('button', { class: 'icon-btn ghost', 'aria-label': 'Πίσω', html: ICON.left, onClick: back }),
        h('h1', {}, 'Logs'),
        h('button', { class: 'chip', onClick: () => { clearLocalLogs(); refresh(); } }, 'Καθάρισμα')),
      h('div', { class: 'seg' },
        h('button', { class: source === 'local' ? 'on' : '', onClick: () => { source = 'local'; refresh(); } }, 'Συσκευή'),
        h('button', { class: source === 'remote' ? 'on' : '', onClick: () => { source = 'remote'; refresh(); } }, 'Βάση'),
        h('button', { class: onlyErrors ? 'on' : '', onClick: () => { onlyErrors = !onlyErrors; refresh(); } }, 'Μόνο σφάλματα')),
      list);
    try {
      let items = source === 'local' ? localLogs()
        : (await logs.remote(200)).map((l) => ({ ...l, at: l.created_at }));
      if (onlyErrors) items = items.filter((l) => l.level === 'error' || l.level === 'warn');
      put(list, ...items.map((l) =>
        h('details', { class: `log log-${l.level}` },
          h('summary', {}, h('span', { class: 'log-time' }, dmyTime(l.at)), ` ${l.source} — ${l.message}`),
          h('pre', {}, JSON.stringify(l.context, null, 2)))),
        items.length ? null : h('p', { class: 'empty' }, 'Τίποτα εδώ 👍'));
    } catch (e) {
      put(list, h('p', { class: 'empty' }, e.message));
    }
  },
};
