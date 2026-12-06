// Legal pages: Terms, Privacy and Refund/Cancellation. Content is generated from the business config
// so names/GSTIN/contact stay in sync. Plain, specific and India-appropriate; also required for Razorpay approval.
import { esc, state } from './core.js';

const UPDATED = '6 December 2026';

function page(title, intro, sections) {
  const b = state.config.business;
  const body = sections.map(([h, paras]) => `<h2 class="mt2 mb">${esc(h)}</h2>${paras.map((p) => `<p class="mb">${p}</p>`).join('')}`).join('');
  return `<div class="wrap" style="max-width:820px">
    <h1 class="sec-title">${esc(title)}</h1>
    <p class="small muted">${esc(b.legalName || b.name)} (brand: ${esc(b.name)})${b.gstin ? ` · GSTIN ${esc(b.gstin)}` : ''} · Last updated ${esc(UPDATED)}</p>
    <div class="card mt">${intro}${body}
      <h2 class="mt2 mb">Contact</h2>
      <p class="mb">${esc(b.legalName || b.name)}, ${esc(b.address)}.<br>
        Phone: <a href="tel:${esc((b.officePhone || b.phone).replace(/[^+\d]/g, ''))}">${esc(b.officePhone || b.phone)}</a> ·
        Email: <a href="mailto:${esc(b.email)}">${esc(b.email)}</a> ·
        <a href="#/contact">Contact form</a></p>
    </div></div>`;
}

export function renderTerms(main) {
  const b = state.config.business;
  main.innerHTML = page('Terms of Service',
    `<p class="mb">These terms govern your use of ${esc(b.name)} (operated by ${esc(b.legalName || 'Shubh Collection')}) for booking GPS-tracked cabs and car rentals in Delhi NCR. By booking, you agree to these terms.</p>`,
    [
      ['Booking & eligibility', ['You must be 18 or older to book. You provide accurate pickup, drop, date/time, passenger and identity details. The lead passenger must be an adult (18+). A valid government ID is required and is stored encrypted.']],
      ['Fares & payment', [`All fares shown include 5% GST. Fares are computed from road distance and drive time, plus any applicable night charge (₹250, 22:00–06:00), driver allowance, airport entry, stop charges and extra-luggage fees as listed on the Fares page. Tolls, parking and state entry taxes are charged at actuals for outstation trips. Payment is by UPI or online payment gateway; a GST tax invoice is issued on confirmation.`]],
      ['Cancellations & refunds', ['Cancellations and refunds are governed by our Refund & Cancellation Policy. In short: cancelling a paid booking retains a flat ₹49 fee and refunds the balance to your original payment method.']],
      ['Driver & vehicle', ['Trips are operated with a commercial Maruti Suzuki Dzire and a police-verified driver. We use GPS tracking and in-cab dashcams for safety. The driver may refuse unlawful, unsafe or over-capacity requests (a Dzire seats 4 passengers including children).']],
      ['Your conduct', ['You agree not to carry prohibited or illegal goods, exceed seating capacity, or endanger the driver or vehicle. Smoking and alcohol consumption in the vehicle are not permitted. You are responsible for any damage caused beyond normal use.']],
      ['Liability', [`We provide transport services with reasonable care. To the extent permitted by law, our liability for any claim is limited to the amount paid for the affected booking. We are not liable for delays caused by traffic, weather, road closures or events beyond our control.`]],
      ['Changes & governing law', ['We may update these terms; the current version is always on this page. These terms are governed by the laws of India, with jurisdiction in the courts of Gautam Buddha Nagar, Uttar Pradesh.']],
    ]);
}

export function renderPrivacy(main) {
  const b = state.config.business;
  main.innerHTML = page('Privacy Policy',
    `<p class="mb">This policy explains what personal data ${esc(b.name)} collects, why, and how it is protected. We collect only what we need to provide and improve your cab bookings.</p>`,
    [
      ['What we collect', ['Booking details (pickup, drop, date/time, passengers, luggage), your name, mobile number, email and a government ID for verification, and payment references. For live tracking we process the cab’s GPS location during your trip.']],
      ['How it is protected', ['Your mobile, email, ID number and other personal fields are stored encrypted (AES-256-GCM). Passwords are stored only as salted hashes, never in plain text. ID documents are encrypted at rest and decrypted only for authorised office staff when needed.']],
      ['Website analytics', ['We run our own privacy-respecting visitor analytics (no Google Analytics or third-party ad trackers). This records page views, device/browser type, approximate location, referrer and IP address to understand site usage and prevent abuse. Analytics data is retained for up to 180 days and is not sold.']],
      ['Help chat (AI)', [`Our on-site help chat can answer common questions from site data. When the AI assistant is enabled, your chat messages are processed by our AI provider (Anthropic) to generate a reply; do not share passwords, full card numbers or sensitive personal data in chat. Messages are used only to answer you, not to train third-party models.`]],
      ['Sharing', ['We share your booking contact and the live-tracking link only with the assigned driver and, for company bookings, your company travel desk. We do not sell your personal data. We may disclose data if required by law.']],
      ['Payments', ['Online payments are processed by our payment gateway (e.g. Razorpay) and UPI apps. We do not store your full card or UPI credentials; we keep only a payment reference for your invoice.']],
      ['Your choices', ['You can view your bookings and invoices in your account, and request correction or deletion of your personal data by contacting us. Some data is retained as required for tax and legal compliance (e.g. GST invoices).']],
      ['Cookies', ['We use only essential cookies/local storage to keep you signed in and remember your booking draft. We do not use advertising cookies.']],
    ]);
}

export function renderRefund(main) {
  main.innerHTML = page('Refund & Cancellation Policy',
    `<p class="mb">This policy explains how cancellations and refunds work for Shubh-Travel bookings.</p>`,
    [
      ['Cancelling a booking', ['You can cancel from “My Bookings” any time before the trip starts. A booking that has not been paid can be cancelled free of charge.']],
      ['Cancellation fee', ['For a booking that has already been paid, a flat cancellation fee of ₹49 is retained and the remaining amount is refunded. (If the amount paid is ₹49 or less, no refund is due.)']],
      ['How refunds are made', ['Refunds are issued to your original payment method. For online (gateway) payments the refund is initiated automatically; for direct UPI-QR payments our team processes it to your source account. A refund typically reflects in 5–7 working days, depending on your bank.']],
      ['Refund note', ['When a paid booking is cancelled, a refund note is generated with the amount, fee and reference. It is shown on your booking page, is downloadable, and is emailed to you.']],
      ['No-shows & changes', ['To change the date or time, cancel and book again. If the driver cannot reach the pickup because of incorrect details or a no-show, the trip may be treated as started; contact us and we will help fairly.']],
      ['Disputes', ['If you believe a charge or refund is incorrect, contact us within 7 days with your booking ID and we will review it promptly.']],
    ]);
}
