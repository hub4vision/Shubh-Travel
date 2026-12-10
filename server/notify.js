const { sms, smtp, business, whatsappApi, whatsappMeta } = require('./config');

let transporter = null;
if (smtp.host) {
  const nodemailer = require('nodemailer');
  transporter = nodemailer.createTransport({ host: smtp.host, port: smtp.port, secure: smtp.port === 465, auth: smtp.user ? { user: smtp.user, pass: smtp.pass } : undefined });
}

const metaOn = () => !!(whatsappMeta.token && whatsappMeta.phoneId);
const waOn = () => metaOn() || !!whatsappApi.url;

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

// opts: { html, attachments:[{filename, content, contentType}] } — optional, for richer mails like the refund note.
async function sendEmail(to, subject, text, opts = {}) {
  if (!transporter) { console.log(`[EMAIL:console] ${to}: ${subject} — ${text}${opts.attachments?.length ? ` [+${opts.attachments.length} attachment]` : ''}`); return { channel: 'email', delivered: false, mode: 'console' }; }
  try { await transporter.sendMail({ from: smtp.from, to, subject, text, ...(opts.html ? { html: opts.html } : {}), ...(opts.attachments ? { attachments: opts.attachments } : {}) }); return { channel: 'email', delivered: true, mode: 'smtp' }; }
  catch (e) { console.error('Email failed', e.message); return { channel: 'email', delivered: false, mode: 'smtp' }; }
}

// WhatsApp Cloud API, directly from Meta (no reseller fee). Business-started messages must use a template that Meta
// has approved; `tpl` = { name, params: [..body variables..], otp: code for authentication templates }.
async function sendMetaTemplate(phone, tpl) {
  const components = [{ type: 'body', parameters: tpl.params.map((t) => ({ type: 'text', text: String(t).slice(0, 1000) })) }];
  if (tpl.otp) components.push({ type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: String(tpl.otp) }] }); // copy-code button
  const res = await fetch(`${whatsappMeta.graphUrl}/${whatsappMeta.apiVersion}/${whatsappMeta.phoneId}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${whatsappMeta.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', to: '91' + phone, type: 'template', template: { name: tpl.name, language: { code: whatsappMeta.lang }, components } }),
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) console.error('WhatsApp (Meta) failed', res.status, (await res.text().catch(() => '')).slice(0, 300));
  return res.ok;
}

// Free-form WhatsApp text reply (conversation within the 24h customer-service window). Meta text message, not a template.
async function sendWhatsAppText(phone, message) {
  try {
    if (metaOn()) {
      const res = await fetch(`${whatsappMeta.graphUrl}/${whatsappMeta.apiVersion}/${whatsappMeta.phoneId}/messages`, {
        method: 'POST', headers: { Authorization: `Bearer ${whatsappMeta.token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ messaging_product: 'whatsapp', to: '91' + phone, type: 'text', text: { preview_url: true, body: String(message).slice(0, 4000) } }),
        signal: AbortSignal.timeout(10000),
      });
      if (!res.ok) console.error('WhatsApp text failed', res.status, (await res.text().catch(() => '')).slice(0, 200));
      return { channel: 'whatsapp', delivered: res.ok, mode: 'meta' };
    }
    if (whatsappApi.url) {
      const fill = (s) => s.replace('{phone}', encodeURIComponent('91' + phone)).replace('{message}', encodeURIComponent(message));
      const res = await fetch(fill(whatsappApi.url), whatsappApi.method === 'GET' ? { headers: whatsappApi.headers }
        : { method: 'POST', headers: { 'Content-Type': 'application/json', ...whatsappApi.headers }, body: JSON.stringify({ phone: '91' + phone, message }) });
      return { channel: 'whatsapp', delivered: res.ok, mode: 'gateway' };
    }
  } catch (e) { console.error('WhatsApp text failed', e.message); }
  console.log(`[WHATSAPP:console] +91${phone}: ${String(message).replace(/\n/g, ' / ')}`);
  return { channel: 'whatsapp', delivered: false, mode: 'console' };
}

async function sendWhatsApp(phone, message, tpl = null) {
  try {
    if (metaOn() && tpl) return { channel: 'whatsapp', delivered: await sendMetaTemplate(phone, tpl), mode: 'meta' };
    if (whatsappApi.url) {
      const fill = (s) => s.replace('{phone}', encodeURIComponent('91' + phone)).replace('{message}', encodeURIComponent(message));
      const res = await fetch(fill(whatsappApi.url), whatsappApi.method === 'GET' ? { headers: whatsappApi.headers }
        : { method: 'POST', headers: { 'Content-Type': 'application/json', ...whatsappApi.headers }, body: JSON.stringify({ phone: '91' + phone, message }) });
      return { channel: 'whatsapp', delivered: res.ok, mode: 'gateway' };
    }
  } catch (e) { console.error('WhatsApp failed', e.message); return { channel: 'whatsapp', delivered: false, mode: metaOn() ? 'meta' : 'gateway' }; }
  console.log(`[WHATSAPP:console] +91${phone}: ${message}`);
  return { channel: 'whatsapp', delivered: false, mode: 'console' };
}

// WhatsApp first; SMS only if WhatsApp is not set up or the WhatsApp message failed (saves SMS cost).
async function sendToPhone(phone, message, tpl) {
  if (!waOn()) return [await sendSms(phone, message), await sendWhatsApp(phone, message, tpl)]; // dev: log both
  const wa = await sendWhatsApp(phone, message, tpl);
  if (wa.delivered) return [wa];
  return [wa, await sendSms(phone, message)];
}

async function sendOtp(phone, email, code, purpose) {
  const msg = `${code} is your ${business.name} OTP to ${purpose}. Valid for 5 minutes. Do not share it with anyone.`;
  const [phoneRes, mailRes] = await Promise.all([
    sendToPhone(phone, msg, { name: whatsappMeta.templates.otp, params: [code], otp: code }),
    sendEmail(email, `${business.name} OTP`, msg),
  ]);
  return [...phoneRes, mailRes];
}

module.exports = { sendSms, sendEmail, sendOtp, sendWhatsApp, sendWhatsAppText, sendToPhone, whatsappMode: () => (metaOn() ? 'meta' : whatsappApi.url ? 'gateway' : 'off') };
