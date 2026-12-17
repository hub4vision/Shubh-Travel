import { $, $$, esc, inr, api, store, toast, busy, makeMap, icons, fitAll, fmtDT, fmtT, mins, state, statusBadge, paxFromList } from './core.js';

let tab = 'bookings';
let trackTimer = null;
let dueTimer = null;
export function stopAdminTimers() { clearInterval(trackTimer); trackTimer = null; clearInterval(dueTimer); dueTimer = null; }

const me = () => store.get('adminUser') || { username: 'owner', name: 'Owner', role: 'owner' };
const isOwner = () => me().role === 'owner';

export function renderAdmin(main, params) {
  stopAdminTimers();
  // Tokens from before staff accounts ("<exp>.<sig>") are no longer valid
  if (!store.get('adminToken') || String(store.get('adminToken')).split('.').length !== 3) { store.del('adminToken'); return renderLogin(main); }
  tab = params.get('tab') || tab;
  const u = me();
  main.innerHTML = `<div class="wrap">
    <div class="row between"><h1 class="sec-title">${isOwner() ? 'Owner dashboard' : 'Office dashboard'}</h1><div class="row"><span class="small muted">Signed in as <b>${esc(u.name)}</b> (${esc(u.username)})</span><a class="btn btn-sm btn-acc" href="#/book?source=phone">+ Phone booking</a><button class="btn btn-sm btn-ghost" id="logout">Log out</button></div></div>
    <div class="stats mt" id="stats"></div>
    <div class="tabs mt2" role="tablist">
      <button data-t="bookings" class="${tab === 'bookings' ? 'on' : ''}">Bookings</button>
      <button data-t="track" class="${tab === 'track' ? 'on' : ''}">Track by car number</button>
      <button data-t="fleet" class="${tab === 'fleet' ? 'on' : ''}">Fleet & GPS</button>
      <button data-t="companies" class="${tab === 'companies' ? 'on' : ''}">Companies (B2B)</button>
      <button data-t="partners" class="${tab === 'partners' ? 'on' : ''}">Partners & drivers</button>
      ${isOwner() ? `<button data-t="settlement" class="${tab === 'settlement' ? 'on' : ''}">💵 Driver payouts</button>` : ''}
      ${isOwner() ? `<button data-t="profit" class="${tab === 'profit' ? 'on' : ''}">📈 Profit</button>` : ''}
      ${isOwner() ? `<button data-t="visitors" class="${tab === 'visitors' ? 'on' : ''}">📊 Visitors</button>` : ''}
      <button data-t="assistant" class="${tab === 'assistant' ? 'on' : ''}">🤖 Assistant</button>
      <button data-t="security" class="${tab === 'security' ? 'on' : ''}">${isOwner() ? 'Staff & security' : 'My account'}</button>
    </div><div id="tabBody"></div></div>`;
  $('#logout').onclick = () => { store.del('adminToken'); store.del('adminUser'); renderAdmin(main, params); };
  $$('[data-t]').forEach((b) => b.onclick = () => { location.hash = `#/admin?tab=${b.dataset.t}`; });
  loadStats();
  ({ bookings: tabBookings, track: tabTrack, fleet: tabFleet, companies: tabCompanies, partners: tabPartners, settlement: tabSettlement, profit: tabProfit, visitors: tabVisitors, assistant: tabAssistant, security: tabSecurity }[tab] || tabBookings)($('#tabBody'), params);
}

function handleAuth(e, main) {
  if (e.status === 401) { store.del('adminToken'); toast('Session expired – log in again', true); renderLogin(main || $('#main')); return true; }
  toast(e.message, true); return false;
}

function renderLogin(main) {
  main.innerHTML = `<section class="auth-page auth-office"><div class="auth-shell">
    <aside class="auth-brand">
      <span class="pill">🔒 Shubh-Travel office</span>
      <h2>Run every trip from one dashboard</h2>
      <ul class="auth-points">
        <li><b>📋 Bookings &amp; payments</b><span>Confirm trips, verify UPI payments, issue GST invoices</span></li>
        <li><b>🚖 Assign cab &amp; driver</b><span>Send the live tracking link to customer and company</span></li>
        <li><b>🛰️ Live fleet map</b><span>See every Dzire on the map with GPS</span></li>
        <li><b>🤝 Partners &amp; companies</b><span>Review fleet and driver applications, corporate accounts</span></li>
      </ul>
      <img class="auth-car" src="/img/car/cab-1-s.webp" alt="Shubh-Travel Maruti Suzuki Dzire" loading="lazy">
    </aside>
    <div class="auth-main">
      <div class="auth-head"><span class="auth-lock" aria-hidden="true">🔐</span><h1 class="auth-title">Office login</h1></div><p class="muted mb">For the owner and office staff only.</p>
      <form class="card auth-card" id="lf">
        <label class="f">Username<input id="un" required autocomplete="username" autocapitalize="none" spellcheck="false"></label>
        <label class="f">Password<input type="password" id="pw" required autocomplete="current-password"></label>
        <label class="f" id="cw" hidden>Authenticator code<input id="code" inputmode="numeric" maxlength="6" autocomplete="one-time-code" placeholder="6-digit code"></label>
        <div class="alert err" id="le" hidden></div><button class="btn btn-block mt">Log in</button>
      </form>
    </div></div></section>`;
  $('#lf').onsubmit = async (e) => {
    e.preventDefault();
    const btn = $('button', e.target); busy(btn, true);
    try {
      const r = await api('/api/admin/login', { method: 'POST', body: { username: $('#un').value, password: $('#pw').value, code: $('#code').value || undefined } });
      store.set('adminToken', r.token); store.set('adminUser', r.user); renderAdmin(main, new URLSearchParams());
    } catch (er) {
      if (er.data?.need2fa) { $('#cw').hidden = false; $('#code').focus(); }
      const x = $('#le'); x.textContent = er.message; x.hidden = false;
    } finally { busy(btn, false); }
  };
}

async function loadStats() {
  try {
    const s = await api('/api/admin/stats', { admin: true });
    const by = s.byStatus;
    $('#stats').innerHTML = [
      ['Trips today', s.todayTrips], ['To verify payment', by.payment_review || 0], ['Confirmed (assign cab)', by.confirmed || 0],
      ['On trip', by.on_trip || 0], ['Completed', by.completed || 0], ['Revenue (paid)', inr(s.revenue)],
    ].map(([k, v]) => `<div class="stat"><b>${v}</b><span>${k}</span></div>`).join('');
  } catch (e) { handleAuth(e); }
}

// ---------- bookings ----------
let vehiclesCache = [];
async function tabBookings(el) {
  el.innerHTML = `<div id="liveDue"></div><div class="row mb"><input id="q" placeholder="Search ID, name or mobile" style="max-width:280px"><select id="st" style="max-width:220px"><option value="">All statuses</option>${Object.entries(state.config.statusLabels).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('')}</select><button class="btn btn-sm" id="go">Search</button></div>
    <p class="tbl-hint">↔ Swipe the table sideways to see payment, status and actions.</p>
    <div class="card tbl-wrap" style="padding:0"><table class="tbl"><thead><tr><th>Booking</th><th>Pickup</th><th>Route</th><th>Customer</th><th>Fare / Payment</th><th>Status</th><th>Actions</th></tr></thead><tbody id="rows"><tr><td colspan="7"><span class="spinner"></span></td></tr></tbody></table></div>`;
  loadDue(); dueTimer = setInterval(() => (document.body.contains($('#liveDue')) ? loadDue() : stopAdminTimers()), 60000);
  const load = async () => {
    try {
      const [rows, vs] = await Promise.all([api(`/api/admin/bookings?q=${encodeURIComponent($('#q').value)}&status=${$('#st').value}`, { admin: true }), api('/api/admin/vehicles', { admin: true })]);
      vehiclesCache = vs;
      $('#rows').innerHTML = rows.length ? rows.map(row).join('') : '<tr><td colspan="7" class="muted">No bookings yet.</td></tr>';
    } catch (e) { handleAuth(e); }
  };
  $('#go').onclick = load; $('#q').onkeydown = (e) => e.key === 'Enter' && load(); $('#st').onchange = load;
  $('#rows').onclick = async (e) => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    const id = b.dataset.id, act = b.dataset.act;
    try {
      if (act === 'pay') { const r = await api(`/api/admin/bookings/${id}/confirm-payment`, { method: 'POST', admin: true, body: {} }); toast(`Payment confirmed · Invoice ${r.invoiceNo}`); }
      else if (act === 'payoff') {
        const method = prompt('Payment received by (UPI / Cash / Bank transfer)?', 'Cash'); if (!method) return;
        const ref = prompt('Reference (optional)', '') || undefined;
        const r = await api(`/api/admin/bookings/${id}/confirm-payment`, { method: 'POST', admin: true, body: { method, ref, force: true } }); toast(`Marked paid · Invoice ${r.invoiceNo}`);
      }
      else if (act === 'reject') { const reason = prompt('Reason (shown in timeline)', 'Payment not received'); if (reason === null) return; await api(`/api/admin/bookings/${id}/reject-payment`, { method: 'POST', admin: true, body: { reason } }); toast('Payment rejected'); }
      else if (act === 'assign') { const v = $(`#veh-${id}`).value; if (!v) return toast('Select a vehicle', true); await api(`/api/admin/bookings/${id}/status`, { method: 'POST', admin: true, body: { status: 'assigned', vehicleNumber: v } }); toast('Cab assigned'); }
      else if (act === 'completed' && b.dataset.rental) {
        const km = prompt('Rental finished. Total km driven (leave empty to use the GPS distance):', '');
        if (km === null) return;
        const hrs = prompt('Hours used (leave empty to use start → now):', '');
        if (hrs === null) return;
        const r = await api(`/api/admin/bookings/${id}/status`, { method: 'POST', admin: true, body: { status: 'completed', actualKm: km.trim(), actualHours: hrs.trim() } });
        const ex = r.rental?.extras;
        toast(ex?.total ? `Completed – extra charges ${inr(ex.total)} ${ex.status === 'billed' ? 'billed to company' : 'due from customer'}` : 'Completed – no extra charges');
      }
      else if (act === 'wa') { await waDialog(id); return; }
      else if (act === 'sendlive') {
        const r = await api(`/api/admin/bookings/${id}/send-live`, { method: 'POST', admin: true, body: {} });
        toast(`Live link sent by SMS/WhatsApp to ${r.recipients} contact(s)`);
        navigator.clipboard?.writeText(r.url).catch(() => {});
      }
      else if (act === 'extrapaid') {
        const method = prompt('Extra charges received by (UPI / Cash)?', 'UPI'); if (!method) return;
        const ref = prompt('UPI reference (optional)', '') || undefined;
        const r = await api(`/api/admin/bookings/${id}/extra-paid`, { method: 'POST', admin: true, body: { method, ref } }); toast(`Extras paid · Invoice ${r.invoiceNo}`);
      }
      else if (['on_trip', 'completed', 'cancelled'].includes(act)) {
        if (act === 'cancelled' && !confirm('Cancel booking ' + id + '?')) return;
        await api(`/api/admin/bookings/${id}/status`, { method: 'POST', admin: true, body: { status: act } }); toast('Updated');
      }
      else if (act === 'idok') { await api(`/api/admin/bookings/${id}/verify-id`, { method: 'POST', admin: true, body: { verified: true } }); toast('ID marked verified'); }
      else if (act === 'iddoc') {
        const r = await fetch(`/api/admin/bookings/${id}/id-doc`, { headers: { Authorization: 'Bearer ' + store.get('adminToken') } });
        if (!r.ok) return toast(r.status === 401 ? 'Session expired – log in again' : 'Could not open document', true);
        const blob = await r.blob(), url = URL.createObjectURL(blob);
        if (blob.type === 'application/pdf') { const a = document.createElement('a'); a.href = url; a.download = `${id}-id.pdf`; a.click(); }
        else window.open(url, '_blank');
        setTimeout(() => URL.revokeObjectURL(url), 60000);
        return;
      }
      load(); loadStats();
    } catch (er) { handleAuth(er); }
  };
  load();
}

function row(b) {
  const act = (a, label, cls = 'btn-ghost') => `<button class="btn btn-sm ${cls}" data-act="${a}" data-id="${esc(b.id)}"${b.rental ? ' data-rental="1"' : ''}>${label}</button>`;
  const acts = [];
  if (b.status === 'payment_review') acts.push(act('pay', '✓ Payment received', 'btn-ok'), act('reject', 'Not received'));
  if (['otp_pending', 'payment_pending'].includes(b.status)) acts.push(act('payoff', 'Mark paid (cash/call)'));
  if (['confirmed', 'assigned'].includes(b.status)) acts.push(`<select id="veh-${esc(b.id)}" style="min-height:36px;padding:6px;font-size:.85rem"><option value="">Select cab…</option>${vehiclesCache.filter((v) => v.active).map((v) => `<option ${b.vehicle?.number === v.number ? 'selected' : ''}>${esc(v.number)}</option>`).join('')}</select>`, act('assign', b.status === 'assigned' ? 'Reassign' : 'Assign'));
  if (b.status === 'assigned') acts.push(act('on_trip', '▶ Start trip', ''));
  if (['assigned', 'on_trip'].includes(b.status)) acts.push(act('wa', '📲 WhatsApp live link', 'btn-ok'), act('sendlive', b.live?.sentAt ? '📍 Resend automatically' : '📍 Send automatically'));
  if (b.status === 'on_trip') acts.push(act('completed', b.rental ? '■ End rental (km/hours)' : '■ Complete trip', 'btn-ok'));
  if (b.rental?.extras?.status === 'due') acts.push(act('extrapaid', `✓ Extras ${inr(b.rental.extras.total)} received`, 'btn-ok'));
  if (!b.customer.idVerified) acts.push(act('idok', 'Mark ID verified'));
  if (b.customer.hasIdDoc) acts.push(act('iddoc', 'View ID doc'));
  if (!['on_trip', 'completed', 'cancelled'].includes(b.status)) acts.push(act('cancelled', 'Cancel'));
  return `<tr><td><a href="#/booking/${esc(b.id)}"><b>${esc(b.id)}</b></a><br><span class="small muted">${b.source === 'phone' ? '📞 phone' : '🌐 web'}</span>${b.rental ? `<br><span class="badge">⏱️ ${esc(b.rental.label)}</span>` : ''}${b.company ? `<br><span class="badge">🏢 ${esc(b.company.name)}</span>` : ''}</td>
    <td>${esc(fmtDT(b.pickupAt))}</td>
    <td class="small">${esc(b.pickup.name)}${(b.route?.stops || []).length ? `<br><span class="muted">via ${(b.route.stops).map((x) => esc(x.name)).join(' · ')}</span>` : ''}<br>→ ${esc(b.drop.name)}<br><span class="muted">${b.distanceKm} km · ${esc(paxFromList(b.passengers))} · ${b.luggage.large + b.luggage.medium + b.luggage.small} bags</span></td>
    <td class="small">${esc(b.customer.name)}<br><a href="tel:+91${esc(b.customer.phone)}">${esc(b.customer.phone)}</a><br>${esc(b.customer.email)}<br>${esc(b.customer.idLabel)}: ${esc(b.idNumber || b.customer.idMasked)} ${b.customer.idVerified ? '✅' : b.customer.idFormatValid ? '☑️' : '⚠️'}</td>
    <td class="small"><b>${inr(b.total)}</b><br>${esc(b.payment.status)}${b.payment.ref ? `<br>Ref ${esc(b.payment.ref)}` : ''}${b.rental?.extras?.total ? `<br>Extras ${inr(b.rental.extras.total)} (${esc(b.rental.extras.status)})` : ''}${b.invoiceNo ? `<br><a href="#/invoice/${esc(b.id)}">${esc(b.invoiceNo)}</a>` : ''}</td>
    <td>${statusBadge(b.status, b.statusLabel)}${b.vehicle ? `<br><span class="small">${esc(b.vehicle.number)}</span>` : ''}</td>
    <td><div class="row" style="gap:6px">${acts.join('')}</div></td></tr>`;
}

// ---------- track by car number ----------
function tabTrack(el, params) {
  el.innerHTML = `<div class="card"><form class="row" id="tf">
      <label class="f" style="flex:1;min-width:180px">Car number<input id="vn" required placeholder="e.g. DL1CAB1234" value="${esc(params.get('car') || '')}" autocapitalize="characters"></label>
      <label class="f">History<select id="hr"><option value="1">Last 1 hour</option><option value="6" selected>Last 6 hours</option><option value="24">Last 24 hours</option><option value="72">Last 3 days</option><option value="date">Specific date…</option></select></label>
      <label class="f" id="dw" hidden>Date<input type="date" id="dt"></label>
      <button class="btn" style="align-self:flex-end">Track</button></form>
    <div id="tmeta" class="small mt"></div></div>
    <div class="card"><div id="amap" class="map tall"></div>
      <div class="row mt"><button class="btn btn-sm btn-ghost" id="replay" disabled>▶ Replay route</button><span class="small muted" id="legend"></span></div></div>`;
  $('#hr').onchange = (e) => ($('#dw').hidden = e.target.value !== 'date');
  const map = makeMap($('#amap'), { scroll: true });
  let lay = [], data = null, autoFit = true;
  const draw = () => {
    lay.forEach((l) => map.removeLayer(l)); lay = [];
    const d = data;
    if (d.booking?.route?.length) lay.push(L.polyline(d.booking.route, { color: '#3b1fd1', weight: 5, opacity: 0.4, dashArray: '8 8' }).addTo(map));
    if (d.booking) {
      lay.push(L.marker([d.booking.pickup.lat, d.booking.pickup.lng], { icon: icons.pickup() }).addTo(map).bindTooltip('Pickup: ' + d.booking.pickup.name));
      lay.push(L.marker([d.booking.drop.lat, d.booking.drop.lng], { icon: icons.drop() }).addTo(map).bindTooltip('Drop: ' + d.booking.drop.name));
    }
    if (d.trail.length) lay.push(L.polyline(d.trail.map((p) => [p[0], p[1]]), { color: '#0f9d58', weight: 5 }).addTo(map));
    if (d.trail.length) lay.push(L.circleMarker([d.trail[0][0], d.trail[0][1]], { radius: 6, color: '#0f9d58', fillOpacity: 1 }).addTo(map).bindTooltip('Start ' + fmtT(d.trail[0][2])));
    if (d.last) lay.push(L.marker([d.last.lat, d.last.lng], { icon: icons.car(d.last.heading), zIndexOffset: 1000 }).addTo(map).bindTooltip(d.vehicle.number));
    if (autoFit) { fitAll(map, lay); autoFit = false; }
    $('#tmeta').innerHTML = `<b>${esc(d.vehicle.number)}</b> · ${esc(d.vehicle.model)} · Driver ${esc(d.vehicle.driverName || '-')} ${d.vehicle.driverPhone ? `(<a href="tel:+91${esc(d.vehicle.driverPhone)}">${esc(d.vehicle.driverPhone)}</a>)` : ''} · GPS ID ${esc(d.vehicle.gpsDeviceId || '-')}<br>
      ${d.live ? '<span class="live-dot"></span><b>Live</b>' : d.last ? `Last seen ${esc(fmtDT(d.last.ts))}` : 'No GPS data yet'}${d.last?.speed != null ? ` · ${Math.round(d.last.speed)} km/h` : ''} · ${d.trail.length} points · ${d.trailKm} km driven in period
      ${d.booking ? `<br>On booking <a href="#/booking/${esc(d.booking.id)}">${esc(d.booking.id)}</a> (${esc(state.config.statusLabels[d.booking.status])})` : ''}`;
    $('#legend').innerHTML = '<span style="color:#0f9d58">— GPS path</span> · <span style="color:#3b1fd1">- - planned booking route</span>';
    $('#replay').disabled = d.trail.length < 2;
  };
  const load = async () => {
    const hr = $('#hr').value;
    const q = hr === 'date' ? `date=${$('#dt').value}` : `hours=${hr}`;
    try { data = await api(`/api/admin/track/${encodeURIComponent($('#vn').value)}?${q}`, { admin: true }); draw(); }
    catch (e) { stopAdminTimers(); $('#tmeta').innerHTML = `<div class="alert err">${esc(e.message)}</div>`; if (e.status === 401) handleAuth(e); }
  };
  $('#tf').onsubmit = (e) => { e.preventDefault(); autoFit = true; stopAdminTimers(); load(); if ($('#hr').value !== 'date') trackTimer = setInterval(() => document.body.contains($('#amap')) ? load() : stopAdminTimers(), 5000); };
  $('#replay').onclick = () => {
    if (!data?.trail?.length) return;
    stopAdminTimers();
    const m = L.marker([data.trail[0][0], data.trail[0][1]], { icon: icons.car() }).addTo(map); lay.push(m);
    let i = 0; const step = Math.max(1, Math.floor(data.trail.length / 300));
    const t = setInterval(() => {
      i += step; if (i >= data.trail.length || !document.body.contains($('#amap'))) { clearInterval(t); toast('Replay finished'); return; }
      m.setLatLng([data.trail[i][0], data.trail[i][1]]); $('#legend').textContent = `Replay ${fmtT(data.trail[i][2])} · ${Math.round(data.trail[i][3] || 0)} km/h`;
    }, 60);
  };
  if (params.get('car')) $('#tf').requestSubmit();
}

// ---------- fleet ----------
async function tabFleet(el) {
  el.innerHTML = `<div class="grid g2"><div class="card tbl-wrap"><h3 class="mb">Vehicles</h3><table class="tbl" style="min-width:520px"><thead><tr><th>Number</th><th>Driver</th><th>GPS</th><th></th></tr></thead><tbody id="vrows"></tbody></table></div>
    <form class="card" id="vf"><h3 class="mb">Add / update vehicle</h3><div class="grid g2">
      <label class="f">Registration number *<input name="number" required placeholder="DL1CAB1234"></label>
      <label class="f">Model<input name="model" value="Maruti Suzuki Dzire"></label>
      <label class="f">Colour<input name="color"></label><label class="f">Fuel<input name="fuel" value="CNG + Petrol"></label>
      <label class="f">Year<input name="year" type="number" min="2000" max="2030"></label>
      <label class="f">GPS device ID / IMEI<span class="row" style="gap:6px;flex-wrap:nowrap"><input name="gpsDeviceId" placeholder="tracker IMEI, or Generate" style="flex:1;min-width:0"><button type="button" class="btn btn-sm btn-ghost" id="genId">Generate</button></span><span class="hint">At least 12 characters. This ID is what lets a device send the car's position, so keep it private.</span></label>
      <label class="f">Driver name<input name="driverName"></label><label class="f">Driver mobile<input name="driverPhone" type="tel"></label>
      <label class="f">Driver payout share %<input name="payoutPct" type="number" min="0" max="100" placeholder="default ${esc(String(state.config.business?.driverPayoutPct ?? 70))}%"><span class="hint">The driver's cut of each fare. Leave blank to use the business default.</span></label>
    </div><label class="row small mt" style="gap:8px"><input type="checkbox" name="active" checked style="width:auto;min-height:auto"> Active</label>
    <button class="btn mt">Save vehicle</button></form></div>
    <div class="card mt"><h3 class="mb">Connect the car's GPS</h3>
      <ol class="small" style="padding-left:18px">
        <li><b>GPS tracker / Traccar:</b> point the device or Traccar forwarder to <code>${esc(location.origin)}/gps/osmand?id=&lt;GPS device ID&gt;&amp;lat=..&amp;lon=..&amp;timestamp=..&amp;speed=..</code> (OsmAnd protocol).</li>
        <li><b>Driver phone:</b> install the free <i>Traccar Client</i> app (Android/iOS), set server URL <code>${esc(location.origin)}/gps/osmand</code> and device identifier = the GPS device ID above.</li>
        <li><b>Vendor webhook / API:</b> <code>POST ${esc(location.origin)}/api/gps/ping</code> with header <code>X-Device-Key</code> and JSON <code>{"deviceId","lat","lng","speed","heading","ts"}</code>.</li>
        <li><b>Test without a car:</b> run <code>npm run simulate -- BOOKING_ID --device &lt;GPS device ID&gt; --url ${esc(location.origin)}</code> to drive the car along that booking's route.</li>
      </ol></div>`;
  const load = async () => {
    try {
      const vs = await api('/api/admin/vehicles', { admin: true });
      $('#vrows').innerHTML = vs.map((v) => `<tr><td><b>${esc(v.number)}</b><br><span class="small muted">${esc(v.model)} · ${esc(v.color || '')}</span>${v.active ? '' : ' <span class="badge err">inactive</span>'}</td>
        <td class="small">${esc(v.driver_name || '-')}<br>${esc(v.driver_phone || '')}</td>
        <td class="small">${esc(v.gps_device_id || '-')}<br>${v.live ? '<span class="live-dot"></span>live' : v.last ? 'seen ' + esc(fmtDT(v.last.ts)) : 'no data'}</td>
        <td><a class="btn btn-sm btn-ghost" href="#/admin?tab=track&car=${esc(v.number)}">Track</a> ${isOwner() ? `<button class="btn btn-sm btn-ghost" data-edit='${esc(JSON.stringify(v))}'>Edit</button>` : ''}</td></tr>`).join('');
    } catch (e) { handleAuth(e); }
  };
  $('#vrows').onclick = (e) => {
    const b = e.target.closest('[data-edit]'); if (!b) return;
    const v = JSON.parse(b.dataset.edit), f = $('#vf');
    Object.assign(f.number, { value: v.number }); f.model.value = v.model || ''; f.color.value = v.color || ''; f.fuel.value = v.fuel || ''; f.year.value = v.year || '';
    f.gpsDeviceId.value = v.gps_device_id || ''; f.driverName.value = v.driver_name || ''; f.driverPhone.value = v.driver_phone || ''; f.payoutPct.value = v.payout_pct ?? ''; f.active.checked = !!v.active;
    f.scrollIntoView({ behavior: 'smooth' });
  };
  $('#genId').onclick = () => {
    const b = crypto.getRandomValues(new Uint8Array(8));
    $('#vf').gpsDeviceId.value = 'dz-' + [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  };
  if (!isOwner()) { $('#vf').innerHTML = '<h3 class="mb">Add / update vehicle</h3><p class="small muted">Only the owner can add vehicles or change GPS device IDs.</p>'; }
  $('#vf').onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target, body = Object.fromEntries(new FormData(f)); body.active = f.active.checked;
    const btn = $('button', f); busy(btn, true);
    try { await api('/api/admin/vehicles', { method: 'POST', admin: true, body }); toast('Vehicle saved'); f.reset(); load(); }
    catch (er) { handleAuth(er); } finally { busy(btn, false); }
  };
  load();
}

// ---------- staff & security ----------
// ---------- Office AI assistant (Claude, read-only tools on the server) ----------
const aiConvo = [];
const aiHtml = (t) => esc(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').split('\n').map((l) => (/^\s*[-•*] /.test(l) ? `<li>${l.replace(/^\s*[-•*] /, '')}</li>` : /^#{1,4} /.test(l) ? `<h4>${l.replace(/^#{1,4} /, '')}</h4>` : l ? `<p>${l}</p>` : '')).join('').replace(/(<li>.*?<\/li>)+/g, (m) => `<ul>${m}</ul>`);
// ---------- driver settlement (owner only) ----------
async function tabSettlement(el) {
  const money = (n) => (n < 0 ? '−' + inr(-n) : inr(n));
  el.innerHTML = `<p class="small muted mb">Driver payouts for <b>completed</b> trips. <b>Driver gets</b> is the driver's share of the fare. <b>Balance</b>: a positive amount means <b>you owe the driver</b> (you collected the fare online/to the company); a negative amount means the <b>driver owes you</b> (they kept the cash and must hand over your share). Set each cab's share on the Fleet page, or edit a single trip below.</p>
    <div class="stats mb" id="stiles"></div><div id="sbody"><div class="card"><span class="spinner"></span></div></div>`;
  const card = (d) => {
    const p = d.pending, s = d.settled;
    const bal = p.net >= 0 ? `you owe the driver <b>${inr(p.net)}</b>` : `the driver owes you <b>${inr(-p.net)}</b>`;
    const trips = d.trips.map((t) => `<tr${t.settledAt ? ' class="muted"' : ''}>
        <td><a href="#/booking/${esc(t.id)}"><b>${esc(t.id)}</b></a></td>
        <td class="small">${esc(fmtDT(t.pickupAt))}<br>${esc(t.route)}</td>
        <td>${inr(t.total)}</td>
        <td><span class="badge${t.payMode === 'cash' ? ' err' : ' ok'}">${esc(t.payMode)}</span></td>
        <td>${inr(t.payout)}</td>
        <td><b>${money(t.net)}</b></td>
        <td>${t.settledAt ? `✓ <span class="small">${esc(fmtDT(t.settledAt))}</span>` : `<button class="btn btn-sm btn-ghost" data-edit="${esc(t.id)}" data-payout="${t.payout}" data-mode="${esc(t.payMode)}">Edit</button>`}</td></tr>`).join('');
    return `<div class="card mb"><div class="row between" style="flex-wrap:wrap;gap:8px">
        <div><h3 style="margin:0">${esc(d.vehicle.driverName || 'Driver')} <span class="small muted">· ${esc(d.vehicle.number)} · ${d.vehicle.payoutPct}% share</span></h3>
          <div class="small mt">${p.trips ? `<b>${p.trips}</b> pending · ${bal}${p.cash ? ` · cash held by driver ${inr(p.cash)}` : ''}` : 'Nothing pending'}${s.trips ? ` · <span class="muted">${s.trips} settled earlier</span>` : ''}</div></div>
        ${p.trips ? `<button class="btn btn-ok" data-settle="${esc(d.vehicle.number)}" data-net="${p.net}">Mark ${p.trips} settled</button>` : ''}
      </div>
      <div class="tbl-wrap mt" style="padding:0"><table class="tbl" style="min-width:660px"><thead><tr><th>Booking</th><th>Trip</th><th>Fare</th><th>Paid</th><th>Driver gets</th><th>Balance</th><th></th></tr></thead><tbody>${trips}</tbody></table></div></div>`;
  };
  const load = async () => {
    let data;
    try { data = await api('/api/admin/settlements', { admin: true }); } catch (e) { return handleAuth(e); }
    $('#stiles').innerHTML = [
      ['Trips to settle', data.totals.pendingTrips], ['Net you owe drivers', money(data.totals.pendingNet)], ['Default driver share', data.payoutPct + '%'],
    ].map(([k, v]) => `<div class="stat"><b>${v}</b><span>${k}</span></div>`).join('');
    $('#sbody').innerHTML = data.drivers.length ? data.drivers.map(card).join('')
      : '<div class="card muted">No completed trips yet. A payout appears here once you assign a cab and complete the trip.</div>';
  };
  el.onclick = async (e) => {
    const settle = e.target.closest('[data-settle]'), edit = e.target.closest('[data-edit]');
    try {
      if (settle) {
        const num = settle.dataset.settle, net = Number(settle.dataset.net);
        const msg = net >= 0 ? `Confirm you have PAID the driver ${inr(net)} for ${num}?` : `Confirm the driver has HANDED OVER ${inr(-net)} to you for ${num}?`;
        if (!confirm(msg)) return;
        const r = await api(`/api/admin/settlements/${encodeURIComponent(num)}/settle`, { method: 'POST', admin: true, body: {} });
        toast(`Settled ${r.settled} trip(s) with ${num}`); load();
      } else if (edit) {
        const payout = prompt('Driver payout for this trip (₹):', edit.dataset.payout); if (payout === null) return;
        const mode = prompt('How was the fare paid? Type: online / cash / company', edit.dataset.mode); if (mode === null) return;
        await api(`/api/admin/bookings/${edit.dataset.edit}/settlement`, { method: 'POST', admin: true, body: { driverPayout: payout.trim(), payMode: mode.trim().toLowerCase() } });
        toast('Trip payout updated'); load();
      }
    } catch (er) { handleAuth(er); }
  };
  load();
}

// ---------- profit ledger (owner only) ----------
async function tabProfit(el, params) {
  const period = params.get('period') || 'month';
  const money = (n) => (n < 0 ? '−' + inr(-n) : inr(n));
  const names = { today: 'Today', month: 'This month', lastmonth: 'Last month', all: 'All time' };
  el.innerHTML = `<div class="row mb" style="gap:8px;align-items:center;flex-wrap:wrap"><span class="small muted">Period:</span>
      ${['today', 'month', 'lastmonth', 'all'].map((p) => `<button class="btn btn-sm ${p === period ? '' : 'btn-ghost'}" data-p="${p}">${names[p]}</button>`).join('')}</div>
    <div class="stats mb" id="ptiles"></div>
    <p class="small muted mb">Margin = <b>taxable fare − driver payout − gateway fee</b>. GST is collected for the government (not profit); tolls &amp; parking are billed to the customer at actuals. Figures are <b>before fuel &amp; maintenance</b>.</p>
    <div id="pbody"><div class="card"><span class="spinner"></span></div></div>`;
  $$('[data-p]', el).forEach((b) => b.onclick = () => { location.hash = `#/admin?tab=profit&period=${b.dataset.p}`; });
  let data;
  try { data = await api(`/api/admin/ledger?period=${period}`, { admin: true }); } catch (e) { return handleAuth(e); }
  const t = data.totals;
  $('#ptiles').innerHTML = [
    ['Trips', t.trips], ['Revenue (taxable)', inr(t.taxable)], ['GST collected', inr(t.gst)],
    ['Driver payouts', inr(t.payout)], [`Gateway fees (${data.feePct}%)`, inr(t.fee)], ['Net margin', money(t.margin)],
  ].map(([k, v]) => `<div class="stat"><b>${v}</b><span>${k}</span></div>`).join('');
  $('#pbody').innerHTML = data.trips.length ? `<div class="card tbl-wrap" style="padding:0"><table class="tbl" style="min-width:760px">
      <thead><tr><th>Date</th><th>Booking</th><th>Route</th><th>Fare</th><th>Taxable</th><th>GST</th><th>Payout</th><th>Fee</th><th>Margin</th></tr></thead>
      <tbody>${data.trips.map((r) => `<tr>
        <td class="small">${esc(fmtDT(r.at))}</td>
        <td><a href="#/booking/${esc(r.id)}"><b>${esc(r.id)}</b></a><br><span class="badge ${r.payMode === 'cash' ? 'err' : 'ok'}">${esc(r.payMode)}</span></td>
        <td class="small">${esc(r.route)}</td>
        <td>${inr(r.total)}</td><td>${inr(r.taxable)}</td><td>${inr(r.gst)}</td>
        <td>${inr(r.payout)}</td><td>${r.fee ? inr(r.fee) : '–'}</td><td><b>${money(r.margin)}</b></td></tr>`).join('')}</tbody>
      <tfoot><tr><td colspan="3"><b>Total · ${esc(data.period.label)}</b></td><td><b>${inr(t.gross)}</b></td><td><b>${inr(t.taxable)}</b></td><td><b>${inr(t.gst)}</b></td><td><b>${inr(t.payout)}</b></td><td><b>${inr(t.fee)}</b></td><td><b>${money(t.margin)}</b></td></tr></tfoot>
    </table></div>`
    : '<div class="card muted">No completed trips in this period.</div>';
}

function tabAssistant(el) {
  const quick = ['What needs action right now?', 'Give me today\'s summary', 'Which payments are waiting for verification?', 'Trips in the next 24 hours without a cab?', 'New partner applications to review?', ...(isOwner() ? ['How many visitors this week and from where?'] : []), 'Draft a WhatsApp message to a customer whose cab is 15 minutes late'];
  el.innerHTML = `<div class="card mt ai-box"><div class="row between mb"><div><h2>🤖 Office assistant</h2><p class="small muted">Ask in plain English or Hindi. It reads bookings, payments, partners, fleet${isOwner() ? ' and visitors' : ''} – it cannot change anything; it tells you what to do.</p></div><button type="button" class="btn btn-sm btn-ghost" id="aiNew">New chat</button></div>
    <div class="ai-log" id="aiLog" role="log" aria-live="polite">${aiConvo.map((m) => `<div class="ai-msg ${m.role}">${m.role === 'user' ? esc(m.text) : aiHtml(m.text)}</div>`).join('')}</div>
    <div class="ai-quick">${quick.map((q) => `<button type="button" class="chip" data-aiq="${esc(q)}">${esc(q)}</button>`).join('')}</div>
    <form id="aiForm" class="row mt" style="gap:8px"><input id="aiIn" maxlength="1500" placeholder="e.g. Which bookings tomorrow are still unpaid?" autocomplete="off" style="flex:1"><button class="btn">Ask</button></form>
    <p class="small muted mt">Uses the Claude AI service; customer phone numbers are masked before anything is sent. Every question is recorded in the audit log.</p></div>`;
  const logEl = $('#aiLog', el), input = $('#aiIn', el);
  const add = (role, html) => { const d = document.createElement('div'); d.className = `ai-msg ${role}`; d.innerHTML = html; logEl.appendChild(d); logEl.scrollTop = logEl.scrollHeight; return d; };
  logEl.scrollTop = logEl.scrollHeight;
  const ask = async (q) => {
    q = q.trim(); if (!q) return;
    aiConvo.push({ role: 'user', text: q }); add('user', esc(q));
    const wait = add('assistant', '<span class="chat-typing"><i></i><i></i><i></i></span> <span class="small muted">checking the data…</span>');
    const btn = $('#aiForm button', el); busy(btn, true, '…');
    try {
      const r = await api('/api/admin/ai', { method: 'POST', admin: true, body: { messages: aiConvo } });
      aiConvo.push({ role: 'assistant', text: r.reply }); wait.innerHTML = aiHtml(r.reply);
    } catch (e) {
      aiConvo.pop(); if (handleAuth(e)) return;
      wait.innerHTML = `<div class="alert err small">${esc(e.message)}</div>`;
    } finally { busy(btn, false); logEl.scrollTop = logEl.scrollHeight; }
  };
  $('#aiForm', el).onsubmit = (e) => { e.preventDefault(); const q = input.value; input.value = ''; ask(q); };
  $$('[data-aiq]', el).forEach((b) => b.onclick = () => ask(b.dataset.aiq));
  $('#aiNew', el).onclick = () => { aiConvo.length = 0; tabAssistant(el); };
  input.focus();
}

// ---------- Visitors (owner only): views, visitors, time on site, countries, devices, IPs ----------
const dur = (ms) => { const s = Math.round((ms || 0) / 1000); if (s < 60) return `${s}s`; const m = Math.floor(s / 60); if (m < 60) return `${m}m ${s % 60}s`; return `${Math.floor(m / 60)}h ${m % 60}m`; };
const istDT = (ts) => (ts ? new Date(ts.replace(' ', 'T') + 'Z').toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');
async function tabVisitors(el, params) {
  if (!isOwner()) { el.innerHTML = '<div class="alert err">Only the owner can see visitor reports.</div>'; return; }
  const days = +(params.get('days') || 7);
  el.innerHTML = '<p class="muted">Loading visitor report…</p>';
  let r;
  try { r = await api(`/api/admin/analytics?days=${days}`, { admin: true }); } catch (e) { if (!handleAuth(e)) el.innerHTML = `<div class="alert err">${esc(e.message)}</div>`; return; }
  const t = r.totals;
  const tile = (label, val, sub = '') => `<div class="vstat"><span>${label}</span><b>${val}</b>${sub ? `<small>${sub}</small>` : ''}</div>`;
  const max = Math.max(1, ...r.byDay.map((d) => d.views));
  const hmax = Math.max(1, ...r.byHour.map((d) => d.views));
  const hours = Array.from({ length: 24 }, (_, h) => r.byHour.find((x) => x.h === h)?.views || 0);
  const table = (title, rows, head = 'Name') => `<div class="card"><h3 class="mb">${title}</h3>${rows.length ? `<table class="vtable"><thead><tr><th>${head}</th><th>Views</th><th>Visitors</th><th>Time</th></tr></thead><tbody>
      ${rows.map((x) => `<tr><td>${esc(String(x.k))}</td><td>${x.views}</td><td>${x.visitors}</td><td>${dur(x.time)}</td></tr>`).join('')}</tbody></table>` : '<p class="small muted">No data yet.</p>'}</div>`;
  el.innerHTML = `<div class="row between mb mt" style="flex-wrap:wrap;gap:8px"><h2>Website visitors</h2>
      <div class="seg" role="group" aria-label="Period">${[[1, 'Today'], [7, '7 days'], [30, '30 days'], [90, '90 days'], [180, '180 days']].map(([d, l]) => `<button type="button" data-vdays="${d}" class="${d === days ? 'on' : ''}">${l}</button>`).join('')}</div></div>
    <div class="vstats">
      ${tile('Visitors', t.visitors.toLocaleString('en-IN'), `${(t.newVisitors || 0).toLocaleString('en-IN')} new`)}
      ${tile('Page views', t.views.toLocaleString('en-IN'), `${(t.views / Math.max(1, t.sessions)).toFixed(1)} per visit`)}
      ${tile('Visits (sessions)', t.sessions.toLocaleString('en-IN'))}
      ${tile('Avg. time per visit', dur(t.avgSession), `${dur(t.avgView)} per page`)}
      ${tile('Total time on site', dur(t.time))}
      ${tile('Bounce rate', `${t.bounceRate}%`, 'left after 1 page')}
      ${tile('Live now', `<span class="vlive"></span>${t.liveNow}`, 'last 5 minutes')}
      ${tile('Bots skipped', t.bots.toLocaleString('en-IN'), `all-time views ${t.allTime.toLocaleString('en-IN')}`)}
    </div>
    <div class="card mt"><h3 class="mb">Views per day <span class="small muted">(IST)</span></h3>
      ${r.byDay.length ? `<div class="vbars">${r.byDay.map((d) => `<div class="vbar" title="${esc(d.day)}: ${d.views} views, ${d.visitors} visitors, ${dur(d.time)}"><i style="height:${Math.max(3, (d.views / max) * 100)}%"></i><b>${d.views}</b><span>${esc(d.day.slice(5))}</span></div>`).join('')}</div>` : '<p class="small muted">No visits in this period yet.</p>'}</div>
    <div class="card mt"><h3 class="mb">Busy hours <span class="small muted">(IST, page views)</span></h3>
      <div class="vbars vhours">${hours.map((v, h) => `<div class="vbar" title="${h}:00–${h + 1}:00 · ${v} views"><i style="height:${Math.max(2, (v / hmax) * 100)}%"></i><span>${h}</span></div>`).join('')}</div></div>
    <div class="grid g2 mt">${table('🌍 Countries', r.countries, 'Country')}${table('📄 Top pages', r.pages, 'Page')}</div>
    <div class="grid g3 mt">${table('📱 Devices', r.devices, 'Device')}${table('🌐 Browsers', r.browsers, 'Browser')}${table('💻 Systems', r.os, 'OS')}</div>
    <div class="grid g2 mt">${table('🔗 Came from', r.referrers, 'Website')}
      <div class="card"><h3 class="mb">🖧 Top IP addresses</h3>${r.ips.length ? `<div class="vscroll"><table class="vtable"><thead><tr><th>IP</th><th>Country</th><th>Views</th><th>Visits</th><th>Time</th><th>Last seen</th></tr></thead><tbody>
        ${r.ips.map((x) => `<tr><td class="mono">${esc(x.ip || '-')}</td><td>${esc(x.country || '')}</td><td>${x.views}</td><td>${x.sessions}</td><td>${dur(x.time)}</td><td>${esc(istDT(x.last))}</td></tr>`).join('')}</tbody></table></div>` : '<p class="small muted">No data yet.</p>'}</div></div>
    <div class="card mt"><h3 class="mb">🕒 Recent visits <span class="small muted">(latest 100)</span></h3>${r.sessions.length ? `<div class="vscroll"><table class="vtable vwide"><thead><tr><th>Start (IST)</th><th>IP</th><th>Country</th><th>Device</th><th>Pages</th><th>Time</th><th>Path</th><th>From</th></tr></thead><tbody>
      ${r.sessions.map((x) => `<tr><td>${esc(istDT(x.start))}${x.first ? ' <span class="badge ok">new</span>' : ''}</td><td class="mono">${esc(x.ip || '-')}</td><td>${esc(x.country || '')}</td><td>${esc(`${x.device} · ${x.browser} · ${x.os}`)}</td><td>${x.views}</td><td>${dur(x.time)}</td><td class="small">${esc(x.paths || '')}</td><td>${esc(x.ref || 'Direct')}</td></tr>`).join('')}</tbody></table></div>` : '<p class="small muted">No visits yet.</p>'}</div>
    <p class="small muted mt">Counted on our own server – no Google Analytics or other tracker. Office staff browsing while logged in, and bots/crawlers, are not counted. Time is counted only while the page is on screen. Country comes from the network or the visitor's time zone. Data is kept ${r.keepDays} days.${location.hostname.endsWith('onrender.com') || location.hostname.includes('shubh-travel.com') ? ' Note: on the current free Render plan the database (and this report) resets on every new deploy.' : ''}</p>`;
  $$('[data-vdays]', el).forEach((b) => b.onclick = () => { location.hash = `#/admin?tab=visitors&days=${b.dataset.vdays}`; });
}

async function tabSecurity(el) {
  el.innerHTML = `<div class="grid g2">
      <div class="card" id="mfa"><h3 class="mb">2-step login</h3><span class="spinner"></span></div>
      <form class="card" id="pwf"><h3 class="mb">Change my password</h3>
        <label class="f">Current password<input type="password" name="current" required autocomplete="current-password"></label>
        <label class="f">New password (min ${isOwner() ? 12 : 10} characters)<input type="password" name="next" required minlength="${isOwner() ? 12 : 10}" autocomplete="new-password"></label>
        ${isOwner() ? '<p class="small muted">Passwords are stored only as a secure hash. After you change it here, the ADMIN_PASSWORD on Render no longer works. To recover a forgotten password, set a new ADMIN_PASSWORD in Render → Environment.</p>' : ''}
        <button class="btn mt">Change password</button></form>
      ${isOwner() ? `<form class="card" id="sf"><h3 class="mb">Add staff member</h3>
        <label class="f">Name<input name="name" required></label>
        <label class="f">Username<input name="username" required placeholder="e.g. ravi" autocapitalize="none" spellcheck="false"></label>
        <label class="f">Starting password (min 10 characters)<input name="password" type="password" required minlength="10" autocomplete="new-password"></label>
        <p class="small muted">Staff can handle bookings, confirm payments and track cars. Only the owner can add vehicles, change GPS IDs, manage staff and see the activity log.</p>
        <button class="btn mt">Add staff</button></form>` : ''}
    </div>
    ${isOwner() ? `<div class="card mt tbl-wrap"><h3 class="mb">Staff</h3><table class="tbl" style="min-width:560px"><thead><tr><th>Staff</th><th>2-step</th><th>Last login</th><th>Status</th><th></th></tr></thead><tbody id="srows"></tbody></table></div>
    <div class="card mt tbl-wrap"><h3 class="mb">Activity log</h3><p class="small muted mb">Logins, failed logins, staff and vehicle changes, and every time an ID document is opened. Booking actions are also shown with the staff name in each booking's timeline.</p>
      <table class="tbl" style="min-width:620px"><thead><tr><th>When</th><th>Who</th><th>Action</th><th>Detail</th><th>IP</th></tr></thead><tbody id="arows"></tbody></table></div>` : ''}`;

  const mfa = async () => {
    const box = $('#mfa');
    try {
      const m = await api('/api/admin/me', { admin: true });
      if (m.twoFactor) {
        box.innerHTML = `<h3 class="mb">2-step login <span class="badge ok">On</span></h3><p class="small">Logging in needs your password <b>and</b> a code from your authenticator app.</p>
          <form id="off" class="row mt"><input id="offc" inputmode="numeric" maxlength="6" placeholder="Current code" style="max-width:160px" required><button class="btn btn-sm btn-ghost">Turn off</button></form>`;
        $('#off').onsubmit = async (e) => { e.preventDefault(); try { await api('/api/admin/2fa/disable', { method: 'POST', admin: true, body: { code: $('#offc').value } }); toast('2-step login turned off'); mfa(); } catch (er) { handleAuth(er); } };
      } else {
        box.innerHTML = `<h3 class="mb">2-step login <span class="badge warn">Off</span></h3><p class="small">Protect this account with a 6-digit code from Google Authenticator, Microsoft Authenticator or Authy on your phone.</p><button class="btn mt" id="on">Set up 2-step login</button><div id="setup"></div>`;
        $('#on').onclick = async () => {
          try {
            const s = await api('/api/admin/2fa/setup', { method: 'POST', admin: true, body: {} });
            $('#on').hidden = true;
            $('#setup').innerHTML = `<ol class="small mt" style="padding-left:18px"><li>Open your authenticator app and scan this QR code.</li><li>Or type this key: <code>${esc(s.secret.replace(/(.{4})/g, '$1 ').trim())}</code></li><li>Enter the 6-digit code the app shows.</li></ol>
              <img src="${s.qr}" alt="2-step login QR code" width="200" height="200" style="display:block;margin:10px 0;border-radius:8px">
              <form id="en" class="row"><input id="enc" inputmode="numeric" maxlength="6" placeholder="6-digit code" style="max-width:160px" required autocomplete="one-time-code"><button class="btn btn-sm">Turn on</button></form>`;
            $('#en').onsubmit = async (e) => { e.preventDefault(); try { await api('/api/admin/2fa/enable', { method: 'POST', admin: true, body: { code: $('#enc').value } }); toast('2-step login is on'); mfa(); } catch (er) { handleAuth(er); } };
          } catch (er) { handleAuth(er); }
        };
      }
    } catch (er) { handleAuth(er); }
  };
  mfa();

  $('#pwf').onsubmit = async (e) => {
    e.preventDefault();
    try { await api('/api/admin/password', { method: 'POST', admin: true, body: Object.fromEntries(new FormData(e.target)) }); toast('Password changed – log in again'); store.del('adminToken'); renderLogin($('#main')); }
    catch (er) { handleAuth(er); }
  };
  if (!isOwner()) return;

  const load = async () => {
    try {
      const [staff, log] = await Promise.all([api('/api/admin/staff', { admin: true }), api('/api/admin/audit', { admin: true })]);
      $('#srows').innerHTML = staff.length ? staff.map((s) => `<tr><td><b>${esc(s.name)}</b><br><span class="small muted">${esc(s.username)}</span></td>
        <td>${s.twoFactor ? '<span class="badge ok">On</span>' : '<span class="badge warn">Off</span>'}</td>
        <td class="small">${s.last_login_at ? esc(fmtDT(s.last_login_at)) : 'never'}</td>
        <td>${s.active ? '<span class="badge ok">Active</span>' : '<span class="badge err">Disabled</span>'}</td>
        <td><div class="row" style="gap:6px">
          <button class="btn btn-sm btn-ghost" data-s="${esc(s.username)}" data-a="${s.active ? 'disable' : 'enable'}">${s.active ? 'Disable' : 'Enable'}</button>
          <button class="btn btn-sm btn-ghost" data-s="${esc(s.username)}" data-a="pw">Reset password</button>
          ${s.twoFactor ? `<button class="btn btn-sm btn-ghost" data-s="${esc(s.username)}" data-a="2fa">Reset 2-step</button>` : ''}</div></td></tr>`).join('')
        : '<tr><td colspan="5" class="muted">No staff yet. Add one with the form above.</td></tr>';
      $('#arows').innerHTML = log.length ? log.map((a) => `<tr><td class="small">${esc(fmtDT(a.at.replace(' ', 'T') + 'Z'))}</td><td>${esc(a.actor)}</td><td>${a.action === 'login_failed' ? '<span class="badge err">login failed</span>' : esc(a.action.replace(/_/g, ' '))}</td><td class="small">${esc(a.detail || '')}</td><td class="small muted">${esc(a.ip || '')}</td></tr>`).join('')
        : '<tr><td colspan="5" class="muted">No activity yet.</td></tr>';
    } catch (er) { handleAuth(er); }
  };
  $('#srows').onclick = async (e) => {
    const b = e.target.closest('[data-a]'); if (!b) return;
    const body = { username: b.dataset.s };
    if (b.dataset.a === 'disable') body.active = false;
    if (b.dataset.a === 'pw') { const p = prompt(`New password for ${b.dataset.s} (min 10 characters)`); if (!p) return; body.password = p; }
    if (b.dataset.a === '2fa') { if (!confirm(`Reset 2-step login for ${b.dataset.s}? They can then log in with only their password and should set it up again.`)) return; body.reset2fa = true; }
    try { await api('/api/admin/staff', { method: 'POST', admin: true, body }); toast('Saved'); load(); } catch (er) { handleAuth(er); }
  };
  $('#sf').onsubmit = async (e) => {
    e.preventDefault();
    try { await api('/api/admin/staff', { method: 'POST', admin: true, body: Object.fromEntries(new FormData(e.target)) }); toast('Staff member added'); e.target.reset(); load(); }
    catch (er) { handleAuth(er); }
  };
  load();
}


// ---------- B2B companies ----------
// ---------- Partners: fleet (car) and driver applications ----------
const P_LABEL = { fleet: '🚘 Car', driver: '🧑‍✈️ Driver' };
const pDate = (x) => fmtDT(/T/.test(x) ? x : String(x).replace(' ', 'T') + 'Z'); // DB times are UTC ("YYYY-MM-DD HH:MM:SS" or ISO)
async function tabPartners(el, params) {
  const appId = params.get('app');
  if (appId) return partnerDetail(el, appId);
  const f = params.get('f') || 'action';
  el.innerHTML = '<span class="spinner"></span>';
  let rows, drivers;
  try { [rows, drivers] = await Promise.all([api('/api/admin/partners', { admin: true }), api('/api/admin/drivers', { admin: true })]); } catch (e) { if (!handleAuth(e)) el.innerHTML = `<div class="alert err">${esc(e.message)}</div>`; return; }
  const needs = (r) => !['approved', 'rejected', 'otp_pending', 'docs_pending'].includes(r.status);
  const list = rows.filter((r) => f === 'all' || (f === 'action' ? needs(r) : f === 'fleet' || f === 'driver' ? r.kind === f : r.status === f));
  const chip = (k, label, n) => `<a class="chip ${f === k ? 'on' : ''}" href="#/admin?tab=partners&f=${k}">${label}${n != null ? ` (${n})` : ''}</a>`;
  el.innerHTML = `<div class="row between mb"><div class="chips">${chip('action', 'Needs review', rows.filter(needs).length)}${chip('fleet', 'Cars', rows.filter((r) => r.kind === 'fleet').length)}${chip('driver', 'Drivers', rows.filter((r) => r.kind === 'driver').length)}${chip('docs_pending', 'Incomplete', rows.filter((r) => ['otp_pending', 'docs_pending'].includes(r.status)).length)}${chip('approved', 'Approved')}${chip('rejected', 'Rejected')}${chip('all', 'All', rows.length)}</div>
      <div class="small muted">Public links: <a href="#/attach-car" target="_blank">Attach your car</a> · <a href="#/drive" target="_blank">Drive with us</a></div></div>
    <div class="card tbl-wrap" style="padding:0"><table class="tbl"><thead><tr><th>Application</th><th>Type</th><th>Name</th><th>Car no. / Licence</th><th>Docs</th><th>Status</th><th>Updated</th></tr></thead><tbody>
    ${list.length ? list.map((r) => `<tr><td><a href="#/admin?tab=partners&app=${esc(r.id)}"><b>${esc(r.id)}</b></a></td><td>${P_LABEL[r.kind]}</td><td>${esc(r.name)}<br><span class="small muted">${esc(r.phone)}</span></td>
      <td class="small">${esc(r.ref || '')}</td><td>${r.docs}</td><td><span class="badge ${r.status === 'approved' ? 'ok' : r.status === 'rejected' ? 'err' : r.status === 'on_hold' ? 'warn' : ''}">${esc(r.statusLabel)}</span></td><td class="small">${esc(pDate(r.updatedAt))}</td></tr>`).join('')
    : '<tr><td colspan="7" class="muted">No applications here.</td></tr>'}</tbody></table></div>
    <h3 class="mt2 mb">Approved drivers (${drivers.length})</h3>
    <div class="card tbl-wrap" style="padding:0"><table class="tbl"><thead><tr><th>Name</th><th>Mobile</th><th>Licence</th><th>Since</th><th></th></tr></thead><tbody>
    ${drivers.length ? drivers.map((d) => `<tr><td>${esc(d.name)}</td><td>${esc(d.phone)}</td><td class="small">${esc(d.dlMasked)}</td><td class="small">${esc(pDate(d.createdAt))}</td><td><a class="small" href="#/admin?tab=partners&app=${esc(d.appId)}">Application</a></td></tr>`).join('') : '<tr><td colspan="5" class="muted">No approved drivers yet.</td></tr>'}</tbody></table></div>`;
}

async function partnerDetail(el, id) {
  el.innerHTML = '<span class="spinner"></span>';
  let a;
  try { a = await api(`/api/admin/partners/${encodeURIComponent(id)}`, { admin: true }); } catch (e) { if (!handleAuth(e)) el.innerHTML = `<div class="alert err">${esc(e.message)}</div>`; return; }
  const d = a.data, order = a.stages.map((x) => x.key), cur = order.indexOf(a.status);
  const next = cur >= 0 && cur < order.length - 1 ? a.stages[cur + 1] : null;
  const closed = ['approved', 'rejected'].includes(a.status);
  const kv = (pairs) => `<dl class="kv">${pairs.filter(([, v]) => v !== undefined && v !== '' && v !== null).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(String(v))}</dd>`).join('')}</dl>`;
  const days = (s) => (s ? `${s} (${Math.round((Date.parse(s) - Date.now()) / 864e5)} days left)` : '');
  const details = a.kind === 'fleet'
    ? kv([['Owner', d.name], ['Mobile', d.phone], ['Email', d.email], ['City', d.city], ['Address', d.address], ['Car', `${d.model} · ${d.year} · ${d.colour} · ${d.fuel}`], ['Registration', d.number], ['Km driven', d.km?.toLocaleString('en-IN')], ['Permit', d.permit], ['Insurance', `${d.insuranceType} – ${days(d.expiry?.insurance)}`], ['Permit valid', days(d.expiry?.permit)], ['Fitness valid', days(d.expiry?.fitness)], ['PUC valid', days(d.expiry?.puc)], ['Owner PAN', d.pan], ['GSTIN', d.gst], ['Cars owned', d.cars],
        ...(d.driver ? [['Driver', `${d.driver.name} (${d.driver.mode === 'self' ? 'owner drives' : 'hired driver'}) · ${d.driver.phone}`], ['Driver licence', `${d.driver.dl} – ${days(d.driver.dlExpiry)}`],
          ['Police verification', d.driver.pcc === 'have' ? `Has certificate dated ${d.driver.pccDate}` : 'Not yet – apply through Shubh-Travel']] : [])])
    : kv([['Name', d.name], ['Mobile', d.phone], ['Email', d.email], ['City', d.city], ['Address', d.address], ['Date of birth', d.dob], ['Aadhaar', d.aadhaar], ['Licence', `${d.dl} · ${d.licenceType}`], ['Licence issued', d.dlIssue], ['Licence valid', days(d.dlExpiry)], ['Experience', `${d.experience} years`], ['English', d.english ? 'Yes' : 'No'], ['Has police certificate', d.hasPcc ? 'Yes' : 'No – we apply']]);
  const checks = a.checks || {};
  el.innerHTML = `<p><a href="#/admin?tab=partners">← All applications</a></p>
    <div class="row between mb"><div><h2>${P_LABEL[a.kind]} application ${esc(a.id)}</h2><span class="badge ${a.status === 'approved' ? 'ok' : a.status === 'rejected' ? 'err' : a.status === 'on_hold' ? 'warn' : ''}">${esc(a.statusLabel)}</span></div></div>
    <div class="grid g2">
      <div class="card"><h3 class="mb">Details</h3>${details}</div>
      <div class="card"><h3 class="mb">Documents</h3><div class="p-docs">${a.docs.map((x) => `<div class="p-doc ${x.uploaded ? 'ok' : ''}"><b>${esc(x.label)}</b>${x.required ? '' : ' <span class="small muted">(optional)</span>'}<br>
          ${x.uploaded ? `<button class="btn btn-sm btn-ghost mt" data-viewdoc="${x.key}">View</button>` : '<span class="small muted">Not uploaded</span>'}</div>`).join('')}</div></div>
    </div>
    <div class="card mt"><h3 class="mb">Verification checklist</h3><p class="small muted mb">Tick each rule after checking it against the documents / inspection. Saved with every action below.</p>
      <div class="grid" style="gap:6px">${a.rules.list.map((rule, i) => `<label class="row small consent" style="gap:8px;align-items:flex-start"><input type="checkbox" data-chk="${i}" ${checks[i] ? 'checked' : ''} ${closed ? 'disabled' : ''} style="width:auto;min-height:auto;margin-top:3px"> <span>${esc(rule)}</span></label>`).join('')}</div>
      ${closed ? '' : `<label class="f mt">Note to the applicant (required for "Ask for changes" and "Reject")<textarea id="pnote" maxlength="400" placeholder="e.g. Insurance copy is blurred – please upload a clear photo"></textarea></label>
      <div class="row mt" style="flex-wrap:wrap">${next && ['submitted', 'in_review', 'inspection', 'agreement', 'verification', 'training'].includes(a.status) ? `<button class="btn" data-pst="${next.key}">${next.key === 'approved' ? '✅ Approve' : `Move to: ${esc(next.label)}`} →</button>` : ''}
        <button class="btn btn-ghost" data-pst="on_hold">Ask for changes</button><button class="btn btn-ghost" data-pst="rejected" style="color:var(--err)">Reject</button></div>
      ${!next || !['submitted', 'in_review', 'inspection', 'agreement', 'verification', 'training'].includes(a.status) ? '<p class="small muted mt">Waiting for the applicant to finish OTP / documents.</p>' : ''}`}
      ${a.rejectReason && a.status === 'rejected' ? `<div class="alert err mt">Rejected: ${esc(a.rejectReason)}</div>` : ''}</div>
    <div class="card mt"><h3 class="mb">History</h3><ul class="p-events">${a.events.slice().reverse().map((e) => `<li><span class="small muted">${esc(pDate(e.at))} · ${esc(e.actor || '')}</span><br>${esc(e.message)}</li>`).join('')}</ul></div>`;
  $$('[data-viewdoc]', el).forEach((b) => b.onclick = async () => {
    const w = window.open('', '_blank');
    try {
      const r = await fetch(`/api/admin/partners/${encodeURIComponent(a.id)}/docs/${b.dataset.viewdoc}`, { headers: { Authorization: 'Bearer ' + store.get('adminToken') } });
      if (!r.ok) throw new Error('Could not open the document');
      w.location = URL.createObjectURL(await r.blob());
    } catch (e) { w?.close(); toast(e.message, true); }
  });
  $$('[data-pst]', el).forEach((b) => b.onclick = async () => {
    const st = b.dataset.pst, note = $('#pnote')?.value.trim() || '';
    if (st === 'rejected' && !confirm('Reject this application? The applicant will be told the reason.')) return;
    if (st === 'approved' && $$('[data-chk]', el).some((c) => !c.checked) && !confirm('Not every checklist rule is ticked. Approve anyway?')) return;
    const checks2 = Object.fromEntries($$('[data-chk]', el).map((c) => [c.dataset.chk, c.checked]));
    busy(b, true);
    try { await api(`/api/admin/partners/${encodeURIComponent(a.id)}/status`, { method: 'POST', admin: true, body: { status: st, note, checks: checks2 } }); toast('Updated ✓ – applicant notified'); partnerDetail(el, a.id); }
    catch (e) { busy(b, false); if (!handleAuth(e)) toast(e.message, true); }
  });
}

async function tabCompanies(el, params) {
  const cid = params.get('co');
  if (cid) return companyDetail(el, cid, params.get('month'));
  el.innerHTML = `<div class="grid g2">
    <div class="card tbl-wrap"><h3 class="mb">Company accounts</h3><table class="tbl" style="min-width:520px"><thead><tr><th>Company</th><th>Employees</th><th>Unpaid</th><th>Credit limit</th><th></th></tr></thead><tbody id="crows"><tr><td colspan="5"><span class="spinner"></span></td></tr></tbody></table></div>
    ${isOwner() ? `<form class="card" id="cf"><h3 class="mb">Add / edit company</h3><input type="hidden" name="id">
      <label class="f">Company name *<input name="name" required></label>
      <div class="grid g2"><label class="f">GSTIN<input name="gstin" maxlength="15" placeholder="07ABCDE1234F1Z5" autocapitalize="characters"></label><label class="f">State<input name="state" placeholder="Delhi"></label></div>
      <label class="f">Billing address<input name="address"></label>
      <div class="grid g2"><label class="f">Accounts email<input name="email" type="email"></label><label class="f">Phone<input name="phone" type="tel"></label></div>
      <label class="f">Credit limit (₹, 0 = no limit)<input name="creditLimit" type="number" min="0" step="1000" value="50000"></label>
      <div class="grid g2"><label class="f">Travel-desk name<input name="adminName"></label><label class="f">Travel-desk mobile<input name="adminPhone" type="tel" placeholder="adds/updates the company admin"></label></div>
      <label class="row small mt" style="gap:8px"><input type="checkbox" name="active" checked style="width:auto;min-height:auto"> Active</label>
      <button class="btn mt">Save company</button></form>` : '<div class="card"><p class="small muted">Only the owner can add or edit companies.</p></div>'}</div>`;
  const load = async () => {
    try {
      const cs = await api('/api/admin/companies', { admin: true });
      $('#crows').innerHTML = cs.length ? cs.map((c) => `<tr><td><b>${esc(c.name)}</b>${c.active ? '' : ' <span class="badge err">inactive</span>'}<br><span class="small muted">${esc(c.gstin || 'No GSTIN')}</span></td><td>${c.members}</td><td>${inr(c.unpaid)}</td><td>${c.creditLimit ? inr(c.creditLimit) : 'No limit'}</td>
        <td><a class="btn btn-sm btn-ghost" href="#/admin?tab=companies&co=${c.id}">Open</a> ${isOwner() ? `<button class="btn btn-sm btn-ghost" data-edit='${esc(JSON.stringify(c))}'>Edit</button>` : ''}</td></tr>`).join('')
        : '<tr><td colspan="5" class="muted">No company accounts yet. Add the first one with the form.</td></tr>';
    } catch (e) { handleAuth(e); }
  };
  if (isOwner()) {
    $('#crows').onclick = (e) => {
      const b = e.target.closest('[data-edit]'); if (!b) return;
      const c = JSON.parse(b.dataset.edit), f = $('#cf');
      for (const k of ['id', 'name', 'gstin', 'state', 'address', 'email', 'phone', 'creditLimit']) f[k].value = c[k] ?? '';
      f.active.checked = c.active; f.adminName.value = ''; f.adminPhone.value = ''; f.scrollIntoView({ behavior: 'smooth' });
    };
    $('#cf').onsubmit = async (e) => {
      e.preventDefault();
      const f = e.target, body = Object.fromEntries(new FormData(f)); body.active = f.active.checked;
      const btn = $('button', f); busy(btn, true);
      try { await api('/api/admin/companies', { method: 'POST', admin: true, body }); toast('Company saved'); f.reset(); f.id.value = ''; load(); }
      catch (er) { handleAuth(er); } finally { busy(btn, false); }
    };
  }
  load();
}

async function companyDetail(el, cid, month) {
  el.innerHTML = '<span class="spinner"></span>';
  let c;
  try { c = await api(`/api/admin/companies/${cid}${month ? `?month=${month}` : ''}`, { admin: true }); }
  catch (e) { return handleAuth(e); }
  const st = c.statement;
  const now = new Date(Date.now() + 330 * 60000);
  const ms = Array.from({ length: 12 }, (_, i) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1)).toISOString().slice(0, 7));
  el.innerHTML = `<p><a href="#/admin?tab=companies">← All companies</a></p>
    <div class="row between"><div><h2>🏢 ${esc(c.name)}</h2><p class="small muted">${esc(c.gstin || 'No GSTIN')} · ${esc(c.address || '')} · ${esc(c.email || '')} · Unpaid ${inr(c.unpaid)}${c.creditLimit ? ` of ${inr(c.creditLimit)} limit` : ''}</p></div></div>
    <div class="grid g2 mt">
      <div class="card"><div class="row between mb"><h3>Statement</h3><select id="cmon">${ms.map((m) => `<option ${m === st.month ? 'selected' : ''}>${m}</option>`).join('')}</select></div>
        <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Invoice</th><th>Employee</th><th>Trip</th><th class="r">Amount</th></tr></thead><tbody>
        ${st.lines.length ? st.lines.map((l) => `<tr><td><a href="#/invoice/${esc(l.bookingId)}">${esc(l.invoiceNo)}</a><br><span class="small muted">${esc(fmtDT(l.invoiceAt))}</span></td><td>${esc(l.employee)}</td><td class="small">${esc(l.kind)}: ${esc(l.route)}</td><td class="r">${inr(l.amount)}</td></tr>`).join('') : '<tr><td colspan="4" class="muted">No billed trips in this month.</td></tr>'}
        ${st.lines.length ? `<tr><td colspan="3"><b>Total</b></td><td class="r"><b>${inr(st.total)}</b></td></tr>` : ''}</tbody></table></div>
        <p class="mt">${st.paidAt ? `<span class="badge ok">Paid ${esc(fmtDT(st.paidAt))}${st.paidRef ? ' · ' + esc(st.paidRef) : ''}</span>` : st.total && isOwner() ? '<button class="btn btn-sm btn-ok" id="stPaid">✓ Mark this month paid</button>' : ''}</p></div>
      <div class="card tbl-wrap"><h3 class="mb">Employees</h3><table class="tbl" style="min-width:380px"><thead><tr><th>Name</th><th>Mobile</th><th>Role</th><th></th></tr></thead><tbody id="mrows">
        ${c.membersList.map((m) => `<tr><td>${esc(m.name || '-')}<br><span class="small muted">${m.registered ? 'signed up' : 'not signed up yet'}</span></td><td>${esc(m.phone)}</td><td>${m.role === 'admin' ? 'Travel desk' : 'Employee'}</td><td>${isOwner() ? `<button class="btn btn-sm btn-ghost" data-rm="${m.id}">Remove</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="4" class="muted">No employees yet.</td></tr>'}</tbody></table>
        ${isOwner() ? `<form class="row mt" id="am" style="gap:6px"><input name="name" placeholder="Name" style="flex:1;min-width:120px" required><input name="phone" type="tel" placeholder="Mobile" style="flex:1;min-width:120px" required>
          <select name="role" style="max-width:150px"><option value="booker">Employee</option><option value="admin">Travel desk</option></select><button class="btn btn-sm">Add</button></form>` : ''}</div>
    </div>`;
  $('#cmon').onchange = (e) => { location.hash = `#/admin?tab=companies&co=${cid}&month=${e.target.value}`; };
  $('#stPaid')?.addEventListener('click', async () => {
    const ref = prompt(`Payment reference for ${c.name} – ${st.month} (${inr(st.total)}), e.g. NEFT/UTR number:`, '');
    if (ref === null) return;
    try { await api(`/api/admin/companies/${cid}/statement-paid`, { method: 'POST', admin: true, body: { month: st.month, ref } }); toast('Statement marked paid'); companyDetail(el, cid, st.month); }
    catch (er) { handleAuth(er); }
  });
  $('#am')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    try { await api(`/api/admin/companies/${cid}/members`, { method: 'POST', admin: true, body: Object.fromEntries(new FormData(e.target)) }); toast('Employee added'); companyDetail(el, cid, st.month); }
    catch (er) { handleAuth(er); }
  });
  $('#mrows').onclick = async (e) => {
    const b = e.target.closest('[data-rm]'); if (!b || !confirm('Remove this employee from the company?')) return;
    try { await api(`/api/admin/companies/${cid}/members/${b.dataset.rm}`, { method: 'DELETE', admin: true }); toast('Removed'); companyDetail(el, cid, st.month); }
    catch (er) { handleAuth(er); }
  };
}


// ---------- Free WhatsApp sending from the owner's own WhatsApp ----------
// wa.me opens WhatsApp (phone app or WhatsApp Web) with the number and message filled in; the owner taps Send.
const waHref = (phone, text) => `https://wa.me/91${encodeURIComponent(phone)}?text=${encodeURIComponent(text)}`;
const whoLabel = { customer: 'Customer', company: 'Company travel desk' };

async function loadDue() {
  const box = $('#liveDue'); if (!box) return;
  let d;
  try { d = await api('/api/admin/live-due', { admin: true }); } catch (e) { return; }
  if (!d.rides.length) { box.innerHTML = ''; return; }
  const auto = d.whatsapp !== 'off';
  box.innerHTML = `<div class="card mb" style="border-color:var(--ok)"><div class="row between mb"><h3>📲 Live links to send now (${d.rides.length})</h3>
      <span class="small muted">${auto ? 'Sent automatically by WhatsApp. You can also send from your own WhatsApp.' : `Free: tap a button to open your WhatsApp with the message ready, then press Send. Rides appear here ${d.leadMin} min before pickup.`}</span></div>
    ${d.rides.map((r) => `<div class="row between" style="border-top:1px solid var(--line);padding:10px 0;gap:10px">
      <div class="small"><b>${esc(r.id)}</b> · ${esc(fmtDT(r.pickupAt))} · ${esc(r.customer)} · ${esc(r.pickup)}${r.status === 'on_trip' ? ' · <span class="badge">On trip</span>' : ''}</div>
      <div class="row" style="gap:6px">${r.recipients.map((x) => `<a class="btn btn-sm btn-ok" target="_blank" rel="noopener" data-wa="${esc(r.id)}" data-to="${esc(x.who)}" href="${esc(waHref(x.phone, r.text))}">WhatsApp ${esc(whoLabel[x.who] || x.who)} · ${esc(x.phone)}</a>`).join('')}
        <button class="btn btn-sm btn-ghost" data-done="${esc(r.id)}">Mark sent</button></div></div>`).join('')}</div>`;
  box.onclick = async (e) => {
    const a = e.target.closest('[data-wa],[data-done]'); if (!a) return;
    const id = a.dataset.wa || a.dataset.done;
    await api(`/api/admin/bookings/${id}/whatsapp-shared`, { method: 'POST', admin: true, body: { to: a.dataset.to } }).catch(() => {});
    if (a.dataset.done) { toast('Marked as sent'); loadDue(); }
    else setTimeout(loadDue, 1500);
  };
}

async function waDialog(id) {
  let m;
  try { m = await api(`/api/admin/bookings/${id}/live-message`, { admin: true }); } catch (e) { return handleAuth(e); }
  const d = document.createElement('dialog');
  d.innerHTML = `<div class="dlg-h"><b>Send live link on WhatsApp – ${esc(id)}</b><button class="linkbtn" value="x">✕</button></div>
    <div class="dlg-b"><p class="small muted">Opens your WhatsApp with the message ready. Free – just press Send.</p>
      <textarea readonly rows="5" style="width:100%">${esc(m.text)}</textarea>
      <div class="grid mt">${m.recipients.map((x) => `<a class="btn btn-ok" target="_blank" rel="noopener" data-to="${esc(x.who)}" href="${esc(waHref(x.phone, m.text))}">WhatsApp ${esc(whoLabel[x.who] || x.who)} · ${esc(x.phone)}</a>`).join('')}
        <a class="btn btn-ghost" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(m.text)}">Choose another contact…</a></div></div>`;
  document.body.appendChild(d); d.showModal();
  d.querySelector('[value=x]').onclick = () => d.close();
  d.addEventListener('close', () => d.remove());
  d.addEventListener('click', (e) => {
    const a = e.target.closest('a[data-to]'); if (!a) return;
    api(`/api/admin/bookings/${id}/whatsapp-shared`, { method: 'POST', admin: true, body: { to: a.dataset.to } }).then(() => loadDue()).catch(() => {});
  });
}
