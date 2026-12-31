// The card part of the phone host (mobile/host/cards/index.js) in the game
// host of the app: the console and player events of the server, the reads
// as socket events instead of HTTP routes, and the picture rules. No
// browser and no network: a fake IndexedDB and stub fetches and workers.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { createFakeIndexedDB } = require('./fixtures/fake-indexeddb');
const { normalizeCard, normalizeText, germanNameOf } = require('../server/extras/cards/text');
const { createHub } = require('../mobile/host/hub');
const { createHostApp } = require('../mobile/host/app');
const { makeCards } = require('../mobile/host/cards/index');
const { makeFetchImage } = require('../mobile/host/cards/images');
const { openStore } = require('../mobile/host/cards/store');
const host = require('../server/core/host');
const core = require('../server/core/state');
const { sockets: playerSockets } = require('../server/core/clients');
const limits = require('../server/core/limits');
const avatars = require('../public/avatars');

const ROOT = path.join(__dirname, '..');
const VERSION = '9.9.9-test';
const PIN = '1234';
const MODE_FILES = fs.readdirSync(path.join(ROOT, 'gamemodes')).filter((f) => f.endsWith('.json')).map((file) => ({
  file,
  read: () => fs.readFileSync(path.join(ROOT, 'gamemodes', file), 'utf8'),
}));

const CAT = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const TWIN = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const PLANE = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const PHENOM = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const EVIL = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
const UNKNOWN = '99999999-9999-4999-8999-999999999999';
const PIC_CAT = 'https://cards.scryfall.io/cat.jpg';
const PIC_FRONT = 'https://cards.scryfall.io/front.jpg';
const PIC_BACK = 'https://cards.scryfall.io/back.jpg';

const WORDS = [
  { id: 'flying', name: 'Flying', de: 'Fliegen' },
  { id: 'create', name: 'Create', common: true },
  { id: 'destroy', name: 'Destroy' },
];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor(fn, ms = 8000) {
  const end = Date.now() + ms;
  for (;;) {
    let value = null;
    try { value = await fn(); } catch { /* keep waiting */ }
    if (value) return value;
    if (Date.now() > end) throw new Error('waitFor timed out');
    await sleep(10);
  }
}

function resetShared() {
  delete host.features.cards;
  delete host.features.cast;
  host.planes = () => [];
  playerSockets.clear();
  core.store.state = null;
  core.store.pendingRestore = null;
}

function memoryStorage(text = null) {
  const storage = {
    writes: [],
    current: text,
    read: async () => storage.current,
    write: async (t) => { storage.writes.push(t); storage.current = t; },
  };
  return storage;
}

function rawCards() {
  return [
    {
      id: CAT, sid: 'sid-cat', name: 'Alpha Cat', layout: 'normal', setType: 'core', keywords: ['Flying'],
      faces: [{
        name: 'Alpha Cat', mana: '{1}{W}', type: 'Creature - Cat', text: 'Flying. Create a token.',
        power: '2', toughness: '2', loyalty: '', defense: '', artist: 'Ann', image: PIC_CAT,
      }],
    },
    {
      id: TWIN, sid: 'sid-twin', name: 'Beta // Gamma', layout: 'transform', setType: 'core', keywords: [],
      faces: [
        { name: 'Beta', mana: '{R}', type: 'Creature - Dog', text: 'Destroy target.', power: '3', toughness: '1', loyalty: '', defense: '', artist: 'Bob', image: PIC_FRONT },
        { name: 'Gamma', mana: '', type: 'Creature - Bird', text: 'Flying back.', power: '1', toughness: '4', loyalty: '', defense: '', artist: 'Bob', image: PIC_BACK },
      ],
    },
    {
      id: PLANE, sid: 'sid-plane', name: 'Alpha Plane', layout: 'planar', setType: 'core', keywords: [],
      faces: [{ name: 'Alpha Plane', mana: '', type: 'Plane - Alpha', text: '', power: '', toughness: '', loyalty: '', defense: '', artist: '', image: '' }],
    },
    {
      id: PHENOM, sid: 'sid-phenomenon', name: 'Beta Phenomenon', layout: 'planar', setType: 'core', keywords: [],
      faces: [{ name: 'Beta Phenomenon', mana: '', type: 'Phenomenon - Beta', text: '', power: '', toughness: '', loyalty: '', defense: '', artist: '', image: '' }],
    },
    {
      id: EVIL, sid: 'sid-evil', name: 'Evil Cat', layout: 'normal', setType: 'core', keywords: [],
      faces: [{ name: 'Evil Cat', mana: '', type: 'Creature - Cat', text: 'Evil.', power: '9', toughness: '9', loyalty: '', defense: '', artist: '', image: 'https://evil.example/x.jpg' }],
    },
  ];
}

function openFakeDb(fake, name, onUpgrade) {
  return new Promise((resolve, reject) => {
    const req = fake.open(name, 1);
    if (onUpgrade) req.onupgradeneeded = () => onUpgrade(req.result);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function writeRows(db, storeName, rows, keys) {
  const tx = db.transaction(storeName, 'readwrite');
  const store = tx.objectStore(storeName);
  rows.forEach((row, i) => (keys ? store.put(row, keys[i]) : store.put(row)));
  await new Promise((resolve, reject) => {
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
}

// A store as the worker writes it: database fortyfall-cards-1 plus the pointer.
async function seedStore(fake, { source = 'scryfall' } = {}) {
  const cards = rawCards().map(normalizeCard);
  const db = await openFakeDb(fake, 'fortyfall-cards-1', (d) => {
    d.createObjectStore('cards', { keyPath: 'id' });
    d.createObjectStore('index', { keyPath: 'id' });
    d.createObjectStore('rulings');
    d.createObjectStore('meta', { keyPath: 'k' });
  });
  await writeRows(db, 'cards', cards);
  await writeRows(db, 'index', cards.map((c) => ({
    id: c.id,
    name: c.name,
    nameNorm: normalizeText(c.name),
    deName: germanNameOf(c),
    deNameNorm: normalizeText(germanNameOf(c)),
    textNorm: normalizeText(c.faces.map((f) => f.text || '').join(' ')),
    type: c.faces[0] ? c.faces[0].type : '',
  })));
  await writeRows(db, 'rulings', [{ id: CAT, date: '2024-01-01', source: 'official', text: 'First ruling.' }], [`${CAT}\u00002024-01-01\u00000000000001`]);
  await writeRows(db, 'meta', [
    { k: 'version', v: '2' }, { k: 'cards', v: String(cards.length) },
    { k: 'rulings', v: '1' }, { k: 'updated', v: '2026-01-01' }, { k: 'source', v: source },
  ]);
  db.close();
  const pointerDb = await openFakeDb(fake, 'fortyfall-cards-pointer', (d) => d.createObjectStore('pointer', { keyPath: 'key' }));
  await writeRows(pointerDb, 'pointer', [{ key: 'current', name: 'fortyfall-cards-1', generation: 1 }]);
  pointerDb.close();
}

async function readPointerRows(fake) {
  const db = await openFakeDb(fake, 'fortyfall-cards-pointer', (d) => {
    if (!d.objectStoreNames.contains('pointer')) d.createObjectStore('pointer', { keyPath: 'key' });
  });
  try {
    const tx = db.transaction('pointer', 'readonly');
    const rows = await new Promise((resolve, reject) => {
      const req = tx.objectStore('pointer').getAll();
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return rows || [];
  } finally {
    db.close();
  }
}

// The database an unfinished download left, and its pending pointer record.
async function addPending(fake, name = 'fortyfall-cards-2', generation = 2) {
  const db = await openFakeDb(fake, name);
  db.close();
  const pointerDb = await openFakeDb(fake, 'fortyfall-cards-pointer', (d) => {
    if (!d.objectStoreNames.contains('pointer')) d.createObjectStore('pointer', { keyPath: 'key' });
  });
  await writeRows(pointerDb, 'pointer', [{ key: 'pending', name, generation }]);
  pointerDb.close();
}

function stubWorkers() {
  const workers = [];
  class StubWorker {
    constructor(payload) {
      this.payload = payload;
      this.messages = [];
      this.listeners = new Map();
      this.terminated = false;
      workers.push(this);
    }

    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, []);
      this.listeners.get(type).push(fn);
    }

    emit(type, data) {
      for (const fn of this.listeners.get(type) || []) fn(type === 'message' ? { data } : data);
    }

    postMessage(msg) { this.messages.push(msg); }

    terminate() { this.terminated = true; return Promise.resolve(); }
  }
  return { workers, makeWorker: (payload) => new StubWorker(payload) };
}

function jpegBytes(size = 64, fill = 0x41) {
  const bytes = new Uint8Array(size).fill(fill);
  if (size > 0) bytes[0] = 0xff;
  if (size > 1) bytes[1] = 0xd8;
  if (size > 2) bytes[2] = 0xff;
  return bytes;
}

function plainResponse({ bytes = jpegBytes(), type = 'image/jpeg', status = 200, url = '', location = null } = {}) {
  const headers = new Map();
  if (type != null) headers.set('content-type', type);
  if (location != null) headers.set('location', location);
  return {
    ok: status >= 200 && status < 300,
    status,
    url,
    headers: {
      get(name) {
        const value = headers.get(String(name).toLowerCase());
        return value === undefined ? null : value;
      },
    },
    arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
  };
}

async function startHost(t, opts = {}) {
  resetShared();
  const fake = opts.fake || createFakeIndexedDB();
  const previousIdb = globalThis.indexedDB;
  globalThis.indexedDB = fake;
  if (opts.seed !== false) await seedStore(fake, { source: opts.source || 'scryfall' });

  const wire = { sent: new Map(), closed: [], errors: [] };
  const hub = createHub({
    send(id, text) {
      if (!wire.sent.has(id)) wire.sent.set(id, []);
      wire.sent.get(id).push(JSON.parse(text));
    },
    close(id) { wire.closed.push(id); },
    onError: (event, error) => wire.errors.push({ event, error }),
  });

  const stub = stubWorkers();
  let cardsFactory;
  if (opts.cardsFactory) cardsFactory = opts.cardsFactory;
  else if (opts.cards === false) cardsFactory = undefined;
  else {
    cardsFactory = ({ io, broadcast }) => makeCards({
      io,
      broadcast,
      makeWorker: opts.makeWorker || stub.makeWorker,
      openStore,
      fetchImage: makeFetchImage(opts.fetch),
      words: WORDS,
    });
  }

  const storage = memoryStorage();
  const app = createHostApp({
    hub, storage, version: VERSION, modes: MODE_FILES,
    joinUrl: () => '', qrSvg: async () => '', saveDelay: 100, cards: cardsFactory,
  });
  await app.start();

  const h = { app, hub, wire, storage, fake, stub };
  t.after(async () => {
    try { await app.close(); } catch { /* test cleanup */ }
    if (previousIdb === undefined) delete globalThis.indexedDB;
    else globalThis.indexedDB = previousIdb;
    resetShared();
  });

  if (opts.seed !== false && cardsFactory) {
    await waitFor(() => host.features.cards === true);
  } else if (cardsFactory) {
    await sleep(80);
  }
  return h;
}

let clientSeq = 0;
function connect(h, id, { local = false } = {}) {
  clientSeq += 1;
  const socketId = id || `c${clientSeq}`;
  h.hub.open(socketId, { local });
  const received = h.wire.sent.get(socketId) || [];
  const client = { id: socketId, received, n: 0, times: [] };
  client.ask = async (event, data) => {
    // The hub allows 20 events a second per connection; pace long tests.
    const now = Date.now();
    client.times = client.times.filter((at) => now - at < 1000);
    if (client.times.length >= 19) {
      await sleep(1050);
      client.times = [];
    }
    client.times.push(Date.now());
    client.n += 1;
    const ackId = client.n;
    h.hub.message(socketId, JSON.stringify(['e', event, data === undefined ? null : data, ackId]));
    const answer = await waitFor(() => received.find((m) => m[0] === 'a' && m[1] === ackId), 5000);
    return answer[2];
  };
  client.send = (event, data) => h.hub.message(socketId, JSON.stringify(['e', event, data === undefined ? null : data, null]));
  client.events = (name) => received.filter((m) => m[0] === 'e' && m[1] === name).map((m) => m[2]);
  return client;
}

const lastState = (client) => client.received.filter((m) => m[0] === 'e' && m[1] === 'state').at(-1)[2];

async function adminLocal(h, id) {
  const client = connect(h, id, { local: true });
  assert.deepEqual(await client.ask('admin:auth', { pin: PIN }), { ok: true });
  return client;
}

async function joinPlayer(h, client, i) {
  const r = await client.ask('player:join', { name: `Player ${i + 1}`, color: limits.COLORS[i], avatar: avatars.ids[i] });
  assert.equal(r.ok, true, JSON.stringify(r));
  return { client, id: r.id, token: r.token };
}

function fakeSocket(id, isAdmin = false) {
  return {
    id,
    data: { isAdmin },
    handlers: {},
    emitted: [],
    on(event, fn) { this.handlers[event] = fn; },
    emit(event, data) { this.emitted.push([event, data]); },
  };
}

const callHandler = (socket, event, data) => new Promise((resolve) => socket.handlers[event](data, resolve));

// ---------- console and player events

test('events: only the console may use the console events, players show as themselves', async (t) => {
  const h = await startHost(t);
  const admin = await adminLocal(h, 'admin1');
  const guest = connect(h, 'guest1');
  const p1client = connect(h, 'player1');
  const p1 = await joinPlayer(h, p1client, 0);
  const p2client = connect(h, 'player2');
  const p2 = await joinPlayer(h, p2client, 1);

  // Without the right: the console events refuse, player events cannot find a player.
  for (const event of ['admin:cardsStatus', 'admin:cardsStart', 'admin:cardsCancel', 'admin:cardsRemove']) {
    assert.deepEqual(await guest.ask(event, {}), { error: 'err.noAdmin' }, event);
    assert.deepEqual(await p1client.ask(event, {}), { error: 'err.noAdmin' }, event);
  }
  assert.deepEqual(await guest.ask('admin:cardShow', { kind: 'word', id: 'flying' }), { error: 'err.noAdmin' });
  assert.deepEqual(await guest.ask('admin:cardHide', {}), { error: 'err.noAdmin' });
  assert.deepEqual(await p1client.ask('admin:cardShow', { kind: 'word', id: 'flying' }), { error: 'err.noAdmin' });
  assert.deepEqual(await guest.ask('player:cardShow', { kind: 'word', id: 'flying' }), { error: 'err.notPossible' });
  assert.deepEqual(await guest.ask('player:cardHide', {}), { error: 'err.notPossible' });

  // The console: status, start (only with a known source), cancel.
  const ready = await admin.ask('admin:cardsStatus', {});
  assert.equal(ready.ok, true);
  assert.deepEqual(ready.status, { state: 'ready', percent: 0, cards: 5, updated: '2026-01-01', error: '', source: 'scryfall' });
  assert.deepEqual(await admin.ask('admin:cardsStart', { source: 'bogus' }), { error: 'err.notPossible' });
  assert.deepEqual(await admin.ask('admin:cardsStart', 'mtgjson'), { error: 'err.notPossible' });
  const started = await admin.ask('admin:cardsStart', {});
  assert.equal(started.ok, true);
  assert.equal(started.status.state, 'loading');
  assert.equal(started.status.source, 'scryfall');
  const again = await admin.ask('admin:cardsStart', { source: 'mtgjson' });
  assert.equal(again.ok, true);
  assert.equal(again.status.state, 'loading');

  // The status goes only to consoles.
  await waitFor(() => admin.events('cards:status').length > 0);
  await sleep(150);
  assert.deepEqual(guest.events('cards:status'), []);
  assert.deepEqual(p1client.events('cards:status'), []);

  const cancelled = await admin.ask('admin:cardsCancel', {});
  assert.equal(cancelled.ok, true);
  assert.deepEqual(cancelled.status, { state: 'ready', percent: 0, cards: 5, updated: '2026-01-01', error: '', source: 'scryfall' });

  // Showing needs a dashboard.
  assert.deepEqual(await p1client.ask('player:cardShow', { kind: 'word', id: 'flying' }), { error: 'cards.noDash' });
  const dash = connect(h, 'dash1');
  dash.send('display:hello');
  await waitFor(() => lastState(admin).displays >= 1);

  assert.deepEqual(await p1client.ask('player:cardShow', { kind: 'word', id: 'flying' }), { ok: true });
  let cast = lastState(admin).features.cast;
  assert.equal(cast.kind, 'word');
  assert.equal(cast.id, 'flying');
  assert.equal(cast.name, 'Flying');
  assert.equal(cast.by, 'Player 1');
  assert.equal(cast.byId, p1.id);
  assert.deepEqual(await p2client.ask('player:cardHide', {}), { error: 'err.notPossible' }, 'another player cannot hide');

  assert.deepEqual(await admin.ask('admin:cardShow', { kind: 'word', id: 'flying' }), { ok: true });
  cast = lastState(admin).features.cast;
  assert.equal(cast.by, '');
  assert.equal(cast.byId, null);
  assert.deepEqual(await p1client.ask('player:cardHide', {}), { error: 'err.notPossible' }, "the player's showing was replaced");
  assert.deepEqual(await admin.ask('admin:cardHide', {}), { ok: true });
  assert.equal(lastState(admin).features.cast, null);

  await sleep(3100); // the showing rate limit is per person and lasts 3 seconds
  assert.deepEqual(await admin.ask('admin:cardShow', { kind: 'card', id: CAT }), { ok: true });
  cast = lastState(admin).features.cast;
  assert.equal(cast.kind, 'card');
  assert.equal(cast.name, 'Alpha Cat');
  assert.deepEqual(await p2client.ask('player:cardHide', {}), { error: 'err.notPossible' });
  assert.deepEqual(await admin.ask('admin:cardHide', {}), { ok: true });
  assert.equal(lastState(admin).features.cast, null);
  assert.equal(p2.id === p1.id, false);
});

test('events: remove ends the showing and the cards, and is refused without the console', async (t) => {
  const h = await startHost(t);
  const admin = await adminLocal(h, 'admin2');
  const guest = connect(h, 'guest2');
  assert.deepEqual(await guest.ask('admin:cardsRemove', {}), { error: 'err.noAdmin' });

  const dash = connect(h, 'dash2');
  dash.send('display:hello');
  await waitFor(() => lastState(admin).displays >= 1);
  assert.deepEqual(await admin.ask('admin:cardShow', { kind: 'word', id: 'flying' }), { ok: true });
  assert.ok(lastState(admin).features.cast);

  const removed = await admin.ask('admin:cardsRemove', {});
  assert.equal(removed.ok, true);
  assert.equal(removed.status.state, 'none');
  assert.equal(removed.status.cards, 0);
  await waitFor(() => lastState(admin).features.cards === false);
  assert.equal(lastState(admin).features.cast, null);
  await waitFor(() => ![...h.fake._dbs.keys()].includes('fortyfall-cards-1'));
  assert.deepEqual(await guest.ask('cards:search', { q: 'alpha cat' }), { error: 'cards.none' });
});

// ---------- reads without a store

test('reads without a store answer cards.none, and a bad search text cards.badQuery', async (t) => {
  const h = await startHost(t, { seed: false });
  const guest = connect(h, 'guest3');
  assert.equal(lastState(guest).features.cards, false);
  assert.deepEqual(await guest.ask('cards:search', { q: 'alpha cat' }), { error: 'cards.none' });
  assert.deepEqual(await guest.ask('cards:search', {}), { error: 'cards.badQuery' });
  assert.deepEqual(await guest.ask('cards:search', { q: 42 }), { error: 'cards.badQuery' });
  assert.deepEqual(await guest.ask('cards:card', { id: CAT }), { error: 'cards.none' });
  assert.deepEqual(await guest.ask('cards:card', { id: 'nope' }), { error: 'cards.notFound' });
  assert.deepEqual(await guest.ask('cards:image', { id: CAT, face: 0 }), { error: 'cards.none' });
  assert.deepEqual(await guest.ask('cards:image', { id: CAT, face: '2' }), { error: 'cards.notFound' });
});

// ---------- reads with a store

test('reads with a store: search, card without picture addresses, and the picture', async (t) => {
  const fetched = [];
  const backBytes = jpegBytes(80, 0x42);
  const fetch = async (url) => {
    fetched.push(String(url));
    return new Response(String(url).includes('back') ? backBytes : jpegBytes(64), {
      headers: { 'content-type': 'image/jpeg' },
    });
  };
  const h = await startHost(t, { fetch });
  const guest = connect(h, 'guest4'); // no login and no seat: the reads are for everybody

  const found = await guest.ask('cards:search', { q: 'alpha cat' });
  assert.deepEqual(found.cards, [{ id: CAT, name: 'Alpha Cat', type: 'Creature - Cat' }]);
  assert.deepEqual(found.words, []);
  const byWord = await guest.ask('cards:search', { q: 'flying' });
  assert.ok(byWord.cards.some((c) => c.id === CAT));
  assert.deepEqual(byWord.words, ['flying']);
  assert.deepEqual((await guest.ask('cards:search', { q: 'Fliegen' })).words, ['flying']);
  assert.deepEqual((await guest.ask('cards:search', { q: 'create' })).words, [], 'common words stay out until the setting allows them');
  assert.deepEqual(await guest.ask('cards:search', { q: ['alpha'] }), { error: 'cards.badQuery' });

  const detail = await guest.ask('cards:card', { id: CAT });
  assert.equal(detail.card.name, 'Alpha Cat');
  assert.equal(detail.card.faces[0].image, true);
  assert.equal(detail.source, 'scryfall');
  assert.deepEqual(detail.rulings, [{ id: CAT, date: '2024-01-01', source: 'official', text: 'First ruling.' }]);
  assert.deepEqual(detail.words, ['flying']);
  assert.ok(!JSON.stringify(detail).includes('cards.scryfall.io'), 'the picture address stays on the host');
  assert.ok(!JSON.stringify(detail).includes('cat.jpg'));

  const twin = await guest.ask('cards:card', { id: TWIN });
  assert.deepEqual(twin.card.faces.map((f) => f.image), [true, true]);

  assert.deepEqual(await guest.ask('cards:card', { id: UNKNOWN }), { error: 'cards.notFound' });
  assert.deepEqual(await guest.ask('cards:card', { id: CAT.toUpperCase() }), { error: 'cards.notFound' });

  const picture = await guest.ask('cards:image', { id: CAT, face: 0 });
  assert.equal(picture.src, `data:image/jpeg;base64,${Buffer.from(jpegBytes(64)).toString('base64')}`);
  assert.deepEqual(fetched, [PIC_CAT]);
  const back = await guest.ask('cards:image', { id: TWIN, face: '1' });
  assert.deepEqual(Buffer.from(back.src.split(',')[1], 'base64'), Buffer.from(backBytes));
  assert.deepEqual(fetched, [PIC_CAT, PIC_BACK]);

  const before = fetched.length;
  assert.deepEqual(await guest.ask('cards:image', { id: CAT, face: 2 }), { error: 'cards.notFound' });
  assert.deepEqual(await guest.ask('cards:image', { id: 'nope', face: 0 }), { error: 'cards.notFound' });
  assert.deepEqual(await guest.ask('cards:image', { id: PLANE, face: 0 }), { error: 'cards.notFound' }, 'a face without a picture');
  assert.equal(fetched.length, before);
  // A picture address on another host is never fetched.
  assert.deepEqual(await guest.ask('cards:image', { id: EVIL, face: 0 }), { error: 'cards.failed' });
  assert.equal(fetched.length, before);
});

test('reads: mtgjson cards have no pictures and never ask the internet', async (t) => {
  const fetched = [];
  const h = await startHost(t, {
    source: 'mtgjson',
    fetch: async (url) => { fetched.push(String(url)); return plainResponse(); },
  });
  const guest = connect(h, 'guest5');
  const detail = await guest.ask('cards:card', { id: CAT });
  assert.equal(detail.source, 'mtgjson');
  assert.equal(detail.card.faces[0].image, true, 'the store holds an address, but it is not used');
  assert.deepEqual(await guest.ask('cards:image', { id: CAT, face: 0 }), { error: 'cards.notFound' });
  assert.deepEqual(fetched, []);
  assert.equal((await guest.ask('cards:search', { q: 'alpha cat' })).cards.length, 1);
});

test('search limit: 20 a second per socket, then cards.tooFast, for the next socket not', async (t) => {
  resetShared();
  const fake = createFakeIndexedDB();
  globalThis.indexedDB = fake;
  t.after(() => { delete globalThis.indexedDB; resetShared(); });
  await seedStore(fake);
  core.store.state = core.freshState();
  const stub = stubWorkers();
  const part = makeCards({
    io: { sockets: new Map() }, broadcast: () => {}, makeWorker: stub.makeWorker,
    openStore, words: WORDS,
  });
  t.after(() => part.close());
  await waitFor(() => host.features.cards === true);

  const first = fakeSocket('limit1');
  const second = fakeSocket('limit2');
  part.onConnection(first);
  part.onConnection(second);

  const realNow = Date.now;
  let fakeNow = realNow();
  Date.now = () => fakeNow;
  try {
    for (let i = 0; i < 20; i += 1) {
      const answer = await callHandler(first, 'cards:search', { q: 'alpha cat' });
      assert.equal(answer.cards.length, 1, `search ${i + 1}`);
    }
    assert.deepEqual(await callHandler(first, 'cards:search', { q: 'alpha cat' }), { error: 'cards.tooFast' });
    const other = await callHandler(second, 'cards:search', { q: 'alpha cat' });
    assert.equal(other.cards.length, 1, 'the limit is per socket');
    fakeNow += 1001;
    assert.equal((await callHandler(first, 'cards:search', { q: 'alpha cat' })).cards.length, 1, 'the next second works again');
  } finally {
    Date.now = realNow;
  }
});

// ---------- the picture rules of fetchImage

test('pictures: wrong host, redirect, wrong type and too large are refused, the rest is unchanged', async () => {
  let behavior = async () => plainResponse();
  const calls = [];
  const fetch = async (url, opts) => { calls.push({ url: String(url), opts }); return behavior(String(url), opts); };
  const fetchImage = makeFetchImage(fetch);
  const good = 'https://cards.scryfall.io/a.jpg';

  // Wrong host or scheme: the fetch is not even called.
  for (const url of [
    'http://cards.scryfall.io/a.jpg',
    'https://evil.example/a.jpg',
    'https://cards.scryfall.io.evil.example/a.jpg',
    'https://cards.scryfall.io@evil.example/a.jpg',
    'https://user:pass@cards.scryfall.io/a.jpg',
    'ftp://cards.scryfall.io/a.jpg',
    'not a url',
  ]) {
    assert.equal(await fetchImage(url), null, url);
  }
  assert.deepEqual(calls, []);

  // A redirect to another host, and a final address on another host.
  behavior = async () => plainResponse({ status: 302, type: null, location: 'https://evil.example/b.jpg' });
  assert.equal(await fetchImage(good), null);
  behavior = async () => plainResponse({ url: 'https://evil.example/a.jpg' });
  assert.equal(await fetchImage('https://cards.scryfall.io/final.jpg'), null);

  // Any redirect fails, also on the same host: it is not followed.
  const wanted = jpegBytes(70, 0x55);
  behavior = async (url) => (url.includes('redir-a')
    ? plainResponse({ status: 302, type: null, location: '/b.jpg' })
    : plainResponse({ bytes: wanted, type: 'image/webp' }));
  assert.equal(await fetchImage('https://cards.scryfall.io/redir-a.jpg'), null);
  assert.equal(calls.filter((c) => c.url.endsWith('/b.jpg')).length, 0);
  behavior = async () => plainResponse({ bytes: wanted, type: 'image/webp' });
  assert.deepEqual(await fetchImage('https://cards.scryfall.io/direct.webp'), wanted, 'the bytes pass unchanged');

  // Wrong type, missing type and a failed answer.
  behavior = async () => plainResponse({ type: 'text/html' });
  assert.equal(await fetchImage('https://cards.scryfall.io/html.jpg'), null);
  behavior = async () => plainResponse({ type: null });
  assert.equal(await fetchImage('https://cards.scryfall.io/notype.jpg'), null);
  behavior = async () => plainResponse({ status: 404, type: 'image/jpeg' });
  assert.equal(await fetchImage('https://cards.scryfall.io/missing.jpg'), null);

  // Over 2 MB is refused, exactly 2 MB passes.
  behavior = async () => plainResponse({ bytes: jpegBytes(2 * 1024 * 1024 + 1) });
  assert.equal(await fetchImage('https://cards.scryfall.io/big.jpg'), null);
  behavior = async () => plainResponse({ bytes: jpegBytes(2 * 1024 * 1024) });
  assert.equal((await fetchImage('https://cards.scryfall.io/exact.jpg')).byteLength, 2 * 1024 * 1024);

  assert.ok(calls.every((c) => c.opts && c.opts.signal), 'every request carries the time limit signal');
  assert.ok(calls.every((c) => c.opts && c.opts.redirect === 'error'), 'every request refuses redirects');
});

test('pictures: equal requests share one download, at most four run, the last 40 stay', async () => {
  let gate = null;
  let release = null;
  const state = { calls: [], active: 0, maxActive: 0 };
  const fetch = async (url) => {
    state.calls.push(String(url));
    state.active += 1;
    state.maxActive = Math.max(state.maxActive, state.active);
    if (gate) await gate;
    state.active -= 1;
    return plainResponse({ bytes: jpegBytes(40) });
  };
  const fetchImage = makeFetchImage(fetch);
  const url = (n) => `https://cards.scryfall.io/p${n}.jpg`;

  // Shared while running.
  gate = new Promise((resolve) => { release = resolve; });
  const p1 = fetchImage(url('shared'));
  const p2 = fetchImage(url('shared'));
  await sleep(50);
  assert.equal(state.calls.filter((u) => u === url('shared')).length, 1);
  release();
  gate = null;
  assert.deepEqual(await p1, jpegBytes(40));
  assert.deepEqual(await p2, jpegBytes(40));

  // At most four at once.
  gate = new Promise((resolve) => { release = resolve; });
  const many = Array.from({ length: 6 }, (_, i) => fetchImage(url(`gate${i}`)));
  await sleep(50);
  assert.equal(state.active, 4);
  assert.equal(state.maxActive, 4);
  release();
  gate = null;
  assert.ok((await Promise.all(many)).every(Boolean));

  // The last 40 pictures stay in memory.
  const before = state.calls.length;
  for (let i = 0; i < 41; i += 1) await fetchImage(url(`keep${i}`));
  assert.equal(state.calls.length, before + 41);
  await fetchImage(url('keep40'));
  assert.equal(state.calls.length, before + 41, 'the newest is still cached');
  await fetchImage(url('keep0'));
  assert.equal(state.calls.length, before + 42, 'the oldest was let go');
});

// ---------- planes

test('planes() answers a list at once: planes and phenomena, nothing else', async (t) => {
  await startHost(t);
  const planes = host.planes();
  assert.ok(Array.isArray(planes), 'a list, not a promise');
  assert.deepEqual(planes, [
    { id: PLANE, name: 'Alpha Plane', kind: 'plane' },
    { id: PHENOM, name: 'Beta Phenomenon', kind: 'phenomenon' },
  ]);
});

// ---------- a failing card part must not stop the game

test('a card part that throws leaves the game running', async (t) => {
  const h = await startHost(t, {
    seed: false,
    cardsFactory: () => { throw new Error('cards boom'); },
  });
  const admin = await adminLocal(h, 'admin3');
  const player = await joinPlayer(h, connect(h, 'player3'), 0);
  assert.deepEqual(await admin.ask('admin:start'), { ok: true });
  assert.equal(lastState(admin).phase, 'running');
  assert.deepEqual(await player.client.ask('player:life', { delta: -5 }), { ok: true });
  assert.equal(lastState(admin).players.find((p) => p.id === player.id).life, 35);
  assert.notEqual(lastState(admin).features.cards, true);
});

test('a card part that throws on a connection leaves the game running', async (t) => {
  const h = await startHost(t, {
    seed: false,
    cardsFactory: () => ({
      onConnection() { throw new Error('cards boom'); },
      close() { throw new Error('cards boom'); },
    }),
  });
  const admin = await adminLocal(h, 'admin4');
  const player = await joinPlayer(h, connect(h, 'player4'), 0);
  assert.deepEqual(await admin.ask('admin:start'), { ok: true });
  assert.equal(lastState(admin).phase, 'running');
  assert.deepEqual(await player.client.ask('player:life', { delta: -5 }), { ok: true });
});

// ---------- leftover downloads

test('a leftover download is deleted at the next start, the store in use is not', async (t) => {
  const fake = createFakeIndexedDB();
  await seedStore(fake);
  await addPending(fake);
  const h = await startHost(t, { fake, seed: false });
  await waitFor(() => !fake._dbs.has('fortyfall-cards-2'));
  assert.ok(fake._dbs.has('fortyfall-cards-1'), 'the database in use stays');
  const rows = await readPointerRows(fake);
  assert.ok(!rows.some((r) => r.key === 'pending'));
  assert.ok(rows.some((r) => r.key === 'current' && r.name === 'fortyfall-cards-1'));
  const guest = connect(h, 'guest7');
  assert.equal((await guest.ask('cards:search', { q: 'alpha cat' })).cards.length, 1);
  // The seeded store was ready for this host although it started without seeding.
  await waitFor(() => host.features.cards === true);
});

test('a pending record that names the database in use deletes nothing', async (t) => {
  const fake = createFakeIndexedDB();
  await seedStore(fake);
  await addPending(fake, 'fortyfall-cards-1', 1);
  await startHost(t, { fake, seed: false });
  await sleep(300);
  assert.ok(fake._dbs.has('fortyfall-cards-1'));
  await waitFor(() => host.features.cards === true);
});

test('a leftover download is deleted after a cancel, not only at the next download', async (t) => {
  const h = await startHost(t);
  const admin = await adminLocal(h, 'admin5');
  const started = await admin.ask('admin:cardsStart', {});
  assert.equal(started.status.state, 'loading');
  // As the worker would have left it: a new database and the pending record.
  await addPending(h.fake);
  assert.ok(h.fake._dbs.has('fortyfall-cards-2'));
  const cancelled = await admin.ask('admin:cardsCancel', {});
  assert.equal(cancelled.ok, true);
  await waitFor(() => !h.fake._dbs.has('fortyfall-cards-2'));
  assert.ok(h.fake._dbs.has('fortyfall-cards-1'), 'the store in use stays');
  const rows = await readPointerRows(h.fake);
  assert.ok(!rows.some((r) => r.key === 'pending'));
  const guest = connect(h, 'guest8');
  assert.equal((await guest.ask('cards:search', { q: 'alpha cat' })).cards.length, 1);
});
