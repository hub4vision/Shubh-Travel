// Automatic help chat: answers common questions instantly from the website's own data (rate card, routes, contacts).
// No AI service and no data leaves the browser. Anything it cannot answer goes to WhatsApp / phone.
import { esc, inr, state } from './core.js';

const norm = (s) => ' ' + String(s).toLowerCase().replace(/[^a-z0-9₹\s]/g, ' ').replace(/\s+/g, ' ') + ' ';
const has = (t, words) => words.some((w) => t.includes(' ' + w));

function answer(q) {
  const c = state.config, b = c.business, rc = c.rateCard;
  const t = norm(q);
  const wa = `https://wa.me/${b.whatsapp}?text=${encodeURIComponent('Hello, ' + q)}`;
  const tel = 'tel:' + b.phone.replace(/[^+\d]/g, '');
  const contact = `Call <a href="${tel}">${esc(b.phone)}</a> or <a href="${wa}" target="_blank" rel="noopener">WhatsApp us</a> (24×7).`;
  const route = (rc.popularRoutes || []).find((r) => r.to.toLowerCase().split(/\s*\/\s*/).some((n) => t.includes(' ' + n)));
  const pk = rc.rentalPackages;

  if (route) return { html: `<b>Delhi NCR → ${esc(route.to)}</b> (one way, ~${route.km} km) by Dzire: <b>${inr(route.price)}</b>, including fuel, driver, driver allowance and GST. Tolls, parking and state entry tax are extra at actuals.${route.hill ? ' This is a hill route.' : ''} <a href="#/book?route=${esc(route.key)}">Book Delhi NCR → ${esc(route.to)} →</a>`, chips: ['Round trip fare', 'Night charge', 'How to book'] };
  if (has(t, ['hi', 'hello', 'hey', 'namaste', 'namaskar', 'good morning', 'good evening'])) return { html: `Namaste! 🙏 I'm the ${esc(b.name)} assistant. Ask me about fares, hourly rental, outstation routes, booking, payment or live tracking.`, chips: ['Fares', 'Hourly rental', 'Popular routes', 'How to book'] };
  if (has(t, ['hour', 'hourly', 'rental', 'rent', 'package', 'ghante', 'ghanta', 'disposal', 'full day', 'half day'])) return { html: `Car + driver by the hour, within Delhi NCR (prices include GST):<br>${pk.map((p) => `• <b>${p.hours} hrs / ${p.km} km</b> – ${inr(p.price)}`).join('<br>')}<br>Beyond the package: ${inr(rc.rentalExtraKm)}/km and ${inr(rc.rentalExtraHour)} per extra hour (first ${rc.rentalGraceMin} min free). Night allowance ${inr(rc.rentalNightAllowance)} if the rental runs into ${rc.nightStartHour}:00–0${rc.nightEndHour}:00. <a href="#/book">Book a rental →</a>`, chips: ['Night charge', 'Payment', 'Corporate account'] };
  if (has(t, ['round trip', 'roundtrip', 'return', 'outstation', 'multi day', 'days', 'tour'])) return { html: `Outstation: <b>${inr(rc.outstationPerKm)}/km</b> (GST included) + driver allowance ${inr(rc.driverAllowancePerDay)} per day. Round trips bill at least ${rc.outstationMinKm} km per day. One way: driver allowance per ${rc.drivingHoursPerDay} h of driving. Example: Delhi → Agra and back in a day (~460 km) ≈ ${inr(460 * rc.outstationPerKm + rc.driverAllowancePerDay)} + tolls. <a href="#/book">Get the exact fare →</a>`, chips: ['Popular routes', 'Tolls', 'Night charge'] };
  if (has(t, ['route', 'routes', 'popular', 'destination', 'trip to', 'agra', 'jaipur'])) return { html: `One-way Dzire prices from Delhi NCR (GST included, tolls extra):<br>${(rc.popularRoutes || []).map((r) => `• <a href="#/book?route=${esc(r.key)}">${esc(r.to)}</a> – ${inr(r.price)}`).join('<br>')}`, chips: ['Round trip fare', 'Hourly rental'] };
  if (has(t, ['airport', 'igi', 'terminal', 't3', 't1', 't2', 'flight', 'station', 'railway'])) return { html: `Airport and station rides use the normal city fare (from ${inr(rc.minFare)}) plus ${inr(rc.airportCharge)} airport entry/parking. Free waiting ${rc.waitingFreeMin} min, then ${inr(rc.waitingPerMin)}/min. Book at least 30 minutes ahead. <a href="#/book">Check the fare →</a>`, chips: ['Night charge', 'Luggage', 'How to book'] };
  if (has(t, ['night', 'midnight', 'late', 'raat'])) return { html: `Pickups between ${rc.nightStartHour}:00 and 0${rc.nightEndHour}:00 have a flat night charge of <b>${inr(rc.nightCharge)}</b>. Hourly rentals running into the night add a driver night allowance of ${inr(rc.rentalNightAllowance)}.`, chips: ['Fares', 'Safety'] };
  if (has(t, ['wait', 'waiting', 'late driver', 'delay'])) return { html: `The first ${rc.waitingFreeMin} minutes of waiting are free, then ${inr(rc.waitingPerMin)} per minute (${inr(rc.waitingPerMin * 60)}/hour).`, chips: ['Fares'] };
  if (has(t, ['toll', 'parking', 'state tax', 'permit', 'entry tax'])) return { html: 'Tolls (FASTag), parking and interstate permit / state entry tax are not in the fare; they are paid at actuals. Airport entry is added automatically for airport trips.', chips: ["What's included", 'Fares'] };
  if (has(t, ['include', 'included', 'inclusive', 'hidden'])) return { html: `<b>Included:</b> AC Dzire, police-verified driver, fuel, driver allowance, ${rc.gstPct}% GST, live tracking and GST invoice.<br><b>Extra at actuals:</b> tolls, parking, state entry tax, waiting after ${rc.waitingFreeMin} min, night charge ${inr(rc.nightCharge)}.`, chips: ['Fares', 'Tolls'] };
  if (has(t, ['gst', 'invoice', 'bill', 'receipt', 'tax'])) return { html: `All prices include ${rc.gstPct}% GST. Every paid trip gets a GST tax invoice you can download from <a href="#/my">My Bookings</a> – useful for office reimbursement. Companies get invoices in their own name and GSTIN.`, chips: ['Corporate account', 'Payment'] };
  if (has(t, ['pay', 'payment', 'upi', 'paytm', 'phonepe', 'gpay', 'google pay', 'qr', 'utr', 'cash', 'card'])) return { html: 'Pay by UPI: after OTP verification you see a QR code (or tap "Open UPI app"), pay, then enter the 12-digit UTR. We confirm the payment and your GST invoice is issued. Companies with an account pay monthly instead.', chips: ['How to book', 'Cancel / refund'] };
  if (has(t, ['cancel', 'refund', 'reschedule', 'change date', 'change time'])) return { html: `You can cancel from <a href="#/my">My Bookings</a> any time before the trip starts. If you have already paid, our team processes the refund – ${contact} To change the date or time, cancel and book again, or message us.`, chips: ['Contact'] };
  if (has(t, ['track', 'tracking', 'gps', 'live', 'location', 'where is', 'link'])) return { html: `Every cab has GPS. ${c.liveLeadMin || 20} minutes before pickup we send a live tracking link to you (and your company travel desk), so family can follow the trip. It stops working when the trip ends. You can also track from <a href="#/my">My Bookings</a>.`, chips: ['Safety', 'How to book'] };
  if (has(t, ['corporate', 'company', 'office', 'business', 'b2b', 'employee', 'monthly', 'contract'])) return { html: `Company accounts: a travel-desk login, employees book with "Bill to company", GST invoices in your company's name and one monthly statement with credit. <a href="#/company">Corporate details →</a> or ${contact}`, chips: ['Hourly rental', 'GST invoice'] };
  if (has(t, ['luggage', 'bag', 'bags', 'suitcase', 'boot', 'samaan'])) return { html: `A Dzire carries ${c.car.luggage.large} large + ${c.car.luggage.small} small bags free. Up to 2 more bags go on a roof carrier at ${inr(rc.extraLuggagePerBag)} each.`, chips: ['Car details'] };
  if (has(t, ['car', 'dzire', 'vehicle', 'seat', 'seats', 'passenger', 'passengers', 'gaadi', 'suv', 'innova', 'ertiga'])) return { html: `We run AC <b>Maruti Suzuki Dzire</b> commercial cabs: ${rc.seats} passengers + driver, ${c.car.luggage.large} large + ${c.car.luggage.small} small bags, GPS, dashcam, music system, CNG/petrol. For bigger groups, ${contact} <a href="#/fleet">See the car →</a>`, chips: ['Luggage', 'Fares'] };
  if (has(t, ['safe', 'safety', 'women', 'woman', 'lady', 'driver', 'verified', 'dashcam', 'sos'])) return { html: 'Safety: police-verified drivers, GPS tracking with a live link for family, front + cabin dashcam, OTP to start the trip, and ID-verified bookings. 24×7 support: ' + contact, chips: ['Live tracking'] };
  if (has(t, ['id', 'aadhaar', 'aadhar', 'pan', 'licence', 'license', 'document', 'passport', 'voter'])) return { html: 'One government photo ID is needed per booking (Aadhaar, PAN, driving licence, voter ID or passport). It is stored encrypted and shown masked.', chips: ['How to book', 'OTP'] };
  if (has(t, ['otp', 'code', 'verify', 'verification'])) return { html: `We send an OTP to your mobile/email to verify the booking. Didn't get it? Wait 30 seconds and tap "Resend", or ${contact}`, chips: ['How to book'] };
  if (has(t, ['login', 'log in', 'account', 'password', 'sign up', 'signup', 'register'])) return { html: 'You can see fares without logging in. To book, create a free account with your mobile and email (<a href="#/login?mode=register">Sign up</a>) or <a href="#/login">log in</a>. Forgot password? Use "Forgot password?" on the login page.', chips: ['How to book'] };
  if (has(t, ['book', 'booking', 'how', 'reserve', 'kaise'])) return { html: '<b>Booking in 5 steps:</b><br>1. Enter pickup, drop and time – see the fare (no login needed)<br>2. Passengers and luggage<br>3. Mobile, email and one photo ID<br>4. Verify OTP<br>5. Pay by UPI → confirmation and GST invoice<br><a href="#/book">Start booking →</a>', chips: ['Payment', 'Fares'] };
  if (has(t, ['fare', 'fares', 'price', 'rate', 'rates', 'cost', 'charge', 'kitna', 'kiraya', 'kiraaya', 'cheap', 'per km', 'km'])) return { html: `All prices include GST.<br>• <b>City:</b> ${inr(rc.baseFare)} for the first ${rc.includedKm} km, then ${inr(rc.perKm)}/km + ${inr(rc.perMinute)}/min, minimum ${inr(rc.minFare)}<br>• <b>Outstation:</b> ${inr(rc.outstationPerKm)}/km + driver allowance ${inr(rc.driverAllowancePerDay)}/day<br>• <b>Hourly:</b> from ${inr(pk[0].price)} for ${pk[0].hours} hrs / ${pk[0].km} km<br>Enter your pickup and drop for the exact fare: <a href="#/book">Fare calculator →</a>`, chips: ['Popular routes', 'Hourly rental', 'Night charge'] };
  if (has(t, ['area', 'serve', 'service', 'city', 'cities', 'noida', 'gurgaon', 'gurugram', 'ghaziabad', 'faridabad', 'delhi', 'ncr'])) return { html: `Pickups anywhere in Delhi NCR – Delhi, Noida, Greater Noida, Gurugram, Ghaziabad and Faridabad. Drops anywhere in Delhi NCR or outstation (Agra, Jaipur, Shimla, Manali and more).`, chips: ['Popular routes', 'Fares'] };
  if (has(t, ['contact', 'phone', 'call', 'number', 'whatsapp', 'email', 'support', 'help', 'human', 'agent', 'talk'])) return { html: `${contact} Email: <a href="mailto:${esc(b.email)}">${esc(b.email)}</a>.`, chips: [] };
  if (has(t, ['thank', 'thanks', 'ok', 'okay', 'great', 'dhanyavad', 'shukriya'])) return { html: 'Happy to help! Have a safe ride. 🚖', chips: ['How to book'] };
  return { html: `Sorry, I can only answer common questions automatically. ${contact}`, chips: ['Fares', 'Hourly rental', 'How to book', 'Contact'] };
}

export function initChat() {
  const b = state.config.business;
  const root = document.createElement('div');
  root.className = 'chat';
  root.innerHTML = `<button type="button" class="chat-open" aria-label="Open help chat" aria-expanded="false">💬<span>Ask us</span></button>
    <section class="chat-panel" hidden aria-label="Help chat">
      <header><div><b>${esc(b.name)} assistant</b><span>Automatic replies · instant</span></div><button type="button" class="chat-x" aria-label="Close chat">✕</button></header>
      <div class="chat-log" role="log" aria-live="polite"></div>
      <div class="chat-chips"></div>
      <form class="chat-form"><input maxlength="200" placeholder="Type your question…" aria-label="Your question" autocomplete="off"><button class="btn btn-sm" aria-label="Send">Send</button></form>
    </section>`;
  document.body.appendChild(root);
  const panel = root.querySelector('.chat-panel'), log = root.querySelector('.chat-log'), chips = root.querySelector('.chat-chips'), input = root.querySelector('input'), openBtn = root.querySelector('.chat-open');
  const add = (html, who) => { const d = document.createElement('div'); d.className = 'msg ' + who; d.innerHTML = html; log.appendChild(d); log.scrollTop = log.scrollHeight; };
  const setChips = (list) => { chips.innerHTML = list.map((x) => `<button type="button">${esc(x)}</button>`).join(''); };
  const ask = (q) => {
    q = q.trim(); if (!q) return;
    add(esc(q), 'me');
    const a = answer(q);
    setTimeout(() => { add(a.html, 'bot'); setChips(a.chips); }, 250);
  };
  const toggle = (open) => {
    panel.hidden = !open; openBtn.setAttribute('aria-expanded', String(open)); root.classList.toggle('open', open);
    if (open && !log.children.length) { const a = answer('hello'); add(a.html, 'bot'); setChips(a.chips); }
    if (open) input.focus();
  };
  openBtn.onclick = () => toggle(panel.hidden);
  root.querySelector('.chat-x').onclick = () => toggle(false);
  chips.onclick = (e) => { const x = e.target.closest('button'); if (x) ask(x.textContent); };
  root.querySelector('form').onsubmit = (e) => { e.preventDefault(); ask(input.value); input.value = ''; };
  log.onclick = (e) => { if (e.target.closest('a[href^="#/"]')) toggle(false); };
}

export { answer as chatAnswer };
