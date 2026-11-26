// AI chat + office assistant against a MOCK Claude API (no key, no cost).
// Usage: node ai-test.js <aiServerUrl> <noAiServerUrl> <mockPort>
// The AI server must run with ANTHROPIC_API_KEY=test and ANTHROPIC_BASE_URL=http://localhost:<mockPort>.
const http = require('http');
const [A, N, MOCK] = [process.argv[2], process.argv[3], +process.argv[4]];
let fails = 0;
const ok = (c, m, x) => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c || x === undefined ? '' : '  → ' + JSON.stringify(x).slice(0, 300))); if (!c) fails++; };
const j = async (base, p, o = {}) => {
  const r = await fetch(base + p, { method: o.method || 'GET', headers: { 'Content-Type': 'application/json', ...(o.t ? { Authorization: 'Bearer ' + o.t } : {}) }, body: o.body ? JSON.stringify(o.body) : undefined });
  return { s: r.status, d: await r.json().catch(() => null) };
};
const tomorrow = (() => { const d = new Date(Date.now() + 2 * 864e5 + 5.5 * 3600e3); return d.toISOString().slice(0, 10); })();

// ---- mock Claude API: answers by scenario keyword in the last user text, records every request ----
const seen = [];
const msg = (content, stop_reason) => ({ id: 'msg_' + seen.length, type: 'message', role: 'assistant', model: 'claude-opus-5-5', content, stop_reason, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 10 } });
const lastUserText = (body) => { for (let i = body.messages.length - 1; i >= 0; i--) { const m = body.messages[i]; if (m.role !== 'user') continue; const c = Array.isArray(m.content) ? m.content : [{ type: 'text', text: m.content }]; const t = c.filter((x) => x.type === 'text').map((x) => x.text).join(' '); if (t) return t; } return ''; };
const toolResults = (body) => { const m = body.messages[body.messages.length - 1]; return Array.isArray(m.content) ? m.content.filter((x) => x.type === 'tool_result') : []; };
const mock = http.createServer((req, res) => {
  let raw = ''; req.on('data', (c) => (raw += c)); req.on('end', () => {
    const body = JSON.parse(raw || '{}'); seen.push({ url: req.url, headers: req.headers, body });
    const q = lastUserText(body), tr = toolResults(body);
    let out;
    if (tr.length) {                                           // second turn: echo what the tool returned
      const r = tr[0]; const data = r.is_error ? { error: r.content } : JSON.parse(r.content);
      out = msg([{ type: 'text', text: r.is_error ? `Tool error: ${r.content}` : `RESULT ${JSON.stringify(data).slice(0, 1500)}` }], 'end_turn');
    } else if (/AGRA/.test(q)) out = msg([{ type: 'tool_use', id: 'tu1', name: 'get_fare_quote', input: { trip_type: 'one_way', from: 'Noida Sector 18', to: 'Agra', pickup_time: `${tomorrow} 07:00`, passengers: 2 } }], 'tool_use');
    else if (/AIRPORT/.test(q)) out = msg([{ type: 'tool_use', id: 'tu2', name: 'get_fare_quote', input: { trip_type: 'airport_pickup', terminal: 'T1', to: 'Connaught Place', pickup_time: `${tomorrow} 23:15` } }], 'tool_use');
    else if (/STATUS/.test(q)) out = msg([{ type: 'tool_use', id: 'tu3', name: 'get_booking_status', input: { booking_id: 'ST000000000000', mobile_last4: '1234' } }], 'tool_use');
    else if (/FARAWAY/.test(q)) out = msg([{ type: 'tool_use', id: 'tu4', name: 'get_fare_quote', input: { trip_type: 'one_way', from: 'Agra', to: 'Noida Sector 18', pickup_time: `${tomorrow} 10:00` } }], 'tool_use');
    else if (/REFUSE/.test(q)) out = msg([], 'refusal');
    else if (/SUMMARY/.test(q)) out = msg([{ type: 'tool_use', id: 'tu5', name: 'dashboard_summary', input: {} }], 'tool_use');
    else if (/VISITORS/.test(q)) out = msg([{ type: 'tool_use', id: 'tu6', name: 'visitor_summary', input: { days: 7 } }], 'tool_use');
    else if (/BROKEN/.test(q)) { res.writeHead(500, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ type: 'error', error: { type: 'api_error', message: 'boom' } })); }
    else out = msg([{ type: 'text', text: 'Namaste! How can I help?' }], 'end_turn');
    res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(out));
  });
}).listen(MOCK);

(async () => {
  // switched off without a key
  let r = await j(N, '/api/config'); ok(r.d?.ai?.chat === false, 'no API key → AI chat off in config');
  r = await j(N, '/api/ai/chat', { method: 'POST', body: { messages: [{ role: 'user', text: 'hi' }] } }); ok(r.s === 503 && r.d.ai === false, 'no API key → /api/ai/chat 503 (page falls back to automatic answers)');
  r = await j(A, '/api/config'); ok(r.d?.ai?.chat === true, 'with API key → AI chat on in config');

  // customer chat: live fare through the tool
  r = await j(A, '/api/ai/chat', { method: 'POST', body: { messages: [{ role: 'assistant', text: 'Hello!' }, { role: 'user', text: 'Fare for AGRA tomorrow 7 am for 2?' }] } });
  const res1 = r.d?.reply?.startsWith('RESULT ') ? JSON.parse(r.d.reply.slice(7)) : null;
  ok(r.s === 200 && res1?.total_inr === 2899, 'AI chat → get_fare_quote → fare engine: Noida → Agra ₹2,899 (fixed route)', r.d);
  ok(res1?.gst_included && res1.breakdown?.length >= 1 && /Agra/.test(res1.to), 'tool result has breakdown, GST included, resolved place names', res1);
  ok(r.d?.trip && r.d.trip.tripType === 'oneway' && r.d.trip.from?.lat && r.d.trip.to?.name && /T07:00$/.test(r.d.trip.pickupAt) && r.d.trip.adults === 2, '"Book this trip" data returned (places with coordinates, IST time, passengers)', r.d?.trip);
  const first = seen.find((s) => /AGRA/.test(lastUserText(s.body)));
  ok(first && first.body.model === 'claude-opus-5-5', 'request uses Claude Opus 5.5', first?.body.model);
  ok(first && /server-side-fallback-2026-07-01/.test(first.headers['anthropic-beta'] || '') && first.body.fallbacks === 'default', 'refusal fallback on (beta header + fallbacks: default)');
  ok(first && first.body.output_config?.effort === 'low' && first.body.cache_control?.type === 'ephemeral' && first.body.thinking === undefined, 'chat: effort low, prompt caching, adaptive thinking (default)');
  ok(first && first.body.messages[0].role === 'user' && /Now in India/.test(JSON.stringify(first.body.messages.at(-1))) && !/Now in India/.test(JSON.stringify(first.body.system)), 'history starts with user; current time in the last user turn, not the cached system prompt');
  ok(first && first.body.tools.map((t) => t.name).join() === 'get_fare_quote,get_booking_status' && /Agra ₹2,899/.test(first.body.system), 'customer tools + rate card in system prompt');
  const second = seen.filter((s) => toolResults(s.body).length).at(-1);
  ok(second && second.body.messages.at(-2).role === 'assistant' && second.body.messages.at(-2).content[0].type === 'tool_use', 'assistant tool_use turn sent back unchanged before the tool_result');

  r = await j(A, '/api/ai/chat', { method: 'POST', body: { messages: [{ role: 'user', text: 'AIRPORT pickup T1 to CP tomorrow 23:15' }] } });
  const res2 = r.d?.reply?.startsWith('RESULT ') ? JSON.parse(r.d.reply.slice(7)) : null;
  ok(res2?.total_inr === 899 && r.d.trip?.tripType === 'airport' && r.d.trip.airportDir === 'from' && r.d.trip.from === null && r.d.trip.terminal === 'T1', 'airport pickup T1 → CP at night: ₹649 + ₹250 = ₹899; book data from airport', { res2, trip: r.d?.trip });

  r = await j(A, '/api/ai/chat', { method: 'POST', body: { messages: [{ role: 'user', text: 'FARAWAY from Agra' }] } });
  ok(r.s === 200 && /Tool error: .*Delhi NCR/.test(r.d.reply) && !r.d.trip, 'business rules still apply: pickup outside NCR → tool error, no trip', r.d);

  r = await j(A, '/api/ai/chat', { method: 'POST', body: { messages: [{ role: 'user', text: 'STATUS of my booking' }] } });
  ok(/Tool error: Booking not found/.test(r.d?.reply), 'booking status needs a real booking ID', r.d);

  r = await j(A, '/api/ai/chat', { method: 'POST', body: { messages: [{ role: 'user', text: 'REFUSE this' }] } });
  ok(r.s === 200 && /call us/.test(r.d.reply), 'refusal → polite reply with phone number', r.d);
  r = await j(A, '/api/ai/chat', { method: 'POST', body: { messages: [{ role: 'user', text: 'BROKEN service' }] } });
  ok(r.s === 503 && r.d.ai === false, 'Claude API error → 503 so the page switches to automatic answers', r.d);
  r = await j(A, '/api/ai/chat', { method: 'POST', body: { messages: [] } }); ok(r.s === 400, 'empty conversation refused');
  r = await j(A, '/api/ai/chat', { method: 'POST', body: { messages: [{ role: 'user', text: 'x'.repeat(5000) }] } });
  const longReq = seen.at(-1); ok(r.s === 200 && JSON.stringify(longReq.body.messages).length < 2000, 'very long message is cut to 600 characters before sending');

  // office assistant
  r = await j(A, '/api/admin/ai', { method: 'POST', body: { messages: [{ role: 'user', text: 'SUMMARY' }] } }); ok(r.s === 401, 'office assistant needs office login');
  const owner = (await j(A, '/api/admin/login', { method: 'POST', body: { username: 'owner', password: 'admin123' } })).d.token;
  r = await j(A, '/api/admin/ai', { method: 'POST', t: owner, body: { messages: [{ role: 'user', text: 'SUMMARY please' }] } });
  const dash = r.d?.reply?.startsWith('RESULT ') ? JSON.parse(r.d.reply.slice(7)) : null;
  ok(r.s === 200 && dash && 'payments_to_verify' in dash && 'confirmed_without_cab_next_48h' in dash && dash.now_ist, 'office assistant → dashboard_summary tool (to-do lists)', r.d);
  const off = seen.find((s) => /SUMMARY/.test(lastUserText(s.body)));
  ok(off && off.body.output_config?.effort === 'medium' && off.body.tools.some((t) => t.name === 'visitor_summary') && !off.body.tools.some((t) => /confirm|update|send|delete/.test(t.name)), 'office: effort medium, read-only tools only');
  r = await j(A, '/api/admin/ai', { method: 'POST', t: owner, body: { messages: [{ role: 'user', text: 'VISITORS this week' }] } });
  ok(r.s === 200 && /RESULT .*totals/.test(r.d.reply), 'owner can ask for visitor numbers', r.d);
  r = await j(A, '/api/admin/audit', { t: owner }); ok(JSON.stringify(r.d).includes('ai_assistant'), 'every office assistant question is in the audit log');

  mock.close();
  console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); mock.close(); process.exit(1); });
