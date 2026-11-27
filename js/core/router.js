// router.js — Πλοήγηση με #hash (δουλεύει σε static hosting χωρίς ρυθμίσεις server).
// Διαδρομές: #/txns, #/entry, #/entry/<id>, #/accounts, #/more, #/import, #/logs
import { logError } from './log.js';

const routes = new Map();
let current = null;

export function route(name, screen) { routes.set(name, screen); }
export function go(path) { location.hash = `#/${path}`; }
export const back = () => history.back();

let renderFn = null;
/** Ξανασχεδιάζει την τρέχουσα οθόνη (π.χ. μετά από αλλαγή μήνα ή κλείσιμο αναζήτησης) */
export const refresh = () => renderFn?.();

export function start(container, fallback) {
  const render = renderFn = async () => {
    const [name, ...params] = location.hash.replace(/^#\/?/, '').split('/');
    const screen = routes.get(name) || routes.get(fallback);
    try {
      current?.destroy?.();
      container.replaceChildren();
      current = screen;
      await screen.render(container, ...params.map(decodeURIComponent));
      document.querySelectorAll('[data-tab]').forEach((t) =>
        t.classList.toggle('active', t.dataset.tab === (screen.tab || name)));
    } catch (e) {
      logError(`router.${name}`, e);
      container.replaceChildren(Object.assign(document.createElement('p'), { className: 'empty', textContent: `Σφάλμα: ${e.message}` }));
    }
  };
  window.addEventListener('hashchange', render);
  return render();
}
