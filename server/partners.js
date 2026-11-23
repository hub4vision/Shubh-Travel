// Fleet partners ("Attach your car") and drivers ("Drive with Shubh-Travel").
// Strict eligibility rules are checked here on the server; documents are stored AES-256-GCM encrypted;
// the owner moves each application through review stages and approval adds the car / driver to the fleet.
const path = require('path');
const fs = require('fs');

const NCR_CITIES = ['Delhi', 'Noida', 'Greater Noida', 'Ghaziabad', 'Gurugram', 'Faridabad'];

function rules(now = new Date()) {
  const y = now.getFullYear();
  return {
    fleet: {
      title: 'Attach your car',
      models: ['Maruti Suzuki Dzire', 'Maruti Suzuki Dzire Tour S'],
      minYear: y - 3, maxKm: 100000, colours: ['White'], fuels: ['CNG', 'Petrol', 'CNG + Petrol'],
      permits: ['All India Tourist Permit', 'NCR / State contract carriage permit'],
      minValidDays: { insurance: 60, permit: 60, fitness: 60, puc: 30 },
      list: [
        `Car: Maruti Suzuki Dzire (or Dzire Tour S), model year ${y - 3} or newer, under 1,00,000 km`,
        'Colour white; AC, music system and all features working; no major accident or flood damage',
        'Commercial (yellow plate) registration with a valid tourist / contract-carriage permit',
        'Comprehensive insurance with passenger cover; insurance, permit and fitness valid 60+ days, PUC 30+ days',
        'Car passes our physical inspection (40-point check) before joining',
        'AIS-140 GPS tracker and front + cabin dashcam fitted (we help install)',
        'Owner KYC: PAN, Aadhaar and a cancelled cheque in the owner’s name',
        'Driver of the car (you or your driver): commercial licence (LMV Transport with badge) valid 6+ months and police verification from the last 6 months – we help apply if needed',
        'Only police-verified drivers may drive Shubh-Travel trips; any new driver must be verified before the first trip',
      ],
      driverPccMaxDays: 180, driverDlMinDays: 180,
      docs: [
        ['rc', 'Registration certificate (RC)'], ['permit', 'Permit'], ['fitness', 'Fitness certificate'], ['insurance', 'Insurance policy'], ['puc', 'PUC certificate'],
        ['owner_pan', 'Owner PAN card'], ['owner_aadhaar', 'Owner Aadhaar'], ['cheque', 'Cancelled cheque'],
        ['photo_front', 'Car photo – front'], ['photo_rear', 'Car photo – rear'], ['photo_side', 'Car photo – side'], ['photo_interior', 'Car photo – interior'],
        ['driver_dl', 'Driver’s driving licence (front & back)'], ['driver_photo', 'Driver’s recent photo'],
      ],
      optionalDocs: ['driver_pcc'],
      extraDocs: [['driver_pcc', 'Driver police verification certificate']],
      stages: [['submitted', 'Application submitted'], ['in_review', 'Documents verified'], ['police', 'Driver police verification'], ['inspection', 'Car inspection'], ['agreement', 'Agreement, GPS & dashcam'], ['approved', 'Approved – car active']],
      declarations: [
        ['accident', 'The car has no major accident, flood or fire damage and nothing is pending with the police or RTO'],
        ['features', 'AC, seat belts, music system and all features work; the car is clean and well maintained'],
        ['gps', 'I agree to fit an AIS-140 GPS tracker and a dashcam, and keep them working at all times'],
        ['inspect', 'I agree to a physical inspection now and surprise checks later'],
        ['police', 'The driver agrees to police verification and a background check; only police-verified drivers will drive Shubh-Travel trips in this car'],
        ['terms', 'I agree to Shubh-Travel’s partner terms, rate card and payout schedule'],
        ['data', 'I consent to Shubh-Travel storing my details and documents (encrypted) to verify this application'],
      ],
    },
    driver: {
      title: 'Drive with Shubh-Travel',
      minAge: 23, maxAge: 55, minLicenceYears: 3, minLicenceValidDays: 180, minExperience: 3,
      licenceTypes: ['LMV Transport (commercial) with badge'],
      list: [
        'Age 23 to 55 years, living in Delhi NCR',
        'Commercial driving licence (LMV Transport with badge) held for 3+ years, valid for 6+ months',
        'At least 3 years of commercial driving experience; knows Delhi NCR roads',
        'Police verification (we apply if you don’t have a recent certificate) and medical fitness check',
        'No criminal case, and no drunk or rash driving challan in the last 3 years',
        'Speaks Hindi; basic English preferred; uses an Android smartphone',
        'Completes our 40-hour induction: safety, defensive driving, women’s safety & POSH, customer care',
        'Zero tolerance: alcohol, misbehaviour, overcharging or route deviation means removal',
      ],
      docs: [['dl_front', 'Driving licence – front'], ['dl_back', 'Driving licence – back'], ['aadhaar', 'Aadhaar card'], ['pan', 'PAN card'], ['photo', 'Your recent photo'], ['address', 'Address proof (if different from Aadhaar)']],
      optionalDocs: ['address', 'pcc', 'medical'],
      extraDocs: [['pcc', 'Police clearance certificate (if you have one)'], ['medical', 'Medical fitness certificate (if you have one)']],
      stages: [['submitted', 'Application submitted'], ['in_review', 'Documents verified'], ['verification', 'Police verification & medical'], ['training', 'Interview & 40-hour training'], ['approved', 'Approved – ready to drive']],
      declarations: [
        ['criminal', 'I have no criminal case or conviction against me'],
        ['challan', 'I have had no drunk-driving or rash-driving challan in the last 3 years'],
        ['police', 'I agree to police verification, a medical check and a background check'],
        ['training', 'I will complete the 40-hour induction training before my first trip'],
        ['conduct', 'I accept the zero-tolerance code of conduct (alcohol, misbehaviour, overcharging, route deviation)'],
        ['data', 'I consent to Shubh-Travel storing my details and documents (encrypted) to verify this application'],
      ],
    },
  };
}

const STATUS_LABELS = {
  otp_pending: 'Verify your mobile', docs_pending: 'Upload documents', submitted: 'Submitted – waiting for review', in_review: 'Documents verified',
  inspection: 'Car inspection', police: 'Driver police verification', agreement: 'Agreement, GPS & dashcam', verification: 'Police verification & medical', training: 'Interview & training',
  on_hold: 'Action needed from you', approved: 'Approved', rejected: 'Not approved',
};

function register(app, d) {
  const { db, cfg, sec, V, issueOtp, checkOtp, sendToPhone, sendEmail, rateLimit, requireAdmin, audit, bad, HttpError, wrap, encPII, decPII, phoneHash, dataDir, geo } = d;
  db.exec(`
    CREATE TABLE IF NOT EXISTS partner_apps (
      id TEXT PRIMARY KEY, kind TEXT NOT NULL, status TEXT NOT NULL, access_token TEXT NOT NULL,
      name_enc TEXT, phone_enc TEXT, email_enc TEXT, phone_hash TEXT, data_enc TEXT,
      docs_json TEXT NOT NULL DEFAULT '{}', checks_json TEXT NOT NULL DEFAULT '{}', reject_reason TEXT, ref TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now')));
    CREATE TABLE IF NOT EXISTS partner_events (id INTEGER PRIMARY KEY AUTOINCREMENT, app_id TEXT NOT NULL, at TEXT NOT NULL DEFAULT (datetime('now')),
      status TEXT, message TEXT, actor TEXT, public INTEGER NOT NULL DEFAULT 1);
    CREATE TABLE IF NOT EXISTS drivers (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, phone_enc TEXT NOT NULL, phone_hash TEXT UNIQUE NOT NULL,
      dl_masked TEXT, app_id TEXT, active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT (datetime('now')));
  `);
  const J = (s, f) => { try { return JSON.parse(s); } catch { return f; } };
  const iso = () => new Date().toISOString();
  const get = (id) => { const a = db.prepare('SELECT * FROM partner_apps WHERE id = ?').get(String(id || '')); if (!a) throw new HttpError(404, 'Application not found'); return a; };
  const auth = (req) => { const a = get(req.params.id); const t = String(req.query.t || req.body?.t || ''); if (!t || !sec.safeEqual(t, a.access_token)) throw new HttpError(401, 'This application link is not valid'); return a; };
  const event = (id, status, message, actor = 'applicant', pub = 1) => db.prepare('INSERT INTO partner_events(app_id, status, message, actor, public) VALUES (?,?,?,?,?)').run(id, status, message, actor, pub);
  const setStatus = (id, status) => db.prepare('UPDATE partner_apps SET status = ?, updated_at = ? WHERE id = ?').run(status, iso(), id);
  const R = () => rules();
  const daysFromNow = (s) => (Date.parse(s) - Date.now()) / 864e5;
  const yearsAgo = (s) => (Date.now() - Date.parse(s)) / (365.25 * 864e5);
  const str = (v, max = 100) => String(v ?? '').trim().slice(0, max);
  const required = (kind) => R()[kind].docs.map(([k]) => k).filter((k) => !(R()[kind].optionalDocs || []).includes(k));
  const reqFor = (a) => {
    const base = required(a.kind);
    if (a.kind === 'fleet' && J(sec.decrypt(a.data_enc), {}).driver?.pcc === 'have') base.push('driver_pcc');
    return base;
  };
  const allDocKeys = (kind) => [...R()[kind].docs, ...(R()[kind].extraDocs || [])].map(([k]) => k);
  const ownerContacts = () => ({ phone: V.normPhone(cfg.ownerAlertPhone || cfg.business.phone), email: cfg.ownerAlertEmail || cfg.business.email });
  const link = (a) => `${cfg.publicUrl || ''}/#/partner-status/${a.id}?t=${a.access_token}`;

  async function notifyApplicant(a, text) {
    const phone = decPII(a.phone_enc), email = decPII(a.email_enc);
    const msg = `${cfg.business.name}: ${text} Application ${a.id}. Track: ${link(a)}`;
    await Promise.allSettled([sendToPhone(phone, msg), V.validEmail(email) ? sendEmail(email, `${cfg.business.name} – application ${a.id}`, msg) : null]);
  }

  // ----- validation of the application form against the strict rules -----
  function validate(kind, b) {
    const r = R()[kind], f = b.form || {};
    const name = str(f.name, 80), phone = V.normPhone(f.phone), email = str(f.email, 120).toLowerCase();
    if (name.length < 3) throw bad('Enter your full name');
    if (!V.validPhone(phone)) throw bad('Enter a valid 10-digit mobile number');
    if (!V.validEmail(email)) throw bad('Enter a valid email address');
    if (!NCR_CITIES.includes(f.city)) throw bad('We currently take partners from Delhi NCR only');
    for (const [k, label] of r.declarations) if (f.decl?.[k] !== true) throw bad(`Please confirm: ${label}`);
    const data = { name, phone, email, city: f.city, address: str(f.address, 200) };
    if (kind === 'fleet') {
      if (!r.models.includes(f.model)) throw bad('Only Maruti Suzuki Dzire cars can be attached');
      const year = parseInt(f.year, 10);
      if (!(year >= r.minYear && year <= new Date().getFullYear())) throw bad(`Car must be model year ${r.minYear} or newer`);
      const km = parseInt(String(f.km).replace(/\D/g, ''), 10);
      if (!(km >= 0 && km <= r.maxKm)) throw bad('Car must have run less than 1,00,000 km');
      if (!r.colours.includes(f.colour)) throw bad('Only white cars are accepted (brand look)');
      if (!r.fuels.includes(f.fuel)) throw bad('Choose the fuel type');
      const number = V.normVehicle(f.number);
      if (!/^[A-Z]{2}\d{1,2}[A-Z]{0,3}\d{4}$/.test(number)) throw bad('Enter a valid registration number, e.g. UP16AT1234');
      if (f.commercial !== true) throw bad('The car must have commercial (yellow plate) registration');
      if (!r.permits.includes(f.permit)) throw bad('Choose the permit type');
      if (f.insuranceType !== 'Comprehensive') throw bad('Comprehensive insurance with passenger cover is required');
      for (const [k, days] of Object.entries(r.minValidDays)) {
        const dte = f.expiry?.[k];
        if (!dte || isNaN(Date.parse(dte))) throw bad(`Enter the ${k.toUpperCase() === 'PUC' ? 'PUC' : k} expiry date`);
        if (daysFromNow(dte) < days) throw bad(`${k === 'puc' ? 'PUC' : k[0].toUpperCase() + k.slice(1)} must be valid for at least ${days} more days`);
      }
      const pan = V.validateId('pan', f.pan);
      if (!pan.ok) throw bad('Enter a valid owner PAN');
      if (db.prepare('SELECT 1 FROM vehicles WHERE number = ?').get(number)) throw bad('This car is already in the Shubh-Travel fleet');
      if (db.prepare("SELECT 1 FROM partner_apps WHERE kind='fleet' AND ref = ? AND status NOT IN ('rejected')").get(number)) throw bad('An application for this car is already in progress');
      const dv = f.driver || {};
      const mode = ['self', 'driver'].includes(dv.mode) ? dv.mode : null;
      if (!mode) throw bad('Tell us who will drive the car – you or your driver');
      const dName = mode === 'self' ? name : str(dv.name, 80), dPhone = mode === 'self' ? phone : V.normPhone(dv.phone);
      if (dName.length < 3) throw bad('Enter the driver’s full name');
      if (!V.validPhone(dPhone)) throw bad('Enter the driver’s 10-digit mobile number');
      const ddl = V.validateId('dl', dv.dl);
      if (!ddl.ok) throw bad(ddl.error || 'Enter the driver’s driving licence number');
      if (dv.commercialDl !== true) throw bad('The driver needs a commercial licence (LMV Transport with badge)');
      if (!dv.dlExpiry || isNaN(Date.parse(dv.dlExpiry)) || daysFromNow(dv.dlExpiry) < r.driverDlMinDays) throw bad('The driver’s licence must be valid for at least 6 more months');
      if (!['have', 'apply'].includes(dv.pcc)) throw bad('Tell us about the driver’s police verification');
      if (dv.pcc === 'have') {
        if (!dv.pccDate || isNaN(Date.parse(dv.pccDate))) throw bad('Enter the date on the police verification certificate');
        const ago = -daysFromNow(dv.pccDate);
        if (ago < -1) throw bad('The police verification date can’t be in the future');
        if (ago > r.driverPccMaxDays) throw bad('Police verification must be from the last 6 months – choose “Apply through Shubh-Travel”');
      }
      data.driver = { mode, name: dName, phone: dPhone, dl: ddl.normalized, dlMasked: V.maskId('dl', ddl.normalized), dlExpiry: dv.dlExpiry, pcc: dv.pcc, pccDate: dv.pcc === 'have' ? dv.pccDate : null };
      Object.assign(data, { model: f.model, year, km, colour: f.colour, fuel: f.fuel, number, permit: f.permit, insuranceType: f.insuranceType, expiry: f.expiry,
        panMasked: V.maskId('pan', pan.normalized), pan: pan.normalized, gst: str(f.gst, 15).toUpperCase(), cars: Math.min(50, Math.max(1, parseInt(f.cars, 10) || 1)) });
      return { data, ref: number };
    }
    // driver
    const dob = f.dob; const age = yearsAgo(dob);
    if (!dob || isNaN(age) || age < r.minAge || age > r.maxAge + 1) throw bad(`Drivers must be ${r.minAge}–${r.maxAge} years old`);
    if (!r.licenceTypes.includes(f.licenceType)) throw bad('A commercial licence (LMV Transport with badge) is required');
    const dl = V.validateId('dl', f.dl);
    if (!dl.ok) throw bad(dl.error || 'Enter a valid driving licence number');
    if (!f.dlIssue || yearsAgo(f.dlIssue) < r.minLicenceYears) throw bad(`Your licence must be at least ${r.minLicenceYears} years old`);
    if (!f.dlExpiry || daysFromNow(f.dlExpiry) < r.minLicenceValidDays) throw bad('Your licence must be valid for at least 6 more months');
    const exp = parseInt(f.experience, 10);
    if (!(exp >= r.minExperience && exp <= 45)) throw bad(`At least ${r.minExperience} years of commercial driving experience is needed`);
    if (f.hindi !== true) throw bad('Drivers must speak Hindi');
    if (f.smartphone !== true) throw bad('An Android smartphone is needed for trips and GPS');
    const aad = V.validateId('aadhaar', f.aadhaar);
    if (!aad.ok) throw bad('Enter a valid Aadhaar number');
    if (db.prepare('SELECT 1 FROM drivers WHERE phone_hash = ?').get(phoneHash(phone))) throw bad('This mobile number is already a Shubh-Travel driver');
    if (db.prepare("SELECT 1 FROM partner_apps WHERE kind='driver' AND ref = ? AND status NOT IN ('rejected')").get(dl.normalized)) throw bad('An application with this licence is already in progress');
    Object.assign(data, { dob, licenceType: f.licenceType, dl: dl.normalized, dlMasked: V.maskId('dl', dl.normalized), dlIssue: f.dlIssue, dlExpiry: f.dlExpiry,
      experience: exp, english: f.english === true, aadhaar: aad.normalized, aadhaarMasked: V.maskId('aadhaar', aad.normalized), hasPcc: f.hasPcc === true });
    return { data, ref: dl.normalized };
  }

  const publicView = (a) => {
    const r = R()[a.kind], docs = J(a.docs_json, {});
    return {
      id: a.id, kind: a.kind, status: a.status, statusLabel: STATUS_LABELS[a.status] || a.status, name: decPII(a.name_enc),
      stages: r.stages.map(([k, label]) => ({ key: k, label })), rejectReason: a.status === 'rejected' ? a.reject_reason : undefined,
      docs: [...r.docs, ...(r.extraDocs || [])].map(([k, label]) => ({ key: k, label, uploaded: !!docs[k], required: reqFor(a).includes(k) })),
      events: db.prepare('SELECT at, status, message FROM partner_events WHERE app_id = ? AND public = 1 ORDER BY id').all(a.id),
      createdAt: a.created_at,
    };
  };

  app.get('/api/partners/rules', (req, res) => res.json({ ...R(), cities: NCR_CITIES }));

  app.post('/api/partners', wrap(async (req, res) => {
    rateLimit('partner-try:' + req.ip, 40, 3600000);   // form attempts (people correct mistakes)
    const kind = req.body?.kind === 'driver' ? 'driver' : req.body?.kind === 'fleet' ? 'fleet' : null;
    if (!kind) throw bad('Choose fleet partner or driver');
    const { data, ref } = validate(kind, req.body);
    rateLimit('partner:' + req.ip, 6, 3600000);        // created applications
    const id = `${kind === 'fleet' ? 'FP' : 'DR'}${new Date().toISOString().slice(2, 10).replace(/-/g, '')}${sec.token(3).toUpperCase()}`;
    const t = sec.token();
    db.prepare(`INSERT INTO partner_apps (id, kind, status, access_token, name_enc, phone_enc, email_enc, phone_hash, data_enc, ref) VALUES (?,?,?,?,?,?,?,?,?,?)`)
      .run(id, kind, 'otp_pending', t, encPII(data.name), encPII(data.phone), encPII(data.email), phoneHash(data.phone), sec.encrypt(JSON.stringify(data)), ref);
    event(id, 'otp_pending', 'Application started');
    const otp = await issueOtp({ id: 'partner:' + id, phone: data.phone, email: data.email }, `verify your ${kind === 'fleet' ? 'fleet partner' : 'driver'} application ${id}`);
    res.status(201).json({ id, t, otp });
  }));

  app.post('/api/partners/:id/otp', wrap(async (req, res) => {
    const a = auth(req);
    if (a.status !== 'otp_pending') return res.json({ ok: true, status: a.status });
    if (req.body.resend) return res.json(await issueOtp({ id: 'partner:' + a.id, phone: decPII(a.phone_enc), email: decPII(a.email_enc) }, `verify your application ${a.id}`));
    checkOtp('partner:' + a.id, req.body.code);
    setStatus(a.id, 'docs_pending'); event(a.id, 'docs_pending', 'Mobile verified by OTP');
    res.json({ ok: true, status: 'docs_pending' });
  }));

  app.get('/api/partners/:id', (req, res) => res.json(publicView(auth(req))));

  // one document per request (keeps uploads small); allowed while documents are being collected or when we asked for a re-upload
  app.post('/api/partners/:id/docs', (req, res) => {
    const a = auth(req);
    if (!['docs_pending', 'on_hold'].includes(a.status)) throw bad('Documents can’t be changed at this stage');
    rateLimit('pdoc:' + a.id, 40, 3600000);
    const key = String(req.body.key || '');
    if (!allDocKeys(a.kind).includes(key)) throw bad('Unknown document');
    const m = String(req.body.file || '').match(/^data:(image\/(png|jpeg|webp)|application\/pdf);base64,([A-Za-z0-9+/=]+)$/);
    if (!m) throw bad('Upload a JPG, PNG, WEBP or PDF file');
    const buf = Buffer.from(m[3], 'base64');
    if (buf.length > 2.5 * 1024 * 1024) throw bad('File must be under 2.5 MB');
    const magic = { png: [0x89, 0x50, 0x4e, 0x47], jpeg: [0xff, 0xd8, 0xff], webp: [0x52, 0x49, 0x46, 0x46], pdf: [0x25, 0x50, 0x44, 0x46] }[m[2] || 'pdf'];
    if (!magic.every((x, i) => buf[i] === x)) throw bad('This file is damaged or not the type it claims to be');
    const file = `partner-${a.id}-${key}.${m[2] || 'pdf'}.enc`;
    fs.writeFileSync(path.join(dataDir, 'uploads', file), sec.encryptBuf(buf));
    const docs = J(a.docs_json, {}); docs[key] = { file, at: iso(), size: buf.length };
    db.prepare('UPDATE partner_apps SET docs_json = ?, updated_at = ? WHERE id = ?').run(JSON.stringify(docs), iso(), a.id);
    res.json({ ok: true, key });
  });

  app.post('/api/partners/:id/submit', wrap(async (req, res) => {
    const a = auth(req);
    if (!['docs_pending', 'on_hold'].includes(a.status)) throw bad('This application is already submitted');
    const docs = J(a.docs_json, {});
    const need = reqFor(a);
    const missing = [...R()[a.kind].docs, ...(R()[a.kind].extraDocs || [])].filter(([k]) => need.includes(k) && !docs[k]).map(([, l]) => l);
    if (missing.length) throw bad('Please upload: ' + missing.join(', '));
    setStatus(a.id, 'submitted'); event(a.id, 'submitted', a.status === 'on_hold' ? 'Updated documents submitted' : 'Application submitted with all documents');
    const fresh = get(a.id);
    await notifyApplicant(fresh, 'we have received your application and will review it within 2 working days.');
    const o = ownerContacts();
    const msg = `New ${a.kind === 'fleet' ? 'fleet partner (car)' : 'driver'} application ${a.id} from ${decPII(a.name_enc)}. Review: ${cfg.publicUrl || ''}/#/admin?tab=partners&app=${a.id}`;
    await Promise.allSettled([sendToPhone(o.phone, msg), V.validEmail(o.email) ? sendEmail(o.email, `New partner application ${a.id}`, msg) : null]);
    res.json(publicView(fresh));
  }));

  // ----- owner / office -----
  app.get('/api/admin/partners', requireAdmin, (req, res) => {
    const rows = db.prepare('SELECT * FROM partner_apps ORDER BY created_at DESC LIMIT 300').all();
    res.json(rows.map((a) => ({ id: a.id, kind: a.kind, status: a.status, statusLabel: STATUS_LABELS[a.status], name: decPII(a.name_enc), phone: decPII(a.phone_enc),
      ref: a.ref, docs: Object.keys(J(a.docs_json, {})).length, createdAt: a.created_at, updatedAt: a.updated_at })));
  });

  app.get('/api/admin/partners/:id', requireAdmin, (req, res) => {
    const a = get(req.params.id);
    const data = J(sec.decrypt(a.data_enc), {});
    audit(req, 'partner_viewed', a.id);
    res.json({ ...publicView(a), data, checks: J(a.checks_json, {}), rules: R()[a.kind], rejectReason: a.reject_reason,
      events: db.prepare('SELECT at, status, message, actor, public FROM partner_events WHERE app_id = ? ORDER BY id').all(a.id) });
  });

  app.get('/api/admin/partners/:id/docs/:key', requireAdmin, (req, res) => {
    const a = get(req.params.id);
    const doc = J(a.docs_json, {})[req.params.key];
    if (!doc) throw new HttpError(404, 'Document not uploaded');
    audit(req, 'partner_doc_viewed', `${a.id} ${req.params.key}`);
    const ext = doc.file.replace(/\.enc$/, '').split('.').pop();
    res.set('Cache-Control', 'no-store');
    res.type({ png: 'image/png', jpeg: 'image/jpeg', webp: 'image/webp', pdf: 'application/pdf' }[ext] || 'application/octet-stream');
    res.send(sec.decryptBuf(fs.readFileSync(path.join(dataDir, 'uploads', path.basename(doc.file)))));
  });

  // Move the application along. Each stage needs the previous one; reject / hold need a reason the applicant will see.
  app.post('/api/admin/partners/:id/status', requireAdmin, wrap(async (req, res) => {
    const a = get(req.params.id);
    const order = R()[a.kind].stages.map(([k]) => k);
    const to = String(req.body.status || '');
    const note = str(req.body.note, 400);
    if (req.body.checks && typeof req.body.checks === 'object') db.prepare('UPDATE partner_apps SET checks_json = ? WHERE id = ?').run(JSON.stringify(req.body.checks), a.id);
    if (['approved', 'rejected'].includes(a.status)) throw bad('This application is already closed');
    if (to === 'rejected' || to === 'on_hold') {
      if (note.length < 5) throw bad('Write the reason – the applicant will see it');
      db.prepare('UPDATE partner_apps SET status = ?, reject_reason = ?, updated_at = ? WHERE id = ?').run(to, to === 'rejected' ? note : a.reject_reason, iso(), a.id);
      event(a.id, to, to === 'rejected' ? `Not approved: ${note}` : `Action needed: ${note}`, req.admin.username);
      audit(req, 'partner_' + to, `${a.id}: ${note}`);
      await notifyApplicant(get(a.id), to === 'rejected' ? `sorry, your application was not approved. Reason: ${note}.` : `we need something from you: ${note}. Please open the link and update your documents.`);
      return res.json({ ok: true, status: to });
    }
    const cur = order.indexOf(a.status), next = order.indexOf(to);
    if (next < 1 || (cur >= 0 && next !== cur + 1)) throw bad(`Next stage after "${STATUS_LABELS[a.status] || a.status}" is "${STATUS_LABELS[order[cur + 1]] || order[cur + 1]}"`);
    // A car never goes past police verification without the driver's certificate on file
    if (a.kind === 'fleet' && a.status === 'police' && !J(a.docs_json, {}).driver_pcc) throw bad('The driver’s police verification certificate is not uploaded yet – use “Ask for changes” so the partner uploads it');
    if (to === 'approved') {
      const data = J(sec.decrypt(a.data_enc), {});
      if (a.kind === 'fleet') {
        if (db.prepare('SELECT 1 FROM vehicles WHERE number = ?').get(data.number)) throw bad('This car is already in the fleet');
        db.prepare('INSERT INTO vehicles (number, model, color, fuel, year, gps_device_id, active) VALUES (?,?,?,?,?,?,1)')
          .run(data.number, data.model, data.colour, data.fuel, data.year, 'st-' + sec.token(4));
        // the police-verified driver of this car joins the driver list too
        const dv = data.driver;
        if (dv && !db.prepare('SELECT 1 FROM drivers WHERE phone_hash = ?').get(phoneHash(dv.phone))) {
          db.prepare('INSERT INTO drivers (name, phone_enc, phone_hash, dl_masked, app_id) VALUES (?,?,?,?,?)').run(dv.name, encPII(dv.phone), phoneHash(dv.phone), dv.dlMasked, a.id);
        }
      } else {
        db.prepare('INSERT INTO drivers (name, phone_enc, phone_hash, dl_masked, app_id) VALUES (?,?,?,?,?)').run(data.name, encPII(data.phone), phoneHash(data.phone), data.dlMasked, a.id);
      }
    }
    setStatus(a.id, to);
    const label = R()[a.kind].stages.find(([k]) => k === to)?.[1] || to;
    event(a.id, to, note ? `${label} – ${note}` : label, req.admin.username);
    audit(req, 'partner_status', `${a.id} → ${to}`);
    await notifyApplicant(get(a.id), to === 'approved'
      ? (a.kind === 'fleet' ? 'congratulations! Your car is approved and now part of the Shubh-Travel fleet.' : 'congratulations! You are now an approved Shubh-Travel driver.')
      : `your application moved to: ${label}.`);
    res.json({ ok: true, status: to });
  }));

  app.get('/api/admin/drivers', requireAdmin, (req, res) => res.json(db.prepare('SELECT id, name, phone_enc, dl_masked, app_id, active, created_at FROM drivers ORDER BY id DESC').all()
    .map((x) => ({ id: x.id, name: x.name, phone: decPII(x.phone_enc), dlMasked: x.dl_masked, appId: x.app_id, active: !!x.active, createdAt: x.created_at }))));
  void geo;
}

module.exports = { register, rules, STATUS_LABELS, NCR_CITIES };
