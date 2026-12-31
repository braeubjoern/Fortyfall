// The short Magic word explanations in public/extras/keywords-1.js.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const LIST = require('../public/extras/keywords-1.js');

// Every name this part may use; an entry may leave some of them out.
const NAMES = [
  'Abandon', 'Adapt', 'Afterlife', 'Alliance', 'Ascend', 'Assist', 'Banding', 'Battalion',
  'Bestow', 'Bloodrush', 'Bushido', 'Cast', 'Changeling', 'Choose a background', 'Cleave',
  'Collect evidence', 'Conjure', 'Constellation', 'Corrupted', 'Coven', 'Cumulative upkeep',
  'Daybound', 'Delve', 'Destroy', 'Devour', 'Discover', 'Domain', 'Dredge', 'Embalm',
  'Empower Jace', 'Enlist', 'Epic', 'Eternalize', 'Exalted', 'Exile', 'Extort', 'Fateful hour',
  'Fear', 'First strike', 'Flashback', 'For Mirrodin!', 'Forestcycling', 'Freerunning', 'Goad',
  'Harmonize', 'Hellbent', 'Hidden agenda', 'Impending', 'Incubate', 'Infusion', 'Investigate',
  'Job select', 'Kicker', 'Landfall', 'Lieutenant', 'Living weapon', 'Megamorph',
  'Mentor', 'Miracle', 'Morbid', 'Mountaincycling', 'Myriad', 'Offering', 'Outlast',
  'Partner with', 'Plainscycling', 'Plot', 'Power-up', 'Prototype', 'Prowl', 'Rampage', 'Read Ahead',
  'Recruit', 'Renew', 'Retrace', 'Riot', 'Saddle', 'Search', 'Shroud', 'Sneak', 'Spectacle',
  'Split second', 'Station', 'Strive', 'Surveil', 'Suspend', 'Tap', 'Threshold', 'Training',
  'Transmute', 'Typecycling', 'Undergrowth', 'Untap', 'Venture into the dungeon', 'Vote',
  'Waterbend', 'Wither',
];

test('ids are unique and well-formed', () => {
  const ids = LIST.map((entry) => entry.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ids) assert.match(id, /^[a-z0-9]+(?:-[a-z0-9]+)*$/, id);
});

test('both texts are there, at most 160 characters and without brackets', () => {
  for (const entry of LIST) {
    for (const lang of ['en', 'de']) {
      const text = entry.text && entry.text[lang];
      assert.equal(typeof text, 'string', `${entry.id} ${lang}`);
      assert.ok(text !== '', `${entry.id} ${lang}`);
      assert.ok(text.length <= 160, `${entry.id} ${lang} has ${text.length} characters`);
      assert.ok(!/[\[\](){}]/.test(text), `${entry.id} ${lang} has brackets`);
    }
  }
});

test('de is a non-empty string when present', () => {
  for (const entry of LIST) {
    if ('de' in entry) assert.ok(typeof entry.de === 'string' && entry.de !== '', entry.id);
    if ('deForms' in entry) {
      assert.ok(Array.isArray(entry.deForms) && entry.deForms.length > 0, entry.id);
      for (const form of entry.deForms) {
        assert.ok(typeof form === 'string' && form.trim() !== '', entry.id);
      }
    }
  }
});

test('German texts do not use an English keyword name whose German name differs', () => {
  const all = [1, 2, 3, 4].flatMap((n) => require(`../public/extras/keywords-${n}.js`));
  const germanByName = new Map(all.filter((e) => e.de).map((e) => [e.name, e.de]));
  for (const entry of LIST) {
    for (const [englishName, germanName] of germanByName) {
      if (germanName.toLowerCase() === englishName.toLowerCase()) continue;
      const pattern = new RegExp(`(?<!\\w)${englishName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?!\\w)`, 'i');
      assert.ok(!pattern.test(entry.text.de), `${entry.id}: English name ${englishName} in German text`);
    }
  }
});

test('every name is in the list and the entries are sorted by name', () => {
  for (const entry of LIST) assert.ok(NAMES.includes(entry.name), entry.name);
  const names = LIST.map((entry) => entry.name);
  const sorted = [...names].sort((a, b) => {
    const x = a.toLowerCase();
    const y = b.toLowerCase();
    return x < y ? -1 : x > y ? 1 : 0;
  });
  assert.deepEqual(names, sorted);
});
