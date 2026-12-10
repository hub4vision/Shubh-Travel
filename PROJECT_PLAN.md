# Shubh-Travel – Project Plan

_Last updated: 23 Nov 2026 · keep this file current after every change (see CLAUDE.md)._

**What it is:** Shubh-Travel (brand of **Shubh Collection**, GSTIN 09DHZPS2415A1Z2, Greater Noida West, UP) – online booking for GPS-tracked commercial Maruti Suzuki Dzire cabs in Delhi NCR. Browser site + installable app (PWA).
**Live:** https://www.shubh-travel.com (Render; shubh-travel.com and the old shubh-travel.onrender.com redirect there) · **Repo:** https://github.com/hub4vision/Shubh-Travel (public again since 23 Nov 2026 – Render kept losing access to the private repo) · **Owner phone:** +91-9599054417
**Private logins/URLs:** `docs/ACCESS.md` (git-ignored, never commit).

## 1. Status – what is live

| Area | Feature | Status |
|---|---|---|
| Booking | One way / round trip / hourly rental; route map; fare breakdown; passengers & luggage; mobile, email, ID mandatory; OTP; UPI payment (**PhonePe** + Paytm merchant QR); GST invoice | ✅ Live |
| Cancellation | Cancel a paid booking → flat **₹49** fee kept, the rest **refunded to the source** (auto via Razorpay when it was a gateway payment; flagged for the office to return manually for UPI-QR payments). A **refund note** (credit note, `SHT/REF/...`) is generated, shown on the booking, downloadable, and **emailed with the note attached**. Unpaid bookings cancel free. 7 tests | ✅ Built (auto-refund needs Razorpay live; email needs SMTP) |
| Payments | **Razorpay gateway** (UPI · cards · netbanking · wallets): customer pays in-app, the booking **auto-confirms and is invoiced** on success (client-callback signature + webhook) — no UTR typing. UPI-QR + UTR stays as a fallback and as the only flow until keys are set. 14 tests vs a mock gateway | 🟡 Built – switch on with `RAZORPAY_KEY_ID` / `KEY_SECRET` / `WEBHOOK_SECRET` |
| Fares | All prices **include 5% GST**; city ₹100 (2 km) + ₹13/km + ₹1.5/min, min ₹350; outstation ₹11/km + ₹300 driver allowance (one way: per 12 h of driving); round trip min 250 km/day; flat ₹250 night charge (22:00–06:00); airport ₹150 | ✅ Live |
| Fares | Hourly packages 2h/20 km ₹699 · 4h/40 km ₹1,299 · 8h/80 km ₹2,199 · 12h/120 km ₹2,999; extra ₹14/km, ₹175/h (15 min grace) | ✅ Live |
| Fares | Fixed one-way route prices from Delhi NCR (Agra ₹2,899 … Manali ₹6,999), held unless route > 15% longer | ✅ Live |
| Airport | ✈️ Airport tab (To / From IGI T1, T2, T3, flight number): fixed price by distance – up to 15 km ₹649 · 15–30 ₹849 · 30–45 ₹1,149 · 45–60 ₹1,449 · +₹14/km; GST + airport entry included; 45 min free waiting on airport pickups | ✅ Live |
| Accounts | Customer login (fare visible without login, login only to book); encrypted PII (AES-256-GCM); scrypt passwords; **saved ID** on the account (encrypted) so repeat bookings skip it; **no second OTP** for logged-in customers (mobile verified at sign-up) → Trip → Passengers → Contact → Pay | ✅ Live |
| Owner | Office dashboard: bookings, payments, assign cab, live-link WhatsApp panel, fleet/GPS devices, companies, staff, 2-step login, audit log | ✅ Live |
| B2B | Company accounts, travel desk, "bill to company", monthly statement, credit limit | ✅ Live |
| Partners | **Attach your car** (Dzire ≤3 yrs, <1 lakh km, white, commercial plate, permit/insurance/fitness/PUC validity, owner KYC, driver – owner or hired – with commercial licence and **police verification** (certificate ≤6 months, or apply through us; car can't pass the "Driver police verification" stage without it; driver joins the driver list on approval), 14 docs) and **Drive with us** (23–55 yrs, commercial licence 3+ yrs, experience, police/medical, 40-h training, declarations); OTP, encrypted docs, private status page; owner reviews stage by stage, approval adds car to fleet / driver to list | ✅ Built |
| Stops | Optional "+ Add a stop on the way" (max 3) for one way / round trip; fare through all stops + ₹100 per stop (10 min wait); fixed route price is a floor | ✅ Built |
| Passengers | Adults + children (ages 0–11) chosen at search; max 4 incl. children & babies; lead adult 18+ with title & gender; other names optional; shown on fare card, booking, invoice, owner list | ✅ Built |
| Tracking | GPS (OsmAnd/Traccar), live link per ride (active 20 min before pickup → trip end), sent to customer, company, owner | ✅ Live |
| Invoice | Rapido-style payment summary + tax invoice (SAC, place of supply, CGST/SGST/IGST, actual km/time from GPS) | ✅ Live |
| Messaging | WhatsApp free mode (one-tap wa.me) + Meta Cloud API ready; SMS/email fallbacks | ✅ Free mode |
| Help chat | Automatic answers from site data (English, Hinglish, Hindi words); **voice questions** 🎤 (English / हिं) with spoken answers; 📞 Call button and call offer when it can't answer | ✅ Live |
| Website | Home fare form with tabs (One way · Round trip · Airport · Hourly); on phones the form sits higher and floating buttons don't cover it; login page explains why; helpful 404 | ✅ Live |
| Website | Popular route photo slider + gallery (free-licence photos), included/excluded box, floating Call/WhatsApp, automatic help chat, real Dzire photos (2026 model main photo, new-model gallery, commercial taxi), centred header | ✅ Live |
| AI | **Claude Opus 5.5** (Anthropic API, `server/ai.js`): customer help chat answers in English/Hindi with LIVE fares (`get_fare_quote` → our fare engine) and booking status (ID + last 4 digits), "Book this trip" button fills the booking form; **🤖 Assistant** tab in the Office dashboard with read-only tools (to-do summary, bookings, partners, fleet, visitors for owner), phones masked, audited. Refusal fallback, prompt caching, rate limits + daily cap; falls back to automatic answers when off/unavailable | 🟡 Built – switch on with ANTHROPIC_API_KEY |
| Analytics | Own visitor tracking (no Google Analytics): page views, visitors (new/returning), visits, time on site (visible time), bounce, live now, by day/hour, countries, pages, devices, browsers, systems, referrers, IP addresses, recent visits with path. Owner-only **📊 Visitors** tab in #/admin; office staff and bots not counted; secret links cut from paths; kept 180 days | ✅ Built |
| Docs | Corporate contract draft (Claude Doc), project & security report artifact | ✅ Draft |

## 2. Open items (need the owner)

- [x] ~~Test ₹1 to shubhcollection@axi~~ — **confirmed invalid** (4 Dec 2026, "Unable to scan QR"); removed from the live payment list. PhonePe + Paytm (both verified merchant QRs) are the live options.
- [ ] CA to confirm GST for corporate monthly hire: 5% (reverse charge, client pays) vs 18% with ITC. Site/app invoices currently 5% forward charge.
- [x] Own photos of our cab (Dzire Tour S, 26 Nov 2026) – 6 photos on Our Car, plates covered with a Shubh-Travel plate, registration stickers blurred.
- [ ] Submit https://www.shubh-travel.com/sitemap.xml in Google Search Console + Bing Webmaster Tools (owner signs in).
- [ ] Business email info@shubh-travel.com (Hostinger email, free offer) – then connect SMTP for OTP/receipts.
- [ ] **Move to Hostinger VPS (domain already on Hostinger, 23 Nov 2026):** owner buys VPS KVM 1 (India, Ubuntu 24.04) + domain shubh-travel.com, adds the deploy SSH key; then Claude runs `scripts/deploy/setup-vps.sh` – see `HOSTING.md`. Fixes the Render free-plan data wipe.
- [x] GitHub repo made **private** (23 Nov 2026); Render pulls it via the Render GitHub App (access to Shubh-Travel only) + the owner's GitHub deploy credential in Render account settings.
- [ ] **Make the repo private again** once deploys don't depend on Render's GitHub link (move to the Hostinger VPS with a deploy key, or a permanent GitHub credential in Render → Account settings → Git Deployment Credentials). While public, the source code (not secrets) is visible to anyone.
- [ ] **Switch on AI:** create an Anthropic API key (console.anthropic.com, add billing) → Render → Environment → `ANTHROPIC_API_KEY`. Optional `AI_DAILY_LIMIT` (default 1500 requests/day). Cost ≈ ₹1–2 per chat message on Claude Opus 5.5.
- [ ] Privacy policy must mention AI chat (questions are processed by Anthropic) and visitor analytics (IP address, device, pages, kept 180 days). Visitor data resets on each Render deploy until the move to the VPS.
- [ ] **Switch on Razorpay** (for auto-confirm payments, no UTR): create a Razorpay account + KYC → Dashboard → API keys → set `RAZORPAY_KEY_ID` + `RAZORPAY_KEY_SECRET` in Render. Add a webhook (Settings → Webhooks) at `https://www.shubh-travel.com/api/razorpay/webhook` for events **payment.captured** and **order.paid**, set its secret, and put the same value in Render as `RAZORPAY_WEBHOOK_SECRET`. Fee ≈ 2% + GST per txn. Test with Razorpay test keys first; UPI QR + UTR stays available regardless.
- [ ] set real SMTP (email OTP/receipts) and Meta WhatsApp tokens.
- [ ] Udyam (MSME) registration – helps the 45-day payment rule with corporates.
- [ ] Browser tab title still says "Dzire Cab Booking" (owner to decide).

## 3. Roadmap (suggested, not started)

### 3.1 Booking types like WTi (reviewed wticabs.com/car-rental, 22 Nov 2026)
WTi offers 4 tabs: **Airport · Outstation One-Way · Outstation Round-Trip · Hourly Rental**. We have one way / round trip / hourly; airport is auto-detected.

| # | Change | Why | Effort |
|---|---|---|---|
| 1 | ✅ DONE 23 Nov – **Airport tab**: "From airport / To airport", terminal (T1/T2/T3), flight number; zone-wise fixed airport fares; 45 min free wait after landing | Airport is the biggest NCR cab segment; fixed price builds trust | M |
| 2 | **Round trip with Return date + time** instead of a "days" stepper; days computed automatically | Matches how customers think; fewer mistakes | S |
| 3 | ✅ DONE 23 Nov – **4-tab search box on the home page** (same tabs as booking) | One-glance entry like WTi/Triveni | S |
| 4 | **Free cancellation rule** (e.g. free up to 2 h before pickup) shown as a badge + enforced in the app | "Free cancellation" badge is a top trust signal | S |
| 5 | **Monthly / long-term rental "Get quote" form** (lead to owner via WhatsApp/email) | Corporate & long-term business | S |
| 6 | **SEO pages**: "Delhi to Agra cab", "Noida airport cab", per city/route, each with FAQ | Google traffic | M |
| 7 | FAQ section per service; trust strip (Guaranteed rides · 24×7 · Verified drivers) | Conversion | S |
| 8 | More car types (Ertiga/Innova) when the fleet grows | Groups | L |

### 3.2 Other ideas
- Chatbot: add more answers from real customer questions; optional AI answers later.
- Driver app / auto GPS start-stop; customer ratings; coupon codes; referral.

## 4. Tech summary
Node 24 + Express, SQLite (node:sqlite, encrypted PII), vanilla JS SPA (hash routes), Leaflet maps, PWA service worker, Render (Singapore). Details: `README.md`, `CLAUDE.md`.

## 5. Change log (newest first)
| Date | Change |
|---|---|
| 10 Dec 2026 | **WhatsApp self-serve booking engine** (`server/wabooking.js`) — Meta Cloud API webhook + a conversation (one-way / round trip / airport) that reuses the fare engine, creates the booking (phone verified by WhatsApp, no OTP) and sends a Razorpay pay link; rental/"talk to us" forward to the owner. Off until `WHATSAPP_TOKEN`+`WHATSAPP_PHONE_ID` (+ `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_APP_SECRET`) are set in Render; webhook URL `https://www.shubh-travel.com/api/whatsapp/webhook`. 13 tests; 2136 total. |
| 10 Dec 2026 | **Under-construction gate** — public sees a branded "launching soon" page (503, noindex) until go-live; `/api`/`/gps` keep working; owner previews the real site at `/?preview=shubh-live` (cookie). Default ON in production. Turn off at launch with `MAINTENANCE=0` or flip the config default. |
| 6 Dec 2026 | **Legal pages** — Terms of Service, Privacy Policy (encrypted PII, own analytics incl. IP 180-day retention, AI help chat via Anthropic, payments) and Refund & Cancellation (flat ₹49 fee, source refund 5–7 days) at `#/terms` `#/privacy` `#/refund`, with footer links. Needed for the business and for Razorpay website approval. |
| 6 Dec 2026 | **Mobile + UX**: page content now clears the floating Call/WhatsApp buttons; show/hide (eye) toggle on every password field. |
| 6 Dec 2026 | **Razorpay LIVE** (test mode): keys added in Render → `/api/config` `engine`/`razorpay` confirm the env pipeline works. Remaining keys (SMTP, webhook, WhatsApp, AI) just need saving on the Render Environment page. |
| 5 Dec 2026 | **Event notifications**: owner + customer get a WhatsApp + email message when a booking is **confirmed**, and the owner on **cancellation**; new **Contact us** form (`#/contact`, footer link) → `/api/contact` alerts the owner and acknowledges the sender. All compose correctly in tests; they reach phones/inboxes once WhatsApp (Meta) + SMTP are configured. 8 new tests (2123 total) |
| 4 Dec 2026 | **Cancellation refund**: cancelling a paid booking keeps a flat ₹49 fee (`CANCELLATION_FEE`) and refunds the rest to the source — auto via Razorpay refund API for gateway payments, flagged manual for UPI-QR. Generates a refund/credit note (`SHT/REF/FY/NNNNN`), shows it on the booking page (status + amounts + download), and emails it to the customer with the note attached (`sendEmail` now supports html+attachments). New booking columns + `/api/bookings/:id/refund-note`. 7 tests; 2115 total |
| 5 Dec 2026 | Business email set to **contact.shubhtravel@gmail.com** for all mail — display contact (`BUSINESS_EMAIL`), send-from (`SMTP_FROM`) and owner alerts (`OWNER_ALERT_EMAIL`). To send, add Gmail SMTP (App Password). |
| 5 Dec 2026 | WhatsApp Business number set to **+91 9870351963** (`BUSINESS_WHATSAPP`): the site's "WhatsApp us" contact, and the number to register with Meta for automated OTP. OTP already sends via WhatsApp (Meta `booking_otp` template, copy-code button) branded "Shubh-Travel", SMS+email fallback. Owner live-link alerts still go to `OWNER_ALERT_PHONE`/`BUSINESS_PHONE`. |
| 4 Dec 2026 | Account page: widened to 880px and `.kv` values wrap (long email no longer overflows the card); **office phone** `+91 120 3679127` (`OFFICE_PHONE`) now shown on the account page and footer "Get in touch" (Call-to-Book still uses the mobile) |
| 4 Dec 2026 | **Razorpay payment gateway** (`server/razorpay.js`): booking payment step now offers Razorpay Checkout (UPI/cards/netbanking/wallets); on success the booking **auto-confirms + invoices** with no UTR typing, via client-callback signature verify + an authoritative webhook (`/api/razorpay/webhook`, raw-body HMAC). Off until `RAZORPAY_*` keys are set — the UPI-QR + UTR flow is the fallback. CSP/Permissions-Policy updated for checkout.razorpay.com; `/api/config` exposes `razorpay.enabled`+`keyId` (never the secret). 14 tests vs a mock gateway; 2108 checks total |
| 4 Dec 2026 | Added owner's **PhonePe** merchant QR (SHUBH COLLECTION, `shubhcollection@ybl`, decoded from the QR image) as the default UPI option, and **removed the unverified `shubhcollection@axi`** QR after the owner confirmed it fails to scan ("Unable to scan QR"). Live payment options now: **PhonePe (default) · Paytm** — both verified static merchant QRs, so the customer types the amount (UI shows an "Enter ₹X" notice). Restore an Axis account by setting a correct `UPI_ID` in Render env |
| 27 Nov 2026 | C# engine deploy path chosen: **self-contained Linux binary** committed at `csharp/bin-linux/ShubhTravel.Core` (36 MB, exec bit; no .NET install needed on Render). Enable on Render with `USE_CORE=1` + `CORE_CMD=/opt/render/project/src/csharp/bin-linux/ShubhTravel.Core`; auto JS fallback if it can't start. `GET /api/config` now returns `engine:"core"`/`"js"` to show which is live. Obfuscation deferred while the repo is public (source is readable anyway) |
| 26 Nov 2026 | Business logic ported to a compiled **C# .NET 8** engine (`csharp/ShubhTravel.Core` → ShubhTravel.Core.dll): fare engine, GST split, ID/phone/email validation. Node calls the DLL via a stdio worker (`corebridge.js`/`fareengine.js`) when `USE_CORE=1`, else the JS engine (identical – 1697 parity checks). Off by default; deploy path for live (self-contained Linux binary vs Docker) pending owner choice |
| 26 Nov 2026 | AI: Claude-powered help chat (live fare + booking status tools, Book-this-trip) and Office AI assistant (read-only tools); off until ANTHROPIC_API_KEY is set; 24 new tests against a mock Claude API (397 checks total) |
| 26 Nov 2026 | SEO landing pages: price list redesigned (no overflow – the wide admin table style had a 760 px minimum), prices right-aligned in brand colour, "Book →" button on every popular route |
| 26 Nov 2026 | Photo credits page: click any photo to open it large in the viewer (arrows, zoom, ✕ close / Esc / click outside) |
| 26 Nov 2026 | Full live review (16 pages: no script errors, broken images or overflow; every trip type quoted and booked); fixed Our Car main photo still requesting the old dzire-1 name; dummy test data tool (docs/tools/seed-dummy.js) |
| 26 Nov 2026 | Business address without the flat number everywhere (invoices, footer, SEO data): "Tower B, 5th Avenue, Near City Plaza, Gaur City, Sector-4, Greater Noida West, Gautam Buddha Nagar, Uttar Pradesh – 201306" |
| 26 Nov 2026 | Corporate page car photo opens the same photo viewer (all 6 photos, arrows, zoom) – any element with data-carview does |
| 26 Nov 2026 | Photo viewers (car + destinations): zoom in/out (− + ⤢ buttons, mouse wheel, double-click/double-tap, pinch), drag to move a zoomed photo, swipe for next photo |
| 26 Nov 2026 | Car photos renamed dzire-N → cab-N so browsers that cached the old Wikimedia photos (7-day image cache) load the owner's new photos. Rule: give replaced images a new file name |
| 26 Nov 2026 | Our Car: Shubh-Travel door branding on the two side photos; click a car photo to open a large viewer with ← → arrows, thumbnails, keyboard and swipe |
| 26 Nov 2026 | Our Car: owner's own photos of the Dzire Tour S (front, rear, 3/4, side, dashboard, rear seats) replace the Wikimedia photos; real number plate replaced with a SHUBH-TRAVEL plate on front and rear, windscreen registration sticker blurred; credits page updated |
| 23 Nov 2026 | Footer "Get in touch": phone, WhatsApp, email and office address with icons (address opens Google Maps); service links moved to the Book column |
| 23 Nov 2026 | Feature cards (home + Corporate): icon tile and heading on one line, text aligned below |
| 23 Nov 2026 | GitHub repo made public again by the owner so Render can deploy (private-repo deploys failed intermittently with "unable to access your GitHub repository") |
| 23 Nov 2026 | Attach your car: "Who will drive this car?" (owner / hired driver), driver licence, **driver police verification** (have certificate ≤6 months or apply through us), new stage "Driver police verification", driver added to the driver list on approval. Form labels: required * and short hints now on the same line as the label (site-wide) |
| 23 Nov 2026 | Visitor analytics + owner **📊 Visitors** report (views, visitors, time, countries, devices, IPs, recent visits). Office login: icon and heading on one line; login help text and pre-filled username removed from both login pages |
| 23 Nov 2026 | Airport search (home + Book a Car): pickup and drop shown together in travel order (address ↔ IGI terminal) with one ⇅ Swap button, instead of a separate To/From airport toggle |
| 23 Nov 2026 | Log in and Office login panels use the same 1160 px column as the header and other pages |
| 23 Nov 2026 | Route photo gallery: chosen photo shows full size (the car badge picture no longer stretches over it). Server binds explicitly to 0.0.0.0 (a Render deploy had timed out on its port scan) |
| 23 Nov 2026 | Office login (#/admin) redesigned: dark gradient background, split panel with dashboard highlights and car photo, lock icon, audit-log note |
| 23 Nov 2026 | Home "Why ride with Shubh-Travel" cards: icon in a coloured tile above the heading, headings and text aligned across cards, hover lift |
| 23 Nov 2026 | Own domain live: **www.shubh-travel.com** (bought on Hostinger; DNS A @ → 216.24.57.1, CNAME www → shubh-travel.onrender.com; Render custom domain + free HTTPS). shubh-travel.com and onrender.com pages redirect (301) to www; canonical, sitemap, robots, SEO pages and SMS/WhatsApp links use www |
| 23 Nov 2026 | GitHub repository made private; Render GitHub App installed (Shubh-Travel only) and GitHub added as Git Deployment Credential in Render (first two auto-deploys failed to clone until then); deploy of 5d6cac7 from the private repo succeeded |
| 23 Nov 2026 | Review pass: business-scenario test (118 checks, every trip type) + one-command regression (12 suites, 361 checks); fare-rule errors return clear messages; performance (gzip, 7-day image cache, WebP photos with small versions, instant place search with 79 built-in places); SEO (20 landing pages for airport/outstation/rental/routes/partners with JSON-LD, sitemap.xml, robots.txt, keywords); security (dependency fix, 0 vulnerabilities); code protection (minified bundle only in production, readable source hidden, proprietary LICENSE) |
| 23 Nov 2026 | Optional stops (up to 3) on one-way and round trips: route + km through every stop, ₹100 per stop (10 min wait), never cheaper than the direct fixed route price; on home search, booking, map, fare, booking page, invoice, owner list and live tracking |
| 23 Nov 2026 | Partner program: Attach your car (#/attach-car) + Drive with us (#/drive) with strict rules, OTP, encrypted docs, owner Partners tab with staged approval. Passengers: adults + children with ages from search to invoice (max 4 incl. children; lead adult 18+ with title & gender; other names optional; titles Mr/Mrs/Ms/Dr/Mstr/Miss). Invoices now show Shubh Collection, GSTIN 09DHZPS2415A1Z2 (UP) – CGST+SGST within UP, IGST outside. Full regression passed (unit + 8 suites) |
| 23 Nov 2026 | Photo captions say Shubh-Travel; photographer credits moved to a Photo credits page (#/credits, linked from captions and footer) as the CC licences allow |
| 23 Nov 2026 | New Log in / Create account page (split layout, benefits panel, car photo) and My Bookings (welcome band, quick trip buttons, stats, booking cards with Pay now/Track/Invoice, empty state); smaller footer; tab rows without scroll arrows |
| 23 Nov 2026 | Booking: WTi-style car result card (photo, SEDAN badge, feature chips, price, Book now) + trust strip; menu "Book a Car" |
| 23 Nov 2026 | All pages (incl. owner dashboard) use the same centred 1160 px column as the header |
| 23 Nov 2026 | Owner link removed from the public menu; owner panel only by its own address (#/admin, bookmark it) |
| 23 Nov 2026 | Our Car gallery: only the new white Dzire (front, rear, side – all with Shubh-Travel plates – and dashboard); grey and old-model photos removed |
| 23 Nov 2026 | Shubh-Travel yellow number plate added to the two 2026 Dzire photos (marked as edited in the credits) |
| 23 Nov 2026 | Car photos: 2026 Dzire (Arctic White) is the main photo; new-model gallery; previous-model photos removed except the yellow-plate taxi |
| 23 Nov 2026 | Chose Hostinger (domain + VPS); server setup/update scripts and HOSTING.md guide prepared |
| 23 Nov 2026 | Airport tab with fixed fares; voice chat + call; home form tabs; saved ID + no second OTP for logged-in customers; mobile layout fixes; login/404 pages; site-wide review (no script errors on 14 routes) |
| 22 Nov 2026 | Real Dzire photos, Our Car gallery, full-width Corporate page, automatic help chat, new footer, project docs/skills saved |
| 22 Nov 2026 | Route photo slider + gallery; centred arrows; header aligned to page; "Book a GPS-tracked Car"; "Get your car fare" |
| 22 Nov 2026 | GST-inclusive prices, flat night charge, popular route prices, included/excluded box, fare without login, floating Call/WhatsApp |
| 22 Nov 2026 | Corporate contract draft; competitor rate comparison (Triveni Cabs) |
| Nov 2026 | UPI two accounts (Paytm QR verified), Rapido-style invoice, live tracking link, WhatsApp free mode, B2B portal, hourly rental, accounts & encryption, security hardening, Render deploy |
