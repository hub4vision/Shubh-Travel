// Bridge to the compiled C# business-logic worker (csharp/build/ShubhTravel.Core.dll).
// Node spawns it once and talks newline-delimited JSON over stdin/stdout. If the worker can't start
// or stops answering, the caller falls back to the JavaScript engine, so the site never goes down.
const { spawn } = require('child_process');
const path = require('path');

const DLL = process.env.CORE_DLL || path.join(__dirname, '..', 'csharp', 'build', 'ShubhTravel.Core.dll');
const CMD = process.env.CORE_CMD || 'dotnet';           // on the server: the .NET runtime (or a self-contained ShubhTravel.Core binary)
const CALL_TIMEOUT = Number(process.env.CORE_TIMEOUT_MS || 4000);

let proc = null, buf = '', nextId = 1, down = false;
const pending = new Map();

function start() {
  if (proc || down) return;
  try {
    proc = spawn(CMD, CMD === 'dotnet' ? [DLL] : [], { stdio: ['pipe', 'pipe', 'pipe'] });
  } catch (e) { fail(e); return; }
  proc.on('error', fail);
  proc.on('exit', () => { fail(new Error('core worker exited')); });
  proc.stderr.on('data', (d) => console.error('[core]', String(d).trim()));
  proc.stdout.on('data', (d) => {
    buf += d;
    let nl;
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl); buf = buf.slice(nl + 1);
      if (!line) continue;
      let msg; try { msg = JSON.parse(line); } catch { continue; }
      const p = pending.get(msg.id); if (!p) continue;
      pending.delete(msg.id); clearTimeout(p.timer);
      if (msg.ok) p.resolve(msg.result); else p.reject(new Error(msg.error || 'core error'));
    }
  });
}
function fail(e) {
  down = true;
  if (proc) { try { proc.kill(); } catch { /* ignore */ } proc = null; }
  for (const p of pending.values()) { clearTimeout(p.timer); p.reject(e); }
  pending.clear();
}

// Low-level call – rejects on any worker problem so callers can fall back to JS.
function call(fn, rc, p) {
  return new Promise((resolve, reject) => {
    if (down) return reject(new Error('core worker unavailable'));
    start();
    if (!proc) return reject(new Error('core worker not started'));
    const id = nextId++;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error('core worker timeout')); }, CALL_TIMEOUT);
    pending.set(id, { resolve, reject, timer });
    try { proc.stdin.write(JSON.stringify({ id, fn, rc, p }) + '\n'); }
    catch (e) { pending.delete(id); clearTimeout(timer); reject(e); }
  });
}

const enabled = () => process.env.USE_CORE === '1' && !down;

// Probe the worker once at startup; marks it down (→ JS fallback) if it cannot answer.
async function ready() {
  if (process.env.USE_CORE !== '1') return false;
  try { await call('ping'); return true; } catch { return false; }
}

module.exports = { call, enabled, ready, _state: () => ({ down, cmd: CMD, dll: DLL }) };
