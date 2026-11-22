// Fetch free-licence destination photos from Wikimedia Commons (CC BY / CC BY-SA / CC0 / public domain only).
// Usage: node fetch-photos.js <outDir>   → writes <key>-<n>.jpg (900px wide) + credits.json
const fs = require('fs'), path = require('path');
const out = process.argv[2];
fs.mkdirSync(out, { recursive: true });
const UA = { 'User-Agent': 'ShubhTravelSite/1.0 (cab booking website; photo credits shown on site)' };
const DEST = {
  agra: ['Taj Mahal', 'Agra Fort', 'Mehtab Bagh Taj Mahal view', 'Itimad-ud-Daulah tomb'],
  mathura: ['Prem Mandir Vrindavan', 'Vishram Ghat Mathura', 'Banke Bihari Temple Vrindavan', 'Govind Dev temple Vrindavan'],
  jaipur: ['Hawa Mahal', 'Amber Fort Jaipur', 'Jal Mahal Jaipur', 'Patrika Gate Jaipur'],
  chandigarh: ['Rock Garden Chandigarh', 'Sukhna Lake Chandigarh', 'Open Hand Monument Chandigarh', 'Capitol Complex Chandigarh'],
  haridwar: ['Har Ki Pauri Haridwar', 'Ganga Aarti Haridwar', 'Haridwar Ganges ghat', 'Chandi Devi Temple Haridwar ropeway'],
  rishikesh: ['Lakshman Jhula Rishikesh', 'Ram Jhula Rishikesh', 'Triveni Ghat Rishikesh', 'Rishikesh river rafting Ganges'],
  dehradun: ['Forest Research Institute Dehradun', 'Sahastradhara Dehradun', 'Robbers Cave Dehradun', 'Mussoorie hills view'],
  nainital: ['Naini Lake Nainital', 'Nainital boats lake', 'Bhimtal lake', 'Nainital Mall Road'],
  shimla: ['Christ Church Shimla', 'The Ridge Shimla', 'Kalka Shimla Railway train', 'Shimla town view'],
  manali: ['Solang Valley', 'Hidimba Devi Temple Manali', 'Rohtang Pass', 'Beas River Manali'],
};
const OK = /^(CC BY(-SA)? ?[0-9.]*|CC0|Public domain|PD.*)$/i;
const api = async (params) => {
  const u = 'https://commons.wikimedia.org/w/api.php?' + new URLSearchParams({ format: 'json', origin: '*', ...params });
  for (let t = 0; t < 6; t++) {
    const r = await fetch(u, { headers: UA });
    const txt = await r.text();
    try { return JSON.parse(txt); } catch { await wait(5000 * (t + 1)); }
  }
  throw new Error('API kept refusing');
};
const getImg = async (url) => {
  for (let t = 0; t < 6; t++) {
    const r = await fetch(url, { headers: UA });
    if (r.ok && /image/.test(r.headers.get('content-type') || '')) return Buffer.from(await r.arrayBuffer());
    await wait(5000 * (t + 1));
  }
  return null;
};
const strip = (h) => String(h || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim().slice(0, 80);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const credits = {};
  for (const [key, queries] of Object.entries(DEST)) {
    credits[key] = [];
    const used = new Set();
    for (const q of queries) {
      const j = await api({ action: 'query', generator: 'search', gsrsearch: `${q} filetype:bitmap`, gsrnamespace: '6', gsrlimit: '12',
        prop: 'imageinfo', iiprop: 'url|size|extmetadata|mime', iiurlwidth: '900' });
      const pages = Object.values(j.query?.pages || {}).sort((a, b) => a.index - b.index);
      const pick = pages.find((p) => {
        const ii = p.imageinfo?.[0]; if (!ii || used.has(p.title)) return false;
        const lic = ii.extmetadata?.LicenseShortName?.value || '';
        return ii.mime === 'image/jpeg' && ii.width >= 1200 && ii.width > ii.height && OK.test(lic.trim()) && !/NC|ND/.test(lic);
      });
      if (!pick) { console.log('  none for', q); continue; }
      used.add(pick.title);
      const ii = pick.imageinfo[0], m = ii.extmetadata;
      const n = credits[key].length + 1, file = `${key}-${n}.jpg`;
      const buf = await getImg(ii.thumburl);
      if (!buf) { console.log('  download failed', ii.thumburl); continue; }
      fs.writeFileSync(path.join(out, file), buf);
      credits[key].push({ file, caption: q.replace(/ (Rishikesh|Haridwar|Jaipur|Chandigarh|Dehradun|Manali|Vrindavan|Mathura|Nainital|Shimla)$/, '').trim(),
        author: strip(m.Artist?.value) || 'Unknown', license: m.LicenseShortName?.value, licenseUrl: m.LicenseUrl?.value || '', source: ii.descriptionurl });
      console.log(key, file, '|', m.LicenseShortName?.value, '|', strip(m.Artist?.value));
      await wait(2000);
    }
    fs.writeFileSync(path.join(out, 'credits.json'), JSON.stringify(credits, null, 1));
  }
  fs.writeFileSync(path.join(out, 'credits.json'), JSON.stringify(credits, null, 1));
})().catch((e) => { console.error(e); process.exit(1); });
