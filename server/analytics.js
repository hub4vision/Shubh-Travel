// Visitor analytics: page views, visitors, sessions, time on site, country, device and IP.
// Stored only in our own database (no third-party tracker). Owner-only report; rows older than KEEP_DAYS are deleted.
const KEEP_DAYS = 180;
const IST = "'+5 hours','+30 minutes'";

// Browser time zone → country (used when the CDN gives no country header)
const TZ = {
  'Asia/Kolkata': 'India', 'Asia/Calcutta': 'India', 'Asia/Dubai': 'UAE', 'Asia/Muscat': 'Oman', 'Asia/Qatar': 'Qatar', 'Asia/Riyadh': 'Saudi Arabia',
  'Asia/Kuwait': 'Kuwait', 'Asia/Bahrain': 'Bahrain', 'Asia/Kathmandu': 'Nepal', 'Asia/Katmandu': 'Nepal', 'Asia/Dhaka': 'Bangladesh', 'Asia/Karachi': 'Pakistan',
  'Asia/Colombo': 'Sri Lanka', 'Asia/Thimphu': 'Bhutan', 'Asia/Singapore': 'Singapore', 'Asia/Kuala_Lumpur': 'Malaysia', 'Asia/Bangkok': 'Thailand',
  'Asia/Jakarta': 'Indonesia', 'Asia/Manila': 'Philippines', 'Asia/Hong_Kong': 'Hong Kong', 'Asia/Shanghai': 'China', 'Asia/Tokyo': 'Japan', 'Asia/Seoul': 'South Korea',
  'Asia/Tel_Aviv': 'Israel', 'Asia/Jerusalem': 'Israel', 'Europe/London': 'United Kingdom', 'Europe/Dublin': 'Ireland', 'Europe/Paris': 'France',
  'Europe/Berlin': 'Germany', 'Europe/Amsterdam': 'Netherlands', 'Europe/Brussels': 'Belgium', 'Europe/Zurich': 'Switzerland', 'Europe/Rome': 'Italy',
  'Europe/Madrid': 'Spain', 'Europe/Stockholm': 'Sweden', 'Europe/Oslo': 'Norway', 'Europe/Copenhagen': 'Denmark', 'Europe/Helsinki': 'Finland',
  'Europe/Warsaw': 'Poland', 'Europe/Vienna': 'Austria', 'Europe/Moscow': 'Russia', 'Europe/Istanbul': 'Turkey', 'Africa/Johannesburg': 'South Africa',
  'Africa/Nairobi': 'Kenya', 'Africa/Lagos': 'Nigeria', 'Africa/Cairo': 'Egypt', 'Australia/Sydney': 'Australia', 'Australia/Melbourne': 'Australia',
  'Australia/Perth': 'Australia', 'Australia/Brisbane': 'Australia', 'Pacific/Auckland': 'New Zealand', 'America/Toronto': 'Canada', 'America/Vancouver': 'Canada',
  'America/New_York': 'United States', 'America/Chicago': 'United States', 'America/Denver': 'United States', 'America/Los_Angeles': 'United States',
  'America/Phoenix': 'United States', 'America/Sao_Paulo': 'Brazil', 'America/Mexico_City': 'Mexico',
};
const CC = { IN: 'India', AE: 'UAE', US: 'United States', GB: 'United Kingdom', CA: 'Canada', AU: 'Australia', SG: 'Singapore', NP: 'Nepal', DE: 'Germany', FR: 'France', SA: 'Saudi Arabia', QA: 'Qatar', OM: 'Oman', KW: 'Kuwait', BD: 'Bangladesh', LK: 'Sri Lanka', NL: 'Netherlands', IE: 'Ireland', NZ: 'New Zealand', JP: 'Japan', CN: 'China', MY: 'Malaysia', TH: 'Thailand', ID: 'Indonesia', PK: 'Pakistan', ZA: 'South Africa', IT: 'Italy', ES: 'Spain', RU: 'Russia', BR: 'Brazil' };
const BOT = /bot|crawl|spider|slurp|preview|headless|lighthouse|pagespeed|curl|wget|python|node-fetch|axios|go-http|java\/|facebookexternalhit|whatsapp|monitor|uptime/i;

function parseUA(ua = '') {
  const device = /iPad|Tablet/i.test(ua) ? 'Tablet' : /Mobi|Android|iPhone|iPod/i.test(ua) ? 'Mobile' : 'Desktop';
  const os = /Windows/i.test(ua) ? 'Windows' : /Android/i.test(ua) ? 'Android' : /iPhone|iPad|iPod/i.test(ua) ? 'iOS' : /Mac OS X|Macintosh/i.test(ua) ? 'macOS' : /CrOS/i.test(ua) ? 'ChromeOS' : /Linux/i.test(ua) ? 'Linux' : 'Other';
  const browser = /Edg\//.test(ua) ? 'Edge' : /SamsungBrowser/.test(ua) ? 'Samsung Internet' : /OPR\/|Opera/.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox'
    : /Chrome\/|CriOS/.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Other';
  return { device, os, browser, bot: BOT.test(ua) ? 1 : 0 };
}
const s = (v, n) => (v == null ? null : String(v).slice(0, n));
const id = (v) => (/^[a-z0-9]{8,32}$/i.test(String(v || '')) ? String(v) : null);
// Only the page name is kept – booking ids and secret links (live/<token>, partner-status/<id>?t=…) are cut off.
const cleanPath = (p) => { const seg = String(p || '/').split('?')[0].split('/').filter(Boolean); return '/' + (seg[0] ? seg[0].replace(/[^a-z0-9-]/gi, '').slice(0, 30) : '') + (seg.length > 1 ? '/…' : ''); };
const refHost = (r, own) => { try { const h = new URL(r).hostname.replace(/^www\./, ''); return h && !own.includes(h) ? h.slice(0, 80) : null; } catch { return null; } };

function register(app, { db, rateLimit, requireOwner }) {
  db.exec(`CREATE TABLE IF NOT EXISTS visits (
    id INTEGER PRIMARY KEY AUTOINCREMENT, ts TEXT NOT NULL DEFAULT (datetime('now')), vid TEXT, sid TEXT, ip TEXT, country TEXT, tz TEXT, lang TEXT,
    path TEXT, ref TEXT, device TEXT, os TEXT, browser TEXT, screen TEXT, dur INTEGER NOT NULL DEFAULT 0, bot INTEGER NOT NULL DEFAULT 0, first INTEGER NOT NULL DEFAULT 0);
    CREATE INDEX IF NOT EXISTS visits_ts ON visits(ts); CREATE INDEX IF NOT EXISTS visits_sid ON visits(sid);`);
  const purge = () => db.prepare(`DELETE FROM visits WHERE ts < datetime('now', '-${KEEP_DAYS} days')`).run();
  purge(); setInterval(purge, 864e5).unref();
  const own = ['shubh-travel.com', 'shubh-travel.onrender.com', 'localhost'];
  const ins = db.prepare('INSERT INTO visits(vid,sid,ip,country,tz,lang,path,ref,device,os,browser,screen,bot,first) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)');
  const upd = db.prepare('UPDATE visits SET dur = MAX(dur, ?) WHERE id = ? AND sid = ?');

  // Beacon from the page: e='v' a page view (returns its id), e='t' time spent on that view (ms, visible time only)
  app.post('/api/t', (req, res) => {
    try { rateLimit('t:' + req.ip, 900, 3600e3); } catch { return res.status(204).end(); }
    const b = req.body || {};
    const sid = id(b.sid);
    if (!sid) return res.status(204).end();
    if (b.e === 't') { upd.run(Math.min(Math.max(0, Math.round(+b.d || 0)), 4 * 3600e3), +b.id || 0, sid); return res.status(204).end(); }
    const ua = parseUA(req.get('user-agent'));
    const cc = String(req.get('cf-ipcountry') || '').toUpperCase();
    const country = (cc && cc !== 'XX' && (CC[cc] || cc)) || TZ[b.tz] || (b.tz ? String(b.tz).split('/')[0] : 'Unknown');
    const r = ins.run(id(b.vid), sid, s(req.ip, 64), s(country, 40), s(b.tz, 40), s(b.lg, 20), cleanPath(b.p), refHost(b.r, own), ua.device, ua.os, ua.browser, s(b.sc, 12), ua.bot, b.f ? 1 : 0);
    res.json({ id: Number(r.lastInsertRowid) });
  });

  app.get('/api/admin/analytics', requireOwner, (req, res) => {
    const days = Math.min(Math.max(parseInt(req.query.days, 10) || 7, 1), KEEP_DAYS);
    const since = `datetime('now', '-${days} days')`;
    const W = `ts >= ${since} AND bot = 0`;
    const all = (sql, ...a) => db.prepare(sql).all(...a);
    const one = (sql, ...a) => db.prepare(sql).get(...a);
    const t = one(`SELECT COUNT(*) views, COUNT(DISTINCT vid) visitors, COUNT(DISTINCT sid) sessions, COALESCE(SUM(dur),0) time, SUM(first) newVisitors FROM visits WHERE ${W}`);
    const bounce = one(`SELECT COUNT(*) c FROM (SELECT sid FROM visits WHERE ${W} GROUP BY sid HAVING COUNT(*) = 1)`).c;
    const top = (col, n = 10) => all(`SELECT COALESCE(${col},'Direct / unknown') k, COUNT(*) views, COUNT(DISTINCT vid) visitors, COALESCE(SUM(dur),0) time FROM visits WHERE ${W} GROUP BY 1 ORDER BY views DESC LIMIT ${n}`);
    res.json({
      days, keepDays: KEEP_DAYS,
      totals: { ...t, bounceRate: t.sessions ? Math.round((bounce / t.sessions) * 100) : 0, avgSession: t.sessions ? Math.round(t.time / t.sessions) : 0, avgView: t.views ? Math.round(t.time / t.views) : 0,
        liveNow: one(`SELECT COUNT(DISTINCT sid) c FROM visits WHERE ts >= datetime('now','-5 minutes') AND bot = 0`).c,
        bots: one(`SELECT COUNT(*) c FROM visits WHERE ts >= ${since} AND bot = 1`).c, allTime: one('SELECT COUNT(*) c FROM visits WHERE bot = 0').c },
      byDay: all(`SELECT date(ts, ${IST}) day, COUNT(*) views, COUNT(DISTINCT vid) visitors, COALESCE(SUM(dur),0) time FROM visits WHERE ${W} GROUP BY 1 ORDER BY 1`),
      byHour: all(`SELECT CAST(strftime('%H', ts, ${IST}) AS INTEGER) h, COUNT(*) views FROM visits WHERE ${W} GROUP BY 1 ORDER BY 1`),
      pages: top('path', 15), countries: top('country', 15), devices: top('device'), browsers: top('browser'), os: top('os'), referrers: top('ref', 10),
      ips: all(`SELECT ip, MAX(country) country, COUNT(*) views, COUNT(DISTINCT sid) sessions, COALESCE(SUM(dur),0) time, MAX(ts) last FROM visits WHERE ${W} GROUP BY ip ORDER BY views DESC LIMIT 25`),
      sessions: all(`SELECT sid, MIN(ts) start, MAX(ts) last, MAX(ip) ip, MAX(country) country, MAX(device) device, MAX(browser) browser, MAX(os) os, MAX(ref) ref,
          COUNT(*) views, COALESCE(SUM(dur),0) time, GROUP_CONCAT(path, ' → ') paths, MAX(first) first FROM visits WHERE ${W} GROUP BY sid ORDER BY MIN(ts) DESC LIMIT 100`),
    });
  });
}

module.exports = { register, parseUA, cleanPath };
