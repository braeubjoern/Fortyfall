// Random ids, claim codes and dice (server/core/random.js).
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const random = require('../server/core/random');

test('hex: lowercase hex with 2 characters per byte', () => {
  for (const bytes of [1, 4, 16]) assert.match(random.hex(bytes), new RegExp(`^[0-9a-f]{${2 * bytes}}$`));
});

test('uuid: version 4 with variant 8, 9, a or b', () => {
  for (let i = 0; i < 100; i++) assert.match(random.uuid(), /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});

test('claimCode: 8 characters without 0, O, 1, I, L, and all 31 symbols come up', () => {
  for (let i = 0; i < 100; i++) assert.match(random.claimCode(), /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$/);
  const seen = new Set(Array.from({ length: 5000 }, () => random.claimCode()).join('').split(''));
  assert.equal(seen.size, 31);
});

test('uuid: 1000 values are all different', () => {
  assert.equal(new Set(Array.from({ length: 1000 }, () => random.uuid())).size, 1000);
});

test('int(1, 7): 5000 draws give exactly the values 1 to 6', () => {
  const seen = new Set(Array.from({ length: 5000 }, () => random.int(1, 7)));
  assert.deepEqual([...seen].sort((a, b) => a - b), [1, 2, 3, 4, 5, 6]);
});

test('int(2): 5000 draws give exactly 0 and 1', () => {
  const seen = new Set(Array.from({ length: 5000 }, () => random.int(2)));
  assert.deepEqual([...seen].sort((a, b) => a - b), [0, 1]);
});

test('int(1): always 0', () => {
  for (let i = 0; i < 100; i++) assert.equal(random.int(1), 0);
});

test('int: empty or unsafe ranges throw instead of looping forever', () => {
  for (const args of [[0], [5, 5], [3, 1], [1.5], [0, 2 ** 53], [0, 2 ** 32 + 1], [Number.NaN]]) {
    assert.throws(() => random.int(...args), RangeError);
  }
});
