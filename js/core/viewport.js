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

const nudge = () => { scrollTo(0, 1); requestAnimationFrame(() => scrollTo(0, 0)); };

export function fitViewport() {
  logInfo('ui.viewport', 'Ύψος εφαρμογής', measure());
  addEventListener('load', () => setTimeout(nudge, 50));
  document.addEventListener('visibilitychange', () => { if (!document.hidden) setTimeout(nudge, 50); });
}
