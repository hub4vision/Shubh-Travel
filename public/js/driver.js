import { $, $$, esc, api, store, toast, busy, fmtDT } from './core.js';

const dUser = () => (store.get('driverToken') ? store.get('driverUser') : null);
const setD = (token, driver) => { store.set('driverToken', token); store.set('driverUser', driver); };
const clearD = () => { store.del('driverToken'); store.del('driverUser'); };

export function renderDriver(main, params) {
  if (!store.get('driverToken')) return renderDriverAuth(main, params);
  const open = params.get('trip');
  if (open) return dutyScreen(main, params, open);
  const d = dUser();
  main.innerHTML = `<div class="wrap">
    <div class="row between"><h1 class="sec-title">Driver app</h1>
      <div class="row"><span class="small muted">${esc(d.name || 'Driver')}${d.rating ? ` · ⭐ ${d.rating}` : ''}</span><button class="btn btn-sm btn-ghost" id="dlogout">Log out</button></div></div>
    <p class="small muted">Your assigned trips. Tap one to start duty, pick up (with the rider's OTP) and complete the ride.</p>
    <div id="dtrips"><div class="card"><span class="spinner"></span></div></div></div>`;
  $('#dlogout').onclick = () => { clearD(); renderDriver(main, params); };
  const load = async () => {
    let trips;
    try { trips = await api('/api/driver/trips', { driver: true }); } catch (e) { if (e.status === 401) { clearD(); return renderDriver(main, params); } return toast(e.message, true); }
    $('#dtrips').innerHTML = trips.length ? trips.map((t) => `<a class="card trip-card" href="#/driver?trip=${esc(t.id)}" style="display:block;text-decoration:none">
        <div class="row between"><b>${esc(t.id)}</b><span class="badge ${t.status === 'on_trip' ? 'ok' : ''}">${esc(t.statusLabel)}</span></div>
        <div class="small mt">📍 ${esc(t.pickup.name)} → ${esc(t.drop.name)}</div>
        <div class="small muted">🕒 ${esc(fmtDT(t.pickupAt))} · ${esc(t.customer.name)}</div></a>`).join('')
      : '<div class="card muted">No trips assigned to you right now. New trips appear here once the office assigns your car.</div>';
  };
  load();
}

async function dutyScreen(main, params, id) {
  main.innerHTML = '<div class="wrap"><span class="spinner"></span></div>';
  let t;
  try { t = await api(`/api/driver/trips/${id}`, { driver: true }); }
  catch (e) { if (e.status === 401) { clearD(); return renderDriver(main, params); } main.innerHTML = `<div class="wrap"><div class="alert err">${esc(e.message)}</div><a href="#/driver">← Back</a></div>`; return; }
  const act = async (path, body) => { try { return await api(`/api/driver/trips/${id}/${path}`, { method: 'POST', driver: true, body: body || {} }); } catch (e) { toast(e.message, true); throw e; } };
  const reload = () => dutyScreen(main, params, id);

  const step = (label, done) => `<span class="dstep ${done ? 'on' : ''}">${done ? '✓' : '○'} ${label}</span>`;
  let action = '';
  if (t.next === 'enroute') action = `<button class="btn btn-block" id="go">🚗 Start duty · Go for pickup</button>`;
  else if (t.next === 'arrived') action = `<button class="btn btn-block" id="arr">📍 I've arrived at pickup</button>`;
  else if (t.next === 'start') action = `<div class="card"><p class="small">Ask the rider for the <b>pickup OTP</b> (sent to their phone/email) and enter it to start.</p>
      <button class="btn btn-sm btn-ghost mb" id="sotp">Send/Resend OTP to rider</button><div id="sdev"></div>
      <input id="sin" class="otp-input" inputmode="numeric" maxlength="6" placeholder="••••••"><button class="btn btn-block mt" id="startbtn">▶ Start ride</button></div>`;
  else if (t.next === 'complete') action = `<div class="card"><p class="small">At the drop, ask the rider for the <b>end OTP</b> and enter it to complete.</p>
      <button class="btn btn-sm btn-ghost mb" id="eotp">Send/Resend end OTP to rider</button><div id="edev"></div>
      <input id="ein" class="otp-input" inputmode="numeric" maxlength="6" placeholder="••••••"><button class="btn btn-block mt btn-ok" id="endbtn">■ Complete ride</button></div>`;
  else action = t.rated ? '<div class="card ok">✓ Trip completed and rated. Thank you!</div>'
    : `<div class="card"><p>Ride completed. Rate your rider:</p><div class="stars" id="stars">${[1, 2, 3, 4, 5].map((n) => `<button type="button" data-star="${n}">★</button>`).join('')}</div>
       <textarea id="drev" placeholder="Optional remarks…" rows="2" style="width:100%"></textarea><button class="btn btn-block mt" id="ratebtn">Submit rating</button></div>`;

  main.innerHTML = `<div class="wrap" style="max-width:620px">
    <a href="#/driver" class="small">← My trips</a>
    <h1 class="sec-title">Trip ${esc(t.id)}</h1>
    <div class="card"><div class="row between"><b>${esc(t.statusLabel)}</b><a class="btn btn-sm" href="tel:+91${esc(t.customer.phone)}">📞 Call ${esc(t.customer.name)}</a></div>
      <div class="small mt">📍 <b>Pickup:</b> ${esc(t.pickup.name)}<br>🎯 <b>Drop:</b> ${esc(t.drop.name)}<br>🕒 ${esc(fmtDT(t.pickupAt))} · ${esc(t.tripType)} · ₹${t.total}</div>
      <div class="dsteps mt">${step('En route', t.enrouteAt)} ${step('Arrived', t.arrivedAt)} ${step('Started', t.startedAt)} ${step('Completed', t.endedAt)}</div></div>
    <div class="mt">${action}</div></div>`;

  if ($('#go')) $('#go').onclick = async () => { await act('enroute'); toast('Duty started'); reload(); };
  if ($('#arr')) $('#arr').onclick = async () => { await act('arrived'); toast('Marked arrived'); reload(); };
  if ($('#sotp')) $('#sotp').onclick = async () => { const r = await act('start-otp'); if (r?.otp?.devOtp) $('#sdev').innerHTML = `<div class="alert info small">Test mode: rider OTP is <b>${esc(r.otp.devOtp)}</b></div>`; else toast('OTP sent to rider'); };
  if ($('#startbtn')) $('#startbtn').onclick = async () => { const v = $('#sin').value.trim(); if (v.length !== 6) return toast('Enter the 6-digit OTP', true); await act('start', { otp: v }); toast('Ride started'); reload(); };
  if ($('#eotp')) $('#eotp').onclick = async () => { const r = await act('end-otp'); if (r?.otp?.devOtp) $('#edev').innerHTML = `<div class="alert info small">Test mode: rider end-OTP is <b>${esc(r.otp.devOtp)}</b></div>`; else toast('OTP sent to rider'); };
  if ($('#endbtn')) $('#endbtn').onclick = async () => { const v = $('#ein').value.trim(); if (v.length !== 6) return toast('Enter the 6-digit OTP', true); await act('complete', { otp: v }); toast('Ride completed'); reload(); };
  if ($('#stars')) { let picked = 0; $$('#stars [data-star]').forEach((b) => b.onclick = () => { picked = +b.dataset.star; $$('#stars [data-star]').forEach((x) => x.classList.toggle('on', +x.dataset.star <= picked)); });
    $('#ratebtn').onclick = async () => { if (!picked) return toast('Pick 1–5 stars', true); await act('rate', { rating: picked, review: $('#drev').value }); toast('Thanks for rating'); reload(); }; }
}

function renderDriverAuth(main, params) {
  const mode = params.get('mode') === 'register' ? 'register' : 'login';
  main.innerHTML = `<div class="wrap" style="max-width:480px">
    <h1 class="sec-title">Driver app</h1>
    <p class="muted">Log in with the mobile number registered on your car to see your trips and run the ride.</p>
    <div class="card mt">
      <div class="tabs mb"><button data-m="login" class="${mode === 'login' ? 'on' : ''}">Log in</button><button data-m="register" class="${mode === 'register' ? 'on' : ''}">Create account</button></div>
      <form id="df">
        ${mode === 'register' ? '<label class="f">Your name *<input name="name" required></label>' : ''}
        <label class="f">Mobile number *<input name="${mode === 'register' ? 'phone' : 'login'}" type="tel" required placeholder="10-digit mobile on your car"></label>
        <label class="f">Password<input name="password" type="password" required></label>
        <button class="btn mt" style="width:100%">${mode === 'register' ? 'Create account' : 'Log in'}</button>
      </form></div></div>`;
  $$('[data-m]').forEach((b) => b.onclick = () => { location.hash = `#/driver?mode=${b.dataset.m}`; });
  $('#df').onsubmit = async (e) => {
    e.preventDefault(); const btn = e.target.querySelector('button'); busy(btn, true);
    try { const r = await api(`/api/driver/${mode}`, { method: 'POST', body: Object.fromEntries(new FormData(e.target)) }); setD(r.token, r.driver); toast(mode === 'register' ? 'Account created' : 'Welcome'); renderDriver(main, params); }
    catch (er) { toast(er.message, true); } finally { busy(btn, false); }
  };
}
