import { $, $$, esc, api, store, toast, busy } from './core.js';

const vUser = () => (store.get('vendorToken') ? store.get('vendorUser') : null);
const setV = (token, vendor) => { store.set('vendorToken', token); store.set('vendorUser', vendor); };
const clearV = () => { store.del('vendorToken'); store.del('vendorUser'); };

export function renderVendor(main, params) {
  if (!store.get('vendorToken')) return renderVendorAuth(main, params);
  const v = vUser();
  main.innerHTML = `<div class="wrap">
    <div class="row between"><h1 class="sec-title">Vendor portal</h1>
      <div class="row"><span class="small muted">${esc(v.companyName || v.name)} · wallet ₹${(v.wallet || 0).toLocaleString('en-IN')}</span><button class="btn btn-sm btn-ghost" id="vlogout">Log out</button></div></div>
    <p class="small muted">Add your cars and set a per-km price. Availability, trip assignments, payouts and your wallet will appear here as we build them.</p>
    <div class="grid g2 mt">
      <div class="card tbl-wrap"><h3 class="mb">My cars</h3><table class="tbl" style="min-width:520px"><thead><tr><th>Number</th><th>Type / model</th><th>₹/km</th><th>Driver</th><th></th></tr></thead><tbody id="vrows"><tr><td colspan="5"><span class="spinner"></span></td></tr></tbody></table></div>
      <form class="card" id="cf"><h3 class="mb">Add / update a car</h3><div class="grid g2">
        <label class="f">Registration number *<input name="number" required placeholder="DL1CAB1234" autocapitalize="characters"></label>
        <label class="f">Car type<select name="carType"><option value="sedan">Sedan</option><option value="hatchback">Hatchback</option><option value="suv">SUV</option><option value="dzire">Dzire</option><option value="tempo">Tempo traveller</option></select></label>
        <label class="f">Model<input name="model" placeholder="e.g. Honda Amaze"></label>
        <label class="f">Seats<input name="seats" type="number" min="1" max="10" value="4"></label>
        <label class="f">Price per km (₹, incl GST)<input name="pricePerKm" type="number" min="0" max="1000" step="0.5" placeholder="e.g. 14.5"></label>
        <label class="f">Colour<input name="color"></label>
        <label class="f">Fuel<input name="fuel" value="CNG + Petrol"></label>
        <label class="f">Year<input name="year" type="number" min="2000" max="2030"></label>
        <label class="f">Driver name<input name="driverName"></label>
        <label class="f">Driver mobile<input name="driverPhone" type="tel"></label>
      </div><label class="row small mt" style="gap:8px"><input type="checkbox" name="active" checked style="width:auto;min-height:auto"> Available for bookings</label>
      <button class="btn mt">Save car</button></form>
    </div>
    <form class="card mt" id="pf" style="max-width:520px"><h3 class="mb">Change password</h3><div class="grid g2">
      <label class="f">Current password<input name="current" type="password" required></label>
      <label class="f">New password<input name="password" type="password" required></label>
    </div><button class="btn mt">Change password</button></form>
  </div>`;
  $('#vlogout').onclick = () => { clearV(); renderVendor(main, params); };

  const load = async () => {
    try {
      const vs = await api('/api/vendor/vehicles', { vendor: true });
      $('#vrows').innerHTML = vs.length ? vs.map((c) => `<tr>
        <td><b>${esc(c.number)}</b>${c.active ? '' : ' <span class="badge err">off</span>'}</td>
        <td class="small">${esc(c.carType)}${c.model ? `<br><span class="muted">${esc(c.model)}</span>` : ''}</td>
        <td>${c.pricePerKm != null ? '₹' + c.pricePerKm : '<span class="muted">standard</span>'}</td>
        <td class="small">${esc(c.driverName || '-')}<br>${esc(c.driverPhone || '')}</td>
        <td><button class="btn btn-sm btn-ghost" data-edit='${esc(JSON.stringify(c))}'>Edit</button></td></tr>`).join('')
        : '<tr><td colspan="5" class="muted">No cars yet — add your first car on the right.</td></tr>';
    } catch (e) { if (e.status === 401) { clearV(); renderVendor(main, params); } else toast(e.message, true); }
  };
  $('#vrows').onclick = (e) => {
    const b = e.target.closest('[data-edit]'); if (!b) return;
    const c = JSON.parse(b.dataset.edit), f = $('#cf');
    f.number.value = c.number; f.carType.value = c.carType || 'sedan'; f.model.value = c.model || ''; f.seats.value = c.seats || 4;
    f.pricePerKm.value = c.pricePerKm ?? ''; f.color.value = c.color || ''; f.fuel.value = c.fuel || ''; f.year.value = c.year || '';
    f.driverName.value = c.driverName || ''; f.driverPhone.value = c.driverPhone || ''; f.active.checked = !!c.active;
    f.scrollIntoView({ behavior: 'smooth' });
  };
  $('#cf').onsubmit = async (e) => {
    e.preventDefault(); const f = e.target, body = Object.fromEntries(new FormData(f)); body.active = f.active.checked;
    const btn = f.querySelector('button'); busy(btn, true);
    try { const r = await api('/api/vendor/vehicles', { method: 'POST', vendor: true, body }); toast(`Saved ${r.number}`); f.reset(); f.active.checked = true; load(); }
    catch (er) { toast(er.message, true); } finally { busy(btn, false); }
  };
  $('#pf').onsubmit = async (e) => {
    e.preventDefault(); const btn = e.target.querySelector('button'); busy(btn, true);
    try { const r = await api('/api/vendor/password', { method: 'POST', vendor: true, body: Object.fromEntries(new FormData(e.target)) }); store.set('vendorToken', r.token); toast('Password changed'); e.target.reset(); }
    catch (er) { toast(er.message, true); } finally { busy(btn, false); }
  };
  load();
}

function renderVendorAuth(main, params) {
  const mode = params.get('mode') === 'register' ? 'register' : 'login';
  main.innerHTML = `<div class="wrap" style="max-width:520px">
    <h1 class="sec-title">Vendor portal</h1>
    <p class="muted">Partner with Shubh-Travel: list your cars, set your price, get trips. (Owner approval may apply before you go live.)</p>
    <div class="card mt">
      <div class="tabs mb"><button data-m="login" class="${mode === 'login' ? 'on' : ''}">Log in</button><button data-m="register" class="${mode === 'register' ? 'on' : ''}">Create vendor account</button></div>
      <form id="vf">
        ${mode === 'register' ? `<label class="f">Your name *<input name="name" required></label>
        <label class="f">Company / fleet name<input name="companyName"></label>` : ''}
        <label class="f">${mode === 'register' ? 'Mobile number *' : 'Mobile or email'}<input name="${mode === 'register' ? 'phone' : 'login'}" required ${mode === 'register' ? 'type="tel" placeholder="10-digit mobile"' : ''}></label>
        ${mode === 'register' ? `<label class="f">Email *<input name="email" type="email" required></label>
        <label class="f">GSTIN (optional)<input name="gstin" placeholder="15-character GSTIN"></label>` : ''}
        <label class="f">Password<input name="password" type="password" required></label>
        <button class="btn mt" style="width:100%">${mode === 'register' ? 'Create account' : 'Log in'}</button>
      </form>
    </div></div>`;
  $$('[data-m]').forEach((b) => b.onclick = () => { location.hash = `#/vendor?mode=${b.dataset.m}`; });
  $('#vf').onsubmit = async (e) => {
    e.preventDefault(); const btn = e.target.querySelector('button'); busy(btn, true);
    try {
      const r = await api(`/api/vendor/${mode}`, { method: 'POST', body: Object.fromEntries(new FormData(e.target)) });
      setV(r.token, r.vendor); toast(mode === 'register' ? 'Vendor account created' : 'Welcome back'); renderVendor(main, params);
    } catch (er) { toast(er.message, true); } finally { busy(btn, false); }
  };
}
