// =====================================================================
// viewport.js — Σωστό ύψος εφαρμογής σε όλες τις συσκευές.
// Ύψος = innerHeight (η περιοχή που πραγματικά ζωγραφίζει ο browser), στη μεταβλητή CSS --app-h.
// ΣΗΜ. iOS 26+: σε εφαρμογή αρχικής οθόνης με status bar «black-translucent» το innerHeight βγαίνει
// μικρότερο κατά την πάνω μπάρα και ΔΕΝ μπορεί να ζωγραφιστεί το κάτω κομμάτι (μετρήθηκε: 894 αντί 956).
// Γι' αυτό το index.html χρησιμοποιεί «black». Το log κρατά τις μετρήσεις για έλεγχο.
// =====================================================================
import { logInfo } from './log.js';

const standalone = () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;

function measure() {
  const portrait = innerHeight >= innerWidth;
  // iOS: screen.width/height δεν αλλάζουν με την περιστροφή → διαλέγουμε τη σωστή πλευρά
  const screenH = portrait ? Math.max(screen.width, screen.height) : Math.min(screen.width, screen.height);
  const h = innerHeight;
  document.documentElement.style.setProperty('--app-h', `${h}px`);
  return { h, innerHeight, screenH, standalone: standalone() };
}

export function fitViewport() {
  logInfo('ui.viewport', 'Ύψος εφαρμογής', measure());
  addEventListener('resize', measure);
  addEventListener('orientationchange', () => setTimeout(measure, 300));
}
