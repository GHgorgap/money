// =====================================================================
// chart.js — Γράφημα ανά μήνα (κοινό για Στατιστικά, κινήσεις κατηγορίας & λογαριασμού).
//   * Γραμμή με τιμή ανά μήνα, ο επιλεγμένος μήνας τονισμένος.
//   * Πάτημα σε μήνα → onPick(y, m) (μετάβαση σε εκείνον τον μήνα).
//   * Κινητό: σύρσιμο για παλαιότερους μήνες· tablet/laptop: χωράνε όλοι.
//   * Κουμπί απόκρυψης· η επιλογή θυμάται (ίδια για όλες τις οθόνες).
// Δεδομένα: stats.series (μία κλήση, cache για offline).
// =====================================================================
import { h, ICON } from './ui.js';
import { stats } from './db.js';
import { MONTHS_SHORT } from './format.js';
import { logWarn } from './log.js';

const HIDDEN_KEY = 'money.chart.hidden';
const MONTHS = 18;
const H = 132, TOP = 26, BOTTOM = 34;          // ύψος, χώρος για ετικέτες τιμών / μηνών
const NS = 'http://www.w3.org/2000/svg';
const num = new Intl.NumberFormat('el-GR', { maximumFractionDigits: 0 });

const isHidden = () => { try { return localStorage.getItem(HIDDEN_KEY) === '1'; } catch { return false; } };
const setHidden = (v) => { try { localStorage.setItem(HIDDEN_KEY, v ? '1' : '0'); } catch { /* private mode */ } };

/** Στοιχείο SVG (το h() φτιάχνει μόνο HTML) */
function s(tag, attrs = {}, ...kids) {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) el.setAttribute(k, v);
  for (const k of kids) if (k != null) el.append(k);
  return el;
}
const ym = (d) => { const [y, m] = d.split('-').map(Number); return { y, m: m - 1 }; };
const key = (y, m) => y * 12 + m;

/**
 * @param {object} o
 * @param {object} o.query   παράμετροι για stats.series (kind, categoryIds, accountId)
 * @param {(y:number, m:number) => void} o.onPick
 * @param {string} [o.tone]  'exp' | 'inc' | 'bal' — χρώμα γραμμής
 * @returns {{ el: HTMLElement, show: (y:number, m:number) => Promise<void> }}
 */
export function monthChart({ query, onPick, tone = 'exp' }) {
  const scroller = h('div', { class: 'mchart-scroll' });
  const body = h('div', { class: 'mchart-body' }, scroller);
  const chev = h('span', { class: 'mchart-chev', html: ICON.right });
  const toggle = h('button', { class: 'mchart-bar', 'aria-expanded': String(!isHidden()),
    onClick: () => { const hide = !isHidden(); setHidden(hide); apply(); if (!hide) draw(); } },
    h('span', {}, 'Ανά μήνα'), chev);
  const el = h('div', { class: `mchart tone-${tone}` }, toggle, body);

  let data = [], endKey = null, sel = null;

  function apply() {
    const hide = isHidden();
    el.classList.toggle('is-hidden', hide);
    toggle.setAttribute('aria-expanded', String(!hide));
  }

  /** Φέρνει τη σειρά ώστε να περιέχει τον επιλεγμένο μήνα (τέλος = σήμερα ή ο επιλεγμένος αν είναι μελλοντικός) */
  async function ensure(y, m) {
    const now = new Date();
    const end = Math.max(key(now.getFullYear(), now.getMonth()), key(y, m));
    const start = end - MONTHS + 1;
    const wantEnd = key(y, m) < start ? key(y, m) + 6 : end;   // πολύ παλιός μήνας → παράθυρο γύρω του
    if (wantEnd === endKey && data.length) return;
    endKey = wantEnd;
    const ey = Math.floor(wantEnd / 12), em = wantEnd % 12;
    try {
      const r = await stats.series({ ...query, end: `${ey}-${String(em + 1).padStart(2, '0')}-01`, months: MONTHS });
      data = r.data.map((d) => ({ ...ym(d.month), v: Number(d.value) }));
    } catch (e) {
      logWarn('ui.chart', 'Αποτυχία γραφήματος', { error: e.message });
      data = [];
    }
  }

  function draw() {
    if (isHidden() || !data.length) { scroller.replaceChildren(); return; }
    const n = data.length;
    const avail = scroller.clientWidth || el.clientWidth || 360;
    const sp = Math.max(54, avail / n);                    // απόσταση μηνών
    const W = Math.round(sp * n) + 14;                    // +περιθώριο για την ετικέτα του τελευταίου μήνα
    const vals = data.map((d) => d.v);
    const max = Math.max(...vals, 0), min = Math.min(...vals, 0);
    const span = max - min || 1;
    const x = (i) => sp * i + sp / 2;
    const y = (v) => TOP + ((max - v) / span) * (H - TOP - BOTTOM);
    const pts = data.map((d, i) => `${x(i).toFixed(1)},${y(d.v).toFixed(1)}`).join(' ');
    const selIdx = data.findIndex((d) => key(d.y, d.m) === sel);

    const svg = s('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'Γράφημα ανά μήνα' },
      min < 0 ? s('line', { x1: 0, x2: W, y1: y(0), y2: y(0), class: 'zero' }) : null,
      s('polyline', { points: pts, class: 'line' }),
      ...data.flatMap((d, i) => {
        const on = i === selIdx;
        const g = s('g', { class: `pt${on ? ' on' : ''}`, tabindex: '0', role: 'button',
          'aria-label': `${MONTHS_SHORT[d.m]} ${d.y}: ${num.format(d.v)} €` },
          s('rect', { x: x(i) - sp / 2, y: 0, width: sp, height: H, class: 'hit' }),
          s('circle', { cx: x(i), cy: y(d.v), r: on ? 6 : 4 }),
          s('text', { x: x(i), y: y(d.v) - 10, class: 'val' }, num.format(d.v)),
          s('text', { x: x(i), y: H - 16, class: 'mon' }, MONTHS_SHORT[d.m]),
          d.m === 0 || i === 0 ? s('text', { x: x(i), y: H - 3, class: 'yr' }, String(d.y)) : null);
        const pick = () => onPick(d.y, d.m);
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
    async show(yy, mm) {
      sel = key(yy, mm);
      await ensure(yy, mm);
      draw();
    },
  };
}
