// =====================================================================
// swipe.js — Σύρσιμο γραμμής σε κινητό/tablet, κουμπιά σε hover στον υπολογιστή.
//   σύρσιμο αριστερά  → φαίνεται «Διαγραφή» δεξιά (πλήρες σύρσιμο = εκτέλεση)
//   σύρσιμο δεξιά     → φαίνεται «Επανάληψη» αριστερά (πλήρες σύρσιμο = εκτέλεση)
// Το κάθετο scroll της λίστας δεν επηρεάζεται (αποφασίζουμε κατεύθυνση στα πρώτα 8px).
// Κοινό για κάθε λίστα κινήσεων (Κινήσεις, αναζήτηση, κατηγορία, λογαριασμός, λογιστήριο).
// =====================================================================
import { h, ICON } from './ui.js';

const OPEN = 88;        // πλάτος κουμπιού όταν η γραμμή μένει «ανοιχτή»
const FULL = 0.55;      // ποσοστό πλάτους για αυτόματη εκτέλεση
let openWrap = null;    // μόνο μία ανοιχτή γραμμή κάθε φορά

/**
 * @param {HTMLElement} row  η γραμμή (button)
 * @param {{ onDelete: Function, onRepeat: Function }} actions
 * @returns {HTMLElement} wrapper που μπαίνει στη λίστα στη θέση της γραμμής
 */
export function swipeable(row, { onDelete, onRepeat }) {
  const del = h('button', { class: 'sw-act sw-del', 'aria-label': 'Διαγραφή', tabindex: '-1', onClick: () => run(onDelete, true) },
    h('span', { html: ICON.trash }), 'Διαγραφή');
  const rep = h('button', { class: 'sw-act sw-rep', 'aria-label': 'Επανάληψη', tabindex: '-1', onClick: () => run(onRepeat, false) },
    h('span', { html: ICON.repeat }), 'Επανάληψη');
  // Υπολογιστής: κουμπιά που φαίνονται με hover (ή focus από πληκτρολόγιο)
  const hover = h('div', { class: 'hover-acts' },
    h('button', { class: 'icon-btn ghost', title: 'Επανάληψη', 'aria-label': 'Επανάληψη', html: ICON.repeat, onClick: () => onRepeat() }),
    h('button', { class: 'icon-btn ghost danger', title: 'Διαγραφή', 'aria-label': 'Διαγραφή', html: ICON.trash, onClick: () => onDelete() }));
  const wrap = h('div', { class: 'swipe' }, rep, del, row, hover);

  let x = 0, base = 0, sx = 0, sy = 0, mode = null, id = null;   // mode: null | 'h' | 'v'
  const setX = (v, anim) => {
    x = v;
    row.style.transition = anim ? 'transform .2s ease' : 'none';
    row.style.transform = v ? `translateX(${v}px)` : '';
    wrap.classList.toggle('show-del', v < 0);
    wrap.classList.toggle('show-rep', v > 0);
  };
  const close = () => { setX(0, true); if (openWrap === wrap) openWrap = null; };
  wrap._close = close;

  function run(fn, isDelete) {
    if (isDelete) {
      setX(-wrap.offsetWidth, true);                       // φεύγει προς τα αριστερά
      setTimeout(() => { wrap.classList.add('gone'); fn(); }, 180);
    } else { close(); fn(); }
  }

  row.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse') return;                 // στον υπολογιστή: hover κουμπιά
    if (openWrap && openWrap !== wrap) openWrap._close();
    sx = e.clientX; sy = e.clientY; base = x; mode = null; id = e.pointerId;
  });
  row.addEventListener('pointermove', (e) => {
    if (e.pointerId !== id) return;
    const dx = e.clientX - sx, dy = e.clientY - sy;
    if (!mode) {
      if (Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy)) { mode = 'h'; row.setPointerCapture(id); }
      else if (Math.abs(dy) > 8) { mode = 'v'; }
      return;
    }
    if (mode === 'h') { e.preventDefault(); setX(base + dx, false); }
  });
  const end = (e) => {
    if (e.pointerId !== id) return;
    id = null;
    if (mode !== 'h') return;
    // το click που ακολουθεί δεν ανοίγει την κίνηση
    row.addEventListener('click', (c) => { c.stopPropagation(); c.preventDefault(); }, { capture: true, once: true });
    const w = wrap.offsetWidth;
    if (x < -w * FULL) return run(onDelete, true);
    if (x > w * FULL) return run(onRepeat, false);
    if (x < -OPEN / 2) { setX(-OPEN, true); openWrap = wrap; }
    else if (x > OPEN / 2) { setX(OPEN, true); openWrap = wrap; }
    else close();
  };
  row.addEventListener('pointerup', end);
  row.addEventListener('pointercancel', (e) => { if (e.pointerId === id) { id = null; close(); } });
  // Πάτημα σε ανοιχτή γραμμή = κλείσιμο (όχι άνοιγμα κίνησης)
  row.addEventListener('click', (e) => { if (x !== 0) { e.stopPropagation(); e.preventDefault(); close(); } }, { capture: true });
  return wrap;
}

// Πάτημα οπουδήποτε αλλού κλείνει την ανοιχτή γραμμή
document.addEventListener('pointerdown', (e) => {
  if (openWrap && !openWrap.contains(e.target)) openWrap._close();
}, { capture: true });
