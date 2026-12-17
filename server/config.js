const fs = require('fs');
const path = require('path');

// Minimal .env loader (no dependency)
const envFile = path.join(__dirname, '..', '.env');
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}
const env = process.env;

module.exports = {
  port: Number(env.PORT || 3000),
  devMode: env.NODE_ENV !== 'production',
  // In dev mode the OTP is returned in the API response and printed to the console
  // so the flow can be tested without an SMS/email provider.
  showOtp: env.SHOW_OTP ? env.SHOW_OTP === '1' : env.NODE_ENV !== 'production',
  adminPassword: env.ADMIN_PASSWORD || 'admin123',
  secretKey: env.SECRET_KEY || 'change-this-secret-key-in-production',
  gpsDeviceKey: env.GPS_DEVICE_KEY || 'gps-demo-key',
  osrmUrl: env.OSRM_URL || 'https://router.project-osrm.org',
  nominatimUrl: env.NOMINATIM_URL || 'https://nominatim.openstreetmap.org',
  // Public address used in links sent by SMS/WhatsApp, sitemap and SEO pages. On Render it is the own domain.
  publicUrl: (env.PUBLIC_URL || (env.RENDER ? 'https://www.shubh-travel.com' : env.RENDER_EXTERNAL_URL) || '').replace(/\/$/, ''),
  // Old host names whose pages are sent (301) to publicUrl; /api and /gps keep working there for devices and tools
  redirectHosts: (env.REDIRECT_HOSTS ?? (env.RENDER ? 'shubh-travel.onrender.com' : '')).split(',').map((h) => h.trim()).filter(Boolean),
  // Live tracking share link: active from this many minutes before pickup until the trip ends
  liveLeadMin: Number(env.LIVE_LINK_LEAD_MIN || 20),
  // Owner's mobile/email that also receive every live tracking link (defaults: business phone/email)
  // Under-construction gate: public sees a "launching soon" page until SMS/email/payments are fully live.
  // Beta launch: the site is LIVE (a site-wide beta banner is shown instead of the under-construction gate).
  // Default OFF now; re-enable the under-construction page any time with MAINTENANCE=1.
  maintenance: env.MAINTENANCE === '1',
  // Phase 1 scope: accept bookings within Delhi NCR only (pickup, drop and stops). Outstation is out of scope for now.
  ncrOnly: env.NCR_ONLY ? env.NCR_ONLY === '1' : true,
  previewKey: env.PREVIEW_KEY || 'shubh-live',   // owner bypass: https://www.shubh-travel.com/?preview=shubh-live
  ownerAlertPhone: env.OWNER_ALERT_PHONE || '',
  ownerAlertEmail: env.OWNER_ALERT_EMAIL || 'contact.shubhtravel@gmail.com',
  // WhatsApp Cloud API directly from Meta (recommended: no reseller fee). Needs approved templates:
  //  live link (utility, 4 body variables: booking ID, cab, pickup time, link) and OTP (authentication, copy-code button).
  whatsappMeta: {
    token: env.WHATSAPP_TOKEN || '',
    phoneId: env.WHATSAPP_PHONE_ID || '',
    verifyToken: env.WHATSAPP_VERIFY_TOKEN || '',   // webhook GET verification (you choose this value, set the same in Meta)
    appSecret: env.WHATSAPP_APP_SECRET || '',       // Meta app secret, to verify X-Hub-Signature-256 on incoming webhooks
    apiVersion: env.WHATSAPP_API_VERSION || 'v21.0',
    graphUrl: (env.WHATSAPP_GRAPH_URL || 'https://graph.facebook.com').replace(/\/$/, ''),
    lang: env.WHATSAPP_TEMPLATE_LANG || 'en',
    templates: { live: env.WHATSAPP_TEMPLATE_LIVE || 'live_tracking_link', otp: env.WHATSAPP_TEMPLATE_OTP || 'booking_otp' },
  },
  whatsappApi: { // Generic WhatsApp Business API gateway (Meta Cloud API / Gupshup / Interakt / AiSensy …). {phone} and {message} are replaced.
    url: env.WHATSAPP_API_URL || '',
    method: env.WHATSAPP_API_METHOD || 'POST',
    headers: env.WHATSAPP_API_HEADERS ? JSON.parse(env.WHATSAPP_API_HEADERS) : {},
  },

  business: {
    name: 'Shubh-Travel',
    legalName: env.BUSINESS_LEGAL_NAME || 'Shubh Collection',   // registered business (proprietorship) on invoices
    tagline: 'Safe, GPS-tracked cabs across Delhi NCR',
    phone: env.BUSINESS_PHONE || '+91-9599054417',
    whatsapp: env.BUSINESS_WHATSAPP || '919599054417',   // "WhatsApp us" contact shown across the site
    officePhone: env.OFFICE_PHONE || '+91 120 3679127',   // office landline (Get in touch / account); bookings still use `phone`
    email: env.BUSINESS_EMAIL || 'contact.shubhtravel@gmail.com',
    address: env.BUSINESS_ADDRESS || 'Tower B, 5th Avenue, Near City Plaza, Gaur City, Sector-4, Greater Noida West, Gautam Buddha Nagar, Uttar Pradesh – 201306',
    gstin: env.BUSINESS_GSTIN || '09DHZPS2415A1Z2',
    upiName: env.UPI_NAME || 'Shubh-Travel',
    // UPI accounts customers can pay into (first = shown first). The customer can switch on the payment screen.
    upiAccounts: [
      // PhonePe merchant QR (SHUBH COLLECTION): like Paytm, UPI apps reject self-made QRs for merchant IDs,
      // so we re-render the owner's exact QR string (static – the customer types the amount). Shown first (verified).
      { key: 'phonepe', upiId: env.UPI_ID_3 || 'shubhcollection@ybl', label: 'PhonePe', staticQr: env.UPI_STATIC_QR_3 || 'upi://pay?pa=shubhcollection@ybl&pn=SHUBH%20COLLECTION&mc=0000&mode=02&purpose=00&x_meta=UQ1w0g8TvvyKXL4A24jnoA' },
      // 'shubhcollection@axi' was unverified and did NOT resolve in UPI apps ("Unable to scan QR", 4 Dec 2026), so it's
      // removed from the live list. Set a *correct* Axis handle in Render env UPI_ID to bring this account back.
      { key: 'shubh', upiId: env.UPI_ID || '', label: 'shubhcollection' },
      // Paytm merchant QR: UPI apps reject self-made QRs for merchant IDs, so we show the owner's original QR exactly
      // (static – the customer types the amount).
      { key: 'paytm', upiId: env.UPI_ID_2 || 'paytmqr2810050501011lfpysgv0wte@paytm', label: 'Paytm', staticQr: env.UPI_STATIC_QR_2 || 'upi://pay?pa=paytmqr2810050501011lfpysgv0wte@paytm&pn=Paytm%20Merchant&paytmqr=2810050501011LFPYSGV0WTE' },
    ].filter((a) => a.upiId),
    serviceArea: 'Delhi NCR',
    // Flat cancellation fee kept when a paid booking is cancelled; the rest is refunded to the source.
    // (Market norm varies — many NCR cab firms keep a small flat fee; adjust via env CANCELLATION_FEE.)
    cancellationFee: Number(env.CANCELLATION_FEE || 49),
    // Default driver's share of the fare (%), used to suggest a payout when a cab is assigned.
    // Set a per-vehicle rate on the Fleet page to override; the owner can also edit any trip's payout.
    driverPayoutPct: Math.min(100, Math.max(0, Number(env.DRIVER_PAYOUT_PCT || 70))),
    // Payment-gateway fee (%) deducted on online/gateway payments (Razorpay ≈ 2%), used by the profit ledger.
    // Cash and direct UPI-QR payments have no gateway fee. GST on the fee (ITC-claimable) is not modelled.
    gatewayFeePct: Math.max(0, Number(env.GATEWAY_FEE_PCT || 2)),
  },

  // Razorpay payment gateway. When keyId + keySecret are set, the booking payment step offers Razorpay Checkout
  // (UPI/cards/netbanking/wallets) and confirms the booking automatically on success (client callback + webhook),
  // so the customer never types a UTR. With the keys unset, the UPI-QR + UTR flow is used (unchanged).
  razorpay: {
    keyId: env.RAZORPAY_KEY_ID || '',
    keySecret: env.RAZORPAY_KEY_SECRET || '',
    webhookSecret: env.RAZORPAY_WEBHOOK_SECRET || '',
    apiUrl: env.RAZORPAY_API_URL || 'https://api.razorpay.com', // override in tests to a mock server
  },

  sms: { // Generic HTTP SMS gateway (MSG91 / Fast2SMS / Twilio etc.). {phone} and {message} are replaced.
    url: env.SMS_API_URL || '',
    method: env.SMS_API_METHOD || 'GET',
    headers: env.SMS_API_HEADERS ? JSON.parse(env.SMS_API_HEADERS) : {},
  },
  smtp: {
    host: env.SMTP_HOST || '',
    port: Number(env.SMTP_PORT || 587),
    user: env.SMTP_USER || '',
    pass: env.SMTP_PASS || '',
    from: env.SMTP_FROM || 'Shubh-Travel <contact.shubhtravel@gmail.com>',
  },

  // Rate card. All amounts in INR. Edit here (or via env) to change pricing.
  rateCard: {
    dzire: {
      name: 'Maruti Suzuki Dzire',
      baseFare: 100,          // flag-down, includes first 2 km
      includedKm: 2,
      perKm: 13,              // city rate per km after included km
      outstationPerKm: 11,    // per km when trip distance > outstationThresholdKm
      outstationThresholdKm: 80,
      outstationMinKm: 250,   // minimum billable km per day for outstation round trips
      perMinute: 1.5,         // ride-time charge
      minFare: 350,
      nightCharge: 250,       // flat, for 22:00 – 06:00 pickups (city and outstation)
      nightStartHour: 22,
      nightEndHour: 6,
      driverAllowancePerDay: 300, // outstation only; one-way trips pay it per started `drivingHoursPerDay` of drive time
      drivingHoursPerDay: 12,
      airportCharge: 150,     // parking/entry when pickup or drop is an airport
      waitingFreeMin: 15,
      waitingPerMin: 2,
      extraLuggagePerBag: 50, // beyond included luggage allowance
      roundTripFactor: 2,
      gstPct: 5,              // GST on passenger transport by cab (no ITC)
      pricesIncludeGst: true, // every rate and package price below already includes the 5% GST
      // One-way fixed prices from Delhi NCR (incl. GST, tolls extra). Applied when the drop is within radiusKm of the
      // destination and the routed distance is at most routeKmTolerancePct longer than `km` (else the per-km fare applies).
      popularRoutes: [
        { key: 'agra', to: 'Agra', lat: 27.1767, lng: 78.0081, km: 230, price: 2899 },
        { key: 'mathura', to: 'Mathura / Vrindavan', lat: 27.5300, lng: 77.6600, km: 165, price: 2299 },
        { key: 'jaipur', to: 'Jaipur', lat: 26.9124, lng: 75.7873, km: 280, price: 3399 },
        { key: 'chandigarh', to: 'Chandigarh', lat: 30.7333, lng: 76.7794, km: 250, price: 3099 },
        { key: 'haridwar', to: 'Haridwar', lat: 29.9457, lng: 78.1642, km: 220, price: 2899 },
        { key: 'rishikesh', to: 'Rishikesh', lat: 30.0869, lng: 78.2676, km: 245, price: 3099 },
        { key: 'dehradun', to: 'Dehradun', lat: 30.3165, lng: 78.0322, km: 255, price: 3199 },
        { key: 'nainital', to: 'Nainital', lat: 29.3803, lng: 79.4636, km: 310, price: 4299, hill: true },
        { key: 'shimla', to: 'Shimla', lat: 31.1048, lng: 77.1734, km: 350, price: 4199, hill: true },
        { key: 'manali', to: 'Manali', lat: 32.2432, lng: 77.1892, km: 540, price: 6999, hill: true },
      ],
      // Airport transfers (Delhi IGI): fixed price by road distance band, GST and airport entry/parking included.
      airport: {
        terminals: [
          { key: 'T3', name: 'IGI Airport Terminal 3', note: 'International + some domestic flights', lat: 28.5557, lng: 77.0844 },
          { key: 'T2', name: 'IGI Airport Terminal 2', note: 'Domestic', lat: 28.5546, lng: 77.0882 },
          { key: 'T1', name: 'IGI Airport Terminal 1', note: 'Domestic', lat: 28.5653, lng: 77.1197 },
        ],
        slabs: [{ upToKm: 15, price: 649 }, { upToKm: 30, price: 849 }, { upToKm: 45, price: 1149 }, { upToKm: 60, price: 1449 }],
        extraPerKm: 14,          // beyond the last slab
        freeWaitPickupMin: 45,   // free waiting when we pick up from the airport (after the scheduled time / landing)
      },
      maxStops: 3,             // stops between pickup and the final drop (one way / round trip)
      stopCharge: 100,         // per stop, incl. GST; includes stopFreeWaitMin of waiting
      stopFreeWaitMin: 10,
      routeRadiusKm: 20,
      routeKmTolerancePct: 15,
      seats: 4,
      luggage: { large: 2, small: 2 },
      // Car + driver on rent by time (local, within Delhi NCR). Extra km / extra hours are billed after the trip.
      rentalPackages: [
        // Priced upper-middle of the Delhi NCR market (Nov 2026: 4h ₹700–1,200, 8h ₹1,400–2,800, 12h ₹2,100–3,200)
        { key: '2h20', label: '2 hours / 20 km', hours: 2, km: 20, price: 699 },
        { key: '4h40', label: '4 hours / 40 km', hours: 4, km: 40, price: 1299 },
        { key: '8h80', label: '8 hours / 80 km', hours: 8, km: 80, price: 2199 },
        { key: '12h120', label: '12 hours / 120 km', hours: 12, km: 120, price: 2999 },
      ],
      rentalExtraKm: 14,          // per km beyond the package km
      rentalExtraHour: 175,       // per started hour beyond the package hours (15 min grace)
      rentalGraceMin: 15,
      rentalNightAllowance: 300,  // driver night allowance if any part of the rental falls in 22:00–06:00
    },
  },
};

// Main UPI ID (first account) – used where one ID is shown, e.g. company statements
module.exports.business.upiId = module.exports.business.upiAccounts[0]?.upiId || '';
