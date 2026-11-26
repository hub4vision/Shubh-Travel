import { $, esc, inr, api, toast, busy, custUser, store, state, fmtD, fmtDT } from './core.js';

// Last 12 months in IST, newest first: [{ value: '2026-11', label: 'November 2026' }, …]
function months() {
  const now = new Date(Date.now() + 330 * 60000);
  return Array.from({ length: 12 }, (_, i) => {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    return { value: d.toISOString().slice(0, 7), label: d.toLocaleString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' }) };
  });
}

function renderInfo(main, reason) {
  const b = state.config.business;
  main.innerHTML = `<div class="wrap">
    <h1 class="sec-title">Corporate car rental</h1>
    <p class="sec-sub">Cars with drivers for your employees and guests, billed to your company every month.</p>
    ${reason ? `<div class="alert info">${reason}</div>` : ''}
    <div class="features">
      <div class="feature"><div class="ic">🧑‍💼</div><h3>Travel-desk login</h3><p>Your admin adds employees by mobile number and sees every company booking in one place.</p></div>
      <div class="feature"><div class="ic">🚗</div><h3>Employees book themselves</h3><p>Airport runs, one-way, round trips or hourly rentals. They choose "Bill to company", so nobody pays at booking.</p></div>
      <div class="feature"><div class="ic">🧾</div><h3>GST invoices to your company</h3><p>Every trip invoiced in your company's name with your GSTIN, plus one monthly statement.</p></div>
      <div class="feature"><div class="ic">💳</div><h3>Monthly credit</h3><p>An agreed credit limit; pay the statement by NEFT/UPI once a month.</p></div>
    </div>
    <div class="card mt car-hero"><figure class="car-photo car-main"><img src="/img/car/cab-1.webp" alt="Maruti Suzuki Dzire – our Shubh-Travel cab" loading="lazy" class="zoomable" data-carview="0" title="Click to see large photos"><span class="zoom-hint" aria-hidden="true">🔍 Tap to enlarge</span><figcaption class="small muted"><a href="#/fleet" data-carview="0">See all 6 photos of our car (zoom in / out)</a></figcaption></figure>
      <div><h3>Commercial Maruti Suzuki Dzire fleet</h3><p class="muted mt">Yellow-plate (commercial) AC sedans with permits, insurance, GPS tracking, dashcam and police-verified drivers. Dedicated monthly cars or pay-per-trip, with a live tracking link for every ride shared with your travel desk.</p>
      <div class="row mt"><a class="btn btn-ghost" href="#/fares">See rates</a><a class="btn btn-ghost" href="#/fleet">Our car</a></div></div></div>
    <div class="card mt"><h3 class="mb">Open a company account</h3>
      <p class="small">Call <a href="tel:${esc(b.phone)}">${esc(b.phone)}</a>, email <a href="mailto:${esc(b.email)}">${esc(b.email)}</a> or <a href="https://wa.me/${esc(b.whatsapp)}?text=${encodeURIComponent('Hello, we would like a corporate account with Shubh-Travel.')}" target="_blank" rel="noopener">WhatsApp us</a> with your company name, GSTIN, billing address and the travel-desk person's mobile number.</p>
      <p class="small mt">Already added by your company? <a href="#/login?next=/company">Log in</a> or <a href="#/login?mode=register&next=/company">create your account</a> with the same mobile number.</p></div>
  </div>`;
}

export async function renderCompany(main, params) {
  if (!custUser()) return renderInfo(main);
  const month = /^\d{4}-\d{2}$/.test(params.get('month') || '') ? params.get('month') : months()[0].value;
  main.innerHTML = '<div class="wrap"><span class="spinner"></span> Loading company account…</div>';
  let d;
  try { d = await api(`/api/company?month=${month}`); }
  catch (e) {
    if (e.status === 403) return renderInfo(main, 'Your mobile number is not on a company account yet. Ask your travel desk to add you, or contact us below.');
    if (e.status === 401) { location.hash = '#/login?next=/company'; return; }
    main.innerHTML = `<div class="wrap"><div class="alert err">${esc(e.message)}</div></div>`; return;
  }
  store.set('custUser', { ...custUser(), company: { id: d.company.id, name: d.company.name, role: d.role } });
  const co = d.company, st = d.statement, admin = d.role === 'admin';
  main.innerHTML = `<div class="wrap">
    <div class="row between"><div><h1 class="sec-title">🏢 ${esc(co.name)}</h1><p class="muted">${co.gstin ? `GSTIN ${esc(co.gstin)} · ` : ''}${admin ? '<span class="badge">Travel desk (admin)</span>' : '<span class="badge">Employee</span>'}</p></div>
      <div class="row no-print"><a class="btn btn-sm" href="#/book">+ Book a car for work</a><button class="btn btn-sm btn-ghost" id="printSt">🖨️ Print statement</button></div></div>
    ${admin ? `<div class="stats mt"><div class="stat"><b>${inr(co.unpaid)}</b><span>Unpaid (all months)</span></div><div class="stat"><b>${co.creditLimit ? inr(co.creditLimit) : 'No limit'}</b><span>Credit limit</span></div>
      <div class="stat"><b>${co.creditLimit ? inr(Math.max(0, co.creditLimit - co.unpaid)) : '—'}</b><span>Available</span></div><div class="stat"><b>${d.members.length}</b><span>Employees</span></div></div>` : ''}
    <div class="card mt invoice-like">
      <div class="row between mb"><h3>${admin ? 'Monthly statement' : 'My company trips'}</h3>
        <label class="f no-print" style="flex-direction:row;align-items:center;gap:8px">Month <select id="mon">${months().map((m) => `<option value="${m.value}" ${m.value === month ? 'selected' : ''}>${m.label}</option>`).join('')}</select></label></div>
      <p class="small muted mb">${esc(co.name)}${co.address ? ` · ${esc(co.address)}` : ''} · ${esc(months().find((m) => m.value === month)?.label || month)} ·
        ${st.paidAt ? `<span class="badge ok">Paid ${esc(fmtD(st.paidAt))}${st.paidRef ? ` · ${esc(st.paidRef)}` : ''}</span>` : st.total ? '<span class="badge warn">Payment pending</span>' : ''}</p>
      <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Invoice</th><th>Date</th><th>Employee</th><th>Trip</th><th>Type</th><th class="r">Amount</th></tr></thead><tbody>
        ${st.lines.length ? st.lines.map((l) => `<tr><td><a href="#/invoice/${esc(l.bookingId)}">${esc(l.invoiceNo)}</a><br><span class="small muted">${esc(l.bookingId)}</span></td><td class="small">${esc(fmtD(l.invoiceAt))}</td><td>${esc(l.employee)}</td>
          <td class="small">${esc(l.route)}<br><span class="muted">${esc(fmtDT(l.pickupAt))}</span></td><td class="small">${esc(l.kind)}</td><td class="r">${inr(l.amount)}</td></tr>`).join('')
          : '<tr><td colspan="6" class="muted">No company trips this month.</td></tr>'}
        ${st.lines.length ? `<tr><td colspan="5"><b>Total for the month (incl. GST)</b></td><td class="r"><b>${inr(st.total)}</b></td></tr>` : ''}
      </tbody></table></div>
      ${admin && st.total && !st.paidAt ? `<p class="small mt">Please pay ${inr(st.total)} by NEFT/UPI to ${esc(state.config.business.name)} (UPI ${esc(state.config.business.upiId)}) and share the reference with ${esc(state.config.business.email)}.</p>` : ''}
    </div>
    ${admin ? `<div class="grid g2 mt no-print">
      <div class="card tbl-wrap"><h3 class="mb">Employees</h3><table class="tbl" style="min-width:420px"><thead><tr><th>Name</th><th>Mobile</th><th>Role</th><th></th></tr></thead><tbody id="mrows">
        ${d.members.map((m) => `<tr><td>${esc(m.name || '-')}<br><span class="small muted">${m.registered ? 'Account active' : 'Not signed up yet'}</span></td><td>${esc(m.phone)}</td><td>${m.role === 'admin' ? 'Travel desk' : 'Employee'}</td>
          <td>${m.phone === custUser().phone ? '' : `<button class="btn btn-sm btn-ghost" data-rm="${m.id}">Remove</button>`}</td></tr>`).join('')}</tbody></table></div>
      <form class="card" id="addEmp"><h3 class="mb">Add employee</h3>
        <label class="f">Name<input name="name" required></label>
        <label class="f">Mobile number<input name="phone" type="tel" inputmode="numeric" maxlength="14" required></label>
        <label class="f">Role<select name="role"><option value="booker">Employee – can book, sees own trips</option><option value="admin">Travel desk – sees all trips and statement</option></select></label>
        <p class="small muted">They sign up on this website with the same mobile number and can then choose "Bill to ${esc(co.name)}" when booking.</p>
        <button class="btn mt">Add employee</button></form></div>` : ''}
  </div>`;
  $('#mon').onchange = (e) => { location.hash = `#/company?month=${e.target.value}`; };
  $('#printSt').onclick = () => window.print();
  if (!admin) return;
  $('#addEmp').onsubmit = async (e) => {
    e.preventDefault();
    const btn = $('button', e.target); busy(btn, true);
    try { await api('/api/company/members', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) }); toast('Employee added'); renderCompany(main, params); }
    catch (er) { toast(er.message, true); busy(btn, false); }
  };
  $('#mrows').onclick = async (e) => {
    const b = e.target.closest('[data-rm]'); if (!b) return;
    if (!confirm('Remove this employee from the company account? Their past trips stay on the statement.')) return;
    try { await api(`/api/company/members/${b.dataset.rm}`, { method: 'DELETE' }); toast('Removed'); renderCompany(main, params); }
    catch (er) { toast(er.message, true); }
  };
}
