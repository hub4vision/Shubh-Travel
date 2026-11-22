const { sms, smtp, business } = require('./config');

let transporter = null;
if (smtp.host) {
  const nodemailer = require('nodemailer');
  transporter = nodemailer.createTransport({ host: smtp.host, port: smtp.port, secure: smtp.port === 465, auth: smtp.user ? { user: smtp.user, pass: smtp.pass } : undefined });
}

async function sendSms(phone, message) {
  if (!sms.url) { console.log(`[SMS:console] +91${phone}: ${message}`); return { channel: 'sms', delivered: false, mode: 'console' }; }
  const fill = (s) => s.replace('{phone}', encodeURIComponent(phone)).replace('{message}', encodeURIComponent(message));
  try {
    const res = await fetch(fill(sms.url), sms.method === 'POST'
      ? { method: 'POST', headers: { 'Content-Type': 'application/json', ...sms.headers }, body: JSON.stringify({ phone, message }) }
      : { headers: sms.headers });
    return { channel: 'sms', delivered: res.ok, mode: 'gateway' };
  } catch (e) { console.error('SMS failed', e.message); return { channel: 'sms', delivered: false, mode: 'gateway' }; }
}

async function sendEmail(to, subject, text) {
  if (!transporter) { console.log(`[EMAIL:console] ${to}: ${subject} — ${text}`); return { channel: 'email', delivered: false, mode: 'console' }; }
  try { await transporter.sendMail({ from: smtp.from, to, subject, text }); return { channel: 'email', delivered: true, mode: 'smtp' }; }
  catch (e) { console.error('Email failed', e.message); return { channel: 'email', delivered: false, mode: 'smtp' }; }
}

async function sendOtp(phone, email, code, bookingId) {
  const msg = `${code} is your ${business.name} OTP to verify booking ${bookingId}. Valid for 5 minutes. Do not share it with anyone.`;
  return Promise.all([sendSms(phone, msg), sendEmail(email, `${business.name} booking OTP`, msg)]);
}

module.exports = { sendSms, sendEmail, sendOtp };
