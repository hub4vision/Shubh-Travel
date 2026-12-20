// Shared helpers: API client, DOM utils, storage, maps
export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];
export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const inr = (n) => '₹' + Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: Number(n) % 1 ? 2 : 0, maximumFractionDigits: 2 });
export const fmtDT = (d) => new Date(d).toLocaleString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' });
export const fmtD = (d) => new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
export const fmtT = (d) => new Date(d).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' });
export const mins = (m) => { m = Math.round(m); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`; };
export const debounce = (fn, ms = 300) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

export const state = { config: null };

// Add a show/hide (eye) toggle to every password field, site-wide. Idempotent; safe to call repeatedly.
const EYE = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M12 5c-5 0-9 4.5-10 7 1 2.5 5 7 10 7s9-4.5 10-7c-1-2.5-5-7-10-7zm0 11a4 4 0 1 1 0-8 4 4 0 0 1 0 8zm0-2a2 2 0 1 0 0-4 2 2 0 0 0 0 4z"/></svg>';
const EYE_OFF = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M2 4.3 3.3 3 21 20.7 19.7 22l-3-3A11.6 11.6 0 0 1 12 20C7 20 3 15.5 2 13a13 13 0 0 1 3.6-4.4L2 4.3zM12 8a4 4 0 0 1 4 4c0 .5-.1 1-.3 1.4l-5.1-5.1C11 8.1 11.5 8 12 8zm0-3c5 0 9 4.5 10 7a13.4 13.4 0 0 1-2.2 3L16.7 9.8A4 4 0 0 0 9.8 6.7L7.5 4.4A11.6 11.6 0 0 1 12 5z"/></svg>';
export function enhancePasswords(root = document) {
  root.querySelectorAll('input[type="password"]').forEach((inp) => {
    if (inp.dataset.eye || !inp.parentNode) return;
    inp.dataset.eye = '1';
    const wrap = document.createElement('span');
    wrap.className = 'pw-wrap';
    inp.parentNode.insertBefore(wrap, inp);
    wrap.appendChild(inp);
    const btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'pw-eye'; btn.tabIndex = -1;
    btn.setAttribute('aria-label', 'Show password'); btn.innerHTML = EYE;
    btn.addEventListener('click', () => {
      const show = inp.type === 'password';
      inp.type = show ? 'text' : 'password';
      btn.innerHTML = show ? EYE_OFF : EYE;
      btn.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
    });
    wrap.appendChild(btn);
  });
}

export async function api(path, { method = 'GET', body, admin, vendor, driver } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const ct = store.get('custToken');
  if (ct) headers['X-Customer-Token'] = ct;
  const at = admin ? store.get('adminToken') : null;
  if (at) headers.Authorization = 'Bearer ' + at;
  const vt = vendor ? store.get('vendorToken') : null;
  if (vt) headers['X-Vendor-Token'] = vt;
  const dt = driver ? store.get('driverToken') : null;
  if (dt) headers['X-Driver-Token'] = dt;
  let res;
  try { res = await fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }); }
  catch { throw new Error('You appear to be offline. Check your internet connection and try again.'); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    // Expired / revoked customer session (e.g. password changed elsewhere): sign out on this device
    if (res.status === 401 && ct && !admin && !path.startsWith('/api/auth/')) { clearCust(); }
    const e = new Error(data.error || `Request failed (${res.status})`); e.status = res.status; e.data = data; throw e;
  }
  return data;
}

// Like api(), but returns the raw response text (for endpoints that return HTML, e.g. the refund note).
export async function apiText(path, { admin } = {}) {
  const headers = {};
  const ct = store.get('custToken'); if (ct) headers['X-Customer-Token'] = ct;
  const at = admin ? store.get('adminToken') : null; if (at) headers.Authorization = 'Bearer ' + at;
  const res = await fetch(path, { headers });
  const text = await res.text();
  if (!res.ok) { let msg = `Request failed (${res.status})`; try { msg = JSON.parse(text).error || msg; } catch { /* not json */ } const e = new Error(msg); e.status = res.status; throw e; }
  return text;
}

// Customer session (login with password). The token is signed by the server and expires in 30 days.
export const custUser = () => (store.get('custToken') ? store.get('custUser') : null);
export function setCust(token, user) { store.set('custToken', token); store.set('custUser', user); store.del('bookings'); updateAcctLink(); }
export function clearCust() { store.del('custToken'); store.del('custUser'); updateAcctLink(); }
export function updateAcctLink() {
  const a = document.getElementById('acctLink'); if (!a) return;
  const u = custUser();
  a.textContent = u ? `👤 ${u.name.split(' ')[0]}` : 'Log in';
  a.setAttribute('href', u ? '#/account' : '#/login');
}

export const store = {
  get(k, d = null) { try { const v = localStorage.getItem('st.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('st.' + k, JSON.stringify(v)); } catch { /* private mode */ } },
  del(k) { try { localStorage.removeItem('st.' + k); } catch { /* ignore */ } },
};

export function toast(msg, err = false) {
  const t = $('#toast');
  t.textContent = msg; t.className = 'show' + (err ? ' err' : '');
  clearTimeout(t._h); t._h = setTimeout(() => (t.className = ''), 3800);
}

export function busy(btn, on, label) {
  if (!btn) return;
  if (on) { btn._html = btn.innerHTML; btn.disabled = true; btn.innerHTML = `<span class="spinner"></span> ${label || 'Please wait…'}`; }
  else { btn.disabled = false; if (btn._html) btn.innerHTML = btn._html; }
}

// ---------- maps ----------
const DELHI = [28.6139, 77.209];
export function makeMap(el, opts = {}) {
  if (!window.L) { el.innerHTML = '<div class="alert warn">Map could not load. Check your connection.</div>'; return null; }
  const map = L.map(el, { zoomControl: true, scrollWheelZoom: opts.scroll ?? false }).setView(opts.center || DELHI, opts.zoom || 11);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap contributors' }).addTo(map);
  setTimeout(() => map.invalidateSize(), 50);
  return map;
}
const pin = (color, label) => L.divIcon({ className: '', iconSize: [30, 40], iconAnchor: [15, 38], html: `<svg width="30" height="40" viewBox="0 0 30 40"><path d="M15 0C7 0 0 6.5 0 14.6 0 25.5 15 40 15 40s15-14.5 15-25.4C30 6.5 23 0 15 0z" fill="${color}"/><circle cx="15" cy="14.5" r="9" fill="#fff"/><text x="15" y="19" text-anchor="middle" font-size="12" font-weight="700" font-family="Arial" fill="${color}">${label}</text></svg>` });
export const icons = {
  pickup: () => pin('#0f9d58', 'A'),
  drop: () => pin('#c0392b', 'B'),
  car: (heading = 0) => L.divIcon({ className: '', iconSize: [36, 36], iconAnchor: [18, 18], html: `<div style="width:36px;height:36px;border-radius:50%;background:#3b1fd1;border:3px solid #fff;box-shadow:0 2px 8px #0006;display:grid;place-items:center"><svg width="18" height="18" viewBox="0 0 24 24" style="transform:rotate(${heading || 0}deg)"><path d="M12 2l7 18-7-4-7 4z" fill="#ffb703"/></svg></div>` }),
};

export function fitAll(map, layers) {
  const pts = layers.filter(Boolean).flatMap((l) => (l.getLatLng ? [l.getLatLng()] : l.getLatLngs ? l.getLatLngs().flat(2) : []));
  if (pts.length > 1) map.fitBounds(L.latLngBounds(pts), { padding: [30, 30], maxZoom: 15 });
  else if (pts.length === 1) map.setView(pts[0], 14);
}

// ---------- place autocomplete ----------
const placeCache = new Map();
export function placeInput(input, onPick) {
  const wrap = input.closest('.ac');
  const list = document.createElement('div');
  list.className = 'ac-list'; list.hidden = true; list.setAttribute('role', 'listbox');
  wrap.appendChild(list);
  let items = [], hl = -1;
  const render = () => {
    list.innerHTML = items.length ? items.map((p, i) => `<button type="button" role="option" data-i="${i}" class="${i === hl ? 'hl' : ''}">${p.airport ? '✈️' : '📍'} ${esc(p.name)} <small>${esc(p.city || '')}</small></button>`).join('')
      : '<div class="small muted" style="padding:10px">No matches – try another name or pick on map</div>';
    list.hidden = false;
  };
  // Instant: popular places come with the site config, so suggestions show on the first keystroke.
  // Then (3+ letters, few local hits) the server adds map search results; answers are cached per query.
  const local = (q) => { q = q.trim().toLowerCase(); return (state.config?.places || []).filter((p) => !q || `${p.name} ${p.city}`.toLowerCase().includes(q)).slice(0, 8); };
  const remote = debounce(async (q) => {
    try {
      const r = placeCache.get(q) || await api('/api/places?q=' + encodeURIComponent(q));
      placeCache.set(q, r);
      if (input.value.trim() !== q) return;
      const seen = new Set(items.map((x) => x.name.toLowerCase()));
      items = [...items, ...r.filter((x) => !seen.has(x.name.toLowerCase()))].slice(0, 10); render();
    } catch { /* keep local results */ }
  }, 220);
  const search = () => {
    const q = input.value.trim();
    items = local(q); hl = -1; render();
    if (q.length >= 3 && items.length < 5) remote(q);
  };
  const choose = (p) => { input.value = p.name; input.dataset.picked = '1'; list.hidden = true; onPick(p); };
  input.addEventListener('input', () => { input.dataset.picked = ''; search(); });
  input.addEventListener('focus', () => { if (!input.value) search(); });
  input.addEventListener('keydown', (e) => {
    if (list.hidden) return;
    if (e.key === 'ArrowDown') { hl = Math.min(items.length - 1, hl + 1); render(); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { hl = Math.max(0, hl - 1); render(); e.preventDefault(); }
    else if (e.key === 'Enter' && hl >= 0) { choose(items[hl]); e.preventDefault(); }
    else if (e.key === 'Escape') list.hidden = true;
  });
  list.addEventListener('mousedown', (e) => { const b = e.target.closest('button'); if (b) { e.preventDefault(); choose(items[+b.dataset.i]); } });
  input.addEventListener('blur', () => setTimeout(() => (list.hidden = true), 150));
}

export function statusBadge(status, label) {
  return `<span class="badge ${esc(status)}">${esc(label || state.config?.statusLabels?.[status] || status)}</span>`;
}

// Passengers: adult = 12+ years, child = 0–11 years (age required). Every child and baby takes a seat (commercial rule).
export const CHILD_MAX_AGE = 11;
const ageTxt = (x) => (+x === 0 ? 'under 1' : `${+x} yr${+x === 1 ? '' : 's'}`);
export function paxSummary(adults, childAges = []) {
  const a = `${adults} adult${adults === 1 ? '' : 's'}`;
  if (!childAges.length) return a;
  return `${a} + ${childAges.length} child${childAges.length > 1 ? 'ren' : ''} (${childAges.map(ageTxt).join(', ')})`;
}
// Titles: adults Mr / Mrs / Ms / Dr, children Mstr (boy) / Miss (girl). The title sets the gender where it implies one.
export const TITLES = { adult: ['Mr', 'Mrs', 'Ms', 'Dr'], child: ['Mstr', 'Miss'] };
export const titleGender = (t) => ({ Mr: 'M', Mstr: 'M', Mrs: 'F', Ms: 'F', Miss: 'F' }[t] || '');
export const paxName = (p, fallback = '') => { const n = String(p.name || '').trim() || fallback; return p.title && n ? `${p.title}${p.title === 'Miss' ? '' : '.'} ${n}` : n; };
export const isChild = (p) => p.type === 'child' || (p.type !== 'adult' && p.age !== '' && p.age != null && +p.age <= CHILD_MAX_AGE);
export const paxFromList = (list = []) => { const kids = list.filter(isChild); return paxSummary(list.length - kids.length, kids.map((p) => p.age)); };

export function fareTable(f) {
  if (!f || !f.lines) return '';
  return `<table class="fare-table">
    ${f.lines.map((l) => `<tr><td>${esc(l.label)}${l.note ? `<span class="note">${esc(l.note)}</span>` : ''}</td><td>${inr(l.amount)}</td></tr>`).join('')}
    ${f.gstIncluded ? `<tr class="total"><td>Total payable <span class="note">all prices include ${f.gstPct}% GST (${inr(f.gst)}) · tolls & parking extra</span></td><td>${inr(f.total)}</td></tr>
  </table>
  ${(f.warnings || []).map((w) => `<div class="alert warn small">${esc(w)}</div>`).join('')}
  <p class="small muted mt">${(f.notes || []).map(esc).join(' ')}</p>` : `
    <tr><td>Subtotal</td><td>${inr(f.subtotal)}</td></tr>
    <tr><td>GST @ ${f.gstPct}%</td><td>${inr(f.gst)}</td></tr>
    ${f.roundOff ? `<tr><td>Round off</td><td>${inr(f.roundOff)}</td></tr>` : ''}
    <tr class="total"><td>Total payable</td><td>${inr(f.total)}</td></tr>
  </table>
  ${(f.warnings || []).map((w) => `<div class="alert warn small">${esc(w)}</div>`).join('')}
  <p class="small muted mt">${(f.notes || []).map(esc).join(' ')}</p>`}`;
}

// datetime-local value for a Date, in IST
export function toLocalInput(d) {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(d);
  const g = (t) => p.find((x) => x.type === t).value;
  return `${g('year')}-${g('month')}-${g('day')}T${g('hour') === '24' ? '00' : g('hour')}:${g('minute')}`;
}
// Treat datetime-local input as IST regardless of device timezone
export const fromLocalInput = (v) => (v ? new Date(v + ':00+05:30').toISOString() : '');

// ---------- Date & time picker (inline, IST) ----------
// A clear calendar + time grid that is part of the page (not a browser popup), so it stays open until "Done"
// – e.g. while the user takes a screenshot. Value format matches datetime-local: "YYYY-MM-DDTHH:mm" in IST.
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export function dateTimePicker(host, { value, onChange, minMinutes = 30, maxDays = 90, label = 'Pickup date & time' }) {
  const lim = () => ({ min: toLocalInput(new Date(Date.now() + minMinutes * 60000)), max: toLocalInput(new Date(Date.now() + maxDays * 864e5)) });
  const roundUp = (v) => { // to the next 15-minute slot
    const [d, t] = v.split('T'); let [h, m] = t.split(':').map(Number); m = Math.ceil(m / 15) * 15; if (m === 60) { m = 0; h += 1; }
    if (h === 24) { const n = new Date(Date.UTC(...d.split('-').map((x, i) => Number(x) - (i === 1 ? 1 : 0))) + 864e5).toISOString().slice(0, 10); return `${n}T00:00`; }
    return `${d}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  };
  let val = roundUp(value && value >= lim().min ? value : lim().min);
  let view = val.slice(0, 7); // YYYY-MM shown in calendar
  let open = false;
  const pad = (n) => String(n).padStart(2, '0');
  const fmt = (v) => new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(fromLocalInput(v)));
  const fmtTime = (v) => new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date(fromLocalInput(v))).toUpperCase();
  const ok = (v) => { const l = lim(); return v >= l.min && v <= l.max; };
  const set = (v) => { val = v; if (ok(v)) onChange?.(v); render(); };

  function render() {
    const l = lim();
    const [y, mo] = view.split('-').map(Number);
    const first = new Date(Date.UTC(y, mo - 1, 1)).getUTCDay();
    const days = new Date(Date.UTC(y, mo, 0)).getUTCDate();
    const date = val.slice(0, 10), [hh, mm] = val.slice(11).split(':').map(Number);
    const pm = hh >= 12, h12 = hh % 12 || 12;
    const dayOk = (d) => `${y}-${pad(mo)}-${pad(d)}T23:59` >= l.min && `${y}-${pad(mo)}-${pad(d)}T00:00` <= l.max;
    const at = (h24, m) => `${date}T${pad(h24)}:${pad(m)}`;
    const to24 = (h, isPm) => (h % 12) + (isPm ? 12 : 0);
    const canPrev = view > l.min.slice(0, 7), canNext = view < l.max.slice(0, 7);
    host.innerHTML = `<div class="dtp">
      <button type="button" class="dtp-field ${ok(val) ? '' : 'bad'}" aria-expanded="${open}" aria-label="${esc(label)}: ${esc(fmt(val))} ${esc(fmtTime(val))}. Change">
        <span class="dtp-v"><span>📅 <b>${esc(fmt(val))}</b></span><span>🕒 <b>${esc(fmtTime(val))}</b> <small>IST</small></span></span><span class="dtp-chg">${open ? 'Close' : 'Change'}</span></button>
      ${open ? `<div class="dtp-panel" role="group" aria-label="${esc(label)}">
        <div class="dtp-cal">
          <div class="dtp-head"><button type="button" data-nav="-1" ${canPrev ? '' : 'disabled'} aria-label="Previous month">‹</button><b>${MONTHS[mo - 1]} ${y}</b><button type="button" data-nav="1" ${canNext ? '' : 'disabled'} aria-label="Next month">›</button></div>
          <div class="dtp-grid">${['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((d) => `<span class="dtp-wd">${d}</span>`).join('')}${'<span></span>'.repeat(first)}${Array.from({ length: days }, (_, i) => i + 1).map((d) => {
            const ds = `${y}-${pad(mo)}-${pad(d)}`;
            return `<button type="button" data-day="${ds}" class="${ds === date ? 'on' : ''} ${ds === l.min.slice(0, 10) ? 'today' : ''}" ${dayOk(d) ? '' : 'disabled'}>${d}</button>`;
          }).join('')}</div>
        </div>
        <div class="dtp-time">
          <div class="dtp-lbl">Hour</div>
          <div class="dtp-hours">${Array.from({ length: 12 }, (_, i) => i + 1).map((h) => `<button type="button" data-h="${h}" class="${h === h12 ? 'on' : ''}" ${[0, 15, 30, 45].some((m) => ok(at(to24(h, pm), m))) ? '' : 'disabled'}>${h}</button>`).join('')}</div>
          <div class="dtp-row"><div><div class="dtp-lbl">Minute</div><div class="dtp-mins">${[0, 15, 30, 45].map((m) => `<button type="button" data-m="${m}" class="${m === mm ? 'on' : ''}" ${ok(at(hh, m)) ? '' : 'disabled'}>:${pad(m)}</button>`).join('')}</div></div>
            <div><div class="dtp-lbl">&nbsp;</div><div class="dtp-ampm"><button type="button" data-ap="am" class="${pm ? '' : 'on'}" ${[...Array(12).keys()].some((h) => [0, 15, 30, 45].some((m) => ok(at(h, m)))) ? '' : 'disabled'}>AM</button><button type="button" data-ap="pm" class="${pm ? 'on' : ''}" ${[...Array(12).keys()].some((h) => [0, 15, 30, 45].some((m) => ok(at(h + 12, m)))) ? '' : 'disabled'}>PM</button></div></div></div>
        </div>
        <div class="dtp-foot"><span>${ok(val) ? `Pickup: <b>${esc(fmt(val))}, ${esc(fmtTime(val))}</b>` : `<span class="dtp-err">Choose a time at least ${minMinutes} minutes from now</span>`}</span><button type="button" class="btn btn-sm" data-done ${ok(val) ? '' : 'disabled'}>Done</button></div>
      </div>` : ''}</div>`;
  }
  host.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b || b.disabled) return;
    e.preventDefault();
    const [, mm] = val.slice(11).split(':').map(Number), hh = Number(val.slice(11, 13));
    const date = val.slice(0, 10), pm = hh >= 12;
    const best = (d, h) => { const opts = [mm, 0, 15, 30, 45].map((m) => `${d}T${pad(h)}:${pad(m)}`); return opts.find(ok) || opts[0]; };
    if (b.classList.contains('dtp-field')) { open = !open; render(); }
    else if (b.dataset.nav) { const [y, m] = view.split('-').map(Number); const d = new Date(Date.UTC(y, m - 1 + Number(b.dataset.nav), 1)); view = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`; render(); }
    else if (b.dataset.day) { let v = best(b.dataset.day, hh); if (!ok(v)) v = roundUp(lim().min).slice(0, 10) === b.dataset.day ? roundUp(lim().min) : v; set(v); }
    else if (b.dataset.h) { const h24 = (Number(b.dataset.h) % 12) + (pm ? 12 : 0); set(best(date, h24)); }
    else if (b.dataset.m) set(`${date}T${pad(hh)}:${pad(Number(b.dataset.m))}`);
    else if (b.dataset.ap) { const h24 = (hh % 12) + (b.dataset.ap === 'pm' ? 12 : 0); let v = best(date, h24); if (!ok(v)) v = [...Array(12).keys()].map((h) => best(date, h + (b.dataset.ap === 'pm' ? 12 : 0))).find(ok) || v; set(v); }
    else if ('done' in b.dataset) { open = false; render(); }
  });
  render();
  return { get value() { return val; }, get valid() { return ok(val); } };
}

// ---------- UPI: choose which of our accounts to pay into ----------
export function upiBlock(p) {
  const sw = p.accounts?.length > 1 ? `<div class="seg upi-sw mt" role="radiogroup" aria-label="Pay to">${p.accounts.map((a) => `<button type="button" role="radio" aria-checked="${a.key === p.account}" data-upi="${esc(a.key)}" class="${a.key === p.account ? 'on' : ''}">${esc(a.label)}</button>`).join('')}</div>
    <p class="small muted">Choose where to pay – both are ${esc(state.config.business.name)} accounts.</p>` : '';
  const enter = p.fixedAmount === false ? `<div class="alert warn small mt"><b>Enter ${inr(p.amount)}</b> as the amount in your UPI app after scanning (this QR does not fill in the amount).</div>` : '';
  return `${sw}${enter}<img class="qr" src="${p.qr}" alt="UPI QR code for ${inr(p.amount)} to ${esc(p.upiId)}">
    <p class="small">Scan with any UPI app (GPay, PhonePe, Paytm, BHIM)${p.fixedAmount === false ? '' : ` – amount ${inr(p.amount)} is filled in`}</p>
    <a class="btn btn-acc mt" href="${esc(p.upiLink)}">Open UPI app to pay</a>
    <p class="small muted mt">UPI ID: <b>${esc(p.upiId)}</b> <button type="button" class="linkbtn small" data-copyupi="${esc(p.upiId)}">Copy</button> · Payee: ${esc(p.payee)}</p>`;
}
