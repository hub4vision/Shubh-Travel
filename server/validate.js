// Format / checksum validation for Indian identity documents and contact details.
// This is offline validation only. Ownership verification (DigiLocker / API Setu / UIDAI OKYC)
// can be plugged into verifyIdOnline() once the business has API credentials.

const D = [[0,1,2,3,4,5,6,7,8,9],[1,2,3,4,0,6,7,8,9,5],[2,3,4,0,1,7,8,9,5,6],[3,4,0,1,2,8,9,5,6,7],[4,0,1,2,3,9,5,6,7,8],[5,9,8,7,6,0,4,3,2,1],[6,5,9,8,7,1,0,4,3,2],[7,6,5,9,8,2,1,0,4,3],[8,7,6,5,9,3,2,1,0,4],[9,8,7,6,5,4,3,2,1,0]];
const P = [[0,1,2,3,4,5,6,7,8,9],[1,5,7,6,2,8,3,0,9,4],[5,8,0,3,7,9,6,1,4,2],[8,9,1,6,0,4,3,5,2,7],[9,4,5,3,1,2,6,8,7,0],[4,2,8,6,5,7,3,9,0,1],[2,7,9,3,8,0,6,4,1,5],[7,0,4,6,9,1,3,2,5,8]];
function verhoeff(num) {
  let c = 0;
  const digits = String(num).split('').reverse().map(Number);
  for (let i = 0; i < digits.length; i++) c = D[c][P[i % 8][digits[i]]];
  return c === 0;
}

const STATE_CODES = 'AN AP AR AS BR CH CG DD DL DN GA GJ HP HR JH JK KA KL LA LD MH ML MN MP MZ NL OD OR PB PY RJ SK TN TR TS UK UA UP WB'.split(' ');

const ID_TYPES = {
  aadhaar: { label: 'Aadhaar Card', hint: '12 digits, e.g. 2345 6789 0123' },
  pan: { label: 'PAN Card', hint: '10 characters, e.g. ABCDE1234F' },
  dl: { label: 'Driving Licence', hint: 'e.g. DL-0420110012345' },
  voter: { label: 'Voter ID (EPIC)', hint: '3 letters + 7 digits, e.g. ABC1234567' },
  passport: { label: 'Passport', hint: '1 letter + 7 digits, e.g. K1234567' },
};

function normalizeId(type, value) {
  return String(value || '').toUpperCase().replace(/[\s-]/g, '');
}

/** @returns {{ok:boolean, normalized:string, error?:string}} */
function validateId(type, value) {
  const v = normalizeId(type, value);
  if (!ID_TYPES[type]) return { ok: false, normalized: v, error: 'Select a valid ID type' };
  if (!v) return { ok: false, normalized: v, error: 'ID number is required' };
  switch (type) {
    case 'aadhaar':
      if (!/^[2-9]\d{11}$/.test(v)) return { ok: false, normalized: v, error: 'Aadhaar must be 12 digits and cannot start with 0 or 1' };
      if (!verhoeff(v)) return { ok: false, normalized: v, error: 'Aadhaar checksum failed – please re-check the number' };
      break;
    case 'pan':
      if (!/^[A-Z]{3}[ABCFGHLJPTK][A-Z]\d{4}[A-Z]$/.test(v)) return { ok: false, normalized: v, error: 'PAN must look like ABCDE1234F' };
      break;
    case 'dl': {
      const m = v.match(/^([A-Z]{2})(\d{2})(\d{4})(\d{7})$/);
      if (!m) return { ok: false, normalized: v, error: 'Driving Licence must be state code + 13 digits, e.g. DL0420110012345' };
      if (!STATE_CODES.includes(m[1])) return { ok: false, normalized: v, error: 'Unknown state code in Driving Licence' };
      const yr = +m[3];
      if (yr < 1950 || yr > new Date().getFullYear()) return { ok: false, normalized: v, error: 'Invalid issue year in Driving Licence' };
      break;
    }
    case 'voter':
      if (!/^[A-Z]{3}\d{7}$/.test(v)) return { ok: false, normalized: v, error: 'Voter ID must be 3 letters followed by 7 digits' };
      break;
    case 'passport':
      if (!/^[A-PR-WY][1-9]\d\s?\d{4}[1-9]$/.test(v)) return { ok: false, normalized: v, error: 'Passport must be 1 letter + 7 digits' };
      break;
  }
  return { ok: true, normalized: v };
}

function maskId(type, v) {
  if (!v) return '';
  if (type === 'aadhaar') return 'XXXX XXXX ' + v.slice(-4);
  return v.slice(0, 2) + '*'.repeat(Math.max(0, v.length - 6)) + v.slice(-4);
}

const normPhone = (p) => String(p || '').replace(/\D/g, '').replace(/^91(?=\d{10}$)/, '').replace(/^0(?=\d{10}$)/, '');
// Strip a +91 / 0 prefix only when 10 digits remain, so numbers that themselves start with 91 (91234 56780) stay valid
const validPhone = (p) => /^[6-9]\d{9}$/.test(normPhone(p));
const validEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(e || '').trim());
const normVehicle = (v) => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

// Placeholder for real ownership verification via a licensed KYC provider.
async function verifyIdOnline(/* type, number, name */) {
  return { verified: false, provider: null, message: 'Online verification not configured' };
}

module.exports = { ID_TYPES, normalizeId, validateId, maskId, verhoeff, validPhone, normPhone, validEmail, normVehicle, verifyIdOnline };
