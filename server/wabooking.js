// WhatsApp self-serve booking engine. Meta Cloud API webhook + a conversation state machine that reuses the
// existing trip parser, fare engine and booking creation, then sends a payment link. Enabled only when the Meta
// WhatsApp token + phone id are set; otherwise the routes reply 503 (the rest of the site is unaffected).
// One conversation state row per customer phone lives in wa_sessions.
const crypto = require('crypto');

const inr = (n) => '₹' + Number(n || 0).toLocaleString('en-IN');
const TERMS = { T1: 'T1', T2: 'T2', T3: 'T3' };

function register(app, deps) {
  const { cfg, db, geo, parseTrip, quote, createWaBooking, sendWhatsAppText, notifyOwner, baseUrl, nowIso, phoneHash, statusLabels } = deps;
  const wa = cfg.whatsappMeta;
  const enabled = () => !!(wa.token && wa.phoneId);
  const biz = cfg.business;
  const packages = cfg.rateCard.dzire.rentalPackages;
  const PKG_PROMPT = 'Choose an hourly package (reply with the number):\n' + packages.map((p, i) => `*${i + 1}* ${p.hours}h / ${p.km}km — ${inr(p.price)}`).join('\n');

  const getS = (p) => { const r = db.prepare('SELECT state, data_json FROM wa_sessions WHERE phone=?').get(p); return r ? { state: r.state, data: JSON.parse(r.data_json) } : null; };
  const setS = (p, state, data) => db.prepare(`INSERT INTO wa_sessions (phone,state,data_json,updated_at) VALUES (?,?,?,?)
    ON CONFLICT(phone) DO UPDATE SET state=excluded.state, data_json=excluded.data_json, updated_at=excluded.updated_at`).run(p, state, JSON.stringify(data || {}), nowIso());
  const clearS = (p) => db.prepare('DELETE FROM wa_sessions WHERE phone=?').run(p);

  const WELCOME = `🚖 *Welcome to ${biz.name}!* Book a GPS-tracked cab across Delhi NCR.\n\nReply with a number:\n*1* One-way trip\n*2* Round trip\n*3* Airport transfer\n*4* Hourly rental\n\nType *0* to talk to our team, or *cancel* any time.\n_Already booked? Send your booking ID (e.g. ST261210ABC123) to check its status._`;

  // Parse a date/time the customer typed, in IST. Accepts "today 5pm", "tomorrow 9:30 am", "15/12 09:00", "15-12 9am".
  function parseWhen(text) {
    const t = String(text || '').trim().toLowerCase();
    const istNow = new Date(Date.now() + 330 * 60000);
    let y = istNow.getUTCFullYear(), mo = istNow.getUTCMonth() + 1, d = istNow.getUTCDate(), rest = t;
    if (/^(today|tdy|aaj)\b/.test(t)) rest = t.replace(/^(today|tdy|aaj)\b/, '').trim();
    else if (/^(tomorrow|tom|tmrw|kal)\b/.test(t)) { const dd = new Date(Date.UTC(y, mo - 1, d + 1)); y = dd.getUTCFullYear(); mo = dd.getUTCMonth() + 1; d = dd.getUTCDate(); rest = t.replace(/^(tomorrow|tom|tmrw|kal)\b/, '').trim(); }
    else { const m = t.match(/^(\d{1,2})[\/\-.](\d{1,2})(?:[\/\-.](\d{2,4}))?/); if (m) { d = +m[1]; mo = +m[2]; if (m[3]) y = +m[3] < 100 ? 2000 + +m[3] : +m[3]; rest = t.slice(m[0].length).trim(); } }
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
      : data.tripType === 'rental'
        ? { tripType: 'rental', from: data.from, rentalPackage: data.rentalPackage, pickupAt: data.pickupAt, luggage: {} }
        : { tripType: data.tripType, from: data.from, to: data.to, days: data.days || 1, pickupAt: data.pickupAt, luggage: {} };
    const trip = parseTrip(body);
    const q = await quote(trip, pax);
    return { trip, fare: q.fare, route: q.route };
  }

  function summary(data, pax, total) {
    const pkg = data.tripType === 'rental' ? packages.find((p) => p.key === data.rentalPackage) : null;
    const route = data.tripType === 'airport'
      ? (data.airportDir === 'to' ? `${data.city.name} → Airport ${data.terminal}` : `Airport ${data.terminal} → ${data.city.name}`)
      : data.tripType === 'rental' ? `${data.from.name} · ${pkg.hours}h / ${pkg.km}km`
        : `${data.from.name} → ${data.to.name}`;
    const type = { oneway: 'One-way', roundtrip: `Round trip (${data.days} day${data.days > 1 ? 's' : ''})`, airport: 'Airport transfer', rental: 'Hourly rental' }[data.tripType];
    return `*Please confirm your booking:*\n\n🚖 ${type}\n📍 ${route}\n🕒 ${istStr(data.pickupAt)}\n👥 ${pax} passenger${pax > 1 ? 's' : ''}\n💰 *${inr(total)}* (incl. GST)\n\nReply *YES* to confirm, or *NO* to cancel.`;
  }

  async function toHuman(phone, why, say) {
    await notifyOwner(`WhatsApp enquiry – ${biz.name}`, `WhatsApp enquiry from +91${phone}: ${why}`);
    clearS(phone);
    return say(`Thanks! Our team will contact you shortly. You can also call us at ${biz.officePhone || biz.phone}.`);
  }

  // Reply with the status of a booking (only to the number that booked it).
  function bookingStatus(phone, id, say) {
    const bk = db.prepare('SELECT id, status, total, payment_status, phone_hash, invoice_no FROM bookings WHERE id = ?').get(id);
    if (!bk || bk.phone_hash !== phoneHash(phone)) return say(`I couldn't find booking ${id} under this number. Send *hi* to make a new booking.`);
    let msg = `*Booking ${bk.id}*\nStatus: ${statusLabels[bk.status] || bk.status}\nFare: ${inr(bk.total)}`;
    if (['payment_pending', 'payment_review'].includes(bk.status)) msg += `\n\nPay here to confirm your cab:\n${baseUrl()}/#/booking/${bk.id}`;
    if (bk.invoice_no) msg += `\nInvoice: ${bk.invoice_no}`;
    return say(msg);
  }

  async function handle(phone, textRaw, say) {
    const text = String(textRaw || '').trim();
    const low = text.toLowerCase();
    if (low === 'cancel' || low === 'stop') { clearS(phone); return say('Cancelled. Send *hi* whenever you want to book.'); }
    const idm = text.match(/^(ST[A-Z0-9]{6,})$/i);          // a booking ID anytime → status lookup
    if (idm) return bookingStatus(phone, idm[1].toUpperCase(), say);
    let s = getS(phone);
    if (!s || ['hi', 'hello', 'hey', 'menu', 'start', 'book', 'namaste'].includes(low)) { setS(phone, 'menu', {}); return say(WELCOME); }
    const d = s.data;

    switch (s.state) {
      case 'menu': {
        if (low === '0') return toHuman(phone, 'wants to talk to the team', say);
        const tt = { 1: 'oneway', 2: 'roundtrip', 3: 'airport', 4: 'rental' }[low];
        if (!tt) return say('Please reply *1*, *2*, *3*, *4* or *0*.');
        setS(phone, 'ask_name', { tripType: tt });
        return say('Great! What name should the booking be under?');
      }
      case 'ask_name': {
        if (text.length < 2) return say('Please type your name.');
        d.name = text.slice(0, 60);
        if (d.tripType === 'airport') { setS(phone, 'air_dir', d); return say(`Thanks ${d.name}! Is it *TO* the airport or *FROM* the airport? Reply *to* or *from*.`); }
        setS(phone, 'ask_pickup', d);
        return say(`Thanks ${d.name}! What is your *pickup* location? (area, landmark, e.g. "Noida Sector 18")`);
      }
      case 'ask_pickup': {
        const p = await place(text); if (!p) return say("I couldn't find that place. Please type the pickup area again.");
        d.from = p;
        if (d.tripType === 'rental') { setS(phone, 'ask_rental_pkg', d); return say(`Pickup: *${p.name}*.\n${PKG_PROMPT}`); }
        setS(phone, 'ask_drop', d);
        return say(`Pickup: *${p.name}*.\nWhere to? Type the *drop* location (e.g. "Agra", "Gurugram").`);
      }
      case 'ask_rental_pkg': {
        const pk = packages[parseInt(text, 10) - 1]; if (!pk) return say(`Please reply with the package number.\n${PKG_PROMPT}`);
        d.rentalPackage = pk.key; setS(phone, 'ask_when', d);
        return say(`${pk.hours}h / ${pk.km}km selected.\nWhen is the pickup? (e.g. "tomorrow 9am" or "15/12 09:00")`);
      }
      case 'ask_drop': {
        const p = await place(text); if (!p) return say("I couldn't find that place. Please type the drop location again.");
        d.to = p;
        if (d.tripType === 'roundtrip') { setS(phone, 'ask_days', d); return say(`Drop: *${p.name}*.\nHow many days is the round trip? (e.g. *2*)`); }
        setS(phone, 'ask_when', d);
        return say(`Drop: *${p.name}*.\nWhen is the pickup? (e.g. "tomorrow 9am" or "15/12 09:00")`);
      }
      case 'ask_days': {
        const n = parseInt(text, 10); if (!(n >= 1 && n <= 15)) return say('Please reply with the number of days (1–15).');
        d.days = n; setS(phone, 'ask_when', d);
        return say('When is the pickup? (e.g. "tomorrow 9am" or "15/12 09:00")');
      }
      case 'air_dir': {
        if (low !== 'to' && low !== 'from') return say('Reply *to* (going to the airport) or *from* (coming from the airport).');
        d.airportDir = low; setS(phone, 'air_term', d);
        return say('Which terminal? Reply *T1*, *T2* or *T3*.');
      }
      case 'air_term': {
        const term = TERMS[text.toUpperCase().replace(/\s/g, '')]; if (!term) return say('Reply *T1*, *T2* or *T3*.');
        d.terminal = term; setS(phone, 'air_city', d);
        return say(`Terminal ${term}. What is the ${d.airportDir === 'to' ? 'pickup' : 'drop'} address in Delhi NCR?`);
      }
      case 'air_city': {
        const p = await place(text); if (!p) return say("I couldn't find that place. Please type the Delhi NCR address again.");
        d.city = p; setS(phone, 'ask_when', d);
        return say(`${p.name}.\nWhen is the pickup? (e.g. "tomorrow 9am" or "15/12 09:00")`);
      }
      case 'ask_when': {
        const iso = parseWhen(text); if (!iso) return say('Sorry, I didn\'t get the date/time. Try "tomorrow 9am" or "15/12 09:00".');
        d.pickupAt = iso; setS(phone, 'ask_pax', d);
        return say('How many passengers? (1–4)');
      }
      case 'ask_pax': {
        const n = parseInt(text, 10); if (!(n >= 1 && n <= 4)) return say('Please reply with the number of passengers (1–4).');
        d.pax = n;
        try {
          const { fare } = await priceIt(d, n); d.total = fare.total;
          setS(phone, 'confirm', d);
          return say(summary(d, n, fare.total));
        } catch (e) {
          setS(phone, d.tripType === 'airport' ? 'air_city' : 'ask_pickup', { tripType: d.tripType, name: d.name, airportDir: d.airportDir, terminal: d.terminal });
          return say(`Sorry — ${e.message}\nLet's try again. ${d.tripType === 'airport' ? 'Type the Delhi NCR address.' : 'Type the pickup location.'}`);
        }
      }
      case 'confirm': {
        if (low === 'no' || low === 'n') { clearS(phone); return say('No problem, cancelled. Send *hi* to start again.'); }
        if (low !== 'yes' && low !== 'y') return say('Reply *YES* to confirm or *NO* to cancel.');
        try {
          const { trip, fare, route } = await priceIt(d, d.pax);
          const b = await createWaBooking({ name: d.name, phone, email: '', trip, fare, route, pax: d.pax });
          clearS(phone);
          await notifyOwner(`New WhatsApp booking ${b.id} – ${biz.name}`, `WhatsApp booking ${b.id}: ${d.name}, +91${phone}. ${inr(b.total)}. Awaiting payment.`);
          return say(`✅ *Booking ${b.id} created!* Total *${inr(b.total)}*.\n\nTap to pay securely and confirm your cab:\n${baseUrl()}/#/booking/${b.id}\n\nAfter payment your booking is confirmed and you'll get a GST invoice. Questions? Call ${biz.officePhone || biz.phone}.`);
        } catch (e) {
          console.error('[wa] booking failed', e.message); clearS(phone);
          return say(`Sorry, something went wrong creating the booking. Please call us at ${biz.officePhone || biz.phone} and we'll help.`);
        }
      }
      default: { setS(phone, 'menu', {}); return say(WELCOME); }
    }
  }

  // Run one incoming message through the engine. simulate:true returns the replies instead of sending them.
  async function _run(phone, text, { simulate } = {}) {
    const replies = [];
    const say = (t) => { replies.push(t); if (!simulate) sendWhatsAppText(phone, t).catch(() => {}); };
    await handle(phone, text, say);
    return replies;
  }
  // Serialize messages per phone so quick successive messages don't race on the same conversation state.
  const chains = new Map();
  function run(phone, text, opts) {
    const prev = chains.get(phone) || Promise.resolve();
    const cur = prev.then(() => _run(phone, text, opts), () => _run(phone, text, opts));
    const guard = cur.catch(() => {});
    chains.set(phone, guard);
    guard.then(() => { if (chains.get(phone) === guard) chains.delete(phone); });
    return cur;
  }

  // Dev-only WhatsApp booking simulator — chat with the real engine locally, no Meta API needed. Never exposed in production.
  if (cfg.devMode) {
    const SIM_HTML = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>WhatsApp booking simulator — ${biz.name}</title>
<style>*{box-sizing:border-box}body{margin:0;font-family:system-ui,Segoe UI,Roboto,Arial,sans-serif;background:#e5ddd5;height:100vh;display:flex;flex-direction:column}
header{background:#075e54;color:#fff;padding:12px 16px}header b{font-size:1rem}header span{opacity:.8;font-size:.8rem}
#chat{flex:1;overflow:auto;padding:16px;display:flex;flex-direction:column;gap:8px}
.msg{max-width:78%;padding:8px 12px;border-radius:10px;white-space:pre-wrap;line-height:1.35;font-size:.92rem;box-shadow:0 1px 1px #0001}
.msg.bot{align-self:flex-start;background:#fff}.msg.me{align-self:flex-end;background:#dcf8c6}
form{display:flex;gap:8px;padding:10px;background:#f0f0f0}
input{flex:1;padding:11px 14px;border:1px solid #ccc;border-radius:22px;font-size:1rem}
button{background:#075e54;color:#fff;border:0;border-radius:22px;padding:0 20px;font-weight:600;cursor:pointer}</style></head>
<body><header><b>🧪 ${biz.name} — WhatsApp booking simulator</b><br><span>Dev only · runs the real booking engine · no messages are sent</span></header>
<div id="chat"></div><form id="f"><input id="m" placeholder="Type a message… start with 'hi'" autocomplete="off" autofocus><button>Send</button></form>
<script>
const phone=String(Math.floor(9000000000+Math.random()*1e9));
const chat=document.getElementById('chat');
const fmt=(t)=>t.replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c])).replace(/\\*(.+?)\\*/g,'<b>$1</b>').replace(/(https?:\\/\\/\\S+)/g,'<a href="$1" target="_blank">$1</a>');
function add(t,who){const d=document.createElement('div');d.className='msg '+who;d.innerHTML=fmt(t);chat.appendChild(d);chat.scrollTop=chat.scrollHeight;}
document.getElementById('f').onsubmit=async(e)=>{e.preventDefault();const i=document.getElementById('m');const t=i.value.trim();if(!t)return;i.value='';add(t,'me');
 try{const r=await fetch('/api/wa-sim',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({phone,text:t})});const j=await r.json();(j.replies||['[no reply]']).forEach(x=>add(x,'bot'));}catch(err){add('[error] '+err,'bot');}};
add('👋 This is a test of the WhatsApp booking engine. Send *hi* to begin.\\nYour test number: '+phone,'bot');
</script></body></html>`;
    app.post('/api/wa-sim', async (req, res) => {
      try {
        const phone = String((req.body && req.body.phone) || '9800000001').replace(/\D/g, '').slice(-10).padStart(10, '9');
        res.json({ replies: await run(phone, String((req.body && req.body.text) || ''), { simulate: true }) });
      } catch (e) { res.status(500).json({ error: e.message }); }
    });
    app.get('/api/wa-sim', (_req, res) => res.type('html').set('Content-Security-Policy', "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'").send(SIM_HTML));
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
          if (phone.length === 10) run(phone, m.text?.body).catch((err) => console.error('[wa] handle', err.message));
        }
      }
    } catch (e) { console.error('[wa] webhook parse', e.message); }
  });
}

module.exports = { register, enabled: (cfg) => !!(cfg.whatsappMeta.token && cfg.whatsappMeta.phoneId) };
