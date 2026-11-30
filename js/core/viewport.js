// =====================================================================
// viewport.js — Σωστό ύψος εφαρμογής σε όλες τις συσκευές.
// Μόνο ΜΕΤΡΗΣΗ (log) + «σκούντημα»: στο iPhone (εφαρμογή αρχικής οθόνης) η διάταξη μερικές φορές
// ξεκινά με κενό κάτω και διορθώνεται μόλις γίνει scroll. Μετά το άνοιγμα/επιστροφή κάνουμε ένα
// αθόρατο scroll 1px και πίσω, ώστε το iOS να ξαναϋπολογίσει την οθόνη. Δεν αλλάζει κανένα ύψος.
// =====================================================================
import { logInfo } from './log.js';

const standalone = () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;

function measure() {
  const portrait = innerHeight >= innerWidth;
  // iOS: screen.width/height δεν αλλάζουν με την περιστροφή → διαλέγουμε τη σωστή πλευρά
  const screenH = portrait ? Math.max(screen.width, screen.height) : Math.min(screen.width, screen.height);
  const h = innerHeight;
  return { h, innerHeight, screenH, standalone: standalone() };
}

/** «Σκούντημα»: το iOS (iPhone, εφαρμογή αρχικής οθόνης) συχνά ανοίγει με ύψος μικρότερο κατά την πάνω μπάρα
 *  (μετρήθηκε 894 αντί 956) και το διορθώνει μόνο όταν γίνει scroll της σελίδας. Η σελίδα κανονικά δεν
 *  κυλάει, οπότε για μια στιγμή τη μεγαλώνουμε 2px, κάνουμε scroll 1px και πίσω, και την επαναφέρουμε. */
function nudge(reason) {
  const before = innerHeight;
  const de = document.documentElement;
  de.style.minHeight = `calc(${innerHeight}px + 2px)`;
  document.body.style.minHeight = `calc(${innerHeight}px + 2px)`;
  scrollTo(0, 1);
  requestAnimationFrame(() => requestAnimationFrame(() => {
    scrollTo(0, 0);
    de.style.minHeight = ''; document.body.style.minHeight = '';
    setTimeout(() => {
      if (innerHeight !== before) logInfo('ui.viewport', 'Ύψος διορθώθηκε', { reason, before, after: innerHeight });
    }, 300);
  }));
}

/** Χρειάζεται σκούντημα; Μόνο σε iPhone standalone όταν λείπει ύψος (> 20px) από την οθόνη. */
const short = () => {
  const m = measure();
  return m.standalone && /iP(hone|od)/.test(navigator.userAgent) && m.screenH - innerHeight > 20 && innerHeight >= innerWidth;
};

export function fitViewport() {
  logInfo('ui.viewport', 'Ύψος εφαρμογής', measure());
  // Μερικές προσπάθειες μετά το άνοιγμα (το iOS δεν «ακούει» πάντα την πρώτη)
  const tries = (reason) => [60, 400, 1200].forEach((ms) => setTimeout(() => short() && nudge(reason), ms));
  addEventListener('load', () => tries('load'));
  document.addEventListener('visibilitychange', () => { if (!document.hidden) tries('resume'); });
  let last = innerHeight;
  addEventListener('resize', () => { if (innerHeight !== last) { logInfo('ui.viewport', 'Αλλαγή ύψους', { from: last, to: innerHeight }); last = innerHeight; } });
}
