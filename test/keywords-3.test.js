// Short explanations in public/extras/keywords-3.js.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const LIST = require('../public/extras/keywords-3.js');

// Every name this part may use, as given for the list.
const NAMES = [
  'Affinity',
  'Airbend',
  'Amplify',
  'Assimilate',
  'Awaken',
  'Basic landcycling',
  'Beam me up',
  'Blitz',
  'Boast',
  'Cascade',
  'Celebration',
  'Chaos ensues',
  'Cipher',
  'Companion',
  'Conspire',
  'Convert',
  'Counter',
  'Create',
  'Dash',
  'Defender',
  'Discard',
  'Disturb',
  'Double strike',
  'Echo',
  'Entwine',
  'Escalate',
  'Evolve',
  'Exert',
  'Fathomless descent',
  'Fight',
  'Flash',
  'Flying',
  'Forecast',
  'Grandeur',
  'Hexproof',
  'Horsemanship',
  'Improvise',
  'Infect',
  'Inspired',
  'Islandwalk',
  'Jump',
  'Landcycling',
  'Learn',
  'Living metal',
  'Magecraft',
  'Mayhem',
  'Mill',
  'Modular',
  'Morph',
  'Multikicker',
  'Ninjutsu',
  'Open an Attraction',
  'Pack tactics',
  'Parley',
  'Planeswalk',
  'Populate',
  'Proliferate',
  'Prowess',
  'Raid',
  'Reach',
  'Reconfigure',
  'Reinforce',
  'Revolt',
  'Scry',
  'Set in motion',
  'Skulk',
  'Soulbond',
  'Splice',
  'Squad',
  'Storm',
  'Suspect',
  'Swampwalk',
  'Tempting offer',
  'Transform',
  'Undaunted',
  'Unearth',
  'Vanishing',
  'Vivid',
  'Warp',
  'Will of the council',
];

test('ids are unique and well-formed', () => {
  const ids = LIST.map((entry) => entry.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ids) assert.match(id, /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
});

test('both texts are there, short, and without brackets', () => {
  for (const entry of LIST) {
    for (const lang of ['en', 'de']) {
      const text = entry.text && entry.text[lang];
      assert.equal(typeof text, 'string', `${entry.id} ${lang}`);
      assert.ok(text.trim() !== '', `${entry.id} ${lang}`);
      assert.ok(text.length <= 160, `${entry.id} ${lang} is ${text.length} characters`);
      assert.ok(!/[\[\]{}()]/.test(text), `${entry.id} ${lang} has a bracket`);
    }
  }
});

test('de is a non-empty string when present', () => {
  for (const entry of LIST) {
    if ('de' in entry) {
      assert.equal(typeof entry.de, 'string', entry.id);
      assert.ok(entry.de.trim() !== '', entry.id);
    }
    if ('deForms' in entry) {
      assert.ok(Array.isArray(entry.deForms) && entry.deForms.length > 0, entry.id);
      for (const form of entry.deForms) {
        assert.equal(typeof form, 'string', entry.id);
        assert.ok(form.trim() !== '', entry.id);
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

test('names come from the list and are sorted by name', () => {
  const names = LIST.map((entry) => entry.name);
  for (const name of names) assert.ok(NAMES.includes(name), name);
  const sorted = [...names].sort((a, b) => a.localeCompare(b, 'en'));
  assert.deepEqual(names, sorted);
});
