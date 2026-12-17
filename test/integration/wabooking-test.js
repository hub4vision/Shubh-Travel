// WhatsApp self-serve booking engine: webhook verification + a full conversation that creates a booking.
// Usage: node wabooking-test.js <baseUrl> <mockGraphPort>
// The app server is started with WHATSAPP_TOKEN/PHONE_ID set and WHATSAPP_GRAPH_URL pointing at this mock,
// so the engine is "enabled" and its outgoing replies are captured here.
const http = require('http');
const B = process.argv[2], MOCK = Number(process.argv[3]);
const FROM = '919812345670';            // Meta sends country code + number
let fails = 0;
const ok = (c, m, extra) => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c || extra === undefined ? '' : '  → ' + JSON.stringify(extra).slice(0, 200))); if (!c) fails++; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const sent = [];
const mock = http.createServer((req, res) => {
  let body = ''; req.on('data', (d) => (body += d));
  req.on('end', () => { try { const o = JSON.parse(body); sent.push({ to: o.to, body: o.text?.body || '' }); } catch { /* ignore */ } res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('{"messages":[{"id":"wamid.x"}]}'); });
});

const incoming = (text) => fetch(B + '/api/whatsapp/webhook', {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ object: 'whatsapp_business_account', entry: [{ changes: [{ value: { messages: [{ from: FROM, type: 'text', id: 'wamid.' + Math.random(), text: { body: text } }] } }] }] }),
});
async function step(text) { const n = sent.length; await incoming(text); for (let i = 0; i < 20 && sent.length === n; i++) await wait(50); await wait(50); return (sent[sent.length - 1] || {}).body || ''; }

(async () => {
  await new Promise((r) => mock.listen(MOCK, r));

  // webhook verification (GET)
  let r = await fetch(`${B}/api/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=verifytok&hub.challenge=CHALLENGE123`);
  ok(r.status === 200 && (await r.text()) === 'CHALLENGE123', 'webhook GET returns the challenge for the right verify token');
  r = await fetch(`${B}/api/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=x`);
  ok(r.status === 403, 'webhook GET rejects a wrong verify token');

  // full one-way booking conversation
  ok(/Welcome/i.test(await step('hi')), 'greeting shows the menu');
  ok(/name/i.test(await step('1')), 'choosing 1 asks for the name');
  ok(/pickup/i.test(await step('Rahul Kumar')), 'name accepted → asks pickup');
  ok(/drop/i.test(await step('Connaught Place')), 'pickup resolved → asks drop');
  ok(/when|pickup/i.test(await step('Noida Sector 18')), 'drop resolved → asks when');
  ok(/passenger/i.test(await step('tomorrow 9am')), 'date accepted → asks passengers');
  const quote = await step('2');
  ok(/₹|confirm|YES/i.test(quote) && /\d/.test(quote), 'passengers → fare quote + confirm prompt', quote.slice(0, 80));
  const done = await step('yes');
  ok(/Booking ST[A-Z0-9]+/.test(done) && /\/#\/booking\//.test(done), 'YES creates the booking and sends a pay link', done.slice(0, 120));
  const id = (done.match(/Booking (ST[A-Z0-9]+)/) || [])[1];
  ok(!!id, 'booking id present in the confirmation', id);

  // status lookup by booking ID (only for the number that booked it)
  const st = await step(id);
  ok(/Booking ST/.test(st) && /Status/i.test(st), 'sending a booking ID returns its status', st.slice(0, 80));
  ok(/couldn't find/i.test(await step('ST000000XY')), 'an unknown booking ID is handled');

  // hourly rental: full self-serve flow
  await step('hi'); await step('4'); await step('Meena Rao');
  ok(/package/i.test(await step('Connaught Place')), 'rental: pickup resolved → asks for a package');
  ok(/when|pickup/i.test(await step('3')), 'rental: package chosen → asks when');
  await step('tomorrow 10am');
  ok(/₹|YES|confirm/i.test(await step('2')), 'rental: fare quote shown');
  ok(/Booking ST/.test(await step('yes')), 'rental: booking created');

  // option 0 forwards to the team
  await step('hi');
  ok(/team will contact|call/i.test(await step('0')), 'option 0 forwards to the team');

  // bad date is re-asked
  await step('hi'); await step('1'); await step('Asha'); await step('Connaught Place'); await step('Noida Sector 18');
  ok(/didn't get|try/i.test(await step('banana')), 'unparseable date is politely re-asked');

  // "DD/MM HH:MM" (the format the bot itself suggests) is accepted — regression for the year/time clash
  const tmr = new Date(Date.now() + 330 * 60000 + 86400000);           // tomorrow, IST
  const ddmm = `${tmr.getUTCDate()}/${tmr.getUTCMonth() + 1} 14:00`;
  await step('hi'); await step('1'); await step('Vik'); await step('Connaught Place'); await step('Noida Sector 18');
  ok(/passenger/i.test(await step(ddmm)), '"DD/MM HH:MM" date accepted → asks passengers', ddmm);

  mock.close();
  console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
