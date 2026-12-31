// Short explanations of Magic words in public/extras/keywords-4.js.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const LIST = require('../public/extras/keywords-4.js');

// The names kept from the task list. Entries left out are not here.
const NAMES = [
  'Afflict',
  'Annihilator',
  'Backup',
  'Behold',
  'Bolster',
  'Convoke',
  'Crew',
  'Delirium',
  'Devoid',
  "Doctor's companion",
  'Eerie',
  'Endure',
  'Escape',
  'Exhaust',
  'Fading',
  'Firebending',
  'Food',
  'Formidable',
  'Gravestorm',
  'Hexproof from',
  'Increment',
  'Intimidate',
  'Jump-start',
  'Level Up',
  'Manifest',
  'Menace',
  'Play',
  'Rally',
  'Recover',
  'Replicate',
  'Sacrifice',
  'Shadow',
  'Soulshift',
  'Start your engines!',
  'Surge',
  'Toxic',
  'Unleash',
  'Will of the Planeswalkers',
];

const COMMON = ['Play', 'Sacrifice'];

function idFromName(name) {
  return name
    .toLowerCase()
    .replace(/'/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

test('the file exports a non-empty list', () => {
  assert.ok(Array.isArray(LIST));
  assert.ok(LIST.length > 0);
});

test('ids are unique, well-formed and made from the name', () => {
  const ids = new Set();
  for (const entry of LIST) {
    assert.equal(typeof entry.id, 'string');
    assert.match(entry.id, /^[a-z0-9-]+$/);
    assert.ok(!ids.has(entry.id), `duplicate id: ${entry.id}`);
    ids.add(entry.id);
    assert.equal(entry.id, idFromName(entry.name), entry.name);
  }
});

test('names are in the task list and sorted by name', () => {
  const names = LIST.map((entry) => entry.name);
  for (const name of names) assert.ok(NAMES.includes(name), name);
  assert.deepEqual(names, [...names].sort());
});

test('both texts are there, short, without brackets or reminder text', () => {
  for (const entry of LIST) {
    assert.equal(typeof entry.text, 'object');
    for (const lang of ['en', 'de']) {
      const text = entry.text[lang];
      assert.equal(typeof text, 'string', `${entry.name} ${lang}`);
      assert.ok(text.trim() !== '', `${entry.name} ${lang}`);
      assert.ok(text.length <= 160, `${entry.name} ${lang}: ${text.length}`);
      assert.ok(!/[\[\]{}()]/.test(text), `${entry.name} ${lang}: brackets`);
      assert.ok(!/reminder/i.test(text), `${entry.name} ${lang}: reminder`);
    }
  }
});

test('German texts speak to the reader with du', () => {
  // These five C texts are prescribed in the third person, so they are exempt.
  const thirdPerson = new Set(['Hexproof from', 'Intimidate', 'Menace', 'Shadow', 'Toxic']);
  for (const entry of LIST) {
    if (thirdPerson.has(entry.name)) continue;
    assert.match(entry.text.de, /\b(du|dich|dir|dein|deine|deiner|deinen|deinem)\b/i, entry.name);
  }
});

test('German texts use the official rules terms', () => {
  const banned = [
    /\bToken\b/,
    /\bMarker\b/,
    /\bSpielmarke\b/,
    /\bZähigkeit\b/,
    /\bSchlachtfeld\b/,
    /\bSpruch\b/,
    /\bausspielen\b/i,
    /\bverbannen\b/i,
    /\btippen\b/i,
    /\bpermanente Objekte\b/i,
  ];
  for (const entry of LIST) {
    for (const pattern of banned) assert.ok(!pattern.test(entry.text.de), `${entry.name}: ${pattern}`);
  }
});

test('de is a non-empty string when present', () => {
  for (const entry of LIST) {
    if ('de' in entry) {
      assert.equal(typeof entry.de, 'string', entry.name);
      assert.ok(entry.de.trim() !== '', entry.name);
    }
    if ('deForms' in entry) {
      assert.ok(Array.isArray(entry.deForms) && entry.deForms.length > 0, entry.name);
      for (const form of entry.deForms) {
        assert.equal(typeof form, 'string', entry.name);
        assert.ok(form.trim() !== '', entry.name);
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
      assert.ok(!pattern.test(entry.text.de), `${entry.name}: English name ${englishName} in German text`);
    }
  }
});

test('common is true only for the marked words', () => {
  for (const entry of LIST) {
    if (entry.common === true) assert.ok(COMMON.includes(entry.name), entry.name);
    if (COMMON.includes(entry.name)) assert.equal(entry.common, true, entry.name);
  }
});

test('forms, when present, are non-empty strings', () => {
  for (const entry of LIST) {
    if ('forms' in entry) {
      assert.ok(Array.isArray(entry.forms), entry.name);
      for (const form of entry.forms) {
        assert.equal(typeof form, 'string', entry.name);
        assert.ok(form.trim() !== '', entry.name);
      }
    }
  }
});
