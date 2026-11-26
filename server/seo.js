// Search-engine landing pages (real URLs, server-rendered HTML) built from the live rate card, plus sitemap.xml and robots.txt.
// The booking app itself lives on "/#/…" routes, which search engines treat as one page – these pages are what rank.
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const inr = (n) => '₹' + Number(n).toLocaleString('en-IN');

function pages(cfg) {
  const rc = cfg.rateCard.dzire, b = cfg.business, ap = rc.airport, pk = rc.rentalPackages;
  const slab = (km) => (ap.slabs.find((s) => km <= s.upToKm) || ap.slabs[ap.slabs.length - 1]).price;
  const list = [
    { slug: 'taxi-service-delhi-ncr', kw: 'taxi service Delhi NCR, cab booking Delhi, Noida taxi, Gurgaon cab, Ghaziabad taxi, Faridabad cab, online cab booking', title: 'Taxi Service in Delhi NCR – Book a GPS-tracked Car Online', h1: 'Taxi service across Delhi NCR', desc: `Book a GPS-tracked AC Dzire across Delhi, Noida, Gurugram, Ghaziabad and Faridabad. City fares from ${inr(rc.minFare)}, GST included. Live tracking, verified drivers, GST invoice.`,
      intro: `Safe, clean, GPS-tracked Maruti Suzuki Dzire cabs for every trip inside Delhi NCR – office, station, hospital, shopping or late-night rides. The fare is calculated from the real road distance before you book.`,
      table: [['First 2 km', inr(rc.baseFare)], ['Per km after that', inr(rc.perKm)], ['Per minute of ride time', inr(rc.perMinute)], ['Minimum fare', inr(rc.minFare)], ['Night pickup (22:00–06:00)', '+' + inr(rc.nightCharge)], ['Stops on the way', `${inr(rc.stopCharge)} each (${rc.stopFreeWaitMin} min wait)`]], cta: ['Get your fare', '/#/book?tt=oneway'] },
    { slug: 'airport-taxi-delhi', kw: 'airport taxi Delhi, IGI airport cab, Delhi airport taxi, T3 cab, T1 taxi, airport transfer Noida Gurgaon', title: 'Delhi Airport Taxi (IGI T1, T2, T3) – Fixed Fares from ' + inr(ap.slabs[0].price), h1: 'Delhi airport taxi – IGI T1, T2 & T3', desc: `Fixed-price IGI airport cabs from anywhere in Delhi NCR, from ${inr(ap.slabs[0].price)} incl. GST and airport entry. ${ap.freeWaitPickupMin} min free waiting on pickups, flight tracking, GPS-tracked Dzire.`,
      intro: `Going to or coming from IGI Airport? Pick To airport or From airport, choose your terminal and give your flight number. The price is fixed by distance – no surge.`,
      table: ap.slabs.map((s, i) => [i ? `${ap.slabs[i - 1].upToKm}–${s.upToKm} km` : `Up to ${s.upToKm} km`, inr(s.price)]).concat([[`Beyond ${ap.slabs[ap.slabs.length - 1].upToKm} km`, `+${inr(ap.extraPerKm)}/km`], ['Free waiting on airport pickups', `${ap.freeWaitPickupMin} minutes`]]), cta: ['Book an airport cab', '/#/book?tt=airport'] },
    { slug: 'noida-to-delhi-airport-cab', kw: 'Noida to Delhi airport cab, Noida to IGI taxi, Greater Noida to airport cab, Noida airport taxi fare', title: `Noida to Delhi Airport Cab – Fixed Fare ${inr(slab(35))}`, h1: 'Noida to Delhi (IGI) airport cab', desc: `Noida / Greater Noida West to IGI Airport T1, T2, T3 in a GPS-tracked Dzire. Fixed fare from ${inr(slab(35))} incl. GST and airport entry. Book online, pay by UPI.`,
      intro: 'Most Noida sectors are 30–45 km from IGI T3 and Greater Noida West about 45–60 km, so the fixed price is known before you book.', table: [['Noida (30–45 km)', inr(slab(40))], ['Greater Noida / Noida Extension (45–60 km)', inr(slab(55))], ['Night pickup', '+' + inr(rc.nightCharge)]], cta: ['Book Noida → airport', '/#/book?tt=airport'] },
    { slug: 'gurgaon-to-delhi-airport-cab', kw: 'Gurgaon to Delhi airport cab, Gurugram airport taxi, Cyber City to IGI cab', title: `Gurgaon to Delhi Airport Cab – from ${inr(ap.slabs[0].price)}`, h1: 'Gurugram to Delhi (IGI) airport cab', desc: `Gurugram to IGI Airport in a GPS-tracked Dzire from ${inr(ap.slabs[0].price)} incl. GST and airport entry. Fixed fares, flight tracking, 24×7.`,
      intro: 'Cyber City, Golf Course Road and most of Gurugram are within 15–30 km of IGI, so you pay one of our two lowest airport fares.', table: [['Up to 15 km', inr(ap.slabs[0].price)], ['15–30 km', inr(ap.slabs[1].price)]], cta: ['Book Gurugram → airport', '/#/book?tt=airport'] },
    { slug: 'outstation-cabs-delhi', kw: 'outstation cab Delhi, one way taxi from Delhi, round trip cab Delhi, outstation taxi Noida, Delhi to hill station cab', title: `Outstation Cabs from Delhi – ${inr(rc.outstationPerKm)}/km, One Way & Round Trip`, h1: 'Outstation cabs from Delhi NCR', desc: `One-way and round-trip outstation cabs from Delhi NCR at ${inr(rc.outstationPerKm)}/km incl. GST, fixed prices to Agra, Jaipur, Shimla, Manali and more. GPS-tracked Dzire, verified drivers.`,
      intro: 'Pay only one way for one-way trips. Round trips bill at least 250 km per day plus driver allowance. Popular routes have a fixed price.', table: [['Per km', inr(rc.outstationPerKm)], ['Driver allowance', `${inr(rc.driverAllowancePerDay)} per day`], ['Round trip minimum', `${rc.outstationMinKm} km per day`], ...rc.popularRoutes.map((r) => [`Delhi NCR → ${r.to}`, inr(r.price), `/#/book?route=${r.key}`])], cta: ['Get your outstation fare', '/#/book?tt=oneway'] },
    { slug: 'round-trip-cab-delhi', kw: 'round trip cab Delhi, return taxi Delhi, multi day cab hire Delhi, outstation round trip', title: 'Round Trip Cab from Delhi NCR – Multi-day Car with Driver', h1: 'Round-trip cabs from Delhi NCR', desc: `Keep the car and driver for your whole trip. ${inr(rc.outstationPerKm)}/km (min ${rc.outstationMinKm} km/day) + ${inr(rc.driverAllowancePerDay)}/day driver allowance, GST included.`,
      intro: 'Ideal for family tours, weddings and pilgrimages – the same AC Dzire and driver for every day of the trip.', table: [['Per km', inr(rc.outstationPerKm)], ['Minimum per day', `${rc.outstationMinKm} km`], ['Driver allowance', `${inr(rc.driverAllowancePerDay)}/day`]], cta: ['Plan a round trip', '/#/book?tt=roundtrip'] },
    { slug: 'car-rental-with-driver-delhi-ncr', kw: 'car rental with driver Delhi, hourly cab Delhi, car on rent Noida, 8 hours 80 km cab, full day car hire Gurgaon', title: `Car on Rent with Driver in Delhi NCR – Hourly from ${inr(pk[0].price)}`, h1: 'Hourly car rental with driver – Delhi NCR', desc: `Car + driver by the hour: ${pk.map((p) => `${p.hours}h/${p.km}km ${inr(p.price)}`).join(', ')}. GST included. Extra ${inr(rc.rentalExtraKm)}/km, ${inr(rc.rentalExtraHour)}/hour.`,
      intro: 'For meetings, shopping, weddings or a city tour – the car waits for you wherever you go inside Delhi NCR.', table: pk.map((p) => [`${p.hours} hours / ${p.km} km`, inr(p.price)]).concat([['Extra km', inr(rc.rentalExtraKm)], ['Extra hour', inr(rc.rentalExtraHour)]]), cta: ['Book hourly rental', '/#/book?tt=rental'] },
    { slug: 'corporate-car-rental-delhi-ncr', kw: 'corporate car rental Delhi, employee cab service Noida, company taxi billing, B2B cab Gurgaon', title: 'Corporate Car Rental & Employee Cabs – Delhi NCR', h1: 'Corporate car rental in Delhi NCR', desc: 'Company accounts with travel-desk login, employee self-booking, GST invoices in your company name and one monthly statement. GPS-tracked, women-safety rules.',
      intro: 'Airport runs, client visits and employee transport – billed to your company every month with GST invoices.', table: [['Billing', 'Monthly statement with credit'], ['Invoices', 'GST, in your company name & GSTIN'], ['Safety', 'Live tracking link to your travel desk']], cta: ['Open a company account', '/#/company'] },
    { slug: 'attach-car-with-shubh-travel', kw: 'attach car with taxi company Delhi, attach Dzire, car attachment Noida, cab vendor registration', title: 'Attach Your Car with Shubh-Travel – Dzire Owners, Delhi NCR', h1: 'Attach your Dzire with Shubh-Travel', desc: 'Own a white commercial Maruti Suzuki Dzire (3 years old or newer)? Attach it for steady airport, outstation and corporate trips in Delhi NCR.',
      intro: 'Quality comes first: we accept only well-kept commercial Dzires with valid papers, GPS and dashcam.', table: [['Car', 'Maruti Suzuki Dzire, ≤3 years, <1 lakh km, white'], ['Papers', 'Commercial plate, permit, comprehensive insurance, fitness, PUC'], ['Process', 'Online form → documents → inspection → agreement']], cta: ['Apply to attach your car', '/#/attach-car'] },
    { slug: 'driver-jobs-delhi-ncr', kw: 'driver job Delhi, cab driver vacancy Noida, taxi driver job Gurgaon, commercial driver job', title: 'Cab Driver Jobs in Delhi NCR – Drive with Shubh-Travel', h1: 'Cab driver jobs in Delhi NCR', desc: 'Experienced commercial drivers (23–55, LMV Transport licence 3+ years) – join a safety-first cab team with free 40-hour training.',
      intro: 'We hire verified, trained drivers only. Apply online, upload documents and track your application.', table: [['Age', '23–55 years'], ['Licence', 'LMV Transport (commercial) with badge, 3+ years'], ['Experience', '3+ years commercial driving'], ['Training', 'Free 40-hour induction']], cta: ['Apply as a driver', '/#/drive'] },
  ];
  // one page per popular route
  for (const r of rc.popularRoutes) {
    const name = r.to.split(' / ')[0];
    list.push({ slug: `delhi-to-${r.key}-taxi`, route: r, kw: `Delhi to ${name} taxi, Delhi to ${name} cab, Noida to ${name} cab, Gurgaon to ${name} taxi, ${name} one way taxi fare, Delhi ${name} cab booking`,
      title: `Delhi to ${r.to} Taxi – One Way ${inr(r.price)} (GST incl.)`, h1: `Delhi to ${r.to} taxi`, desc: `One-way Delhi NCR to ${r.to} cab for ${inr(r.price)} incl. GST, fuel, driver allowance (~${r.km} km). GPS-tracked AC Dzire, verified driver, tolls at actuals. Book online.`,
      intro: `Travel from anywhere in Delhi NCR to ${r.to} (about ${r.km} km${r.hill ? ', hill route' : ''}) in a clean AC Maruti Suzuki Dzire with a verified driver and live tracking for your family.`,
      table: [['One way, sedan (Dzire)', inr(r.price)], ['Distance', `~${r.km} km`], ['Included', 'Fuel, driver, driver allowance, GST'], ['Extra (at actuals)', 'Tolls, parking, state entry tax'], ['Round trip', `${inr(rc.outstationPerKm)}/km, min ${rc.outstationMinKm} km/day`]],
      cta: [`Book Delhi → ${name}`, `/#/book?route=${r.key}`], faq: [[`What is the Delhi to ${name} taxi fare?`, `${inr(r.price)} one way for a Dzire, including GST, fuel and driver allowance. Tolls and parking are extra at actuals.`], [`How long does Delhi to ${name} take?`, `About ${Math.round(r.km / (r.hill ? 40 : 55))}–${Math.round(r.km / (r.hill ? 32 : 45))} hours by road, depending on traffic.`]] });
  }
  return { list, b, rc };
}

function render(cfg, page, all) {
  const { b } = pages(cfg);
  const base = cfg.publicUrl || '';
  const url = `${base}/${page.slug}`;
  const faq = page.faq || [];
  const faqs = [...faq, ...[
    ['Are your prices final?', `Yes. Prices include 5% GST, fuel and driver. Tolls, parking and state entry tax are paid at actuals.`],
    ['Is the cab tracked?', 'Every Shubh-Travel Dzire has GPS and a dashcam. You get a live tracking link 20 minutes before pickup.'],
    ['How do I pay?', 'By UPI (GPay, PhonePe, Paytm, BHIM). A GST invoice is issued for every trip.']]];
  const ld = [
    { '@context': 'https://schema.org', '@type': 'TaxiService', name: page.h1, provider: { '@type': 'LocalBusiness', name: b.name, legalName: b.legalName, telephone: b.phone, email: b.email, url: base || undefined, image: `${base}/img/car/cab-1.webp`, priceRange: '₹₹',
      address: { '@type': 'PostalAddress', streetAddress: 'Tower B, 5th Avenue, Near City Plaza, Gaur City, Sector-4', addressLocality: 'Greater Noida West', addressRegion: 'Uttar Pradesh', postalCode: '201306', addressCountry: 'IN' } },
      areaServed: ['Delhi', 'Noida', 'Greater Noida', 'Gurugram', 'Ghaziabad', 'Faridabad'], ...(page.route ? { offers: { '@type': 'Offer', price: page.route.price, priceCurrency: 'INR', description: `One way Delhi NCR to ${page.route.to}, sedan, GST included` } } : {}) },
    { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: faqs.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) },
    { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name: b.name, item: `${base}/` }, { '@type': 'ListItem', position: 2, name: page.h1, item: url }] },
  ];
  const links = all.filter((x) => x.slug !== page.slug);
  return `<!doctype html><html lang="en-IN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(page.title)} | ${esc(b.name)}</title>
<meta name="description" content="${esc(page.desc)}"><meta name="keywords" content="${esc(page.kw)}">
<link rel="canonical" href="${esc(url)}"><meta name="robots" content="index,follow">
<meta property="og:type" content="website"><meta property="og:title" content="${esc(page.title)}"><meta property="og:description" content="${esc(page.desc)}"><meta property="og:url" content="${esc(url)}"><meta property="og:image" content="${esc(base)}/img/car/cab-1.webp"><meta property="og:locale" content="en_IN">
<meta name="theme-color" content="#3b1fd1"><link rel="icon" href="/icons/icon-192.png"><link rel="stylesheet" href="/css/app.css">
<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, '\\u003c')}</script></head>
<body><header class="topbar"><a class="logo" href="/"><img src="/icons/icon-192.png" alt="" width="34" height="34"><span>Shubh-<b>Travel</b></span></a>
<div class="seo-nav"><a href="/#/book">Book a Car</a><a href="/#/fares">Fares</a><a href="/airport-taxi-delhi">Airport taxi</a><a href="/outstation-cabs-delhi">Outstation</a><a href="/car-rental-with-driver-delhi-ncr">Hourly rental</a><a class="btn btn-sm btn-acc" href="tel:${esc(b.phone.replace(/[^+\d]/g, ''))}">📞 ${esc(b.phone)}</a></div></header>
<main><section class="my-hero"><div class="my-hero-in"><div><p class="small" style="opacity:.85"><a href="/" style="color:#fff">${esc(b.name)}</a> › ${esc(page.h1)}</p><h1>${esc(page.h1)}</h1><p style="opacity:.92">${esc(page.desc)}</p>
<p class="mt"><a class="btn btn-acc" href="${esc(page.cta[1])}">${esc(page.cta[0])} →</a></p></div></div></section>
<div class="wrap"><div class="grid g2 seo-grid"><article class="card"><h2 class="mb">${esc(page.h1)}</h2><p>${esc(page.intro)}</p>
<ul class="p-rules mt"><li>GPS-tracked AC Maruti Suzuki Dzire with dashcam</li><li>Police-verified, trained drivers</li><li>Prices include GST – the price you see is the price you pay</li><li>Live tracking link for your family</li><li>Pay by UPI, GST invoice for every trip</li></ul>
<a class="btn mt" href="${esc(page.cta[1])}">${esc(page.cta[0])} →</a></article>
<div class="card"><h2 class="mb">Prices <span class="small muted" style="font-weight:400">· GST included</span></h2>
<div class="price-list">${page.table.map(([k, v, href]) => `<div class="pl-row"><span class="pl-k">${esc(k)}${href ? ' <span class="pl-tag">one way</span>' : ''}</span><span class="pl-v">${esc(v)}</span>${href ? `<a class="pl-go" href="${esc(href)}" aria-label="Book ${esc(k)}">Book →</a>` : ''}</div>`).join('')}</div>
<img src="/img/car/cab-1-s.webp" alt="Shubh-Travel Maruti Suzuki Dzire taxi" width="520" height="335" loading="lazy" style="width:100%;height:auto;border-radius:12px;margin-top:14px"></div></div>
<section class="card mt"><h2 class="mb">Frequently asked questions</h2>${faqs.map(([q, a]) => `<h3 class="mt">${esc(q)}</h3><p>${esc(a)}</p>`).join('')}</section>
<section class="mt2"><h2 class="mb">Popular searches</h2><p class="small">${links.map((x) => `<a href="/${x.slug}">${esc(x.h1)}</a>`).join(' · ')}</p></section></div></main>
<footer class="footer"><div class="footer-grid"><div><div class="logo logo-foot"><span>Shubh-<b>Travel</b></span></div><p>${esc(b.tagline)}</p><p class="small">${esc(b.legalName || '')} · ${esc(b.address)}</p></div>
<div><h4>Book</h4><a href="/#/book">Online booking</a><a href="/#/fares">Fare chart</a><a href="/airport-taxi-delhi">Airport taxi</a></div>
<div><h4>Partner</h4><a href="/attach-car-with-shubh-travel">Attach your car</a><a href="/driver-jobs-delhi-ncr">Driver jobs</a></div>
<div><h4>Contact</h4><a href="tel:${esc(b.phone.replace(/[^+\d]/g, ''))}">${esc(b.phone)}</a><a href="mailto:${esc(b.email)}">${esc(b.email)}</a></div></div>
<p class="copy">© ${new Date().getFullYear()} Shubh-Travel. All rights reserved.</p></footer></body></html>`;
}

function register(app, cfg) {
  const { list } = pages(cfg);
  const slugs = new Map(list.map((p) => [p.slug, p]));
  const html = new Map();
  for (const p of list) {
    app.get('/' + p.slug, (req, res) => {
      if (!html.has(p.slug)) html.set(p.slug, render(cfg, p, list));
      res.set('Cache-Control', 'public, max-age=3600').type('html').send(html.get(p.slug));
    });
  }
  app.get('/robots.txt', (req, res) => res.type('text/plain').send(`User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /gps/\nSitemap: ${cfg.publicUrl || ''}/sitemap.xml\n`));
  app.get('/sitemap.xml', (req, res) => {
    const day = new Date().toISOString().slice(0, 10), base = cfg.publicUrl || '';
    const urls = [['', '1.0'], ...list.map((p) => [p.slug, p.route ? '0.8' : '0.9'])];
    res.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map(([s, pr]) => `  <url><loc>${base}/${s}</loc><lastmod>${day}</lastmod><changefreq>weekly</changefreq><priority>${pr}</priority></url>`).join('\n')}\n</urlset>\n`);
  });
  return [...slugs.keys()];
}

module.exports = { register, pages };
