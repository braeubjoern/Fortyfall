// The info texts of the bundled game modes (public/i18n.js, gamemodes/*.json) and VL.modeInfoKey.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const VL = require('../public/common.js');
const I18N = require('../public/i18n.js');
global.I18N = I18N;
I18N.setLang('en');

test.after(() => {
  I18N.setLang('en');
  delete global.I18N;
});

const modes = fs.readdirSync(path.join(__dirname, '../gamemodes'))
  .filter((f) => f.endsWith('.json'))
  .map((f) => f.slice(0, -'.json'.length))
  .sort();

// The fmt.info keys of one language, read from the dictionary in public/i18n.js:
// I18N.t falls back to English, so a key missing in German would not show there.
const infoKeys = (lang) => {
  const src = fs.readFileSync(path.join(__dirname, '../public/i18n.js'), 'utf8');
  const start = src.indexOf(`const ${lang} = {`);
  const block = src.slice(start, src.indexOf('};', start));
  return new Set([...block.matchAll(/'(fmt\.info\.[^']+)':/g)].map((m) => m[1]));
};

test('every bundled mode has an info text in English and German, at most 2 sentences and 220 characters', () => {
  assert.ok(modes.length, 'bundled modes found');
  const en = infoKeys('en');
  const de = infoKeys('de');
  try {
    for (const id of modes) {
      const key = `fmt.info.${id}`;
      assert.ok(en.has(key), `${key} in English`);
      assert.ok(de.has(key), `${key} in German`);
      for (const lang of ['en', 'de']) {
        I18N.setLang(lang);
        const text = I18N.t(key);
        assert.notEqual(text, key, `${key} in ${lang}`);
        assert.ok(text.length <= 220, `${key} in ${lang}: ${text.length} characters`);
        assert.ok(text.split('.').filter((s) => s.trim()).length <= 2, `${key} in ${lang}: at most 2 sentences`);
      }
    }
  } finally {
    I18N.setLang('en');
  }
});

test('no info text without a bundled mode', () => {
  for (const lang of ['en', 'de']) {
    const extra = [...infoKeys(lang)].map((k) => k.slice('fmt.info.'.length)).filter((id) => !modes.includes(id));
    assert.deepEqual(extra, [], `in ${lang}`);
  }
});

test('modeInfoKey: a bundled mode gives its key, everything else gives nothing', () => {
  assert.equal(VL.modeInfoKey({ id: 'commander', game: 'mtg' }), 'fmt.info.commander');
  assert.equal(VL.modeInfoKey(undefined), '');
  assert.equal(VL.modeInfoKey({ id: 'custom' }), '');
  assert.equal(VL.modeInfoKey({ id: 'custom', game: 'mtg' }), '');
  assert.equal(VL.modeInfoKey({ id: 'commander' }), '', 'a mode without game');
  assert.equal(VL.modeInfoKey({ id: 'nosuchmode', game: 'mtg' }), '', 'a mode with game but without a text');
});
