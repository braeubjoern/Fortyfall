// The planes for Planechase: store.planes(), planesOf() and the funny
// setType from MTGJSON. Small made-up data, a temporary file.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { parseCard, parseAtomicEntry } = require('../server/extras/cards/parse');
const { createWriter, openStore } = require('../server/extras/cards/store');
const { planesOf } = require('../server/extras/cards/planes');
const host = require('../server/core/host');

function makeFace(overrides = {}) {
  return {
    name: '',
    mana: '',
    type: '',
    text: '',
    power: '',
    toughness: '',
    loyalty: '',
    defense: '',
    artist: '',
    image: '',
    ...overrides,
  };
}

function makeCard(overrides = {}) {
  return {
    id: 'card-1',
    sid: 'sid-1',
    name: 'Test Card',
    layout: 'normal',
    setType: 'expansion',
    keywords: [],
    faces: [makeFace({ name: 'Test Card', type: 'Creature — Test' })],
    ...overrides,
  };
}

function makeDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fortyfall-cards-planes-'));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return dir;
}

function makeStore(t, cards) {
  const dir = makeDir(t);
  const file = path.join(dir, 'cards.db');
  const writer = createWriter(file);
  try {
    for (const card of cards) writer.addCard(card);
    writer.finish({ updated: '2026-01-15' });
  } catch (e) {
    writer.abort();
    throw e;
  }
  const store = openStore(file);
  assert.ok(store, 'expected the new store to open');
  t.after(() => {
    store.close();
  });
  return store;
}

function planar(id, name, type, setType = 'expansion') {
  return makeCard({
    id,
    name,
    layout: 'planar',
    setType,
    faces: [makeFace({ name, type })],
  });
}

function scryfallCard(overrides) {
  return Object.assign({
    object: 'card',
    id: '123e4567-e89b-42d3-a456-426614174001',
    oracle_id: '123e4567-e89b-42d3-a456-426614174000',
    name: 'Scry Plane',
    layout: 'planar',
    set_type: 'expansion',
    keywords: [],
    digital: false,
    games: ['paper'],
    type_line: 'Plane — Scry',
    oracle_text: 'Plane text.',
  }, overrides);
}

function atomicEntry(id, name, type, overrides = {}) {
  return Object.assign({
    name,
    layout: 'planar',
    type,
    text: 'Plane text.',
    identifiers: { scryfallOracleId: id },
  }, overrides);
}

test('store planes: planar only, funny left out, ordered by name', (t) => {
  const store = makeStore(t, [
    planar('zebra', 'Zebra Plane', 'Plane — Zebra'),
    planar('joke', 'A Joke Plane', 'Plane — Joke', 'funny'),
    planar('alpha', 'Alpha Phenomenon', 'Phenomenon', ''),
    planar('kindred', 'Kindred Plane', 'Kindred Plane — Test'),
    planar('rank', 'Rank Card', 'Rank — Test', ''),
    makeCard({
      id: 'normal',
      name: 'Bear',
      layout: 'normal',
      faces: [makeFace({ name: 'Bear', type: 'Creature — Bear' })],
    }),
  ]);

  assert.deepEqual(store.planes(), [
    { id: 'alpha', name: 'Alpha Phenomenon', type: 'Phenomenon' },
    { id: 'kindred', name: 'Kindred Plane', type: 'Kindred Plane — Test' },
    { id: 'rank', name: 'Rank Card', type: 'Rank — Test' },
    { id: 'zebra', name: 'Zebra Plane', type: 'Plane — Zebra' },
  ]);

  // The joke is gone from the store list; Kindred Plane and Rank are
  // in it, but planesOf leaves them out.
  assert.deepEqual(planesOf(store), [
    { id: 'alpha', name: 'Alpha Phenomenon', kind: 'phenomenon' },
    { id: 'zebra', name: 'Zebra Plane', kind: 'plane' },
  ]);
});

test('joke cards from both sources are left out', (t) => {
  const scryJoke = parseCard(scryfallCard({
    oracle_id: '123e4567-e89b-42d3-a456-426614174010',
    name: 'Scry Joke Plane',
    set_type: 'funny',
    type_line: 'Plane — Joke',
  }));
  assert.equal(scryJoke.setType, 'funny');
  const scryPlane = parseCard(scryfallCard({
    oracle_id: '123e4567-e89b-42d3-a456-426614174011',
    name: 'Scry Plane',
    set_type: 'expansion',
    type_line: 'Plane — Scry',
  }));
  assert.equal(scryPlane.setType, 'expansion');

  const mtgJoke = parseAtomicEntry('Mtg Joke Plane', [
    atomicEntry('mtg-joke', 'Mtg Joke Plane', 'Plane — Joke', { isFunny: true }),
  ]).cards[0];
  assert.equal(mtgJoke.setType, 'funny');
  const mtgPlane = parseAtomicEntry('Mtg Plane', [
    atomicEntry('mtg-plane', 'Mtg Plane', 'Plane — Mtg', { isFunny: false }),
  ]).cards[0];
  assert.equal(mtgPlane.setType, '');
  const mtgNoFlag = parseAtomicEntry('Mtg No Flag', [
    atomicEntry('mtg-no-flag', 'Mtg No Flag', 'Plane — No Flag'),
  ]).cards[0];
  assert.equal(mtgNoFlag.setType, '');

  const store = makeStore(t, [scryJoke, mtgJoke, scryPlane, mtgPlane, mtgNoFlag]);
  assert.deepEqual(store.planes(), [
    { id: mtgNoFlag.id, name: 'Mtg No Flag', type: 'Plane — No Flag' },
    { id: mtgPlane.id, name: 'Mtg Plane', type: 'Plane — Mtg' },
    { id: scryPlane.id, name: 'Scry Plane', type: 'Plane — Scry' },
  ]);
  assert.deepEqual(planesOf(store), [
    { id: mtgNoFlag.id, name: 'Mtg No Flag', kind: 'plane' },
    { id: mtgPlane.id, name: 'Mtg Plane', kind: 'plane' },
    { id: scryPlane.id, name: 'Scry Plane', kind: 'plane' },
  ]);
});

test('planesOf tells planes and phenomena apart and keeps each id once', () => {
  const fake = {
    planes: () => [
      { id: 'p1', name: 'First Plane', type: 'Plane — First' },
      { id: 'ph', name: 'A Phenomenon', type: 'Phenomenon' },
      { id: 'k', name: 'Kindred', type: 'Kindred Plane — X' },
      { id: 'r', name: 'Ranky', type: 'Rank — X' },
      { id: 'c', name: 'Creature', type: 'Creature — Bear' },
      { id: 'math', name: 'Math is for Blockers (Plane)', type: 'Plane — Secret Lair' },
      { id: 'imag', name: 'Imaginary Friends (Plane)', type: 'Plane — Secret Lair' },
      { id: 'p1', name: 'First Plane Again', type: 'Plane — Again' },
    ],
  };
  assert.deepEqual(planesOf(fake), [
    { id: 'p1', name: 'First Plane', kind: 'plane' },
    { id: 'ph', name: 'A Phenomenon', kind: 'phenomenon' },
  ]);
});

test('planesOf gives [] for a null store and for a throwing store', () => {
  assert.deepEqual(planesOf(null), []);
  assert.deepEqual(planesOf(undefined), []);
  assert.deepEqual(planesOf({}), []);
  assert.deepEqual(planesOf({ planes: () => { throw new Error('boom'); } }), []);
  assert.deepEqual(planesOf({ planes: () => 'no list' }), []);
});

test('host.planes gives [] before the card search starts', () => {
  assert.equal(typeof host.planes, 'function');
  assert.deepEqual(host.planes(), []);
});
