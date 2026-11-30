// =====================================================================
// viewport.js — Σωστό ύψος εφαρμογής σε όλες τις συσκευές.
// Στην εφαρμογή αρχικής οθόνης του iPhone (standalone) τόσο το 100dvh όσο και το «fixed inset:0»
// βγαίνουν ΜΙΚΡΟΤΕΡΑ από την οθόνη και αφήνουν κενό κάτω από το μενού. Εκεί παίρνουμε το πραγματικό
// ύψος της οθόνης (screen), σε browser το innerHeight. Γράφεται στη μεταβλητή CSS --app-h.
// =====================================================================
import { logInfo } from './log.js';

const standalone = () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;

function measure() {
  const portrait = innerHeight >= innerWidth;
  // iOS: screen.width/height δεν αλλάζουν με την περιστροφή → διαλέγουμε τη σωστή πλευρά
  const screenH = portrait ? Math.max(screen.width, screen.height) : Math.min(screen.width, screen.height);
  const h = standalone() && /iP(hone|od)/.test(navigator.userAgent) ? Math.max(innerHeight, screenH) : innerHeight;
  document.documentElement.style.setProperty('--app-h', `${h}px`);
  return { h, innerHeight, screenH, standalone: standalone() };
}

export function fitViewport() {
  logInfo('ui.viewport', 'Ύψος εφαρμογής', measure());
  addEventListener('resize', measure);
  addEventListener('orientationchange', () => setTimeout(measure, 300));
}
