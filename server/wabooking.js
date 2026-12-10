// WhatsApp self-serve booking engine. Meta Cloud API webhook + a conversation state machine that reuses the
// existing trip parser, fare engine and booking creation, then sends a payment link. Enabled only when the Meta
// WhatsApp token + phone id are set; otherwise the routes reply 503 (the rest of the site is unaffected).
// One conversation state row per customer phone lives in wa_sessions.
const crypto = require('crypto');

const inr = (n) => '₹' + Number(n || 0).toLocaleString('en-IN');
const TERMS = { T1: 'T1', T2: 'T2', T3: 'T3' };

function register(app, deps) {
  const { cfg, db, geo, parseTrip, quote, createWaBooking, sendWhatsAppText, notifyOwner, baseUrl, nowIso } = deps;
  const wa = cfg.whatsappMeta;
  const enabled = () => !!(wa.token && wa.phoneId);
  const biz = cfg.business;

  const getS = (p) => { const r = db.prepare('SELECT state, data_json FROM wa_sessions WHERE phone=?').get(p); return r ? { state: r.state, data: JSON.parse(r.data_json) } : null; };
  const setS = (p, state, data) => db.prepare(`INSERT INTO wa_sessions (phone,state,data_json,updated_at) VALUES (?,?,?,?)
    ON CONFLICT(phone) DO UPDATE SET state=excluded.state, data_json=excluded.data_json, updated_at=excluded.updated_at`).run(p, state, JSON.stringify(data || {}), nowIso());
  const clearS = (p) => db.prepare('DELETE FROM wa_sessions WHERE phone=?').run(p);
  const say = (p, t) => sendWhatsAppText(p, t).catch(() => {});

  const WELCOME = `🚖 *Welcome to ${biz.name}!* Book a GPS-tracked cab across Delhi NCR.\n\nReply with a number:\n*1* One-way trip\n*2* Round trip\n*3* Airport transfer\n*4* Hourly rental\n\nType *0* to talk to our team, or *cancel* any time.`;

  // Parse a date/time the customer typed, in IST. Accepts "today 5pm", "tomorrow 9:30 am", "15/12 09:00", "15-12 9am".
  function parseWhen(text) {
    const t = String(text || '').trim().toLowerCase();
    const istNow = new Date(Date.now() + 330 * 60000);
    let y = istNow.getUTCFullYear(), mo = istNow.getUTCMonth() + 1, d = istNow.getUTCDate(), rest = t;
    if (/^(today|tdy|aaj)\b/.test(t)) rest = t.replace(/^(today|tdy|aaj)\b/, '').trim();
    else if (/^(tomorrow|tom|tmrw|kal)\b/.test(t)) { const dd = new Date(Date.UTC(y, mo - 1, d + 1)); y = dd.getUTCFullYear(); mo = dd.getUTCMonth() + 1; d = dd.getUTCDate(); rest = t.replace(/^(tomorrow|tom|tmrw|kal)\b/, '').trim(); }
    else { const m = t.match(/^(\d{1,2})[\/\-. ](\d{1,2})(?:[\/\-. ](\d{2,4}))?/); if (m) { d = +m[1]; mo = +m[2]; if (m[3]) y = +m[3] < 100 ? 2000 + +m[3] : +m[3]; rest = t.slice(m[0].length).trim(); } }
    const tm = rest.match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/);
    if (!tm) return null;
    let hh = +tm[1]; const mm = tm[2] ? +tm[2] : 0, ap = tm[3];
    if (ap === 'pm' && hh < 12) hh += 12; if (ap === 'am' && hh === 12) hh = 0;
    if (hh > 23 || mm > 59 || d < 1 || d > 31 || mo < 1 || mo > 12) return null;
    const iso = `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}T${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00+05:30`;
    return isNaN(new Date(iso)) ? null : iso;
  }
  const istStr = (iso) => new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true });

  async function place(text) { const r = await geo.searchPlaces(text); return r && r.length ? { name: r[0].name, lat: r[0].lat, lng: r[0].lng } : null; }

  // Build the body parseTrip expects, from the collected session data, then quote.
  async function priceIt(data, pax) {
    const body = data.tripType === 'airport'
      ? { tripType: 'airport', airportDir: data.airportDir, terminal: data.terminal, flight: '', pickupAt: data.pickupAt, luggage: {}, ...(data.airportDir === 'to' ? { from: data.city } : { to: data.city }) }
      : { tripType: data.tripType, from: data.from, to: data.to, days: data.days || 1, pickupAt: data.pickupAt, luggage: {} };
    const trip = parseTrip(body);
    const q = await quote(trip, pax);
    return { trip, fare: q.fare, route: q.route };
  }

  function summary(data, pax, total) {
    const route = data.tripType === 'airport'
      ? (data.airportDir === 'to' ? `${data.city.name} → Airport ${data.terminal}` : `Airport ${data.terminal} → ${data.city.name}`)
      : `${data.from.name} → ${data.to.name}`;
    const type = { oneway: 'One-way', roundtrip: `Round trip (${data.days} day${data.days > 1 ? 's' : ''})`, airport: 'Airport transfer' }[data.tripType];
    return `*Please confirm your booking:*\n\n🚖 ${type}\n📍 ${route}\n🕒 ${istStr(data.pickupAt)}\n👥 ${pax} passenger${pax > 1 ? 's' : ''}\n💰 *${inr(total)}* (incl. GST)\n\nReply *YES* to confirm, or *NO* to cancel.`;
  }

  async function toHuman(phone, why) {
    await notifyOwner(`WhatsApp enquiry – ${biz.name}`, `WhatsApp enquiry from +91${phone}: ${why}`);
    clearS(phone);
    return say(phone, `Thanks! Our team will contact you shortly. You can also call us at ${biz.officePhone || biz.phone}.`);
  }

  async function handle(phone, textRaw) {
    const text = String(textRaw || '').trim();
    const low = text.toLowerCase();
    if (low === 'cancel' || low === 'stop') { clearS(phone); return say(phone, 'Cancelled. Send *hi* whenever you want to book.'); }
    let s = getS(phone);
    if (!s || ['hi', 'hello', 'hey', 'menu', 'start', 'book', 'namaste'].includes(low)) { setS(phone, 'menu', {}); return say(phone, WELCOME); }
    const d = s.data;

    switch (s.state) {
      case 'menu': {
        if (low === '0') return toHuman(phone, 'wants to talk to the team');
        if (low === '4' || low.includes('rental') || low.includes('hourly')) return toHuman(phone, 'hourly rental enquiry');
        const tt = { 1: 'oneway', 2: 'roundtrip', 3: 'airport' }[low];
        if (!tt) return say(phone, 'Please reply *1*, *2*, *3*, *4* or *0*.');
        setS(phone, 'ask_name', { tripType: tt });
        return say(phone, 'Great! What name should the booking be under?');
      }
      case 'ask_name': {
        if (text.length < 2) return say(phone, 'Please type your name.');
        d.name = text.slice(0, 60);
        if (d.tripType === 'airport') { setS(phone, 'air_dir', d); return say(phone, `Thanks ${d.name}! Is it *TO* the airport or *FROM* the airport? Reply *to* or *from*.`); }
        setS(phone, 'ask_pickup', d);
        return say(phone, `Thanks ${d.name}! What is your *pickup* location? (area, landmark, e.g. "Noida Sector 18")`);
      }
      case 'ask_pickup': {
        const p = await place(text); if (!p) return say(phone, "I couldn't find that place. Please type the pickup area again.");
        d.from = p; setS(phone, 'ask_drop', d);
        return say(phone, `Pickup: *${p.name}*.\nWhere to? Type the *drop* location (e.g. "Agra", "Gurugram").`);
      }
      case 'ask_drop': {
        const p = await place(text); if (!p) return say(phone, "I couldn't find that place. Please type the drop location again.");
        d.to = p;
        if (d.tripType === 'roundtrip') { setS(phone, 'ask_days', d); return say(phone, `Drop: *${p.name}*.\nHow many days is the round trip? (e.g. *2*)`); }
        setS(phone, 'ask_when', d);
        return say(phone, `Drop: *${p.name}*.\nWhen is the pickup? (e.g. "tomorrow 9am" or "15/12 09:00")`);
      }
      case 'ask_days': {
        const n = parseInt(text, 10); if (!(n >= 1 && n <= 15)) return say(phone, 'Please reply with the number of days (1–15).');
        d.days = n; setS(phone, 'ask_when', d);
        return say(phone, 'When is the pickup? (e.g. "tomorrow 9am" or "15/12 09:00")');
      }
      case 'air_dir': {
        if (low !== 'to' && low !== 'from') return say(phone, 'Reply *to* (going to the airport) or *from* (coming from the airport).');
        d.airportDir = low; setS(phone, 'air_term', d);
        return say(phone, 'Which terminal? Reply *T1*, *T2* or *T3*.');
      }
      case 'air_term': {
        const term = TERMS[text.toUpperCase().replace(/\s/g, '')]; if (!term) return say(phone, 'Reply *T1*, *T2* or *T3*.');
        d.terminal = term; setS(phone, 'air_city', d);
        return say(phone, `Terminal ${term}. What is the ${d.airportDir === 'to' ? 'pickup' : 'drop'} address in Delhi NCR?`);
      }
      case 'air_city': {
        const p = await place(text); if (!p) return say(phone, "I couldn't find that place. Please type the Delhi NCR address again.");
        d.city = p; setS(phone, 'ask_when', d);
        return say(phone, `${p.name}.\nWhen is the pickup? (e.g. "tomorrow 9am" or "15/12 09:00")`);
      }
      case 'ask_when': {
        const iso = parseWhen(text); if (!iso) return say(phone, 'Sorry, I didn\'t get the date/time. Try "tomorrow 9am" or "15/12 09:00".');
        d.pickupAt = iso; setS(phone, 'ask_pax', d);
        return say(phone, 'How many passengers? (1–4)');
      }
      case 'ask_pax': {
        const n = parseInt(text, 10); if (!(n >= 1 && n <= 4)) return say(phone, 'Please reply with the number of passengers (1–4).');
        d.pax = n;
        try {
          const { fare } = await priceIt(d, n); d.total = fare.total;
          setS(phone, 'confirm', d);
          return say(phone, summary(d, n, fare.total));
        } catch (e) {
          setS(phone, d.tripType === 'airport' ? 'air_city' : 'ask_pickup', { tripType: d.tripType, name: d.name, airportDir: d.airportDir, terminal: d.terminal });
          return say(phone, `Sorry — ${e.message}\nLet's try again. ${d.tripType === 'airport' ? 'Type the Delhi NCR address.' : 'Type the pickup location.'}`);
        }
      }
      case 'confirm': {
        if (low === 'no' || low === 'n') { clearS(phone); return say(phone, 'No problem, cancelled. Send *hi* to start again.'); }
        if (low !== 'yes' && low !== 'y') return say(phone, 'Reply *YES* to confirm or *NO* to cancel.');
        try {
          const { trip, fare, route } = await priceIt(d, d.pax);
          const b = await createWaBooking({ name: d.name, phone, email: '', trip, fare, route, pax: d.pax });
          clearS(phone);
          await notifyOwner(`New WhatsApp booking ${b.id} – ${biz.name}`, `WhatsApp booking ${b.id}: ${d.name}, +91${phone}. ${inr(b.total)}. Awaiting payment.`);
          return say(phone, `✅ *Booking ${b.id} created!* Total *${inr(b.total)}*.\n\nTap to pay securely and confirm your cab:\n${baseUrl()}/#/booking/${b.id}\n\nAfter payment your booking is confirmed and you'll get a GST invoice. Questions? Call ${biz.officePhone || biz.phone}.`);
        } catch (e) {
          console.error('[wa] booking failed', e.message); clearS(phone);
          return say(phone, `Sorry, something went wrong creating the booking. Please call us at ${biz.officePhone || biz.phone} and we'll help.`);
        }
      }
      default: { setS(phone, 'menu', {}); return say(phone, WELCOME); }
    }
  }

  // --- webhook ---
  app.get('/api/whatsapp/webhook', (req, res) => {
    if (req.query['hub.mode'] === 'subscribe' && wa.verifyToken && req.query['hub.verify_token'] === wa.verifyToken) return res.status(200).send(String(req.query['hub.challenge'] || ''));
    res.sendStatus(403);
  });
  app.post('/api/whatsapp/webhook', (req, res) => {
    if (!enabled()) return res.sendStatus(503);
    if (wa.appSecret) {
      const sig = req.get('X-Hub-Signature-256') || '';
      const exp = 'sha256=' + crypto.createHmac('sha256', wa.appSecret).update(req.rawBody || Buffer.from('')).digest('hex');
      const a = Buffer.from(exp), b = Buffer.from(sig);
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return res.sendStatus(401);
    }
    res.sendStatus(200); // acknowledge immediately; process after
    try {
      for (const e of (req.body.entry || [])) for (const ch of (e.changes || [])) {
        for (const m of (ch.value?.messages || [])) {
          if (m.type !== 'text' || !m.from) continue;
          const phone = String(m.from).replace(/\D/g, '').replace(/^91/, '').slice(-10);
          if (phone.length === 10) handle(phone, m.text?.body).catch((err) => console.error('[wa] handle', err.message));
        }
      }
    } catch (e) { console.error('[wa] webhook parse', e.message); }
  });
}

module.exports = { register, enabled: (cfg) => !!(cfg.whatsappMeta.token && cfg.whatsappMeta.phoneId) };
