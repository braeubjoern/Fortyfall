// F003: where a blood splat may land on a dashboard tile (VL.splatSpot in public/rules.js, used by
// public/fx.js): never over the life digits or the player's name, smaller on small tiles, out when no
// place is free. Rects as getBoundingClientRect gives them, no browser needed.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const VL = require('../public/rules.js');

const rect = (left, top, width, height) => ({ left, top, width, height });
const overlaps = (a, b) => a.left < b.left + b.width && a.left + a.size > b.left && a.top < b.top + b.height && a.top + a.size > b.top;

// A spot is inside the tile, not over a blocked rect, and at an edge of the free area it sits in.
function free(tile, blocked, spot) {
  assert.ok(spot, 'a spot');
  assert.ok(spot.left >= tile.left && spot.top >= tile.top && spot.left + spot.size <= tile.left + tile.width && spot.top + spot.size <= tile.top + tile.height, 'inside the tile');
  for (const b of blocked) assert.equal(overlaps(spot, b), false, 'not over a blocked rect');
}

test('splat: a wide tile has room beside and below the digits, at every corner choice', () => {
  const tile = rect(0, 0, 600, 220);
  const digits = rect(250, 70, 100, 90);
  const name = rect(240, 15, 120, 30);
  for (const rand of [0, 0.25, 0.5, 0.75, 0.99]) free(tile, [digits, name], VL.splatSpot(tile, [digits, name], 180, () => rand));
});

test('splat: a tall tile has room beside the digits', () => {
  const tile = rect(100, 50, 220, 600);
  const digits = rect(160, 300, 100, 100);
  const name = rect(150, 70, 120, 30);
  for (const rand of [0, 0.25, 0.5, 0.75, 0.99]) free(tile, [digits, name], VL.splatSpot(tile, [digits, name], 180, () => rand));
});

test('splat: a small tile gets a smaller splat, and none at all when nothing fits', () => {
  const tile = rect(0, 0, 200, 200);
  const digits = rect(60, 60, 80, 80);
  const name = rect(60, 10, 80, 30);
  const spot = VL.splatSpot(tile, [digits, name], 300, () => 0);
  free(tile, [digits, name], spot);
  assert.ok(spot.size < 300 && spot.size >= 40, `smaller than wanted, still a splat (${spot.size})`);
  const tiny = rect(0, 0, 120, 120);
  const tinyDigits = rect(30, 35, 60, 60);
  const tinyName = rect(35, 5, 50, 20);
  assert.equal(VL.splatSpot(tiny, [tinyDigits, tinyName], 90, () => 0), null, 'no free strip of 40 px: left out');
});

test('splat: the name is blocked too, not only the digits', () => {
  const tile = rect(0, 0, 200, 200);
  const digits = rect(0, 120, 200, 60);
  const name = rect(0, 0, 200, 100);
  assert.equal(VL.splatSpot(tile, [digits, name], 90, () => 0), null, 'the strip of the name is not free');
  const wider = rect(0, 0, 200, 260);
  const spot = VL.splatSpot(wider, [digits, name], 90, () => 0.75);
  free(wider, [digits, name], spot);
});
