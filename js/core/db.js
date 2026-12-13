// =====================================================================
// db.js — ΤΟ μοναδικό σημείο επικοινωνίας με τη βάση.
// Οι οθόνες δεν μιλάνε ποτέ απευθείας με το Supabase: καλούν συναρτήσεις από εδώ.
//
// Χωρίς internet:
//   * διαβάσματα → από τοπική cache (τελευταία γνωστή κατάσταση)
//   * εγγραφές   → μπαίνουν σε «outbox» και στέλνονται μόλις βρεθεί σύνδεση
// =====================================================================
import { CONFIG } from '../config.js';
import { logError, logInfo, logWarn, setRemoteSink } from './log.js';
import { monthRange } from './format.js';

const sb = window.supabase.createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_KEY, {
  db: { schema: CONFIG.DB_SCHEMA },
  auth: { persistSession: true, autoRefreshToken: true },
});

// ---------------------------------------------------------------------
// Βοηθητικά
// ---------------------------------------------------------------------
/** Ενιαίος χειρισμός σφαλμάτων: log + ελληνικό μήνυμα προς τον χρήστη */
// Κλήσεις πιο αργές από αυτό γράφονται στα logs (για να βλέπουμε από πού έρχεται η καθυστέρηση)
const SLOW_MS = 800;
async function run(source, promise) {
  const t0 = performance.now();
  const { data, error } = await promise;
  const ms = Math.round(performance.now() - t0);
  if (ms >= SLOW_MS) logWarn('db.slow', 'Αργή κλήση', { source, ms, rows: Array.isArray(data) ? data.length : undefined });
  if (error) {
    logError(source, error);
    const e = new Error(friendly(error));
    e.cause = error;
    throw e;
  }
  return data;
}

function friendly(error) {
  const m = error?.message || '';
  if (/Failed to fetch|NetworkError|Load failed/i.test(m)) return 'Δεν υπάρχει σύνδεση με τον server';
  if (error?.code === '42501') return 'Δεν έχεις πρόσβαση (δεν είσαι μέλος ή έληξε η σύνδεση)';
  if (error?.code === '23503') return 'Χρησιμοποιείται σε κινήσεις ή άλλες εγγραφές, οπότε δεν μπορεί να σβηστεί. Κάντε το απόκρυψη.';
  if (error?.code === '23505') return 'Υπάρχει ήδη με αυτό το όνομα';
  if (error?.code === '23514' && /name_check/.test(m)) return 'Το όνομα δεν μπορεί να είναι κενό';
  if (error?.code === 'PGRST106' || /schema must be one of/i.test(m)) return 'Το σχήμα «money» δεν είναι ενεργό στο Data API του Supabase';
  return m || 'Άγνωστο σφάλμα';
}

// ---------------------------------------------------------------------
// Αντίγραφα για χρήση χωρίς σύνδεση (localStorage, ~5 MB στο Safari).
//   Κρατάμε μόνο λίγα και πρόσφατα: τους τελευταίους MAX_MONTHS μήνες που ανοίχτηκαν + λίστες/αναφορές.
//   Διαγράμματα στατιστικών (ser.*) δεν αποθηκεύονται. Αν γεμίσει ο χώρος: σβήνονται τα παλιότερα και ξαναδοκιμάζει.
// ---------------------------------------------------------------------
const CACHE_PREFIX = 'money.cache.';
const CACHE_IDX = 'money.cache.__idx';     // { key: τελευταία χρήση (ms) }
const MAX_MONTHS = 6;
const NO_CACHE = /^ser\./;
let cacheWarned = false;
let cacheTick = 0;   // αύξων για σωστή σειρά «πιο πρόσφατο» όταν γράφονται πολλά στο ίδιο ms
const cacheNow = () => Date.now() * 1000 + (cacheTick++ % 1000);

const cacheIdx = {
  read() { try { return JSON.parse(localStorage.getItem(CACHE_IDX) || '{}'); } catch { return {}; } },
  write(idx) { try { localStorage.setItem(CACHE_IDX, JSON.stringify(idx)); } catch { /* μικρό, αγνοούμε */ } },
};
function cacheEvict(idx, keepKey, all = false) {
  // σβήνει μήνες πέρα από τους MAX_MONTHS πιο πρόσφατους· με all=true και τα υπόλοιπα παλιότερα (εκτός από keepKey)
  const byAge = Object.entries(idx).sort((a, b) => b[1] - a[1]).map(([k]) => k);
  const months = byAge.filter((k) => k.startsWith('month.'));
  const drop = new Set(months.slice(MAX_MONTHS));
  if (all) byAge.slice(Math.ceil(byAge.length / 2)).forEach((k) => drop.add(k));
  drop.delete(keepKey);
  for (const k of drop) { try { localStorage.removeItem(CACHE_PREFIX + k); } catch { /* ok */ } delete idx[k]; }
  return drop.size;
}
/** Μία φορά ανά εκκίνηση: σβήνει διαγράμματα και ό,τι αντίγραφο δεν είναι στο ευρετήριο (από παλιές εκδόσεις) */
export function cacheCleanup() {
  let removed = 0;
  try {
    const idx = cacheIdx.read();
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const full = localStorage.key(i);
      if (!full || !full.startsWith(CACHE_PREFIX) || full === CACHE_IDX) continue;
      const k = full.slice(CACHE_PREFIX.length);
      if (NO_CACHE.test(k) || !(k in idx)) { localStorage.removeItem(full); removed++; }
    }
    removed += cacheEvict(idx);
    cacheIdx.write(idx);
  } catch (e) { logWarn('db.cache', 'Καθάρισμα αντιγράφων', { error: e.message }); return; }
  if (removed) logInfo('db.cache', 'Καθάρισμα αντιγράφων', { removed });
}

const cache = {
  get(key) { try { return JSON.parse(localStorage.getItem(CACHE_PREFIX + key)); } catch { return null; } },
  set(key, value) {
    if (NO_CACHE.test(key)) return;
    const idx = cacheIdx.read();
    idx[key] = cacheNow();
    const text = JSON.stringify(value);
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        localStorage.setItem(CACHE_PREFIX + key, text);
        cacheEvict(idx, key);
        cacheIdx.write(idx);
        return;
      } catch {
        cacheEvict(idx, key, true);   // γεμάτο: σβήσε τα μισά παλιότερα και ξαναδοκίμασε μία φορά
      }
    }
    delete idx[key]; cacheIdx.write(idx);
    if (!cacheWarned) { cacheWarned = true; logWarn('db.cache', 'Αποτυχία cache', { key, kb: Math.round(text.length / 1024) }); }
  },
};

/** Διάβασμα με cache: online → φέρνει και αποθηκεύει, offline/σφάλμα δικτύου → από cache */
async function cached(key, source, fetcher) {
  if (!navigator.onLine) {
    const c = cache.get(key);
    if (c) return { data: c, offline: true };
  }
  try {
    const data = await fetcher();
    cache.set(key, data);
    return { data, offline: false };
  } catch (e) {
    const c = cache.get(key);
    if (c && /σύνδεση/.test(e.message)) return { data: c, offline: true };
    throw e;
  }
}

// ---------------------------------------------------------------------
// Σύνδεση (login)
// ---------------------------------------------------------------------
export const auth = {
  async session() { return (await sb.auth.getSession()).data.session; },
  async signIn(email, password) {
    const data = await run('db.auth.signIn', sb.auth.signInWithPassword({ email, password }));
    logInfo('db.auth', 'Σύνδεση', { email });
    return data;
  },
  async signOut() { await sb.auth.signOut(); },
  onChange(cb) { sb.auth.onAuthStateChange((_e, session) => cb(session)); },
  async isMember() { return run('db.auth.isMember', sb.rpc('is_member')); },
};

// Τα logs της εφαρμογής γράφονται στη βάση (μόνο όταν υπάρχει login)
setRemoteSink(async (entry) => {
  if (!(await auth.session())) throw new Error('χωρίς login');
  const { at, ...row } = entry;
  const { error } = await sb.from('app_logs').insert({ ...row, context: { ...row.context, at } });
  if (error) throw error;
});

// ---------------------------------------------------------------------
// Λογαριασμοί, κατηγορίες (σπάνια αλλάζουν → cache)
// ---------------------------------------------------------------------
export const refs = {
  async load() {
    return cached('refs', 'db.refs', async () => {
      const [groups, accounts, categories, balances] = await Promise.all([
        run('db.refs.groups', sb.from('account_groups').select('id,name,sort_order').order('sort_order')),
        run('db.refs.accounts', sb.from('accounts').select('id,name,group_id,sort_order,is_hidden,include_in_totals,auto_import,sheet_tab,crisis').order('sort_order')),
        run('db.refs.categories', sb.from('categories').select('id,kind,name,parent_id,sort_order,is_hidden,crisis').order('sort_order')),
        run('db.refs.balances', sb.from('v_account_balances').select('account_id,balance')),
      ]);
      return { groups, accounts, categories, balances };
    });
  },
  // Διαχείριση λιστών (ομάδες, λογαριασμοί, κατηγορίες). Η βάση εμποδίζει διαγραφή όταν υπάρχουν κινήσεις.
  async create(table, row) {
    const data = await run(`db.refs.create.${table}`, sb.from(table).insert(row).select('id').single());
    logInfo('db.refs', 'Νέα εγγραφή', { table, id: data.id, name: row.name });
    return data;
  },
  async update(table, id, patch) {
    await run(`db.refs.update.${table}`, sb.from(table).update(patch).eq('id', id));
    logInfo('db.refs', 'Αλλαγή', { table, id, fields: Object.keys(patch) });
  },
  async remove(table, id) {
    await run(`db.refs.remove.${table}`, sb.from(table).delete().eq('id', id));
    logInfo('db.refs', 'Διαγραφή', { table, id });
  },
  async setHidden(table, id, hidden) {
    await run(`db.refs.hide.${table}`, sb.from(table).update({ is_hidden: hidden }).eq('id', id));
    logInfo('db.refs', hidden ? 'Απόκρυψη' : 'Εμφάνιση', { table, id });
  },
};

// ---------------------------------------------------------------------
// Κινήσεις
// ---------------------------------------------------------------------
// Κινήσεις + (για τις αυτόματες εισαγωγές) η αρχική γραμμή του λογιστηρίου
const TXN_COLS = 'id,kind,occurred_at,account_id,to_account_id,category_id,amount,note,source,import_item_id,'
  + 'origin:import_items!transactions_import_item_id_fkey(payee,details,signed_amount)';

export const txns = {
  /** Κινήσεις ενός μήνα (ώρα Ελλάδας), νεότερες πρώτες */
  async month(y, m) {
    const [from, to] = monthRange(y, m);
    return txns.range(from, to, `month.${y}.${m}`);
  },

  /** Κινήσεις διαστήματος [from, to) (ISO), νεότερες πρώτες· cache για offline */
  async range(from, to, key = `range.${from}.${to}`) {
    // Ο server δίνει έως 1000 γραμμές ανά αίτημα (π.χ. ένα έτος έχει ~2000) → σελίδες των 1000
    return cached(key, 'db.txns.range', async () => {
      const PAGE = 1000, all = [];
      for (let off = 0; off < 20000; off += PAGE) {
        const rows = await run('db.txns.range', sb.from('transactions').select(TXN_COLS)
          .is('deleted_at', null).gte('occurred_at', from).lt('occurred_at', to)
          .order('occurred_at', { ascending: false }).order('id').range(off, off + PAGE - 1));
        all.push(...rows);
        if (rows.length < PAGE) break;
      }
      return all;
    });
  },

  async get(id) {
    return run('db.txns.get', sb.from('transactions').select(TXN_COLS).eq('id', id).single());
  },

  /** Αναζήτηση σε όλα τα χρόνια (σημείωση) */
  async search(text) {
    return run('db.txns.search', sb.rpc('report_transactions', { p_filters: { text } }).limit(300));
  },

  /** Νέα κίνηση μέσω της κοινής create_transaction. Offline → outbox. */
  async create(t) {
    const args = {
      p_kind: t.kind, p_amount: t.amount, p_account_id: t.account_id,
      p_category_id: t.kind === 'transfer' ? null : t.category_id,
      p_to_account_id: t.kind === 'transfer' ? t.to_account_id : null,
      p_occurred_at: t.occurred_at, p_note: t.note || null, p_source: t.source || 'manual',
    };
    if (!navigator.onLine) return outbox.add('rpc', 'create_transaction', args);
    return run('db.txns.create', sb.rpc('create_transaction', args));
  },

  async update(id, t) {
    const patch = {
      kind: t.kind, amount: t.amount, account_id: t.account_id, occurred_at: t.occurred_at, note: t.note || null,
      category_id: t.kind === 'transfer' ? null : t.category_id,
      to_account_id: t.kind === 'transfer' ? t.to_account_id : null,
    };
    if (!navigator.onLine) return outbox.add('update', 'transactions', { id, patch });
    await run('db.txns.update', sb.from('transactions').update(patch).eq('id', id));
    logInfo('db.txns', 'Αλλαγή κίνησης', { id });
  },

  async remove(id) {
    if (!navigator.onLine) return outbox.add('rpc', 'delete_transaction', { p_id: id });
    return run('db.txns.remove', sb.rpc('delete_transaction', { p_id: id }));
  },
  async restore(id) { return run('db.txns.restore', sb.rpc('restore_transaction', { p_id: id })); },
  /** Διαγραμμένες κινήσεις (κρυφές, όχι σβησμένες), οι πιο πρόσφατα διαγραμμένες πρώτες */
  async deleted() {
    const PAGE = 1000, all = [];
    for (let off = 0; off < 20000; off += PAGE) {
      const rows = await run('db.txns.deleted', sb.from('transactions').select(`${TXN_COLS},deleted_at`)
        .not('deleted_at', 'is', null).order('deleted_at', { ascending: false }).order('id').range(off, off + PAGE - 1));
      all.push(...rows);
      if (rows.length < PAGE) break;
    }
    return all;
  },
};

// ---------------------------------------------------------------------
// Outbox: εγγραφές που έγιναν χωρίς internet. Στέλνονται με τη σειρά.
// ---------------------------------------------------------------------
export const outbox = {
  list() { return cache.get('outbox') || []; },
  add(op, target, args) {
    const list = this.list();
    list.push({ id: crypto.randomUUID(), op, target, args, at: new Date().toISOString() });
    cache.set('outbox', list);
    logInfo('db.outbox', 'Αποθηκεύτηκε offline', { op, target });
    return { queued: true };
  },
  async flush() {
    let list = this.list();
    if (!list.length || !navigator.onLine || !(await auth.session())) return 0;
    let sent = 0;
    for (const item of list) {
      try {
        if (item.op === 'rpc') await run(`db.outbox.${item.target}`, sb.rpc(item.target, item.args));
        else if (item.op === 'update') await run('db.outbox.update', sb.from(item.target).update(item.args.patch).eq('id', item.args.id));
        sent += 1;
        list = list.filter((x) => x.id !== item.id);
        cache.set('outbox', list);
      } catch (e) {
        // Σφάλμα δικτύου → σταματάμε και ξαναδοκιμάζουμε αργότερα. Σφάλμα δεδομένων → κρατιέται για έλεγχο.
        logError('db.outbox.flush', e, { item });
        break;
      }
    }
    if (sent) logInfo('db.outbox', 'Στάλθηκαν offline κινήσεις', { sent });
    return sent;
  },
};
window.addEventListener('online', () => outbox.flush());

// ---------------------------------------------------------------------
// Μεταφορά ιστορικού από Money Manager
// ---------------------------------------------------------------------
export const legacy = {
  /** Ρυθμίσεις μεταφοράς του χρήστη (λογαριασμοί/ομάδες/aliases/budgets) από τη βάση */
  async config() {
    const rows = await run('db.legacy.config', sb.from('user_settings').select('import_config').limit(1));
    return rows[0]?.import_config || {};
  },
  async run(payload, onProgress) {
    const total = payload.rows.length;
    logInfo('db.legacy', 'Έναρξη μεταφοράς', payload.stats);
    onProgress?.(0, total, 'Λογαριασμοί και κατηγορίες…');
    await run('db.legacy.setup', sb.rpc('legacy_setup', { p: { accounts: payload.accounts, categories: payload.categories, budgets: payload.budgets } }));
    let done = 0;
    for (let i = 0; i < total; i += CONFIG.LEGACY_CHUNK) {
      done += await run('db.legacy.rows', sb.rpc('legacy_rows', { p_rows: payload.rows.slice(i, i + CONFIG.LEGACY_CHUNK) }));
      onProgress?.(done, total, 'Κινήσεις…');
    }
    onProgress?.(done, total, 'Έλεγχος υπολοίπων…');
    const verify = await run('db.legacy.verify', sb.rpc('legacy_verify', { p_expected: payload.expected }));
    (verify.ok ? logInfo : logWarn)('db.legacy', 'Τέλος μεταφοράς', verify);
    return verify;
  },
  async reset() { return run('db.legacy.reset', sb.rpc('legacy_reset')); },
};

// ---------------------------------------------------------------------
// Εισαγωγές λογιστηρίου: banner, εκκρεμότητες, απαντήσεις
// ---------------------------------------------------------------------
export const imports = {
  /** { new_count, pending } για το banner */
  async status() {
    if (!navigator.onLine) return { new_count: 0, pending: 0 };
    return run('db.imports.status', sb.rpc('import_status'));
  },
  async pending() {
    return run('db.imports.pending', sb.from('import_items')
      .select('id,line_no,bank_label,payee,details,signed_amount,occurred_on,account_id,category_id,final_amount,question,duplicate_of_txn_id,sheet_missing,created_txn_id,transfer,batch:import_batches!inner(status)')
      .eq('decision', 'pending').eq('batch.status', 'draft').order('occurred_on'));
  },
  /** Νέες αυτόματες εγγραφές (από τη στιγμή που τις είδες τελευταία φορά) */
  async recent(sinceIso) {
    return run('db.imports.recent', sb.from('transactions').select(TXN_COLS)
      .eq('source', 'import').is('deleted_at', null).gt('created_at', sinceIso).order('occurred_at', { ascending: false }));
  },
  async seenAt() {
    const rows = await run('db.imports.seenAt', sb.from('user_settings').select('import_seen_at').limit(1));
    return rows[0]?.import_seen_at || new Date().toISOString();
  },
  /** action: 'create' (Καταχώρηση/Νέα) | 'skip' (Παράλειψη) | 'same' (Ίδια με υπάρχουσα κίνηση) */
  async resolve(itemId, action, categoryId = null, amount = null) {
    return run('db.imports.resolve', sb.rpc('import_resolve',
      { p_item_id: itemId, p_action: action, p_category_id: categoryId, p_amount: amount, p_learn: true }));
  },
  async markSeen() { return run('db.imports.markSeen', sb.rpc('import_mark_seen')); },
  /** Μεταφορά: accountId = ο άλλος λογαριασμός· null = «Δεν είναι μεταφορά» */
  async resolveTransfer(itemId, accountId) {
    return run('db.imports.resolveTransfer', sb.rpc('import_resolve_transfer', { p_item_id: itemId, p_account_id: accountId }));
  },
  /** Γραμμή που έσβησε το λογιστήριο: 'keep' (Κράτα) | 'delete' (Σβήσε την κίνηση) */
  async resolveMissing(itemId, action) {
    return run('db.imports.resolveMissing', sb.rpc('import_resolve_missing', { p_item_id: itemId, p_action: action }));
  },
};

// ---------------------------------------------------------------------
// Push ειδοποιήσεις (Edge Function money-push + πίνακας push_subscriptions)
// ---------------------------------------------------------------------
async function fn(name, body) {
  const { data, error } = await sb.functions.invoke(name, { body });
  if (error) { logError('db.fn', `Σφάλμα ${name}`, { error: error.message }); throw new Error('Δεν απάντησε ο server. Δοκίμασε ξανά.'); }
  if (data?.error) throw new Error(data.error);
  return data;
}
/** Backup στο Google Drive (Edge Function money-backup· κατάσταση από τη βάση, χωρίς το token) */
export const backupApi = {
  async status() { return run('db.backup.status', sb.rpc('backup_status')); },
  async authUrl() { return fn('money-backup', { action: 'auth_url' }); },
  async run() { return fn('money-backup', { action: 'run' }); },
  async disconnect() { return fn('money-backup', { action: 'disconnect' }); },
};
/** Φωνή/κείμενο → προτεινόμενες κινήσεις (Edge Function money-voice· δεν αποθηκεύει) */
export const voiceApi = {
  async parse(text, ctx = {}) { return fn('money-voice', { text, account_id: ctx.account_id || null, category_id: ctx.category_id || null, default_date: ctx.date || null }); },
};
/** Σύγκριση υπολοίπων λογαριασμού με το Excel του λογιστηρίου για [from, to) ('YYYY-MM-DD') */
/** Ονόματα λογαριασμών του λογιστηρίου: νέα (ερώτηση αντιστοίχισης) και δηλωμένα (aliases) */
export const sheetLabels = {
  async pending() {
    return run('db.labels.pending', sb.from('sheet_labels').select('label,n_rows,last_day,suggested_tab,first_seen_at')
      .eq('status', 'pending').order('first_seen_at'));
  },
  /** action: 'map' (accountId) | 'new' (name, groupId) | 'ignore' */
  async resolve(label, action, { accountId = null, name = null, groupId = null } = {}) {
    const r = await run('db.labels.resolve', sb.rpc('sheet_label_resolve',
      { p_label: label, p_action: action, p_account_id: accountId, p_name: name, p_group_id: groupId }));
    logInfo('db.labels', 'Απάντηση νέου ονόματος λογιστηρίου', { label, action, account: r?.account_id ?? null });
    return r;
  },
  /** Συγχρονισμός τώρα (μόνο για τον χρήστη) — επιστρέφει το αποτέλεσμα του sheet_sync */
  async syncNow() {
    const r = await fn('money-sheet', { action: 'sync_me' });
    const res = r?.results?.[0] ?? null;
    logInfo('db.labels', 'Συγχρονισμός τώρα', { created: res?.created, pending: res?.pending });
    return res;
  },
  async aliases(accountId) {
    return run('db.aliases.list', sb.from('account_aliases').select('id,alias').eq('account_id', accountId).order('created_at'));
  },
  async addAlias(accountId, alias) {
    await run('db.aliases.add', sb.from('account_aliases').insert({ account_id: accountId, alias }));
    logInfo('db.aliases', 'Νέο όνομα λογιστηρίου', { accountId, alias });
  },
  async removeAlias(id) {
    await run('db.aliases.remove', sb.from('account_aliases').delete().eq('id', id));
    logInfo('db.aliases', 'Αφαίρεση ονόματος λογιστηρίου', { id });
  },
};

/** Τελευταίο υπόλοιπο λογιστηρίου ανά λογαριασμό (νυχτερινή ανάγνωση) + υπόλοιπο εφαρμογής εκείνη τη στιγμή */
export const sheetBalancesApi = {
  async latest() { return run('db.sheet_balances', sb.rpc('sheet_balances')); },
};

/** Βιωσιμότητα: μέσα μηνιαία έξοδα ανά κατηγορία, ρυθμίσεις οθόνης, σχόλιο Claude */
export const crisisApi = {
  async spend(months) { return run('db.crisis.spend', sb.rpc('crisis_spend', { p_months: months })); },
  async settings() {
    const rows = await run('db.crisis.settings', sb.from('user_settings').select('crisis').limit(1));
    return rows[0]?.crisis || {};
  },
  async saveSettings(crisis) {
    const uid = (await sb.auth.getSession()).data.session?.user?.id;
    await run('db.crisis.save', sb.from('user_settings').update({ crisis }).eq('owner_id', uid));
    logInfo('db.crisis', 'Ρυθμίσεις βιωσιμότητας', crisis);
  },
  async comment(summary) { return fn('money-insight', { summary }); },
};

/** Προτάσεις σημειώσεων (συχνές σημειώσεις + συνηθισμένη κατηγορία). Μία κλήση ανά είδος, κρατιέται 10' στη μνήμη. */
const noteMem = new Map();
const noteSearchMem = new Map();
export const notesApi = {
  async suggestions(kind) {
    const m = noteMem.get(kind);
    if (m && Date.now() - m.at < 600_000) return m.list;
    const list = await run('db.notes.suggestions', sb.rpc('note_suggestions', { p_kind: kind, p_limit: 600 }));
    noteMem.set(kind, { at: Date.now(), list });
    return list;
  },
  /** Ψάξιμο σε ΟΛΕΣ τις σημειώσεις στον server (ίδιοι κανόνες ταιριάσματος με την εφαρμογή) */
  async search(kind, q) {
    const key = `${kind}|${q}`, m = noteSearchMem.get(key);
    if (m && Date.now() - m.at < 600_000) return m.list;
    const list = await run('db.notes.search', sb.rpc('note_search', { p_kind: kind, p_q: q, p_limit: 40 }));
    noteSearchMem.set(key, { at: Date.now(), list });
    if (noteSearchMem.size > 200) noteSearchMem.delete(noteSearchMem.keys().next().value);
    return list;
  },
  forget() { noteMem.clear(); noteSearchMem.clear(); },
};

export const compareApi = {
  async account(accountId, from, to) { return fn('money-sheet', { action: 'compare', account_id: accountId, from, to }); },
};
export const pushApi = {
  async publicKey() { return (await fn('money-push', { action: 'key' })).publicKey; },
  /** Αποθήκευση συσκευής (ίδιο endpoint → ενημέρωση) */
  async save(sub, device) {
    const j = sub.toJSON();
    return run('db.push.save', sb.from('push_subscriptions').upsert(
      { endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth, device }, { onConflict: 'endpoint' }));
  },
  async remove(endpoint) { return run('db.push.remove', sb.from('push_subscriptions').delete().eq('endpoint', endpoint)); },
  async devices() { return run('db.push.devices', sb.from('push_subscriptions').select('id,device,created_at,last_ok_at').order('created_at')); },
  async test() { return fn('money-push', { action: 'test' }); },
};

// ---------------------------------------------------------------------
// Στατιστικά (μέσω των κοινών συναρτήσεων της βάσης)
// ---------------------------------------------------------------------
export const stats = {
  async categoryTotals(from, to, kind, parent = null) {
    const { data } = await cached(`cat.${from}.${to}.${kind}.${parent}`, 'db.stats', () =>
      run('db.stats.categoryTotals', sb.rpc('category_totals', { p_from: from, p_to: to, p_kind: kind, p_parent: parent })));
    return data;
  },
  /** Υπόλοιπο λογαριασμού ΠΡΙΝ από τη στιγμή at (ISO) — για «υπόλοιπο στο τέλος της ημέρας» */
  async balanceAt(accountId, at) {
    return cached(`bal.${accountId}.${at}`, 'db.stats', () => run('db.stats.balanceAt', sb.rpc('account_balance_at', { p_account_id: accountId, p_at: at })));
  },
  /** Αναφορά: σύνολα ανά κύρια κατηγορία (έσοδα που μετράνε, έξοδα που αφαιρούνται) για [from, to) */
  async reportTotals(filters, from, to) {
    const key = `rtot.${from}.${to}.${JSON.stringify(filters)}`;
    return cached(key, 'db.stats', () => run('db.stats.reportTotals', sb.rpc('report_view_totals', {
      p_filters: filters, p_from: from, p_to: to })));
  },
  /** Σειρά για το γράφημα (unit: week|month|year). Επιστρέφει { data:[{start:'YYYY-MM-DD', value}], offline }
   *  report: φίλτρα αναφοράς → value = έσοδα − έξοδα της αναφοράς */
  async series({ unit = 'month', end, count = 18, kind = 'expense', categoryIds = null, accountId = null, report = null }) {
    if (report) {
      const key = `rser.${unit}.${end}.${count}.${JSON.stringify(report)}`;
      const r = await cached(key, 'db.stats', () => run('db.stats.reportSeries', sb.rpc('report_view_series', {
        p_filters: report, p_unit: unit, p_end: end, p_count: count })));
      return { ...r, data: r.data.map((d) => ({ start: d.start, value: Number(d.income) - Number(d.expense) })) };
    }
    const key = `ser.${unit}.${end}.${count}.${kind}.${accountId || (categoryIds || []).join(',') || 'all'}`;
    return cached(key, 'db.stats', () => run('db.stats.series', sb.rpc('period_series', {
      p_unit: unit, p_end: end, p_count: count, p_kind: kind, p_category_ids: categoryIds, p_account_id: accountId })));
  },
};

// ---------------------------------------------------------------------
// Αναφορές = αποθηκευμένες προβολές των Στατιστικών (saved_reports, filters v:2).
// Υπολογισμός: money.report_view_totals / money.report_view_series.
// ---------------------------------------------------------------------
export const reports = {
  async list() {
    return cached('reports', 'db.reports', () =>
      run('db.reports.list', sb.from('saved_reports').select('id,name,filters,sort_order').order('sort_order').order('name')));
  },
  async get(id) {
    return run('db.reports.get', sb.from('saved_reports').select('id,name,filters').eq('id', id).single());
  },
  /** Νέα ή αλλαγή (με id). Επιστρέφει τη γραμμή. */
  async save({ id, name, filters }) {
    const q = id ? sb.from('saved_reports').update({ name, filters }).eq('id', id)
                 : sb.from('saved_reports').insert({ name, filters });
    const row = await run('db.reports.save', q.select('id,name,filters').single());
    logInfo('db.reports', id ? 'Αλλαγή αναφοράς' : 'Νέα αναφορά', { id: row.id, name });
    return row;
  },
  async remove(id) {
    await run('db.reports.remove', sb.from('saved_reports').delete().eq('id', id));
    logInfo('db.reports', 'Διαγραφή αναφοράς', { id });
  },
};

// ---------------------------------------------------------------------
// Logs από τη βάση (οθόνη Logs)
// ---------------------------------------------------------------------
export const logs = {
  async remote(limit = 100) {
    return run('db.logs', sb.from('app_logs').select('created_at,level,source,message,context').order('created_at', { ascending: false }).limit(limit));
  },
};
