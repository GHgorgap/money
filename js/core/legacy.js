// =====================================================================
// legacy.js — Μετατροπή του Excel export του Money Manager (Realbyte)
// σε δεδομένα για τις money.legacy_* συναρτήσεις της βάσης.
//
// Καθαρή λογική (χωρίς DOM/δίκτυο) ώστε να ελέγχεται και με node.
// Ίδιοι κανόνες με το scripts/convert_legacy.py (που δοκιμάστηκε στα πραγματικά δεδομένα).
// =====================================================================

// Ομάδες λογαριασμών με τη σειρά εμφάνισης
export const GROUPS = ['Cash', 'Savings', 'Top-Up/Prepaid', 'Accounts', 'Investments'];

// Οι γνωστοί λογαριασμοί (ομάδα, κρυφός, aliases λογιστηρίου) και οι προϋπολογισμοί ΔΕΝ
// βρίσκονται στον κώδικα (το repo είναι δημόσιο): έρχονται από τη βάση,
// money.user_settings.import_config = { accounts: [[όνομα, ομάδα, κρυφός, [aliases]], …], budgets: [{category, amount}] }
// Λογαριασμός που δεν υπάρχει εκεί μπαίνει στην ομάδα «Accounts» (ορατός).

const KIND = { 'Exp.': 'expense', 'Income': 'income' };
const HIDE_UNUSED_MONTHS = 12;  // κατηγορίες χωρίς χρήση τους τελευταίους 12 μήνες → κρυφές

const clean = (v) => (v === null || v === undefined || String(v).trim() === '' ? null : String(v).trim());
const cents = (n) => Math.round(Number(n) * 100);           // υπολογισμοί σε λεπτά: χωρίς λάθη δεκαδικών
const pad = (n) => String(n).padStart(2, '0');

/** Excel ημερομηνία (Date ή αριθμός) → 'YYYY-MM-DDTHH:MM:SS' (τοπική ώρα όπως στο export) */
export function toLocalIso(v) {
  let d = v;
  if (typeof v === 'number') d = new Date(Math.round((v - 25569) * 86400000)); // σειριακός αριθμός Excel (UTC)
  if (!(d instanceof Date) || isNaN(d)) throw new Error(`Μη έγκυρη ημερομηνία: ${v}`);
  const u = typeof v === 'number';  // ο σειριακός είναι «ρολόι τοίχου» σε UTC
  const get = (f) => (u ? d[`getUTC${f}`]() : d[`get${f}`]());
  return `${get('FullYear')}-${pad(get('Month') + 1)}-${pad(get('Date'))}T${pad(get('Hours'))}:${pad(get('Minutes'))}:${pad(get('Seconds'))}`;
}

/**
 * rows: πίνακας γραμμών (header:1) από το φύλλο, με την επικεφαλίδα στη θέση 0.
 * Επιστρέφει { accounts, categories, budgets, rows, expected, stats }.
 */
export function convertExport(rows, config = {}) {
  const KNOWN_ACCOUNTS = config.accounts || [];
  const DEFAULT_BUDGETS = config.budgets || [];
  const header = rows[0].map((h) => String(h).trim());
  const col = (name) => {
    const i = header.indexOf(name);
    if (i < 0) throw new Error(`Λείπει η στήλη «${name}» — είναι σίγουρα export του Money Manager;`);
    return i;
  };
  const C = { when: col('Period'), acc: 1, cat: col('Category'), sub: col('Subcategory'), note: col('Note'),
              amt: col('EUR'), kind: col('Income/Expense'), desc: col('Description'), cur: col('Currency') };

  const out = [];
  const pendOut = new Map(); const pendIn = new Map();
  const key = (...p) => p.join('\u0001');

  for (const r of rows.slice(1)) {
    if (!r || r.length === 0 || r[C.when] == null) continue;
    if (r[C.cur] && r[C.cur] !== 'EUR') throw new Error(`Νόμισμα ${r[C.cur]} δεν υποστηρίζεται`);
    const t = toLocalIso(r[C.when]);
    const acc = clean(r[C.acc]);
    const amt = cents(r[C.amt]);
    const kind = r[C.kind];
    if (KIND[kind]) {
      out.push({ t, k: KIND[kind], a: acc, to: null, c: clean(r[C.cat]), s: clean(r[C.sub]),
                 amt, n: clean(r[C.note]), d: clean(r[C.desc]) });
    } else if (kind === 'Transfer-Out') {          // Accounts = από, Category = προς
      const k = key(t, amt, acc, clean(r[C.cat]));
      (pendOut.get(k) || pendOut.set(k, []).get(k)).push(r);
    } else if (kind === 'Transfer-In') {           // Accounts = προς, Category = από
      const k = key(t, amt, clean(r[C.cat]), acc);
      pendIn.set(k, (pendIn.get(k) || 0) + 1);
    } else {
      throw new Error(`Άγνωστο είδος κίνησης «${kind}»`);
    }
  }

  // Ζευγάρωμα μεταφορών
  for (const [k, outs] of pendOut) {
    const ins = pendIn.get(k) || 0;
    if (ins !== outs.length) throw new Error(`Ασύζευκτη μεταφορά (${k.split('\u0001').join(' / ')})`);
    pendIn.delete(k);
    const [t, amt, src, dst] = k.split('\u0001');
    for (const o of outs) out.push({ t, k: 'transfer', a: src, to: dst, c: null, s: null, amt: Number(amt),
                                     n: clean(o[C.note]), d: clean(o[C.desc]) });
  }
  if (pendIn.size) throw new Error('Υπάρχουν Transfer-In χωρίς ζεύγος');
  out.sort((x, y) => (x.t < y.t ? -1 : x.t > y.t ? 1 : 0));

  // Λογαριασμοί: γνωστοί + όποιοι νέοι εμφανίζονται στο export
  const used = new Set(out.flatMap((r) => [r.a, r.to]).filter(Boolean));
  const known = new Map(KNOWN_ACCOUNTS.map((a, i) => [a[0], { grp: a[1], hidden: a[2], aliases: a[3], sort: i + 1 }]));
  const accounts = [];
  for (const [name, a] of known) accounts.push({ name, grp: a.grp, grp_sort: GROUPS.indexOf(a.grp) + 1, sort: a.sort, hidden: a.hidden, aliases: a.aliases });
  let extra = KNOWN_ACCOUNTS.length;
  for (const name of used) if (!known.has(name)) accounts.push({ name, grp: 'Accounts', grp_sort: 4, sort: ++extra, hidden: false, aliases: [] });

  // Κατηγορίες: σειρά = συχνότητα, κρυφές όσες δεν χρησιμοποιήθηκαν πρόσφατα
  const last = out.length ? out[out.length - 1].t : '';
  const cutoff = last ? `${Number(last.slice(0, 4)) - Math.floor(HIDE_UNUSED_MONTHS / 12)}${last.slice(4)}` : '';
  const stat = new Map();
  for (const r of out) {
    if (r.k === 'transfer') continue;
    for (const [name, parent] of [[r.c, null], ...(r.s ? [[r.s, r.c]] : [])]) {
      const k = key(r.k, parent ?? '', name);
      const s = stat.get(k) || { kind: r.k, name, parent, n: 0, lastT: '' };
      s.n += 1; if (r.t > s.lastT) s.lastT = r.t;
      stat.set(k, s);
    }
  }
  const categories = [...stat.values()]
    .sort((a, b) => b.n - a.n)
    .map((s, i) => ({ kind: s.kind, name: s.name, parent: s.parent, sort: i + 1, hidden: s.lastT < cutoff }));

  // Αναμενόμενα υπόλοιπα (σε ευρώ) — υπολογισμένα από το ίδιο το export
  const bal = new Map();
  const add = (a, v) => bal.set(a, (bal.get(a) || 0) + v);
  for (const r of out) {
    if (r.k === 'income') add(r.a, r.amt);
    else if (r.k === 'expense') add(r.a, -r.amt);
    else { add(r.a, -r.amt); add(r.to, r.amt); }
  }
  const expected = Object.fromEntries([...bal].map(([a, v]) => [a, v / 100]));

  const rowsOut = out.map((r) => ({ ...r, amt: r.amt / 100 }));
  const counts = rowsOut.reduce((m, r) => ((m[r.k] = (m[r.k] || 0) + 1), m), {});
  const total = [...bal.values()].reduce((s, v) => s + v, 0) / 100;
  return { accounts, categories, budgets: DEFAULT_BUDGETS, rows: rowsOut, expected,
           stats: { source_rows: rows.length - 1, transactions: rowsOut.length, ...counts, total,
                    from: rowsOut[0]?.t, to: last, new_accounts: accounts.filter((a) => !known.has(a.name)).map((a) => a.name) } };
}
