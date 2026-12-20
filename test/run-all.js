// Full regression: unit tests + every integration suite, each against its own fresh local server and database.
// Usage: node test/run-all.js            (needs no network except OSRM/Nominatim for routing; falls back to estimates)
const { spawn, spawnSync } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path');
const ROOT = path.join(__dirname, '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'shubh-regress-'));
let port = 3400;
const procs = [];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function server(env = {}) {
  const p = ++port, dir = path.join(TMP, 's' + p); fs.mkdirSync(dir);
  const log = path.join(dir, 'app.log');
  const out = fs.openSync(log, 'w');
  const child = spawn(process.execPath, ['server/index.js'], { cwd: ROOT, env: { ...process.env, PORT: String(p), DATA_DIR: dir, NODE_ENV: 'development', SHOW_OTP: '1', NCR_ONLY: '0', ...env }, stdio: ['ignore', out, out] });
  procs.push(child);
  for (let i = 0; i < 60; i++) { try { const r = await fetch(`http://localhost:${p}/api/config`); if (r.ok) break; } catch { /* starting */ } await wait(250); }
  return { url: `http://localhost:${p}`, dir, log, port: p };
}
function run(name, file, args) {
  const r = spawnSync(process.execPath, [path.join(ROOT, 'test', 'integration', file), ...args], { cwd: ROOT, encoding: 'utf8', timeout: 240000 });
  const out = (r.stdout || '') + (r.stderr || '');
  const passed = (out.match(/^PASS /gm) || []).length, failed = out.match(/^FAIL .*/gm) || [];
  const ok = r.status === 0 && !failed.length;
  return { name, ok, passed, failed, tail: ok ? '' : out.split('\n').slice(-6).join('\n') };
}

(async () => {
  const results = [];
  const unitFiles = fs.readdirSync(path.join(ROOT, 'test')).filter((f) => f.endsWith('.test.js')).map((f) => path.join('test', f));
  const u = spawnSync(process.execPath, ['--test', ...unitFiles], { cwd: ROOT, encoding: 'utf8' });
  const up = (u.stdout.match(/ℹ pass (\d+)/) || [])[1], uf = (u.stdout.match(/ℹ fail (\d+)/) || [])[1];
  results.push({ name: 'unit (fares, IDs, validation)', ok: u.status === 0, passed: +up, failed: +uf ? [`${uf} failed`] : [] });

  // C# ⇄ JS parity (only if the DLL is built and `dotnet` is on PATH, e.g. a dev machine; skipped in plain CI)
  { const fs2 = require('fs'); const dll = path.join(ROOT, 'csharp', 'build', 'ShubhTravel.Core.dll');
    if (fs2.existsSync(dll)) { const r = spawnSync(process.execPath, [path.join(ROOT, 'csharp', 'parity.js')], { cwd: ROOT, encoding: 'utf8', timeout: 180000, env: { ...process.env, USE_CORE: '1' } });
      const passed = (r.stdout.match(/ALL (\d+) PARITY/) || [])[1];
      if (r.status === 2) console.log('ℹ C#/JS parity skipped (no .NET runtime)');
      else results.push({ name: 'C#/JS fare-engine parity', ok: r.status === 0, passed: +(passed || 0), failed: r.status === 0 ? [] : [(r.stdout + r.stderr).split(/\r?\n/).filter((l) => /FAIL|MISMATCH/.test(l)).slice(0, 3).join(' | ')] }); }
    else console.log('ℹ C#/JS parity skipped (DLL not built – run scripts/build-core.sh)'); }
  const simple = [['business scenarios (all trip types)', 'business-test.js'], ['passengers & children', 'pax-test.js'], ['stops', 'stops-test.js'], ['partners (fleet + drivers)', 'partner-test.js'], ['B2B / rental / extras', 'b2b-test.js']];
  for (const [name, file] of simple) { if (!fs.existsSync(path.join(ROOT, 'test', 'integration', file))) continue; const s = await server(); results.push(run(name, file, [s.url])); }
  { const mock = 3402; const a = await server({ ANTHROPIC_API_KEY: 'test', ANTHROPIC_BASE_URL: `http://localhost:${mock}` }), n = await server({ ANTHROPIC_API_KEY: '' }); results.push(run('AI chat + office assistant (mock Claude)', 'ai-test.js', [a.url, n.url, String(mock)])); }
  { const s = await server(); results.push(run('invoice (GST, SAC, place of supply)', 'inv-test.js', [s.url, s.log])); }
  { const s = await server(); results.push(run('contact form + booking notifications', 'contact-test.js', [s.url, s.log])); }
  { const s = await server(); results.push(run('accounts & login', 'acct-test.js', [s.url, s.dir])); }
  { const s = await server(); results.push(run('security', 'sec-test.js', [ROOT, s.url, s.dir])); }
  { const s = await server(); results.push(run('live-link dispatcher', 'dispatch-test.js', [s.url, s.dir])); }
  { const a = await server(), b = await server({ LIVE_LINK_LEAD_MIN: '200' }); results.push(run('live tracking link', 'live-test.js', [a.url, b.url, b.log])); }
  { const mock = 3399; const s = await server({ WHATSAPP_TOKEN: 'test-token', WHATSAPP_PHONE_ID: 'PHONEID123', WHATSAPP_GRAPH_URL: `http://localhost:${mock}`, LIVE_LINK_LEAD_MIN: '200' }); results.push(run('WhatsApp + SMS fallback', 'wa-test.js', [s.url, String(mock), s.log])); }
  { const mock = 3398; const a = await server({ RAZORPAY_KEY_ID: 'rzp_test_key', RAZORPAY_KEY_SECRET: 'test_secret', RAZORPAY_WEBHOOK_SECRET: 'test_whsec', RAZORPAY_API_URL: `http://localhost:${mock}` }), n = await server(); results.push(run('Razorpay payment gateway (mock)', 'razorpay-test.js', [a.url, String(mock), n.url])); }
  { const mock = 3397; const a = await server({ RAZORPAY_KEY_ID: 'rzp_test_key', RAZORPAY_KEY_SECRET: 'test_secret', RAZORPAY_API_URL: `http://localhost:${mock}` }); results.push(run('Cancellation refund (fee + source + note)', 'refund-test.js', [a.url, String(mock)])); }
  { const mock = 3396; const s = await server({ WHATSAPP_TOKEN: 'test', WHATSAPP_PHONE_ID: 'PHONEID', WHATSAPP_VERIFY_TOKEN: 'verifytok', WHATSAPP_GRAPH_URL: `http://localhost:${mock}` }); results.push(run('WhatsApp booking engine (mock)', 'wabooking-test.js', [s.url, String(mock)])); }
  { const s = await server(); results.push(run('driver settlement (payout + settle)', 'settlement-test.js', [s.url])); }
  { const s = await server(); results.push(run('profit ledger (margin per trip)', 'ledger-test.js', [s.url])); }
  { const s = await server(); results.push(run('invoice GPS route (driven path)', 'invoice-gps-test.js', [s.url])); }
  { const s = await server(); results.push(run('vendor accounts + inventory', 'vendor-test.js', [s.url])); }
  { const s = await server({ NCR_ONLY: '1' }); results.push(run('Delhi NCR only (scope guard)', 'ncr-test.js', [s.url])); }
  { const s = await server(); results.push(run('driver duty app (lifecycle + ratings)', 'driver-test.js', [s.url])); }

  procs.forEach((p) => p.kill());
  let total = 0, bad = 0;
  console.log('\nRESULTS');
  for (const r of results) { total += r.passed; if (!r.ok) bad++; console.log(`${r.ok ? '✅' : '❌'} ${r.name.padEnd(40)} ${r.passed} checks${r.failed.length ? '  ' + r.failed.join(' | ').slice(0, 300) : ''}${r.tail ? '\n' + r.tail : ''}`); }
  console.log(`\n${bad ? `${bad} SUITE(S) FAILED` : 'ALL SUITES PASSED'} – ${total} checks`);
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); procs.forEach((p) => p.kill()); process.exit(1); });
