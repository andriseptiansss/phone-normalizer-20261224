import { readdirSync, readFileSync, writeFileSync } from 'node:fs';

// Fastest phone normalizer: one pass over the raw bytes, no strings per
// line. Digits of the current line collect in a small reused array; the
// answer is written straight into one output buffer.
//
// INFO[p] for a 3-digit prefix p packs everything about the calling code
// that starts with p: code length (bits 0-1), trunk-0 flag (bit 2), the
// smallest allowed first national digit (bits 3-4: 2 for +1, 0 for +39
// Italy which keeps its 0, else 1) and a bitmask of allowed national
// lengths (bit L set = length L allowed, from bit 5). No calling code is
// a prefix of another, so filling every 3-digit prefix a code covers is
// exact. DATA is [code, trunk?, lengthMask] triples from the rules table.
const DATA = [
  1, 0, 1024, 20, 1, 1792, 27, 1, 512, 30, 0, 1024, 31, 1, 512, 32, 1, 768,
  33, 1, 512, 34, 0, 512, 39, 0, 4032, 40, 1, 512, 41, 1, 512, 44, 1, 1536,
  45, 0, 256, 46, 1, 896, 47, 0, 256, 48, 0, 512, 49, 1, 4032, 51, 1, 768,
  52, 0, 1024, 55, 1, 3072, 56, 0, 512, 60, 1, 1792, 61, 1, 512, 64, 1, 1792,
  65, 0, 256, 66, 1, 768, 81, 1, 1536, 82, 1, 1792, 84, 1, 1536, 86, 1, 3072,
  90, 1, 1024, 91, 1, 1024, 92, 1, 1536, 94, 1, 512, 212, 1, 512, 234, 1, 1280,
  254, 1, 512, 351, 0, 512, 353, 1, 896, 380, 1, 512, 420, 0, 512, 852, 0, 256,
  886, 1, 768, 966, 1, 512, 971, 1, 768, 972, 1, 768,
];
const INFO = new Int32Array(1000);
for (let k = 0; k < DATA.length; k += 3) {
  const code = DATA[k];
  const codeLen = code < 10 ? 1 : code < 100 ? 2 : 3;
  const span = codeLen === 1 ? 100 : codeLen === 2 ? 10 : 1;
  const minFirst = code === 1 ? 2 : code === 39 ? 0 : 1;
  const info = (DATA[k + 2] << 5) | (minFirst << 3) | (DATA[k + 1] << 2) | codeLen;
  for (let p = code * span; p < code * span + span; p++) INFO[p] = info;
}

const inDir = process.env.MAKEFUN_INPUT_DIR || '/input';
const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
const name = readdirSync(inDir)[0];
const buf = readFileSync(inDir + '/' + name);
const len = buf.length;

// 8 bytes per input byte always covers the output: the worst ratio is an
// empty line (1 byte in, "INVALID\n" out); a valid answer is at most
// 16 bytes from at least 12 input bytes. So no growth checks in the loop.
const out = Buffer.allocUnsafe(len * 8 + 64);
let op = 0;
const digits = new Uint8Array(128);
let dn = 0;
let plus = false;
let lineStart = 0;

const INVALID = new Uint8Array([73, 78, 86, 65, 76, 73, 68, 10]);
function invalid() {
  out.set(INVALID, op);
  op += 8;
}

// Emit the answer for the digits collected so far (steps 3-7 of the rules).
function emit() {
  if (dn === 0) return invalid();
  let s = 0;
  if (!plus) {
    if (digits[0] === 0) {
      if (digits[1] === 0) s = 2; // 00 prefix
      else if (digits[1] === 1 && digits[2] === 1) s = 3; // 011 prefix
      else return invalid(); // trunk 0, no country named
    } else if (dn === 10 && digits[0] >= 2) {
      // North American national number
      out[op++] = 43; out[op++] = 49;
      for (let k = 0; k < 10; k++) out[op++] = digits[k] + 48;
      out[op++] = 10;
      return;
    }
  }
  const info = INFO[digits[s] * 100 + digits[s + 1] * 10 + digits[s + 2]];
  const codeLen = info & 3;
  let nat = s + codeLen;
  if ((info & 4) !== 0 && digits[nat] === 0) nat++; // drop one trunk 0
  const natLen = dn - nat;
  if (natLen < 6 || natLen > 11 || ((info >> (5 + natLen)) & 1) === 0) {
    return invalid();
  }
  if (digits[nat] < ((info >> 3) & 3)) return invalid();
  out[op++] = 43;
  for (let k = s; k < s + codeLen; k++) out[op++] = digits[k] + 48;
  for (let k = nat; k < dn; k++) out[op++] = digits[k] + 48;
  out[op++] = 10;
}

// Is buf[i..end) a well-formed extension tail? Markers x, ext, ext.,
// extension, # (any case), blanks, 1-6 digits, blanks, end of line.
function extensionOk(i: number, end: number): boolean {
  let j = i;
  const b = buf[j] | 32;
  if (b === 35 || b === 120) {
    j++; // # or x
  } else if (b === 101) { // e: must be ext, ext. or extension
    if ((buf[j + 1] | 32) !== 120 || (buf[j + 2] | 32) !== 116) return false;
    j += 3;
    if (buf[j] === 46) {
      j++; // ext.
    } else if ((buf[j] | 32) === 101) { // extension: "ension" must follow
      if ((buf[j + 1] | 32) !== 110 || (buf[j + 2] | 32) !== 115 ||
          (buf[j + 3] | 32) !== 105 || (buf[j + 4] | 32) !== 111 ||
          (buf[j + 5] | 32) !== 110) return false;
      j += 6;
    }
  } else {
    return false;
  }
  while (j < end && (buf[j] === 32 || buf[j] === 9)) j++;
  let count = 0;
  while (j < end && buf[j] >= 48 && buf[j] <= 57) { j++; count++; }
  if (count < 1 || count > 6) return false;
  while (j < end && (buf[j] === 32 || buf[j] === 9)) j++;
  if (j < end && buf[j] === 13) j++; // CR of a CR LF line end
  return j === end;
}

for (let i = 0; i < len; i++) {
  const b = buf[i];
  if (b >= 48 && b <= 57) {
    digits[dn++] = b - 48;
  } else if (b === 10) {
    emit();
    dn = 0; plus = false; lineStart = i + 1;
  } else if (b === 32 || b === 9 || b === 45 || b === 46 || b === 47 ||
             b === 40 || b === 41 || b === 13) {
    // noise: space, tab, hyphen, dot, slash, brackets, CR of CR LF
  } else if (b === 43) {
    if (plus || dn > 0) { // second +, or a digit before the +
      invalid();
      const end = buf.indexOf(10, i);
      i = end < 0 ? len : end;
      dn = 0; plus = false; lineStart = i + 1;
    } else {
      plus = true;
    }
  } else if ((b >= 65 && b <= 90) || (b >= 97 && b <= 122) || b === 35) {
    const end0 = buf.indexOf(10, i);
    const end = end0 < 0 ? len : end0;
    if (extensionOk(i, end)) emit(); else invalid();
    i = end;
    dn = 0; plus = false; lineStart = i + 1;
  } else {
    invalid(); // any other character
    const end = buf.indexOf(10, i);
    i = end < 0 ? len : end;
    dn = 0; plus = false; lineStart = i + 1;
  }
}
if (lineStart < len) emit(); // last line without its LF

writeFileSync(outDir + '/' + name.replace(/\.in$/, '.out'), out.subarray(0, op));
