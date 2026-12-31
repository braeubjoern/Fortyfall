// The SQLite card store in server/extras/cards/store.js.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { VERSION, createWriter, openStore, swapIn } = require('../server/extras/cards/store');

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
    keywords: ['Test'],
    faces: [makeFace({
      name: 'Test Card',
      type: 'Creature — Test',
      text: 'Test text.',
    })],
    ...overrides,
  };
}

function makeRuling(overrides = {}) {
  return {
    id: 'card-1',
    date: '2026-01-01',
    source: 'scryfall',
    text: 'A ruling.',
    ...overrides,
  };
}

function writeStore(file, cards, rulings = [], updated = '2026-01-15') {
  const writer = createWriter(file);
  try {
    for (const card of cards) writer.addCard(card);
    for (const ruling of rulings) writer.addRuling(ruling);
    writer.finish({ updated });
  } catch (e) {
    writer.abort();
    throw e;
  }
  return file;
}

function makeDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fortyfall-cards-store-'));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return dir;
}

function makeStore(t, cards, rulings = [], updated = '2026-01-15') {
  const dir = makeDir(t);
  const file = path.join(dir, 'cards.db');
  writeStore(file, cards, rulings, updated);
  const store = openStore(file);
  assert.ok(store, 'expected the new store to open');
  t.after(() => {
    store.close();
  });
  return { store, file, dir };
}

test('writer stores cards and rulings and the reader gives them back', (t) => {
  const full = makeCard({
    id: 'full',
    sid: 'scry-full',
    name: 'Double Faced',
    layout: 'transform',
    setType: 'expansion',
    keywords: ['Ward', 'Flying'],
    faces: [
      makeFace({
        name: 'Double Faced',
        mana: '{2}{U}',
        type: 'Creature — Wizard',
        text: 'Front text.',
        power: '2',
        toughness: '3',
        artist: 'Ann Artist',
        image: 'https://example.test/front.jpg',
      }),
      makeFace({
        name: 'Back Face',
        type: 'Creature — Beast',
        text: 'Back text.',
        power: '4',
        toughness: '4',
        image: 'https://example.test/back.jpg',
      }),
    ],
  });
  const sparse = {
    id: 'sparse',
    name: 'Sparse Card',
    faces: [{ name: 'Sparse Card', type: 'Artifact' }],
  };
  const { store, file } = makeStore(
    t,
    [full, sparse],
    // Inserted newest first on purpose.
    [
      makeRuling({ id: 'full', date: '2026-03-01', text: 'Newest.' }),
      makeRuling({ id: 'full', date: '2024-01-01', text: 'Oldest.' }),
      makeRuling({ id: 'full', date: '2025-06-15', text: 'Middle.' }),
      makeRuling({ id: 'no-such-card', date: '2020-01-01', text: 'Orphan.' }),
    ],
  );
  try {
    assert.equal(VERSION, 2);
    assert.deepEqual(store.info(), { cards: 2, rulings: 3, updated: '2026-01-15', source: '' });
    assert.deepEqual(store.card('full'), full);
    assert.deepEqual(store.card('sparse'), {
      id: 'sparse',
      sid: '',
      name: 'Sparse Card',
      layout: '',
      setType: '',
      keywords: [],
      faces: [makeFace({ name: 'Sparse Card', type: 'Artifact' })],
    });
    assert.equal(store.card('missing'), null);
    assert.deepEqual(store.rulings('full'), [
      makeRuling({ id: 'full', date: '2024-01-01', text: 'Oldest.' }),
      makeRuling({ id: 'full', date: '2025-06-15', text: 'Middle.' }),
      makeRuling({ id: 'full', date: '2026-03-01', text: 'Newest.' }),
    ]);
    assert.deepEqual(store.rulings('missing'), []);
    assert.deepEqual(store.rulings('no-such-card'), []);

    // Changing a returned card must not change the stored one.
    const copy = store.card('full');
    copy.faces[0].name = 'Changed';
    copy.keywords.push('Changed');
    assert.deepEqual(store.card('full'), full);

    // Reading must not change the file, and closing twice is fine.
    const before = fs.readFileSync(file);
    store.close();
    store.close();
    assert.deepEqual(fs.readFileSync(file), before);
  } finally {
    store.close();
  }
});

test('two cards with the same id keep the first one', (t) => {
  const first = makeCard({ id: 'dup', name: 'First Name' });
  const second = makeCard({ id: 'dup', name: 'Second Name', sid: 'sid-2' });
  const { store } = makeStore(t, [first, second]);
  assert.deepEqual(store.info(), { cards: 1, rulings: 0, updated: '2026-01-15', source: '' });
  assert.deepEqual(store.card('dup'), first);
  assert.deepEqual(store.search('second'), []);
  assert.deepEqual(store.search('first').map((r) => r.id), ['dup']);
});

test('search orders exact, prefix, name-word and text matches', (t) => {
  const cards = [
    makeCard({
      id: 'text-match',
      name: 'Cave Troll',
      faces: [makeFace({
        name: 'Cave Troll',
        type: 'Creature — Troll',
        text: 'When this fights a bear, it wins.',
      })],
    }),
    makeCard({
      id: 'word-match',
      name: 'Brown Bear Cub',
      faces: [makeFace({ name: 'Brown Bear Cub', type: 'Creature — Bear' })],
    }),
    makeCard({
      id: 'prefix-b',
      name: 'Bearskin Armor',
      faces: [makeFace({ name: 'Bearskin Armor', type: 'Artifact — Equipment' })],
    }),
    makeCard({
      id: 'prefix-a',
      name: 'Bear Cub',
      faces: [makeFace({ name: 'Bear Cub', type: 'Creature — Bear' })],
    }),
    makeCard({
      id: 'exact',
      name: 'Bear',
      faces: [
        makeFace({ name: 'Bear', type: 'Creature — Bear' }),
        makeFace({ name: 'Bear Back', type: 'Creature — Back' }),
      ],
    }),
  ];
  const { store } = makeStore(t, cards);

  assert.deepEqual(store.search('bear'), [
    { id: 'exact', name: 'Bear', type: 'Creature — Bear' },
    { id: 'prefix-a', name: 'Bear Cub', type: 'Creature — Bear' },
    { id: 'prefix-b', name: 'Bearskin Armor', type: 'Artifact — Equipment' },
    { id: 'word-match', name: 'Brown Bear Cub', type: 'Creature — Bear' },
    { id: 'text-match', name: 'Cave Troll', type: 'Creature — Troll' },
  ]);
  // Every word must start a name word for the name-word group.
  assert.deepEqual(store.search('brown bear').map((r) => r.id), ['word-match']);
  assert.deepEqual(store.search('cub bear').map((r) => r.id), [
    'prefix-a',
    'word-match',
  ]);
  assert.deepEqual(store.search('dragon'), []);
});

test('search words can be spread over the faces of a card', (t) => {
  const { store } = makeStore(t, [
    makeCard({
      id: 'split',
      name: 'Split Card',
      faces: [
        makeFace({ name: 'Split Card', type: 'Sorcery', text: 'A grizzly stalks.' }),
        makeFace({ name: 'Other Face', type: 'Creature — Bear', text: 'The bear waits.' }),
      ],
    }),
  ]);
  assert.deepEqual(store.search('grizzly bear'), [
    { id: 'split', name: 'Split Card', type: 'Sorcery' },
  ]);
});

test('search ignores case, accents and apostrophes', (t) => {
  const { store } = makeStore(t, [
    makeCard({
      id: 'lim',
      name: 'Lim-Dûl the Necromancer',
      faces: [makeFace({
        name: 'Lim-Dûl the Necromancer',
        type: 'Legendary Creature — Wizard',
      })],
    }),
    makeCard({
      id: 'tower',
      name: "Urza's Tower",
      faces: [makeFace({ name: "Urza's Tower", type: 'Land' })],
    }),
    makeCard({
      id: 'mine',
      name: "Urza's Mine",
      faces: [makeFace({ name: "Urza's Mine", type: 'Land' })],
    }),
  ]);

  assert.deepEqual(store.search('lim-dul').map((r) => r.id), ['lim']);
  assert.deepEqual(store.search('LIM-DÛL THE').map((r) => r.id), ['lim']);
  assert.deepEqual(store.search('necro lim').map((r) => r.id), ['lim']);
  assert.deepEqual(store.search('urzas').map((r) => r.id), ['mine', 'tower']);
  assert.deepEqual(store.search('urza’s tower').map((r) => r.id), ['tower']);
  assert.deepEqual(store.search("URZA'S TO").map((r) => r.id), ['tower']);
  assert.deepEqual(store.search('urza tower').map((r) => r.id), ['tower']);
});

test('search needs two characters and clamps the limit to 1 to 50', (t) => {
  const cards = Array.from({ length: 60 }, (_, i) => {
    const n = String(i + 1).padStart(2, '0');
    return makeCard({
      id: `bear-${n}`,
      name: `Bear ${n}`,
      faces: [makeFace({ name: `Bear ${n}`, type: 'Creature — Bear' })],
    });
  });
  const { store } = makeStore(t, cards);

  assert.deepEqual(store.search(''), []);
  assert.deepEqual(store.search('   '), []);
  assert.deepEqual(store.search('b'), []);
  assert.deepEqual(store.search(' b '), []);
  assert.deepEqual(store.search(), []);

  assert.equal(store.search('bear').length, 20);
  assert.deepEqual(store.search('bear')[0].id, 'bear-01');
  assert.deepEqual(store.search('bear', { limit: 3 }).map((r) => r.id), [
    'bear-01',
    'bear-02',
    'bear-03',
  ]);
  assert.deepEqual(store.search('bear', { limit: 0 }).map((r) => r.id), ['bear-01']);
  assert.equal(store.search('bear', { limit: 999 }).length, 50);
  assert.equal(store.search('bear', { limit: 2.9 }).length, 2);
});

test('search uses at most 100 characters of the text', (t) => {
  const longName = 'a'.repeat(100);
  const { store } = makeStore(t, [
    makeCard({
      id: 'long',
      name: longName,
      faces: [makeFace({ name: longName, type: 'Artifact' })],
    }),
    makeCard({
      id: 'bear',
      name: 'Bear',
      faces: [makeFace({ name: 'Bear', type: 'Creature — Bear' })],
    }),
  ]);

  // The 101st character is cut off, so this is still an exact match.
  assert.deepEqual(store.search(`${longName}b`).map((r) => r.id), ['long']);
  // Words after the cut-off point must not stop a match either.
  const text = `${'bear '.repeat(30)}elephant`;
  assert.ok(text.length > 100);
  assert.deepEqual(store.search(text).map((r) => r.id), ['bear']);
});

test('search treats quotes and operator words as plain words', (t) => {
  const { store } = makeStore(t, [
    makeCard({
      id: 'bear',
      name: 'Bear',
      faces: [makeFace({ name: 'Bear', type: 'Creature — Bear', text: 'Plain.' })],
    }),
    makeCard({
      id: 'plain',
      name: 'Plain Card',
      faces: [makeFace({
        name: 'Plain Card',
        type: 'Sorcery',
        text: 'bear or troll and near stuff',
      })],
    }),
    makeCard({
      id: 'words',
      name: 'And Or Near',
      faces: [makeFace({ name: 'And Or Near', type: 'Artifact' })],
    }),
  ]);

  assert.deepEqual(store.search('"bear*"').map((r) => r.id), ['bear', 'plain']);
  assert.deepEqual(store.search('(bear)').map((r) => r.id), ['bear', 'plain']);
  assert.deepEqual(store.search('bear*').map((r) => r.id), ['bear', 'plain']);
  assert.deepEqual(store.search('**'), []);
  assert.deepEqual(store.search('%_'), []);
  assert.deepEqual(store.search('AND').map((r) => r.id), ['words', 'plain']);
  assert.deepEqual(store.search('bear OR troll').map((r) => r.id), ['plain']);
  assert.deepEqual(store.search('NEAR(bear)').map((r) => r.id), ['plain']);
  assert.deepEqual(store.search("'; DROP TABLE cards; --"), []);
  assert.deepEqual(store.search('bear; DROP TABLE cards'), []);

  // Nothing typed above may have changed the store.
  assert.deepEqual(store.info(), { cards: 3, rulings: 0, updated: '2026-01-15', source: '' });
  assert.deepEqual(store.card('bear').name, 'Bear');
  assert.equal(store.card("bear' OR '1'='1"), null);
  assert.deepEqual(store.search('bear').map((r) => r.id), ['bear', 'plain']);
});

test('a missing, empty, garbage or cut-off file opens as null', (t) => {
  const dir = makeDir(t);
  const file = path.join(dir, 'cards.db');
  assert.equal(openStore(file), null);
  assert.equal(openStore(path.join(dir, 'no', 'such', 'cards.db')), null);
  assert.equal(openStore(''), null);

  fs.writeFileSync(file, '');
  assert.equal(openStore(file), null);

  fs.writeFileSync(file, 'this is not a sqlite file at all, just text\n'.repeat(10));
  assert.equal(openStore(file), null);

  writeStore(file, [makeCard({})]);
  const bytes = fs.readFileSync(file);
  fs.writeFileSync(file, bytes.subarray(0, Math.floor(bytes.length / 2)));
  assert.equal(openStore(file), null);
});

test('a store with another VERSION opens as null', (t) => {
  const dir = makeDir(t);
  const file = path.join(dir, 'cards.db');
  writeStore(file, [makeCard({})]);

  const db = new DatabaseSync(file);
  try {
    db.prepare('UPDATE meta SET v = ? WHERE k = ?').run('999', 'version');
  } finally {
    db.close();
  }
  assert.equal(openStore(file), null);
});

test('abort deletes the file and its sidecars, also after an error', (t) => {
  const dir = makeDir(t);
  const file = path.join(dir, 'cards.db');
  const writer = createWriter(file);
  writer.addCard(makeCard({}));
  fs.writeFileSync(`${file}-wal`, 'junk');
  fs.writeFileSync(`${file}-shm`, 'junk');
  fs.writeFileSync(`${file}-journal`, 'junk');
  writer.abort();
  writer.abort();
  assert.deepEqual(fs.readdirSync(dir), []);

  // An error while writing must not stop a later abort.
  const badFile = path.join(dir, 'bad.db');
  const badWriter = createWriter(badFile);
  const badFace = makeFace({});
  badFace.text = badFace;
  assert.throws(() => badWriter.addCard(makeCard({ id: 'bad', faces: [badFace] })));
  badWriter.abort();
  badWriter.abort();
  assert.equal(fs.existsSync(badFile), false);
  assert.deepEqual(fs.readdirSync(dir), []);
});

test('createWriter deletes an old file of the same name', (t) => {
  const dir = makeDir(t);
  const file = path.join(dir, 'cards.db');
  writeStore(file, [makeCard({ id: 'old', name: 'Old Card' })]);
  fs.writeFileSync(`${file}-wal`, 'junk');

  const writer = createWriter(file);
  writer.addCard(makeCard({ id: 'new', name: 'New Card' }));
  writer.finish({ updated: '2026-02-02' });

  const store = openStore(file);
  assert.ok(store);
  try {
    assert.deepEqual(store.info(), { cards: 1, rulings: 0, updated: '2026-02-02', source: '' });
    assert.equal(store.card('old'), null);
    assert.equal(store.card('new').name, 'New Card');
  } finally {
    store.close();
  }
  assert.equal(fs.existsSync(`${file}-wal`), false);
});

test('a new file can be written and swapped in while the old store is open', (t) => {
  const dir = makeDir(t);
  const file = path.join(dir, 'cards.db');
  const tmpFile = path.join(dir, 'cards.db.tmp');
  writeStore(file, [makeCard({
    id: 'old',
    name: 'Old Bear',
    faces: [makeFace({ name: 'Old Bear', type: 'Creature — Bear' })],
  })]);

  let oldStore = openStore(file);
  let newStore = null;
  try {
    assert.ok(oldStore);

    // Build the new file while the old store is still open and in use.
    const writer = createWriter(tmpFile);
    writer.addCard(makeCard({
      id: 'new',
      name: 'New Bear',
      faces: [makeFace({ name: 'New Bear', type: 'Creature — Bear' })],
    }));
    writer.addRuling(makeRuling({ id: 'new', text: 'New ruling.' }));
    writer.finish({ updated: '2026-04-04' });

    assert.deepEqual(oldStore.search('bear').map((r) => r.id), ['old']);
    assert.equal(oldStore.card('old').name, 'Old Bear');

    oldStore.close();
    oldStore = null;
    fs.writeFileSync(`${file}-wal`, 'stale junk');
    swapIn(tmpFile, file);
    assert.equal(fs.existsSync(tmpFile), false);
    assert.equal(fs.existsSync(`${file}-wal`), false);

    newStore = openStore(file);
    assert.ok(newStore);
    assert.deepEqual(newStore.info(), { cards: 1, rulings: 1, updated: '2026-04-04', source: '' });
    assert.deepEqual(newStore.search('bear'), [
      { id: 'new', name: 'New Bear', type: 'Creature — Bear' },
    ]);
    assert.equal(newStore.card('old'), null);
  } finally {
    if (oldStore) oldStore.close();
    if (newStore) newStore.close();
  }

  // Swapping in over a name that does not exist yet works too.
  const otherTmp = path.join(dir, 'other.db.tmp');
  const otherFile = path.join(dir, 'other.db');
  writeStore(otherTmp, [makeCard({ id: 'other', name: 'Other Card' })]);
  swapIn(otherTmp, otherFile);
  const otherStore = openStore(otherFile);
  assert.ok(otherStore);
  try {
    assert.equal(otherStore.card('other').name, 'Other Card');
  } finally {
    otherStore.close();
  }
});

test('3000 generated cards are stored and searchable', (t) => {
  const cards = Array.from({ length: 3000 }, (_, i) => makeCard({
    id: `gen-${i}`,
    sid: `sid-${i}`,
    name: `Generated ${i} Card`,
    keywords: [`Key${i % 7}`],
    faces: [makeFace({
      name: `Generated ${i} Card`,
      type: 'Creature — Generated',
      text: `Generated rules number ${i} with a bear.`,
      power: '1',
      toughness: '1',
    })],
  }));
  const { store } = makeStore(t, cards, [
    makeRuling({ id: 'gen-2999', date: '2026-01-02', text: 'Last ruling.' }),
    makeRuling({ id: 'gen-2999', date: '2025-01-02', text: 'First ruling.' }),
    makeRuling({ id: 'orphan', date: '2025-01-02', text: 'Left out.' }),
  ]);

  assert.deepEqual(store.info(), { cards: 3000, rulings: 2, updated: '2026-01-15', source: '' });
  assert.deepEqual(store.card('gen-1234'), cards[1234]);
  assert.deepEqual(store.rulings('gen-2999').map((r) => r.text), [
    'First ruling.',
    'Last ruling.',
  ]);

  assert.deepEqual(store.search('generated 2999 card'), [
    { id: 'gen-2999', name: 'Generated 2999 Card', type: 'Creature — Generated' },
  ]);
  assert.deepEqual(store.search('generated 2999').map((r) => r.id), ['gen-2999']);
  assert.equal(store.search('generated', { limit: 50 }).length, 50);
  assert.equal(store.search('bear', { limit: 50 }).length, 50);
  assert.deepEqual(store.search('generated 3000'), []);
});

test('the source is stored with the data and an old version opens as null', (t) => {
  const dir = makeDir(t);
  const file = path.join(dir, 'cards.db');
  const writer = createWriter(file);
  writer.addCard(makeCard({ id: 'mtg', name: 'Lucky Cat' }));
  writer.finish({ updated: '2026-12-30', source: 'mtgjson' });

  const store = openStore(file);
  assert.ok(store);
  try {
    assert.deepEqual(store.info(), { cards: 1, rulings: 0, updated: '2026-12-30', source: 'mtgjson' });
  } finally {
    store.close();
  }

  // A file with the old version (before the source and German columns)
  // counts as not loaded.
  const db = new DatabaseSync(file);
  try {
    db.prepare('UPDATE meta SET v = ? WHERE k = ?').run('1', 'version');
  } finally {
    db.close();
  }
  assert.equal(openStore(file), null);
});

test('search finds German names and says so, with the English ranking', (t) => {
  const withGerman = (id, name, deName, type = 'Creature — Cat') => makeCard({
    id,
    name,
    faces: [makeFace({
      name,
      type,
      text: 'Rules text.',
      de: { name: deName, type: 'Kreatur — Katze', text: 'Regeltext.' },
    })],
  });
  const { store } = makeStore(t, [
    withGerman('word', 'Brown Lucky Cat', 'Braune Glückskatze'),
    withGerman('exact', 'Lucky', 'Glück'),
    withGerman('prefix', 'Lucky Charm', 'Glücksbringer'),
    makeCard({
      id: 'text-only',
      name: 'Plain Card',
      faces: [makeFace({ name: 'Plain Card', type: 'Sorcery', text: 'Glück happens here.' })],
    }),
  ]);

  // "Gluck" and "Glueck" and "Glück" all find the German name "Glück";
  // the hit says which German name matched. The text hit has no de.
  const expected = [
    { id: 'exact', name: 'Lucky', type: 'Creature — Cat', de: 'Glück' },
    { id: 'prefix', name: 'Lucky Charm', type: 'Creature — Cat', de: 'Glücksbringer' },
    { id: 'word', name: 'Brown Lucky Cat', type: 'Creature — Cat', de: 'Braune Glückskatze' },
    { id: 'text-only', name: 'Plain Card', type: 'Sorcery' },
  ];
  assert.deepEqual(store.search('Gluck'), expected);
  assert.deepEqual(store.search('Glueck'), [
    { id: 'exact', name: 'Lucky', type: 'Creature — Cat', de: 'Glück' },
    { id: 'prefix', name: 'Lucky Charm', type: 'Creature — Cat', de: 'Glücksbringer' },
    { id: 'word', name: 'Brown Lucky Cat', type: 'Creature — Cat', de: 'Braune Glückskatze' },
  ]);
  assert.deepEqual(store.search('Glück')[0], expected[0]);

  // By its English name there is no de in the result.
  assert.deepEqual(store.search('Lucky'), [
    { id: 'exact', name: 'Lucky', type: 'Creature — Cat' },
    { id: 'prefix', name: 'Lucky Charm', type: 'Creature — Cat' },
    { id: 'word', name: 'Brown Lucky Cat', type: 'Creature — Cat' },
  ]);

  // The German face of the stored card is kept whole.
  assert.deepEqual(store.card('exact').faces[0].de, {
    name: 'Glück', type: 'Kreatur — Katze', text: 'Regeltext.',
  });
});
