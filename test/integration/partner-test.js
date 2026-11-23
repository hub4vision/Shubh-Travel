// Fleet partner + driver applications end to end. Usage: node partner-test.js <baseUrl>
const B = process.argv[2];
let fails = 0;
const ok = (c, m, x) => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c || x === undefined ? '' : '  → ' + JSON.stringify(x).slice(0, 300))); if (!c) fails++; };
const j = async (p, o = {}) => {
  const h = { 'Content-Type': 'application/json', ...(o.t ? { Authorization: 'Bearer ' + o.t } : {}) };
  const r = await fetch(B + p, { method: o.method || 'GET', headers: h, body: o.body ? JSON.stringify(o.body) : undefined });
  const ct = r.headers.get('content-type') || '';
  return { s: r.status, d: ct.includes('json') ? await r.json() : await r.arrayBuffer() };
};
const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const png = 'data:image/png;base64,' + Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]).toString('base64');
const Y = new Date().getFullYear();
const fleetForm = (o = {}) => ({ name: 'Ravi Fleet', phone: '9871112233', email: 'ravi@example.com', city: 'Noida', model: 'Maruti Suzuki Dzire', year: Y - 1, km: 42000, colour: 'White',
  fuel: 'CNG', number: 'UP16AT' + String(Date.now()).slice(-4), commercial: true, permit: 'All India Tourist Permit', insuranceType: 'Comprehensive',
  expiry: { insurance: day(200), permit: day(300), fitness: day(300), puc: day(90) }, pan: 'ABCPE1234F',
  driver: { mode: 'driver', name: 'Mohan Singh', phone: '9873334455', dl: 'UP16-20150012345', dlExpiry: day(700), commercialDl: true, pcc: 'have', pccDate: day(-30) },
  decl: { accident: true, features: true, gps: true, inspect: true, police: true, terms: true, data: true }, ...o });
const driverForm = (o = {}) => ({ name: 'Suresh Driver', phone: '9872223344', email: 'suresh@example.com', city: 'Delhi', dob: '1988-05-10', licenceType: 'LMV Transport (commercial) with badge',
  dl: 'DL-0420110012345', dlIssue: '2015-01-01', dlExpiry: day(900), experience: 8, hindi: true, smartphone: true, aadhaar: '2345 6789 0124',
  decl: { criminal: true, challan: true, police: true, training: true, conduct: true, data: true }, ...o });

(async () => {
  const owner = (await j('/api/admin/login', { method: 'POST', body: { username: 'owner', password: 'admin123' } })).d.token;
  let r = await j('/api/partners/rules'); ok(r.s === 200 && r.d.fleet.docs.length === 14 && r.d.fleet.stages.some((s) => s[0] === 'police') && r.d.driver.list.length >= 6, 'rules published');

  // strict rule rejections
  const bad = [
    [{ model: 'Hyundai Aura' }, /Dzire/], [{ year: Y - 6 }, /model year/], [{ km: 150000 }, /1,00,000/], [{ colour: 'Red' }, /white/i],
    [{ commercial: false }, /yellow/], [{ insuranceType: 'Third party' }, /Comprehensive/], [{ expiry: { insurance: day(20), permit: day(300), fitness: day(300), puc: day(90) } }, /60/],
    [{ city: 'Jaipur' }, /Delhi NCR/], [{ decl: { accident: true } }, /confirm/],
    [{ driver: {} }, /who will drive/], [{ driver: { mode: 'self', dl: 'UP16-20150012345', dlExpiry: day(700), commercialDl: false, pcc: 'apply' } }, /commercial licence/],
    [{ driver: { mode: 'self', dl: 'UP16-20150012345', dlExpiry: day(700), commercialDl: true, pcc: 'have', pccDate: day(-300) } }, /last 6 months/],
    [{ driver: { mode: 'self', dl: 'UP16-20150012345', dlExpiry: day(700), commercialDl: true } }, /police verification/],
  ];
  for (const [o, re] of bad) { r = await j('/api/partners', { method: 'POST', body: { kind: 'fleet', form: fleetForm(o) } }); ok(r.s === 400 && re.test(r.d.error), `fleet rule enforced: ${JSON.stringify(o).slice(0, 50)}`, r.d); }
  const dbad = [[{ dob: '2008-01-01' }, /23/], [{ licenceType: 'LMV (private)' }, /commercial/], [{ dlIssue: day(-400) }, /3 years/], [{ dlExpiry: day(60) }, /6 more months/], [{ experience: 1 }, /3 years/], [{ hindi: false }, /Hindi/], [{ aadhaar: '1234 5678 9012' }, /Aadhaar/]];
  for (const [o, re] of dbad) { r = await j('/api/partners', { method: 'POST', body: { kind: 'driver', form: driverForm(o) } }); ok(r.s === 400 && re.test(r.d.error), `driver rule enforced: ${JSON.stringify(o).slice(0, 50)}`, r.d); }

  // ----- fleet happy path -----
  const ff = fleetForm();
  r = await j('/api/partners', { method: 'POST', body: { kind: 'fleet', form: ff } });
  ok(r.s === 201 && /^FP/.test(r.d.id) && r.d.otp?.devOtp, 'fleet application created, OTP sent', r.d);
  const { id, t } = r.d; const otp = r.d.otp.devOtp;
  r = await j(`/api/partners/${id}?t=wrong`); ok(r.s === 401, 'status needs the private link');
  r = await j(`/api/partners/${id}/docs`, { method: 'POST', body: { t, key: 'rc', file: png } }); ok(r.s === 400, 'no uploads before OTP');
  r = await j(`/api/partners/${id}/otp`, { method: 'POST', body: { t, code: otp } }); ok(r.d.status === 'docs_pending', 'OTP verified');
  r = await j(`/api/partners/${id}/submit`, { method: 'POST', body: { t } }); ok(r.s === 400 && /upload/i.test(r.d.error), 'cannot submit without documents');
  r = await j(`/api/partners/${id}/docs`, { method: 'POST', body: { t, key: 'rc', file: 'data:image/png;base64,AAAA' } }); ok(r.s === 400, 'fake file rejected');
  for (const k of ['rc', 'permit', 'fitness', 'insurance', 'puc', 'owner_pan', 'owner_aadhaar', 'cheque', 'photo_front', 'photo_rear', 'photo_side', 'photo_interior', 'driver_dl', 'driver_photo']) await j(`/api/partners/${id}/docs`, { method: 'POST', body: { t, key: k, file: png } });
  r = await j(`/api/partners/${id}/submit`, { method: 'POST', body: { t } }); ok(r.s === 400 && /police verification/.test(r.d.error), 'driver has a certificate → it must be uploaded', r.d);
  await j(`/api/partners/${id}/docs`, { method: 'POST', body: { t, key: 'driver_pcc', file: png } });
  r = await j(`/api/partners/${id}/submit`, { method: 'POST', body: { t } }); ok(r.d.status === 'submitted', 'submitted with all documents incl. police verification', r.d);
  r = await j('/api/partners', { method: 'POST', body: { kind: 'fleet', form: { ...ff, phone: '9871112299' } } }); ok(r.s === 400 && /in progress/.test(r.d.error), 'same car cannot apply twice');
  r = await j('/api/admin/partners', { t: owner }); ok(r.d.some((x) => x.id === id && x.status === 'submitted'), 'owner sees the application');
  r = await j(`/api/admin/partners/${id}`, { t: owner }); ok(r.d.data.number === ff.number && r.d.data.pan === 'ABCPE1234F', 'owner sees full (decrypted) details');
  r = await j(`/api/admin/partners/${id}/docs/rc`, { t: owner }); ok(r.s === 200 && r.d.byteLength === 12, 'owner opens the decrypted document');
  r = await j(`/api/admin/partners/${id}/docs/rc`); ok(r.s === 401, 'documents need owner login');
  r = await j(`/api/admin/partners/${id}/status`, { method: 'POST', t: owner, body: { status: 'approved' } }); ok(r.s === 400, 'cannot skip stages');
  r = await j(`/api/admin/partners/${id}/status`, { method: 'POST', t: owner, body: { status: 'on_hold', note: 'Insurance copy is blurred – upload again' } }); ok(r.d.status === 'on_hold', 'owner asks for a re-upload');
  r = await j(`/api/partners/${id}?t=${t}`); ok(r.d.status === 'on_hold' && r.d.events.some((e) => /blurred/.test(e.message)), 'applicant sees what is needed');
  await j(`/api/partners/${id}/docs`, { method: 'POST', body: { t, key: 'insurance', file: png } });
  r = await j(`/api/partners/${id}/submit`, { method: 'POST', body: { t } }); ok(r.d.status === 'submitted', 'applicant re-submits');
  for (const st of ['in_review', 'police', 'inspection', 'agreement', 'approved']) { r = await j(`/api/admin/partners/${id}/status`, { method: 'POST', t: owner, body: { status: st, note: st === 'inspection' ? '40-point check passed' : '' } }); ok(r.d.status === st, `fleet stage → ${st}`, r.d); }
  r = await j('/api/admin/vehicles', { t: owner }); ok(Array.isArray(r.d) && r.d.some((v) => v.number === ff.number), 'approved car added to the fleet', r.d);
  r = await j('/api/admin/drivers', { t: owner }); ok(r.d.some((x) => x.appId === id && x.phone === '9873334455'), 'the car’s police-verified driver added to the driver list');
  // driver without a certificate ("apply through us"): the car can’t pass the police stage until the certificate is uploaded
  const f2 = fleetForm({ number: 'UP16BT' + String(Date.now()).slice(-4), phone: '9871115566', driver: { mode: 'self', dl: 'UP16-20150054321', dlExpiry: day(700), commercialDl: true, pcc: 'apply' } });
  r = await j('/api/partners', { method: 'POST', body: { kind: 'fleet', form: f2 } }); const id2 = r.d.id, t2 = r.d.t;
  await j(`/api/partners/${id2}/otp`, { method: 'POST', body: { t: t2, code: r.d.otp.devOtp } });
  for (const k of ['rc', 'permit', 'fitness', 'insurance', 'puc', 'owner_pan', 'owner_aadhaar', 'cheque', 'photo_front', 'photo_rear', 'photo_side', 'photo_interior', 'driver_dl', 'driver_photo']) await j(`/api/partners/${id2}/docs`, { method: 'POST', body: { t: t2, key: k, file: png } });
  r = await j(`/api/partners/${id2}/submit`, { method: 'POST', body: { t: t2 } }); ok(r.d.status === 'submitted', 'owner-driver applying for police verification can submit', r.d);
  for (const st of ['in_review', 'police']) await j(`/api/admin/partners/${id2}/status`, { method: 'POST', t: owner, body: { status: st } });
  r = await j(`/api/admin/partners/${id2}/status`, { method: 'POST', t: owner, body: { status: 'inspection' } }); ok(r.s === 400 && /police verification certificate/.test(r.d.error), 'no police certificate → car cannot move past police verification', r.d);
  await j(`/api/admin/partners/${id2}/status`, { method: 'POST', t: owner, body: { status: 'on_hold', note: 'Please upload the driver police verification certificate' } });
  await j(`/api/partners/${id2}/docs`, { method: 'POST', body: { t: t2, key: 'driver_pcc', file: png } });
  await j(`/api/partners/${id2}/submit`, { method: 'POST', body: { t: t2 } });
  for (const st of ['in_review', 'police', 'inspection']) r = await j(`/api/admin/partners/${id2}/status`, { method: 'POST', t: owner, body: { status: st } });
  ok(r.d.status === 'inspection', 'after the certificate is uploaded the car moves on to inspection', r.d);

  // ----- driver happy path + rejection -----
  r = await j('/api/partners', { method: 'POST', body: { kind: 'driver', form: driverForm() } });
  const dId = r.d.id, dt = r.d.t;
  await j(`/api/partners/${dId}/otp`, { method: 'POST', body: { t: dt, code: r.d.otp.devOtp } });
  for (const k of ['dl_front', 'dl_back', 'aadhaar', 'pan', 'photo']) await j(`/api/partners/${dId}/docs`, { method: 'POST', body: { t: dt, key: k, file: png } });
  r = await j(`/api/partners/${dId}/submit`, { method: 'POST', body: { t: dt } }); ok(r.d.status === 'submitted', 'driver submitted (address/PCC/medical optional)', r.d);
  r = await j(`/api/admin/partners/${dId}/status`, { method: 'POST', t: owner, body: { status: 'rejected', note: '' } }); ok(r.s === 400, 'rejection needs a reason');
  for (const st of ['in_review', 'verification', 'training', 'approved']) { r = await j(`/api/admin/partners/${dId}/status`, { method: 'POST', t: owner, body: { status: st } }); ok(r.d.status === st, `driver stage → ${st}`); }
  r = await j('/api/admin/drivers', { t: owner }); ok(r.d.some((x) => x.appId === dId && x.phone === '9872223344'), 'approved driver added to the driver list');
  r = await j('/api/partners', { method: 'POST', body: { kind: 'driver', form: driverForm({ dl: 'DL-0420110012346' }) } }); ok(r.s === 400 && /already a Shubh-Travel driver/.test(r.d.error), 'approved driver cannot apply again');

  console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
