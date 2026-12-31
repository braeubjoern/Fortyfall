// Icons: the same set in every look, drawn as plain local SVG, and styles/icons.css is up to date.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const DIR = path.join(ROOT, 'styles/icons');
const LOOKS = require('../public/themes.js').ids;
const NAMES = ['attack', 'blessing', 'cards', 'chevron', 'coin', 'd20', 'd6', 'dashboard', 'day', 'device', 'drain', 'energy', 'experience', 'flag',
  'fullscreen', 'game', 'history', 'host', 'initiative', 'leave', 'menu', 'monarch', 'night', 'offline', 'players', 'plane', 'poison', 'quick', 'rules', 'scan', 'seats',
  'share', 'storm', 'system', 'table', 'tax', 'turn-seat', 'undo', 'warn'];
const css = fs.readFileSync(path.join(ROOT, 'styles/icons.css'), 'utf8');

test('icons: every look has the whole set and nothing else', () => {
  assert.deepEqual(fs.readdirSync(DIR).sort(), [...LOOKS].sort());
  for (const look of LOOKS) assert.deepEqual(fs.readdirSync(path.join(DIR, look)).sort(), NAMES.map((n) => `${n}.svg`).sort(), look);
});

test('icons: small, on the 24 grid, one colour, no scripts and nothing from outside', () => {
  for (const look of LOOKS) {
    for (const name of NAMES) {
      const svg = fs.readFileSync(path.join(DIR, look, `${name}.svg`), 'utf8');
      const at = `${look}/${name}`;
      assert.ok(Buffer.byteLength(svg) < 1536, `${at} has ${Buffer.byteLength(svg)} bytes`);
      assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 24 24"/, at);
      assert.doesNotMatch(svg.replace('http://www.w3.org/2000/svg', ''), /<script|<style|<image|<use|<foreignObject|\bon\w+=|href|https?:|data:|NaN/i, at);
      assert.equal((svg.match(/<svg/g) || []).length, 1, at);
      // white only inside a <mask>, where one part passes in front of another
      const drawn = svg.replace(/<mask[\s\S]*?<\/mask>/g, '');
      assert.deepEqual([...new Set(drawn.match(/#[0-9a-f]{3,8}\b/gi))].filter((c) => c !== '#000' && c !== '#m'), [], at);
    }
  }
});

test('icons: styles/icons.css is up to date and has a token per look and one class per icon', () => {
  execFileSync(process.execPath, [path.join(ROOT, 'scripts/icons-css.mjs'), '--check']);
  for (const name of NAMES) {
    assert.equal(css.split(`--ico-${name}: url("data:image/svg+xml,`).length - 1, LOOKS.length, name);
    assert.ok(css.includes(`.ico-${name} { --i: var(--ico-${name}); }`), name);
  }
});
