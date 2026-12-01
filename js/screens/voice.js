// =====================================================================
// voice.js — Νέα κίνηση με φωνή: μιλάς (μία ή πολλές κινήσεις) → «Τέλος» → λίστα για έλεγχο → «Αποθήκευση».
//   #/voice              από τις Κινήσεις
//   #/voice/acc/<id>     από λογαριασμό  (ο λογαριασμός προτείνεται αν δεν ειπωθεί)
//   #/voice/cat/<id>     από κατηγορία   (η κατηγορία προτείνεται αν δεν ειπωθεί)
//   …/d/<YYYY-MM-DD>     από τη γραμμή ημέρας: αυτή η ημερομηνία αν δεν ειπωθεί άλλη
// Φωνή → κείμενο: η αναγνώριση ομιλίας του browser (el-GR) όπου υπάρχει· αλλιώς το μικρόφωνο του πληκτρολογίου.
// Κείμενο → κινήσεις: Edge Function money-voice (Claude). ΤΙΠΟΤΑ δεν αποθηκεύεται χωρίς «Αποθήκευση».
// Η χειροκίνητη φόρμα (#/entry) ανοίγει από το «+» και από το κουμπί «Χειροκίνητα» (κρατά λογαριασμό/κατηγορία/ημερομηνία).
// =====================================================================
import { h, put, ICON, toast, guard, confirmBox } from '../core/ui.js';
import { txns, voiceApi } from '../core/db.js';
import { loadRefs, refreshRefs, accountById, categoryById, mainCategories, subCategories, visibleAccounts, isImportAccount } from '../core/store.js';
import { money, plain, athensToIso, parseAmount } from '../core/format.js';
import { pickDate } from '../core/datepicker.js';
import { go, back, leave } from '../core/router.js';
import { todayIso, parts, dmyDay } from '../core/period.js';
import { logInfo, logWarn } from '../core/log.js';

const KIND_LABEL = { income: 'Έσοδο', expense: 'Έξοδο', transfer: 'Μεταφορά' };
const MISSING_LABEL = { account: 'λογαριασμός', to_account: 'προς λογαριασμό', category: 'κατηγορία', amount: 'ποσό' };
const MIC = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>';
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;

export default {
  tab: 'txns',
  async render(root, ...segs) {
    await loadRefs();
    const [ctxType, ctxId] = ['acc', 'cat'].includes(segs[0]) ? segs : [];
    const di = segs.indexOf('d');
    const day = di >= 0 && /^\d{4}-\d{2}-\d{2}$/.test(segs[di + 1] || '') ? segs[di + 1] : null;
    const ctx = { account_id: ctxType === 'acc' ? ctxId : null, category_id: ctxType === 'cat' ? ctxId : null, date: day };
    let items = [];
    let rec = null, listening = false, finalText = '';

    // ---------------- Ακρόαση ----------------
    const ta = h('textarea', { class: 'voice-text', rows: '5', placeholder: 'π.χ. «45 βενζίνη από Cash, 12 καφές και πήρα 300 από Σούλα στην Alpha»',
      'aria-label': 'Τι έγινε', onInput: () => { finalText = ta.value; } });
    const micBtn = h('button', { class: 'mic-btn', 'aria-label': 'Μικρόφωνο', html: MIC, onClick: () => (listening ? stopMic() : startMic()) });
    const status = h('p', { class: 'voice-status' }, '');
    const doneBtn = h('button', { class: 'btn btn-primary grow', onClick: analyse }, 'Τέλος');
    const listenView = h('div', { class: 'voice-listen' },
      micBtn, status, ta,
      h('p', { class: 'muted small' }, 'Μπορείς να πεις πολλές κινήσεις μαζί. Λογαριασμό, κατηγορία και ημερομηνία («χθες») τα καταλαβαίνει μόνο του.'),
      h('div', { class: 'actions' },
        h('button', { class: 'btn', onClick: () => { stopMic(); go(['entry', ctxType ? `${ctxType}/${ctxId}` : '', day ? `d/${day}` : ''].filter(Boolean).join('/')); } }, 'Χειροκίνητα'),
        doneBtn));
    const reviewView = h('div', { class: 'voice-review', hidden: true });
    const title = h('h1', {}, day ? `Νέα κίνηση · ${dmyDay(day)}` : 'Νέα κίνηση');
    put(root,
      h('header', { class: 'top' },
        h('button', { class: 'icon-btn ghost', 'aria-label': 'Πίσω', html: ICON.left, onClick: () => { stopMic(); back(); } }),
        title, h('span', { class: 'icon-btn ghost', 'aria-hidden': 'true' })),
      h('div', { class: 'scroll pad' }, listenView, reviewView));

    if (SR) startMic(); else setStatus('Πάτησε το 🎤 του πληκτρολογίου και μίλα.', false), ta.focus();

    function setStatus(text, on) { status.textContent = text; micBtn.classList.toggle('on', !!on); }

    function startMic() {
      if (!SR) { ta.focus(); setStatus('Πάτησε το 🎤 του πληκτρολογίου και μίλα.', false); return; }
      try {
        rec = new SR();
        rec.lang = 'el-GR'; rec.continuous = true; rec.interimResults = true;
        const base = ta.value ? ta.value.trimEnd() + ' ' : '';
        rec.onresult = (e) => {
          let fin = '', tmp = '';
          for (let i = 0; i < e.results.length; i++) (e.results[i].isFinal ? (fin += e.results[i][0].transcript) : (tmp += e.results[i][0].transcript));
          finalText = (base + fin).trim();
          ta.value = (base + fin + tmp).trim();
        };
        rec.onerror = (e) => {
          logWarn('ui.voice', 'Αναγνώριση ομιλίας', { error: e.error });
          listening = false;
          setStatus(e.error === 'not-allowed' || e.error === 'service-not-allowed'
            ? 'Το μικρόφωνο δεν επιτράπηκε. Πάτησε το 🎤 εδώ ή του πληκτρολογίου.' : 'Πάτησε το 🎤 για να συνεχίσεις.', false);
        };
        rec.onend = () => { listening = false; if (!status.textContent.startsWith('Το μικρόφωνο')) setStatus('Πάτησε το 🎤 για να συνεχίσεις ή «Τέλος».', false); };
        rec.start();
        listening = true;
        setStatus('Ακούω…', true);
      } catch (e) {
        logWarn('ui.voice', 'Δεν ξεκίνησε η αναγνώριση', { error: e.message });
        setStatus('Πάτησε το 🎤 του πληκτρολογίου και μίλα.', false);
        ta.focus();
      }
    }
    function stopMic() { if (rec && listening) { try { rec.stop(); } catch { /* */ } } listening = false; }

    async function analyse() {
      stopMic();
      const text = (ta.value || finalText).trim();
      if (!text) { toast('Πες ή γράψε τι έγινε', 'error'); return; }
      doneBtn.disabled = true; doneBtn.textContent = 'Σκέφτομαι…';
      const r = await guard(() => voiceApi.parse(text, ctx));
      doneBtn.disabled = false; doneBtn.textContent = 'Τέλος';
      if (!r) return;
      logInfo('ui.voice', 'Ανάλυση', { chars: text.length, items: r.items.length, ms: r.ms });
      if (!r.items.length) { toast('Δεν βρήκα κίνηση στο κείμενο. Δοκίμασε ξανά.', 'error'); return; }
      items = r.items;
      showReview();
    }

    // ---------------- Έλεγχος ----------------
    function showReview() {
      listenView.hidden = true; reviewView.hidden = false;
      title.textContent = items.length === 1 ? 'Έλεγχος' : `Έλεγχος (${items.length})`;
      paintReview();
    }
    function paintReview() {
      const bad = items.filter(missingOf).length;
      const total = items.reduce((s, it) => s + (it.kind === 'income' ? 1 : it.kind === 'expense' ? -1 : 0) * (it.amount || 0), 0);
      put(reviewView,
        h('p', { class: 'muted small' }, 'Πάτα μια γραμμή για να τη διορθώσεις.'),
        h('div', { class: 'voice-list' }, items.map((it, i) => row(it, i))),
        bad ? h('p', { class: 'voice-warn' }, `${bad === 1 ? 'Μία κίνηση θέλει' : `${bad} κινήσεις θέλουν`} συμπλήρωση (κόκκινο).`) : null,
        h('div', { class: 'actions' },
          h('button', { class: 'btn', onClick: () => { listenView.hidden = false; reviewView.hidden = true; title.textContent = day ? `Νέα κίνηση · ${dmyDay(day)}` : 'Νέα κίνηση'; } }, 'Πίσω στο κείμενο'),
          h('button', { class: 'btn btn-primary grow', disabled: bad > 0 || !items.length, onClick: saveAll },
            items.length > 1 ? `Αποθήκευση (${items.length})` : 'Αποθήκευση')),
        items.length > 1 ? h('p', { class: 'muted small center' }, `Καθαρό: ${money(total)}`) : null);
    }

    function row(it, i) {
      const miss = missingOf(it);
      const acc = accountById(it.account_id)?.name, to = accountById(it.to_account_id)?.name;
      const where = it.kind === 'transfer' ? `${acc || '—'} → ${to || '—'}` : `${acc || '—'} · ${catLabel(it.category_id) || '—'}`;
      return h('div', { class: `voice-row ${miss ? 'bad' : ''}` },
        h('button', { class: 'voice-main', onClick: () => edit(i) },
          h('span', { class: 'grow' },
            h('b', {}, it.note || KIND_LABEL[it.kind]),
            h('span', { class: 'row-sub' }, `${dmyDay(it.date)} · ${where}`),
            miss ? h('span', { class: 'row-sub miss' }, `Λείπει: ${miss}`) : null),
          h('span', { class: it.kind === 'income' ? 'inc' : it.kind === 'expense' ? 'exp' : 'trf' }, it.amount ? money(it.amount) : '— €')),
        h('button', { class: 'icon-btn ghost', 'aria-label': 'Αφαίρεση', html: ICON.close, onClick: () => {
          items.splice(i, 1);
          if (!items.length) { listenView.hidden = false; reviewView.hidden = true; title.textContent = day ? `Νέα κίνηση · ${dmyDay(day)}` : 'Νέα κίνηση'; return; }
          paintReview(); } }));
    }

    function missingOf(it) {
      const m = [!it.account_id && 'account', it.kind === 'transfer' && !it.to_account_id && 'to_account',
        it.kind !== 'transfer' && !it.category_id && 'category', !(it.amount > 0) && 'amount'].filter(Boolean);
      return m.map((k) => MISSING_LABEL[k]).join(', ');
    }

    // Διόρθωση μίας γραμμής: απλό παράθυρο με λίστες επιλογής (dropdowns)
    function edit(i) {
      const it = { ...items[i] };
      const kindSel = h('select', { onChange: () => { it.kind = kindSel.value; if (it.kind === 'transfer' || categoryById(it.category_id)?.kind !== it.kind) it.category_id = null; paintForm(); } },
        ...['expense', 'income', 'transfer'].map((k) => h('option', { value: k, selected: it.kind === k }, KIND_LABEL[k])));
      const dateBtn = h('button', { class: 'field-val', onClick: async (e) => {
        e.preventDefault();
        const p = parts(it.date);
        const picked = await pickDate(athensToIso(p.y, p.m, p.d, 12, 0));
        if (picked) { it.date = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Athens' }).format(new Date(picked)); dateBtn.textContent = dmyDay(it.date); }
      } }, dmyDay(it.date));
      const amountIn = h('input', { type: 'text', inputmode: 'decimal', value: it.amount ? String(it.amount).replace('.', ',') : '', 'aria-label': 'Ποσό' });
      const noteIn = h('input', { type: 'text', value: it.note || '', 'aria-label': 'Σημείωση', autocomplete: 'off' });
      const form = h('div', { class: 'fields' });
      const paintForm = () => put(form,
        fld('Είδος', kindSel), fld('Ημερομηνία', dateBtn),
        fld(it.kind === 'transfer' ? 'Από' : 'Λογαριασμός', accSelect(it.account_id, (v) => { it.account_id = v; })),
        it.kind === 'transfer' ? fld('Προς', accSelect(it.to_account_id, (v) => { it.to_account_id = v; })) : fld('Κατηγορία', catSelect(it.kind, it.category_id, (v) => { it.category_id = v; })),
        fld('Ποσό', amountIn), fld('Σημείωση', noteIn));
      paintForm();
      const close = () => wrap.remove();
      const wrap = h('div', { class: 'modal-wrap', onClick: (e) => e.target === wrap && close() },
        h('div', { class: 'modal voice-edit', role: 'dialog', 'aria-modal': 'true' },
          form,
          h('div', { class: 'modal-actions' },
            h('button', { class: 'btn', onClick: close }, 'Άκυρο'),
            h('button', { class: 'btn btn-primary', onClick: () => {
              const a = parseAmount(amountIn.value);
              it.amount = a > 0 ? a : null; it.note = noteIn.value.trim();
              if (it.kind !== 'transfer') it.to_account_id = null;
              items[i] = it; close(); paintReview();
            } }, 'OK'))));
      document.body.append(wrap);
    }

    // ---------------- Αποθήκευση ----------------
    async function saveAll() {
      const auto = [...new Set(items.flatMap((it) => [it.account_id, it.kind === 'transfer' ? it.to_account_id : null]).filter(isImportAccount))];
      if (auto.length && !(await confirmBox(
        `Ο λογαριασμός «${auto.map((id) => accountById(id)?.name).join(', ')}» έρχεται αυτόματα από το λογιστήριο. Σίγουρα να καταχωρηθεί και με το χέρι;`,
        'Ναι, καταχώρηση'))) return;
      const today = todayIso();
      let ok = 0;
      for (const it of [...items]) {
        const p = parts(it.date);
        const occurred_at = it.date === today ? new Date().toISOString() : athensToIso(p.y, p.m, p.d, 12, 0);
        const r = await guard(() => txns.create({ kind: it.kind, account_id: it.account_id, to_account_id: it.to_account_id,
          category_id: it.category_id, amount: it.amount, occurred_at, note: it.note, source: 'voice' }));
        if (r === undefined) break;                           // σφάλμα: όσες έμειναν παραμένουν στη λίστα
        ok++; items.splice(items.indexOf(it), 1);
      }
      logInfo('ui.voice', 'Αποθήκευση', { saved: ok, left: items.length });
      await refreshRefs().catch(() => {});
      if (items.length) { paintReview(); toast(`Αποθηκεύτηκαν ${ok}· έμειναν ${items.length}`, 'error'); return; }
      toast(ok === 1 ? 'Η κίνηση αποθηκεύτηκε' : `Αποθηκεύτηκαν ${ok} κινήσεις`, 'ok');
      leave();
    }
  },
};

function fld(label, control) { return h('label', { class: 'field' }, h('span', { class: 'field-label' }, label), control); }

function catLabel(id) {
  const c = categoryById(id); if (!c) return '';
  const p = c.parent_id ? categoryById(c.parent_id) : null;
  return p ? `${plain(p.name)} / ${plain(c.name)}` : plain(c.name);
}

function accSelect(value, onPick) {
  const s = h('select', { onChange: () => onPick(s.value || null) },
    h('option', { value: '' }, 'Διάλεξε…'),
    ...visibleAccounts(true).map((a) => h('option', { value: a.id, selected: a.id === value }, a.name)));
  return s;
}

/** Κατηγορίες σε ομάδες: κύρια κατηγορία και από κάτω οι υποκατηγορίες της */
function catSelect(kind, value, onPick) {
  const s = h('select', { onChange: () => onPick(s.value || null) },
    h('option', { value: '' }, 'Διάλεξε…'),
    ...mainCategories(kind, false).flatMap((c) => {
      const subs = subCategories(c.id, false);
      return [h('option', { value: c.id, selected: c.id === value }, plain(c.name)),
        ...subs.map((x) => h('option', { value: x.id, selected: x.id === value }, `   ${plain(c.name)} / ${plain(x.name)}`))];
    }));
  return s;
}
