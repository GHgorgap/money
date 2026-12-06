// =====================================================================
// crisis.js — Υπολογισμός «Βιωσιμότητας» (καθαρή λογική, χωρίς οθόνη· ελέγχεται στα tests).
//   Κατηγορίες: essential (δεν κόβεται) · reducible (μειώνεται κατά %) · optional (κόβεται) ·
//               excluded (σταματά με τα έσοδα / καλύπτεται αλλού). Χωρίς χαρακτηρισμό → όπως η κύρια· αλλιώς «μειώσιμο».
//   Λογαριασμοί: liquid (άμεσα) · second (δεύτερη γραμμή) · reserved (δεσμευμένα). Χωρίς χαρακτηρισμό → άμεσα.
//   Σενάρια: now = όλα · tight = απαραίτητα + tight% μειώσιμων · survival = απαραίτητα + survival% μειώσιμων.
//   Σε όλα προστίθεται το «extra» (σταθερά που δεν φαίνονται σε κατηγορία, π.χ. λειτουργικά Παλιόπυργου).
// =====================================================================

export const TIERS = [
  ['essential', 'Απαραίτητα', 'Δεν κόβονται'],
  ['reducible', 'Μειώσιμα', 'Κόβονται εν μέρει'],
  ['optional', 'Περιττά', 'Κόβονται εντελώς'],
  ['excluded', 'Εκτός υπολογισμού', 'Σταματούν με τα έσοδα ή καλύπτονται αλλού'],
];
export const ACC_TIERS = [
  ['liquid', 'Άμεσα διαθέσιμα'],
  ['second', 'Δεύτερη γραμμή'],
  ['reserved', 'Δεσμευμένα'],
];
export const SCENARIOS = [
  ['now', 'Ζούμε όπως τώρα'],
  ['tight', 'Σφίγγουμε'],
  ['survival', 'Επιβίωση'],
];
export const DEFAULTS = { months: 12, tight: 50, survival: 20, extra: 0, scenario: 'tight' };

/** Επίπεδο κατηγορίας: δικό της → της κύριας → «μειώσιμο» */
export function tierOf(cat, byId) {
  if (!cat) return 'reducible';
  if (cat.crisis) return cat.crisis;
  const p = cat.parent_id ? byId.get(cat.parent_id) : null;
  return p?.crisis || 'reducible';
}

/**
 * @param spend   [{category_id, monthly}]  μέσο μηνιαίο έξοδο ανά κατηγορία
 * @param cats    όλες οι κατηγορίες (id, name, parent_id, crisis)
 * @param accounts όλοι οι λογαριασμοί (id, name, include_in_totals, crisis)
 * @param balanceOf (id) → υπόλοιπο
 * @param settings {tight, survival, extra}
 */
export function computeCrisis({ spend, cats, accounts, balanceOf, settings }) {
  const s = { ...DEFAULTS, ...settings };
  const byId = new Map(cats.map((c) => [c.id, c]));
  const tiers = Object.fromEntries(TIERS.map(([k]) => [k, { total: 0, items: [] }]));
  for (const x of spend) {
    const m = Number(x.monthly) || 0;
    if (!m) continue;
    const cat = byId.get(x.category_id);
    const t = tierOf(cat, byId);
    tiers[t].total += m;
    tiers[t].items.push({ cat, monthly: m, own: !!cat?.crisis });
  }
  for (const t of Object.values(tiers)) { t.items.sort((a, b) => b.monthly - a.monthly); t.total = round2(t.total); }

  const money = Object.fromEntries(ACC_TIERS.map(([k]) => [k, { total: 0, items: [] }]));
  for (const a of accounts) {
    if (!a.include_in_totals) continue;
    const b = Number(balanceOf(a.id)) || 0;
    if (!b) continue;
    const k = a.crisis || 'liquid';
    money[k].total += b;
    money[k].items.push({ acc: a, balance: b });
  }
  for (const m of Object.values(money)) { m.items.sort((a, b) => b.balance - a.balance); m.total = round2(m.total); }

  const E = tiers.essential.total, R = tiers.reducible.total, O = tiers.optional.total, X = Number(s.extra) || 0;
  const burn = {
    now: E + R + O + X,
    tight: E + R * s.tight / 100 + X,
    survival: E + R * s.survival / 100 + X,
  };
  const L = Math.max(money.liquid.total, 0), S = Math.max(money.second.total, 0);
  const scenarios = SCENARIOS.map(([key, label]) => {
    const b = round2(burn[key]);
    return { key, label, burn: b, monthsLiquid: b > 0 ? L / b : Infinity, monthsTotal: b > 0 ? (L + S) / b : Infinity };
  });
  return { tiers, money, scenarios, liquid: L, second: S, settings: s };
}

/** Ημερομηνία «σήμερα + μήνες» (με κλάσμα μήνα ≈ 30,44 ημέρες) */
export function addMonths(months, from = new Date()) {
  const whole = Math.floor(months);
  const d = new Date(from);
  d.setMonth(d.getMonth() + whole);
  d.setDate(d.getDate() + Math.round((months - whole) * 30.44));
  return d;
}

const round2 = (n) => Math.round(n * 100) / 100;
