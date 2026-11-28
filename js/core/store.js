// =====================================================================
// store.js — Κοινή κατάσταση της εφαρμογής: λογαριασμοί, κατηγορίες,
// υπόλοιπα και επιλεγμένος μήνας. Οι οθόνες διαβάζουν από εδώ.
// =====================================================================
import { refs } from './db.js';
import { athensParts } from './format.js';

const now = athensParts(new Date());

export const state = {
  y: now.y, m: now.m,          // επιλεγμένος μήνας (κοινός για Κινήσεις)
  refs: null,                  // { groups, accounts, categories, balances }
  offline: false,
  showHidden: false,           // «Κρυφοί/Κρυφές» στις λίστες
};

export async function loadRefs(force = false) {
  if (state.refs && !force) return state.refs;
  const { data, offline } = await refs.load();
  state.refs = data;
  state.offline = offline;
  return data;
}

export const accountById = (id) => state.refs?.accounts.find((a) => a.id === id);
export const categoryById = (id) => state.refs?.categories.find((c) => c.id === id);
/** Ο λογαριασμός έρχεται αυτόματα από το λογιστήριο (Google Sheet); */
export const isImportAccount = (id) => !!accountById(id)?.auto_import;
export const balanceOf = (id) => Number(state.refs?.balances.find((b) => b.account_id === id)?.balance || 0);

/** Κύριες κατηγορίες ενός είδους (income/expense), ορατές εκτός αν ζητηθούν και οι κρυφές */
export function mainCategories(kind, withHidden = false) {
  return (state.refs?.categories || [])
    .filter((c) => c.kind === kind && !c.parent_id && (withHidden || !c.is_hidden))
    .sort((a, b) => a.sort_order - b.sort_order);
}
export function subCategories(parentId, withHidden = false) {
  return (state.refs?.categories || [])
    .filter((c) => c.parent_id === parentId && (withHidden || !c.is_hidden))
    .sort((a, b) => a.sort_order - b.sort_order);
}
export function visibleAccounts(withHidden = false) {
  const groups = new Map((state.refs?.groups || []).map((g) => [g.id, g]));
  return (state.refs?.accounts || [])
    .filter((a) => withHidden || !a.is_hidden)
    .sort((a, b) => (groups.get(a.group_id)?.sort_order - groups.get(b.group_id)?.sort_order) || a.sort_order - b.sort_order);
}

/** Μετά από αλλαγή κινήσεων τα υπόλοιπα αλλάζουν: ξαναφορτώνουμε */
export const refreshRefs = () => loadRefs(true);
