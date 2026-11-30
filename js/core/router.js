// =====================================================================
// router.js — Πλοήγηση με #hash (δουλεύει σε static hosting χωρίς ρυθμίσεις server).
// Διαδρομές: #/txns, #/entry, #/entry/<id>, #/stats, #/accounts, #/list/cat|acc/<id>, #/pending, #/more, #/import, #/logs
//
// Μεγάλη οθόνη (iPad οριζόντια / υπολογιστής, ≥ 900px): οι οθόνες «λεπτομέρειας»
// (π.χ. καταχώρηση) ανοίγουν σε δεξί πάνελ, ενώ η λίστα μένει αριστερά.
// Κινητό: κάθε οθόνη πιάνει όλη τη σελίδα, όπως πριν.
// =====================================================================
import { logError } from './log.js';

const routes = new Map();         // name → { screen, detail }
let main = null, side = null;     // containers
let fallbackName = 'txns';
let primaryName = null;           // ποια κύρια οθόνη φαίνεται αριστερά σε μεγάλη οθόνη
let renderFn = null;
const wide = window.matchMedia('(min-width: 900px)');

export const isWide = () => wide.matches;
export function route(name, screen, { detail = false } = {}) { routes.set(name, { screen, detail }); }
export function go(path) { location.hash = `#/${path}`; }
export const back = () => history.back();
// Τελευταία κύρια οθόνη (λίστα) που άνοιξε — π.χ. #/list/acc/<id> — για το «γύρνα από εκεί που ήρθες»
let lastListHash = null;
/** Μετά από Αποθήκευση/Διαγραφή: πίσω στη λίστα από την οποία ήρθες (με το φίλτρο της, π.χ. λογαριασμός),
 *  αλλιώς (άνοιξε απευθείας από σύνδεσμο/ειδοποίηση) στο fallback. */
export const leave = (fallback = 'txns') => { location.hash = lastListHash || `#/${fallback}`; };
/** Ξανασχεδιάζει την τρέχουσα οθόνη (π.χ. μετά από αλλαγή μήνα ή κλείσιμο αναζήτησης) */
export const refresh = () => renderFn?.();

async function mount(container, entry, name, params) {
  try {
    container._screen?.destroy?.();
    container.replaceChildren();
    container._screen = entry.screen;
    await entry.screen.render(container, ...params.map(decodeURIComponent));
  } catch (e) {
    logError(`router.${name}`, e);
    container.replaceChildren(Object.assign(document.createElement('p'), { className: 'empty', textContent: `Σφάλμα: ${e.message}` }));
  }
}

function placeholder() {
  side.replaceChildren(Object.assign(document.createElement('p'), {
    className: 'empty', textContent: 'Διάλεξε μια κίνηση από τη λίστα ή πάτα + για νέα.' }));
  side._screen = null;
}

export function start(mainEl, sideEl, fallback) {
  main = mainEl; side = sideEl; fallbackName = fallback;
  const render = renderFn = async () => {
    const [raw, ...params] = location.hash.replace(/^#\/?/, '').split('/');
    const name = routes.has(raw) ? raw : fallbackName;
    const entry = routes.get(name);
    if (!entry.detail) lastListHash = location.hash || `#/${name}`;
    document.body.classList.toggle('wide', isWide());

    if (isWide() && entry.detail) {
      // Λεπτομέρεια δεξιά· αριστερά μένει (ή φορτώνει) η κύρια οθόνη
      if (!primaryName) { primaryName = fallbackName; await mount(main, routes.get(primaryName), primaryName, []); }
      await mount(side, entry, name, params);
    } else {
      primaryName = entry.detail ? null : name;
      await mount(main, entry, name, params);
      if (isWide()) placeholder(); else side.replaceChildren();
    }
    const tab = entry.screen.tab || name;
    document.querySelectorAll('[data-tab]').forEach((t) => t.classList.toggle('active', t.dataset.tab === tab));
  };
  window.addEventListener('hashchange', render);
  wide.addEventListener('change', () => { primaryName = null; render(); });   // περιστροφή iPad κ.λπ.
  return render();
}
