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
  // Public address used in links sent by SMS/WhatsApp (Render sets RENDER_EXTERNAL_URL automatically)
  publicUrl: (env.PUBLIC_URL || env.RENDER_EXTERNAL_URL || '').replace(/\/$/, ''),
  // Live tracking share link: active from this many minutes before pickup until the trip ends
  liveLeadMin: Number(env.LIVE_LINK_LEAD_MIN || 20),
  // Owner's mobile/email that also receive every live tracking link (defaults: business phone/email)
  ownerAlertPhone: env.OWNER_ALERT_PHONE || '',
  ownerAlertEmail: env.OWNER_ALERT_EMAIL || '',
  // WhatsApp Cloud API directly from Meta (recommended: no reseller fee). Needs approved templates:
  //  live link (utility, 4 body variables: booking ID, cab, pickup time, link) and OTP (authentication, copy-code button).
  whatsappMeta: {
    token: env.WHATSAPP_TOKEN || '',
    phoneId: env.WHATSAPP_PHONE_ID || '',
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
    tagline: 'Safe, GPS-tracked cabs across Delhi NCR',
    phone: env.BUSINESS_PHONE || '+91-9599054417',
    whatsapp: env.BUSINESS_WHATSAPP || '919599054417',
    email: env.BUSINESS_EMAIL || 'bookings@shubhtravel.example',
    address: env.BUSINESS_ADDRESS || 'New Delhi, Delhi NCR, India',
    gstin: env.BUSINESS_GSTIN || '07XXXXX0000X1ZX',
    upiName: env.UPI_NAME || 'Shubh-Travel',
    // UPI accounts customers can pay into (first = shown first). The customer can switch on the payment screen.
    upiAccounts: [
      { key: 'shubh', upiId: env.UPI_ID || 'shubhcollection@axi', label: 'shubhcollection' },
      // Paytm merchant QR: UPI apps reject self-made QRs for merchant IDs, so we show the owner's original QR exactly
      // (static – the customer types the amount).
      { key: 'paytm', upiId: env.UPI_ID_2 || 'paytmqr2810050501011lfpysgv0wte@paytm', label: 'Paytm', staticQr: env.UPI_STATIC_QR_2 || 'upi://pay?pa=paytmqr2810050501011lfpysgv0wte@paytm&pn=Paytm%20Merchant&paytmqr=2810050501011LFPYSGV0WTE' },
    ].filter((a) => a.upiId),
    serviceArea: 'Delhi NCR',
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
    from: env.SMTP_FROM || 'Shubh-Travel <no-reply@shubhtravel.example>',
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
      nightSurchargePct: 25,  // 22:00 – 06:00 pickups
      nightStartHour: 22,
      nightEndHour: 6,
      driverAllowancePerDay: 300, // outstation only
      airportCharge: 150,     // parking/entry when pickup or drop is an airport
      waitingFreeMin: 15,
      waitingPerMin: 2,
      extraLuggagePerBag: 50, // beyond included luggage allowance
      roundTripFactor: 2,
      gstPct: 5,              // GST on passenger transport by cab (no ITC)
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
