import { $, $$, api, state, esc, store, updateAcctLink, enhancePasswords } from './core.js';
import { renderLogin, renderAccount } from './account.js';
import { renderCompany } from './company.js';
import { renderLive, stopLive } from './live.js';
import { renderPay } from './pay.js';
import { initChat } from './chat.js';
import { renderPartner, renderPartnerStatus } from './partner.js';
import { renderTerms, renderPrivacy, renderRefund } from './policy.js';
import { renderBook } from './booking.js';
import { renderHome, renderFleet, renderFares, renderMy, renderBooking, renderInvoice, renderCredits, renderContact, stopPolling } from './pages.js';
import { renderAdmin, stopAdminTimers } from './admin.js';
import { renderVendor } from './vendor.js';
import { renderDriver } from './driver.js';

const main = $('#main');

// Visitor analytics (own server only): one page view per route + visible time spent on it. Office pages and
// browsers logged in to the office dashboard are not counted.
const track = (() => {
  const rnd = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(36).padStart(2, '0')).join('').slice(0, 20);
  let vid, sid, first = 0;
  try { vid = localStorage.getItem('st_vid'); if (!vid) { vid = rnd(); first = 1; localStorage.setItem('st_vid', vid); } } catch { vid = rnd(); }
  try { sid = sessionStorage.getItem('st_sid'); if (!sid) { sid = rnd(); sessionStorage.setItem('st_sid', sid); } } catch { sid = rnd(); }
  let cur = null, acc = 0, since = 0;
  const post = (body) => {
    const data = JSON.stringify(body);
    if (body.e === 't' && navigator.sendBeacon) return navigator.sendBeacon('/api/t', new Blob([data], { type: 'application/json' }));
    return fetch('/api/t', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: data, keepalive: true }).then((r) => (r.status === 200 ? r.json() : null)).catch(() => null);
  };
  const flush = () => { if (!cur?.id) return; const d = acc + (since ? Date.now() - since : 0); if (d > 500) post({ e: 't', id: cur.id, sid, d }); };
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') { flush(); if (since) { acc += Date.now() - since; since = 0; } } else if (cur) since = Date.now();
  });
  window.addEventListener('pagehide', flush);
  return (path) => {
    flush(); cur = null; acc = 0; since = 0;
    if (path.startsWith('/admin') || store.get('adminToken')) return;
    const view = { id: null }; cur = view; since = document.visibilityState === 'visible' ? Date.now() : 0;
    post({ e: 'v', vid, sid, p: path, r: document.referrer, tz: Intl.DateTimeFormat().resolvedOptions().timeZone, lg: navigator.language, sc: `${screen.width}x${screen.height}`, f: first })
      .then((r) => { if (r?.id) view.id = r.id; });
    first = 0;
  };
})();

async function route() {
  stopPolling(); stopAdminTimers(); stopLive();
  const [path, qs] = (location.hash.slice(1) || '/').split('?');
  const params = new URLSearchParams(qs || '');
  const seg = path.split('/').filter(Boolean);
  $$('#nav a').forEach((a) => a.classList.toggle('active', a.getAttribute('href') === '#/' + (seg[0] || '')));
  document.body.dataset.page = seg[0] || 'home';
  updateAcctLink();
  track(path || '/');
  $('#nav').classList.remove('open'); $('#burger').setAttribute('aria-expanded', 'false');
  try {
    switch (seg[0]) {
      case undefined: renderHome(main); break;
      case 'book': renderBook(main, params); break;
      case 'fleet': renderFleet(main); break;
      case 'fares': renderFares(main); break;
      case 'credits': renderCredits(main); break;
      case 'contact': renderContact(main); break;
      case 'terms': renderTerms(main); break;
      case 'privacy': renderPrivacy(main); break;
      case 'refund': renderRefund(main); break;
      case 'attach-car': renderPartner(main, 'fleet'); break;
      case 'drive': renderPartner(main, 'driver'); break;
      case 'partner-status': renderPartnerStatus(main, seg[1], params); break;
      case 'my': await renderMy(main); break;
      case 'login': renderLogin(main, params); break;
      case 'account': await renderAccount(main); break;
      case 'company': await renderCompany(main, params); break;
      case 'live': await renderLive(main, seg[1]); break;
      case 'pay': await renderPay(main, params); break;
      case 'booking': await renderBooking(main, seg[1]); break;
      case 'invoice': await renderInvoice(main, seg[1]); break;
      case 'admin': renderAdmin(main, params); break;
      case 'vendor': renderVendor(main, params); break;
      case 'driver': renderDriver(main, params); break;
      default: main.innerHTML = '<div class="wrap center"><h1 class="sec-title">Page not found</h1><p class="muted">The link may be old or mistyped.</p><div class="row mt" style="justify-content:center"><a class="btn" href="#/book">Book a car</a><a class="btn btn-ghost" href="#/fares">See fares</a><a class="btn btn-ghost" href="#/">Home</a></div></div>';
    }
  } catch (e) {
    console.error(e);
    main.innerHTML = `<div class="wrap"><div class="alert err">${esc(e.message)}</div></div>`;
  }
  if (!location.hash.includes('booking/') && seg[0] !== 'book') window.scrollTo(0, 0);
}

async function boot() {
  try { state.config = await api('/api/config'); }
  catch (e) { main.innerHTML = `<div class="wrap"><div class="alert err">Could not reach the server. ${esc(e.message)}</div></div>`; return; }
  const b = state.config.business;
  const tel = 'tel:' + b.phone.replace(/[^+\d]/g, '');
  const office = b.officePhone || b.phone; // Get in touch shows the office line; Call-to-Book keeps the answered mobile
  $('#callBtn').href = tel; $('#footPhone').href = 'tel:' + office.replace(/[^+\d]/g, ''); $('#footPhoneT').textContent = office;
  $('#footMail').href = 'mailto:' + b.email; $('#footMailT').textContent = b.email;
  $('#footWa').href = 'https://wa.me/' + b.whatsapp; $('#footWaT').textContent = '+' + String(b.whatsapp).replace(/^(\d{2})(\d{5})(\d{5})$/, '$1 $2 $3'); $('#footTag').textContent = b.tagline;
  if (b.address) { $('#footAddrT').textContent = b.address; $('#footAddr').href = 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(b.address); }
  $('#fabCall').href = tel;
  $('#fabWa').href = `https://wa.me/${b.whatsapp}?text=${encodeURIComponent(`Hello ${b.name}, I want to book a cab.`)}`;
  $('#yr').textContent = new Date().getFullYear();
  $('#burger').onclick = () => { const o = $('#nav').classList.toggle('open'); $('#burger').setAttribute('aria-expanded', String(o)); };
  window.addEventListener('hashchange', route);
  route();
  initChat();
  // Add the show/hide eye to every password field, now and whenever new ones are rendered.
  let pwScheduled = false;
  const enhance = () => { if (pwScheduled) return; pwScheduled = true; requestAnimationFrame(() => { pwScheduled = false; enhancePasswords(document); }); };
  new MutationObserver(enhance).observe(document.body, { childList: true, subtree: true });
  enhance();
}
boot();

// PWA: offline shell + install prompt (Android/desktop). iOS: Share → Add to Home Screen.
if ('serviceWorker' in navigator) window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
let deferred;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e; $('#installBtn').hidden = false; });
$('#installBtn').onclick = async () => { if (!deferred) return; deferred.prompt(); await deferred.userChoice; deferred = null; $('#installBtn').hidden = true; };
