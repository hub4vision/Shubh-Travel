const crypto = require('crypto');
const { secretKey } = require('./config');

const key = crypto.createHash('sha256').update(secretKey).digest();

// AES-256-GCM for sensitive values at rest (ID numbers)
function encrypt(text) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([c.update(String(text), 'utf8'), c.final()]);
  return [iv, c.getAuthTag(), enc].map((b) => b.toString('base64')).join('.');
}
function decrypt(payload) {
  const [iv, tag, enc] = String(payload).split('.').map((s) => Buffer.from(s, 'base64'));
  const d = crypto.createDecipheriv('aes-256-gcm', key, iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(enc), d.final()]).toString('utf8');
}
const hmac = (v) => crypto.createHmac('sha256', key).update(String(v)).digest('hex');
const otpCode = () => String(crypto.randomInt(0, 1000000)).padStart(6, '0');
const token = (n = 24) => crypto.randomBytes(n).toString('hex');
const safeEqual = (a, b) => {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

module.exports = { encrypt, decrypt, hmac, otpCode, token, safeEqual };
