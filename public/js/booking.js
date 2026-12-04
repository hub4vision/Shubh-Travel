import { $, $$, esc, inr, api, store, toast, busy, makeMap, icons, fitAll, placeInput, fareTable, toLocalInput, fromLocalInput, mins, fmtDT, state, debounce, custUser, dateTimePicker, upiBlock, paxSummary, paxFromList, CHILD_MAX_AGE, TITLES, titleGender } from './core.js';

const STEPS = ['Trip & Fare', 'Passengers & Luggage', 'Contact & ID', 'Verify OTP', 'Payment'];
const blank = () => ({
  step: 0, from: null, to: null, stops: [], pickupAt: '', tripType: 'oneway', days: 1, paxCount: 1, adults: 1, childAges: [], airportDir: 'to', terminal: 'T3', flight: '', rentalPackage: '8h80', billing: 'personal', companyId: '',
  luggage: { large: 1, medium: 0, small: 1, weightKg: '', description: '' },
  passengers: [{ name: '', age: '', gender: '' }],
  customer: { name: '', phone: '', email: '', idType: 'aadhaar', idNumber: '' },
  notes: '', quote: null, booking: null,
});
let bk = null;
let map, layers = {};

const saveDraft = () => { const { booking, quote, ...d } = bk; store.set('draft', d); };

export function prefillTrip(p) { bk = { ...blank(), ...(store.get('draft') || {}), ...p, step: 0, booking: null, quote: null }; saveDraft(); }

// Keep adults / child ages / passenger rows in step (older drafts only had paxCount)
function syncPax() {
  if (!Number.isInteger(bk.adults) || bk.adults < 1) bk.adults = Math.max(1, (bk.paxCount || 1) - (bk.childAges?.length || 0));
  if (!Array.isArray(bk.childAges)) bk.childAges = [];
  bk.paxCount = bk.adults + bk.childAges.length;
  const old = bk.passengers || [];
  const ad = old.filter((p) => p.type !== 'child'), ch = old.filter((p) => p.type === 'child');
  const out = [];
  for (let i = 0; i < bk.adults; i++) out.push({ name: '', age: '', gender: '', ...(ad[i] || {}), type: 'adult' });
  bk.childAges.forEach((a, i) => out.push({ name: '', gender: '', ...(ch[i] || {}), age: a === '' || a == null ? '' : String(a), type: 'child' }));
  bk.passengers = out;
}
const ageOptions = (sel) => `<option value="">Age</option>${Array.from({ length: CHILD_MAX_AGE + 1 }, (_, a) => `<option value="${a}" ${String(sel) === String(a) ? 'selected' : ''}>${a === 0 ? 'Under 1' : `${a} yr${a > 1 ? 's' : ''}`}</option>`).join('')}`;

export function renderBook(main, params) {
  if (!bk) bk = { ...blank(), ...(store.get('draft') || {}), step: 0, booking: null };
  syncPax();
  if (params.get('source') === 'phone') bk.source = 'phone';
  else if (bk.source === 'phone' && !store.get('adminToken')) bk.source = undefined;
  // Popular route card (#/book?route=manali): fill in the drop
  const rt = (state.config.rateCard.popularRoutes || []).find((r) => r.key === params.get('route'));
  if (rt) { bk.to = { name: `${rt.to}`, lat: rt.lat, lng: rt.lng }; bk.tripType = 'oneway'; bk.quote = null; bk.step = 0; saveDraft(); }
  if (['airport', 'oneway', 'roundtrip', 'rental'].includes(params.get('tt')) && bk.tripType !== params.get('tt')) {
    if (params.get('tt') === 'airport') { if (bk.airportDir === 'to') bk.to = null; else bk.from = null; }
    bk.tripType = params.get('tt'); bk.quote = null; bk.step = 0; saveDraft();
  }
  // Anyone can see the fare; logging in is needed only to continue the booking (the office can book by phone for anyone)
  if (bk.source !== 'phone' && !custUser() && bk.step > 0) bk.step = 0;
  const u = custUser();
  if (u && bk.source !== 'phone') api('/api/auth/me').then((me) => { store.set('custUser', me); }).catch(() => {});
  if (bk.source !== 'phone' && u) { bk.customer.phone = u.phone; bk.customer.email = u.email; if (!bk.customer.name) bk.customer.name = u.name; }
  if (!bk.pickupAt || new Date(fromLocalInput(bk.pickupAt)) < Date.now() + 30 * 60000) bk.pickupAt = toLocalInput(new Date(Date.now() + 2 * 3600000));
  main.innerHTML = `<div class="wrap">
    <h1 class="sec-title">Book your Car on rent</h1>
    <p class="sec-sub">${bk.source === 'phone' ? '<span class="badge warn">Phone booking (admin)</span> ' : ''}Transparent fare · OTP-verified · Pay by UPI · Invoice for every trip</p>
    <div class="wizard-steps" id="wsteps"></div>
    <div class="book-layout">
      <div id="stepBody"></div>
      <aside class="sticky" id="side">
        <a class="card car-mini" href="#/fleet"><img src="/img/car/cab-1-s.webp" alt="Maruti Suzuki Dzire – new model"><div><b>${esc(state.config.car.name)}</b><span class="small muted">AC · ${state.config.rateCard.seats} seats · ${state.config.car.luggage.large} large + ${state.config.car.luggage.small} small bags · GPS · Dashcam</span></div></a>
        <div class="card"><div id="map" class="map"></div><div id="routeInfo" class="small muted mt"></div></div>
        <div class="card" id="farePanel"><h3>Fare estimate</h3><p class="muted small mt">Choose pickup, drop and time to see your fare.</p></div>
      </aside>
    </div>
  </div>
  <div class="mobile-bar" id="mbar"><div><div class="small muted">Total fare</div><div class="amt" id="mbAmt">—</div></div><button class="btn" style="margin-left:auto" id="mbNext">Continue</button></div>`;
  map = makeMap($('#map'));
  layers = {};
  draw();
}

function setStep(n) { bk.step = n; draw(); window.scrollTo({ top: 0, behavior: 'smooth' }); }

function draw() {
  $('#wsteps').innerHTML = STEPS.map((s, i) => `<div class="${i < bk.step ? 'done' : i === bk.step ? 'cur' : ''}">${i < bk.step ? '✓ ' : ''}${s}</div>`).join('');
  const body = $('#stepBody');
  [stepTrip, stepPax, stepContact, stepOtp, stepPay][bk.step](body);
  drawFare(); drawMap();
  const mb = $('#mbNext');
  mb.parentElement.hidden = bk.step > 2;
  mb.onclick = () => $('#stepBody [data-next]')?.click();
}

// WTi-style result card: the car, what's included, the price and a Book now button
function drawCarResult() {
  const box = $('#carResult'); if (!box) return;
  const q = bk.quote;
  if (!q) { box.innerHTML = ''; return; }
  const c = state.config, f = q.fare, rc = c.rateCard;
  const what = f.tripType === 'rental' ? `${esc(f.packageLabel)} included`
    : f.airport ? `${f.airport.dir === 'to' ? 'To' : 'From'} ${esc(f.airport.terminalName)} · ${Math.round(f.totalKm)} km`
      : `${Math.round(f.totalKm)} km included · ~${mins(f.durationMin)}${f.stops ? ` · via ${f.stops} stop${f.stops > 1 ? 's' : ''}` : ''}${f.tripType === 'roundtrip' ? ` · round trip, ${f.days} day(s)` : ''}`;
  box.innerHTML = `<div class="trust-strip"><span>✔ Verified drivers</span><span>🛰️ Live GPS tracking</span><span>🔒 Fixed fare · GST included</span></div>
    <div class="car-res">
      <img src="/img/car/cab-1-s.webp" alt="Maruti Suzuki Dzire" loading="lazy">
      <div class="cr-mid">
        <div class="cr-name"><b>Dzire</b> <span class="badge">SEDAN</span> <span class="small muted">Maruti Suzuki · or similar</span></div>
        <div class="cr-chips"><span>👤 ${rc.seats} seater</span><span>❄️ AC</span><span>🧳 ${c.car.luggage.large} large + ${c.car.luggage.small} small bags</span><span class="cr-cng">⛽ CNG / Petrol</span><span>📹 Dashcam</span><span>🛰️ GPS</span></div>
        <div class="small muted">${what}</div><div class="small"><b>👥 ${esc(paxSummary(bk.adults, bk.childAges))}</b></div>
      </div>
      <div class="cr-price"><strong>${inr(f.total)}</strong><span class="small muted">incl. GST · tolls extra</span><button type="button" class="btn" id="crBook">Book now →</button></div>
    </div>`;
  $('#crBook').onclick = () => $('#stepBody [data-next]')?.click();
}

function drawFare() {
  const fp = $('#farePanel');
  const q = bk.quote;
  $('#mbAmt').textContent = q ? inr(q.fare.total) : '—';
  drawCarResult();
  if (!q) return;
  const rental = q.fare.tripType === 'rental', air = q.fare.airport;
  fp.innerHTML = `<div class="row between"><h3>Fare details</h3><span class="badge">${rental ? 'Hourly rental' : air ? `✈️ ${air.dir === 'to' ? 'To' : 'From'} airport ${esc(air.terminal)}` : `${q.fare.outstation ? 'Outstation' : 'City'} · ${q.fare.tripType === 'roundtrip' ? 'Round trip' : 'One way'}`}</span></div>
    <p class="small muted mb">${esc(q.fare.carName)} · ${rental ? `${esc(q.fare.packageLabel)} with driver` : `${q.fare.totalKm} km · ~${mins(q.fare.durationMin)}${q.route.source === 'estimate' ? ' (approx.)' : ''}`}</p>${fareTable(q.fare)}`;
}

function drawMap() {
  if (!map) return;
  Object.values(layers).forEach((l) => l && map.removeLayer(l));
  layers = {};
  const air = bk.tripType === 'airport' && bk.quote;
  const A = air ? bk.quote.from : bk.from, B = air ? bk.quote.to : bk.to;
  if (A) layers.a = L.marker([A.lat, A.lng], { icon: icons.pickup() }).addTo(map).bindTooltip('Pickup: ' + A.name);
  if (B) layers.b = L.marker([B.lat, B.lng], { icon: icons.drop() }).addTo(map).bindTooltip('Drop: ' + B.name);
  stopsBody().forEach((s, i) => { layers['s' + i] = L.marker([s.lat, s.lng], { icon: L.divIcon({ className: 'stop-pin', html: `<span>${i + 1}</span>`, iconSize: [26, 26], iconAnchor: [13, 13] }) }).addTo(map).bindTooltip(`Stop ${i + 1}: ${s.name}`); });
  if (bk.quote?.route?.geometry?.length) layers.r = L.polyline(bk.quote.route.geometry, { color: '#3b1fd1', weight: 5, opacity: 0.8 }).addTo(map);
  fitAll(map, [layers.a, layers.b, layers.r]);
  const ri = $('#routeInfo');
  ri.innerHTML = bk.quote?.fare.tripType === 'rental' ? `🕒 Car + driver for <b>${esc(bk.quote.fare.packageLabel)}</b> from your pickup point · use it anywhere in Delhi NCR`
    : bk.quote ? `🛣️ ${bk.quote.route.distanceKm.toFixed(1)} km one way · ⏱️ ~${mins(bk.quote.route.durationMin)} with traffic${bk.quote.route.source === 'estimate' ? ' · <span class="badge warn">approximate – live routing unavailable</span>' : ''}`
    : 'Tip: tap “Pick on map” then tap the map to set an exact point.';
}

const stopsBody = () => (['oneway', 'roundtrip'].includes(bk.tripType) ? (bk.stops || []).filter(Boolean) : []);
const airBody = () => (bk.tripType === 'airport' ? { airportDir: bk.airportDir, terminal: bk.terminal, flight: bk.flight || undefined } : {});

let quoteSeq = 0;
const requote = debounce(async () => {
  bk.quote = null; drawFare();
  const err = $('#tripErr');
  const rental = bk.tripType === 'rental', airport = bk.tripType === 'airport';
  if (airport ? !(bk.airportDir === 'to' ? bk.from : bk.to) || !bk.pickupAt : (!bk.from || (!bk.to && !rental) || !bk.pickupAt)) { drawMap(); return; }
  const seq = ++quoteSeq;
  $('#farePanel').innerHTML = '<h3>Fare details</h3><p class="mt"><span class="spinner"></span> Calculating route & fare…</p>';
  try {
    const q = await api('/api/quote', { method: 'POST', body: { from: bk.from || undefined, to: bk.to || undefined, pickupAt: fromLocalInput(bk.pickupAt), tripType: bk.tripType, days: bk.days, rentalPackage: rental ? bk.rentalPackage : undefined, passengers: bk.paxCount, luggage: bk.luggage, stops: stopsBody(), ...airBody() } });
    if (seq !== quoteSeq) return;
    bk.quote = q; if (err) err.hidden = true;
  } catch (e) {
    if (seq !== quoteSeq) return;
    if (err) { err.textContent = e.message; err.hidden = false; }
    $('#farePanel').innerHTML = `<h3>Fare details</h3><div class="alert err">${esc(e.message)}</div>`;
  }
  drawMap(); drawFare();
}, 350);

function stepper(name, val, min, max) {
  return `<div class="stepper" data-st="${name}" data-min="${min}" data-max="${max}"><button type="button" data-d="-1" aria-label="Decrease">−</button><output>${val}</output><button type="button" data-d="1" aria-label="Increase">+</button></div>`;
}
function bindSteppers(root, onChange) {
  $$('.stepper', root).forEach((s) => s.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    const o = $('output', s); const v = Math.min(+s.dataset.max, Math.max(+s.dataset.min, +o.value + +b.dataset.d));
    o.value = v; onChange(s.dataset.st, v);
  }));
}

// ---------- Step 1: trip ----------
// Airport tab: direction, terminal, the Delhi NCR address and the flight number
function airportFields(rc) {
  const ap = rc.airport, to = bk.airportDir === 'to', key = to ? 'from' : 'to';
  const bands = ap.slabs.map((x, i) => `${i ? `${ap.slabs[i - 1].upToKm}–` : 'up to '}${x.upToKm} km <b>${inr(x.price)}</b>`).join(' · ');
  const term = `<label class="f">${to ? '✈️ Drop' : '✈️ Pickup'} · IGI Airport terminal <span class="hint">New Delhi</span><select id="term">${ap.terminals.map((t) => `<option value="${t.key}" ${bk.terminal === t.key ? 'selected' : ''}>${esc(t.name)} – ${esc(t.note)}</option>`).join('')}</select></label>`;
  const addr = `<label class="f">${to ? '🛫 Pickup address' : '🛬 Drop address'} <span class="hint">Delhi NCR</span>
      <div class="ac"><input id="${key}" autocomplete="off" placeholder="e.g. Noida Sector 62, Gurugram Cyber City" value="${esc(bk[key]?.name || '')}"></div>
      <span class="inline-actions">${to ? '<button type="button" id="gps">◎ Use my location</button>' : ''}<button type="button" data-pick="${key}">📌 Pick on map</button></span></label>`;
  const swap = '<button type="button" class="swap-air" id="airSwap" aria-label="Swap pickup and drop">⇅ Swap pickup / drop</button>';
  // Pickup first, then drop – in travel order; one tap on Swap reverses the direction
  return `${to ? addr + swap + term : term + swap + addr}
    <label class="f">Flight number <span class="hint">${to ? 'optional' : `we track your flight – ${ap.freeWaitPickupMin} min free waiting after the pickup time`}</span><input id="flight" maxlength="9" autocomplete="off" placeholder="e.g. AI 101 or 6E 2134" value="${esc(bk.flight || '')}"></label>
    <div class="alert info small">Fixed airport fare, GST and airport entry/parking included: ${bands} · beyond ${ap.slabs[ap.slabs.length - 1].upToKm} km +${inr(ap.extraPerKm)}/km.${to ? '' : ' Set the pickup time to your landing time.'}</div>`;
}

function stepTrip(el) {
  const rc = state.config.rateCard;
  const air = bk.tripType === 'airport';
  el.innerHTML = `<div class="card">
    <div class="row between mb"><h3>Where are you going?</h3>
      <div class="seg" role="group" aria-label="Trip type"><button type="button" data-tt="oneway" class="${bk.tripType === 'oneway' ? 'on' : ''}">One way</button><button type="button" data-tt="roundtrip" class="${bk.tripType === 'roundtrip' ? 'on' : ''}">Round trip</button><button type="button" data-tt="airport" class="${bk.tripType === 'airport' ? 'on' : ''}">✈️ Airport</button><button type="button" data-tt="rental" class="${bk.tripType === 'rental' ? 'on' : ''}">Hourly rental</button></div></div>
    ${bk.tripType === 'rental' ? `<div class="pkgs mb" role="radiogroup" aria-label="Rental package">${rc.rentalPackages.map((p) => `<button type="button" role="radio" aria-checked="${bk.rentalPackage === p.key}" data-pkg="${p.key}" class="pkg ${bk.rentalPackage === p.key ? 'on' : ''}"><b>${p.hours} hrs · ${p.km} km</b><span>${p.hours} hours and ${p.km} km included</span><strong>${inr(p.price)}</strong><small>incl. GST</small><span class="pkg-x">Above ${p.km} km: <b>${inr(rc.rentalExtraKm)}/km</b><br>Above ${p.hours} hrs: <b>${inr(rc.rentalExtraHour)}/hr</b></span></button>`).join('')}</div>
      ${(() => { const s = rc.rentalPackages.find((x) => x.key === bk.rentalPackage) || rc.rentalPackages[0]; return `<div class="alert info small mb">Your package includes <b>${s.hours} hours and ${s.km} km</b>. If you travel more than <b>${s.km} km</b>, <b>${inr(rc.rentalExtraKm)} per extra km</b> is added. If you use the car longer than <b>${s.hours} hours</b>, <b>${inr(rc.rentalExtraHour)} per extra hour</b> is added (first ${rc.rentalGraceMin} minutes free). Extras are billed after the trip from the km and time actually used.</div>`; })()}
      <p class="small muted mb">Car + driver at your disposal, for meetings, shopping or city tours, within Delhi NCR. Driver night allowance ${inr(rc.rentalNightAllowance)} if the rental runs into ${rc.nightStartHour}:00–0${rc.nightEndHour}:00. For outstation trips choose <b>Round trip</b>.</p>` : ''}
    <div class="grid">
      ${air ? airportFields(rc) : `<label class="f">Pickup location <span class="hint">Delhi NCR only</span>
        <div class="ac"><input id="from" autocomplete="off" placeholder="e.g. Noida Sector 18, Connaught Place" value="${esc(bk.from?.name || '')}"></div>
        <span class="inline-actions"><button type="button" id="gps">◎ Use my location</button><button type="button" data-pick="from">📌 Pick on map</button></span></label>
      <label class="f">${bk.tripType === 'rental' ? 'Final drop point <span class="hint">optional – leave empty if you return to the pickup point</span>' : 'Drop location'}
        <div class="ac"><input id="to" autocomplete="off" placeholder="${bk.tripType === 'rental' ? 'e.g. back to pickup, or another NCR address' : 'e.g. Gurugram Cyber City'}" value="${esc(bk.to?.name || '')}"></div>
        <span class="inline-actions"><button type="button" data-pick="to">📌 Pick on map</button><button type="button" id="swap">⇅ Swap</button></span></label>
      ${['oneway', 'roundtrip'].includes(bk.tripType) ? `<div class="stops">${(bk.stops || []).map((s, i) => `<div class="stop-row"><span class="stop-no">${i + 1}</span><div class="ac" style="flex:1"><input data-stop="${i}" autocomplete="off" placeholder="Stop ${i + 1} on the way" value="${esc(s?.name || '')}"></div><button type="button" class="stop-x" data-delstop="${i}" aria-label="Remove stop ${i + 1}">✕</button></div>`).join('')}
        ${(bk.stops || []).length < rc.maxStops ? `<button type="button" class="linkbtn small" id="addStop">+ Add a stop on the way <span class="muted">(max ${rc.maxStops} · ₹${rc.stopCharge} each, ${rc.stopFreeWaitMin} min wait included)</span></button>` : ''}</div>` : ''}`}
      <div class="f"><span>Pickup date & time (IST)</span><div id="when"></div></div>
      <div class="grid g2" ${bk.tripType === 'roundtrip' ? '' : 'hidden'}>
        <label class="f" id="daysWrap">Number of days ${stepper('days', bk.days, 1, 15)}</label>
      </div>
      <div class="grid g2">
        <label class="f">Adults <span class="hint">12+ years</span>${stepper('adults', bk.adults, 1, rc.seats)}</label>
        <label class="f">Children <span class="hint">0–11 years</span>${stepper('children', bk.childAges.length, 0, rc.seats - 1)}</label>
      </div>
      ${bk.childAges.length ? `<div class="child-ages">${bk.childAges.map((a, i) => `<label class="f">Child ${i + 1} age <span class="req">*</span><select data-cage="${i}">${ageOptions(a)}</select></label>`).join('')}</div>` : ''}
      <p class="small muted" style="margin-top:-6px">Max ${rc.seats} passengers in total – every child and baby counts as a passenger (commercial rule). Need a child seat? Add it in the notes.</p>
      <div>
      </div>
      <fieldset class="pax"><legend class="small muted" style="padding:0 6px">Luggage <span class="hint">· free: ${rc.luggage.large} large + ${rc.luggage.small} small bags, extra ₹${rc.extraLuggagePerBag}/bag</span></legend>
        <div class="grid g3">
          <label class="f">Large (suitcase 24"+)${stepper('large', bk.luggage.large, 0, 6)}</label>
          <label class="f">Medium (cabin trolley)${stepper('medium', bk.luggage.medium, 0, 6)}</label>
          <label class="f">Small (backpack / handbag)${stepper('small', bk.luggage.small, 0, 8)}</label>
        </div>
      </fieldset>
    </div>
    <div id="carResult"></div>
    <div class="alert err" id="tripErr" hidden></div>
    <div class="row mt"><button class="btn" data-next>Continue →</button><span class="small muted">${custUser() || bk.source === 'phone' ? 'You will verify your mobile by OTP before payment.' : 'No login needed to see the fare – you will log in or sign up (free) to book.'}</span></div>
  </div>`;

  if ($('#from')) placeInput($('#from'), (p) => { bk.from = p; saveDraft(); requote(); });
  $$('[data-stop]', el).forEach((inp) => {
    placeInput(inp, (p) => { bk.stops[+inp.dataset.stop] = p; saveDraft(); requote(); });
    inp.addEventListener('input', () => { if (!inp.value.trim() && bk.stops[+inp.dataset.stop]) { bk.stops[+inp.dataset.stop] = null; saveDraft(); requote(); } });
  });
  if ($('#addStop')) $('#addStop').onclick = () => { bk.stops = [...(bk.stops || []), null]; saveDraft(); stepTrip(el); setTimeout(() => $(`[data-stop="${bk.stops.length - 1}"]`)?.focus(), 50); };
  $$('[data-delstop]', el).forEach((b) => b.onclick = () => { bk.stops.splice(+b.dataset.delstop, 1); saveDraft(); stepTrip(el); requote(); });
  if ($('#to')) placeInput($('#to'), (p) => { bk.to = p; saveDraft(); requote(); });
  $$('[data-tt]', el).forEach((b) => b.onclick = () => {
    const was = bk.tripType; bk.tripType = b.dataset.tt;
    // Entering the airport tab keeps only the address on the non-airport side; leaving it restores both ends
    if (bk.tripType === 'airport' && was !== 'airport') { if (bk.airportDir === 'to') bk.to = null; else bk.from = null; }
    if (was === 'airport' && bk.tripType !== 'airport' && bk.quote?.fare?.airport) { bk.from = bk.from || bk.quote.from; bk.to = bk.to || bk.quote.to; }
    saveDraft(); stepTrip(el); requote();
  });
  if ($('#airSwap')) $('#airSwap').onclick = () => {
    bk.airportDir = bk.airportDir === 'to' ? 'from' : 'to';
    if (bk.airportDir === 'from') { bk.to = bk.from; bk.from = null; } else { bk.from = bk.to; bk.to = null; }
    saveDraft(); stepTrip(el); requote();
  };
  $$('[data-cage]', el).forEach((s) => s.onchange = () => { bk.childAges[+s.dataset.cage] = s.value === '' ? '' : +s.value; syncPax(); saveDraft(); drawCarResult(); });
  if ($('#term')) $('#term').onchange = (e) => { bk.terminal = e.target.value; saveDraft(); requote(); };
  if ($('#flight')) $('#flight').onchange = (e) => { bk.flight = e.target.value.trim(); saveDraft(); requote(); };
  $$('[data-pkg]', el).forEach((b) => b.onclick = () => { bk.rentalPackage = b.dataset.pkg; saveDraft(); stepTrip(el); requote(); });
  $('#to')?.addEventListener('input', (e) => { if (!e.target.value.trim() && bk.to) { bk.to = null; saveDraft(); requote(); } });
  const when = dateTimePicker($('#when'), { value: bk.pickupAt, label: 'Pickup date & time', onChange: (v) => { bk.pickupAt = v; saveDraft(); requote(); } });
  if (when.value !== bk.pickupAt) { bk.pickupAt = when.value; saveDraft(); }
  if ($('#swap')) $('#swap').onclick = () => { [bk.from, bk.to] = [bk.to, bk.from]; saveDraft(); stepTrip(el); requote(); };
  bindSteppers(el, (k, v) => {
    const seats = rc.seats;
    if (k === 'adults' || k === 'children') {
      const adults = k === 'adults' ? v : bk.adults, kids = k === 'children' ? v : bk.childAges.length;
      if (adults + kids > seats) { toast(`A Dzire carries max ${seats} passengers including children`, true); stepTrip(el); return; }
      bk.adults = adults;
      if (k === 'children') { while (bk.childAges.length < kids) bk.childAges.push(''); bk.childAges.length = kids; }
      syncPax(); saveDraft(); stepTrip(el); requote(); return;
    }
    if (k === 'days') bk.days = v; else bk.luggage[k] = v;
    saveDraft(); requote();
  });
  if ($('#gps')) $('#gps').onclick = () => {
    if (!navigator.geolocation) return toast('Location not supported on this device', true);
    toast('Getting your location…');
    navigator.geolocation.getCurrentPosition(async (pos) => {
      const p = await api(`/api/reverse?lat=${pos.coords.latitude}&lng=${pos.coords.longitude}`).catch(() => null);
      if (p) { bk.from = p; $('#from').value = p.name; saveDraft(); requote(); }
    }, () => toast('Location permission denied – type the pickup instead', true), { enableHighAccuracy: true, timeout: 10000 });
  };
  $$('[data-pick]', el).forEach((b) => b.onclick = () => {
    if (!map) return;
    const which = b.dataset.pick;
    toast(`Tap on the map to set the ${which === 'from' ? 'pickup' : 'drop'} point`);
    $('#map').scrollIntoView({ behavior: 'smooth', block: 'center' });
    map.getContainer().style.cursor = 'crosshair';
    map.once('click', async (e) => {
      map.getContainer().style.cursor = '';
      const p = await api(`/api/reverse?lat=${e.latlng.lat}&lng=${e.latlng.lng}`).catch(() => ({ name: `Pinned (${e.latlng.lat.toFixed(5)}, ${e.latlng.lng.toFixed(5)})`, lat: e.latlng.lat, lng: e.latlng.lng }));
      bk[which] = p; const inp = $('#' + which); if (inp) inp.value = p.name; saveDraft(); requote();
    });
  });
  $('[data-next]', el).onclick = () => {
    const err = $('#tripErr');
    const fail = (m) => { err.textContent = m; err.hidden = false; };
    if (air) { if (!(bk.airportDir === 'to' ? bk.from : bk.to)) return fail(`Choose your ${bk.airportDir === 'to' ? 'pickup' : 'drop'} address from the suggestions or the map.`); }
    else {
      if (!bk.from) return fail('Choose a pickup location from the suggestions or the map.');
      if (!bk.to && bk.tripType !== 'rental') return fail('Choose a drop location from the suggestions or the map.');
    }
    if (!bk.quote) return fail('Fare is still being calculated or the trip is not valid – please check the details above.');
    if (bk.source !== 'phone' && !custUser()) {
      saveDraft();
      toast('Log in or create a free account to book this fare');
      location.hash = '#/login?next=/book';
      return;
    }
    const emptyStop = (bk.stops || []).findIndex((s) => !s);
    if (['oneway', 'roundtrip'].includes(bk.tripType) && emptyStop >= 0) return fail(`Choose stop ${emptyStop + 1} from the suggestions, or remove it (✕).`);
    const noAge = bk.childAges.findIndex((a) => a === '' || a == null);
    if (noAge >= 0) return fail(`Choose the age of child ${noAge + 1}.`);
    syncPax();
    saveDraft(); setStep(1);
  };
  if (!bk.quote) requote();
}

// ---------- Step 2: passengers & luggage ----------
function stepPax(el) {
  const me = custUser();
  syncPax();
  if (me && bk.source !== 'phone' && !bk.passengers[0].name) bk.passengers[0].name = me.name || '';
  el.innerHTML = `<div class="card"><div class="row between mb"><h3>Passenger details</h3><span class="badge">${esc(paxSummary(bk.adults, bk.childAges))}</span></div>
    <p class="small muted mb">Only the lead passenger's name is required. Names of others are optional; children's ages are needed.</p>
    ${bk.passengers.map((p, i) => { const child = p.type === 'child', lead = i === 0; return `<div class="pax ${child ? 'pax-child' : ''}"><div class="pax-head">Passenger ${i + 1} ${lead ? '<span class="badge">Lead · adult 18+</span>' : child ? '<span class="badge warn">Child</span>' : '<span class="badge">Adult</span>'}</div>
      <div class="grid pax-grid">
        <label class="f"><span>Title ${lead ? '<span class="req">*</span>' : ''}</span><select data-p="${i}" data-k="title"><option value="">${lead ? 'Select' : '–'}</option>${TITLES[child ? 'child' : 'adult'].map((t) => `<option ${p.title === t ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
        <label class="f"><span>${lead ? 'Full name <span class="req">*</span>' : 'Name <span class="hint">optional</span>'}</span><input data-p="${i}" data-k="name" value="${esc(p.name)}" autocomplete="${lead ? 'name' : 'off'}" placeholder="${lead ? '' : child ? 'Child’s name' : 'Passenger name'}"></label>
        ${child ? `<label class="f"><span>Age <span class="req">*</span></span><select data-p="${i}" data-k="age">${ageOptions(p.age)}</select></label>`
          : `<label class="f"><span>Age ${lead ? '<span class="req">*</span>' : '<span class="hint">optional, 12+</span>'}</span><input data-p="${i}" data-k="age" type="number" inputmode="numeric" min="${lead ? 18 : 12}" max="120" value="${esc(p.age)}"></label>`}
        <label class="f"><span>Gender ${lead ? '<span class="req">*</span>' : ''}</span><select data-p="${i}" data-k="gender"><option value="">Select</option><option value="M" ${p.gender === 'M' ? 'selected' : ''}>Male</option><option value="F" ${p.gender === 'F' ? 'selected' : ''}>Female</option><option value="O" ${p.gender === 'O' ? 'selected' : ''}>Other</option></select></label>
      </div></div>`; }).join('')}
    <p class="small muted">Max ${state.config.rateCard.seats} passengers including children. <a href="#/book" id="backTrip">Change adults / children</a></p>
    <h3 class="mt2 mb">Luggage record</h3>
    <div class="grid g2">
      <div class="kv"><dt>Large bags</dt><dd>${bk.luggage.large}</dd><dt>Medium bags</dt><dd>${bk.luggage.medium}</dd><dt>Small bags</dt><dd>${bk.luggage.small}</dd></div>
      <label class="f">Approx. total weight (kg)<input id="lw" type="number" inputmode="decimal" min="0" max="200" value="${esc(bk.luggage.weightKg)}"></label>
    </div>
    <label class="f mt">Luggage description <span class="hint">colour, brand, fragile items – helps us record and match your bags</span><textarea id="ld" maxlength="300">${esc(bk.luggage.description)}</textarea></label>
    <div class="alert err" id="paxErr" hidden></div>
    <div class="row mt"><button class="btn btn-ghost" id="back">← Back</button><button class="btn" data-next>Continue →</button></div></div>`;
  $$('[data-p]', el).forEach((i) => i.oninput = i.onchange = () => {
    const p = bk.passengers[+i.dataset.p]; p[i.dataset.k] = i.value;
    if (i.dataset.k === 'title' && titleGender(i.value)) { p.gender = titleGender(i.value); const g = $(`[data-p="${i.dataset.p}"][data-k="gender"]`, el); if (g) g.value = p.gender; }
    if (p.type === 'child' && i.dataset.k === 'age') bk.childAges[+i.dataset.p - bk.adults] = i.value === '' ? '' : +i.value;
    saveDraft();
  });
  $('#lw').oninput = (e) => { bk.luggage.weightKg = e.target.value; saveDraft(); };
  $('#ld').oninput = (e) => { bk.luggage.description = e.target.value; saveDraft(); };
  $('#back').onclick = () => setStep(0);
  $('#backTrip').onclick = (e) => { e.preventDefault(); setStep(0); };
  $('[data-next]', el).onclick = () => {
    const fail = (m) => { const e = $('#paxErr'); e.textContent = m; e.hidden = false; };
    const lead = bk.passengers[0];
    if (String(lead.name).trim().length < 2) return fail('Enter the full name of the lead passenger.');
    if (!(+lead.age >= 18 && +lead.age <= 120)) return fail('The lead passenger must be an adult aged 18 or above.');
    if (bk.source !== 'phone' && (!lead.title || !lead.gender)) return fail('Choose the lead passenger’s title (Mr / Mrs / Ms / Dr) and gender.');
    const badAdult = bk.passengers.findIndex((p, i) => i > 0 && p.type === 'adult' && p.age !== '' && !(+p.age >= 12 && +p.age <= 120));
    if (badAdult >= 0) return fail(`Passenger ${badAdult + 1}: adults are 12 years or older – add younger passengers as children.`);
    const badChild = bk.passengers.findIndex((p) => p.type === 'child' && (p.age === '' || !(+p.age >= 0 && +p.age <= CHILD_MAX_AGE)));
    if (badChild >= 0) return fail(`Passenger ${badChild + 1}: choose the child’s age (0–11 years).`);
    if (!bk.customer.name) bk.customer.name = bk.passengers[0].name;
    saveDraft(); setStep(2);
  };
}

// ---------- Step 3: contact & ID ----------
function stepContact(el) {
  const c = bk.customer;
  const lockContact = bk.source !== 'phone' && !!custUser();
  const saved = lockContact ? custUser()?.savedId : null;
  setTimeout(() => drawBilling(), 0);
  const types = state.config.idTypes;
  el.innerHTML = `<div class="card"><h3>Contact & identity</h3><p class="small muted mb">Mobile, email and one government photo ID are required for every booking (passenger safety rule).</p>
    <div class="grid g2">
      <label class="f"><span>Booking person's name <span class="req">*</span></span><input id="cn" value="${esc(c.name)}" autocomplete="name"></label>
      <label class="f"><span>Mobile number <span class="req">*</span></span><input id="cp" type="tel" inputmode="numeric" maxlength="14" placeholder="10-digit mobile" value="${esc(c.phone)}" autocomplete="tel-national" ${lockContact ? 'readonly' : ''}><span class="hint">${lockContact ? 'From your account · ' : ''}OTP will be sent here</span></label>
      <label class="f"><span>Email <span class="req">*</span></span><input id="ce" type="email" value="${esc(c.email)}" autocomplete="email" ${lockContact ? 'readonly' : ''}><span class="hint">${lockContact ? 'From your account · ' : ''}Invoice & OTP will be emailed</span></label>
      ${saved ? `<div class="f" style="grid-column:1/-1"><label class="row small consent" style="gap:8px"><input type="checkbox" id="useSaved" ${bk.useSavedId !== false ? 'checked' : ''}> <span>Use my saved ID: <b>${esc(saved.label)} ${esc(saved.masked)}</b></span></label></div>` : ''}
      <label class="f idf"><span>ID card type <span class="req">*</span></span><select id="it">${Object.entries(types).map(([k, v]) => `<option value="${k}" ${c.idType === k ? 'selected' : ''}>${esc(v.label)}</option>`).join('')}</select></label>
      <label class="f idf"><span>ID card number <span class="req">*</span></span><input id="in" value="${esc(c.idNumber)}" autocomplete="off" autocapitalize="characters" spellcheck="false"><span class="hint" id="ih">${esc(types[c.idType].hint)}</span></label>
      <label class="f idf">Upload ID (optional)<input id="idf" type="file" accept="image/png,image/jpeg,image/webp,application/pdf"><span class="hint">JPG/PNG/PDF up to 2.5 MB – speeds up verification</span></label>
    </div>
    <label class="f mt">Notes for driver (optional)<textarea id="nt" maxlength="500" placeholder="Flight no., landmark, child seat request…">${esc(bk.notes)}</textarea></label>
    ${lockContact ? `<label class="small mt consent idf"><input type="checkbox" id="saveId" ${bk.saveId !== false ? 'checked' : ''}> <span>Save this ID (encrypted) to my account for my next bookings</span></label>` : ''}
    <label class="small mt consent"><input type="checkbox" id="agree"> <span>I confirm the details are correct and agree that Shubh-Travel may store my ID & trip details for passenger safety and invoicing. ID numbers are stored encrypted.</span></label>
    <div id="billBox"></div>
    <div class="alert err" id="cErr" hidden></div>
    <div class="row mt"><button class="btn btn-ghost" id="back">← Back</button><button class="btn" data-next>${lockContact ? 'Book & pay →' : 'Send OTP & Book'}</button></div></div>`;
  const showId = () => $$('.idf', el).forEach((x) => { x.hidden = !!(saved && $('#useSaved')?.checked); });
  if ($('#useSaved')) $('#useSaved').onchange = (e) => { bk.useSavedId = e.target.checked; saveDraft(); showId(); };
  if ($('#saveId')) $('#saveId').onchange = (e) => { bk.saveId = e.target.checked; saveDraft(); };
  showId();
  const bind = (id, fn) => { $(id).oninput = (e) => { fn(e.target.value); saveDraft(); }; };
  bind('#cn', (v) => c.name = v); bind('#cp', (v) => c.phone = v); bind('#ce', (v) => c.email = v); bind('#nt', (v) => bk.notes = v);
  const checkId = debounce(async () => {
    const h = $('#ih'); if (!c.idNumber.trim()) { h.className = 'hint'; h.textContent = types[c.idType].hint; return; }
    const r = await api('/api/validate-id', { method: 'POST', body: { type: c.idType, number: c.idNumber } }).catch(() => null);
    if (!r || !document.body.contains(h)) return; // user already moved to another step
    h.className = 'hint ' + (r.ok ? 'ok' : 'err');
    h.textContent = r.ok ? `✓ Valid format (${r.masked})` : `⚠ ${r.error} – you can still continue; we'll verify manually`;
  }, 400);
  $('#it').onchange = (e) => { c.idType = e.target.value; saveDraft(); checkId(); $('#ih').textContent = types[c.idType].hint; };
  $('#in').oninput = (e) => { c.idNumber = e.target.value; checkId(); };
  if (c.idNumber) checkId();
  let idDoc = null;
  $('#idf').onchange = (e) => {
    const f = e.target.files[0]; idDoc = null; if (!f) return;
    if (f.size > 2.5 * 1024 * 1024) { toast('File too large – max 2.5 MB', true); e.target.value = ''; return; }
    const r = new FileReader(); r.onload = () => (idDoc = r.result); r.readAsDataURL(f);
  };
  $('#back').onclick = () => setStep(1);
  $('[data-next]', el).onclick = async (ev) => {
    const err = $('#cErr'); err.hidden = true;
    const fail = (m) => { err.textContent = m; err.hidden = false; };
    if (c.name.trim().length < 2) return fail('Enter your full name.');
    if (!/^[6-9]\d{9}$/.test(c.phone.replace(/\D/g, '').replace(/^91(?=\d{10}$)/, '').replace(/^0/, ''))) return fail('Enter a valid 10-digit Indian mobile number.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(c.email.trim())) return fail('Enter a valid email address.');
    const useSaved = !!(saved && $('#useSaved')?.checked);
    if (!useSaved && c.idNumber.replace(/[\s-]/g, '').length < 6) return fail('Enter your ID card number.');
    if (!$('#agree').checked) return fail('Please accept the declaration to continue.');
    busy(ev.currentTarget, true, 'Booking…');
    try {
      const r = await api('/api/bookings', { method: 'POST', admin: bk.source === 'phone', body: {
        from: bk.from, to: bk.to, pickupAt: fromLocalInput(bk.pickupAt), tripType: bk.tripType, days: bk.days,
        luggage: bk.luggage, passengers: bk.passengers, customer: c, notes: bk.notes, idDoc, source: bk.source,
        rentalPackage: bk.tripType === 'rental' ? bk.rentalPackage : undefined, billing: bk.billing, companyId: bk.companyId || undefined, stops: stopsBody(), ...airBody(),
        useSavedId: useSaved || undefined, saveId: lockContact ? $('#saveId')?.checked !== false : undefined,
      } });
      bk.booking = r;
      if (lockContact) api('/api/auth/me').then((me) => store.set('custUser', me)).catch(() => {});
      // Logged-in customers are already verified: go straight to payment (or done, for company billing)
      if (r.verified) {
        if (r.billing === 'company') { store.del('draft'); const id = r.id; bk = null; toast('Booking confirmed and billed to your company ✓'); location.hash = `#/booking/${id}`; return; }
        setStep(4); return;
      }
      setStep(3);
    } catch (e) { fail(e.message); busy(ev.currentTarget, false); }
  };
}

// Bill to: personal (UPI) or the employee's company account (monthly invoice). Office phone bookings can pick any company.
async function drawBilling() {
  const box = $('#billBox'); if (!box) return;
  let opts = [];
  if (bk.source === 'phone') {
    const cos = await api('/api/admin/companies', { admin: true }).catch(() => []);
    opts = cos.filter((c) => c.active).map((c) => ({ id: String(c.id), name: c.name }));
  } else if (custUser()?.company) opts = [{ id: '', name: custUser().company.name }];
  if (!opts.length) { bk.billing = 'personal'; bk.companyId = ''; box.innerHTML = ''; return; }
  const cur = bk.billing === 'company' ? (bk.companyId || '') : null;
  box.innerHTML = `<fieldset class="pax mt"><legend class="small muted" style="padding:0 6px">Bill to</legend><div class="grid">
    <label class="row small" style="gap:8px"><input type="radio" name="bill" value="personal" ${cur === null ? 'checked' : ''} style="width:auto;min-height:auto"> ${bk.source === 'phone' ? 'Customer pays (UPI / cash)' : 'Me – pay now by UPI'}</label>
    ${opts.map((o) => `<label class="row small" style="gap:8px"><input type="radio" name="bill" value="co:${esc(o.id)}" ${cur === o.id ? 'checked' : ''} style="width:auto;min-height:auto"> 🏢 <b>${esc(o.name)}</b> – company account, monthly GST invoice (no payment now)</label>`).join('')}
  </div></fieldset>`;
  box.onchange = (e) => {
    const v = e.target.value || '';
    if (v === 'personal') { bk.billing = 'personal'; bk.companyId = ''; } else { bk.billing = 'company'; bk.companyId = v.slice(3); }
    saveDraft();
  };
}

// ---------- Step 4: OTP ----------
function stepOtp(el) {
  const b = bk.booking;
  const phone = bk.customer.phone.replace(/\D/g, '').slice(-10);
  el.innerHTML = `<div class="card center">
    <h3>Verify your booking</h3>
    <p class="muted mt">Booking <b>${esc(b.id)}</b> is reserved. Enter the 6-digit OTP sent to <b>+91 ${esc(phone.replace(/^(\d{2})\d{4}/, '$1XXXX'))}</b> and <b>${esc(bk.customer.email)}</b>.</p>
    ${b.idCheck && !b.idCheck.ok ? `<div class="alert warn small">ID format looks unusual (${esc(b.idCheck.error)}). Our team will verify it before the trip.</div>` : ''}
    <div id="devOtp"></div>
    <input id="otp" class="otp-input mt" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="••••••" aria-label="OTP">
    <div class="alert err" id="oErr" hidden></div>
    <div class="row mt" style="justify-content:center"><button class="btn" id="verify">Verify OTP</button><button class="btn btn-ghost" id="resend" disabled>Resend</button></div>
    <p class="small muted mt">Didn't get it? Check spam folder, or call <a href="tel:${esc(state.config.business.phone)}">${esc(state.config.business.phone)}</a>.</p></div>`;
  const showDev = (o) => { if (o?.devOtp) $('#devOtp').innerHTML = `<div class="alert info small">Test mode (no SMS gateway configured): your OTP is <b>${esc(o.devOtp)}</b></div>`; };
  showDev(b.otp);
  let left = 30; const rs = $('#resend');
  const tick = () => { rs.textContent = left > 0 ? `Resend in ${left}s` : 'Resend OTP'; rs.disabled = left > 0; if (left-- > 0) rs._t = setTimeout(tick, 1000); };
  tick();
  rs.onclick = async () => {
    try { const o = await api(`/api/bookings/${b.id}/otp/resend`, { method: 'POST', admin: bk.source === 'phone', body: {} }); showDev(o); toast('New OTP sent'); left = 30; tick(); }
    catch (e) { toast(e.message, true); }
  };
  const otp = $('#otp'); otp.focus();
  otp.oninput = () => { otp.value = otp.value.replace(/\D/g, ''); if (otp.value.length === 6) $('#verify').click(); };
  $('#verify').onclick = async (ev) => {
    const err = $('#oErr'); err.hidden = true;
    if (otp.value.length !== 6) { err.textContent = 'Enter the 6-digit OTP'; err.hidden = false; return; }
    busy(ev.currentTarget, true, 'Verifying…');
    try {
      const v = await api(`/api/bookings/${b.id}/otp/verify`, { method: 'POST', admin: bk.source === 'phone', body: { code: otp.value } }); clearTimeout(rs._t);
      if (v.billing === 'company') { store.del('draft'); bk = null; toast('Verified ✓ – booking confirmed and billed to your company'); location.hash = `#/booking/${b.id}`; return; }
      toast('Verified ✓'); setStep(4);
    }
    catch (e) { err.textContent = e.message; err.hidden = false; busy(ev.currentTarget, false); }
  };
}

// Load Razorpay Checkout once (only when a gateway payment is actually started).
let rzScript;
function loadRazorpay() {
  if (window.Razorpay) return Promise.resolve();
  if (rzScript) return rzScript;
  rzScript = new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = 'https://checkout.razorpay.com/v1/checkout.js';
    s.onload = res;
    s.onerror = () => { rzScript = null; rej(new Error('Could not load the secure payment window. Please use the UPI QR below.')); };
    document.head.appendChild(s);
  });
  return rzScript;
}

// ---------- Step 5: payment ----------
async function stepPay(el) {
  const b = bk.booking;
  el.innerHTML = '<div class="card center"><span class="spinner"></span> Preparing payment…</div>';
  try {
    let p = await api(`/api/bookings/${b.id}/payment`, { admin: bk.source === 'phone' });
    const biz = state.config.business;
    const gw = !!state.config.razorpay?.enabled;
    const finishPaid = (msg) => { store.del('draft'); const id = b.id; bk = null; toast(msg); location.hash = `#/booking/${id}`; };

    // Razorpay Checkout: confirms the booking automatically on success — the customer never types a UTR.
    const gwBlock = gw ? `
      <button class="btn btn-block" id="rzpay">Pay ${inr(p.amount)} securely</button>
      <p class="small muted mt">UPI · Card · Netbanking · Wallets — your booking is confirmed instantly, no transaction ID to type.</p>
      <div class="alert err mt" id="rzErr" hidden></div>
      <div class="row" style="align-items:center;gap:10px;margin:18px 0"><hr style="flex:1;border:0;border-top:1px solid var(--line)"><span class="small muted">or pay by UPI QR</span><hr style="flex:1;border:0;border-top:1px solid var(--line)"></div>` : '';

    el.innerHTML = `<div class="card center">
      <h3>${gw ? 'Pay ' + inr(p.amount) : 'Pay by UPI'}</h3>
      ${gw ? '' : `<div class="amount mt">${inr(p.amount)}</div>`}
      <p class="small muted">Booking ${esc(b.id)} · ${esc(fmtDT(fromLocalInput(bk.pickupAt)))}</p>
      ${gwBlock}
      <div id="upiBox">${upiBlock(p)}</div>
      <hr style="border:0;border-top:1px solid var(--line);margin:18px 0">
      <label class="f" style="text-align:left">After paying, enter the UPI transaction ID / UTR (12 digits) <input id="utr" inputmode="text" maxlength="22" autocapitalize="characters" placeholder="e.g. 412345678901"></label>
      <div class="alert err" id="pErr" hidden></div>
      <button class="btn btn-block mt${gw ? ' btn-ghost' : ''}" id="paid">I have paid – confirm booking</button>
      <p class="small muted mt">After payment you can also <a href="tel:${esc(biz.phone)}">call ${esc(biz.phone)}</a> or <a href="https://wa.me/${esc(biz.whatsapp)}?text=${encodeURIComponent('Booking ' + b.id + ' – payment done')}" target="_blank" rel="noopener">WhatsApp us</a> to share extra travel information. Your GST invoice is issued as soon as payment is verified.</p>
    </div>`;

    if (gw) $('#rzpay').onclick = async (ev) => {
      const err = $('#rzErr'); err.hidden = true;
      busy(ev.currentTarget, true, 'Starting secure payment…');
      try {
        await loadRazorpay();
        const o = await api(`/api/bookings/${b.id}/razorpay/order`, { method: 'POST', admin: bk.source === 'phone' });
        if (o.alreadyPaid) { finishPaid('Booking already confirmed'); return; }
        const rzp = new window.Razorpay({
          key: o.keyId, order_id: o.orderId, amount: o.amount, currency: o.currency,
          name: o.name || 'Shubh-Travel', description: 'Cab booking ' + b.id, theme: { color: '#4f2fd6' },
          prefill: { name: bk.customer?.name || '', contact: (bk.customer?.phone || '').replace(/\D/g, '').slice(-10), email: bk.customer?.email || '' },
          handler: async (resp) => {
            try {
              await api(`/api/bookings/${b.id}/razorpay/verify`, { method: 'POST', admin: bk.source === 'phone', body: { razorpay_order_id: resp.razorpay_order_id, razorpay_payment_id: resp.razorpay_payment_id, razorpay_signature: resp.razorpay_signature } });
              finishPaid('Payment successful — booking confirmed');
            } catch (e) { err.textContent = e.message; err.hidden = false; busy(ev.currentTarget, false); }
          },
          modal: { ondismiss: () => busy(ev.currentTarget, false) },
        });
        rzp.on('payment.failed', (r) => { err.textContent = (r?.error?.description || 'Payment failed or was cancelled') + '. You can retry or use the UPI QR below.'; err.hidden = false; busy(ev.currentTarget, false); });
        rzp.open();
      } catch (e) { err.textContent = e.message; err.hidden = false; busy(ev.currentTarget, false); }
    };

    $('#upiBox').onclick = async (e) => {
      const c = e.target.closest('[data-copyupi]');
      if (c) { navigator.clipboard?.writeText(c.dataset.copyupi).then(() => toast('UPI ID copied')); return; }
      const s = e.target.closest('[data-upi]'); if (!s || s.dataset.upi === p.account) return;
      try { p = await api(`/api/bookings/${b.id}/payment?to=${encodeURIComponent(s.dataset.upi)}`, { admin: bk.source === 'phone' }); $('#upiBox').innerHTML = upiBlock(p); }
      catch (er) { toast(er.message, true); }
    };
    $('#paid').onclick = async (ev) => {
      const err = $('#pErr'); err.hidden = true;
      busy(ev.currentTarget, true, 'Submitting…');
      try {
        await api(`/api/bookings/${b.id}/payment`, { method: 'POST', admin: bk.source === 'phone', body: { ref: $('#utr').value.trim(), to: p.account } });
        store.del('draft'); const id = b.id; bk = null;
        toast('Payment submitted – we are verifying it');
        location.hash = `#/booking/${id}`;
      } catch (e) { err.textContent = e.message; err.hidden = false; busy(ev.currentTarget, false); }
    };
  } catch (e) { el.innerHTML = `<div class="card"><div class="alert err">${esc(e.message)}</div></div>`; }
}
