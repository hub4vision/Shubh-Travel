import { $, esc, api, makeMap, icons, fitAll, mins, fmtDT, fmtT } from './core.js';

// Public live-tracking page opened from the SMS / WhatsApp link (no login).
// The link shows the cab only from 20 minutes before pickup until the trip ends.
let timer = null;
export function stopLive() { clearInterval(timer); timer = null; }

export async function renderLive(main, token) {
  stopLive();
  main.innerHTML = '<div class="wrap"><span class="spinner"></span> Opening live tracking…</div>';
  let map = null, lay = {}, firstFit = true, every = 0;
  // Poll every 10 s while live, every 30 s while waiting for the start time, not at all once ended
  const setPoll = (ms) => { if (ms === every) return; stopLive(); every = ms; if (ms) timer = setInterval(() => load(), ms); };
  const draw = (d) => {
    const head = `<div class="row between"><div><h1 class="sec-title">Live cab tracking</h1>
      <p class="muted">Booking <b>${esc(d.bookingId)}</b>${d.rental ? ` · Hourly rental ${esc(d.rental)}` : ''}</p></div>
      <a class="btn btn-ghost btn-sm" href="tel:${esc(d.business.phone)}">📞 ${esc(d.business.name)} ${esc(d.business.phone)}</a></div>`;
    const trip = `<div class="card"><ul class="itin"><li>🟢 <div><b>Pickup</b><br>${esc(d.pickup.name)}<br><span class="small muted">${esc(fmtDT(d.pickupAt))}</span></div></li>
      ${(d.stops || []).map((s, i) => `<li>🟣 <div><b>Stop ${i + 1}</b><br>${esc(s.name)}</div></li>`).join('')}
      <li>🔴 <div><b>${d.rental ? 'Final drop point' : 'Drop'}</b><br>${d.rental && d.drop.name === d.pickup.name ? 'Local use within Delhi NCR' : esc(d.drop.name)}</div></li></ul>
      ${d.vehicle ? `<dl class="kv mt"><dt>Cab</dt><dd>${esc(d.vehicle.model)} · <b>${esc(d.vehicle.number)}</b>${d.vehicle.color ? ` (${esc(d.vehicle.color)})` : ''}</dd>${d.vehicle.driverName ? `<dt>Driver</dt><dd>${esc(d.vehicle.driverName)}</dd>` : ''}</dl>` : ''}</div>`;
    const msg = {
      scheduled: `<div class="alert info">🕒 Live tracking starts at <b>${esc(fmtDT(d.activeFrom))}</b>, 20 minutes before pickup${(() => { const m = Math.round((Date.parse(d.activeFrom) - Date.now()) / 60000); return m > 0 ? ` (in ${mins(m)})` : ''; })()}. Keep this page open; it updates by itself.</div>`,
      unconfirmed: '<div class="alert warn">This booking is not confirmed yet. Live tracking starts after confirmation, 20 minutes before pickup.</div>',
      ended: '<div class="alert info">✅ This trip has ended. The live tracking link is no longer active.</div>',
      cancelled: '<div class="alert err">This booking was cancelled. The live tracking link is no longer active.</div>',
    }[d.state];
    if (d.state !== 'active') {
      map = null;
      main.innerHTML = `<div class="wrap" style="max-width:760px">${head}${msg}${trip}</div>`;
      setPoll(d.state === 'scheduled' ? 30000 : 0); // a scheduled page switches to live by itself
      return;
    }
    setPoll(10000);
    if (!map || !document.body.contains($('#lmap'))) {
      main.innerHTML = `<div class="wrap">${head}
        <div class="book-layout mt"><div class="card"><div class="row between mb"><h3>Where is the cab?</h3><span id="ltag" class="small"></span></div><div id="lmap" class="map tall"></div><div id="linfo" class="small mt"></div></div>
        <aside>${trip}<p class="small muted">This link works until the trip ends. It updates every 10 seconds.</p></aside></div></div>`;
      map = makeMap($('#lmap'), { scroll: true }); lay = {}; firstFit = true;
      lay.a = L.marker([d.pickup.lat, d.pickup.lng], { icon: icons.pickup() }).addTo(map).bindTooltip('Pickup');
      if (!(d.rental && d.drop.name === d.pickup.name)) lay.b = L.marker([d.drop.lat, d.drop.lng], { icon: icons.drop() }).addTo(map).bindTooltip('Drop');
      (d.stops || []).forEach((s, i) => { lay['s' + i] = L.marker([s.lat, s.lng], { icon: L.divIcon({ className: 'stop-pin', html: `<span>${i + 1}</span>`, iconSize: [26, 26], iconAnchor: [13, 13] }) }).addTo(map).bindTooltip(`Stop ${i + 1}: ${s.name}`); });
      if (d.route?.length > 1) lay.r = L.polyline(d.route, { color: '#3b1fd1', weight: 5, opacity: 0.45, dashArray: '8 8' }).addTo(map);
    }
    if (d.trail?.length) { if (lay.t) lay.t.setLatLngs(d.trail); else lay.t = L.polyline(d.trail, { color: '#0f9d58', weight: 5 }).addTo(map); }
    if (d.last) {
      if (lay.c) { lay.c.setLatLng([d.last.lat, d.last.lng]); lay.c.setIcon(icons.car(d.last.heading)); }
      else lay.c = L.marker([d.last.lat, d.last.lng], { icon: icons.car(d.last.heading), zIndexOffset: 1000 }).addTo(map).bindTooltip(d.vehicle?.number || 'Cab');
    }
    if (firstFit) { fitAll(map, [lay.a, lay.b, lay.r, lay.c, lay.t]); firstFit = false; }
    $('#ltag').innerHTML = d.live ? '<span class="live-dot"></span><b>Live</b>' : d.last ? `Last update ${esc(fmtT(d.last.ts))}` : '';
    $('#linfo').innerHTML = !d.vehicle ? 'The cab will appear here once it is assigned.'
      : !d.last ? 'Waiting for the first GPS position from the cab…'
        : `🚖 <b>${esc(d.vehicle.number)}</b>${d.last.speed != null ? ` · ${Math.round(d.last.speed)} km/h` : ''}${d.eta ? ` · ETA to ${d.eta.to}: <b>~${mins(d.eta.min)}</b>` : ''}${d.trailKm ? ` · ${d.trailKm} km driven` : ''}`;
  };
  const load = async () => {
    if (!document.body.contains(main) || !location.hash.startsWith('#/live/')) return stopLive();
    try { draw(await api(`/api/live/${encodeURIComponent(token)}`)); }
    catch (e) {
      if (!e.status) return; // offline for a moment – keep trying
      setPoll(0); main.innerHTML = `<div class="wrap" style="max-width:640px"><div class="alert err">${esc(e.message)}</div><p class="small">Ask the person who shared the link for a new one.</p></div>`;
    }
  };
  await load();
}
