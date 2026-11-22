# Shubh-Travel – Dzire cab booking for Delhi NCR

A website that also installs as a phone app (PWA) on Android, iPhone and desktop browsers. One Node.js server, no build step.

## Features
| Requirement | How it works |
|---|---|
| Car details | `#/fleet` page for the Maruti Dzire: seats, luggage, features, rates |
| Delhi NCR first | Pickup must be inside the NCR area; drop can be outstation (Agra, Jaipur, …) |
| Auto fare from source → destination | Real road distance & time from OSRM (OpenStreetMap). If OSRM is down, straight-line distance × 1.35 is used instead. Rules are in `server/config.js` → `rateCard` |
| Passenger & luggage record | Name, age and gender for each passenger (max 4); large/medium/small bags, weight and a description are stored with the booking |
| Mandatory contact + ID | Mobile, email, and one ID (Aadhaar / PAN / DL / Voter ID / Passport) are required. ID numbers are AES-256 encrypted in the DB and masked on screen |
| ID validation (optional) | Format/checksum checks: Aadhaar Verhoeff, PAN, DL state/year, EPIC, passport. A bad format shows a warning but does not block the booking. You can upload an ID document, and the owner can mark the ID as verified |
| Booking OTP | 6-digit OTP sent to mobile and email. It expires in 5 min, allows 5 attempts, has a 30 s resend cooldown and a cap of 6 sends |
| UPI payment | UPI QR code and an "open UPI app" deep link with the exact amount. The customer enters the UTR and the owner verifies it. The owner can also mark a booking paid (cash or phone booking) |
| Invoice | Issued automatically when payment is confirmed (`SHT/2026-27/00001`). GST tax invoice with CGST+SGST or IGST and SAC 996412; print/Save as PDF |
| GPS tracking | The car's GPS posts its position to the server. Customers see live position, ETA, planned route and the path driven. The owner can track any car by number, with history and replay |
| Customer accounts | Customers sign up with name, mobile, email and a password (verified by OTP), and must log in to book. **My Bookings**, itineraries, invoices and live tracking are visible only to the logged-in account holder or the office. Includes forgot-password by OTP and change password |
| Hourly rental (B2C) | **Book your Car on rent**: car + driver packages of 2 h/20 km (₹699), 4 h/40 km (₹1,299), 8 h/80 km (₹2,199) and 12 h/120 km (₹2,999), plus GST. No drop point is needed. Extra km ₹14/km and extra time ₹175 per started hour (15 min grace) are calculated at trip end from the km/hours the office enters, or from the car's GPS distance and the trip time. Extras are paid by UPI, or billed to the company, with a supplementary GST invoice. A ₹300 driver night allowance applies if the rental runs into 22:00–06:00. Prices are in `server/config.js` → `rentalPackages` |
| Corporate portal (B2B) | The owner creates company accounts (name, GSTIN, address, credit limit) and a travel-desk admin under **Owner → Companies (B2B)**. The travel desk adds employees by mobile number at `#/company`. Employees sign up with that mobile and choose **Bill to company** when booking: no UPI, the booking is confirmed after OTP, and a GST invoice is issued in the company's name with its GSTIN. The monthly statement lists every trip and rental-extras invoice, and the owner marks it paid (NEFT/UPI reference). Bookings are blocked once the unpaid balance reaches the credit limit. The owner can also make phone bookings billed to a company |
| Live tracking share link | Every ride gets its own private link (`/#/live/<token>`, no login needed). It is sent automatically by SMS, WhatsApp and email to the customer, to the company travel desk for company bookings, and to the owner **20 minutes before pickup**, or straight away if the cab is assigned or the trip starts later than that. The link shows the cab on the map with ETA only from 20 minutes before pickup until the trip is completed or cancelled, and is then inactive. The next ride gets a new link. Customers can copy it or share it on WhatsApp/SMS from the booking page, and the office can resend it. It shows no customer name, mobile or ID. Settings: `LIVE_LINK_LEAD_MIN`, `OWNER_ALERT_PHONE`, `WHATSAPP_API_URL` |
| WhatsApp messages | **Free mode, with no account:** the owner dashboard lists the rides whose live link is due, 20 min before pickup. A one-tap **WhatsApp** button opens the owner's own WhatsApp with the customer's or travel desk's number and the message filled in, and the owner presses Send. **Automatic mode:** set `WHATSAPP_TOKEN` and `WHATSAPP_PHONE_ID`. Meta WhatsApp Cloud API, used directly with no reseller fee, costs about ₹0.115 per message. OTPs (authentication template) and live links (utility template) then go by WhatsApp, and SMS is sent only if WhatsApp fails |
| Car features | Dashcam (front + cabin recording) and a company-fitted music system (Bluetooth / USB / FM) are listed on the car page and the home page |
| Book on call | Call/WhatsApp buttons everywhere; **+ Phone booking** in the owner dashboard (the customer reads the OTP out over the phone) |

## Run locally
```
npm install
npm start            # http://localhost:3000
npm test             # fare + ID validation unit tests
```
Owner dashboard: `#/admin`, username `owner`. The first login uses `ADMIN_PASSWORD` (dev default `admin123`), which is then stored only as a scrypt hash in the database. Change it under **Staff & security**. To recover a forgotten owner password, set a new `ADMIN_PASSWORD` on the server. Under **Staff & security** the owner can add staff logins, turn on 2-step login (authenticator app) and see the activity log.
In dev mode the OTP is shown on screen and printed in the server console because no SMS gateway is configured yet.

### Simulate the car moving
1. Make a booking, confirm payment in `#/admin`, assign `DL1CAB1234`, then click **Start trip**.
2. `npm run simulate -- <BOOKING_ID>` drives the demo Dzire along that booking's route (device `dzire01` locally; on a production server add `--device <GPS device ID> --url https://<domain>`).
3. Open the booking page or **Owner → Track by car number** to watch it.

## Connect the real GPS
Set the car's **GPS device ID** in Owner → Fleet & GPS (at least 12 characters: the tracker IMEI or click **Generate**). The ID is what lets a device post positions, so keep it private. Then use one of these:
- **GPS tracker or Traccar server:** forward positions (OsmAnd protocol) to `https://<domain>/gps/osmand?id=<deviceId>&lat=&lon=&timestamp=&speed=&bearing=`.
- **Driver's phone:** install the free *Traccar Client* app (Android/iOS), set server URL `https://<domain>/gps/osmand` and identifier = device ID.
- **Vendor API/webhook:** `POST /api/gps/ping`, header `X-Device-Key: <GPS_DEVICE_KEY>`, body `{deviceId, lat, lng, speed, heading, ts}` (a single object or an array).

## Deploy the demo on Render (free)
1. Create an empty **private** repo on github.com (no README), then push to it:
   `git remote add origin https://github.com/<you>/shubh-travel.git` and `git push -u origin main`
2. On render.com, choose **New > Blueprint**, pick the repo, and click **Apply**. `render.yaml` sets up everything, and you can leave the phone, UPI and GSTIN fields blank for now.
3. Find the generated admin password under Render > shubh-travel > **Environment** > `ADMIN_PASSWORD`.
4. The site runs at `https://shubh-travel-xxxx.onrender.com`. On the free plan it sleeps after 15 minutes idle (the first load takes about 1 minute) and the database resets on every redeploy.
5. Drive the demo car remotely with `npm run simulate -- <BOOKING_ID> --url https://<your-render-url>`.

The server will not start in production with the default admin password or secret key.

## Security summary
- **Customers:** password accounts. Passwords are scrypt-hashed, and sessions are signed, last 30 days, and are revoked when the password changes. Names, mobiles, emails, passenger lists and notes are AES-256-GCM encrypted in the database, and lookups use keyed HMAC hashes. ID numbers and uploaded ID documents are also encrypted, and OTPs are stored only as HMAC hashes.
- **Office:** owner and staff accounts (scrypt-hashed passwords) with optional TOTP 2-step login. Sessions are signed, last 12 hours, and are revoked when the password changes or a staff account is disabled.
- **Activity log:** records logins, failed logins, staff and vehicle changes, and every ID-document view. Every booking event records who did it.
- **Headers:** Content-Security-Policy, HSTS (on HTTPS), X-Frame-Options, nosniff, Referrer-Policy and Permissions-Policy.

## Go-live checklist
1. Copy `.env.example` to `.env` and set the admin password, secret key, UPI ID, phone, GSTIN, and SMS/SMTP gateway. Set `SHOW_OTP=0`.
2. Host on any Node 22.13+ server (Render, Railway, a VPS, etc.) behind HTTPS. HTTPS is required for PWA install and GPS location. Back up the `data/` folder (SQLite DB + ID uploads).
3. Have a CA check the GST treatment (5 % without ITC vs 12 % with ITC; place-of-supply rule in `placeOfSupply()`).
4. For high traffic, self-host OSRM/Nominatim or switch to a paid maps API. The public OpenStreetMap servers have fair-use limits.
5. Optional: automatic payment confirmation through a gateway (Razorpay/Cashfree UPI) and DigiLocker/API Setu for verified ID ownership. Hook: `verifyIdOnline()` in `server/validate.js`.

## Mobile apps
- **Now:** open the site on a phone. On Android, Chrome offers **Install app**. On iPhone, use Safari → Share → **Add to Home Screen**. It runs full-screen with its own icon.
- **Play Store / App Store:** wrap the same site with Capacitor (`npx cap init`, `server.url` = your domain) or a Trusted Web Activity (Android). You need Android Studio, and Xcode on a Mac, plus developer accounts.

## Structure
```
server/  index.js (API), fare.js, geo.js (routing/places), validate.js (ID/phone), security.js, notify.js (SMS/email), db.js (SQLite), config.js
public/  index.html, css/, js/ (core, booking wizard, pages, admin), sw.js, manifest
scripts/ simulate-gps.js
test/    unit tests
```
