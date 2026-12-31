// The geometry of the radial menu in the middle of the table (public/radial.js): every button
// and word stays inside the screen and the safe areas, nothing overlaps, and the buttons keep
// their gap. Small made-up word sizes, as the German words measure at 0.85rem (wrapped at 6rem
// for the long ones).
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { layout } = require('../public/radial.js');

const SIZES = [[360, 640], [390, 844], [850, 390], [820, 1180], [1280, 800]];
// The centre button stands in the middle, or at a third of the screen (5 and 6 seats).
const CENTRES = [[0.5, 0.5], [0.5, 1 / 3], [2 / 3, 0.5], [1 / 3, 1 / 3]];
// The short words of the bar actions in German (radial.* in i18n.js), at 0.85rem:
// Menü, Spieler dazu, Installieren, Vollbild, Würfel, Karten.
const WORDS = [
  { width: 36, height: 18 }, { width: 84, height: 18 }, { width: 88, height: 18 },
  { width: 58, height: 18 }, { width: 48, height: 18 }, { width: 50, height: 18 },
];
// The same with the long labels wrapped at 6rem: "+ Spieler auf diesem Gerät", "Als App installieren".
const WRAPPED = [
  { width: 36, height: 18 }, { width: 96, height: 36 }, { width: 92, height: 36 },
  { width: 58, height: 18 }, { width: 62, height: 18 }, { width: 50, height: 18 },
];

const hit = (a, b) => a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;

function check(name, opts) {
  const got = layout(opts);
  const ins = opts.insets || {};
  const lim = {
    x: ins.left || 0, y: ins.top || 0,
    width: opts.width - (ins.left || 0) - (ins.right || 0),
    height: opts.height - (ins.top || 0) - (ins.bottom || 0),
  };
  const centre = { x: opts.cx - 22, y: opts.cy - 22, width: 44, height: 44 };
  assert.equal(got.items.length, opts.items.length, name);
  assert.ok(got.radius >= 52, `${name}: radius ${got.radius}`);
  got.items.forEach((it, i) => {
    for (const box of [it.box, it.button, it.word]) {
      assert.ok(box.x >= lim.x - 0.01 && box.y >= lim.y - 0.01
        && box.x + box.width <= lim.x + lim.width + 0.01 && box.y + box.height <= lim.y + lim.height + 0.01,
        `${name} item ${i} sticks out: ${JSON.stringify(box)}`);
    }
    assert.ok(!hit(it.box, centre), `${name} item ${i} covers the centre button`);
    assert.deepEqual({ width: it.button.width, height: it.button.height }, { width: 44, height: 44 }, name);
    assert.equal(it.button.x + 22, it.x, name);
    assert.equal(it.button.y + 22, it.y, name);
    assert.ok(Math.abs(Math.hypot(it.x - opts.cx, it.y - opts.cy) - got.radius) < 0.01, `${name} item ${i} is on the circle`);
    assert.ok(['below', 'left', 'right'].includes(it.side), `${name} item ${i} side ${it.side}`);
    assert.equal(it.word.width, opts.items[i].width, `${name} item ${i} word width`);
    assert.equal(it.word.height, opts.items[i].height, `${name} item ${i} word height`);
    assert.ok(it.word.x >= it.box.x - 0.01 && it.word.y >= it.box.y - 0.01
      && it.word.x + it.word.width <= it.box.x + it.box.width + 0.01
      && it.word.y + it.word.height <= it.box.y + it.box.height + 0.01, `${name} item ${i} word in its box`);
    got.items.slice(i + 1).forEach((o, j) => {
      assert.ok(!hit(it.box, o.box), `${name} items ${i} and ${i + j + 1} overlap`);
      assert.ok(Math.hypot(it.x - o.x, it.y - o.y) - 44 >= 8 - 0.01, `${name} items ${i} and ${i + j + 1} keep 8 px`);
    });
    assert.ok(Math.hypot(it.x - opts.cx, it.y - opts.cy) - 44 >= 8 - 0.01, `${name} item ${i} keeps 8 px from the centre`);
  });
  // Evenly on the circle: the angles differ by a full turn divided by the count.
  const angles = got.items.map((it) => ((it.angle % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)).sort((a, b) => a - b);
  for (let i = 0; i < angles.length; i++) {
    const d = (angles[(i + 1) % angles.length] - angles[i] + 2 * Math.PI) % (2 * Math.PI);
    assert.ok(Math.abs(d - (2 * Math.PI) / angles.length) < 0.001, `${name} angle ${i}`);
  }
  return got;
}

test('radial: inside the screen, at the centre and at a third, with 2 to 6 items', () => {
  for (const [w, h] of SIZES) {
    for (const [fx, fy] of CENTRES) {
      for (let n = 2; n <= 6; n++) {
        check(`${w}x${h} at ${fx},${fy} with ${n}`, { width: w, height: h, cx: w * fx, cy: h * fy, items: WORDS.slice(0, n) });
      }
    }
  }
});

test('radial: long German words, wrapped, also fit on the small screens', () => {
  for (const [w, h] of [[360, 640], [850, 390]]) {
    for (const [fx, fy] of CENTRES) {
      for (let n = 2; n <= 6; n++) {
        check(`${w}x${h} at ${fx},${fy} with ${n} wrapped`, { width: w, height: h, cx: w * fx, cy: h * fy, items: WRAPPED.slice(0, n) });
      }
    }
  }
});

test('radial: the safe areas stay free', () => {
  for (const [w, h] of SIZES) {
    check(`${w}x${h} insets`, {
      width: w, height: h, cx: w / 3, cy: h / 3,
      insets: { left: 12, top: 20, right: 12, bottom: 8 }, items: WRAPPED,
    });
  }
});

test('radial: no item and one item', () => {
  assert.deepEqual(layout({ width: 360, height: 640, cx: 180, cy: 320, items: [] }).items, []);
  const one = layout({ width: 360, height: 640, cx: 180, cy: 320, items: [WORDS[0]] });
  assert.equal(one.items.length, 1);
  assert.equal(one.items[0].x, 180);
  assert.equal(one.items[0].y, 320);
});
