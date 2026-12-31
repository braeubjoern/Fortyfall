// The card search on a real server: a local stand-in plays Scryfall, a console
// starts the download, players search. Both file forms are served (the old
// JSON array and the gzipped JSON lines), so this passes with both loaders.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const http = require('http');
const path = require('path');
const zlib = require('zlib');
const { startServer, admin, call, waitFor, joinPlayers } = require('./helpers');

const ORACLE1 = '11111111-1111-4111-8111-111111111111';
const PRINT1 = '22222222-2222-4222-8222-222222222222';
const ORACLE2 = '33333333-3333-4333-8333-333333333333';
const PRINT2 = '44444444-4444-4444-8444-444444444444';

const RAW_CARDS = [
  {
    object: 'card',
    id: PRINT1,
    oracle_id: ORACLE1,
    name: 'Alpha Cat',
    layout: 'normal',
    set_type: 'core',
    keywords: ['Kitten'],
    digital: false,
    games: ['paper'],
    mana_cost: '{1}{W}',
    type_line: 'Creature - Cat',
    oracle_text: 'Alpha Cat cannot be blocked.',
    power: '2',
    toughness: '2',
    artist: 'Ann',
    image_uris: { normal: 'https://cards.scryfall.io/large/a/b/alpha.jpg' },
  },
  {
    object: 'card',
    id: PRINT2,
    oracle_id: ORACLE2,
    name: 'Beta Wolf',
    layout: 'normal',
    set_type: 'core',
    keywords: [],
    digital: false,
    games: ['paper'],
    mana_cost: '{2}{G}',
    type_line: 'Creature - Wolf',
    oracle_text: 'Beta Wolf howls.',
    power: '3',
    toughness: '3',
    artist: 'Bob',
    image_uris: { normal: 'https://cards.scryfall.io/large/a/b/beta.jpg' },
  },
];
const RAW_RULINGS = [
  { object: 'ruling', oracle_id: ORACLE1, published_at: '2024-01-01', source: 'official', comment: 'Alpha counts.' },
  { object: 'ruling', oracle_id: ORACLE1, published_at: '2024-02-01', source: 'official', comment: 'Still counts.' },
];

const arrayBody = (items) => `[\n${items.map((item) => JSON.stringify(item)).join(',\n')}\n]\n`;
const jsonlBody = (items) => `${items.map((item) => JSON.stringify(item)).join('\n')}\n`;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function fakeScryfall() {
  const state = { delay: 0 };
  const cardsArray = arrayBody(RAW_CARDS);
  const rulingsArray = arrayBody(RAW_RULINGS);
  const cardsGz = zlib.gzipSync(jsonlBody(RAW_CARDS));
  const rulingsGz = zlib.gzipSync(jsonlBody(RAW_RULINGS));
  const srv = http.createServer(async (req, res) => {
    res.on('error', () => {});
    try {
      const port = srv.address().port;
      if (req.url === '/bulk-data') {
        const body = JSON.stringify({
          data: [
            {
              type: 'oracle_cards',
              updated_at: '2026-01-02',
              download_uri: `http://127.0.0.1:${port}/cards`,
              size: Buffer.byteLength(cardsArray),
              jsonl_download_uri: `http://127.0.0.1:${port}/cards.jsonl.gz`,
              compressed_size: cardsGz.length,
            },
            {
              type: 'rulings',
              updated_at: '2026-01-03',
              download_uri: `http://127.0.0.1:${port}/rulings`,
              size: Buffer.byteLength(rulingsArray),
              jsonl_download_uri: `http://127.0.0.1:${port}/rulings.jsonl.gz`,
              compressed_size: rulingsGz.length,
            },
          ],
        });
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(body);
        return;
      }
      const files = {
        '/cards': { body: cardsArray, type: 'application/json' },
        '/rulings': { body: rulingsArray, type: 'application/json' },
        '/cards.jsonl.gz': { body: cardsGz, type: 'application/gzip' },
        '/rulings.jsonl.gz': { body: rulingsGz, type: 'application/gzip' },
      };
      const file = files[req.url];
      if (!file) {
        res.writeHead(404);
        res.end();
        return;
      }
      if (state.delay) await sleep(state.delay);
      if (res.destroyed || res.writableEnded) return;
      res.writeHead(200, { 'content-type': file.type });
      res.end(file.body);
    } catch (e) {
      try {
        if (!res.headersSent) res.writeHead(500);
        res.end();
      } catch (err) { /* already gone */ }
    }
  });
  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
  return {
    state,
    url: `http://127.0.0.1:${srv.address().port}`,
    close: () => new Promise((resolve) => {
      srv.closeAllConnections();
      srv.close(() => resolve());
    }),
  };
}

async function getJson(url) {
  const res = await fetch(url);
  return { status: res.status, body: await res.json() };
}

test('card search on the server: refused without login, load, search, restart, remove', async () => {
  const fake = await fakeScryfall();
  fake.state.delay = 1000; // so the second start below really lands while loading
  const source = `${fake.url}/bulk-data`;
  let srv = null;
  try {
    srv = await startServer({ env: { CARDS_SOURCE: source } });

    // Without a login every card event is refused, and nothing starts.
    const guest = await srv.connect();
    assert.equal(guest.last.features.cards, false);
    for (const event of ['admin:cardsStatus', 'admin:cardsStart', 'admin:cardsCancel', 'admin:cardsRemove']) {
      assert.deepEqual(await call(guest, event, {}), { error: 'err.noAdmin' });
    }

    const gm = await admin(srv);
    assert.equal(gm.last.features.cards, false);
    assert.deepEqual(await call(gm, 'admin:cardsStatus', {}), {
      ok: true,
      status: { state: 'none', percent: 0, cards: 0, updated: '', error: '', source: '' },
    });

    const gmStatuses = [];
    gm.on('cards:status', (status) => gmStatuses.push(status));
    const guestStatuses = [];
    guest.on('cards:status', (status) => guestStatuses.push(status));
    const [playerJoin] = await joinPlayers(srv, 1);
    const player = playerJoin.socket;
    const playerStatuses = [];
    player.on('cards:status', (status) => playerStatuses.push(status));
    assert.equal(player.last.features.cards, false);

    // Start the download; a second start while loading only reports the status.
    const started = await call(gm, 'admin:cardsStart', {});
    assert.equal(started.ok, true);
    assert.equal(started.status.state, 'loading');
    const again = await call(gm, 'admin:cardsStart', {});
    assert.equal(again.ok, true);
    assert.equal(again.status.state, 'loading');

    await waitFor(() => gmStatuses.some((s) => s.state === 'ready' && s.cards === 2), 10000);
    assert.deepEqual(gmStatuses.at(-1), { state: 'ready', percent: 0, cards: 2, updated: '2026-01-02', error: '', source: 'scryfall' });
    assert.deepEqual(guestStatuses, []);
    assert.deepEqual(playerStatuses, []);
    await waitFor(() => player.last && player.last.features.cards === true, 5000);
    assert.equal(gm.last.features.cards, true);
    await waitFor(() => srv.log().includes('admin:cardsStart'), 3000);

    // Search, card and picture work without a login, on the usual routes.
    const search = await getJson(`${srv.url}/api/cards/search?q=Alpha`);
    assert.equal(search.status, 200);
    assert.deepEqual(search.body, { cards: [{ id: ORACLE1, name: 'Alpha Cat', type: 'Creature - Cat' }], words: [] });

    const detail = await getJson(`${srv.url}/api/cards/card/${ORACLE1}`);
    assert.equal(detail.status, 200);
    assert.equal(detail.body.card.id, ORACLE1);
    assert.equal(detail.body.card.sid, PRINT1);
    assert.equal(detail.body.card.name, 'Alpha Cat');
    assert.deepEqual(detail.body.card.faces[0], {
      name: 'Alpha Cat', mana: '{1}{W}', type: 'Creature - Cat',
      text: 'Alpha Cat cannot be blocked.', power: '2', toughness: '2',
      loyalty: '', defense: '', artist: 'Ann', image: true,
    });
    assert.deepEqual(detail.body.rulings, [
      { id: ORACLE1, date: '2024-01-01', source: 'official', text: 'Alpha counts.' },
      { id: ORACLE1, date: '2024-02-01', source: 'official', text: 'Still counts.' },
    ]);
    assert.deepEqual(detail.body.words, []);

    // The picture comes from the cache folder (seeded here, so no internet).
    const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('fakejpeg')]);
    const imageFile = path.join(srv.dir, 'cards', 'images', `${ORACLE1}-0.jpg`);
    fs.mkdirSync(path.dirname(imageFile), { recursive: true });
    fs.writeFileSync(imageFile, jpeg);
    const picture = await fetch(`${srv.url}/api/cards/image/${ORACLE1}/0`);
    assert.equal(picture.status, 200);
    assert.match(picture.headers.get('content-type') || '', /image\/jpeg/);
    assert.deepEqual(Buffer.from(await picture.arrayBuffer()), jpeg);

    // Cancel on a ready loader is fine and keeps the cards.
    const cancelled = await call(gm, 'admin:cardsCancel', {});
    assert.deepEqual(cancelled, { ok: true, status: { state: 'ready', percent: 0, cards: 2, updated: '2026-01-02', error: '', source: 'scryfall' } });
    assert.equal(player.last.features.cards, true);
    await waitFor(() => srv.log().includes('admin:cardsCancel'), 3000);

    // A restart keeps the stored cards, and the feature is right at once.
    const dir = srv.dir;
    const sqlite = path.join(dir, 'cards', 'cards.sqlite');
    assert.ok(fs.existsSync(sqlite));
    await srv.stop();
    srv = null;
    fake.state.delay = 0;
    srv = await startServer({ dir, env: { CARDS_SOURCE: source } });
    const gm2 = await admin(srv);
    assert.equal(gm2.last.features.cards, true);
    assert.deepEqual(await call(gm2, 'admin:cardsStatus', {}), {
      ok: true,
      status: { state: 'ready', percent: 0, cards: 2, updated: '2026-01-02', error: '', source: 'scryfall' },
    });
    assert.equal((await getJson(`${srv.url}/api/cards/search?q=Beta`)).body.cards.length, 1);

    // Remove deletes the cards and the pictures; the pages see features.cards false.
    const guest2 = await srv.connect();
    assert.equal(guest2.last.features.cards, true);
    const removed = await call(gm2, 'admin:cardsRemove', {});
    assert.equal(removed.ok, true);
    assert.equal(removed.status.state, 'none');
    assert.equal(removed.status.cards, 0);
    await waitFor(() => guest2.last && guest2.last.features.cards === false, 5000);
    assert.equal(fs.existsSync(sqlite), false);
    assert.equal(fs.existsSync(imageFile), false);
    const gone = await getJson(`${srv.url}/api/cards/search?q=Alpha`);
    assert.equal(gone.status, 404);
    assert.deepEqual(gone.body, { error: 'cards.none' });
    await waitFor(() => srv.log().includes('admin:cardsRemove'), 3000);
  } finally {
    if (srv) await srv.stop();
    await fake.close();
  }
});
