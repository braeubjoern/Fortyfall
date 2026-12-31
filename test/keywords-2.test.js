// Short explanations of Magic words, part 2 (public/extras/keywords-2.js).
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const LIST = require('../public/extras/keywords-2');

// Every name this part explains, sorted by name.
const NAMES = [
  'Activate', 'Addendum', 'Amass', 'Attach', 'Bargain', 'Battle Cry', 'Blight',
  'Bloodthirst', 'Buyback', 'Casualty', 'Cloak', 'Connive', 'Converge',
  'Council\'s dilemma', 'Craft', 'Cycling', 'Deathtouch', 'Demonstrate',
  'Detain', 'Disguise', 'Earthbend', 'Emerge', 'Enrage', 'Equip', 'Evoke',
  'Exchange', 'Exploit', 'Fabricate', 'Fateseal', 'Ferocious', 'Flanking',
  'Forage', 'Forestwalk', 'Fuse', 'Graft', 'Haste', 'Heroic', 'Imprint',
  'Indestructible', 'Ingest', 'Islandcycling', 'Join forces', 'Kinship',
  'Landwalk', 'Lifelink', 'Madness', 'Max speed', 'Meld', 'Metalcraft',
  'Mobilize', 'More Than Meets the Eye', 'Mountainwalk', 'Offspring',
  'Overload', 'Persist', 'Plainswalk', 'Poisonous', 'Prepared', 'Provoke',
  'Radiance', 'Ravenous', 'Rebound', 'Regenerate', 'Renown', 'Reveal',
  'Ripple', 'Scavenge', 'Shuffle', 'Solved', 'Spell mastery', 'Spree',
  'Sunburst', 'Swampcycling', 'Teamwork', 'Tiered', 'Trample', 'Treasure',
  'Umbra armor', 'Undying', 'Valiant', 'Vigilance', 'Ward', 'Web-slinging',
];

// Names marked [common] in the assignment of this part.
const COMMON = ['Activate', 'Attach', 'Exchange', 'Reveal', 'Shuffle'];

function expectedId(name) {
  return name.toLowerCase().replace(/'/g, '').replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function byName(a, b) {
  const x = a.toLowerCase();
  const y = b.toLowerCase();
  return x < y ? -1 : x > y ? 1 : 0;
}

test('ids are unique, well-formed and fit the name', () => {
  const ids = LIST.map((e) => e.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const e of LIST) {
    assert.match(e.id, /^[a-z0-9-]+$/, e.name);
    assert.equal(e.id, expectedId(e.name), e.name);
  }
});

test('every name is from the list and the list is sorted by name', () => {
  const names = LIST.map((e) => e.name);
  assert.equal(names.length, NAMES.length);
  for (const name of names) assert.ok(NAMES.includes(name), name);
  assert.deepEqual(names, [...names].sort(byName));
});

test('both texts are there, short, and without brackets', () => {
  for (const e of LIST) {
    assert.equal(typeof e.text, 'object', e.id);
    for (const lang of ['en', 'de']) {
      const text = e.text[lang];
      assert.equal(typeof text, 'string', `${e.id} ${lang}`);
      assert.ok(text.trim() !== '', `${e.id} ${lang}`);
      assert.ok(text.length <= 160, `${e.id} ${lang} has ${text.length} characters`);
      assert.doesNotMatch(text, /[\[\]()]/, `${e.id} ${lang}`);
      assert.doesNotMatch(text, /reminder/i, `${e.id} ${lang}`);
    }
  }
});

test('de is a non-empty string when present, forms and common are clean', () => {
  const allowed = new Set(['id', 'name', 'de', 'forms', 'deForms', 'common', 'text']);
  for (const e of LIST) {
    for (const key of Object.keys(e)) assert.ok(allowed.has(key), `${e.id} ${key}`);
    if ('de' in e) {
      assert.equal(typeof e.de, 'string', e.id);
      assert.ok(e.de.trim() !== '', e.id);
    }
    if ('forms' in e) {
      assert.ok(Array.isArray(e.forms) && e.forms.length > 0, e.id);
      for (const form of e.forms) {
        assert.equal(typeof form, 'string', e.id);
        assert.ok(form.trim() !== '', e.id);
      }
    }
    if ('deForms' in e) {
      assert.ok(Array.isArray(e.deForms) && e.deForms.length > 0, e.id);
      for (const form of e.deForms) {
        assert.equal(typeof form, 'string', e.id);
        assert.ok(form.trim() !== '', e.id);
      }
    }
    if ('common' in e) {
      assert.equal(e.common, true, e.id);
      assert.ok(COMMON.includes(e.name), e.name);
    }
  }
  for (const name of COMMON) {
    const e = LIST.find((x) => x.name === name);
    assert.ok(e && e.common === true, name);
  }
});

test('German texts do not use an English keyword name whose German name differs', () => {
  const all = [1, 2, 3, 4].flatMap((n) => require(`../public/extras/keywords-${n}.js`));
  const germanByName = new Map(all.filter((e) => e.de).map((e) => [e.name, e.de]));
  for (const e of LIST) {
    for (const [englishName, germanName] of germanByName) {
      if (germanName.toLowerCase() === englishName.toLowerCase()) continue;
      const pattern = new RegExp(`(?<!\\w)${englishName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?!\\w)`, 'i');
      assert.ok(!pattern.test(e.text.de), `${e.id}: English name ${englishName} in German text`);
    }
  }
});

test('as a classic script it pushes its list onto window.VLKeywordParts', () => {
  const file = path.join(__dirname, '..', 'public', 'extras', 'keywords-2.js');
  const ctx = { window: {} };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(file, 'utf8'), ctx);
  assert.equal(ctx.window.VLKeywordParts.length, 1);
  assert.deepEqual(
    Array.from(ctx.window.VLKeywordParts[0], (e) => e.id),
    LIST.map((e) => e.id),
  );
});
