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

export async function api(path, { method = 'GET', body, admin } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const ct = store.get('custToken');
  if (ct) headers['X-Customer-Token'] = ct;
  const at = admin ? store.get('adminToken') : null;
  if (at) headers.Authorization = 'Bearer ' + at;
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
  const search = debounce(async () => {
    try { items = await api('/api/places?q=' + encodeURIComponent(input.value)); hl = -1; render(); } catch { /* ignore */ }
  }, 250);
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

export function fareTable(f) {
  if (!f || !f.lines) return '';
  return `<table class="fare-table">
    ${f.lines.map((l) => `<tr><td>${esc(l.label)}${l.note ? `<span class="note">${esc(l.note)}</span>` : ''}</td><td>${inr(l.amount)}</td></tr>`).join('')}
    <tr><td>Subtotal</td><td>${inr(f.subtotal)}</td></tr>
    <tr><td>GST @ ${f.gstPct}%</td><td>${inr(f.gst)}</td></tr>
    ${f.roundOff ? `<tr><td>Round off</td><td>${inr(f.roundOff)}</td></tr>` : ''}
    <tr class="total"><td>Total payable</td><td>${inr(f.total)}</td></tr>
  </table>
  ${(f.warnings || []).map((w) => `<div class="alert warn small">${esc(w)}</div>`).join('')}
  <p class="small muted mt">${(f.notes || []).map(esc).join(' ')}</p>`;
}

// datetime-local value for a Date, in IST
export function toLocalInput(d) {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(d);
  const g = (t) => p.find((x) => x.type === t).value;
  return `${g('year')}-${g('month')}-${g('day')}T${g('hour') === '24' ? '00' : g('hour')}:${g('minute')}`;
}
// Treat datetime-local input as IST regardless of device timezone
export const fromLocalInput = (v) => (v ? new Date(v + ':00+05:30').toISOString() : '');
