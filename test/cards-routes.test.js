// Card search routes and the picture cache: stand-in store, stand-in fetch, no internet.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const express = require('express');
const { register } = require('../server/extras/cards/routes');
const { makeImages } = require('../server/extras/cards/images');

const ID = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const ID2 = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
const FRONT = 'https://cards.scryfall.io/front.jpg';
const BACK = 'https://cards.scryfall.io/back.jpg';

const delay = (ms) => new Promise((r) => setTimeout(r, ms));

function uuidFor(n) {
  return `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
}

function jpegBytes(size = 64) {
  const buf = Buffer.alloc(size, 0x41);
  if (size > 0) buf[0] = 0xff;
  if (size > 1) buf[1] = 0xd8;
  if (size > 2) buf[2] = 0xff;
  if (size > 3) buf[3] = 0xe0;
  return buf;
}

function jpegResponse(bytes = jpegBytes(), headers = { 'content-type': 'image/jpeg' }, status = 200) {
  return new Response(bytes, { status, headers });
}

function sampleCard() {
  return {
    id: ID, sid: 'sid-1', name: 'Test Card', layout: 'normal', setType: 'expansion', keywords: ['Flying'],
    faces: [
      { name: 'Front', mana: '{1}{U}', type: 'Creature', text: '', power: '1', toughness: '2', loyalty: '', defense: '', artist: 'A', image: FRONT },
      { name: 'Back', mana: '', type: 'Creature', text: 'back text', power: '', toughness: '', loyalty: '', defense: '', artist: 'B', image: '' },
    ],
  };
}

function sampleRulings() {
  return [{ id: ID, date: '2024-01-02', source: 'ruling', text: 'A ruling.' }];
}

// A store stand-in that records its calls. An impl may be sync or async, or throw.
function fakeStore(impls = {}) {
  const calls = [];
  return {
    calls,
    search(text, opts) {
      calls.push({ method: 'search', text, opts });
      if (impls.search) return impls.search(text, opts);
      return [{ id: ID, name: 'Test Card', type: 'Creature' }];
    },
    card(id) {
      calls.push({ method: 'card', id });
      if (impls.card) return impls.card(id);
      return sampleCard();
    },
    rulings(id) {
      calls.push({ method: 'rulings', id });
      if (impls.rulings) return impls.rulings(id);
      return sampleRulings();
    },
  };
}

function fakeImages(impl) {
  const calls = [];
  return {
    calls,
    get(url, name) {
      calls.push({ url, name });
      if (impl) return impl(url, name);
      return null;
    },
  };
}

async function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fortyfall-cards-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

// A raw HTTP client: the path goes out unchanged, so tricks like %2e%2e%2f reach the server as written.
function rawGet(port, rawPath) {
  return new Promise((resolve, reject) => {
    const req = http.request({ hostname: '127.0.0.1', port, path: rawPath, method: 'GET' }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const body = Buffer.concat(chunks);
        resolve({ status: res.statusCode, headers: res.headers, body, text: body.toString('utf8') });
      });
    });
    req.on('error', reject);
    req.end();
  });
}

const json = (r) => JSON.parse(r.text);

async function startApp(t, { store = fakeStore(), getStore, images = fakeImages() } = {}) {
  const app = express();
  register(app, { getStore: getStore || (() => store), getStatus: () => ({ ready: Boolean(store) }), images });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
  });
  return { port: server.address().port };
}

async function waitUntil(fn, ms = 3000) {
  const end = Date.now() + ms;
  while (!fn()) {
    if (Date.now() > end) throw new Error('waitUntil timed out');
    await delay(2);
  }
}

// ---------- search ----------

test('search returns at most 20 cards, asks the store for limit 20 and sends no-store', async (t) => {
  const many = Array.from({ length: 25 }, (_, i) => ({ id: uuidFor(i + 1), name: `Card ${i + 1}`, type: 'Creature' }));
  const store = fakeStore({ search: () => many });
  const { port } = await startApp(t, { store });
  const r = await rawGet(port, '/api/cards/search?q=test');
  assert.equal(r.status, 200);
  assert.equal(r.headers['cache-control'], 'no-store');
  const body = json(r);
  assert.equal(body.cards.length, 20);
  assert.deepEqual(body.cards[0], many[0]);
  assert.deepEqual(store.calls, [{ method: 'search', text: 'test', opts: { limit: 20 } }]);
});

test('search accepts an empty string and a text with path tricks (it is only search text)', async (t) => {
  const store = fakeStore();
  const { port } = await startApp(t, { store });
  assert.equal((await rawGet(port, '/api/cards/search?q=')).status, 200);
  assert.equal((await rawGet(port, '/api/cards/search?q=%2e%2e%2fsecret')).status, 200);
  assert.deepEqual(store.calls.map((c) => c.text), ['', '../secret']);
});

test('search needs q as one string: missing, repeated or bracketed q is 400', async (t) => {
  const store = fakeStore();
  const { port } = await startApp(t, { store });
  for (const p of ['/api/cards/search', '/api/cards/search?other=x', '/api/cards/search?q=a&q=b', '/api/cards/search?q[]=a', '/api/cards/search?q[a]=b']) {
    const r = await rawGet(port, p);
    assert.equal(r.status, 400, p);
    assert.deepEqual(json(r), { error: 'cards.badQuery' });
    assert.equal(r.headers['cache-control'], 'no-store');
  }
  assert.deepEqual(store.calls, []);
});

test('without a store every route answers 404 cards.none', async (t) => {
  const images = fakeImages();
  const { port } = await startApp(t, { store: null, getStore: () => null, images });
  for (const p of ['/api/cards/search?q=x', `/api/cards/card/${ID}`, `/api/cards/image/${ID}/0`]) {
    const r = await rawGet(port, p);
    assert.equal(r.status, 404, p);
    assert.deepEqual(json(r), { error: 'cards.none' });
    assert.equal(r.headers['cache-control'], 'no-store');
  }
  assert.deepEqual(images.calls, []);
});

test('a broken store or getStore answers 500 cards.failed without leaks', async (t) => {
  const secret = 'boom https://secret.example/x';
  const store = fakeStore({ search: () => { throw new Error(secret); } });
  const { port } = await startApp(t, { store });
  const r = await rawGet(port, '/api/cards/search?q=x');
  assert.equal(r.status, 500);
  assert.deepEqual(json(r), { error: 'cards.failed' });
  assert.ok(!r.text.includes('secret'), r.text);
  assert.ok(!r.text.includes('boom'), r.text);
  assert.ok(!/at .*\.js/.test(r.text), r.text);

  const broken = await startApp(t, { getStore: () => { throw new Error(secret); } });
  const r2 = await rawGet(broken.port, '/api/cards/search?q=x');
  assert.equal(r2.status, 500);
  assert.deepEqual(json(r2), { error: 'cards.failed' });
  assert.ok(!r2.text.includes('secret'), r2.text);
});

test('search allows 20 requests a second per address, then 429, and recovers in the next window', async (t) => {
  const store = fakeStore();
  const { port } = await startApp(t, { store });
  for (let i = 0; i < 20; i += 1) {
    const r = await rawGet(port, '/api/cards/search?q=x');
    assert.equal(r.status, 200, `request ${i + 1}`);
  }
  const blocked = await rawGet(port, '/api/cards/search?q=x');
  assert.equal(blocked.status, 429);
  assert.deepEqual(json(blocked), { error: 'cards.tooFast' });
  assert.equal(blocked.headers['cache-control'], 'no-store');
  assert.equal(store.calls.length, 20);
  await delay(1100);
  const again = await rawGet(port, '/api/cards/search?q=x');
  assert.equal(again.status, 200);
});

// ---------- one card ----------

test('card answers the card and rulings, faces with image true/false and no picture address', async (t) => {
  const card = sampleCard();
  const store = fakeStore({ card: async () => card, rulings: async () => sampleRulings() });
  const { port } = await startApp(t, { store });
  const r = await rawGet(port, `/api/cards/card/${ID}`);
  assert.equal(r.status, 200);
  assert.equal(r.headers['cache-control'], 'no-store');
  const body = json(r);
  assert.equal(body.card.faces[0].image, true);
  assert.equal(body.card.faces[1].image, false);
  assert.equal(body.card.name, 'Test Card');
  assert.deepEqual(body.rulings, sampleRulings());
  assert.ok(!r.text.includes('cards.scryfall.io'), r.text);
  assert.ok(!r.text.includes('front.jpg'), r.text);
  // the store object itself is not changed by the answer
  assert.equal(card.faces[0].image, FRONT);
  assert.deepEqual(store.calls.map((c) => c.method), ['card', 'rulings']);
});

test('an unknown card is 404, a broken store 500, both without leaks', async (t) => {
  const missing = fakeStore({ card: () => null });
  const a = await startApp(t, { store: missing });
  const r = await rawGet(a.port, `/api/cards/card/${ID}`);
  assert.equal(r.status, 404);
  assert.deepEqual(json(r), { error: 'cards.notFound' });
  assert.deepEqual(missing.calls.map((c) => c.method), ['card']); // no rulings for a missing card

  const broken = fakeStore({ card: () => { throw new Error('secret https://x.example'); } });
  const b = await startApp(t, { store: broken });
  const r2 = await rawGet(b.port, `/api/cards/card/${ID}`);
  assert.equal(r2.status, 500);
  assert.deepEqual(json(r2), { error: 'cards.failed' });
  assert.ok(!r2.text.includes('secret'), r2.text);
});

test('card ids that are no lower-case UUID are 404 and never reach the store', async (t) => {
  const store = fakeStore();
  const { port } = await startApp(t, { store });
  const badIds = [
    ID.toUpperCase(), 'abc', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaag',
    `${ID}-0`, '..', '%2e%2e', '%2e%2e%2fsecret', '..%2f..%2fsecret', '%2e%2e%5csecret', '%zz',
  ];
  for (const bad of badIds) {
    const r = await rawGet(port, `/api/cards/card/${bad}`);
    assert.equal(r.status, 404, bad);
    assert.deepEqual(json(r), { error: 'cards.notFound' }, bad);
    assert.equal(r.headers['cache-control'], 'no-store', bad);
  }
  assert.deepEqual(store.calls, []);
});

// ---------- pictures over HTTP ----------

test('image serves the file as image/jpeg with the long private cache and asks images by name', async (t) => {
  const dir = await tempDir(t);
  const file = path.join(dir, 'pic.jpg');
  const bytes = jpegBytes(80);
  fs.writeFileSync(file, bytes);
  let served = file;
  const images = fakeImages(() => served);
  const store = fakeStore();
  const { port } = await startApp(t, { store, images });
  const r = await rawGet(port, `/api/cards/image/${ID}/0`);
  assert.equal(r.status, 200);
  assert.equal(r.headers['content-type'], 'image/jpeg');
  assert.equal(r.headers['cache-control'], 'private, max-age=604800');
  assert.equal(r.headers['x-content-type-options'], 'nosniff');
  assert.deepEqual(r.body, bytes);
  assert.deepEqual(images.calls, [{ url: FRONT, name: `${ID}-0` }]);

  // a cached file without an extension still goes out as image/jpeg
  const bare = path.join(dir, 'pic');
  fs.writeFileSync(bare, bytes);
  served = bare;
  const bareResult = await rawGet(port, `/api/cards/image/${ID}/0`);
  assert.equal(bareResult.status, 200);
  assert.equal(bareResult.headers['content-type'], 'image/jpeg');
});

test('image works for face 1, and 404s when the face or its picture is missing', async (t) => {
  const dir = await tempDir(t);
  const file = path.join(dir, 'pic.jpg');
  fs.writeFileSync(file, jpegBytes());
  const images = fakeImages(() => file);
  const card = sampleCard();
  card.faces[1].image = BACK;
  card.faces[1].name = 'Back';
  const store = fakeStore({ card: () => card });
  const { port } = await startApp(t, { store, images });
  const ok = await rawGet(port, `/api/cards/image/${ID}/1`);
  assert.equal(ok.status, 200);
  assert.deepEqual(images.calls, [{ url: BACK, name: `${ID}-1` }]);

  const noPic = fakeStore({ card: () => sampleCard() }); // face 1 has image ''
  const a = await startApp(t, { store: noPic, images });
  const r = await rawGet(a.port, `/api/cards/image/${ID}/1`);
  assert.equal(r.status, 404);
  assert.deepEqual(json(r), { error: 'cards.notFound' });

  const oneFace = fakeStore({ card: () => ({ ...sampleCard(), faces: [sampleCard().faces[0]] }) });
  const b = await startApp(t, { store: oneFace, images });
  assert.equal((await rawGet(b.port, `/api/cards/image/${ID}/1`)).status, 404);
});

test('image ids and faces: only a lower-case UUID and face 0 or 1 pass, everything else is 404 before the store', async (t) => {
  const store = fakeStore();
  const images = fakeImages(() => null);
  const { port } = await startApp(t, { store, images });
  const badPaths = [
    `/api/cards/image/${ID.toUpperCase()}/0`,
    `/api/cards/image/%2e%2e%2fsecret/0`,
    `/api/cards/image/..%2f..%2fsecret/0`,
    `/api/cards/image/${ID}/2`,
    `/api/cards/image/${ID}/-1`,
    `/api/cards/image/${ID}/00`,
    `/api/cards/image/${ID}/01`,
    `/api/cards/image/${ID}/abc`,
    `/api/cards/image/${ID}/0.jpg`,
    `/api/cards/image/${ID}/%2e%2e%2fsecret`,
    `/api/cards/image/${ID}/0%2f..%2fsecret`,
    `/api/cards/image/${ID}/%zz`,
    `/api/cards/image/%zz/0`,
  ];
  for (const p of badPaths) {
    const r = await rawGet(port, p);
    assert.equal(r.status, 404, p);
    assert.deepEqual(json(r), { error: 'cards.notFound' }, p);
  }
  // a raw slash trick leaves the route path itself: still simply 404
  assert.equal((await rawGet(port, `/api/cards/image/${ID}/../../secret`)).status, 404);
  assert.equal((await rawGet(port, '/api/cards/card/../../secret')).status, 404);
  assert.deepEqual(store.calls, []);
  assert.deepEqual(images.calls, []);
});

test('image: unknown card 404, broken store 500, unfetchable picture 502, all without leaks', async (t) => {
  const unknown = await startApp(t, { store: fakeStore({ card: () => null }) });
  let r = await rawGet(unknown.port, `/api/cards/image/${ID}/0`);
  assert.equal(r.status, 404);
  assert.deepEqual(json(r), { error: 'cards.notFound' });

  const brokenStore = await startApp(t, { store: fakeStore({ card: () => { throw new Error('secret https://x.example'); } }) });
  r = await rawGet(brokenStore.port, `/api/cards/image/${ID}/0`);
  assert.equal(r.status, 500);
  assert.deepEqual(json(r), { error: 'cards.failed' });
  assert.ok(!r.text.includes('secret'), r.text);

  const noFile = await startApp(t, { store: fakeStore(), images: fakeImages(() => null) });
  r = await rawGet(noFile.port, `/api/cards/image/${ID}/0`);
  assert.equal(r.status, 502);
  assert.deepEqual(json(r), { error: 'cards.failed' });
  assert.equal(r.headers['cache-control'], 'no-store');

  const throwing = await startApp(t, {
    store: fakeStore(),
    images: fakeImages(() => { throw new Error(`nope ${FRONT}`); }),
  });
  r = await rawGet(throwing.port, `/api/cards/image/${ID}/0`);
  assert.equal(r.status, 502);
  assert.deepEqual(json(r), { error: 'cards.failed' });
  assert.ok(!r.text.includes('scryfall'), r.text);

  const gone = await startApp(t, { store: fakeStore(), images: fakeImages(() => '/nonexistent/picture.jpg') });
  r = await rawGet(gone.port, `/api/cards/image/${ID}/0`);
  assert.equal(r.status, 502);
  assert.deepEqual(json(r), { error: 'cards.failed' });
});

test('routes and the real picture cache together: the second request comes from the cache folder', async (t) => {
  const dir = await tempDir(t);
  const cacheDir = path.join(dir, 'pics');
  const calls = [];
  const images = makeImages({
    dir: cacheDir,
    fetchImpl: async (url, opts) => { calls.push({ url, opts }); return jpegResponse(jpegBytes(90)); },
  });
  const { port } = await startApp(t, { store: fakeStore(), images });
  const first = await rawGet(port, `/api/cards/image/${ID}/0`);
  assert.equal(first.status, 200);
  assert.deepEqual(first.body, jpegBytes(90));
  const second = await rawGet(port, `/api/cards/image/${ID}/0`);
  assert.equal(second.status, 200);
  assert.equal(calls.length, 1);
  assert.ok(fs.existsSync(path.join(cacheDir, `${ID}-0.jpg`)));
});

// ---------- the picture cache ----------

test('cache: a miss downloads with the right options, writes the file, a hit does not fetch again', async (t) => {
  const dir = await tempDir(t);
  const calls = [];
  const images = makeImages({
    dir,
    userAgent: 'TestAgent/1',
    fetchImpl: async (url, opts) => { calls.push({ url, opts }); return jpegResponse(jpegBytes(70)); },
  });
  const name = `${ID}-0`;
  const file = await images.get(FRONT, name);
  assert.equal(file, path.join(dir, `${name}.jpg`));
  assert.deepEqual(fs.readFileSync(file), jpegBytes(70));
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, FRONT);
  assert.equal(calls[0].opts.method, 'GET');
  assert.equal(calls[0].opts.redirect, 'error');
  assert.equal(calls[0].opts.headers['User-Agent'], 'TestAgent/1');
  assert.equal(calls[0].opts.headers.Accept, 'image/jpeg,*/*;q=0.8');
  assert.ok(calls[0].opts.signal instanceof AbortSignal);
  assert.equal(calls[0].opts.signal.aborted, false);

  const again = await images.get(FRONT, name);
  assert.equal(again, file);
  assert.equal(calls.length, 1);
  // no temporary files are left behind
  assert.deepEqual(fs.readdirSync(dir), [`${name}.jpg`]);
});

test('cache: a seeded file (with or without .jpg) is a hit, fetches nothing and gets its time refreshed', async (t) => {
  const dir = await tempDir(t);
  let fetches = 0;
  const images = makeImages({ dir, fetchImpl: async () => { fetches += 1; return jpegResponse(); } });
  const old = new Date('2001-01-01T00:00:00Z');

  const withExt = path.join(dir, `${ID}-0.jpg`);
  fs.writeFileSync(withExt, jpegBytes());
  fs.utimesSync(withExt, old, old);
  assert.equal(await images.get(FRONT, `${ID}-0`), withExt);
  assert.ok(fs.statSync(withExt).mtimeMs > old.getTime());

  const bare = path.join(dir, `${ID2}-1`);
  fs.writeFileSync(bare, jpegBytes());
  fs.utimesSync(bare, old, old);
  assert.equal(await images.get(BACK, `${ID2}-1`), bare);
  assert.ok(fs.statSync(bare).mtimeMs > old.getTime());
  assert.equal(fetches, 0);
});

test('cache: a plain-object response (arrayBuffer only) is accepted too', async (t) => {
  const dir = await tempDir(t);
  const bytes = jpegBytes(50);
  let seenOpts = null;
  const images = makeImages({
    dir,
    fetchImpl: async (_url, opts) => {
      seenOpts = opts;
      return {
        ok: true,
        status: 200,
        headers: { 'Content-Type': 'image/jpeg' },
        arrayBuffer: async () => Uint8Array.from(bytes).buffer,
      };
    },
  });
  const file = await images.get(FRONT, `${ID}-0`);
  assert.deepEqual(fs.readFileSync(file), bytes);
  assert.equal(seenOpts.headers['User-Agent'], 'Fortyfall');
});

test('cache: bad names give null and fetch nothing (path tricks everywhere)', async (t) => {
  const dir = await tempDir(t);
  let fetches = 0;
  const images = makeImages({ dir, fetchImpl: async () => { fetches += 1; return jpegResponse(); } });
  const badNames = [
    '../secret', '../../secret', `${ID}-2`, `${ID}-`, `${ID}-00`, `${ID}-0.jpg`, `${ID.toUpperCase()}-0`,
    `${ID}/0`, `${ID}-0/../${ID2}-0`, '..%2fsecret', '', 'abc', `${ID}-0 `, ` ${ID}-0`, null, undefined, 42,
  ];
  for (const name of badNames) {
    assert.equal(await images.get(FRONT, name), null, String(name));
  }
  assert.equal(fetches, 0);
  assert.deepEqual(fs.readdirSync(dir), []);
  assert.equal(fs.existsSync(path.join(dir, '..', 'secret')), false);
});

test('cache: only https on an allowed host is fetched (custom host lists work)', async (t) => {
  const dir = await tempDir(t);
  let fetches = 0;
  const fetchImpl = async () => { fetches += 1; return jpegResponse(); };
  const images = makeImages({ dir, fetchImpl });
  const badUrls = [
    'http://cards.scryfall.io/x.jpg', 'https://evil.example/x.jpg', 'https://cards.scryfall.io.evil.example/x.jpg',
    'https://cards.scryfall.io@evil.example/x.jpg', 'https://user:pass@cards.scryfall.io/x.jpg',
    'ftp://cards.scryfall.io/x.jpg', '//cards.scryfall.io/x.jpg', 'not a url', '', null, undefined,
  ];
  for (const [i, url] of badUrls.entries()) {
    assert.equal(await images.get(url, `${uuidFor(100 + i)}-0`), null, String(url));
  }
  assert.equal(fetches, 0);

  const own = makeImages({ dir, hosts: ['Example.Test'], fetchImpl });
  assert.equal(await own.get(FRONT, `${uuidFor(200)}-0`), null);
  const file = await own.get('https://example.test/x.jpg', `${uuidFor(201)}-0`);
  assert.ok(file);
  assert.equal(fetches, 1);
});

test('cache: wrong status, wrong type, wrong magic, missing type and a throwing fetch all give null and no file', async (t) => {
  const dir = await tempDir(t);
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const cases = [
    () => jpegResponse(jpegBytes(), { 'content-type': 'image/jpeg' }, 404),
    () => jpegResponse(jpegBytes(), { 'content-type': 'image/png' }),
    () => jpegResponse(png),
    () => ({ ok: true, status: 200, headers: { get: () => null }, arrayBuffer: async () => Uint8Array.from(jpegBytes()).buffer }),
    () => { throw new Error('network down'); },
    () => null,
  ];
  for (const [i, impl] of cases.entries()) {
    const images = makeImages({ dir, fetchImpl: impl });
    assert.equal(await images.get(FRONT, `${uuidFor(300 + i)}-0`), null, `case ${i}`);
  }
  assert.deepEqual(fs.readdirSync(dir), []);
});

test('cache: over 2 MB is refused (and cleaned up), exactly 2 MB is accepted', async (t) => {
  const dir = await tempDir(t);
  const tooBig = makeImages({ dir, fetchImpl: async () => jpegResponse(jpegBytes(2 * 1024 * 1024 + 1)) });
  assert.equal(await tooBig.get(FRONT, `${uuidFor(400)}-0`), null);
  assert.deepEqual(fs.readdirSync(dir), []);

  const exact = makeImages({ dir, fetchImpl: async () => jpegResponse(jpegBytes(2 * 1024 * 1024)) });
  const file = await exact.get(FRONT, `${uuidFor(401)}-0`);
  assert.ok(file);
  assert.equal(fs.statSync(file).size, 2 * 1024 * 1024);
});

// A fetch that only answers when the gate opens; counts how many run at once.
function gatedFetch() {
  let openGate;
  const gate = new Promise((r) => { openGate = r; });
  const state = { calls: 0, active: 0, maxActive: 0 };
  const fetchImpl = async () => {
    state.calls += 1;
    state.active += 1;
    state.maxActive = Math.max(state.maxActive, state.active);
    await gate;
    state.active -= 1;
    return jpegResponse(jpegBytes(40));
  };
  return { state, fetchImpl, open: () => openGate() };
}

test('cache: two requests for the same picture share one download', async (t) => {
  const dir = await tempDir(t);
  const gated = gatedFetch();
  const images = makeImages({ dir, fetchImpl: gated.fetchImpl });
  const name = `${ID}-0`;
  const p1 = images.get(FRONT, name);
  const p2 = images.get(FRONT, name);
  await waitUntil(() => gated.state.calls === 1);
  await delay(20);
  assert.equal(gated.state.calls, 1);
  gated.open();
  const [f1, f2] = await Promise.all([p1, p2]);
  assert.equal(f1, f2);
  assert.ok(fs.existsSync(f1));
  assert.equal(gated.state.calls, 1);
});

test('cache: at most 4 downloads run at once, the others wait and then run', async (t) => {
  const dir = await tempDir(t);
  const gated = gatedFetch();
  const images = makeImages({ dir, fetchImpl: gated.fetchImpl });
  const promises = Array.from({ length: 6 }, (_, i) => images.get(FRONT, `${uuidFor(500 + i)}-0`));
  await waitUntil(() => gated.state.calls === 4);
  await delay(20);
  assert.equal(gated.state.calls, 4);
  assert.equal(gated.state.maxActive, 4);
  gated.open();
  const files = await Promise.all(promises);
  assert.ok(files.every(Boolean));
  assert.equal(gated.state.calls, 6);
  assert.equal(gated.state.maxActive, 4);
});

test('cache: more than 40 waiting downloads give null at once; the 44 before it still arrive', async (t) => {
  const dir = await tempDir(t);
  const gated = gatedFetch();
  const images = makeImages({ dir, fetchImpl: gated.fetchImpl });
  const promises = Array.from({ length: 44 }, (_, i) => images.get(FRONT, `${uuidFor(600 + i)}-0`));
  await waitUntil(() => gated.state.calls === 4);
  const extra = images.get(FRONT, `${uuidFor(700)}-0`);
  const raced = await Promise.race([extra, delay(150).then(() => 'waiting')]);
  assert.equal(raced, null);
  gated.open();
  const files = await Promise.all(promises);
  assert.ok(files.every(Boolean));
  assert.equal(gated.state.calls, 44);
});

test('cache: the files used longest ago are deleted when the folder is over maxBytes', async (t) => {
  const dir = await tempDir(t);
  const images = makeImages({ dir, maxBytes: 250, fetchImpl: async () => jpegResponse(jpegBytes(100)) });
  const a = await images.get(FRONT, `${uuidFor(800)}-0`);
  const b = await images.get(FRONT, `${uuidFor(801)}-0`);
  assert.ok(fs.existsSync(a) && fs.existsSync(b));
  const c = await images.get(FRONT, `${uuidFor(802)}-0`);
  assert.equal(fs.existsSync(a), false);
  assert.ok(fs.existsSync(b) && fs.existsSync(c));
  const total = fs.readdirSync(dir).reduce((sum, n) => sum + fs.statSync(path.join(dir, n)).size, 0);
  assert.ok(total <= 250, `total ${total}`);
});

test('cache: using a file again protects it from eviction (it is no longer the oldest)', async (t) => {
  const dir = await tempDir(t);
  const images = makeImages({ dir, maxBytes: 250, fetchImpl: async () => jpegResponse(jpegBytes(100)) });
  const a = await images.get(FRONT, `${uuidFor(900)}-0`);
  const b = await images.get(FRONT, `${uuidFor(901)}-0`);
  await delay(15);
  assert.equal(await images.get(FRONT, `${uuidFor(900)}-0`), a); // hit: a is fresh again
  const c = await images.get(FRONT, `${uuidFor(902)}-0`);
  assert.ok(fs.existsSync(a));
  assert.equal(fs.existsSync(b), false);
  assert.ok(fs.existsSync(c));
});
