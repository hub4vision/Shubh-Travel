// Public partner pages: "Attach your car" (#/attach-car), "Drive with Shubh-Travel" (#/drive) and the private status page
// (#/partner-status/<id>?t=<token>) where applicants upload documents and follow the review.
import { $, $$, esc, api, toast, busy, store, state } from './core.js';

let rulesP = null;
const getRules = () => (rulesP ||= api('/api/partners/rules'));
const saveApp = (kind, id, t) => store.set('partnerApp-' + kind, { id, t });

const HERO = {
  fleet: { icon: '🚘', title: 'Attach your car with Shubh-Travel', sub: 'Steady airport, outstation and corporate trips for your Dzire across Delhi NCR.', points: ['📈 Regular bookings', '🧾 Clear trip-wise statements', '🛰️ GPS & dashcam support', '🏢 Corporate & B2B trips'] },
  driver: { icon: '🧑‍✈️', title: 'Drive with Shubh-Travel', sub: 'Join a safety-first cab team in Delhi NCR. Quality drivers only.', points: ['🚖 Regular trips', '🎓 Free 40-hour training', '🛡️ Safety-first team', '📱 Simple app & GPS'] },
};

export async function renderPartner(main, kind) {
  const h = HERO[kind];
  const saved = store.get('partnerApp-' + kind);
  main.innerHTML = `<section class="my-hero"><div class="my-hero-in"><div><p class="small" style="opacity:.85">Partner with ${esc(state.config.business.name)}</p>
      <h1>${h.icon} ${esc(h.title)}</h1><p style="opacity:.92">${esc(h.sub)}</p></div>
      <div class="p-points">${h.points.map((p) => `<span>${esc(p)}</span>`).join('')}</div></div></section>
    <div class="wrap">
      ${saved ? `<div class="alert info mb">You have an application in progress: <b>${esc(saved.id)}</b>. <a href="#/partner-status/${esc(saved.id)}?t=${esc(saved.t)}">Continue / check status →</a></div>` : ''}
      <div class="p-grid"><aside id="pRules" class="card"><span class="spinner"></span></aside><div id="pForm" class="card"><span class="spinner"></span></div></div>
      <p class="small muted mt">${kind === 'fleet' ? 'Want to drive instead? <a href="#/drive">Drive with Shubh-Travel →</a>' : 'Own a Dzire? <a href="#/attach-car">Attach your car →</a>'}</p>
    </div>`;
  const R = await getRules(), r = R[kind];
  $('#pRules').innerHTML = `<h3>Who can join – strict rules</h3><p class="small muted mb">We keep quality high for our customers. Applications that don't meet every rule are not accepted.</p>
    <ul class="p-rules">${r.list.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
    <h3 class="mt2">How it works</h3><ol class="p-steps"><li>Fill the form & verify your mobile (OTP)</li><li>Upload documents (${r.docs.filter(([k]) => !(r.optionalDocs || []).includes(k)).length} required)</li>${r.stages.slice(1).map(([, l]) => `<li>${esc(l)}</li>`).join('')}</ol>
    <p class="small muted mt">Questions? Call <a href="tel:${esc(state.config.business.phone)}">${esc(state.config.business.phone)}</a></p>`;
  formStep(kind, R);
}

const opt = (list, sel) => list.map((x) => `<option ${x === sel ? 'selected' : ''}>${esc(x)}</option>`).join('');
const chk = (id, label) => `<label class="row small consent" style="gap:8px;align-items:flex-start"><input type="checkbox" data-decl="${id}" style="width:auto;min-height:auto;margin-top:3px"> <span>${esc(label)}</span></label>`;

function formStep(kind, R) {
  const r = R[kind], y = new Date().getFullYear();
  const common = `<div class="grid g2">
      <label class="f">Full name <span class="req">*</span><input name="name" required autocomplete="name"></label>
      <label class="f">Mobile number <span class="req">*</span><input name="phone" type="tel" inputmode="numeric" maxlength="14" required autocomplete="tel-national" placeholder="10-digit mobile"></label>
      <label class="f">Email <span class="req">*</span><input name="email" type="email" required autocomplete="email"></label>
      <label class="f">City <span class="req">*</span><select name="city" required><option value="">Select</option>${opt(R.cities)}</select></label></div>
    <label class="f">Address<input name="address" maxlength="200" autocomplete="street-address"></label>`;
  const fleet = () => `<h3 class="mt">Your car</h3><div class="grid g3">
      <label class="f">Model <span class="req">*</span><select name="model">${opt(r.models)}</select></label>
      <label class="f">Model year <span class="req">*</span><select name="year">${Array.from({ length: y - r.minYear + 1 }, (_, i) => y - i).map((v) => `<option>${v}</option>`).join('')}</select><span class="hint">${r.minYear} or newer</span></label>
      <label class="f">Km driven <span class="req">*</span><input name="km" inputmode="numeric" required placeholder="e.g. 42000"><span class="hint">under 1,00,000 km</span></label>
      <label class="f">Colour <span class="req">*</span><select name="colour">${opt(r.colours)}</select></label>
      <label class="f">Fuel <span class="req">*</span><select name="fuel">${opt(r.fuels)}</select></label>
      <label class="f">Registration no. <span class="req">*</span><input name="number" required autocapitalize="characters" placeholder="UP16AT1234"></label>
      <label class="f">Permit <span class="req">*</span><select name="permit">${opt(r.permits)}</select></label>
      <label class="f">Insurance type <span class="req">*</span><select name="insuranceType"><option>Comprehensive</option><option>Third party</option></select></label>
      <label class="f">Number of cars you own<input name="cars" type="number" min="1" max="50" value="1"></label></div>
    <label class="row small consent" style="gap:8px"><input type="checkbox" name="commercial" style="width:auto;min-height:auto"> <span>The car has <b>commercial (yellow plate)</b> registration <span class="req">*</span></span></label>
    <h3 class="mt">Valid until <span class="hint">(insurance, permit, fitness 60+ days; PUC 30+ days)</span></h3><div class="grid g4">
      ${['insurance', 'permit', 'fitness', 'puc'].map((k) => `<label class="f">${k === 'puc' ? 'PUC' : k[0].toUpperCase() + k.slice(1)} <span class="req">*</span><input type="date" name="exp_${k}" required></label>`).join('')}</div>
    <h3 class="mt">Owner KYC</h3><div class="grid g2"><label class="f">Owner PAN <span class="req">*</span><input name="pan" required autocapitalize="characters" maxlength="10" placeholder="ABCDE1234F"></label>
      <label class="f">GSTIN (if any)<input name="gst" maxlength="15" autocapitalize="characters"></label></div>
    <h3 class="mt">Who will drive this car? <span class="req">*</span></h3>
    <div class="seg p-dmode" role="radiogroup" aria-label="Who will drive"><label><input type="radio" name="dmode" value="self" checked> I will drive it myself</label><label><input type="radio" name="dmode" value="driver"> My driver will drive it</label></div>
    <div class="grid g2" id="dWho" hidden>
      <label class="f">Driver’s full name <span class="req">*</span><input name="dname" autocomplete="off"></label>
      <label class="f">Driver’s mobile <span class="req">*</span><input name="dphone" type="tel" inputmode="numeric" maxlength="14" placeholder="10-digit mobile"></label></div>
    <div class="grid g2">
      <label class="f">Driver’s licence number <span class="req">*</span><input name="ddl" required autocapitalize="characters" placeholder="DL-0420110012345"></label>
      <label class="f">Licence valid until <span class="req">*</span><input type="date" name="ddlExp" required><span class="hint">6+ months from today</span></label></div>
    <label class="row small consent" style="gap:8px"><input type="checkbox" name="dcommercial" style="width:auto;min-height:auto"> <span>The licence is <b>commercial (LMV Transport with badge)</b> <span class="req">*</span></span></label>
    <h3 class="mt">Driver police verification <span class="req">*</span></h3>
    <p class="small muted">Required for every driver – it keeps our passengers safe. Get it from your state police citizen portal / app or the local police station (tenant / employee verification), or let us apply for you.</p>
    <div class="seg p-dmode" role="radiogroup" aria-label="Police verification"><label><input type="radio" name="pcc" value="have" checked> Driver has a certificate (last 6 months)</label><label><input type="radio" name="pcc" value="apply"> Apply through Shubh-Travel</label></div>
    <div class="grid g2" id="pccHave"><label class="f">Date on the certificate <span class="req">*</span><input type="date" name="pccDate"><span class="hint">upload it with the documents next</span></label></div>
    <div class="alert info small" id="pccApply" hidden>We will help the driver apply. The car is activated only after the police verification certificate is uploaded and checked.</div>`;
  const driver = () => `<h3 class="mt">About you</h3><div class="grid g3">
      <label class="f">Date of birth <span class="req">*</span><input type="date" name="dob" required></label>
      <label class="f">Aadhaar number <span class="req">*</span><input name="aadhaar" inputmode="numeric" maxlength="14" required placeholder="1234 5678 9012"></label>
      <label class="f">Commercial driving experience <span class="req">*</span><select name="experience">${Array.from({ length: 30 }, (_, i) => i + 1).map((v) => `<option value="${v}" ${v === 5 ? 'selected' : ''}>${v} year${v > 1 ? 's' : ''}</option>`).join('')}</select></label></div>
    <h3 class="mt">Driving licence</h3><div class="grid g2">
      <label class="f">Licence type <span class="req">*</span><select name="licenceType">${opt([...r.licenceTypes, 'LMV (private / non-transport)'])}</select></label>
      <label class="f">Licence number <span class="req">*</span><input name="dl" required autocapitalize="characters" placeholder="DL-0420110012345"></label>
      <label class="f">Issued on <span class="req">*</span><input type="date" name="dlIssue" required><span class="hint">3+ years ago</span></label>
      <label class="f">Valid until <span class="req">*</span><input type="date" name="dlExpiry" required><span class="hint">6+ months from today</span></label></div>
    <div class="grid g2 mt">
      <label class="row small consent" style="gap:8px"><input type="checkbox" name="hindi" style="width:auto;min-height:auto"> <span>I speak Hindi <span class="req">*</span></span></label>
      <label class="row small consent" style="gap:8px"><input type="checkbox" name="english" style="width:auto;min-height:auto"> <span>I can speak basic English</span></label>
      <label class="row small consent" style="gap:8px"><input type="checkbox" name="smartphone" style="width:auto;min-height:auto"> <span>I use an Android smartphone <span class="req">*</span></span></label>
      <label class="row small consent" style="gap:8px"><input type="checkbox" name="hasPcc" style="width:auto;min-height:auto"> <span>I have a police clearance certificate from the last 6 months</span></label></div>`;
  $('#pForm').innerHTML = `<h2>${kind === 'fleet' ? 'Car & owner details' : 'Your details'}</h2><p class="small muted mb">Takes about 5 minutes. Keep your documents ready to upload next.</p>
    <form id="pf" class="grid">${common}${kind === 'fleet' ? fleet() : driver()}
      <h3 class="mt">Declarations <span class="req">*</span></h3><div class="grid" style="gap:8px">${r.declarations.map(([k, l]) => chk(k, l)).join('')}</div>
      <div class="alert err" id="pErr" hidden></div>
      <button class="btn btn-block">Continue – verify mobile by OTP →</button></form>`;
  if (kind === 'fleet') {
    const sync = () => {
      const pf = $('#pf'), self = pf.dmode.value === 'self', have = pf.pcc.value === 'have';
      $('#dWho').hidden = self; pf.dname.required = !self; pf.dphone.required = !self;
      $('#pccHave').hidden = !have; pf.pccDate.required = have; $('#pccApply').hidden = have;
    };
    $$('input[name="dmode"], input[name="pcc"]', $('#pf')).forEach((x) => x.addEventListener('change', sync)); sync();
  }
  $('#pf').onsubmit = async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    const box = (n) => !!e.target.querySelector(`[name="${n}"]`)?.checked;
    const form = { ...f, decl: Object.fromEntries($$('[data-decl]', e.target).map((x) => [x.dataset.decl, x.checked])) };
    if (kind === 'fleet') Object.assign(form, { commercial: box('commercial'), expiry: { insurance: f.exp_insurance, permit: f.exp_permit, fitness: f.exp_fitness, puc: f.exp_puc },
      driver: { mode: f.dmode, name: f.dname, phone: f.dphone, dl: f.ddl, dlExpiry: f.ddlExp, commercialDl: box('dcommercial'), pcc: f.pcc, pccDate: f.pccDate } });
    else Object.assign(form, { hindi: box('hindi'), english: box('english'), smartphone: box('smartphone'), hasPcc: box('hasPcc') });
    const err = $('#pErr'); err.hidden = true;
    const btn = $('button', e.target); busy(btn, true, 'Checking…');
    try {
      const r2 = await api('/api/partners', { method: 'POST', body: { kind, form } });
      saveApp(kind, r2.id, r2.t);
      otpStep(kind, r2, form);
    } catch (er) { err.textContent = er.message; err.hidden = false; busy(btn, false); err.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
  };
}

function otpStep(kind, app, form) {
  $('#pForm').innerHTML = `<div class="center"><h2>Verify your mobile</h2><p class="muted mt">Application <b>${esc(app.id)}</b>. Enter the 6-digit OTP sent to <b>+91 ${esc(String(form.phone).replace(/\D/g, '').slice(-10).replace(/^(\d{2})\d{4}/, '$1XXXX'))}</b> and your email.</p>
    ${app.otp?.devOtp ? `<div class="alert info small mt">Test mode: your OTP is <b>${esc(app.otp.devOtp)}</b></div>` : ''}
    <input id="potp" class="otp-input mt" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="••••••">
    <div class="alert err" id="poErr" hidden></div>
    <div class="row mt" style="justify-content:center"><button class="btn" id="pv">Verify & upload documents →</button><button class="btn btn-ghost" id="pres">Resend</button></div></div>`;
  $('#pv').onclick = async (e) => {
    busy(e.currentTarget, true);
    try { await api(`/api/partners/${app.id}/otp`, { method: 'POST', body: { t: app.t, code: $('#potp').value } }); location.hash = `#/partner-status/${app.id}?t=${app.t}`; }
    catch (er) { const x = $('#poErr'); x.textContent = er.message; x.hidden = false; busy(e.currentTarget, false); }
  };
  $('#pres').onclick = async () => { try { const o = await api(`/api/partners/${app.id}/otp`, { method: 'POST', body: { t: app.t, resend: true } }); toast(o.devOtp ? `Test OTP: ${o.devOtp}` : 'OTP sent again'); } catch (er) { toast(er.message, true); } };
}

// Shrink photos before upload (phones take 4–8 MB pictures); PDFs go as they are (max 2.5 MB)
function readFile(f) {
  return new Promise((res, rej) => {
    const rd = new FileReader();
    rd.onerror = () => rej(new Error('Could not read the file'));
    if (f.type === 'application/pdf') { if (f.size > 2.5 * 1024 * 1024) return rej(new Error('PDF must be under 2.5 MB')); rd.onload = () => res(rd.result); return rd.readAsDataURL(f); }
    if (!/^image\//.test(f.type)) return rej(new Error('Upload a photo (JPG/PNG) or a PDF'));
    rd.onload = () => {
      const img = new Image();
      img.onload = () => {
        const k = Math.min(1, 1600 / Math.max(img.width, img.height));
        const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        res(c.toDataURL('image/jpeg', 0.82));
      };
      img.onerror = () => rej(new Error('This image could not be opened'));
      img.src = rd.result;
    };
    rd.readAsDataURL(f);
  });
}

export async function renderPartnerStatus(main, id, params) {
  const t = params.get('t') || '';
  main.innerHTML = '<div class="wrap"><span class="spinner"></span></div>';
  let a;
  try { a = await api(`/api/partners/${encodeURIComponent(id)}?t=${encodeURIComponent(t)}`); }
  catch (e) { main.innerHTML = `<div class="wrap"><div class="alert err">${esc(e.message)}</div><a class="btn mt" href="#/attach-car">Attach your car</a> <a class="btn btn-ghost mt" href="#/drive">Drive with us</a></div>`; return; }
  saveApp(a.kind, a.id, t);
  const order = a.stages.map((s) => s.key);
  const cur = order.indexOf(a.status);
  const editable = ['docs_pending', 'on_hold'].includes(a.status);
  const need = a.docs.filter((d) => d.required && !d.uploaded).length;
  main.innerHTML = `<section class="my-hero"><div class="my-hero-in"><div><p class="small" style="opacity:.85">${a.kind === 'fleet' ? 'Fleet partner application' : 'Driver application'} · ${esc(a.id)}</p>
      <h1>${a.status === 'approved' ? '🎉 ' : ''}${esc(a.statusLabel)}</h1><p style="opacity:.9">Hi ${esc(a.name)} – bookmark this page to follow your application.</p></div></div></section>
    <div class="wrap">
      ${a.status === 'rejected' ? `<div class="alert err mb"><b>Not approved.</b> ${esc(a.rejectReason || '')}</div>` : ''}
      ${a.status === 'on_hold' ? `<div class="alert warn mb"><b>Action needed:</b> ${esc(a.events.filter((e) => e.status === 'on_hold').pop()?.message.replace(/^Action needed: /, '') || '')}. Update the documents below and submit again.</div>` : ''}
      <div class="card mb"><h3 class="mb">Progress</h3><ol class="p-track">
        <li class="${['otp_pending'].includes(a.status) ? 'cur' : 'done'}">Mobile verified</li>
        <li class="${editable ? 'cur' : a.status === 'otp_pending' ? '' : 'done'}">Documents uploaded</li>
        ${a.stages.map((s, i) => `<li class="${cur > i || a.status === 'approved' ? 'done' : cur === i ? 'cur' : ''}">${esc(s.label)}</li>`).join('')}</ol></div>
      ${editable ? `<div class="card mb"><div class="row between mb"><h3>Upload documents</h3><span class="small muted">${need ? `${need} required left` : 'All required documents uploaded ✓'}</span></div>
        <p class="small muted mb">Clear photo or PDF of each document. Photos are resized automatically. Stored encrypted – only our verification team can see them.</p>
        <div class="p-docs">${a.docs.map((d) => `<label class="p-doc ${d.uploaded ? 'ok' : ''}"><span><b>${esc(d.label)}</b>${d.required ? ' <span class="req">*</span>' : ' <span class="small muted">(optional)</span>'}<br><span class="small ${d.uploaded ? 'ok-t' : 'muted'}" data-st="${d.key}">${d.uploaded ? '✓ Uploaded – tap to replace' : 'Tap to upload'}</span></span>
          <input type="file" accept="image/*,application/pdf" capture="environment" data-doc="${d.key}" hidden></label>`).join('')}</div>
        <div class="alert err" id="sErr" hidden></div>
        <button class="btn btn-block mt" id="psub" ${need ? 'disabled' : ''}>Submit application</button></div>` : ''}
      <div class="card"><h3 class="mb">Updates</h3><ul class="p-events">${a.events.slice().reverse().map((e) => `<li><span class="small muted">${esc(new Date(e.at.replace(' ', 'T') + (e.at.includes('Z') ? '' : 'Z')).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }))}</span><br>${esc(e.message)}</li>`).join('')}</ul></div>
    </div>`;
  if (!editable) return;
  $$('[data-doc]').forEach((inp) => inp.onchange = async () => {
    const f = inp.files[0]; if (!f) return;
    const st = $(`[data-st="${inp.dataset.doc}"]`); st.textContent = 'Uploading…'; st.className = 'small muted';
    try {
      const file = await readFile(f);
      await api(`/api/partners/${a.id}/docs`, { method: 'POST', body: { t, key: inp.dataset.doc, file } });
      renderPartnerStatus(main, id, params);
    } catch (e) { st.textContent = '⚠ ' + e.message; st.className = 'small err-t'; }
  });
  $('#psub').onclick = async (e) => {
    busy(e.currentTarget, true, 'Submitting…');
    try { await api(`/api/partners/${a.id}/submit`, { method: 'POST', body: { t } }); toast('Application submitted ✓'); renderPartnerStatus(main, id, params); }
    catch (er) { const x = $('#sErr'); x.textContent = er.message; x.hidden = false; busy(e.currentTarget, false); }
  };
}
