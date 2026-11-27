// login.js — Σύνδεση με email/κωδικό (ίδιος λογαριασμός με την εφαρμογή έργων).
import { h, put, toast } from '../core/ui.js';
import { auth } from '../core/db.js';
import { CONFIG } from '../config.js';

export function renderLogin(container, onDone) {
  const email = h('input', { type: 'email', id: 'email', autocomplete: 'username', required: true, value: localStorage.getItem('money.lastEmail') || '' });
  const pass = h('input', { type: 'password', id: 'pass', autocomplete: 'current-password', required: true });
  const btn = h('button', { class: 'btn btn-primary btn-block', type: 'submit' }, 'Σύνδεση');

  const form = h('form', { class: 'login', onSubmit: async (e) => {
    e.preventDefault();
    btn.disabled = true; btn.textContent = 'Σύνδεση…';
    try {
      await auth.signIn(email.value.trim(), pass.value);
      localStorage.setItem('money.lastEmail', email.value.trim());
      onDone();
    } catch (err) {
      toast(/Invalid login/i.test(err.cause?.message || '') ? 'Λάθος email ή κωδικός' : err.message, 'error', 4000);
    } finally { btn.disabled = false; btn.textContent = 'Σύνδεση'; }
  } },
    h('img', { src: 'icons/icon-192.png', alt: '', class: 'login-logo' }),
    h('h1', {}, 'Τα οικονομικά μου'),
    h('label', { for: 'email' }, 'Email'), email,
    h('label', { for: 'pass' }, 'Κωδικός'), pass,
    btn,
    h('p', { class: 'muted small' }, 'Ίδιος λογαριασμός με την εφαρμογή έργων.'),
    h('p', { class: 'muted small' }, `Έκδοση ${CONFIG.APP_VERSION}`));
  put(container, form);
}
