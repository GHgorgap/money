// =====================================================================
// viewport.js — Σωστό ύψος εφαρμογής σε όλες τις συσκευές.
// Μόνο ΜΕΤΡΗΣΗ (log). Στο iPhone (εφαρμογή αρχικής οθόνης) το iOS συχνά ανοίγει με ύψος μικρότερο
// κατά την πάνω μπάρα (894 αντί 956) και το διορθώνει όταν γίνει scroll. ΔΟΚΙΜΑΣΤΗΚΕ και απορρίφθηκε
// (v0.10.5): προγραμματικό scroll με προσωρινό ύψος → το iOS έκανε ζουμ ×1.5. Μην το ξαναβάλεις.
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

export function fitViewport() {
  logInfo('ui.viewport', 'Ύψος εφαρμογής', measure());
  let last = innerHeight;
  addEventListener('resize', () => { if (innerHeight !== last) { logInfo('ui.viewport', 'Αλλαγή ύψους', { from: last, to: innerHeight }); last = innerHeight; } });
}
