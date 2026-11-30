// =====================================================================
// chart.js — Γράφημα ανά εβδομάδα/μήνα/έτος (κοινό για Στατιστικά, κινήσεις κατηγορίας & λογαριασμού).
//   * Ακολουθεί την επιλεγμένη περίοδο (period.js): 12 εβδομάδες / 18 μήνες / 6 έτη·
//     για «Περίοδο από–έως» δείχνει τους μήνες της με τονισμένους όσους πέφτουν μέσα.
//   * Πάτημα σημείου → onPick(period) (μετάβαση σε εκείνο το διάστημα).
//   * Κινητό: σύρσιμο για παλαιότερα· tablet/laptop: χωράνε περισσότερα.
//   * Κουμπί απόκρυψης· η επιλογή θυμάται (ίδια για όλες τις οθόνες).
// Δεδομένα: stats.series (μία κλήση, cache για offline).
// =====================================================================
import { h, ICON } from './ui.js';
import { stats } from './db.js';
import { MONTHS_SHORT } from './format.js';
import { chartSpec, periodOf, parts } from './period.js';
import { logWarn } from './log.js';

const HIDDEN_KEY = 'money.chart.hidden';
const H = 132, TOP = 26, BOTTOM = 34;          // ύψος, χώρος για ετικέτες τιμών / μηνών
const NS = 'http://www.w3.org/2000/svg';
const num = new Intl.NumberFormat('el-GR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });   // διάγραμμα: δύο δεκαδικά, χωρίς €

const isHidden = () => { try { return localStorage.getItem(HIDDEN_KEY) === '1'; } catch { return false; } };
const setHidden = (v) => { try { localStorage.setItem(HIDDEN_KEY, v ? '1' : '0'); } catch { /* private mode */ } };

/** Στοιχείο SVG (το h() φτιάχνει μόνο HTML) */
function s(tag, attrs = {}, ...kids) {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) el.setAttribute(k, v);
  for (const k of kids) if (k != null) el.append(k);
  return el;
}

/**
 * @param {object} o
 * @param {object} o.query   παράμετροι για stats.series (kind, categoryIds, accountId)
 * @param {(period: object) => void} o.onPick   νέα περίοδος (ίδια μονάδα με το σημείο)
 * @param {string} [o.tone]  'exp' | 'inc' | 'bal' — χρώμα γραμμής
 * @returns {{ el: HTMLElement, show: (period: object) => Promise<void> }}
 */
export function monthChart({ query, onPick, tone = 'exp' }) {
  const scroller = h('div', { class: 'mchart-scroll' });
  const body = h('div', { class: 'mchart-body' }, scroller);
  const chev = h('span', { class: 'mchart-chev', html: ICON.right });
  const title = h('span', {}, 'Ανά μήνα');
  const toggle = h('button', { class: 'mchart-bar', 'aria-expanded': String(!isHidden()),
    onClick: () => { const hide = !isHidden(); setHidden(hide); apply(); if (!hide) draw(); } },
    title, chev);
  const el = h('div', { class: `mchart tone-${tone}` }, toggle, body);

  let data = [], fetched = null, sel = null, unit = 'month';

  function apply() {
    const hide = isHidden();
    el.classList.toggle('is-hidden', hide);
    toggle.setAttribute('aria-expanded', String(!hide));
  }

  /** Φέρνει τη σειρά για την περίοδο (ξανά μόνο αν άλλαξε μονάδα ή παράθυρο) */
  async function ensure(p) {
    let spec = chartSpec(p);
    // πολύ παλιά περίοδος, εκτός παραθύρου → παράθυρο που τελειώνει σε αυτήν
    if (fetched && fetched.unit === spec.unit && p.unit !== 'custom' && data.length && p.start < data[0].start) spec = { ...spec, end: p.start };
    const k = `${spec.unit}.${spec.end}.${spec.count}`;
    if (fetched?.k === k) return;
    try {
      const r = await stats.series({ ...query, unit: spec.unit, end: spec.end, count: spec.count });
      data = r.data.map((d) => ({ start: d.start, v: Number(d.value) }));
      if (p.unit !== 'custom' && data.length && p.start < data[0].start) {     // ακόμα εκτός → μία φορά ακόμα
        const r2 = await stats.series({ ...query, unit: spec.unit, end: p.start, count: spec.count });
        data = r2.data.map((d) => ({ start: d.start, v: Number(d.value) }));
      }
      // Έτος: κόβουμε τα άδεια χρόνια στην αρχή (πριν την πρώτη κίνηση), κρατώντας τουλάχιστον 6
      if (spec.unit === 'year') {
        const first = data.findIndex((d) => d.v !== 0);
        data = data.slice(Math.max(0, Math.min(first < 0 ? data.length : first, data.length - 6)));
      }
      fetched = { k, unit: spec.unit };
    } catch (e) {
      logWarn('ui.chart', 'Αποτυχία γραφήματος', { error: e.message });
      data = []; fetched = null;
    }
    unit = spec.unit;
    title.textContent = { day: 'Ανά ημέρα', week: 'Ανά εβδομάδα', month: 'Ανά μήνα', year: 'Ανά έτος' }[unit];
  }

  /** Ετικέτα διαστήματος κάτω από το σημείο (+ έτος όπου αλλάζει) */
  function labels(d, i) {
    const s = parts(d.start);
    if (unit === 'year') return [String(s.y), null];
    if (unit === 'day') return [`${String(s.d).padStart(2, '0')}/${String(s.m + 1).padStart(2, '0')}`, i === 0 || (s.m === 0 && s.d === 1) ? String(s.y) : null];
    if (unit === 'week') return [`${String(s.d).padStart(2, '0')}/${String(s.m + 1).padStart(2, '0')}`, i === 0 || (s.m === 0 && s.d <= 7) ? String(s.y) : null];
    return [MONTHS_SHORT[s.m], i === 0 || s.m === 0 ? String(s.y) : null];
  }

  function draw() {
    if (isHidden() || !data.length) { scroller.replaceChildren(); return; }
    const n = data.length;
    const avail = scroller.clientWidth || el.clientWidth || 360;
    const sp = Math.max(unit === 'year' ? 88 : 72, avail / n);   // απόσταση σημείων (τα έτη έχουν μεγάλα ποσά)
    const W = Math.round(sp * n) + 14;                    // +περιθώριο για την ετικέτα του τελευταίου μήνα
    const vals = data.map((d) => d.v);
    const max = Math.max(...vals, 0), min = Math.min(...vals, 0);
    const span = max - min || 1;
    const x = (i) => sp * i + sp / 2;
    const y = (v) => TOP + ((max - v) / span) * (H - TOP - BOTTOM);
    const pts = data.map((d, i) => `${x(i).toFixed(1)},${y(d.v).toFixed(1)}`).join(' ');
    const isOn = (d) => (sel.unit === 'custom' ? d.start >= sel.start.slice(0, 7) + '-01' && d.start < sel.end : d.start === sel.start);
    const selIdx = data.findIndex(isOn);

    const svg = s('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'Γράφημα ανά μήνα' },
      min < 0 ? s('line', { x1: 0, x2: W, y1: y(0), y2: y(0), class: 'zero' }) : null,
      s('polyline', { points: pts, class: 'line' }),
      ...data.flatMap((d, i) => {
        const on = isOn(d);
        const [lab, yr] = labels(d, i);
        const g = s('g', { class: `pt${on ? ' on' : ''}`, tabindex: '0', role: 'button',
          'aria-label': `${lab}${yr ? ` ${yr}` : ''}: ${num.format(d.v)} €` },
          s('rect', { x: x(i) - sp / 2, y: 0, width: sp, height: H, class: 'hit' }),
          s('circle', { cx: x(i), cy: y(d.v), r: on ? 6 : 4 }),
          s('text', { x: x(i), y: y(d.v) - 10, class: 'val' }, num.format(d.v)),
          s('text', { x: x(i), y: H - 16, class: 'mon' }, lab),
          yr ? s('text', { x: x(i), y: H - 3, class: 'yr' }, yr) : null);
        const pick = () => onPick(periodOf(unit, d.start));
        g.addEventListener('click', pick);
        g.addEventListener('keydown', (e) => { if (e.key === 'Enter') pick(); });
        return [g];
      }));
    scroller.replaceChildren(svg);
    // ο επιλεγμένος μήνας στο κέντρο
    // (μετά το layout· αλλιώς το clientWidth είναι 0 και η θέση χάνεται)
    if (selIdx >= 0) requestAnimationFrame(() => { scroller.scrollLeft = Math.max(0, x(selIdx) - scroller.clientWidth / 2); });
  }

  apply();
  return {
    el,
    async show(p) {
      sel = p;
      await ensure(p);
      draw();
    },
  };
}
