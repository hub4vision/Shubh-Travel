import { $, $$, esc, inr, api, store, toast, busy, makeMap, icons, fitAll, fmtDT, fmtT, mins, state, statusBadge } from './core.js';

let tab = 'bookings';
let trackTimer = null;
export function stopAdminTimers() { clearInterval(trackTimer); trackTimer = null; }

export function renderAdmin(main, params) {
  stopAdminTimers();
  if (!store.get('adminToken')) return renderLogin(main);
  tab = params.get('tab') || tab;
  main.innerHTML = `<div class="wrap">
    <div class="row between"><h1 class="sec-title">Owner dashboard</h1><div class="row"><a class="btn btn-sm btn-acc" href="#/book?source=phone">+ Phone booking</a><button class="btn btn-sm btn-ghost" id="logout">Log out</button></div></div>
    <div class="stats mt" id="stats"></div>
    <div class="tabs mt2" role="tablist">
      <button data-t="bookings" class="${tab === 'bookings' ? 'on' : ''}">Bookings</button>
      <button data-t="track" class="${tab === 'track' ? 'on' : ''}">Track by car number</button>
      <button data-t="fleet" class="${tab === 'fleet' ? 'on' : ''}">Fleet & GPS</button>
    </div><div id="tabBody"></div></div>`;
  $('#logout').onclick = () => { store.del('adminToken'); renderAdmin(main, params); };
  $$('[data-t]').forEach((b) => b.onclick = () => { location.hash = `#/admin?tab=${b.dataset.t}`; });
  loadStats();
  ({ bookings: tabBookings, track: tabTrack, fleet: tabFleet })[tab]($('#tabBody'), params);
}

function handleAuth(e, main) {
  if (e.status === 401) { store.del('adminToken'); toast('Session expired – log in again', true); renderLogin(main || $('#main')); return true; }
  toast(e.message, true); return false;
}

function renderLogin(main) {
  main.innerHTML = `<div class="wrap" style="max-width:420px"><form class="card" id="lf"><h2 class="mb">Owner login</h2>
    <label class="f">Password<input type="password" id="pw" required autocomplete="current-password"></label>
    <div class="alert err" id="le" hidden></div><button class="btn btn-block mt">Log in</button>
    <p class="small muted mt">Set the password with ADMIN_PASSWORD in the server .env file.</p></form></div>`;
  $('#lf').onsubmit = async (e) => {
    e.preventDefault();
    try { const r = await api('/api/admin/login', { method: 'POST', body: { password: $('#pw').value } }); store.set('adminToken', r.token); renderAdmin(main, new URLSearchParams()); }
    catch (er) { const x = $('#le'); x.textContent = er.message; x.hidden = false; }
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
  el.innerHTML = `<div class="row mb"><input id="q" placeholder="Search ID, name or mobile" style="max-width:280px"><select id="st" style="max-width:220px"><option value="">All statuses</option>${Object.entries(state.config.statusLabels).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('')}</select><button class="btn btn-sm" id="go">Search</button></div>
    <div class="card tbl-wrap" style="padding:0"><table class="tbl"><thead><tr><th>Booking</th><th>Pickup</th><th>Route</th><th>Customer</th><th>Fare / Payment</th><th>Status</th><th>Actions</th></tr></thead><tbody id="rows"><tr><td colspan="7"><span class="spinner"></span></td></tr></tbody></table></div>`;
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
      else if (['on_trip', 'completed', 'cancelled'].includes(act)) {
        if (act === 'cancelled' && !confirm('Cancel booking ' + id + '?')) return;
        await api(`/api/admin/bookings/${id}/status`, { method: 'POST', admin: true, body: { status: act } }); toast('Updated');
      }
      else if (act === 'idok') { await api(`/api/admin/bookings/${id}/verify-id`, { method: 'POST', admin: true, body: { verified: true } }); toast('ID marked verified'); }
      else if (act === 'iddoc') {
        const r = await fetch(`/api/admin/bookings/${id}/id-doc`, { headers: { Authorization: 'Bearer ' + store.get('adminToken') } });
        if (!r.ok) return toast('Could not open document', true);
        window.open(URL.createObjectURL(await r.blob()), '_blank');
        return;
      }
      load(); loadStats();
    } catch (er) { handleAuth(er); }
  };
  load();
}

function row(b) {
  const act = (a, label, cls = 'btn-ghost') => `<button class="btn btn-sm ${cls}" data-act="${a}" data-id="${esc(b.id)}">${label}</button>`;
  const acts = [];
  if (b.status === 'payment_review') acts.push(act('pay', '✓ Payment received', 'btn-ok'), act('reject', 'Not received'));
  if (['otp_pending', 'payment_pending'].includes(b.status)) acts.push(act('payoff', 'Mark paid (cash/call)'));
  if (['confirmed', 'assigned'].includes(b.status)) acts.push(`<select id="veh-${esc(b.id)}" style="min-height:36px;padding:6px;font-size:.85rem"><option value="">Select cab…</option>${vehiclesCache.filter((v) => v.active).map((v) => `<option ${b.vehicle?.number === v.number ? 'selected' : ''}>${esc(v.number)}</option>`).join('')}</select>`, act('assign', b.status === 'assigned' ? 'Reassign' : 'Assign'));
  if (b.status === 'assigned') acts.push(act('on_trip', '▶ Start trip', ''));
  if (b.status === 'on_trip') acts.push(act('completed', '■ Complete trip', 'btn-ok'));
  if (!b.customer.idVerified) acts.push(act('idok', 'Mark ID verified'));
  if (b.customer.hasIdDoc) acts.push(act('iddoc', 'View ID doc'));
  if (!['on_trip', 'completed', 'cancelled'].includes(b.status)) acts.push(act('cancelled', 'Cancel'));
  return `<tr><td><a href="#/booking/${esc(b.id)}"><b>${esc(b.id)}</b></a><br><span class="small muted">${b.source === 'phone' ? '📞 phone' : '🌐 web'}</span></td>
    <td>${esc(fmtDT(b.pickupAt))}</td>
    <td class="small">${esc(b.pickup.name)}<br>→ ${esc(b.drop.name)}<br><span class="muted">${b.distanceKm} km · ${b.passengers.length} pax · ${b.luggage.large + b.luggage.medium + b.luggage.small} bags</span></td>
    <td class="small">${esc(b.customer.name)}<br><a href="tel:+91${esc(b.customer.phone)}">${esc(b.customer.phone)}</a><br>${esc(b.customer.email)}<br>${esc(b.customer.idLabel)}: ${esc(b.idNumber || b.customer.idMasked)} ${b.customer.idVerified ? '✅' : b.customer.idFormatValid ? '☑️' : '⚠️'}</td>
    <td class="small"><b>${inr(b.total)}</b><br>${esc(b.payment.status)}${b.payment.ref ? `<br>Ref ${esc(b.payment.ref)}` : ''}${b.invoiceNo ? `<br><a href="#/invoice/${esc(b.id)}">${esc(b.invoiceNo)}</a>` : ''}</td>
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
      <label class="f">GPS device ID / IMEI<input name="gpsDeviceId" placeholder="as configured in tracker"></label>
      <label class="f">Driver name<input name="driverName"></label><label class="f">Driver mobile<input name="driverPhone" type="tel"></label>
    </div><label class="row small mt" style="gap:8px"><input type="checkbox" name="active" checked style="width:auto;min-height:auto"> Active</label>
    <button class="btn mt">Save vehicle</button></form></div>
    <div class="card mt"><h3 class="mb">Connect the car's GPS</h3>
      <ol class="small" style="padding-left:18px">
        <li><b>GPS tracker / Traccar:</b> point the device or Traccar forwarder to <code>${esc(location.origin)}/gps/osmand?id=&lt;GPS device ID&gt;&amp;lat=..&amp;lon=..&amp;timestamp=..&amp;speed=..</code> (OsmAnd protocol).</li>
        <li><b>Driver phone:</b> install the free <i>Traccar Client</i> app (Android/iOS), set server URL <code>${esc(location.origin)}/gps/osmand</code> and device identifier = the GPS device ID above.</li>
        <li><b>Vendor webhook / API:</b> <code>POST ${esc(location.origin)}/api/gps/ping</code> with header <code>X-Device-Key</code> and JSON <code>{"deviceId","lat","lng","speed","heading","ts"}</code>.</li>
        <li><b>Test without a car:</b> run <code>npm run simulate -- BOOKING_ID</code> on the server to drive the demo Dzire along that booking's route.</li>
      </ol></div>`;
  const load = async () => {
    try {
      const vs = await api('/api/admin/vehicles', { admin: true });
      $('#vrows').innerHTML = vs.map((v) => `<tr><td><b>${esc(v.number)}</b><br><span class="small muted">${esc(v.model)} · ${esc(v.color || '')}</span>${v.active ? '' : ' <span class="badge err">inactive</span>'}</td>
        <td class="small">${esc(v.driver_name || '-')}<br>${esc(v.driver_phone || '')}</td>
        <td class="small">${esc(v.gps_device_id || '-')}<br>${v.live ? '<span class="live-dot"></span>live' : v.last ? 'seen ' + esc(fmtDT(v.last.ts)) : 'no data'}</td>
        <td><a class="btn btn-sm btn-ghost" href="#/admin?tab=track&car=${esc(v.number)}">Track</a> <button class="btn btn-sm btn-ghost" data-edit='${esc(JSON.stringify(v))}'>Edit</button></td></tr>`).join('');
    } catch (e) { handleAuth(e); }
  };
  $('#vrows').onclick = (e) => {
    const b = e.target.closest('[data-edit]'); if (!b) return;
    const v = JSON.parse(b.dataset.edit), f = $('#vf');
    Object.assign(f.number, { value: v.number }); f.model.value = v.model || ''; f.color.value = v.color || ''; f.fuel.value = v.fuel || ''; f.year.value = v.year || '';
    f.gpsDeviceId.value = v.gps_device_id || ''; f.driverName.value = v.driver_name || ''; f.driverPhone.value = v.driver_phone || ''; f.active.checked = !!v.active;
    f.scrollIntoView({ behavior: 'smooth' });
  };
  $('#vf').onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target, body = Object.fromEntries(new FormData(f)); body.active = f.active.checked;
    const btn = $('button', f); busy(btn, true);
    try { await api('/api/admin/vehicles', { method: 'POST', admin: true, body }); toast('Vehicle saved'); f.reset(); load(); }
    catch (er) { handleAuth(er); } finally { busy(btn, false); }
  };
  load();
}
