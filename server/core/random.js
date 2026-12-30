// Random ids, claim codes and dice from Web Crypto (also in browsers and web views, no Node.js).
'use strict';

const rnd = (n) => globalThis.crypto.getRandomValues(new Uint8Array(n));

// Random lowercase hex string with 2 * bytes characters.
function hex(bytes) {
  return Array.from(rnd(bytes), (b) => b.toString(16).padStart(2, '0')).join('');
}

// Random version 4 UUID.
function uuid() {
  const b = rnd(16);
  b[6] = (b[6] & 0x0f) | 0x40; // version 4
  b[8] = (b[8] & 0x3f) | 0x80; // variant 10xx
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

// 8 characters for reading out loud: no 0, O, 1, I or L (31 symbols), each drawn without bias.
const CLAIM_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
function claimCode() {
  return Array.from({ length: 8 }, () => CLAIM_ALPHABET[int(CLAIM_ALPHABET.length)]).join('');
}

// Whole number n with min <= n < max; int(max) means int(0, max). Draws again on a biased value.
function int(min, max) {
  if (max === undefined) {
    max = min;
    min = 0;
  }
  if (!Number.isSafeInteger(min) || !Number.isSafeInteger(max) || max <= min || max - min > 2 ** 32) {
    throw new RangeError(`int: empty or invalid range ${min} to ${max}`);
  }
  const range = max - min;
  const limit = Math.floor(0x100000000 / range) * range; // largest multiple of range below 2**32
  for (;;) {
    const [u] = globalThis.crypto.getRandomValues(new Uint32Array(1));
    if (u < limit) return min + (u % range);
  }
}

module.exports = { hex, uuid, claimCode, int };
