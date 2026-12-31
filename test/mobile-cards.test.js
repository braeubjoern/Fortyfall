// Phone card storage (mobile/host/cards) in plain Node: a fake
// IndexedDB, a stub fetch, and the real worker/store/loader.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const { createFakeIndexedDB } = require('./fixtures/fake-indexeddb');
const serverStore = require('../server/extras/cards/store');
const { normalizeCard, normalizeText, germanNameOf } = require('../server/extras/cards/text');
const workerModule = require('../mobile/host/cards/worker');
const { openStore } = require('../mobile/host/cards/store');
const { makeLoader } = require('../mobile/host/cards/loader');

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

function jsonl(items) {
  return `${items.map((item) => JSON.stringify(item)).join('\n')}\n`;
}

function responseFor(bytes, extraHeaders = {}) {
  const buf = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes);
  return {
    ok: true,
    status: 200,
    headers: {
      get(name) {
        const key = String(name).toLowerCase();
        if (key === 'content-length') return String(buf.length);
        if (key === 'location') return extraHeaders.location || null;
        return null;
      },
    },
    body: new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array(buf));
        controller.close();
      },
    }),
  };
}

function gatedResponse(firstBytes, restBytes, gate) {
  const first = Buffer.isBuffer(firstBytes) ? firstBytes : Buffer.from(firstBytes);
  const rest = Buffer.isBuffer(restBytes) ? restBytes : Buffer.from(restBytes);
  let sent = false;
  return {
    ok: true,
    status: 200,
    headers: {
      get(name) {
        return String(name).toLowerCase() === 'content-length' ? String(first.length + rest.length) : null;
      },
    },
    body: new ReadableStream({
      async pull(controller) {
        if (!sent) {
          sent = true;
          controller.enqueue(new Uint8Array(first));
          return;
        }
        await gate;
        controller.enqueue(new Uint8Array(rest));
        controller.close();
      },
    }),
  };
}

// ---- Fixtures: two Scryfall cards, one MTGJSON German twin ----

const ID_CAT = '11111111-1111-4111-8111-111111111111';
const ID_TWIN = '22222222-2222-4222-8222-222222222222';
const ID_LUCKY = '33333333-3333-4333-8333-333333333333';

function scryfallCards() {
  return [
    {
      object: 'card', id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', oracle_id: ID_CAT,
      name: 'Alpha Cat', layout: 'normal', set_type: 'core', keywords: ['Kitten'],
      mana_cost: '{1}{W}', type_line: 'Creature — Cat', oracle_text: 'Meow.',
      power: '2', toughness: '2', artist: 'Ann',
      image_uris: { normal: 'https://cards.scryfall.io/cat.jpg' },
    },
    {
      object: 'card', id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', oracle_id: ID_TWIN,
      name: 'Beta // Gamma', layout: 'transform', set_type: 'core', keywords: [],
      card_faces: [
        { name: 'Beta', mana_cost: '{R}', type_line: 'Creature — Dog', oracle_text: 'Woof.', power: '3', toughness: '1', artist: 'Bob', image_uris: { normal: 'https://cards.scryfall.io/dog.jpg' } },
        { name: 'Gamma', type_line: 'Creature — Bird', power: '1', toughness: '4' },
      ],
    },
    {
      object: 'card', id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', oracle_id: ID_LUCKY,
      name: 'Lucky Cat', layout: 'normal', set_type: 'core', keywords: [],
      mana_cost: '{1}{W}', type_line: 'Creature — Cat', oracle_text: 'Luck smiles.',
      power: '2', toughness: '2', artist: 'Ann',
      image_uris: { normal: 'https://cards.scryfall.io/lucky.jpg' },
    },
  ];
}

function scryfallRulings() {
  return [
    { object: 'ruling', oracle_id: ID_CAT, published_at: '2024-01-02', source: 'official', comment: 'Second.' },
    { object: 'ruling', oracle_id: ID_CAT, published_at: '2024-01-01', source: 'official', comment: 'First.' },
    { object: 'ruling', oracle_id: ID_TWIN, published_at: '2024-02-01', source: 'official', comment: 'Twin ruling.' },
  ];
}

function atomicData() {
  return {
    meta: { date: '2026-12-30', version: 'made-up' },
    data: {
      'Lucky Cat': [{
        name: 'Lucky Cat', layout: 'normal', type: 'Creature — Cat', text: 'Luck smiles.',
        power: '2', toughness: '2', keywords: [],
        identifiers: { scryfallOracleId: ID_LUCKY },
        foreignData: [{ language: 'German', name: 'Glückskatze', type: 'Kreatur — Katze', text: 'Miau.' }],
        rulings: [{ date: '2024-01-01', text: 'German ruling.' }],
      }],
      'Alpha Cat': [{
        name: 'Alpha Cat', layout: 'normal', type: 'Creature — Cat', text: 'Meow.',
        power: '2', toughness: '2', keywords: ['Kitten'],
        identifiers: { scryfallOracleId: ID_CAT },
        foreignData: [{ language: 'German', name: 'Alphakatze', type: 'Kreatur — Katze', text: 'Miau.' }],
        rulings: [{ date: '2024-01-01', text: 'Meow counts.' }],
      }],
    },
  };
}

const SCRY_URL = 'https://api.scryfall.com/bulk-data';
const ORACLE_URL = 'https://data.scryfall.io/oracle.jsonl.gz';
const RULINGS_URL = 'https://data.scryfall.io/rulings.jsonl.gz';
const MTG_URL = 'https://mtgjson.com/api/v5/AtomicCards.json.gz';
const HOSTS = ['api.scryfall.com', 'data.scryfall.io', 'mtgjson.com'];

function makeFetchStub({ badOracle = false, gate = null } = {}) {
  const calls = [];
  const oracleBytes = zlib.gzipSync(Buffer.from(jsonl(scryfallCards())));
  const rulingsBytes = zlib.gzipSync(Buffer.from(jsonl(scryfallRulings())));
  const mtgBytes = zlib.gzipSync(Buffer.from(JSON.stringify(atomicData())));
  const bulk = JSON.stringify({
    data: [
      { type: 'oracle_cards', jsonl_download_uri: ORACLE_URL, updated_at: '2026-01-02', compressed_size: oracleBytes.length },
      { type: 'rulings', jsonl_download_uri: RULINGS_URL, compressed_size: rulingsBytes.length },
    ],
  });
  return async (url, opts = {}) => {
    calls.push({ url: String(url), headers: opts.headers || {} });
    if (String(url) === SCRY_URL) return responseFor(bulk);
    if (String(url) === ORACLE_URL) {
      if (badOracle) return responseFor(zlib.gzipSync(Buffer.from('{"not":"a card"}\n')));
      if (gate) {
        const half = Math.ceil(oracleBytes.length / 2);
        return gatedResponse(oracleBytes.subarray(0, half), oracleBytes.subarray(half), gate.promise);
      }
      return responseFor(oracleBytes);
    }
    if (String(url) === RULINGS_URL) return responseFor(rulingsBytes);
    if (String(url) === MTG_URL) return responseFor(mtgBytes);
    const e = new Error(`fetch failed: ${url}`);
    e.code = 'ENOTFOUND';
    throw e;
  };
}

let activeWorker = null;

class FakeWorker {
  constructor(payload) {
    this.payload = payload;
    this.listeners = new Map();
    this.terminated = false;
    activeWorker = this;
  }

  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(fn);
  }

  emit(type, data) {
    for (const fn of this.listeners.get(type) || []) {
      try { fn(type === 'message' ? { data } : data); } catch { /* ignore */ }
    }
  }

  postMessage(msg) {
    if (this.terminated) return;
    setTimeout(() => {
      if (this.terminated) return;
      void workerModule.handleMessage({ data: msg });
    }, 0);
  }

  terminate() {
    this.terminated = true;
    return Promise.resolve();
  }
}

function installGlobals(fake, fetchStub) {
  const previous = {
    indexedDB: globalThis.indexedDB,
    fetch: globalThis.fetch,
    self: globalThis.self,
  };
  globalThis.indexedDB = fake;
  globalThis.fetch = fetchStub;
  globalThis.self = {
    postMessage(message) {
      if (activeWorker) activeWorker.emit('message', message);
    },
  };
  return () => {
    globalThis.indexedDB = previous.indexedDB;
    globalThis.fetch = previous.fetch;
    if (previous.self === undefined) delete globalThis.self;
    else globalThis.self = previous.self;
    activeWorker = null;
  };
}

function newLoader(fake, fetchStub, extra = {}) {
  const restore = installGlobals(fake, fetchStub);
  const loader = makeLoader({
    onChange: () => {},
    makeWorker: (payload) => new FakeWorker(payload),
    openStore,
    source: SCRY_URL,
    mtgjsonSource: MTG_URL,
    hosts: HOSTS,
    ...extra,
  });
  return { loader, restore };
}

function dbNames(fake) {
  return [...fake._dbs.keys()].sort();
}

// ---- Tests ----

test('openStore with no pointer returns null', async () => {
  const fake = createFakeIndexedDB();
  const restore = installGlobals(fake, makeFetchStub());
  try {
    assert.equal(await openStore(), null);
  } finally {
    restore();
  }
});

test('scryfall run writes a new database and switches only when done', async (t) => {
  const fake = createFakeIndexedDB();
  let release;
  const gate = { promise: new Promise((resolve) => { release = resolve; }) };
  const { loader, restore } = newLoader(fake, makeFetchStub({ gate }));
  t.after(() => { loader.close(); restore(); });
  try {
    await waitFor(() => loader.status().state === 'none' && loader.status());
    assert.equal(loader.start(), true);
    // While the oracle file is gated, the pointer must still point at nothing.
    await sleep(300);
    const pointer = await (async () => {
      const db = await new Promise((resolve, reject) => {
        const req = fake.open('fortyfall-cards-pointer', 1);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      const tx = db.transaction('pointer', 'readonly');
      const rows = await new Promise((resolve, reject) => {
        const r = tx.objectStore('pointer').getAll();
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error);
      });
      db.close();
      return rows;
    })();
    assert.ok(!pointer.some((row) => row.key === 'current'), 'no current pointer before done');
    release();
    await waitFor(() => loader.status().state === 'ready' && loader.status());
    assert.deepEqual(loader.status(), {
      state: 'ready', percent: 0, cards: 3, updated: '2026-01-02', error: '', source: 'scryfall',
    });
    const store = loader.store();
    assert.ok(store);
    assert.deepEqual(store.info(), { cards: 3, rulings: 3, updated: '2026-01-02', source: 'scryfall' });
    assert.equal((await store.card(ID_CAT)).faces[0].name, 'Alpha Cat');
    assert.deepEqual((await store.rulings(ID_CAT)).map((r) => r.text), ['First.', 'Second.']);
    assert.deepEqual(await store.search('alpha'), [{ id: ID_CAT, name: 'Alpha Cat', type: 'Creature — Cat' }]);
    assert.deepEqual(dbNames(fake).filter((n) => n !== 'fortyfall-cards-pointer'), ['fortyfall-cards-1']);
  } finally {
    loader.close();
    restore();
  }
});

test('a failed run keeps the old store and deletes only the new database', async (t) => {
  const fake = createFakeIndexedDB();
  const good = newLoader(fake, makeFetchStub());
  t.after(() => { good.loader.close(); good.restore(); });
  try {
    assert.equal(good.loader.start(), true);
    await waitFor(() => good.loader.status().state === 'ready' && good.loader.status());
    const before = dbNames(fake);
    assert.deepEqual(before.filter((n) => n.startsWith('fortyfall-cards-') && n !== 'fortyfall-cards-pointer'), ['fortyfall-cards-1']);

    const restore2 = installGlobals(fake, makeFetchStub({ badOracle: true }));
    const bad = makeLoader({
      makeWorker: (payload) => new FakeWorker(payload),
      openStore,
      source: SCRY_URL, mtgjsonSource: MTG_URL, hosts: HOSTS,
    });
    try {
      assert.equal(bad.start(), true);
      await waitFor(() => bad.status().error === 'cards.badFile' && bad.status());
      assert.equal(bad.status().state, 'ready');
      assert.equal(bad.status().cards, 3);
      assert.equal(bad.status().source, 'scryfall');
      assert.equal((await bad.store().card(ID_CAT)).name, 'Alpha Cat');
      assert.deepEqual(dbNames(fake), before, 'new database was deleted, old one kept');
    } finally {
      bad.close();
      restore2();
    }
  } finally {
    good.loader.close();
    good.restore();
  }
});

test('no space is cards.noSpace and keeps the old store', async (t) => {
  const fake = createFakeIndexedDB();
  const good = newLoader(fake, makeFetchStub());
  t.after(() => { good.loader.close(); good.restore(); });
  try {
    good.loader.start();
    await waitFor(() => good.loader.status().state === 'ready' && good.loader.status());
    fake.setQuotaExceeded(true);
    const restore2 = installGlobals(fake, makeFetchStub());
    const loader2 = makeLoader({
      makeWorker: (payload) => new FakeWorker(payload),
      openStore,
      source: SCRY_URL, mtgjsonSource: MTG_URL, hosts: HOSTS,
    });
    try {
      loader2.start();
      await waitFor(() => loader2.status().error === 'cards.noSpace' && loader2.status());
      assert.equal(loader2.status().cards, 3);
      assert.equal((await loader2.store().card(ID_TWIN)).name, 'Beta // Gamma');
    } finally {
      loader2.close();
      restore2();
      fake.setQuotaExceeded(false);
    }
  } finally {
    good.loader.close();
    good.restore();
  }
});

test('both joins German faces and German search works', async (t) => {
  const fake = createFakeIndexedDB();
  const { loader, restore } = newLoader(fake, makeFetchStub());
  t.after(() => { loader.close(); restore(); });
  try {
    assert.equal(loader.start({ source: 'both' }), true);
    await waitFor(() => loader.status().state === 'ready' && loader.status());
    assert.equal(loader.status().source, 'both');
    const store = loader.store();
    assert.equal((await store.card(ID_LUCKY)).faces[0].de.name, 'Glückskatze');
    assert.deepEqual(await store.search('Glueck'), [
      { id: ID_LUCKY, name: 'Lucky Cat', type: 'Creature — Cat', de: 'Glückskatze' },
    ]);
    assert.deepEqual(await store.search('gluck'), [
      { id: ID_LUCKY, name: 'Lucky Cat', type: 'Creature — Cat', de: 'Glückskatze' },
    ]);
    assert.deepEqual((await store.search('alphakatze')).map((r) => r.id), [ID_CAT]);
  } finally {
    loader.close();
    restore();
  }
});

test('mtgjson run alone stores German names', async (t) => {
  const fake = createFakeIndexedDB();
  const { loader, restore } = newLoader(fake, makeFetchStub());
  t.after(() => { loader.close(); restore(); });
  try {
    loader.start({ source: 'mtgjson' });
    await waitFor(() => loader.status().state === 'ready' && loader.status());
    assert.equal(loader.status().source, 'mtgjson');
    assert.equal(loader.status().cards, 2);
    const store = loader.store();
    assert.equal((await store.card(ID_CAT)).faces[0].de.name, 'Alphakatze');
    assert.deepEqual(await store.search('Glück'), [
      { id: ID_LUCKY, name: 'Lucky Cat', type: 'Creature — Cat', de: 'Glückskatze' },
    ]);
  } finally {
    loader.close();
    restore();
  }
});

test('remove deletes the current database', async (t) => {
  const fake = createFakeIndexedDB();
  const { loader, restore } = newLoader(fake, makeFetchStub());
  t.after(() => { loader.close(); restore(); });
  try {
    loader.start();
    await waitFor(() => loader.status().state === 'ready' && loader.status());
    await loader.remove();
    assert.deepEqual(loader.status(), { state: 'none', percent: 0, cards: 0, updated: '', error: '', source: '' });
    assert.equal(loader.store(), null);
    assert.equal(await openStore(), null);
    assert.deepEqual(dbNames(fake).filter((n) => n.startsWith('fortyfall-cards-') && n !== 'fortyfall-cards-pointer'), []);
  } finally {
    loader.close();
    restore();
  }
});

test('loader cancel leaves no error and keeps a ready store', async (t) => {
  const fake = createFakeIndexedDB();
  const { loader, restore } = newLoader(fake, makeFetchStub());
  t.after(() => { loader.close(); restore(); });
  try {
    loader.start();
    await waitFor(() => loader.status().state === 'ready' && loader.status());
    assert.equal(loader.start(), true);
    loader.cancel();
    assert.deepEqual(loader.status(), {
      state: 'ready', percent: 0, cards: 3, updated: '2026-01-02', error: '', source: 'scryfall',
    });
    await sleep(200);
    assert.equal(loader.store().info().cards, 3);
  } finally {
    loader.close();
    restore();
  }
});

// ---- Search equivalence with the server store on 200 cards ----

function generatedCards(count) {
  const first = ['Alpha', 'Beta', 'Gamma', 'Delta', 'Omega', 'Glück', 'Ödipus', 'Zürich', 'Lim-Dûl', 'Urza', 'Bear', 'Dragon', 'Cat', 'Wolf', 'Phoenix'];
  const second = ['Cat', 'Bear', 'Dragon', 'Tower', 'Wizard', 'Knight', 'Sphinx', 'Golem', 'Elf', 'Druid'];
  const texts = ['Flies over the mountains.', 'Deals damage to any target.', 'Draw a card.', 'A grizzly bear roars.', 'Necro magic rises.', ''];
  const cards = [];
  for (let i = 0; i < count; i += 1) {
    const name = `${first[i % first.length]} ${second[(i * 7) % second.length]} ${i + 1}`;
    const deName = i % 10 === 0 ? `Glück ${i + 1}` : i % 10 === 5 ? `Ödipus ${i + 1}` : '';
    const face = {
      name, mana: '{1}{R}', type: 'Creature — Beast', text: texts[i % texts.length],
      power: '2', toughness: '2', loyalty: '', defense: '', artist: 'Ann', image: '',
    };
    if (deName) face.de = { name: deName, type: 'Kreatur', text: 'Miau.' };
    cards.push({
      id: `gen-${i}`, sid: `sid-${i}`, name, layout: i % 37 === 0 ? 'planar' : 'normal',
      setType: i % 41 === 0 ? 'funny' : 'core', keywords: [],
      faces: [face],
    });
  }
  // A multi-face card whose words are spread over the faces.
  cards.push({
    id: 'gen-split', sid: 'sid-split', name: 'Grizzly // Bear', layout: 'split', setType: 'core',
    keywords: [], faces: [
      { name: 'Grizzly', mana: '{1}{G}', type: 'Creature — Bear', text: 'Roars.', power: '2', toughness: '2', loyalty: '', defense: '', artist: '', image: '' },
      { name: 'Bear', mana: '', type: 'Creature — Bear', text: 'Grizzly friend.', power: '1', toughness: '1', loyalty: '', defense: '', artist: '', image: '' },
    ],
  });
  return cards;
}

async function seedMobileStore(fake, cards) {
  // Write the database the way the worker does: cards, index, meta.
  const db = await new Promise((resolve, reject) => {
    const req = fake.open('fortyfall-cards-1', 1);
    req.onupgradeneeded = () => {
      const d = req.result;
      d.createObjectStore('cards', { keyPath: 'id' });
      d.createObjectStore('index', { keyPath: 'id' });
      d.createObjectStore('rulings');
      d.createObjectStore('meta', { keyPath: 'k' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  const write = async (storeName, values, keys) => {
    const tx = db.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    values.forEach((value, i) => {
      if (keys) store.put(value, keys[i]);
      else store.put(value);
    });
    await new Promise((resolve, reject) => {
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
  };
  await write('cards', cards.map((c) => normalizeCard(c)));
  await write('index', cards.map((c) => {
    const n = normalizeCard(c);
    return {
      id: n.id, name: n.name, nameNorm: normalizeText(n.name),
      deName: germanNameOf(n), deNameNorm: normalizeText(germanNameOf(n)),
      textNorm: normalizeText(n.faces.map((f) => f.text || '').join(' ')),
      type: n.faces[0] ? n.faces[0].type : '',
    };
  }));
  await write('rulings', [{ id: 'gen-0', date: '2024-01-01', source: 'official', text: 'First.' }], ['gen-0\u00002024-01-01\u00000000000001']);
  await write('meta', [
    { k: 'version', v: '2' }, { k: 'cards', v: String(cards.length) },
    { k: 'rulings', v: '1' }, { k: 'updated', v: '2026-01-15' }, { k: 'source', v: 'scryfall' },
  ]);
  db.close();
  const pointerDb = await new Promise((resolve, reject) => {
    const req = fake.open('fortyfall-cards-pointer', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('pointer', { keyPath: 'key' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  {
    const tx = pointerDb.transaction('pointer', 'readwrite');
    tx.objectStore('pointer').put({ key: 'current', name: 'fortyfall-cards-1', generation: 1 });
    await new Promise((resolve, reject) => {
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
  }
  pointerDb.close();
}

test('mobile search matches the server store on 200 generated cards', async (t) => {
  const cards = generatedCards(200);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fortyfall-mobile-equiv-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const writer = serverStore.createWriter(path.join(dir, 'cards.db'));
  for (const card of cards) writer.addCard(card);
  writer.addRuling({ id: 'gen-0', date: '2024-01-01', source: 'official', text: 'First.' });
  writer.finish({ updated: '2026-01-15', source: 'scryfall' });
  const server = serverStore.openStore(path.join(dir, 'cards.db'));
  t.after(() => server.close());

  const fake = createFakeIndexedDB();
  await seedMobileStore(fake, cards);
  const restore = installGlobals(fake, makeFetchStub());
  t.after(restore);
  const mobile = await openStore();
  assert.ok(mobile);
  t.after(() => mobile.close());

  assert.deepEqual(mobile.info(), server.info());
  assert.deepEqual(mobile.planes(), server.planes());
  assert.deepEqual(await mobile.card('gen-0'), server.card('gen-0'));
  assert.deepEqual(await mobile.rulings('gen-0'), server.rulings('gen-0'));

  const queries = [
    'alpha', 'Alpha Cat', 'bear', 'dragon', 'grizzly bear', 'glück', 'Glueck', 'gluck',
    'ödipus', 'Odipus', 'lim-dul', 'LIM-DÛL', 'urza', 'urza’s tower', 'nec', 'phoenix 12',
    'x', '', '  ', 'zzz', 'cat 1', 'omega', 'tower', 'draw', 'mountains', 'roars',
    'glück 11', 'ödi', 'bear 3',
  ];
  for (const query of queries) {
    assert.deepEqual(await mobile.search(query), server.search(query), `query: ${JSON.stringify(query)}`);
    assert.deepEqual(await mobile.search(query, { limit: 3 }), server.search(query, { limit: 3 }), `limit 3 query: ${JSON.stringify(query)}`);
    assert.deepEqual(await mobile.search(query, { limit: 0 }), server.search(query, { limit: 0 }), `limit 0 query: ${JSON.stringify(query)}`);
  }
});
