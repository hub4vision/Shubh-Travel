const test = require('node:test');
const assert = require('node:assert');
const { parseUA, cleanPath } = require('../server/analytics');

test('analytics keeps only the page name – no booking ids or secret link tokens', () => {
  assert.strictEqual(cleanPath('/'), '/');
  assert.strictEqual(cleanPath('/fares'), '/fares');
  assert.strictEqual(cleanPath('/live/abc123SECRET'), '/live/…');
  assert.strictEqual(cleanPath('/partner-status/FP261122?t=token'), '/partner-status/…');
  assert.strictEqual(cleanPath('/book?route=agra'), '/book');
});

test('analytics reads device, browser and system and flags bots', () => {
  const iphone = parseUA('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1');
  assert.deepStrictEqual(iphone, { device: 'Mobile', os: 'iOS', browser: 'Safari', bot: 0 });
  const win = parseUA('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36 Edg/131.0');
  assert.strictEqual(win.browser, 'Edge'); assert.strictEqual(win.device, 'Desktop');
  assert.strictEqual(parseUA('Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)').bot, 1);
  assert.strictEqual(parseUA('curl/8.4.0').bot, 1);
});
