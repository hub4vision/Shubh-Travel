import { $, esc, inr, api, toast, upiBlock, state } from './core.js';

// Quick UPI payment page: #/pay?amount=1 – any amount into one of our UPI accounts (e.g. a ₹1 test, a balance or a tip)
export async function renderPay(main, params) {
  let amount = params.get('amount') || '';
  let to = params.get('to') || '';
  main.innerHTML = `<div class="wrap" style="max-width:520px"><div class="card center">
      <h1 class="sec-title">Quick UPI payment</h1>
      <p class="muted">Pay any amount to ${esc(state.config.business.name)} by UPI.</p>
      <form id="pf" class="row mt" style="justify-content:center;gap:8px"><label class="f" style="text-align:left">Amount (₹)<input id="amt" type="number" inputmode="decimal" min="1" step="0.01" required value="${esc(amount)}" style="max-width:160px"></label>
        <button class="btn" style="align-self:flex-end">Show QR</button></form>
      <div id="payBox" class="mt"></div>
      <p class="small muted mt">After paying, keep the UPI transaction ID (UTR). For a booking, enter it on your booking page.</p>
    </div></div>`;
  const show = async () => {
    const box = $('#payBox');
    if (!(Number(amount) >= 1)) { box.innerHTML = ''; return; }
    box.innerHTML = '<span class="spinner"></span>';
    try {
      const p = await api(`/api/upi-qr?amount=${encodeURIComponent(amount)}${to ? `&to=${encodeURIComponent(to)}` : ''}`);
      box.innerHTML = `<div class="amount">${inr(p.amount)}</div>${upiBlock(p)}`;
      box.onclick = (e) => {
        const c = e.target.closest('[data-copyupi]');
        if (c) { navigator.clipboard?.writeText(c.dataset.copyupi).then(() => toast('UPI ID copied')); return; }
        const s = e.target.closest('[data-upi]'); if (!s || s.dataset.upi === p.account) return;
        to = s.dataset.upi; show();
      };
    } catch (e) { box.innerHTML = `<div class="alert err">${esc(e.message)}</div>`; }
  };
  $('#pf').onsubmit = (e) => { e.preventDefault(); amount = $('#amt').value; show(); };
  show();
}
