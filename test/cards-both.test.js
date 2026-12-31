// The joined card source ({ source: 'both' }): Scryfall plus MTGJSON
// in one run, one store with source 'both'. Small made-up data, local
// servers on 127.0.0.1, no internet.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { DatabaseSync } = require('node:sqlite');
const { createWriter, openStore } = require('../server/extras/cards/store');
const { makeLoader } = require('../server/extras/cards/load');
const { register } = require('../server/extras/cards/routes');

const ID_CAT = '11111111-1111-4111-8111-111111111111';
const ID_TWIN = '22222222-2222-4222-8222-222222222222';
const ID_LEFT = '33333333-3333-4333-8333-333333333333';
const ID_ODD = '44444444-4444-4444-8444-444444444444';
const ID_SOLO = '55555555-5555-4555-8555-555555555555';
const ID_LUCKY = '66666666-6666-4666-8666-666666666666';
const ID_JOKE = '77777777-7777-4777-8777-777777777777';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor(fn, ms = 8000) {
  const end = Date.now() + ms;
  for (;;) {
    const value = await fn();
    if (value) return value;
    if (Date.now() > end) throw new Error('waitFor timed out');
    await sleep(10);
  }
}

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fortyfall-both-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function jsonl(items) {
  return `${items.map((item) => JSON.stringify(item)).join('\n')}\n`;
}

function scryfallCards() {
  return [
    {
      object: 'card', id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', oracle_id: ID_CAT, name: 'Alpha Cat',
      layout: 'normal', set_type: 'core', keywords: ['Kitten'],
      mana_cost: '{1}{W}', type_line: 'Creature — Cat', oracle_text: 'Meow.',
      power: '2', toughness: '2', artist: 'Ann',
      image_uris: { normal: 'https://cards.scryfall.io/cat.jpg' },
    },
    {
      object: 'card', id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', oracle_id: ID_TWIN, name: 'Beta // Gamma',
      layout: 'transform', set_type: 'core', keywords: [],
      card_faces: [
        {
          name: 'Beta', mana_cost: '{R}', type_line: 'Creature — Dog',
          oracle_text: 'Woof.', power: '3', toughness: '1', artist: 'Bob',
          image_uris: { normal: 'https://cards.scryfall.io/dog.jpg' },
        },
        { name: 'Gamma', type_line: 'Creature — Bird', power: '1', toughness: '4' },
      ],
    },
    {
      object: 'card', id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', oracle_id: ID_LEFT, name: 'Left // Right',
      layout: 'split', set_type: 'core', keywords: [],
      card_faces: [
        { name: 'Left', mana_cost: '{R}', type_line: 'Instant', oracle_text: 'Left text.' },
        { name: 'Right', mana_cost: '{U}', type_line: 'Instant', oracle_text: 'Right text.' },
      ],
    },
    {
      object: 'card', id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', oracle_id: ID_ODD, name: 'Solo Face',
      layout: 'normal', set_type: 'core', keywords: [],
      type_line: 'Instant', oracle_text: 'Odd text.',
    },
    {
      object: 'card', id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', oracle_id: ID_SOLO, name: 'Solo Scry',
      layout: 'normal', set_type: 'core', keywords: ['Alone'],
      mana_cost: '{G}', type_line: 'Creature — Bear', oracle_text: 'Only here.',
      power: '2', toughness: '2', artist: 'Sue',
      image_uris: { normal: 'https://cards.scryfall.io/bear.jpg' },
    },
    {
      object: 'card', id: 'ffffffff-ffff-4fff-8fff-ffffffffffff', oracle_id: ID_JOKE, name: 'Joke Plane',
      layout: 'planar', set_type: 'funny', keywords: [],
      type_line: 'Plane — Joke', oracle_text: 'Joke text.',
    },
  ];
}

function scryfallRulings() {
  return [
    { object: 'ruling', oracle_id: ID_CAT, published_at: '2024-01-01', source: 'official', comment: 'Meow counts.' },
    { object: 'ruling', oracle_id: ID_CAT, published_at: '2024-01-02', source: 'official', comment: 'Still counts.' },
    { object: 'ruling', oracle_id: ID_TWIN, published_at: '2024-02-01', source: 'official', comment: 'Twin ruling.' },
    { object: 'ruling', oracle_id: ID_SOLO, published_at: '2024-03-01', source: 'official', comment: 'Solo ruling.' },
  ];
}

function atomicData() {
  return {
    meta: { date: '2026-12-30', version: 'made-up' },
    data: {
      'Alpha Cat': [{
        name: 'Alpha Cat', layout: 'normal', type: 'Creature — Cat', text: 'Meow.',
        power: '2', toughness: '2', keywords: ['Kitten'],
        identifiers: { scryfallOracleId: ID_CAT },
        foreignData: [{
          language: 'German', name: 'Alphakatze', type: 'Kreatur — Katze', text: 'Miau.',
        }],
        rulings: [{ date: '2024-01-01', text: 'Meow counts.' }],
      }],
      'Beta // Gamma': [
        {
          name: 'Beta // Gamma', faceName: 'Beta', layout: 'transform', type: 'Creature — Dog',
          text: 'Woof.', power: '3', toughness: '1',
          identifiers: { scryfallOracleId: ID_TWIN },
          foreignData: [{
            language: 'German', name: 'Hund // Vogel', faceName: 'Hund',
            type: 'Kreatur — Hund', text: 'Wuff.',
          }],
        },
        {
          name: 'Beta // Gamma', faceName: 'Gamma', layout: 'transform', type: 'Creature — Bird',
          text: '', power: '1', toughness: '4',
          identifiers: { scryfallOracleId: ID_TWIN },
          foreignData: [{ language: 'German', name: 'Vogel', type: 'Kreatur — Vogel', text: '' }],
        },
      ],
      // English face names differ, face count is equal: position joins.
      'Lefty // Righty': [
        {
          name: 'Lefty // Righty', faceName: 'Lefty', layout: 'split', type: 'Instant',
          identifiers: { scryfallOracleId: ID_LEFT },
          foreignData: [{ language: 'German', name: 'Links', type: 'Zauber', text: 'Linkstext.' }],
        },
        {
          name: 'Lefty // Righty', faceName: 'Righty', layout: 'split', type: 'Instant',
          identifiers: { scryfallOracleId: ID_LEFT },
          foreignData: [{ language: 'German', name: 'Rechts', type: 'Zauber', text: 'Rechtstext.' }],
        },
      ],
      // Two MTGJSON faces, one Scryfall face, no name match: no German.
      'First // Second': [
        {
          name: 'First // Second', faceName: 'First', layout: 'split', type: 'Instant',
          identifiers: { scryfallOracleId: ID_ODD },
          foreignData: [{ language: 'German', name: 'Erste', type: 'Zauber', text: 'Erst.' }],
        },
        {
          name: 'First // Second', faceName: 'Second', layout: 'split', type: 'Instant',
          identifiers: { scryfallOracleId: ID_ODD },
          foreignData: [{ language: 'German', name: 'Zweite', type: 'Zauber', text: 'Zweit.' }],
        },
      ],
      'Lucky Cat': [{
        name: 'Lucky Cat', layout: 'normal', type: 'Creature — Cat', text: 'Meow.',
        power: '2', toughness: '2', keywords: ['Kitten'],
        identifiers: { scryfallOracleId: ID_LUCKY },
        foreignData: [{
          language: 'German', name: 'Glückskatze', type: 'Kreatur — Katze', text: 'Miau.',
        }],
        rulings: [{ date: '2024-04-01', text: 'Lucky ruling.' }],
      }],
    },
  };
}

async function fakeScryfall(t) {
  const state = { mode: 'ok', updated: '2026-01-02' };
  function body(kind) {
    const plain = jsonl(kind === 'cards' ? scryfallCards() : scryfallRulings());
    const gz = zlib.gzipSync(plain);
    if (state.mode === 'cut' && kind === 'cards') return gz.subarray(0, gz.length - 10);
    return gz;
  }
  const srv = http.createServer((req, res) => {
    const port = srv.address().port;
    if (req.url === '/bulk-data') {
      const list = (type, file) => ({
        object: 'bulk_data', type, updated_at: state.updated,
        uri: `http://127.0.0.1:${port}/bulk-data`,
        jsonl_download_uri: `http://127.0.0.1:${port}/${file}`,
        compressed_size: body(file === 'cards' ? 'cards' : 'rulings').length,
      });
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ data: [list('oracle_cards', 'cards'), list('rulings', 'rulings')] }));
      return;
    }
    if (req.url === '/cards' || req.url === '/rulings') {
      const bytes = body(req.url.slice(1));
      res.writeHead(200, { 'content-type': 'application/gzip', 'content-length': bytes.length });
      res.end(bytes);
      return;
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => {
    srv.closeAllConnections();
    srv.close(() => resolve());
  }));
  return { state, url: `http://127.0.0.1:${srv.address().port}/bulk-data` };
}

async function fakeMtgjson(t) {
  const state = { body: zlib.gzipSync(JSON.stringify(atomicData())) };
  const srv = http.createServer((req, res) => {
    res.writeHead(200, {
      'content-type': 'application/gzip',
      'content-length': state.body.length,
    });
    res.end(state.body);
  });
  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => {
    srv.closeAllConnections();
    srv.close(() => resolve());
  }));
  return { state, url: `http://127.0.0.1:${srv.address().port}/api/v5/AtomicCards.json.gz` };
}

function bothLoader(dir, scry, mtg) {
  return makeLoader({
    dir,
    source: scry.url,
    mtgjsonSource: mtg.url,
    hosts: ['127.0.0.1'],
  });
}

test('both: joined card, two faces, single-source cards, funny plane', async (t) => {
  const dir = tempDir(t);
  const scry = await fakeScryfall(t);
  const mtg = await fakeMtgjson(t);
  const loader = bothLoader(dir, scry, mtg);
  try {
    assert.equal(loader.start({ source: 'both' }), true);
    await waitFor(() => loader.status().state === 'ready' || loader.status().error);
    assert.deepEqual(loader.status(), {
      state: 'ready', percent: 0, cards: 7, updated: '2026-01-02', error: '', source: 'both',
    });
    const store = loader.store();
    assert.deepEqual(store.info(), {
      cards: 7, rulings: 5, updated: '2026-01-02', source: 'both',
    });

    // Joined: Scryfall printing, artist, picture and rulings, plus German.
    const cat = store.card(ID_CAT);
    assert.equal(cat.sid, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
    assert.equal(cat.setType, 'core');
    assert.deepEqual(cat.keywords, ['Kitten']);
    assert.equal(cat.faces[0].artist, 'Ann');
    assert.equal(cat.faces[0].image, 'https://cards.scryfall.io/cat.jpg');
    assert.equal(cat.faces[0].text, 'Meow.');
    assert.deepEqual(cat.faces[0].de, {
      name: 'Alphakatze', type: 'Kreatur — Katze', text: 'Miau.',
    });
    // The MTGJSON copy of the first ruling is not kept twice.
    assert.deepEqual(store.rulings(ID_CAT), [
      { id: ID_CAT, date: '2024-01-01', source: 'official', text: 'Meow counts.' },
      { id: ID_CAT, date: '2024-01-02', source: 'official', text: 'Still counts.' },
    ]);
    assert.deepEqual(store.search('Alphakatze'), [
      { id: ID_CAT, name: 'Alpha Cat', type: 'Creature — Cat', de: 'Alphakatze' },
    ]);

    // Two faces: German by English face name.
    const twin = store.card(ID_TWIN);
    assert.equal(twin.faces.length, 2);
    assert.equal(twin.faces[0].de.name, 'Hund');
    assert.equal(twin.faces[1].de.name, 'Vogel');
    assert.equal(twin.faces[1].image, '');
    assert.deepEqual(store.search('Hund'), [
      { id: ID_TWIN, name: 'Beta // Gamma', type: 'Creature — Dog', de: 'Hund // Vogel' },
    ]);

    // Equal face counts, no name match: German by position.
    const left = store.card(ID_LEFT);
    assert.equal(left.faces[0].de.name, 'Links');
    assert.equal(left.faces[1].de.name, 'Rechts');

    // No name match and face counts differ: no German text.
    assert.equal('de' in store.card(ID_ODD).faces[0], false);

    // Single-source cards keep their own shape and rulings.
    const solo = store.card(ID_SOLO);
    assert.equal(solo.faces[0].image, 'https://cards.scryfall.io/bear.jpg');
    assert.equal('de' in solo.faces[0], false);
    assert.deepEqual(store.rulings(ID_SOLO), [
      { id: ID_SOLO, date: '2024-03-01', source: 'official', text: 'Solo ruling.' },
    ]);
    const lucky = store.card(ID_LUCKY);
    assert.equal(lucky.sid, '');
    assert.equal(lucky.faces[0].image, '');
    assert.equal(lucky.faces[0].de.name, 'Glückskatze');
    assert.deepEqual(store.rulings(ID_LUCKY), [
      { id: ID_LUCKY, date: '2024-04-01', source: '', text: 'Lucky ruling.' },
    ]);
    assert.deepEqual(store.search('Glueck'), [
      { id: ID_LUCKY, name: 'Lucky Cat', type: 'Creature — Cat', de: 'Glückskatze' },
    ]);

    // Joke planes stay funny and stay out of the planes list.
    assert.equal(store.card(ID_JOKE).setType, 'funny');
    assert.deepEqual(store.planes(), []);
  } finally {
    loader.close();
  }
});

test('both: a failed second download keeps the old store', async (t) => {
  const dir = tempDir(t);
  const scry = await fakeScryfall(t);
  const mtg = await fakeMtgjson(t);
  const loader = bothLoader(dir, scry, mtg);
  try {
    assert.equal(loader.start({ source: 'both' }), true);
    await waitFor(() => loader.status().state === 'ready' || loader.status().error);
    assert.equal(loader.status().source, 'both');
    assert.equal(loader.status().cards, 7);

    // MTGJSON still works, the Scryfall cards file is cut off now.
    scry.state.mode = 'cut';
    assert.equal(loader.start({ source: 'both' }), true);
    await waitFor(() => loader.status().error);
    assert.deepEqual(loader.status(), {
      state: 'ready', percent: 0, cards: 7, updated: '2026-01-02',
      error: 'cards.badFile', source: 'both',
    });
    assert.equal(loader.store().card(ID_CAT).faces[0].de.name, 'Alphakatze');
    assert.deepEqual(loader.store().search('Glueck'), [
      { id: ID_LUCKY, name: 'Lucky Cat', type: 'Creature — Cat', de: 'Glückskatze' },
    ]);
    assert.equal(fs.existsSync(path.join(dir, 'cards.new.sqlite')), false);
  } finally {
    loader.close();
  }
});

test('pictures: a both card with a picture is served', async (t) => {
  const dir = tempDir(t);
  const file = path.join(dir, 'cards.db');
  const writer = createWriter(file);
  writer.addCard({
    id: ID_CAT, sid: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', name: 'Alpha Cat', layout: 'normal',
    setType: 'core', keywords: [],
    faces: [{
      name: 'Alpha Cat', mana: '{1}{W}', type: 'Creature — Cat', text: 'Meow.',
      power: '2', toughness: '2', loyalty: '', defense: '', artist: 'Ann',
      image: 'https://cards.scryfall.io/cat.jpg',
      de: { name: 'Alphakatze', type: 'Kreatur — Katze', text: 'Miau.' },
    }],
  });
  writer.finish({ updated: '2026-01-02', source: 'both' });
  const store = openStore(file);
  assert.ok(store);
  t.after(() => store.close());

  const handlers = new Map();
  const app = {
    get(route, fn) { handlers.set(route, fn); },
    use() { /* the error handler: not needed here */ },
  };
  const imageCalls = [];
  register(app, {
    getStore: () => store,
    getStatus: () => ({ source: 'both' }),
    images: {
      get(url, name) {
        imageCalls.push({ url, name });
        return '/tmp/cat.jpg';
      },
    },
  });
  const res = {
    code: null, body: null,
    set() { return this; },
    status(code) { this.code = code; return this; },
    json(body) { this.body = body; return this; },
    sendFile() { this.sent = true; },
  };
  await handlers.get('/api/cards/image/:id/:face')(
    { params: { id: ID_CAT, face: '0' } },
    res,
  );
  assert.equal(res.sent, true);
  assert.deepEqual(imageCalls, [
    { url: 'https://cards.scryfall.io/cat.jpg', name: `${ID_CAT}-0` },
  ]);
});

test('both: replacing many cards uses the rulings index, prepared once', async (t) => {
  const dir = tempDir(t);
  const file = path.join(dir, 'cards.db');
  const count = 3000;
  const idOf = (i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`;
  const cardOf = (i, sid) => ({
    id: idOf(i), sid, name: `Card ${i}`, layout: 'normal', setType: 'core', keywords: [],
    faces: [{
      name: `Card ${i}`, mana: '', type: 'Creature', text: '', power: '1',
      toughness: '1', loyalty: '', defense: '', artist: '', image: '',
    }],
  });
  // Watch prepare/exec: the DELETE statements must be prepared once and
  // the rulings index must exist before the first replacement, not only
  // in finish(). A scan would need no index at all, so this fails then.
  const origPrepare = DatabaseSync.prototype.prepare;
  const origExec = DatabaseSync.prototype.exec;
  const prepares = [];
  const indexAt = [];
  let phase = 'write';
  DatabaseSync.prototype.prepare = function (sql, ...rest) {
    if (typeof sql === 'string' && sql.startsWith('DELETE FROM')) prepares.push(sql);
    return origPrepare.call(this, sql, ...rest);
  };
  DatabaseSync.prototype.exec = function (sql, ...rest) {
    if (typeof sql === 'string' && sql.startsWith('CREATE INDEX') && sql.includes('idx_rulings_id_date')) {
      indexAt.push(phase);
    }
    return origExec.call(this, sql, ...rest);
  };
  try {
    const writer = createWriter(file);
    for (let i = 0; i < count; i += 1) {
      writer.addCard(cardOf(i, ''));
      writer.addRuling({ id: idOf(i), date: '2024-01-01', source: '', text: 'Old ruling.' });
      writer.addRuling({ id: idOf(i), date: '2024-01-02', source: '', text: 'Old ruling 2.' });
    }
    phase = 'replace';
    for (let i = 0; i < count; i += 1) {
      writer.replaceCard(cardOf(i, `print-${i}`));
      writer.addRuling({ id: idOf(i), date: '2024-02-01', source: 'official', text: 'New ruling.' });
    }
    phase = 'finish';
    writer.finish({ updated: '2026-01-02', source: 'both' });
  } finally {
    DatabaseSync.prototype.prepare = origPrepare;
    DatabaseSync.prototype.exec = origExec;
  }
  // First during the replacements (finish() only re-checks it).
  assert.deepEqual(indexAt, ['replace', 'finish']);
  assert.deepEqual(prepares, [
    'DELETE FROM cards WHERE id = ?',
    'DELETE FROM rulings WHERE id = ?',
  ]);

  const store = openStore(file);
  assert.ok(store);
  t.after(() => store.close());
  assert.deepEqual(store.info(), {
    cards: count, rulings: count, updated: '2026-01-02', source: 'both',
  });
  assert.equal(store.card(idOf(0)).sid, 'print-0');
  assert.deepEqual(store.rulings(idOf(0)), [
    { id: idOf(0), date: '2024-02-01', source: 'official', text: 'New ruling.' },
  ]);

  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const plan = db.prepare('EXPLAIN QUERY PLAN DELETE FROM rulings WHERE id = ?').all(idOf(0));
    assert.ok(
      plan.some((row) => String(row.detail).includes('USING INDEX idx_rulings_id_date')),
      `expected the index in the plan, got ${JSON.stringify(plan)}`,
    );
  } finally {
    db.close();
  }
});
