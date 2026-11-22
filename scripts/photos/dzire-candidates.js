// List free-licence Maruti Dzire photos on Wikimedia Commons (no download). Usage: node dzire-candidates.js > list.json
const UA = { 'User-Agent': 'ShubhTravelSite/1.0 (cab booking website; photo credits shown on site)' };
const OK = /^(CC BY(-SA)? ?[0-9.]*|CC0|Public domain|PD.*)$/i;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const seen = new Map();
  for (const q of ['Maruti Suzuki Dzire 2024', 'Maruti Suzuki Dzire', 'Maruti Suzuki Swift Dzire taxi', 'Maruti Dzire white', 'Suzuki Dzire 2017', 'Maruti Suzuki Dzire interior']) {
    let j;
    for (let t = 0; t < 5; t++) {
      const r = await fetch('https://commons.wikimedia.org/w/api.php?' + new URLSearchParams({ format: 'json', action: 'query', generator: 'search',
        gsrsearch: `${q} filetype:bitmap`, gsrnamespace: '6', gsrlimit: '20', prop: 'imageinfo', iiprop: 'url|size|extmetadata|mime', iiurlwidth: '1000' }), { headers: UA });
      try { j = JSON.parse(await r.text()); break; } catch { await wait(5000 * (t + 1)); }
    }
    for (const p of Object.values(j?.query?.pages || {})) {
      const ii = p.imageinfo?.[0]; const lic = (ii?.extmetadata?.LicenseShortName?.value || '').trim();
      if (!ii || ii.mime !== 'image/jpeg' || ii.width < 1200 || ii.width <= ii.height || !OK.test(lic) || /NC|ND/.test(lic) || !/dzire/i.test(p.title)) continue;
      seen.set(p.title, { title: p.title, thumb: ii.thumburl, source: ii.descriptionurl, license: lic, licenseUrl: ii.extmetadata?.LicenseUrl?.value || '',
        author: String(ii.extmetadata?.Artist?.value || '').replace(/<[^>]+>/g, '').trim().slice(0, 80) });
    }
    await wait(2000);
  }
  console.log(JSON.stringify([...seen.values()], null, 1));
})();
