// =====================================================================
// crisis.js (οθόνη) — «Βιωσιμότητα»: πόσους μήνες αντέχει το σπίτι χωρίς έσοδα.
//   Πάνω: αντοχή του επιλεγμένου σεναρίου + ημερομηνία. Σενάρια με μπάρες, διάγραμμα αποθέματος,
//   «Από πού φεύγουν τα χρήματα» (αλλαγή επιπέδου κατηγορίας επιτόπου), «Τι έχουμε», ρυθμίσεις, σχόλιο Claude.
//   Λογική: core/crisis.js. Χαρακτηρισμοί: categories.crisis / accounts.crisis. Ρυθμίσεις: user_settings.crisis.
// =====================================================================
import { h, put, ICON, guard } from '../core/ui.js';
import { refs, crisisApi } from '../core/db.js';
import { loadRefs, refreshRefs, balanceOf, state } from '../core/store.js';
import { money, plain, dmy } from '../core/format.js';
import { back, refresh } from '../core/router.js';
import { logInfo, logError } from '../core/log.js';
import { computeCrisis, TIERS, ACC_TIERS, SCENARIOS, DEFAULTS, addMonths } from '../core/crisis.js';

const COMMENT_KEY = 'money.crisis.comment';
const COLORS = { now: 'var(--exp)', tight: 'var(--warn)', survival: 'var(--ok)' };
const fmtMonths = (m) => !Number.isFinite(m) ? '∞' : m >= 10 ? String(Math.round(m)) : (Math.round(m * 10) / 10).toString().replace('.', ',');
const euro0 = (n) => money(Math.round(n)).replace(/,00(?= €)/, '');

let cache = null;   // { months, spend, spend3 } — ξαναφορτώνεται όταν αλλάζει η βάση μηνών

export default {
  tab: 'more',
  async render(root) {
    put(root, header(), h('div', { class: 'scroll' }, h('p', { class: 'empty' }, 'Υπολογισμός…')));
    let settings, spend, spend3;
    try {
      await loadRefs();
      settings = { ...DEFAULTS, ...(await crisisApi.settings()) };
      if (!cache || cache.months !== settings.months) {
        const [a, b] = await Promise.all([crisisApi.spend(settings.months), crisisApi.spend(3)]);
        cache = { months: settings.months, spend: a, spend3: b };
      }
      ({ spend, spend3 } = cache);
    } catch (e) {
      logError('ui.crisis', 'Φόρτωση', { error: e.message });
      put(root, header(), h('div', { class: 'scroll' }, h('p', { class: 'empty' }, e.message))); return;
    }
    const r = state.refs;
    const calc = computeCrisis({ spend, cats: r.categories, accounts: r.accounts, balanceOf, settings });
    const recent = computeCrisis({ spend: spend3, cats: r.categories, accounts: r.accounts, balanceOf, settings });
    const sc = calc.scenarios.find((x) => x.key === settings.scenario) || calc.scenarios[1];
    logInfo('ui.crisis', 'Υπολογισμός', { scenario: sc.key, burn: sc.burn, months: Math.round(sc.monthsLiquid * 10) / 10 });

    const save = async (patch) => {
      const next = { ...settings, ...patch };
      if ((await guard(() => crisisApi.saveSettings(next))) === undefined) return;
      if (patch.months) cache = null;
      refresh();
    };

    put(root, header(),
      h('div', { class: 'scroll crisis' },
        hero(calc, sc, settings, save),
        h('div', { class: 'section-head' }, h('span', {}, 'Σενάρια')),
        scenarioBars(calc, settings, save),
        chart(calc),
        h('div', { class: 'section-head' }, h('span', {}, 'Από πού φεύγουν τα χρήματα (ανά μήνα)')),
        TIERS.map(([k, label, hint]) => tierBlock(k, label, hint, calc.tiers[k], recent.tiers[k])),
        extraRow(settings, save),
        h('div', { class: 'section-head' }, h('span', {}, 'Τι έχουμε')),
        ACC_TIERS.map(([k, label]) => moneyBlock(k, label, calc.money[k])),
        h('div', { class: 'section-head' }, h('span', {}, 'Ρυθμίσεις')),
        settingsRows(settings, save),
        commentBlock(calc, recent, sc, settings)));
  },
};

function header() {
  return h('header', { class: 'top' },
    h('button', { class: 'icon-btn ghost', 'aria-label': 'Πίσω', html: ICON.left, onClick: back }),
    h('h1', {}, 'Βιωσιμότητα'),
    h('span', { class: 'icon-btn ghost', 'aria-hidden': 'true' }));
}

function hero(calc, sc, settings, save) {
  const sel = h('select', { class: 'crisis-select', 'aria-label': 'Σενάριο', onChange: (e) => save({ scenario: e.target.value }) },
    SCENARIOS.map(([k, l]) => h('option', { value: k, selected: k === sc.key }, l)));
  return h('div', { class: 'crisis-hero' },
    sel,
    h('div', { class: 'crisis-big' }, `${fmtMonths(sc.monthsLiquid)} μήνες`),
    h('div', { class: 'crisis-sub' }, Number.isFinite(sc.monthsLiquid) ? `Τα άμεσα διαθέσιμα φτάνουν έως περίπου ${dmy(addMonths(sc.monthsLiquid))}` : ''),
    calc.second > 0 && Number.isFinite(sc.monthsTotal) ? h('div', { class: 'crisis-sub muted' },
      `Με τη δεύτερη γραμμή: ${fmtMonths(sc.monthsTotal)} μήνες, έως ${dmy(addMonths(sc.monthsTotal))}`) : null,
    h('div', { class: 'crisis-sub muted' }, `Έξοδα ${euro0(sc.burn)} τον μήνα · μέσος όρος ${settings.months} μηνών`));
}

function scenarioBars(calc) {
  const max = Math.max(...calc.scenarios.map((s) => (Number.isFinite(s.monthsTotal) ? s.monthsTotal : 0)), 1);
  return h('div', { class: 'crisis-bars' }, calc.scenarios.map((s) =>
    h('div', { class: 'crisis-bar-row' },
      h('div', { class: 'crisis-bar-head' },
        h('span', { class: 'grow' }, s.label),
        h('span', { class: 'muted' }, `${euro0(s.burn)}/μήνα`),
        h('b', {}, `${fmtMonths(s.monthsLiquid)} μ.`)),
      h('div', { class: 'crisis-bar' },
        h('span', { style: `width:${(s.monthsLiquid / max) * 100}%;background:${COLORS[s.key]}` }),
        h('span', { class: 'second', style: `width:${((s.monthsTotal - s.monthsLiquid) / max) * 100}%;background:${COLORS[s.key]}` })))),
    calc.second > 0 ? h('p', { class: 'section-note' }, 'Το ανοιχτόχρωμο κομμάτι κάθε μπάρας είναι οι μήνες που προσθέτει η δεύτερη γραμμή.') : null);
}

/** Διάγραμμα: πώς αδειάζουν τα διαθέσιμα (άμεσα + δεύτερη γραμμή) ανά σενάριο */
function chart(calc) {
  const W = 600, H = 220, P = { l: 52, r: 12, t: 12, b: 28 };
  const top = calc.liquid + calc.second;
  const maxM = Math.ceil(Math.max(...calc.scenarios.map((s) => (Number.isFinite(s.monthsTotal) ? s.monthsTotal : 0)), 1));
  if (!top) return null;
  const x = (m) => P.l + (m / maxM) * (W - P.l - P.r);
  const y = (v) => P.t + (1 - v / top) * (H - P.t - P.b);
  const step = maxM > 24 ? 6 : maxM > 12 ? 3 : maxM > 6 ? 2 : 1;
  const ticks = [];
  for (let m = 0; m <= maxM; m += step) ticks.push(m);
  const k = (v) => `${Math.round(v / 1000)}k`;
  let svg = `<svg viewBox="0 0 ${W} ${H}" class="crisis-chart" role="img" aria-label="Πώς αδειάζουν τα διαθέσιμα ανά σενάριο">`;
  for (const v of [0, top / 2, top]) svg += `<line x1="${P.l}" x2="${W - P.r}" y1="${y(v)}" y2="${y(v)}" class="grid"/><text x="${P.l - 6}" y="${y(v) + 4}" text-anchor="end" class="ax">${k(v)}</text>`;
  for (const m of ticks) svg += `<text x="${x(m)}" y="${H - 8}" text-anchor="middle" class="ax">${m}</text>`;
  if (calc.second > 0) svg += `<line x1="${P.l}" x2="${W - P.r}" y1="${y(calc.second)}" y2="${y(calc.second)}" class="lim"/><text x="${W - P.r}" y="${y(calc.second) - 5}" text-anchor="end" class="ax">τέλος άμεσων</text>`;
  for (const s of calc.scenarios) {
    if (!Number.isFinite(s.monthsTotal)) continue;
    svg += `<line x1="${x(0)}" y1="${y(top)}" x2="${x(s.monthsTotal)}" y2="${y(0)}" stroke="${COLORS[s.key]}" stroke-width="2.5" stroke-linecap="round"/>`;
  }
  svg += '</svg>';
  return h('div', { class: 'crisis-chart-box' },
    h('div', { html: svg }),
    h('div', { class: 'crisis-legend' }, calc.scenarios.map((s) =>
      h('span', {}, h('i', { style: `background:${COLORS[s.key]}` }), s.label)), h('span', { class: 'muted' }, 'μήνες →')));
}

function tierBlock(key, label, hint, t, recentT) {
  const trend = recentT && t.total ? recentT.total - t.total : 0;
  return h('details', { class: 'crisis-tier' },
    h('summary', {},
      h('span', { class: 'grow' }, h('b', {}, label), h('span', { class: 'muted small' }, ` · ${hint}`)),
      Math.abs(trend) >= 50 ? h('span', { class: `small ${trend > 0 ? 'exp' : 'inc'}`, title: 'Τελευταίοι 3 μήνες σε σχέση με τον μέσο όρο' },
        `${trend > 0 ? '▲' : '▼'} ${euro0(Math.abs(trend))}`) : null,
      h('b', {}, euro0(t.total))),
    t.items.length ? t.items.map((it) => catRow(it)) : h('p', { class: 'empty small' }, 'Καμία κατηγορία'));
}

/** Γραμμή κατηγορίας με λίστα επιλογής επιπέδου (αλλάζει αμέσως) */
function catRow(it) {
  const c = it.cat;
  if (!c) return null;
  const parent = c.parent_id ? state.refs.categories.find((x) => x.id === c.parent_id) : null;
  const sel = h('select', { class: 'crisis-tier-sel', 'aria-label': `Επίπεδο για ${plain(c.name)}`,
    onChange: async (e) => {
      const v = e.target.value || null;
      if ((await guard(() => refs.update('categories', c.id, { crisis: v }), 'Άλλαξε')) === undefined) return;
      logInfo('ui.crisis', 'Αλλαγή επιπέδου', { category: c.id, crisis: v });
      await refreshRefs(); refresh();
    } },
    c.parent_id ? h('option', { value: '', selected: !c.crisis }, 'Όπως η κύρια') : null,
    TIERS.map(([k, l]) => h('option', { value: k, selected: c.crisis === k || (!c.parent_id && !c.crisis && k === 'reducible') }, l)));
  return h('div', { class: 'crisis-cat' },
    h('span', { class: 'grow' }, parent ? h('span', { class: 'muted' }, `${plain(parent.name)} › `) : null, plain(c.name)),
    h('span', { class: 'crisis-cat-amt' }, euro0(it.monthly)),
    sel);
}

function extraRow(settings, save) {
  const inp = h('input', { type: 'number', inputmode: 'decimal', min: '0', step: '50', value: String(settings.extra || 0),
    class: 'crisis-num', 'aria-label': 'Επιπλέον σταθερά ανά μήνα',
    onChange: (e) => save({ extra: Math.max(0, Number(e.target.value) || 0) }) });
  return h('div', { class: 'crisis-cat' },
    h('span', { class: 'grow' }, h('b', {}, 'Επιπλέον σταθερά'), h('span', { class: 'muted small' }, ' · π.χ. ρεύμα, νερό, ασφάλεια Παλιόπυργου')),
    inp, h('span', { class: 'muted' }, '€'));
}

function moneyBlock(key, label, m) {
  return h('details', { class: 'crisis-tier' },
    h('summary', {}, h('span', { class: 'grow' }, h('b', {}, label)), h('b', {}, euro0(m.total))),
    m.items.length ? m.items.map((it) => h('div', { class: 'crisis-cat' },
      h('span', { class: 'grow' }, it.acc.name),
      h('span', { class: 'crisis-cat-amt' }, money(it.balance)),
      accSel(it.acc))) : h('p', { class: 'empty small' }, 'Κανένας λογαριασμός'));
}

function accSel(a) {
  return h('select', { class: 'crisis-tier-sel', 'aria-label': `Διαθεσιμότητα για ${a.name}`,
    onChange: async (e) => {
      const v = e.target.value === 'liquid' ? null : e.target.value;
      if ((await guard(() => refs.update('accounts', a.id, { crisis: v }), 'Άλλαξε')) === undefined) return;
      await refreshRefs(); refresh();
    } },
    ACC_TIERS.map(([k, l]) => h('option', { value: k, selected: (a.crisis || 'liquid') === k }, l)));
}

function settingsRows(settings, save) {
  const pct = (key) => h('select', { class: 'crisis-tier-sel', onChange: (e) => save({ [key]: Number(e.target.value) }) },
    [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100].map((p) => h('option', { value: String(p), selected: settings[key] === p }, `${p}%`)));
  const months = h('select', { class: 'crisis-tier-sel', onChange: (e) => save({ months: Number(e.target.value) }) },
    [6, 12, 24].map((m) => h('option', { value: String(m), selected: settings.months === m }, `${m} μήνες`)));
  return h('div', {},
    h('div', { class: 'crisis-cat' }, h('span', { class: 'grow' }, 'Βάση υπολογισμού (μέσος όρος)'), months),
    h('div', { class: 'crisis-cat' }, h('span', { class: 'grow' }, 'Μειώσιμα στο «Σφίγγουμε»'), pct('tight')),
    h('div', { class: 'crisis-cat' }, h('span', { class: 'grow' }, 'Μειώσιμα στην «Επιβίωση»'), pct('survival')),
    h('p', { class: 'section-note' }, 'Τα περιττά μετράνε μόνο στο «Ζούμε όπως τώρα». Οι χαρακτηρισμοί αλλάζουν και από τη Διαχείριση λιστών.'));
}

/** Σχόλιο από το Claude με βάση τα νούμερα (δεν στέλνει ονόματα λογαριασμών, μόνο σύνολα και κατηγορίες) */
function commentBlock(calc, recent, sc, settings) {
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(COMMENT_KEY) || 'null'); } catch { /* ιδιωτική περιήγηση */ }
  const out = h('div', { class: 'crisis-comment' });
  const show = (c) => put(out, c ? [h('div', { class: 'muted small' }, `Σχόλιο ${dmy(c.at)}`), ...String(c.text).split(/\n{2,}/).map((p) => h('p', {}, p))] : null);
  show(saved);
  const btn = h('button', { class: 'btn btn-primary', onClick: async () => {
    btn.disabled = true; btn.textContent = 'Το Claude σκέφτεται…';
    const summary = buildSummary(calc, recent, sc, settings);
    const r = await guard(() => crisisApi.comment(summary));
    btn.disabled = false; btn.textContent = 'Νέο σχόλιο από το Claude';
    if (!r?.text) return;
    const c = { text: r.text, at: new Date().toISOString() };
    try { localStorage.setItem(COMMENT_KEY, JSON.stringify(c)); } catch { /* ok */ }
    logInfo('ui.crisis', 'Σχόλιο Claude', { chars: r.text.length });
    show(c);
  } }, saved ? 'Νέο σχόλιο από το Claude' : 'Σχόλιο από το Claude');
  return h('div', {}, h('div', { class: 'section-head' }, h('span', {}, 'Σχόλιο')), h('div', { class: 'actions' }, btn), out);
}

function buildSummary(calc, recent, sc, settings) {
  const cats = (t) => t.items.slice(0, 10).map((it) => ({ name: plain(it.cat?.name), monthly: Math.round(it.monthly) }));
  return {
    base_months: settings.months, chosen: sc.key, extra_fixed: settings.extra,
    reduce_pct: { tight: settings.tight, survival: settings.survival },
    scenarios: calc.scenarios.map((s) => ({ key: s.key, label: s.label, burn: Math.round(s.burn),
      months_liquid: Math.round(s.monthsLiquid * 10) / 10, months_total: Math.round(s.monthsTotal * 10) / 10 })),
    money: Object.fromEntries(ACC_TIERS.map(([k]) => [k, Math.round(calc.money[k].total)])),
    tiers: Object.fromEntries(TIERS.map(([k]) => [k, { monthly: Math.round(calc.tiers[k].total), last3: Math.round(recent.tiers[k].total), top: cats(calc.tiers[k]) }])),
  };
}
