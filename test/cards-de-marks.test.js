// German card texts from MTGJSON: a whole-line //mark// disappears, also
// from cards stored before that rule existed (server and phone stores).
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { normalizeDe, normalizeCard } = require('../server/extras/cards/text');
const serverStore = require('../server/extras/cards/store');
const { openStore } = require('../mobile/host/cards/store');
const { createFakeIndexedDB } = require('./fixtures/fake-indexeddb');

const DIRTY = 'Eile\n//PRT-Prototype_Mech//\n{2}{R}\nPrototyp (die Karte ist ein Mech)';
const CLEAN = 'Eile\n{2}{R}\nPrototyp (die Karte ist ein Mech)';
const DIRTY_2 = '{3}{U}: Stufe 2\n//Level_2//\nWenn diese Klasse vollständig ist, …';
const CLEAN_2 = '{3}{U}: Stufe 2\nWenn diese Klasse vollständig ist, …';

function dirtyCard() {
  return {
    id: 'de-mark-1',
    sid: 'sid-de-mark-1',
    name: 'Prototype Mech',
    layout: 'normal',
    setType: 'expansion',
    keywords: [],
    faces: [{
      name: 'Prototype Mech',
      mana: '{2}{R}',
      type: 'Artifact Creature — Mech',
      // The English text is never touched, not even a mark line in it.
      text: 'Haste\n//ENGLISH//\nFire // Ice',
      power: '3',
      toughness: '3',
      loyalty: '',
      defense: '',
      artist: '',
      image: '',
      de: { name: 'Prototyp-Mech', type: 'Artefaktkreatur — Mech', text: DIRTY },
    }],
  };
}

test('normalizeDe drops both mark examples without leaving an empty line', () => {
  assert.equal(normalizeDe({ name: 'x', type: 'y', text: DIRTY }).text, CLEAN);
  assert.equal(normalizeDe({ name: 'x', type: 'y', text: DIRTY_2 }).text, CLEAN_2);
  assert.equal(normalizeDe({ text: '//Level_2//' }).text, '');
  assert.equal(normalizeDe({ text: '//Level_2//\nWenn …' }).text, 'Wenn …');
  assert.equal(normalizeDe({ text: 'Eile\n//Level_2//' }).text, 'Eile');
});

test('normalizeDe keeps // inside a line and keeps CRLF endings', () => {
  assert.equal(
    normalizeDe({ text: 'Who//What//When//Where//Why' }).text,
    'Who//What//When//Where//Why',
  );
  assert.equal(normalizeDe({ text: 'Fire // Ice' }).text, 'Fire // Ice');
  assert.equal(
    normalizeDe({ text: 'Eile\r\n//PRT-Prototype_Mech//\r\n{2}{R}\r\nPrototyp' }).text,
    'Eile\r\n{2}{R}\r\nPrototyp',
  );
});

test('normalizeCard cleans only the German text of a newly stored card', () => {
  const card = normalizeCard(dirtyCard());
  assert.equal(card.faces[0].de.text, CLEAN);
  assert.equal(card.faces[0].text, 'Haste\n//ENGLISH//\nFire // Ice');
});

test('server store reads a card stored in the old form', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fortyfall-de-marks-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'cards.db');
  const writer = serverStore.createWriter(file);
  writer.addCard(dirtyCard());
  writer.finish({ updated: '2026-01-15', source: 'mtgjson' });

  // The old form, as a database written before the rule still holds it.
  const db = new DatabaseSync(file);
  db.prepare('UPDATE cards SET data = ? WHERE id = ?')
    .run(JSON.stringify(dirtyCard()), 'de-mark-1');
  db.close();

  const store = serverStore.openStore(file);
  assert.ok(store);
  t.after(() => store.close());
  const card = store.card('de-mark-1');
  assert.equal(card.faces[0].de.text, CLEAN);
  assert.equal(card.faces[0].text, 'Haste\n//ENGLISH//\nFire // Ice');
  assert.equal(store.info().cards, 1);
});

function fakeOpen(fake, name, version, onUpgrade) {
  return new Promise((resolve, reject) => {
    const req = fake.open(name, version);
    if (onUpgrade) req.onupgradeneeded = () => onUpgrade(req.result);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function fakeWrite(db, storeName, values) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    for (const value of values) store.put(value);
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
}

test('phone store reads a card stored in the old form', async (t) => {
  const fake = createFakeIndexedDB();
  const previous = globalThis.indexedDB;
  globalThis.indexedDB = fake;
  t.after(() => { globalThis.indexedDB = previous; });
  const db = await fakeOpen(fake, 'fortyfall-cards-1', 1, (d) => {
    d.createObjectStore('cards', { keyPath: 'id' });
    d.createObjectStore('index', { keyPath: 'id' });
    d.createObjectStore('rulings');
    d.createObjectStore('meta', { keyPath: 'k' });
  });
  await fakeWrite(db, 'cards', [dirtyCard()]);
  await fakeWrite(db, 'meta', [
    { k: 'version', v: '2' },
    { k: 'cards', v: '1' },
    { k: 'rulings', v: '0' },
    { k: 'updated', v: '2026-01-15' },
    { k: 'source', v: 'mtgjson' },
  ]);
  db.close();
  const pointerDb = await fakeOpen(fake, 'fortyfall-cards-pointer', 1,
    (d) => d.createObjectStore('pointer', { keyPath: 'key' }));
  await fakeWrite(pointerDb, 'pointer', [
    { key: 'current', name: 'fortyfall-cards-1', generation: 1 },
  ]);
  pointerDb.close();

  const store = await openStore();
  assert.ok(store);
  t.after(() => store.close());
  const card = await store.card('de-mark-1');
  assert.equal(card.faces[0].de.text, CLEAN);
  assert.equal(card.faces[0].text, 'Haste\n//ENGLISH//\nFire // Ice');
});

test('commander damage heading wraps instead of running out of the panel', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'styles', 'play.css'), 'utf8');
  const rule = source.match(/\.cmd-panel h2 \{([^}]*)\}/);
  assert.ok(rule, 'the .cmd-panel h2 rule is there');
  assert.match(rule[1], /flex-wrap/);
  const built = fs.readFileSync(path.join(__dirname, '..', 'public', 'css', 'play.css'), 'utf8');
  const at = built.indexOf('.cmd-panel h2{');
  assert.ok(at >= 0, 'the built .cmd-panel h2 rule is there');
  assert.match(built.slice(at, built.indexOf('}', at)), /flex-wrap:wrap/);
});
