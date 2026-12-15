// =====================================================================
// sw.js — Service worker: η εφαρμογή ανοίγει και χωρίς internet.
//   * Αρχεία εφαρμογής: «network first» (πάντα η νεότερη έκδοση όταν υπάρχει σύνδεση),
//     με εφεδρεία την cache όταν δεν υπάρχει.
//   * Κλήσεις στο Supabase: ΠΟΤΕ από cache εδώ (τα δεδομένα τα χειρίζεται το db.js).
// Ανέβασε το VERSION σε κάθε release για καθάρισμα παλιών αρχείων.
// =====================================================================
const VERSION = 'money-v0.20.3';
const SHELL = [
  './', './index.html', './manifest.webmanifest', './css/app.css',
  './vendor/supabase.js', './vendor/xlsx.mini.min.js',
  './js/main.js', './js/config.js',
  './js/core/actions.js', './js/core/chart.js', './js/core/period.js', './js/core/push.js', './js/core/lock.js', './js/core/periodbar.js', './js/core/datepicker.js', './js/core/db.js', './js/core/format.js', './js/core/legacy.js', './js/core/log.js', './js/core/swipe.js', './js/core/viewport.js',
  './js/core/router.js', './js/core/store.js', './js/core/ui.js',
  './js/screens/accounts.js', './js/screens/entry.js', './js/screens/import.js', './js/screens/login.js',
  './js/screens/list.js', './js/screens/compare.js', './js/screens/voice.js', './js/screens/reports.js', './js/screens/logs.js', './js/screens/more.js', './js/screens/manage.js', './js/screens/deleted.js', './js/screens/crisis.js', './js/core/crisis.js', './js/screens/pending.js', './js/screens/stats.js', './js/screens/transactions.js',
  './icons/piggy.svg', './icons/icon-180.png', './icons/icon-192.png', './icons/icon-512.png',
];

self.addEventListener('install', (e) => {
  // cache: 'reload' → παίρνει τα αρχεία από τον server, όχι από την προσωρινή μνήμη του browser
  e.waitUntil(caches.open(VERSION)
    .then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// ---- Push ειδοποιήσεις (από τις Edge Functions money-sheet / money-push)
self.addEventListener('push', (e) => {
  let p = {};
  try { p = e.data ? e.data.json() : {}; } catch { p = { title: 'Οικονομικά', body: e.data?.text() || '' }; }
  e.waitUntil(self.registration.showNotification(p.title || 'Οικονομικά', {
    body: p.body || '', tag: p.tag || 'money', data: { url: p.url || './' },
    icon: './icons/icon-192.png', badge: './icons/icon-192.png',
  }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || './', self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((wins) => {
    const w = wins.find((c) => c.url.startsWith(self.registration.scope));
    if (w) { w.navigate(url).catch(() => {}); return w.focus(); }
    return self.clients.openWindow(url);
  }));
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return; // Supabase κ.λπ.: κατευθείαν δίκτυο
  e.respondWith(fromNetworkOrCache(e.request));
});

/** Δίκτυο πρώτα (νεότερη έκδοση), αλλά:
 *  - αν το δίκτυο αργεί πάνω από NET_WAIT ms (αδύναμο σήμα) ή απαντά με σφάλμα → το αρχείο από την cache
 *  - ΠΟΤΕ δεν δίνει index.html στη θέση CSS/JS (αυτό έβγαζε την εφαρμογή «γυμνή», χωρίς εμφάνιση) */
const NET_WAIT = 4000;
async function fromNetworkOrCache(req) {
  const cached = () => caches.match(req, { ignoreSearch: true });
  // cache: 'no-cache' → ο browser ρωτάει πάντα τον server αν άλλαξε κάτι (το GitHub Pages κρατά αρχεία 10')
  const net = fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' }).then((res) => {
    if (res.ok) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req, copy)); }
    return res;
  });
  try {
    const res = await Promise.race([net, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), NET_WAIT))]);
    if (res.ok) return res;
    return (await cached()) || res;
  } catch {
    const c = await cached();
    if (c) return c;
    if (req.mode === 'navigate') return (await caches.match('./index.html')) || net;
    return net;   // χωρίς αντίγραφο: περιμένει το δίκτυο όσο χρειαστεί
  }
}
