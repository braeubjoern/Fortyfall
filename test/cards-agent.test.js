// The name of the card downloads: the feature (index.js) hands
// "Fortyfall/<version>" to the loader and to the pictures. The loader
// talks to a fake server on 127.0.0.1; the picture fetch is replaced
// before the feature starts, so no internet is used.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const zlib = require('zlib');

// STATE_FILE must stand before config.js (loaded by the feature) reads it:
// the cards then go to a temporary folder, not to data/.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fortyfall-agent-'));
process.env.STATE_FILE = path.join(dir, 'state.json');
const { start } = require('../server/extras/cards/index');

const EXPECTED = `Fortyfall/${require('../package.json').version}`;
const ORACLE = '11111111-1111-4111-8111-111111111111';
const PRINT = '22222222-2222-4222-8222-222222222222';

const CARDS = [{
  object: 'card', id: PRINT, oracle_id: ORACLE, name: 'Alpha Cat', layout: 'normal',
  set_type: 'core', keywords: ['Kitten'], digital: false, games: ['paper'],
  mana_cost: '{1}{W}', type_line: 'Creature - Cat', oracle_text: 'Alpha Cat cannot be blocked.',
  power: '2', toughness: '2', artist: 'Ann',
  image_uris: { normal: 'https://cards.scryfall.io/large/a/b/alpha.jpg' },
}];
const RULINGS = [
  { object: 'ruling', oracle_id: ORACLE, published_at: '2024-01-01', source: 'official', comment: 'Alpha counts.' },
];
const ATOMIC = {
  meta: { date: '2026-01-02', version: 'made-up' },
  data: {
    'Alpha Cat': [{
      name: 'Alpha Cat', layout: 'normal', type: 'Creature - Cat',
      text: 'Alpha Cat cannot be blocked.', keywords: ['Kitten'],
      identifiers: { scryfallOracleId: ORACLE },
    }],
  },
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const jsonl = (items) => `${items.map((item) => JSON.stringify(item)).join('\n')}\n`;

async function waitFor(fn, ms = 8000) {
  const end = Date.now() + ms;
  while (!fn()) {
    if (Date.now() > end) throw new Error('waitFor timed out');
    await sleep(10);
  }
}

function jpegBytes(size = 64) {
  const buf = Buffer.alloc(size, 0x41);
  buf[0] = 0xff; buf[1] = 0xd8; buf[2] = 0xff; buf[3] = 0xe0;
  return buf;
}

// One fake server for both sources; every request and its user-agent is kept.
async function fakeSources(requests) {
  const files = {
    '/cards.jsonl.gz': zlib.gzipSync(jsonl(CARDS)),
    '/rulings.jsonl.gz': zlib.gzipSync(jsonl(RULINGS)),
    '/mtgjson': zlib.gzipSync(JSON.stringify(ATOMIC)),
  };
  const srv = http.createServer((req, res) => {
    requests.push({ url: req.url, agent: req.headers['user-agent'] });
    const port = srv.address().port;
    if (req.url === '/bulk-data') {
      const entry = (type, file) => ({
        type, updated_at: '2026-01-02',
        jsonl_download_uri: `http://127.0.0.1:${port}${file}`,
        compressed_size: files[file].length,
      });
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ data: [entry('oracle_cards', '/cards.jsonl.gz'), entry('rulings', '/rulings.jsonl.gz')] }));
      return;
    }
    const body = files[req.url];
    if (!body) {
      res.writeHead(404);
      res.end();
      return;
    }
    res.writeHead(200, { 'content-type': 'application/gzip', 'content-length': body.length });
    res.end(body);
  });
  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
  return {
    url: `http://127.0.0.1:${srv.address().port}`,
    close: () => new Promise((resolve) => {
      srv.closeAllConnections();
      srv.close(() => resolve());
    }),
  };
}

// A console socket stand-in: the handlers the feature puts on it, and the
// card statuses it is sent.
function fakeSocket(statuses) {
  return {
    id: 'admin-1',
    data: { isAdmin: true },
    handshake: { headers: {}, address: '127.0.0.1' },
    handlers: {},
    on(event, fn) { this.handlers[event] = fn; },
    emit(event, payload) { if (event === 'cards:status') statuses.push(payload); },
  };
}

function callSocket(socket, event, data) {
  return new Promise((resolve) => socket.handlers[event](data, resolve));
}

test('the feature asks Scryfall, MTGJSON and the pictures as Fortyfall/<version>', async (t) => {
  const requests = [];
  const fake = await fakeSources(requests);
  process.env.CARDS_SOURCE = `${fake.url}/bulk-data`;
  process.env.CARDS_MTGJSON_SOURCE = `${fake.url}/mtgjson`;

  const pictureCalls = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    pictureCalls.push({ url: String(url), opts });
    return new Response(jpegBytes(), { headers: { 'content-type': 'image/jpeg' } });
  };

  const statuses = [];
  const socket = fakeSocket(statuses);
  const io = {
    on() { /* the connection handler is not needed: the socket is already there */ },
    of() { return { sockets: new Map([[socket.id, socket]]) }; },
  };
  const handlers = new Map();
  const app = {
    get(route, fn) { handlers.set(route, fn); },
    use() { /* the error handler: not needed here */ },
  };

  t.after(async () => {
    globalThis.fetch = realFetch;
    try {
      await callSocket(socket, 'admin:cardsRemove', {});
    } catch { /* the loader may never have started */ }
    await fake.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  start({ app, io });

  assert.equal((await callSocket(socket, 'admin:cardsStart', { source: 'scryfall' })).ok, true);
  await waitFor(() => statuses.some((s) => s.state === 'ready' && s.source === 'scryfall'));
  assert.deepEqual(requests.map((r) => r.url).sort(), ['/bulk-data', '/cards.jsonl.gz', '/rulings.jsonl.gz']);
  for (const r of requests) assert.equal(r.agent, EXPECTED, r.url);

  // The picture of the loaded card goes through the replaced fetch.
  const res = {
    set() { return this; },
    status() { return this; },
    json() { return this; },
    sendFile(file) { this.file = file; },
  };
  await handlers.get('/api/cards/image/:id/:face')({ params: { id: ORACLE, face: '0' } }, res);
  assert.equal(res.file, path.join(dir, 'cards', 'images', `${ORACLE}-0.jpg`));
  assert.equal(pictureCalls.length, 1);
  assert.equal(pictureCalls[0].opts.headers['User-Agent'], EXPECTED);
  assert.equal(pictureCalls[0].opts.headers.Accept, 'image/jpeg,*/*;q=0.8');

  const before = requests.length;
  assert.equal((await callSocket(socket, 'admin:cardsStart', { source: 'mtgjson' })).ok, true);
  await waitFor(() => statuses.some((s) => s.state === 'ready' && s.source === 'mtgjson'));
  const mtg = requests.slice(before);
  assert.deepEqual(mtg.map((r) => r.url), ['/mtgjson']);
  for (const r of mtg) assert.equal(r.agent, EXPECTED, r.url);
});
