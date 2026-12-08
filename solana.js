// Tiny Solana helpers with no dependencies: base58 and the Metaplex metadata address.
const crypto = require('crypto');
const ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

function b58decode(str) {
  let n = 0n;
  for (const ch of str) {
    const v = ALPHABET.indexOf(ch);
    if (v < 0) throw new Error('bad base58');
    n = n * 58n + BigInt(v);
  }
  let hex = n.toString(16);
  if (hex.length % 2) hex = '0' + hex;
  const bytes = n === 0n ? [] : [...Buffer.from(hex, 'hex')];
  for (const ch of str) { if (ch === '1') bytes.unshift(0); else break; }
  return Buffer.from(bytes);
}
function b58encode(buf) {
  let n = BigInt('0x' + (buf.toString('hex') || '0'));
  let out = '';
  while (n > 0n) { out = ALPHABET[Number(n % 58n)] + out; n /= 58n; }
  for (const b of buf) { if (b === 0) out = '1' + out; else break; }
  return out;
}
// A valid Solana address is exactly 32 bytes of base58
function isValidAddress(str) {
  try { return b58decode(str).length === 32 && b58encode(b58decode(str)) === str; } catch (_) { return false; }
}

// --- is this 32-byte value a point on the ed25519 curve? (program addresses must NOT be) ---
const P = 2n ** 255n - 19n;
const mod = (a) => ((a % P) + P) % P;
function pow(b, e) { let r = 1n; b = mod(b); while (e > 0n) { if (e & 1n) r = (r * b) % P; b = (b * b) % P; e >>= 1n; } return r; }
const inv = (a) => pow(a, P - 2n);
const D = mod(-121665n * inv(121666n));
function isOnCurve(bytes) {
  const b = Buffer.from(bytes); b[31] &= 0x7f;
  const y = BigInt('0x' + Buffer.from(b).reverse().toString('hex'));
  if (y >= P) return false;
  const u = mod(y * y - 1n), v = mod(D * y * y + 1n);
  if (u === 0n) return true;
  return pow(u * inv(v), (P - 1n) / 2n) === 1n;
}
function findProgramAddress(seeds, programId) {
  for (let bump = 255; bump >= 0; bump--) {
    const h = crypto.createHash('sha256').update(Buffer.concat([...seeds, Buffer.from([bump]), programId, Buffer.from('ProgramDerivedAddress')])).digest();
    if (!isOnCurve(h)) return h;
  }
  throw new Error('no PDA found');
}
const METADATA_PROGRAM = b58decode('metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s');
function metadataAddress(mint) {
  return b58encode(findProgramAddress([Buffer.from('metadata'), METADATA_PROGRAM, b58decode(mint)], METADATA_PROGRAM));
}
module.exports = { isValidAddress, metadataAddress };
