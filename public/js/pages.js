import { $, $$, esc, inr, api, apiText, store, toast, busy, makeMap, icons, fitAll, placeInput, fareTable, toLocalInput, fromLocalInput, mins, fmtDT, fmtD, fmtT, state, statusBadge, custUser, dateTimePicker, upiBlock, paxFromList, isChild, CHILD_MAX_AGE, paxName } from './core.js';
import { prefillTrip } from './booking.js';

// Destination photos (free-licence, from Wikimedia Commons) with credits: public/img/routes/credits.json
let photosP = null;
const routePhotos = () => (photosP ||= fetch('/img/routes/credits.json', { cache: 'no-store' }).then((r) => r.json()).catch(() => ({})));

// Popular one-way routes from Delhi NCR (fixed prices incl. GST): photo card → gallery; "Book now" starts a booking
// Phase 1 is Delhi-NCR-only; outstation "popular routes" are hidden until outstation booking is enabled.
const OUTSTATION_ENABLED = false;
// Corporate accounts are out of scope for the beta (nav/footer links already hidden); keep the page/route, hide entry points.
const CORPORATE_ENABLED = false;
export function routeCards(rc) {
  if (!OUTSTATION_ENABLED) return '<p class="small muted center" style="margin:14px 0">🚧 Outstation routes are coming soon — Shubh-Travel currently serves <b>Delhi NCR only</b>.</p>';
  routePhotos().then((ph) => document.querySelectorAll('[data-cover]').forEach((img) => {
    const p = ph[img.dataset.cover]?.[0]; if (p) img.src = '/img/routes/' + p.file.replace('.webp', '-s.webp');
  }));
  return `<div class="routes-wrap"><button type="button" class="routes-nav prev" data-rscroll="-1" aria-label="Previous routes"><svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
    <div class="routes">${(rc.popularRoutes || []).map((r) => `<div class="route-card">
      <button type="button" class="rc-photo" data-gallery="${esc(r.key)}" aria-label="See photos of ${esc(r.to)}">
        <img data-cover="${esc(r.key)}" alt="${esc(r.to)}" loading="lazy" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=">
        <span class="rc-count">📷 Photos</span>${r.hill ? '<span class="rc-tag">Hills</span>' : ''}</button>
      <div class="rc-body"><div class="rc-route">Delhi NCR <span>→</span> <b>${esc(r.to)}</b></div>
        <div class="small muted">~${r.km} km · one way · Dzire</div>
        <div class="rc-foot"><div><span class="small muted">Starting from</span><strong>${inr(r.price)}</strong></div>
          <a class="btn btn-sm" href="#/book?route=${esc(r.key)}">Book now →</a></div></div></div>`).join('')}</div>
    <button type="button" class="routes-nav next" data-rscroll="1" aria-label="More routes"><svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M9 5l7 7-7 7" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg></button></div>
    <p class="small muted mt">One-way Dzire prices from anywhere in Delhi NCR, including fuel, driver, driver allowance and GST. Tolls, parking and state entry tax extra at actuals. Night pickup (${rc.nightStartHour}:00–0${rc.nightEndHour}:00) +${inr(rc.nightCharge)}. If your route is more than ${rc.routeKmTolerancePct}% longer than shown, the per-km fare (${inr(rc.outstationPerKm)}/km) applies.</p>`;
}

// Photo gallery popup for a route (opened from a route card photo)
// Zoom for the photo viewers: − / + / fit buttons, mouse wheel, double-click or double-tap, two-finger pinch;
// drag to move a zoomed photo; swipe left/right (at 100 %) for the next photo.
function photoZoom(dlg, step) {
  const box = dlg.querySelector('.gal-main'), im = box.querySelector('.gal-photo');
  im.draggable = false;
  box.insertAdjacentHTML('beforeend', '<div class="zoom-ctl" role="group" aria-label="Zoom"><button type="button" data-zoom="out" aria-label="Zoom out" title="Zoom out (−)">−</button><span class="zoom-pct">100%</span><button type="button" data-zoom="in" aria-label="Zoom in" title="Zoom in (+)">+</button><button type="button" data-zoom="fit" aria-label="Fit to screen" title="Fit to screen (0)">⤢</button></div>');
  let z = 1, tx = 0, ty = 0, start = null, lastTap = 0;
  const pts = new Map();
  const dist = () => { const [a, b] = [...pts.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
  const apply = () => {
    const r = box.getBoundingClientRect(), mx = (r.width * (z - 1)) / 2, my = (r.height * (z - 1)) / 2;
    tx = Math.max(-mx, Math.min(mx, tx)); ty = Math.max(-my, Math.min(my, ty));
    im.style.transform = `translate(${tx}px, ${ty}px) scale(${z})`;
    box.classList.toggle('zoomed', z > 1); box.querySelector('.zoom-pct').textContent = `${Math.round(z * 100)}%`;
  };
  const set = (nz, cx, cy) => {
    nz = Math.min(5, Math.max(1, nz));
    if (cx != null) { const r = box.getBoundingClientRect(), ox = cx - r.left - r.width / 2, oy = cy - r.top - r.height / 2; tx = ox - (ox - tx) * (nz / z); ty = oy - (oy - ty) * (nz / z); }
    z = nz; if (z === 1) { tx = 0; ty = 0; }
    apply();
  };
  box.addEventListener('click', (e) => { const b = e.target.closest('[data-zoom]'); if (!b) return; e.stopPropagation(); set({ in: z * 1.5, out: z / 1.5, fit: 1 }[b.dataset.zoom]); });
  box.addEventListener('wheel', (e) => { e.preventDefault(); set(z * (e.deltaY < 0 ? 1.25 : 0.8), e.clientX, e.clientY); }, { passive: false });
  box.addEventListener('dblclick', (e) => { if (!e.target.closest('button')) set(z > 1 ? 1 : 2.5, e.clientX, e.clientY); });
  box.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button')) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); try { box.setPointerCapture(e.pointerId); } catch { /* not a live pointer */ }
    start = { x: e.clientX, y: e.clientY, tx, ty, z, d: pts.size === 2 ? dist() : 0 };
  });
  box.addEventListener('pointermove', (e) => {
    if (!pts.has(e.pointerId) || !start) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.size === 2 && start.d) return set(start.z * (dist() / start.d));
    if (z > 1) { im.style.transition = 'none'; tx = start.tx + e.clientX - start.x; ty = start.ty + e.clientY - start.y; apply(); }
  });
  const up = (e) => {
    if (!pts.has(e.pointerId)) return;
    pts.delete(e.pointerId); im.style.transition = '';
    if (!pts.size && start && !start.d && e.pointerType !== 'mouse') {
      const dx = e.clientX - start.x, dy = e.clientY - start.y;
      if (z === 1 && Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) step(dx < 0 ? 1 : -1);
      else if (Math.abs(dx) < 10 && Math.abs(dy) < 10) { if (Date.now() - lastTap < 300) set(z > 1 ? 1 : 2.5, e.clientX, e.clientY); lastTap = Date.now(); }
    }
    if (!pts.size) start = null; else { const [p] = pts.values(); start = { x: p.x, y: p.y, tx, ty, z, d: 0 }; }
  };
  box.addEventListener('pointerup', up); box.addEventListener('pointercancel', up);
  return {
    reset: () => { z = 1; tx = 0; ty = 0; apply(); },
    key: (e) => { if (e.key === '+' || e.key === '=') set(z * 1.5); else if (e.key === '-') set(z / 1.5); else if (e.key === '0') set(1); else return false; return true; },
  };
}

async function openGallery(routeKey, start = 0) {
  const r = (state.config.rateCard.popularRoutes || []).find((x) => x.key === routeKey);
  const ph = (await routePhotos())[routeKey] || [];
  if (!r || !ph.length) return;
  let i = 0;
  const dlg = document.createElement('div');
  dlg.className = 'gal'; dlg.setAttribute('role', 'dialog'); dlg.setAttribute('aria-modal', 'true'); dlg.setAttribute('aria-label', `Photos of ${r.to}`);
  dlg.innerHTML = `<div class="gal-box">
    <div class="gal-head"><div><div class="small muted">Delhi NCR → ${esc(r.to)} · ~${r.km} km · one way</div><b>${esc(r.to)} by Dzire · ${inr(r.price)}</b> <span class="small muted">incl. GST</span></div>
      <div class="row"><a class="btn btn-sm" href="#/book?route=${esc(r.key)}" data-galclose>Book now →</a><button type="button" class="gal-x" data-galclose aria-label="Close">✕</button></div></div>
    <div class="gal-main"><button type="button" class="gal-arrow l" data-gstep="-1" aria-label="Previous photo"><svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg></button><img class="gal-photo" alt=""><span class="gal-car"><img src="/img/car/cab-1-s.webp" alt="">AC Dzire · GPS · Dashcam · 4 seats</span><button type="button" class="gal-arrow r" data-gstep="1" aria-label="Next photo"><svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M9 5l7 7-7 7" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg></button></div>
    <div class="gal-cap"></div>
    <div class="gal-thumbs">${ph.map((p, n) => `<button type="button" data-gi="${n}" aria-label="${esc(p.caption)}"><img src="/img/routes/${esc(p.file.replace('.webp', '-s.webp'))}" alt="" loading="lazy"></button>`).join('')}</div></div>`;
  let zoom = null;
  const show = (n) => {
    i = (n + ph.length) % ph.length; const p = ph[i]; zoom?.reset();
    const im = dlg.querySelector('.gal-photo'); im.src = '/img/routes/' + p.file; im.alt = p.caption;
    dlg.querySelector('.gal-cap').innerHTML = `<b>${esc(p.caption)}</b> <span class="small muted">· ${i + 1}/${ph.length} · Shubh-Travel · <a class="credit-link" href="#/credits" data-galclose>ⓘ Photo credit</a></span>`;
    dlg.querySelectorAll('[data-gi]').forEach((b) => b.classList.toggle('on', +b.dataset.gi === i));
  };
  const close = () => { dlg.remove(); document.removeEventListener('keydown', key); };
  const key = (e) => { if (e.key === 'Escape') close(); else if (e.key === 'ArrowRight') show(i + 1); else if (e.key === 'ArrowLeft') show(i - 1); else zoom.key(e); };
  zoom = photoZoom(dlg, (d) => show(i + d));
  dlg.addEventListener('click', (e) => {
    if (e.target === dlg || e.target.closest('[data-galclose]')) return close();
    const s = e.target.closest('[data-gstep]'); if (s) return show(i + +s.dataset.gstep);
    const t = e.target.closest('[data-gi]'); if (t) show(+t.dataset.gi);
  });
  document.addEventListener('keydown', key);
  document.body.appendChild(dlg); show(start); dlg.querySelector('.gal-x').focus();
}

document.addEventListener('click', (e) => {
  const g = e.target.closest('[data-gallery]'); if (g) { openGallery(g.dataset.gallery, +g.dataset.gstart || 0); return; }
  const cv = e.target.closest('[data-carview]'); if (cv) { e.preventDefault(); carCredits().then((cs) => cs.length && openCarViewer(cs, +cv.dataset.carview || 0)); return; }
  const s = e.target.closest('[data-rscroll]');
  if (s) { const row = s.parentElement.querySelector('.routes'); row.scrollBy({ left: +s.dataset.rscroll * row.clientWidth * 0.8, behavior: 'smooth' }); }
});

export function inclBox(rc) {
  return `<div class="grid g2 incl">
    <div class="card"><h3 class="mb">✅ Included in the fare</h3><ul class="ticks">
      <li>AC Maruti Suzuki Dzire with dashcam and GPS</li><li>Police-verified, experienced driver</li><li>Fuel (CNG / petrol)</li>
      <li>Driver allowance (outstation, as per trip)</li><li>GST ${rc.gstPct}% – the price you see is the price you pay</li><li>Live tracking link and GST invoice</li></ul></div>
    <div class="card"><h3 class="mb">➕ Not included (paid at actuals)</h3><ul class="crosses">
      <li>Toll charges (FASTag)</li><li>Parking and airport entry (${inr(rc.airportCharge)} added automatically for airport trips)</li><li>Interstate permit / state entry tax</li>
      <li>Monument entry fees and personal expenses</li><li>Waiting after ${rc.waitingFreeMin} min: ${inr(rc.waitingPerMin)}/min (${inr(rc.waitingPerMin * 60)}/hr)</li>
      <li>Night charge ${inr(rc.nightCharge)} for pickups ${rc.nightStartHour}:00–0${rc.nightEndHour}:00</li></ul></div></div>`;
}


// Real photos of the Maruti Suzuki Dzire (free-licence, Wikimedia Commons) – credits in public/img/car/credits.json
let carCreditsP = null;
export const carCredits = () => (carCreditsP ||= fetch('/img/car/credits.json', { cache: 'no-store' }).then((r) => r.json()).catch(() => []));
const creditHtml = (c) => (!c ? '' : c.own ? `<b>${esc(c.caption)}</b> · 📷 real photo of our Shubh-Travel cab` : `<b>${esc(c.caption)}</b> · Shubh-Travel · <a class="credit-link" href="#/credits">ⓘ Photo credit</a>`);
function fillCarCredits() {
  carCredits().then((cs) => document.querySelectorAll('[data-carcredit]').forEach((el) => { el.innerHTML = creditHtml(cs[+el.dataset.carcredit]); }));
}
const carPhoto = (n = 0, extra = '') => `<figure class="car-photo ${extra}"><img src="/img/car/cab-${n + 1}.webp" alt="Maruti Suzuki Dzire" loading="lazy"><figcaption class="small muted" data-carcredit="${n}"></figcaption></figure>`;

// Full-screen photo viewer for the car photos: large image, ← → arrows, thumbnails, keyboard and swipe
function openCarViewer(cs, start = 0) {
  let i = start;
  const dlg = document.createElement('div');
  dlg.className = 'gal'; dlg.setAttribute('role', 'dialog'); dlg.setAttribute('aria-modal', 'true'); dlg.setAttribute('aria-label', 'Photos of our car');
  const arrow = (dir, d) => `<button type="button" class="gal-arrow ${dir}" data-cstep="${dir === 'l' ? -1 : 1}" aria-label="${dir === 'l' ? 'Previous' : 'Next'} photo"><svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="${d}" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg></button>`;
  dlg.innerHTML = `<div class="gal-box">
    <div class="gal-head"><div><div class="small muted">Our car</div><b>${esc(state.config.car.name)}</b> <span class="small muted">· real photos of our Shubh-Travel cab</span></div>
      <div class="row"><a class="btn btn-sm" href="#/book" data-cclose>Book this car →</a><button type="button" class="gal-x" data-cclose aria-label="Close">✕</button></div></div>
    <div class="gal-main">${arrow('l', 'M15 5l-7 7 7 7')}<img class="gal-photo" alt="">${arrow('r', 'M9 5l7 7-7 7')}</div>
    <div class="gal-cap"></div>
    <div class="gal-thumbs">${cs.map((p, n) => `<button type="button" data-ci="${n}" aria-label="${esc(p.caption)}"><img src="/img/car/${esc(p.file.replace('.webp', '-s.webp'))}" alt="" loading="lazy"></button>`).join('')}</div></div>`;
  let zoom = null;
  const show = (n) => {
    i = (n + cs.length) % cs.length; const p = cs[i], im = dlg.querySelector('.gal-photo'); zoom?.reset();
    im.src = '/img/car/' + p.file; im.alt = p.caption;
    dlg.querySelector('.gal-cap').innerHTML = `<b>${esc(p.caption)}</b> <span class="small muted">· ${i + 1}/${cs.length}</span>`;
    dlg.querySelectorAll('[data-ci]').forEach((b) => b.classList.toggle('on', +b.dataset.ci === i));
  };
  const close = () => { dlg.remove(); document.removeEventListener('keydown', key); };
  const key = (e) => { if (e.key === 'Escape') close(); else if (e.key === 'ArrowRight') show(i + 1); else if (e.key === 'ArrowLeft') show(i - 1); else zoom.key(e); };
  zoom = photoZoom(dlg, (d) => show(i + d));
  dlg.addEventListener('click', (e) => {
    if (e.target === dlg || e.target.closest('[data-cclose]')) return close();
    const s = e.target.closest('[data-cstep]'); if (s) return show(i + +s.dataset.cstep);
    const t = e.target.closest('[data-ci]'); if (t) show(+t.dataset.ci);
  });
  document.addEventListener('keydown', key);
  document.body.appendChild(dlg); show(start); dlg.querySelector('.gal-x').focus();
}

// ---------- Home ----------
export function renderHome(main) {
  const c = state.config;
  main.innerHTML = `<section class="hero"><div class="hero-in">
    <div>
      <span class="pill">🚖 Now serving ${esc(c.business.serviceArea)}</span>
      <h1 class="mt">Book a GPS-tracked Car in Delhi NCR</h1>
      <p class="lead">Instant fare from your pickup & drop, OTP-verified booking, UPI payment, live route tracking and a GST invoice for every trip.</p>
      <div class="pills"><span class="pill">✓ Prices include GST</span><span class="pill">✓ Verified ID</span><span class="pill">✓ Live GPS</span><span class="pill">✓ 24×7 support</span></div>
    </div>
    <form class="card" id="quick">
      <h3 class="mb">Get your car fare</h3>
      <div class="seg qtabs mb" role="group" aria-label="Trip type"><button type="button" data-qt="oneway" class="on">One way</button><button type="button" data-qt="roundtrip">Round trip</button><button type="button" data-qt="airport">✈️ Airport</button><button type="button" data-qt="rental">Hourly</button></div>
      <div class="grid">
        <label class="f"><span id="qfl">Pickup</span><div class="ac"><input id="qf" autocomplete="off" placeholder="Area, landmark or address…"></div></label>
        <label class="f" data-hide="airport rental">Drop<div class="ac"><input id="qt" autocomplete="off" placeholder="Where to? e.g. Gurugram, Noida"></div></label>
        <div class="stops" data-hide="airport rental" id="qstops"></div>
        <button type="button" class="linkbtn small" data-hide="airport rental" id="qaddstop" style="justify-self:start">+ Add a stop on the way</button>
        <button type="button" class="swap-air" data-only="airport" hidden id="qswap" aria-label="Swap pickup and drop">⇅ Swap pickup / drop</button>
        <label class="f" data-only="airport" hidden id="qtermL"><span id="qtl">Drop · IGI Airport terminal</span><select id="qterm">${c.rateCard.airport.terminals.map((t) => `<option value="${t.key}">${esc(t.name)} – ${esc(t.note)}</option>`).join('')}</select></label>
        <label class="f" data-only="rental" hidden>Package<select id="qpkg">${c.rateCard.rentalPackages.map((p) => `<option value="${p.key}" ${p.key === '8h80' ? 'selected' : ''}>${p.hours} hrs / ${p.km} km – ${inr(p.price)}</option>`).join('')}</select></label>
        <div class="f"><span>Pickup date & time (IST)</span><div id="qw"></div></div>
        <div class="grid g2 qpax"><label class="f">Adults <span class="hint">12+ yrs</span><select id="qad">${[1, 2, 3, 4].map((n) => `<option>${n}</option>`).join('')}</select></label>
          <label class="f">Children <span class="hint">0–11 yrs</span><select id="qch">${[0, 1, 2, 3].map((n) => `<option>${n}</option>`).join('')}</select></label></div>
        <div class="child-ages" id="qages"></div>
        <button class="btn btn-block" type="submit">See fare & book →</button>
      </div>
      <p class="small muted mt">or call <a href="tel:${esc(c.business.phone)}">${esc(c.business.phone)}</a> to book by phone</p>
    </form>
  </div></section>
  <section class="wrap">
    <h2 class="sec-title">Why ride with Shubh-Travel</h2><p class="sec-sub">Built for safety and transparency from the first tap to the final invoice.</p>
    <div class="features">
      <div class="feature"><div class="ic">🧮</div><h3>Auto fare calculation</h3><p>Real road distance & time between your source and destination, with night, airport and luggage rules shown line by line.</p></div>
      <div class="feature"><div class="ic">🛰️</div><h3>Live GPS tracking</h3><p>Every Dzire has GPS. Follow your cab on the map, see the planned route and the path driven.</p></div>
      <div class="feature"><div class="ic">🔐</div><h3>OTP + ID verified</h3><p>Mobile & email verified by OTP; one government ID per booking for passenger safety.</p></div>
      <div class="feature"><div class="ic">📲</div><h3>UPI payment</h3><p>Scan the QR or open your UPI app. Booking is confirmed once payment is verified.</p></div>
      <div class="feature"><div class="ic">🧾</div><h3>GST invoice</h3><p>Downloadable tax invoice for every trip – ideal for office reimbursements.</p></div>
      <div class="feature"><div class="ic">🧳</div><h3>Luggage & passenger record</h3><p>We record who travels and what bags are loaded, so nothing goes missing.</p></div>
      <div class="feature"><div class="ic">⏱️</div><h3>Car on rent by the hour</h3><p>${c.rateCard.rentalPackages.map((p) => `${p.hours} hrs · ${p.km} km`).join(', ')} packages with driver from ${inr(c.rateCard.rentalPackages[0].price)}. Extra km ${inr(c.rateCard.rentalExtraKm)}/km and extra hour ${inr(c.rateCard.rentalExtraHour)}/hr beyond the package.</p></div>
      <div class="feature"><div class="ic">🏢</div><h3>Corporate accounts</h3><p>Company travel desk, employee bookings, GST invoices in your company's name and one monthly bill. <a href="#/company">Details</a></p></div>
      <div class="feature"><div class="ic">📹</div><h3>Dashcam on board</h3><p>Every cab has a dashcam recording the road ahead and the cabin, for your safety and quick help if anything goes wrong.</p></div>
      <div class="feature"><div class="ic">🎵</div><h3>Company-fitted music system</h3><p>Play your own music over Bluetooth or USB, or listen to FM radio, through the factory-fitted speakers.</p></div>
    </div>
    ${OUTSTATION_ENABLED ? '<h2 class="sec-title mt2">Popular outstation routes</h2><p class="sec-sub">Fixed one-way prices, GST included – no login needed to see your fare.</p>' : ''}
    ${routeCards(c.rateCard)}
    <h2 class="sec-title mt2">What's included</h2>
    ${inclBox(c.rateCard)}
    <div class="p-band mt2">
      <a class="p-band-card" href="#/attach-car"><span>🚘</span><div><b>Own a Dzire? Attach your car</b><small>Steady trips for quality commercial cars in Delhi NCR</small></div><em>Apply →</em></a>
      <a class="p-band-card" href="#/drive"><span>🧑‍✈️</span><div><b>Drive with Shubh-Travel</b><small>Verified, trained drivers only – free 40-hour training</small></div><em>Apply →</em></a>
    </div>
    <h2 class="sec-title mt2">How booking works</h2>
    <ol class="steps-how mt">
      <li><b>Enter trip</b><br><span class="small muted">Pickup, drop, time, passengers & luggage</span></li>
      <li><b>See fare</b><br><span class="small muted">Auto-calculated from route distance</span></li>
      <li><b>Add details</b><br><span class="small muted">Passengers, mobile, email & ID card</span></li>
      <li><b>Verify OTP</b><br><span class="small muted">Sent to your mobile & email</span></li>
      <li><b>Pay by UPI</b><br><span class="small muted">Get confirmation & invoice</span></li>
      <li><b>Track trip</b><br><span class="small muted">Live map & itinerary</span></li>
    </ol>
    <div class="card mt2 car-hero">${carPhoto(0)}
      <div><h2>Maruti Suzuki Dzire</h2><p class="muted mt">Comfortable AC sedan for 4 passengers with ${c.car.luggage.large} large + ${c.car.luggage.small} small bags. City fares from ${inr(c.rateCard.minFare)}.</p>
      <div class="row mt"><a class="btn" href="#/fleet">View car details</a><a class="btn btn-ghost" href="#/fares">Fare chart</a></div></div></div>
  </section>`;
  fillCarCredits();
  const q = { from: null, to: null, tt: 'oneway', dir: 'to', stops: [] };
  const drawStops = () => {
    $('#qstops').innerHTML = q.stops.map((st, i) => `<div class="stop-row"><span class="stop-no">${i + 1}</span><div class="ac" style="flex:1"><input data-qstop="${i}" autocomplete="off" placeholder="Stop ${i + 1} on the way" value="${esc(st?.name || '')}"></div><button type="button" class="stop-x" data-qdel="${i}" aria-label="Remove stop">✕</button></div>`).join('');
    $$('[data-qstop]').forEach((inp) => placeInput(inp, (p) => { q.stops[+inp.dataset.qstop] = p; }));
    $$('[data-qdel]').forEach((b) => b.onclick = () => { q.stops.splice(+b.dataset.qdel, 1); drawStops(); });
    $('#qaddstop').hidden = q.stops.length >= (c.rateCard.maxStops || 3) || ['airport', 'rental'].includes(q.tt);
  };
  placeInput($('#qf'), (p) => (q.from = p));
  placeInput($('#qt'), (p) => (q.to = p));
  const w = dateTimePicker($('#qw'), { value: toLocalInput(new Date(Date.now() + 2 * 3600000)), label: 'Pickup date & time' });
  const form = $('#quick');
  const show = () => {
    form.querySelectorAll('[data-qt]').forEach((b) => b.classList.toggle('on', b.dataset.qt === q.tt));
    form.querySelectorAll('[data-qdir]').forEach((b) => b.classList.toggle('on', b.dataset.qdir === q.dir));
    form.querySelectorAll('[data-only]').forEach((x) => { x.hidden = x.dataset.only !== q.tt; });
    form.querySelectorAll('[data-hide]').forEach((x) => { x.hidden = x.dataset.hide.split(' ').includes(q.tt); });
    $('#qfl').textContent = q.tt === 'airport' ? (q.dir === 'to' ? '🛫 Pickup address' : '🛬 Drop address') : 'Pickup';
    // Airport: pickup and drop together in travel order – address → terminal (to airport) or terminal → address (from airport)
    const fl = $('#qf').closest('label');
    if (q.dir === 'to') fl.after($('#qswap'), $('#qtermL')); else fl.before($('#qtermL'), $('#qswap'));
    $('#qtl').textContent = q.dir === 'to' ? '✈️ Drop · IGI Airport terminal' : '✈️ Pickup · IGI Airport terminal';
  };
  form.addEventListener('click', (e) => {
    const t = e.target.closest('[data-qt]'); if (t) { q.tt = t.dataset.qt; show(); return; }
    if (e.target.closest('#qswap')) { q.dir = q.dir === 'to' ? 'from' : 'to'; show(); }
  });
  const ageSel = (i) => `<label class="f">Child ${i + 1} age<select data-qage="${i}"><option value="">Age</option>${Array.from({ length: CHILD_MAX_AGE + 1 }, (_, a) => `<option value="${a}">${a === 0 ? 'Under 1' : `${a} yr${a > 1 ? 's' : ''}`}</option>`).join('')}</select></label>`;
  const paxChange = () => {
    const ad = +$('#qad').value, ch = +$('#qch').value;
    if (ad + ch > 4) { $('#qch').value = String(4 - ad); toast('Max 4 passengers including children', true); }
    const n = +$('#qch').value, cur = $$('[data-qage]').map((s) => s.value);
    $('#qages').innerHTML = Array.from({ length: n }, (_, i) => ageSel(i)).join('');
    $$('[data-qage]').forEach((s, i) => { if (cur[i] != null) s.value = cur[i]; });
  };
  $('#qad').onchange = paxChange; $('#qch').onchange = paxChange;
  $('#qaddstop').onclick = () => { if (q.stops.length >= (c.rateCard.maxStops || 3)) return toast('Up to 3 stops', true); q.stops.push(null); drawStops(); $(`[data-qstop="${q.stops.length - 1}"]`)?.focus(); };
  form.onsubmit = (e) => {
    e.preventDefault();
    const childAges = $$('[data-qage]').map((s) => s.value);
    if (childAges.some((a) => a === '')) return toast('Choose each child’s age', true);
    const pax = { adults: +$('#qad').value, childAges: childAges.map(Number), paxCount: +$('#qad').value + childAges.length };
    if (!q.from) return toast(q.tt === 'airport' ? 'Pick your address from the suggestions' : 'Pick the pickup from the suggestions', true);
    if (!['airport', 'rental'].includes(q.tt) && !q.to) return toast('Pick the drop from the suggestions', true);
    if (!w.valid) return toast('Choose a pickup time at least 30 minutes from now', true);
    const base = { tripType: q.tt, pickupAt: w.value, ...pax };
    if (q.tt === 'airport') prefillTrip({ ...base, airportDir: q.dir, terminal: $('#qterm').value, from: q.dir === 'to' ? q.from : null, to: q.dir === 'from' ? q.from : null });
    else if (q.tt === 'rental') prefillTrip({ ...base, from: q.from, to: null, rentalPackage: $('#qpkg').value });
    else {
      if (q.stops.some((st) => !st)) return toast('Pick each stop from the suggestions, or remove it', true);
      prefillTrip({ ...base, from: q.from, to: q.to, stops: q.stops });
    }
    location.hash = '#/book';
  };
}

// ---------- Fleet ----------
export function renderFleet(main) {
  const c = state.config, rc = c.rateCard;
  main.innerHTML = `<div class="wrap">
    <h1 class="sec-title">Our car: ${esc(c.car.name)}</h1><p class="sec-sub">Every cab is GPS-equipped, sanitised, and driven by a police-verified driver.</p>
    <div class="card car-hero"><div>${carPhoto(0, 'car-main')}<div class="car-thumbs"></div></div>
      <div><div class="spec">
        <div><b>4 + 1</b><span>Passengers + driver</span></div>
        <div><b>${rc.luggage.large} L + ${rc.luggage.small} S</b><span>Free luggage (≈378 L boot)</span></div>
        <div><b>AC</b><span>Climate control</span></div>
        <div><b>CNG / Petrol</b><span>Fuel</span></div>
        <div><b>GPS</b><span>Live tracking + route history</span></div>
        <div><b>Dashcam</b><span>Front road + cabin recording</span></div>
        <div><b>Music</b><span>Company-fitted · Bluetooth / USB / FM</span></div>
        <div><b>${inr(rc.perKm)}/km</b><span>City rate after ${rc.includedKm} km</span></div>
      </div>
      <a class="btn mt" href="#/book">Book this car</a></div></div>
    <div class="grid g2 mt">
      <div class="card"><h3 class="mb">Features</h3><ul style="padding-left:18px">${c.car.features.map((f) => `<li>${esc(f)}</li>`).join('')}</ul></div>
      <div class="card"><h3 class="mb">Good to know</h3><ul style="padding-left:18px" class="small">
        <li>Max ${rc.seats} passengers in total – every child and baby counts as a passenger (commercial rule). Child seat on request.</li>
        <li>Large bag = check-in suitcase 24" or bigger; medium = cabin trolley; small = backpack/handbag.</li>
        <li>Up to 2 extra bags carried on a roof carrier at ${inr(rc.extraLuggagePerBag)} per bag.</li>
        <li>Free waiting ${rc.waitingFreeMin} min; then ${inr(rc.waitingPerMin)}/min.</li>
        <li>Pets, smoking and alcohol are not allowed in the cab.</li></ul></div>
    </div></div>`;
  fillCarCredits();
  carCredits().then((cs) => {
    const box = main.querySelector('.car-thumbs'); if (!box) return;
    box.innerHTML = cs.map((p, n) => `<button type="button" data-carthumb="${n}" class="${n ? '' : 'on'}" title="${esc(p.caption)}" aria-label="${esc(p.caption)}"><img src="/img/car/${esc(p.file.replace('.webp', '-s.webp'))}" alt="" loading="lazy"></button>`).join('');
    box.querySelectorAll('img').forEach((im) => { im.onerror = () => im.closest('button')?.remove(); });
    const mainImg = main.querySelector('.car-main img');
    let cur = 0;
    mainImg.classList.add('zoomable'); mainImg.title = 'Click to see large photos';
    mainImg.insertAdjacentHTML('afterend', '<span class="zoom-hint" aria-hidden="true">🔍 Tap to enlarge</span>');
    mainImg.onclick = () => openCarViewer(cs, cur);
    mainImg.onerror = () => { if (!/cab-1\.webp$/.test(mainImg.src)) { mainImg.src = '/img/car/cab-1.webp'; main.querySelector('.car-main [data-carcredit]').dataset.carcredit = 0; fillCarCredits(); } };
    box.onclick = (e) => {
      const b = e.target.closest('[data-carthumb]'); if (!b) return;
      const n = +b.dataset.carthumb, fig = main.querySelector('.car-main'); cur = n;
      fig.querySelector('img').src = '/img/car/' + cs[n].file; fig.querySelector('img').alt = 'Maruti Suzuki Dzire – ' + cs[n].caption;
      fig.querySelector('[data-carcredit]').dataset.carcredit = n; fillCarCredits();
      box.querySelectorAll('[data-carthumb]').forEach((x) => x.classList.toggle('on', x === b));
    };
  });
}

// ---------- Fares ----------
export function renderFares(main) {
  const rc = state.config.rateCard;
  main.innerHTML = `<div class="wrap">
    <h1 class="sec-title">Fare chart & calculator</h1><p class="sec-sub">All prices include ${rc.gstPct}% GST. Fares are calculated automatically from the road distance and drive time between your pickup and drop.</p>
    ${OUTSTATION_ENABLED ? '<h2 class="mb">Popular routes from Delhi NCR</h2>' : ''}
    ${routeCards(rc)}
    <div class="${OUTSTATION_ENABLED ? 'grid g2 ' : ''}mt">
      <div class="card"><h3 class="mb">City trips${OUTSTATION_ENABLED ? ` (up to ${rc.outstationThresholdKm} km)` : ' (Delhi NCR)'}</h3>
        <dl class="kv"><dt>Base fare</dt><dd>${inr(rc.baseFare)} (first ${rc.includedKm} km)</dd><dt>Per km</dt><dd>${inr(rc.perKm)}</dd><dt>Ride time</dt><dd>${inr(rc.perMinute)}/min</dd><dt>Minimum fare</dt><dd>${inr(rc.minFare)}</dd>
        <dt>Night (${rc.nightStartHour}:00–0${rc.nightEndHour}:00)</dt><dd>+${inr(rc.nightCharge)}</dd><dt>Airport</dt><dd>+${inr(rc.airportCharge)} entry/parking</dd></dl></div>
      ${OUTSTATION_ENABLED ? `<div class="card"><h3 class="mb">Outstation (over ${rc.outstationThresholdKm} km or round trip)</h3>
        <dl class="kv"><dt>Per km</dt><dd>${inr(rc.outstationPerKm)}</dd><dt>Round trip minimum</dt><dd>${rc.outstationMinKm} km / day</dd><dt>Driver allowance</dt><dd>${inr(rc.driverAllowancePerDay)} / day (one way: per ${rc.drivingHoursPerDay} h of driving)</dd><dt>Night pickup</dt><dd>+${inr(rc.nightCharge)}</dd><dt>Tolls, state tax, parking</dt><dd>At actuals</dd></dl></div>` : ''}
    </div>
    <div class="mt">${inclBox(rc)}</div>
    <div class="card mt"><h3 class="mb">Hourly rental – car + driver on rent</h3><p class="small muted mb">Within Delhi NCR. Keep the car and driver for meetings, shopping, weddings or a city tour.</p>
      <div class="pkgs">${rc.rentalPackages.map((p) => `<a class="pkg" href="#/book"><b>${p.hours} hrs · ${p.km} km</b><span>${p.hours} hours and ${p.km} km included</span><strong>${inr(p.price)}</strong><small>incl. ${rc.gstPct}% GST</small><span class="pkg-x">Above ${p.km} km: <b>${inr(rc.rentalExtraKm)}/km</b><br>Above ${p.hours} hrs: <b>${inr(rc.rentalExtraHour)}/hr</b></span></a>`).join('')}</div>
      <p class="small mt"><b>More than the package km?</b> ${inr(rc.rentalExtraKm)} is added for every extra km. <b>More than the package hours?</b> ${inr(rc.rentalExtraHour)} is added per extra hour (first ${rc.rentalGraceMin} min free). Example: 8 hrs · 80 km package used for 95 km and 9 hrs 30 min = ${inr(rc.rentalPackages.find((x) => x.key === '8h80').price)} + 15 km × ${inr(rc.rentalExtraKm)} + 2 hrs × ${inr(rc.rentalExtraHour)} = ${inr(rc.rentalPackages.find((x) => x.key === '8h80').price + 15 * rc.rentalExtraKm + 2 * rc.rentalExtraHour)} (GST included). Driver night allowance ${inr(rc.rentalNightAllowance)} if the rental runs into ${rc.nightStartHour}:00–0${rc.nightEndHour}:00 · airport entry ${inr(rc.airportCharge)}.</p></div>
    <div class="card mt"><h3 class="mb">✈️ Airport transfers – IGI T1, T2, T3</h3><p class="small muted mb">Fixed price by distance, GST and airport entry/parking included. Pickups from the airport include ${rc.airport.freeWaitPickupMin} min free waiting; give your flight number and we track it.</p>
      <dl class="kv">${rc.airport.slabs.map((s, i) => `<dt>${i ? `${rc.airport.slabs[i - 1].upToKm}–${s.upToKm} km` : `Up to ${s.upToKm} km`}</dt><dd>${inr(s.price)}</dd>`).join('')}<dt>Beyond ${rc.airport.slabs[rc.airport.slabs.length - 1].upToKm} km</dt><dd>+${inr(rc.airport.extraPerKm)}/km</dd><dt>Night pickup</dt><dd>+${inr(rc.nightCharge)}</dd></dl>
      <a class="btn btn-sm mt" href="#/book?tt=airport">Book an airport cab →</a></div>
    ${CORPORATE_ENABLED ? `<div class="card mt"><h3 class="mb">Corporate / company accounts</h3><p class="small">Companies get a travel-desk login, employee bookings without paying each time, GST invoices in the company's name and one monthly statement. <a href="#/company">Learn more</a>.</p></div>` : ''}
    <div class="card mt"><h3 class="mb">Formula</h3>
      <p class="small"><b>City:</b> max(Base + (km − ${rc.includedKm}) × ${inr(rc.perKm)} + minutes × ${inr(rc.perMinute)}, ${inr(rc.minFare)}) → +night ${inr(rc.nightCharge)} → +airport → +extra luggage. GST is already included.</p>
      ${OUTSTATION_ENABLED ? `<p class="small mt"><b>Outstation:</b> billable km × ${inr(rc.outstationPerKm)} + driver allowance → +night ${inr(rc.nightCharge)} → +airport → +extra luggage. GST is already included. Round trip billable km = max(2 × distance, ${rc.outstationMinKm} × days). One way to a popular route: the fixed route price (per-km only if your route is more than ${rc.routeKmTolerancePct}% longer).</p>` : ''}
    </div>
    <div class="card mt"><h3 class="mb">Try the calculator</h3><p class="small muted">Use the booking page – it shows the full breakdown and map before you commit anything.</p><a class="btn mt" href="#/book">Open fare calculator</a></div>
  </div>`;
}

// ---------- My bookings ----------
export async function renderMy(main) {
  if (!custUser()) { location.hash = '#/login?next=/my'; return; }
  const me = custUser();
  main.innerHTML = `<section class="my-hero"><div class="my-hero-in">
      <div><p class="small" style="opacity:.85">My account</p><h1>Hi ${esc((me.name || '').split(' ')[0] || 'there')} 👋</h1>
        <p style="opacity:.9">Your trips, live tracking and GST invoices – all in one place.</p></div>
      <div class="my-quick">
        <a href="#/book?tt=oneway"><span>🚖</span>One way</a><a href="#/book?tt=airport"><span>✈️</span>Airport</a>
        <a href="#/book?tt=rental"><span>⏱️</span>Hourly</a><a href="#/book?tt=roundtrip"><span>🔁</span>Round trip</a>
      </div></div></section>
    <div class="wrap">
      <div class="my-stats" id="mstats"></div>
      <div class="row between mb"><h2>My bookings</h2><a class="btn btn-sm" href="#/book">+ New booking</a></div>
      <div id="mlist"><div class="card"><span class="spinner"></span> Loading your trips…</div></div>
    </div>`;
  const tripLabel = (b) => ({ airport: '✈️ Airport', rental: '⏱️ Hourly rental', roundtrip: '🔁 Round trip' }[b.tripType] || '🚖 One way');
  try {
    const rows = await api('/api/me/bookings');
    const now = Date.now();
    const upcoming = rows.filter((b) => Date.parse(b.pickupAt) > now && !['cancelled', 'completed'].includes(b.status)).length;
    const done = rows.filter((b) => b.status === 'completed').length;
    $('#mstats').innerHTML = `<div class="my-stat"><b>${rows.length}</b><span>Total bookings</span></div><div class="my-stat"><b>${upcoming}</b><span>Upcoming</span></div><div class="my-stat"><b>${done}</b><span>Completed</span></div><div class="my-stat"><b>${rows.filter((b) => b.invoiceNo).length}</b><span>GST invoices</span></div>`;
    $('#mlist').innerHTML = rows.length ? `<div class="my-list">${rows.map((b) => {
      const payNow = b.billing !== 'company' && b.paymentStatus !== 'paid' && ['payment_pending'].includes(b.status);
      const d = new Date(b.pickupAt);
      return `<article class="my-card ${Date.parse(b.pickupAt) > now ? 'up' : ''}">
        <div class="my-date"><b>${d.toLocaleDateString('en-IN', { day: '2-digit', timeZone: 'Asia/Kolkata' })}</b><span>${d.toLocaleDateString('en-IN', { month: 'short', timeZone: 'Asia/Kolkata' })}</span><small>${d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' })}</small></div>
        <div class="my-body">
          <div class="row" style="gap:8px;flex-wrap:wrap">${statusBadge(b.status, b.statusLabel)}<span class="small muted">${tripLabel(b)} · ${esc(b.id)}</span></div>
          <div class="my-route"><span class="dot g"></span>${esc(b.pickup)}<br><span class="dot r"></span>${esc(b.drop)}</div>
        </div>
        <div class="my-side"><strong>${inr(b.total)}</strong>
          <div class="my-actions">${payNow ? `<a class="btn btn-sm" href="#/booking/${esc(b.id)}">Pay now</a>` : ''}<a class="btn btn-sm ${payNow ? 'btn-ghost' : ''}" href="#/booking/${esc(b.id)}">${['assigned', 'on_trip'].includes(b.status) ? 'Track live' : 'View'}</a>${b.invoiceNo ? `<a class="btn btn-sm btn-ghost" href="#/invoice/${esc(b.id)}">🧾 Invoice</a>` : ''}</div></div>
      </article>`;
    }).join('')}</div>`
      : `<div class="card my-empty"><img src="/img/car/cab-1-s.webp" alt="" loading="lazy"><div><h3>No trips yet</h3><p class="muted mt">Book your first ride – airport, one way, round trip or hourly. Prices include GST.</p><div class="row mt"><a class="btn" href="#/book">Book a car</a><a class="btn btn-ghost" href="#/fares">See fares</a></div></div></div>`;
  } catch (e) { if (e.status === 401) { location.hash = '#/login?next=/my'; return; } $('#mlist').innerHTML = `<div class="alert err">${esc(e.message)}</div>`; }
}

// ---------- Booking detail / itinerary / live tracking ----------
let pollTimer = null;
export function stopPolling() { clearInterval(pollTimer); pollTimer = null; }

export async function renderBooking(main, id) {
  const admin = !!store.get('adminToken');
  if (!custUser() && !admin) { location.hash = `#/login?next=/booking/${encodeURIComponent(id)}`; toast('Please log in to see your booking', true); return; }
  main.innerHTML = '<div class="wrap"><span class="spinner"></span> Loading booking…</div>';
  let b;
  try { b = await api(`/api/bookings/${id}`, { admin }); }
  catch (e) {
    if (e.status === 401 && !admin) { location.hash = `#/login?next=/booking/${encodeURIComponent(id)}`; return; }
    main.innerHTML = `<div class="wrap"><div class="alert err">${esc(e.message)}</div><a href="#/my">Back to my bookings</a></div>`; return;
  }
  const biz = state.config.business;
  const g = { M: 'Male', F: 'Female', O: 'Other' };
  const canCancel = !['on_trip', 'completed', 'cancelled'].includes(b.status);
  main.innerHTML = `<div class="wrap">
    <div class="row between"><div><h1 class="sec-title">Trip itinerary</h1><p class="muted">Booking <b>${esc(b.id)}</b> · ${statusBadge(b.status, b.statusLabel)}</p></div>
      <div class="row no-print">${b.invoiceNo ? `<a class="btn btn-acc btn-sm" href="#/invoice/${esc(b.id)}">🧾 Invoice</a>` : ''}<a class="btn btn-ghost btn-sm" href="tel:${esc(biz.phone)}">📞 Call</a>${b.status === 'payment_pending' ? `<button class="btn btn-sm" id="payNow">Pay now</button>` : ''}</div></div>
    ${b.billing === 'company' ? `<div class="alert info">🏢 Billed to <b>${esc(b.company?.name || 'your company')}</b> – included in the company's monthly statement. Nothing to pay now.</div>` : ''}
    ${b.rental?.extras?.status === 'due' ? `<div class="alert warn">Extra charges for this rental: <b>${inr(b.rental.extras.total)}</b> (${esc(b.rental.extras.lines.map((l) => l.note).join('; '))}). <button class="btn btn-sm" id="payExtra">Pay ${inr(b.rental.extras.total)} by UPI</button></div>` : ''}
    ${b.status === 'payment_review' ? '<div class="alert info">We received your payment reference and are verifying it. You will get confirmation and invoice shortly.</div>' : ''}
    ${b.status === 'otp_pending' ? '<div class="alert warn">This booking is not verified yet. Please complete OTP verification from the booking page or call us.</div>' : ''}
    <div class="book-layout mt">
      <div>
        <div class="card"><div class="row between mb"><h3>Live tracking</h3><span id="liveTag" class="small muted"></span></div>
          <div id="tmap" class="map tall"></div><div id="tinfo" class="small mt"></div></div>
        ${b.rental ? `<div class="card"><h3 class="mb">Hourly rental</h3><dl class="kv"><dt>Package</dt><dd>${esc(b.rental.label)} (car + driver)</dd><dt>If exceeded</dt><dd>${inr(state.config.rateCard.rentalExtraKm)} per km above ${b.rental.km} km · ${inr(state.config.rateCard.rentalExtraHour)} per hour above ${b.rental.hours} hrs</dd><dt>Starts</dt><dd>${esc(fmtDT(b.pickupAt))}</dd>
          ${b.rental.actualKm != null ? `<dt>Used</dt><dd>${b.rental.actualKm} km · ${b.rental.actualHours} h</dd>` : ''}
          ${b.rental.extras ? `<dt>Extra charges</dt><dd>${b.rental.extras.total ? `${inr(b.rental.extras.total)} – ${esc({ due: 'due', paid: 'paid', billed: 'billed to company', none: '' }[b.rental.extras.status] || b.rental.extras.status)}` : 'None'}</dd>` : ''}</dl>
          ${b.rental.extras?.lines?.length ? `<ul class="small mt">${b.rental.extras.lines.map((l) => `<li>${esc(l.label)}: ${esc(l.note)} – ${inr(l.amount)}</li>`).join('')}</ul>` : ''}</div>` : ''}
        <div class="card"><h3 class="mb">Route itinerary</h3>
          <ul class="itin"><li>🟢 <div><b>Pickup</b><br>${esc(b.pickup.name)}<br><span class="small muted">${esc(fmtDT(b.pickupAt))}</span></div></li>
          ${(b.route?.steps || []).map((s) => `<li>↪ <div>${esc(s.maneuver.replace(/^(\w)/, (m) => m.toUpperCase()))} – ${esc(s.name)}</div><span class="km">${s.km} km</span></li>`).join('')}
          ${(b.route?.stops || []).map((s, i) => `<li>🟣 <div><b>Stop ${i + 1}</b><br>${esc(s.name)}</div></li>`).join('')}
          <li>🔴 <div><b>Drop</b><br>${esc(b.drop.name)}<br><span class="small muted">${b.rental ? 'Final drop point (rental)' : `${b.distanceKm} km · ~${mins(b.durationMin)} drive${b.tripType === 'roundtrip' ? ` · round trip, ${b.days} day(s)` : ''}`}</span></div></li>
          ${b.fare?.airport ? `<li>✈️ <div><b>Airport transfer – ${b.fare.airport.dir === 'to' ? 'to' : 'from'} ${esc(b.fare.airport.terminalName)}</b><br><span class="small muted">${b.fare.airport.flight ? `Flight ${esc(b.fare.airport.flight)} · ` : ''}${b.fare.airport.freeWaitMin} min free waiting</span></div></li>` : ''}</ul></div>
      </div>
      <aside>
        ${b.live && !['cancelled'].includes(b.status) ? (() => {
          const url = location.origin + b.live.path;
          const text = `Track my ${state.config.business.name} cab live (booking ${b.id}, pickup ${fmtDT(b.pickupAt)}): ${url}`;
          const st = { scheduled: `<span class="badge">Starts ${esc(fmtDT(b.live.activeFrom))}</span>`, active: '<span class="badge ok">● Active now</span>', ended: '<span class="badge">Ended</span>', unconfirmed: '<span class="badge warn">After confirmation</span>' }[b.live.state] || '';
          return `<div class="card no-print"><div class="row between mb"><h3>Live tracking link</h3>${st}</div>
            <p class="small muted">Share with family, your company or anyone picking you up. It shows the cab on a map from <b>${b.live.leadMin} minutes before pickup</b> until the trip ends, then stops working. No login needed.${b.live.sentAt ? ` Sent by SMS/WhatsApp on ${esc(fmtDT(b.live.sentAt))}.` : ` We also send it by SMS/WhatsApp ${b.live.leadMin} minutes before pickup.`}</p>
            <input class="mt" readonly value="${esc(url)}" id="liveUrl" aria-label="Live tracking link">
            <div class="row mt" style="gap:6px"><button class="btn btn-sm" id="liveCopy">Copy link</button>
              <a class="btn btn-sm btn-acc" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(text)}">Share on WhatsApp</a>
              <a class="btn btn-sm btn-ghost" href="sms:?&body=${encodeURIComponent(text)}">Send SMS</a>
              <a class="btn btn-sm btn-ghost" href="${esc(b.live.path)}">Open</a>
              ${admin && !['ended', 'cancelled'].includes(b.live.state) ? '<button class="btn btn-sm btn-ghost" id="liveSend">Send to customer & owner now</button>' : ''}</div></div>`;
        })() : ''}
        <div class="card"><h3 class="mb">Cab & driver</h3>${b.vehicle ? `<dl class="kv"><dt>Car</dt><dd>${esc(b.vehicle.model)} (${esc(b.vehicle.color || '')})</dd><dt>Number</dt><dd>${esc(b.vehicle.number)}</dd><dt>Driver</dt><dd>${esc(b.vehicle.driverName || '-')}</dd>${b.vehicle.driverPhone && b.status !== 'completed' ? `<dt>Driver mobile</dt><dd><a href="tel:+91${esc(b.vehicle.driverPhone)}">${esc(b.vehicle.driverPhone)}</a></dd>` : ''}</dl>` : '<p class="small muted">A Dzire & driver will be assigned after confirmation. You will see live location here.</p>'}</div>
        <div class="card"><h3 class="mb">Passengers – ${esc(paxFromList(b.passengers))}</h3><ul class="itin">${b.passengers.map((p, i) => `<li>${i + 1}. ${esc(paxName(p, isChild(p) ? 'Child' : 'Adult'))}${i === 0 ? ' <span class="badge">Lead</span>' : ''}${isChild(p) ? ' <span class="badge warn">Child</span>' : ''}<span class="km">${p.age != null && p.age !== '' ? `${+p.age === 0 ? 'under 1' : esc(p.age) + ' yrs'}` : ''}${p.gender ? ' · ' + g[p.gender] : ''}</span></li>`).join('')}</ul>
          <p class="small mt">Booked by <b>${esc(b.customer.name)}</b> · ${esc(b.customer.phone)} · ${esc(b.customer.email)}<br>ID: ${esc(b.customer.idLabel)} ${esc(b.customer.idMasked)} ${b.customer.idVerified ? '<span class="badge ok">Verified</span>' : b.customer.idFormatValid ? '<span class="badge">Format OK</span>' : '<span class="badge warn">To be checked</span>'}</p></div>
        <div class="card"><h3 class="mb">Luggage</h3><p class="small">${b.luggage.large} large · ${b.luggage.medium} medium · ${b.luggage.small} small${b.luggage.weightKg ? ` · ~${b.luggage.weightKg} kg` : ''}</p>${b.luggage.description ? `<p class="small muted">${esc(b.luggage.description)}</p>` : ''}</div>
        <div class="card"><h3 class="mb">Fare & payment</h3>${fareTable(b.fare)}<p class="small mt">Payment: <b>${esc(b.payment.status)}</b>${b.payment.ref ? ` · Ref ${esc(b.payment.ref)}` : ''}${b.invoiceNo ? ` · Invoice ${esc(b.invoiceNo)}` : ''}</p></div>
        ${b.refund ? `<div class="card"><h3 class="mb">Refund</h3>
          <div class="alert ${b.refund.status === 'refunded' ? 'ok' : 'info'} small">${esc({ refunded: 'Refunded to your source account.', processing: 'Refund initiated — crediting to your source account (5–7 working days).', manual: 'Refund approved — being processed to your original payment method (5–7 working days).', failed: 'Refund could not be auto-processed — our team will contact you.' }[b.refund.status] || b.refund.status)}</div>
          <dl class="kv mt"><dt>Amount paid</dt><dd>${inr(b.total)}</dd><dt>Cancellation fee</dt><dd>− ${inr(b.refund.fee)}</dd><dt>Refund</dt><dd>${inr(b.refund.amount)}</dd><dt>Mode</dt><dd>${esc(b.refund.mode || '')}</dd>${b.refund.ref ? `<dt>Reference</dt><dd>${esc(b.refund.ref)}</dd>` : ''}${b.refund.no ? `<dt>Refund note</dt><dd>${esc(b.refund.no)}</dd>` : ''}</dl>
          <button class="btn btn-sm btn-ghost mt no-print" id="refNote">⬇ Download refund note</button></div>` : ''}
        <div class="card"><h3 class="mb">Booking timeline</h3><ul class="timeline">${b.events.map((e) => `<li>${esc(e.message || e.type)}${e.actor && e.actor !== 'customer' ? ` <span class="small muted">· by ${esc(e.actor)}</span>` : ''}<time>${esc(fmtDT(e.at.replace(' ', 'T') + (e.at.includes('Z') ? '' : 'Z')))}</time></li>`).join('')}</ul></div>
        ${canCancel ? '<button class="btn btn-ghost btn-block no-print" id="cancel">Cancel booking</button>' : ''}
      </aside>
    </div></div>`;
  $('#payNow')?.addEventListener('click', () => payDialog(b, admin));
  $('#liveCopy')?.addEventListener('click', () => { const i = $('#liveUrl'); i.select(); (navigator.clipboard?.writeText(i.value) || Promise.reject()).then(() => toast('Link copied'), () => { document.execCommand('copy'); toast('Link copied'); }); });
  $('#liveSend')?.addEventListener('click', async () => {
    try { const r = await api(`/api/admin/bookings/${b.id}/send-live`, { method: 'POST', admin: true, body: {} }); toast(`Live link sent to ${r.recipients} contact(s)`); renderBooking(main, id); }
    catch (e) { toast(e.message, true); }
  });
  $('#payExtra')?.addEventListener('click', () => payDialog(b, admin, true));
  $('#cancel')?.addEventListener('click', async () => {
    const paid = b.payment.status === 'paid';
    const fee = Math.min(state.config.business.cancellationFee || 0, b.total);
    const refund = Math.max(0, b.total - fee);
    const msg = paid
      ? `Cancel this booking?\n\nA cancellation fee of ${inr(fee)} applies. ${inr(refund)} will be refunded to your original payment method, and a refund note will be emailed to you.`
      : 'Cancel this booking?';
    if (!confirm(msg)) return;
    try {
      const r = await api(`/api/bookings/${b.id}/cancel`, { method: 'POST', admin, body: {} });
      toast(r.refund ? `Cancelled — ${inr(r.refund.amount)} refund ${r.refund.status === 'refunded' ? 'completed' : 'initiated'}` : 'Booking cancelled');
      renderBooking(main, id);
    } catch (e) { toast(e.message, true); }
  });
  $('#refNote')?.addEventListener('click', async () => {
    try { const html = await apiText(`/api/bookings/${b.id}/refund-note`, { admin }); const w = window.open('', '_blank'); if (w) { w.document.write(html); w.document.close(); } else toast('Allow pop-ups to view the refund note', true); }
    catch (e) { toast(e.message, true); }
  });

  const map = makeMap($('#tmap'), { scroll: true });
  if (!map) return;
  const L1 = {};
  L1.a = L.marker([b.pickup.lat, b.pickup.lng], { icon: icons.pickup() }).addTo(map).bindTooltip('Pickup');
  L1.b = L.marker([b.drop.lat, b.drop.lng], { icon: icons.drop() }).addTo(map).bindTooltip('Drop');
  if (b.route?.geometry?.length) L1.r = L.polyline(b.route.geometry, { color: '#3b1fd1', weight: 5, opacity: 0.45, dashArray: '8 8' }).addTo(map);
  fitAll(map, [L1.a, L1.b, L1.r]);
  let car = null, trail = null, first = true;
  const poll = async () => {
    if (!document.body.contains($('#tmap'))) return stopPolling();
    try {
      const t = await api(`/api/bookings/${b.id}/track`, { admin });
      const info = $('#tinfo'), tag = $('#liveTag');
      if (!t.vehicle) { info.innerHTML = `<span class="muted">${esc(t.message)}</span>`; tag.textContent = ''; return; }
      if (t.trail?.length) {
        const ll = t.trail.map((p) => [p[0], p[1]]);
        if (trail) trail.setLatLngs(ll); else trail = L.polyline(ll, { color: '#0f9d58', weight: 5 }).addTo(map);
      }
      if (t.last) {
        if (car) { car.setLatLng([t.last.lat, t.last.lng]); car.setIcon(icons.car(t.last.heading)); }
        else car = L.marker([t.last.lat, t.last.lng], { icon: icons.car(t.last.heading), zIndexOffset: 1000 }).addTo(map).bindTooltip(t.vehicle.number);
        if (first) { fitAll(map, [L1.a, L1.b, car, trail]); first = false; }
      }
      tag.innerHTML = t.live ? '<span class="live-dot"></span>Live' : t.last ? `Last seen ${fmtT(t.last.ts)}` : '';
      info.innerHTML = `🚖 <b>${esc(t.vehicle.number)}</b>${t.last?.speed != null ? ` · ${Math.round(t.last.speed)} km/h` : ''}${t.eta ? ` · ETA to ${t.eta.to}: <b>~${mins(t.eta.min)}</b>` : ''} · driven ${t.trailKm} km
        <span class="muted"> · <span style="color:#3b1fd1">- - planned route</span> · <span style="color:#0f9d58">— actual path</span></span>`;
      if (t.status !== b.status) renderBooking(main, id);
    } catch { /* transient */ }
  };
  stopPolling(); poll();
  if (['assigned', 'on_trip', 'confirmed', 'payment_review'].includes(b.status)) pollTimer = setInterval(poll, 5000);
}

async function payDialog(b, admin, extra = false) {
  const d = document.createElement('dialog');
  d.innerHTML = `<div class="dlg-h"><b>Pay ${inr(extra ? b.rental.extras.total : b.total)}${extra ? ' (extra charges)' : ''}</b><button class="linkbtn" value="x">✕</button></div><div class="dlg-b center"><span class="spinner"></span></div>`;
  document.body.appendChild(d); d.showModal();
  d.querySelector('[value=x]').onclick = () => d.close();
  d.addEventListener('close', () => d.remove());
  try {
    let p = await api(`/api/bookings/${b.id}/payment${extra ? '?extra=1' : ''}`, { admin });
    d.querySelector('.dlg-b').innerHTML = `<div id="dUpi">${upiBlock(p)}</div>${extra ? '<p class="small muted mt">You can also pay the driver. Our office confirms the payment and sends your supplementary invoice.</p>'
      : '<label class="f mt" style="text-align:left">UPI transaction ID / UTR<input id="dutr" maxlength="22"></label><div class="alert err" id="dErr" hidden></div><button class="btn btn-block mt" id="dok">Submit payment reference</button>'}`;
    d.querySelector('#dUpi').onclick = async (e) => {
      const c = e.target.closest('[data-copyupi]');
      if (c) { navigator.clipboard?.writeText(c.dataset.copyupi).then(() => toast('UPI ID copied')); return; }
      const s = e.target.closest('[data-upi]'); if (!s || s.dataset.upi === p.account) return;
      try { p = await api(`/api/bookings/${b.id}/payment?to=${encodeURIComponent(s.dataset.upi)}${extra ? '&extra=1' : ''}`, { admin }); d.querySelector('#dUpi').innerHTML = upiBlock(p); }
      catch (er) { toast(er.message, true); }
    };
    if (extra) return;
    d.querySelector('#dok').onclick = async () => {
      try { await api(`/api/bookings/${b.id}/payment`, { method: 'POST', admin, body: { ref: d.querySelector('#dutr').value, to: p.account } }); d.close(); toast('Submitted'); window.dispatchEvent(new HashChangeEvent('hashchange')); }
      catch (e) { const x = d.querySelector('#dErr'); x.textContent = e.message; x.hidden = false; }
    };
  } catch (e) { d.querySelector('.dlg-b').innerHTML = `<div class="alert err">${esc(e.message)}</div>`; }
}

// ---------- Invoice ----------
export async function renderInvoice(main, id) {
  const admin = !!store.get('adminToken');
  if (!custUser() && !admin) { location.hash = `#/login?next=/invoice/${encodeURIComponent(id)}`; return; }
  main.innerHTML = '<div class="wrap"><span class="spinner"></span></div>';
  let v;
  try { v = await api(`/api/bookings/${id}/invoice`, { admin }); }
  catch (e) { if (e.status === 401 && !admin) { location.hash = `#/login?next=/invoice/${encodeURIComponent(id)}`; return; } main.innerHTML = `<div class="wrap"><div class="alert err">${esc(e.message)}</div><a href="#/booking/${esc(id)}">Back to booking</a></div>`; return; }
  const b = v.booking, f = b.fare, biz = v.business, ex = v.extra;
  const gps = (v.ride.path || []).length > 1;   // the car's recorded GPS path is available for this trip
  const dropName = b.rental && b.drop.name === b.pickup.name ? 'Local use within Delhi NCR (return to pickup)' : b.drop.name;
  const exTotal = ex && ex.status !== 'none' ? ex.total : 0;
  const grand = f.total + exTotal;
  const company = v.buyer?.type === 'company';
  const payLabel = company ? 'Company account (monthly statement)' : (b.payment.method || 'UPI');
  const kv = (rows) => `<dl class="inv-kv">${rows.filter(Boolean).map(([k, val]) => `<dt>${k}</dt><dd>${val}</dd>`).join('')}</dl>`;
  const billRows = (lines, sub, tax, round, total, incl) => `<table class="inv-bill"><tbody>
      ${lines.map((l) => `<tr><td>${esc(l.label)}${l.note ? `<br><span class="small muted">${esc(l.note)}</span>` : ''}</td><td class="r">${inr(l.amount)}</td></tr>`).join('')}
      ${incl ? `<tr class="sep"><td>Fare (inclusive of GST)</td><td class="r">${inr(total)}</td></tr>` : ''}
      <tr class="${incl ? '' : 'sep'}"><td>Taxable value${incl ? ' <span class="small muted">(fare ÷ 1.05)</span>' : ''}</td><td class="r">${inr(sub)}</td></tr>
      ${tax.map((t) => `<tr><td>${esc(t.label)}</td><td class="r">${inr(t.amount)}</td></tr>`).join('')}
      ${round ? `<tr><td>Round off</td><td class="r">${inr(round)}</td></tr>` : ''}
      <tr class="tot"><td>Total amount<br><span class="small muted">(Inclusive of taxes)</span></td><td class="r">${inr(total)}</td></tr></tbody></table>`;
  main.innerHTML = `<div class="wrap">
    <div class="row between no-print mb"><a href="#/booking/${esc(id)}">← Back to booking</a><button class="btn btn-sm" id="printBtn">🖨️ Print / Save as PDF</button></div>

    <section class="invoice">
      <div class="inv-head"><h2>Payment Summary</h2><b class="inv-brand">${esc(biz.name)}</b></div>
      ${kv([['Ride ID', `<b>${esc(b.id)}</b>`], ['Time of ride', esc(fmtDT(v.ride.startedAt || b.pickupAt))]])}
      <div class="inv-total"><span>Total</span><b>${inr(grand)}</b></div>
      <div class="inv-route">
        <div class="row between" style="align-items:center"><h3 style="margin:0">Trip route</h3>${gps ? '<span class="badge ok">✓ GPS-verified route</span>' : '<span class="badge">Planned route</span>'}</div>
        <div id="invmap" class="inv-map mt"></div>
        <p class="small muted" style="margin:6px 0 0">${gps
          ? '<b style="color:#0f9d58">━</b> the actual path your cab drove (recorded by GPS) &nbsp;·&nbsp; <b style="color:#3b1fd1">┈</b> planned route'
          : 'Live GPS was not recorded for this trip — showing the planned route.'}</p>
        <div class="inv-dist"><div><b>${Number(v.ride.km).toFixed(2)} km</b><span>Distance${v.ride.actual ? ' (GPS)' : ' (planned)'}</span></div>
          <div><b>${v.ride.minutes} min${v.ride.minutes === 1 ? "" : "s"}</b><span>Duration${v.ride.actual ? '' : ' (planned)'}</span></div></div>
      </div>
      <ul class="inv-addr"><li><i class="dot g"></i>${esc(b.pickup.name)}</li><li><i class="dot r"></i>${esc(dropName)}</li></ul>
      <h3 class="mt">Bill details</h3>
      <table class="inv-bill"><tbody>
        <tr><td>${b.rental ? `Rental charge – ${esc(b.rental.label)}` : 'Ride charge'}</td><td class="r">${inr(f.total)}</td></tr>
        ${exTotal ? `<tr><td>Extra km / hours (supplementary invoice ${esc(ex.invoiceNo)})</td><td class="r">${inr(exTotal)}</td></tr>` : ''}
        <tr class="tot"><td>Total amount<br><span class="small muted">(Inclusive of taxes)</span></td><td class="r">${inr(grand)}</td></tr></tbody></table>
      <h3 class="mt">${company ? 'Billed to' : 'You paid using'}</h3>
      <table class="inv-bill"><tbody><tr><td>${esc(payLabel)}${b.payment.ref ? ` <span class="small muted">(Ref ${esc(b.payment.ref)})</span>` : ''}${b.payment.paidAt && !company ? `<br><span class="small muted">${esc(fmtDT(b.payment.paidAt))}</span>` : ''}</td><td class="r">${inr(grand)}</td></tr></tbody></table>
    </section>

    <section class="invoice mt2 inv-page">
      <div class="inv-head"><div><h2>Tax Invoice</h2><span class="small muted">${esc(b.id)}</span></div><b class="inv-brand">${esc(biz.name)}</b></div>
      ${kv([
        ['Invoice no.', `<b>${esc(v.invoiceNo)}</b>`],
        ['Invoice date', esc(fmtDT(v.invoiceAt))],
        ['Supplier', `${esc(biz.legalName || biz.name)}${biz.legalName ? ` <span class="small muted">(${esc(biz.name)})</span>` : ''}<br><span class="small muted">${esc(biz.address)}</span>`],
        ['State', esc(v.supplierState)],
        ['Tax category', `${esc(v.sacDesc)} (${esc(v.sac)})`],
        ['Place of supply', esc(v.placeOfSupply)],
        ['GST number', esc(biz.gstin)],
        b.vehicle && ['Vehicle number', esc(b.vehicle.number)],
        b.vehicle?.driverName && ['Driver name', esc(b.vehicle.driverName)],
      ])}
      <hr class="inv-hr">
      ${kv([
        company ? ['Customer (company)', `<b>${esc(v.buyer.name)}</b>${v.buyer.gstin ? `<br>GSTIN ${esc(v.buyer.gstin)}` : ''}${v.buyer.address ? `<br><span class="small muted">${esc(v.buyer.address)}${v.buyer.state ? `, ${esc(v.buyer.state)}` : ''}</span>` : ''}`] : ['Customer name', esc(b.customer.name)],
        company && ['Traveller', esc(b.customer.name)],
        ['Customer pick-up address', esc(b.pickup.name)],
        ['Trip', `${esc(f.carName)} · ${b.rental ? `Hourly rental ${esc(b.rental.label)}` : f.airport ? `Airport transfer ${f.airport.dir === 'to' ? 'to' : 'from'} ${esc(f.airport.terminalName)}${f.airport.flight ? ` (flight ${esc(f.airport.flight)})` : ''}` : `${b.tripType === 'roundtrip' ? `Round trip (${b.days} day)` : 'One way'} to ${esc(dropName)}${(b.route?.stops || []).length ? ` via ${(b.route.stops).map((x) => esc(x.name)).join(', ')}` : ''}`} · ${esc(paxFromList(b.passengers))}`],
      ])}
      <h3 class="mt">Bill details</h3>
      ${billRows(f.lines, f.subtotal, v.tax, f.roundOff, f.total, f.gstIncluded)}
      <p class="small mt">${company ? 'Billed to company account – payable as per the monthly statement.' : `Paid via ${esc(payLabel)}${b.payment.ref ? ` (Ref: ${esc(b.payment.ref)})` : ''}${b.payment.paidAt ? ` on ${esc(fmtD(b.payment.paidAt))}` : ''}.`} Tolls, parking and state taxes, if any, are extra at actuals.</p>
      <p class="small muted mt center">GST on passenger transport charged @ ${f.gstPct}% (input tax credit not availed). This is a system-generated invoice and does not require a signature.</p>
    </section>

    ${ex ? `<section class="invoice mt2 inv-page">
      <div class="inv-head"><div><h2>Tax Invoice – Rental extras</h2><span class="small muted">${esc(b.id)} · original invoice ${esc(v.invoiceNo)}</span></div><b class="inv-brand">${esc(biz.name)}</b></div>
      ${kv([['Invoice no.', `<b>${esc(ex.invoiceNo)}</b>`], ['Invoice date', esc(fmtDT(ex.invoiceAt))], ['State', esc(v.supplierState)], ['Tax category', `${esc(v.sacDesc)} (${esc(v.sac)})`], ['Place of supply', esc(v.placeOfSupply)], ['GST number', esc(biz.gstin)],
        ['Customer', company ? `<b>${esc(v.buyer.name)}</b>${v.buyer.gstin ? ` (GSTIN ${esc(v.buyer.gstin)})` : ''}` : esc(b.customer.name)], ['Usage', `${b.rental.actualKm} km, ${b.rental.actualHours} h against ${esc(b.rental.label)}`]])}
      <h3 class="mt">Bill details</h3>
      ${billRows(ex.lines, ex.subtotal, ex.tax, ex.roundOff, ex.total, ex.gstIncluded)}
      <p class="small mt">${ex.status === 'billed' ? 'Billed to company account – payable as per the monthly statement.' : 'Received with thanks.'}</p></section>` : ''}
    </div>`;
  // Route map: the planned route (faint) with the car's actual GPS path drawn on top when it was recorded.
  const m = makeMap($('#invmap'), { scroll: false });
  if (m) {
    const lay = [L.marker([b.pickup.lat, b.pickup.lng], { icon: icons.pickup() }).addTo(m)];
    if (!(b.rental && b.drop.name === b.pickup.name)) lay.push(L.marker([b.drop.lat, b.drop.lng], { icon: icons.drop() }).addTo(m));
    const planned = b.route?.geometry || [], actual = v.ride.path || [];
    if (planned.length > 1) lay.push(L.polyline(planned, { color: '#3b1fd1', weight: 3, opacity: gps ? 0.35 : 0.85, ...(gps ? { dashArray: '6 7' } : {}) }).addTo(m));
    if (gps) {
      lay.push(L.polyline(actual, { color: '#0f9d58', weight: 4 }).addTo(m));
      lay.push(L.circleMarker(actual[0], { radius: 5, color: '#0f9d58', fillOpacity: 1 }).addTo(m).bindTooltip('Trip start'));
    }
    fitAll(m, lay);
  }
  $('#printBtn').onclick = () => window.print();
}

// ---------- Photo credits (required by the CC BY / CC BY-SA licences of the photos) ----------
export async function renderCredits(main) {
  main.innerHTML = '<div class="wrap"><h1 class="sec-title">Photo credits</h1><p class="sec-sub">Car photos are our own. Destination photos are used under free Creative Commons licences – we thank the photographers.</p><div id="crd"><span class="spinner"></span></div></div>';
  const [car, routes] = await Promise.all([carCredits(), routePhotos()]);
  const row = (x, dir, open) => `<tr><td><button type="button" class="cr-open" ${open} aria-label="Open ${esc(x.caption)} large"><img src="/img/${dir}/${esc(x.file.replace('.webp', '-s.webp'))}" alt="" loading="lazy" class="cr-thumb"><span aria-hidden="true">🔍</span></button></td><td><b>${esc(x.caption)}</b>${x.edited ? `<br><span class="small muted">Edited by Shubh-Travel: ${esc(x.edited)}</span>` : ''}</td>
    <td>${x.source ? `<a href="${esc(x.source)}" target="_blank" rel="noopener">${esc(x.author)}</a>` : esc(x.author)}</td><td>${x.licenseUrl ? `<a href="${esc(x.licenseUrl)}" target="_blank" rel="noopener">${esc(x.license)}</a>` : esc(x.license)}</td></tr>`;
  const table = (rows) => `<div class="card tbl-wrap" style="padding:0"><table class="tbl"><thead><tr><th></th><th>Photo</th><th>Photographer (source)</th><th>Licence</th></tr></thead><tbody>${rows}</tbody></table></div>`;
  $('#crd').innerHTML = `<h2 class="mb">Our car</h2>${table(car.map((x, n) => row(x, 'car', `data-carview="${n}"`)).join(''))}
    <h2 class="mt2 mb">Destinations</h2>${table(Object.entries(routes).flatMap(([k, list]) => list.map((x, n) => row(x, 'routes', `data-gallery="${esc(k)}" data-gstart="${n}"`))).join(''))}
    <p class="small muted mt">Car photos: our own Shubh-Travel cab (© Shubh Collection). Destination photos via Wikimedia Commons; edited photos are shared under the same licence as the original.</p>`;
}

// Contact / enquiry form → POST /api/contact (owner gets WhatsApp + email; sender gets an email acknowledgement).
export function renderContact(main) {
  const b = state.config.business;
  main.innerHTML = `<div class="wrap" style="max-width:640px"><h1 class="sec-title">Contact us</h1>
    <div class="card">
      <p class="muted">Questions about a booking, a quote or anything else? Send a message and we'll reply by WhatsApp, call or email. Or reach us directly:</p>
      <div class="row" style="gap:10px;flex-wrap:wrap;margin:10px 0">
        <a class="btn btn-sm btn-ghost" href="tel:${esc(b.phone.replace(/[^+\d]/g, ''))}">📞 ${esc(b.phone)}</a>
        <a class="btn btn-sm btn-ghost" href="https://wa.me/${esc(b.whatsapp)}" target="_blank" rel="noopener">💬 WhatsApp</a>
        <a class="btn btn-sm btn-ghost" href="mailto:${esc(b.email)}">✉️ Email</a>
      </div>
      <form id="cf">
        <label class="f">Your name<input name="name" required maxlength="80" autocomplete="name"></label>
        <div class="row" style="gap:10px">
          <label class="f" style="flex:1">Mobile<input name="phone" type="tel" inputmode="numeric" maxlength="14" autocomplete="tel"></label>
          <label class="f" style="flex:1">Email<input name="email" type="email" autocomplete="email"></label>
        </div>
        <label class="f">Message<textarea name="message" required maxlength="2000" rows="4" placeholder="How can we help?"></textarea></label>
        <p class="hint">Give a phone or email so we can reply.</p>
        <div class="alert err" id="cErr" hidden></div>
        <button class="btn btn-block mt">Send message</button>
      </form>
    </div></div>`;
  $('#cf').onsubmit = async (e) => {
    e.preventDefault();
    const btn = $('button', e.target); busy(btn, true);
    const err = $('#cErr'); err.hidden = true;
    try { await api('/api/contact', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) }); e.target.reset(); toast('Thanks! Your message has been sent.'); }
    catch (x) { err.textContent = x.message; err.hidden = false; }
    finally { busy(btn, false); }
  };
}
