// The shared read of the card extras (public/extras/source.js): on a server the
// /api/cards routes as before, in the phone app (state.app) the socket reads
// over the page's socket. And the console question before a download in the app.
'use strict';

const { test, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const source = require('../public/extras/source.js');

const oldFetch = global.fetch;
const oldVl = global.VL;

afterEach(() => {
  global.fetch = oldFetch;
  if (oldVl === undefined) delete global.VL;
  else global.VL = oldVl;
});

// A socket that answers on demand: calls are recorded, answers are held back
// until the test lets them through.
function fakeSocket(answer) {
  const calls = [];
  const waiting = [];
  return {
    calls,
    waiting,
    emit(event, data, cb) {
      calls.push([event, data]);
      waiting.push({ event, data, cb });
    },
    answerNext() {
      const next = waiting.shift();
      assert.ok(next, 'a socket read is waiting');
      next.cb(answer(next.event, next.data));
    },
  };
}

function fakeImg() {
  const img = {
    src: '',
    isConnected: true,
    events: [],
    removed: false,
    dispatchEvent(e) { img.events.push(e.type); return true; },
    remove() { img.removed = true; },
  };
  return img;
}

function inApp(socket) {
  global.VL = { pageState: { app: true }, pageSocket: socket };
}

test('server: search and card ask the routes of before, with the signal, and no socket', async () => {
  delete global.VL;
  const seen = [];
  global.fetch = async (url, opts) => {
    seen.push([url, opts && opts.signal]);
    return { ok: true, status: 200, json: async () => ({ url }) };
  };
  assert.deepEqual(await source.search('a & b/?', 'sig'), { url: '/api/cards/search?q=a%20%26%20b%2F%3F' });
  assert.deepEqual(await source.card('x/y', 'sig2'), { url: '/api/cards/card/x%2Fy' });
  assert.deepEqual(seen, [
    ['/api/cards/search?q=a%20%26%20b%2F%3F', 'sig'],
    ['/api/cards/card/x%2Fy', 'sig2'],
  ]);
  assert.equal(source.isApp(), false);
});

test('server: a failed route answer throws, as the fetch of the extras did', async () => {
  delete global.VL;
  global.fetch = async () => ({ ok: false, status: 503, json: async () => ({}) });
  await assert.rejects(source.search('cat'), /503/);
  await assert.rejects(source.card('x'), /503/);
});

test('server: image puts the route address on the element at once', () => {
  delete global.VL;
  const img = fakeImg();
  source.image(img, 'a b', 1);
  assert.equal(img.src, '/api/cards/image/a%20b/1');
  assert.deepEqual(img.events, []);
});

test('app: search and card go over the page socket with the same answers', async () => {
  const socket = fakeSocket((event, data) => (event === 'cards:search'
    ? { cards: [{ id: '1' }], words: ['flying'] }
    : { card: { id: data.id }, rulings: [], source: 'both', words: [] }));
  inApp(socket);
  assert.equal(source.isApp(), true);
  const searching = source.search('cat');
  assert.deepEqual(socket.calls, [['cards:search', { q: 'cat' }]]);
  socket.answerNext();
  assert.deepEqual(await searching, { cards: [{ id: '1' }], words: ['flying'] });

  const loading = source.card('abc');
  assert.deepEqual(socket.calls[1], ['cards:card', { id: 'abc' }]);
  socket.answerNext();
  assert.deepEqual(await loading, { card: { id: 'abc' }, rulings: [], source: 'both', words: [] });
});

test('app: an error answer rejects with its text', async () => {
  const socket = fakeSocket(() => ({ error: 'cards.none' }));
  inApp(socket);
  const pending = source.card('abc');
  socket.answerNext();
  await assert.rejects(pending, /cards\.none/);
});

test('app: an aborted read rejects at once and a late answer changes nothing', async () => {
  const socket = fakeSocket(() => ({ cards: [] }));
  inApp(socket);
  const controller = new AbortController();
  const pending = source.search('cat', controller.signal);
  controller.abort();
  await assert.rejects(pending, (e) => e.name === 'AbortError');
  assert.equal(socket.waiting.length, 1, 'the answer is still on its way');
  socket.answerNext(); // comes late: nobody is listening, nothing throws
  await new Promise((r) => setTimeout(r, 5));
});

test('app: image fills the element from the answer, without any route address', () => {
  const socket = fakeSocket(() => ({ src: 'data:image/jpeg;base64,AA==' }));
  inApp(socket);
  const img = fakeImg();
  source.image(img, 'abc', 1);
  assert.deepEqual(socket.calls, [['cards:image', { id: 'abc', face: 1 }]]);
  assert.equal(img.src, '', 'the box stands empty until the picture arrives');
  socket.answerNext();
  assert.equal(img.src, 'data:image/jpeg;base64,AA==');
  // A second call for the picture that is there asks nothing again.
  source.image(img, 'abc', 1);
  assert.equal(socket.calls.length, 1);
});

test('app: a failed picture answer raises the error of a failed load (the text stands)', () => {
  const socket = fakeSocket(() => ({ error: 'cards.failed' }));
  inApp(socket);
  const img = fakeImg();
  source.image(img, 'abc', 0);
  socket.answerNext();
  assert.equal(img.src, '');
  assert.deepEqual(img.events, ['error']);
});

test('app: a changed or closed card never gets the picture of the old one', () => {
  const socket = fakeSocket((event, data) => ({ src: `data:,${data.id}` }));
  inApp(socket);
  const img = fakeImg();
  source.image(img, 'old', 0);
  source.image(img, 'new', 0); // the same element, a newer card
  assert.equal(socket.calls.length, 2);
  socket.answerNext(); // the old answer comes first (late)
  assert.equal(img.src, '', 'the late picture of the old card is dropped');
  socket.answerNext();
  assert.equal(img.src, 'data:,new');

  const gone = fakeImg();
  source.image(gone, 'old', 0);
  gone.isConnected = false; // the card changed or closed: the element is gone
  socket.answerNext();
  assert.equal(gone.src, '');
  assert.deepEqual(gone.events, []);
});

test('app: without a socket the read fails instead of asking a route', async () => {
  global.VL = { pageState: { app: true } };
  await assert.rejects(source.search('cat'), /no socket/);
  const img = fakeImg();
  source.image(img, 'abc', 0);
  assert.equal(img.src, '');
  assert.deepEqual(img.events, ['error']);
});

test('no external address in the card extras; the routes stay the server’s own', () => {
  for (const f of ['source.js', 'cards.js', 'cast.js', 'planes.js']) {
    const code = fs.readFileSync(path.join(ROOT, 'public/extras', f), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .split('\n').map((l) => l.replace(/^\s*\/\/.*$/, '')).join('\n');
    assert.doesNotMatch(code, /https?:\/\/[A-Za-z0-9-]+\.[A-Za-z]{2,}/, `${f} names an outside address`);
    assert.doesNotMatch(code, /cards\.scryfall|api\.scryfall|data\.scryfall|mtgjson\.com/, `${f} names a card source`);
  }
  const src = fs.readFileSync(path.join(ROOT, 'public/extras/source.js'), 'utf8');
  assert.match(src, /\/api\/cards\/search\?q=/);
  assert.match(src, /\/api\/cards\/card\//);
  assert.match(src, /\/api\/cards\/image\//);
  assert.match(src, /cards:search/);
  assert.match(src, /cards:card/);
  assert.match(src, /cards:image/);
});

test('the extras files read through the shared source and keep their server addresses', () => {
  for (const f of ['cards.js', 'cast.js', 'planes.js']) {
    const code = fs.readFileSync(path.join(ROOT, 'public/extras', f), 'utf8');
    assert.match(code, /source\.js/, `${f} loads source.js`);
    assert.doesNotMatch(code, /async function fetchJson/, `${f} has no fetch of its own`);
  }
  const loader = fs.readFileSync(path.join(ROOT, 'public/extras-load.js'), 'utf8');
  assert.ok(loader.indexOf('/extras/source.js') < loader.indexOf('/extras/cards.js'), 'source first for the sheet');
  assert.ok(loader.indexOf('/extras/source.js') < loader.indexOf('/extras/planes.js'), 'source first for the planes');
  const display = fs.readFileSync(path.join(ROOT, 'public/display.js'), 'utf8');
  assert.ok(display.indexOf('/extras/source.js') < display.indexOf('/extras/cast.js'), 'source first for the cast');
});
