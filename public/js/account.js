import { $, esc, api, toast, busy, custUser, setCust, clearCust, state } from './core.js';

// Only allow in-app destinations after login (e.g. "/book", "/booking/ST…")
const safeNext = (n) => (/^\/[a-z]+(\/[A-Za-z0-9-]+)?$/.test(n || '') ? n : '/my');
const go = (params) => { location.hash = '#' + safeNext(params.get('next')); };
const PW_RULE = 'At least 8 characters, with letters and a number.';

export function renderLogin(main, params) {
  if (custUser()) return go(params);
  const mode = params.get('mode') || 'login';
  const tabs = `<div class="tabs" role="tablist"><button data-m="login" class="${mode === 'login' ? 'on' : ''}">Log in</button><button data-m="register" class="${mode === 'register' ? 'on' : ''}">Create account</button></div>`;
  const nextMsg = { '/book': '🚖 Your trip and fare are saved. Log in – or create a free account in 1 minute – to finish the booking.', '/my': 'Log in to see your bookings, invoices and live tracking.', '/company': 'Log in with the mobile number your company added.' }[(params.get('next') || '').split('?')[0]] || (/^\/(booking|invoice)\//.test(params.get('next') || '') ? 'Log in to see this booking.' : '');
  const title = mode === 'register' ? 'Create your free account' : mode === 'forgot' ? 'Reset your password' : 'Welcome back';
  const sub = mode === 'register' ? 'Takes 1 minute – book faster every time.' : mode === 'forgot' ? 'We will send an OTP to your mobile and email.' : 'Log in to book, track and download invoices.';
  const wrap = (inner) => `<section class="auth-page"><div class="auth-shell">
    <aside class="auth-brand">
      <div class="auth-brand-in">
        <span class="pill">🚖 ${esc(state.config.business.name)}</span>
        <h2>Safe, GPS-tracked cars across Delhi NCR</h2>
        <ul class="auth-points">
          <li><b>⚡ Faster booking</b><span>Your details and ID are saved – book in 3 steps</span></li>
          <li><b>🛰️ Live tracking</b><span>Share your cab's live location with family</span></li>
          <li><b>🧾 GST invoices</b><span>Download any time for office claims</span></li>
          <li><b>🔒 Private & encrypted</b><span>Mobile, email and ID stored encrypted</span></li>
        </ul>
        <img class="auth-car" src="/img/car/dzire-1-s.webp" alt="Shubh-Travel Maruti Suzuki Dzire" loading="lazy">
      </div>
    </aside>
    <div class="auth-main">
      <h1 class="auth-title">${title}</h1><p class="muted mb">${sub}</p>
      ${nextMsg ? `<div class="alert info small mb">${nextMsg}</div>` : ''}
      <div class="card auth-card">${inner}</div>
      <p class="small muted mt">Your password is stored only as a secure hash; your name, mobile and email are stored encrypted. Need help? <a href="tel:${esc(state.config.business.phone)}">${esc(state.config.business.phone)}</a></p>
    </div></div></section>`;
  const setMode = (m) => { params.set('mode', m); location.hash = '#/login?' + params.toString(); };
  const err = (m) => { const x = $('#aErr'); x.textContent = m; x.hidden = !m; };
  const devOtp = (o) => (o?.devOtp ? `<div class="alert info small">Test mode (no SMS gateway configured): your OTP is <b>${esc(o.devOtp)}</b></div>` : '');

  if (mode === 'register') {
    main.innerHTML = wrap(`${tabs}<form id="rf" class="grid">
      <label class="f">Full name<input name="name" required autocomplete="name"></label>
      <label class="f">Mobile number<input name="phone" type="tel" inputmode="numeric" maxlength="14" required autocomplete="tel-national" placeholder="10-digit mobile"></label>
      <label class="f">Email<input name="email" type="email" required autocomplete="email"></label>
      <label class="f">Password<input name="password" type="password" required minlength="8" autocomplete="new-password"><span class="hint">${PW_RULE}</span></label>
      <label class="f">Confirm password<input name="password2" type="password" required minlength="8" autocomplete="new-password"></label>
      <div class="alert err" id="aErr" hidden></div>
      <button class="btn btn-block">Create account & send OTP</button></form>`);
    $('#rf').onsubmit = async (e) => {
      e.preventDefault(); err('');
      const f = Object.fromEntries(new FormData(e.target));
      if (f.password !== f.password2) return err('Passwords do not match');
      const btn = $('button', e.target); busy(btn, true, 'Creating…');
      try {
        const r = await api('/api/auth/register', { method: 'POST', body: f });
        verifyStep(r.customerId, r.otp, f.phone, f.email);
      } catch (er) { err(er.message); busy(btn, false); }
    };
  } else if (mode === 'forgot') {
    main.innerHTML = wrap(`<h2 class="mb">Reset password</h2><form id="ff" class="grid">
      <label class="f">Mobile number or email<input name="login" required autocomplete="username"></label>
      <div class="alert err" id="aErr" hidden></div><button class="btn btn-block">Send OTP</button>
      <button type="button" class="linkbtn small" id="toLogin">← Back to log in</button></form><div id="rs"></div>`);
    $('#toLogin').onclick = () => setMode('login');
    $('#ff').onsubmit = async (e) => {
      e.preventDefault(); err('');
      const login = e.target.login.value.trim();
      const btn = $('button', e.target); busy(btn, true, 'Sending…');
      try {
        const r = await api('/api/auth/forgot', { method: 'POST', body: { login } });
        e.target.hidden = true;
        $('#rs').innerHTML = `<p class="small">${esc(r.message)}</p>${devOtp(r.otp)}<form id="rsf" class="grid mt">
          <label class="f">OTP<input name="code" inputmode="numeric" maxlength="6" required autocomplete="one-time-code"></label>
          <label class="f">New password<input name="password" type="password" required minlength="8" autocomplete="new-password"><span class="hint">${PW_RULE}</span></label>
          <div class="alert err" id="aErr2" hidden></div><button class="btn btn-block">Set new password</button></form>`;
        $('#rsf').onsubmit = async (ev) => {
          ev.preventDefault();
          const b2 = $('button', ev.target); busy(b2, true);
          try {
            const x = await api('/api/auth/reset', { method: 'POST', body: { login, code: ev.target.code.value, password: ev.target.password.value } });
            setCust(x.token, x.user); toast('Password changed – you are logged in'); go(params);
          } catch (er) { const x = $('#aErr2'); x.textContent = er.message; x.hidden = false; busy(b2, false); }
        };
      } catch (er) { err(er.message); busy(btn, false); }
    };
  } else {
    main.innerHTML = wrap(`${tabs}<form id="lf" class="grid">
      <label class="f">Mobile number or email<input name="login" required autocomplete="username"></label>
      <label class="f">Password<input name="password" type="password" required autocomplete="current-password"></label>
      <div class="alert err" id="aErr" hidden></div>
      <button class="btn btn-block">Log in</button>
      <button type="button" class="linkbtn small" id="toForgot">Forgot password?</button></form>`);
    $('#toForgot').onclick = () => setMode('forgot');
    $('#lf').onsubmit = async (e) => {
      e.preventDefault(); err('');
      const f = Object.fromEntries(new FormData(e.target));
      const btn = $('button', e.target); busy(btn, true, 'Logging in…');
      try { const r = await api('/api/auth/login', { method: 'POST', body: f }); setCust(r.token, r.user); toast(`Welcome, ${r.user.name.split(' ')[0]}`); go(params); }
      catch (er) {
        if (er.data?.needVerify) return verifyStep(er.data.customerId, er.data.otp);
        err(er.message); busy(btn, false);
      }
    };
  }
  main.querySelectorAll('[data-m]').forEach((b) => (b.onclick = () => setMode(b.dataset.m)));

  function verifyStep(customerId, otp, phone, email) {
    main.innerHTML = wrap(`<h2 class="mb">Verify your account</h2>
      <p class="small">Enter the 6-digit OTP sent to your mobile${phone ? ` (<b>${esc(String(phone).slice(-10).replace(/^(\d{2})\d{4}/, '$1XXXX'))}</b>)` : ''} and email${email ? ` (<b>${esc(email)}</b>)` : ''}.</p>
      ${devOtp(otp)}<div id="devNew"></div>
      <input id="votp" class="otp-input mt" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="••••••" aria-label="OTP">
      <div class="alert err" id="aErr" hidden></div>
      <div class="row mt" style="justify-content:center"><button class="btn" id="vbtn">Verify & log in</button><button class="btn btn-ghost" id="vres">Resend OTP</button></div>`);
    const o = $('#votp'); o.focus();
    o.oninput = () => { o.value = o.value.replace(/\D/g, ''); if (o.value.length === 6) $('#vbtn').click(); };
    $('#vbtn').onclick = async (ev) => {
      err(''); busy(ev.currentTarget, true);
      try { const r = await api('/api/auth/verify', { method: 'POST', body: { customerId, code: o.value } }); setCust(r.token, r.user); toast('Account verified – welcome!'); go(params); }
      catch (er) { err(er.message); busy(ev.currentTarget, false); }
    };
    $('#vres').onclick = async () => {
      try { const r = await api('/api/auth/resend', { method: 'POST', body: { customerId } }); $('#devNew').innerHTML = devOtp(r); toast('New OTP sent'); }
      catch (er) { err(er.message); }
    };
  }
}

export async function renderAccount(main) {
  const u = custUser();
  if (!u) { location.hash = '#/login?next=/account'; return; }
  main.innerHTML = `<div class="wrap" style="max-width:720px"><h1 class="sec-title">My account</h1>
    <div class="grid g2">
      <div class="card"><h3 class="mb">Profile</h3><dl class="kv"><dt>Name</dt><dd>${esc(u.name)}</dd><dt>Mobile</dt><dd>${esc(u.phone)}</dd><dt>Email</dt><dd>${esc(u.email)}</dd></dl>
        <div class="row mt"><a class="btn btn-sm" href="#/my">My bookings</a><a class="btn btn-sm btn-ghost" href="#/book">Book a cab</a>${u.company ? `<a class="btn btn-sm btn-ghost" href="#/company">🏢 ${esc(u.company.name)}</a>` : ''}</div>
        <p class="small muted mt">To change your mobile or email, call ${esc(state.config.business.phone)}.</p></div>
      <form class="card" id="pf"><h3 class="mb">Change password</h3>
        <label class="f">Current password<input name="current" type="password" required autocomplete="current-password"></label>
        <label class="f">New password<input name="next" type="password" required minlength="8" autocomplete="new-password"><span class="hint">${PW_RULE} You will stay logged in here; other devices are logged out.</span></label>
        <div class="alert err" id="aErr" hidden></div><button class="btn mt">Change password</button></form>
    </div>
    <button class="btn btn-ghost mt" id="logout">Log out</button></div>`;
  $('#logout').onclick = () => { clearCust(); toast('Logged out'); location.hash = '#/'; };
  $('#pf').onsubmit = async (e) => {
    e.preventDefault();
    const btn = $('button', e.target); busy(btn, true);
    try { const r = await api('/api/auth/password', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) }); setCust(r.token, u); e.target.reset(); toast('Password changed'); }
    catch (er) { const x = $('#aErr'); x.textContent = er.message; x.hidden = false; }
    finally { busy(btn, false); }
  };
  api('/api/auth/me').catch((er) => { if (er.status === 401) location.hash = '#/login?next=/account'; });
}
