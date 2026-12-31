// The card download (server/extras/cards/load.js) against a local server on
// 127.0.0.1. parse.js and store.js are stand-ins from fixtures/cards-parts.js.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { makeLoader } = require('../server/extras/cards/load');

const FIXTURE = path.join(__dirname, 'fixtures', 'cards-parts.js');
const RAW_CARDS = [
  {
    oracle_id: 'oracle-1',
    id: 'print-1',
    name: 'Alpha Cat',
    layout: 'normal',
    set_type: 'core',
    keywords: ['Kitten'],
    mana_cost: '{1}{W}',
    type_line: 'Creature — Cat',
    oracle_text: 'Meow.',
    power: '2',
    toughness: '2',
    artist: 'Ann',
    image_uris: { normal: 'https://images.example/cat.png' },
  },
  {
    oracle_id: 'oracle-2',
    id: 'print-2',
    name: 'Beta // Gamma',
    layout: 'transform',
    set_type: 'core',
    keywords: [],
    card_faces: [
      {
        name: 'Beta',
        mana_cost: '{R}',
        type_line: 'Creature — Dog',
        oracle_text: 'Woof.',
        power: '3',
        toughness: '1',
        artist: 'Bob',
        image_uris: { normal: 'https://images.example/dog.png' },
      },
      { name: 'Gamma', type_line: 'Creature — Bird', power: '1', toughness: '4' },
    ],
  },
];
const RAW_RULINGS = [
  { oracle_id: 'oracle-1', published_at: '2024-01-01', source: 'official', comment: 'Meow counts.' },
  { oracle_id: 'oracle-1', published_at: '2024-01-02', source: 'official', comment: 'Still counts.' },
];
const BAD_CARDS = [RAW_CARDS[0], {}, { oracle_id: 'oracle-x' }, { name: 'No oracle' }];

// The real file format: one JSON object per line, no [ ] and no commas.
function jsonlBody(items) {
  return `${items.map((item) => JSON.stringify(item)).join('\n')}\n`;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitFor(fn, ms = 5000) {
  const end = Date.now() + ms;
  for (;;) {
    const value = await fn();
    if (value) return value;
    if (Date.now() > end) throw new Error('waitFor timed out');
    await sleep(10);
  }
}

// A folder with the stand-ins as parse.js / store.js, for `parts`.
const partsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fortyfall-parts-'));
fs.writeFileSync(path.join(partsDir, 'parse.js'), `'use strict';\nmodule.exports = require(${JSON.stringify(FIXTURE)}).parseModule;\n`);
fs.writeFileSync(path.join(partsDir, 'store.js'), `'use strict';\nmodule.exports = require(${JSON.stringify(FIXTURE)}).storeModule;\n`);

async function fakeScryfall() {
  const state = { mode: 'ok', updated: '2026-01-02', headers: null };

  // The bytes sent for one file, as the real download would send them:
  // gzipped JSON lines, unless the mode asks for something else.
  function servedBody(kind) {
    if (state.mode === 'huge' && kind === 'cards') {
      const many = Array.from({ length: 20 }, () => jsonlBody(RAW_CARDS)).join('');
      return zlib.gzipSync(many);
    }
    const plain = jsonlBody(kind === 'cards'
      ? (state.mode === 'bad' ? BAD_CARDS : RAW_CARDS)
      : RAW_RULINGS);
    if (state.mode === 'plain' || state.mode === 'split') return Buffer.from(plain, 'utf8');
    const gz = zlib.gzipSync(plain);
    if (state.mode === 'cut-gzip' && kind === 'cards') return gz.subarray(0, gz.length - 10);
    return gz;
  }

  async function streamSlow(res, body, delay, at) {
    res.writeHead(200, {
      'content-type': body[0] === 0x1f ? 'application/gzip' : 'application/x-ndjson',
    });
    const middle = typeof at === 'number' ? at : Math.floor(body.length / 2);
    res.write(body.subarray(0, middle));
    await sleep(delay);
    if (res.destroyed || res.writableEnded) return;
    res.end(body.subarray(middle));
  }

  const srv = http.createServer(async (req, res) => {
    res.on('error', () => {});
    try {
      const sendBulk = () => {
        const port = srv.address().port;
        const body = JSON.stringify({
          data: [
            {
              object: 'bulk_data',
              type: 'oracle_cards',
              updated_at: state.updated,
              uri: `http://127.0.0.1:${port}/bulk-data`,
              name: 'Oracle Cards',
              jsonl_download_uri: `http://127.0.0.1:${port}/cards`,
              compressed_size: servedBody('cards').length,
            },
            {
              object: 'bulk_data',
              type: 'rulings',
              updated_at: '2026-01-03',
              uri: `http://127.0.0.1:${port}/bulk-data`,
              name: 'Rulings',
              jsonl_download_uri: `http://127.0.0.1:${port}/rulings`,
              compressed_size: servedBody('rulings').length,
            },
            { type: 'other', jsonl_download_uri: 'https://example.com/other', compressed_size: 1, updated_at: '' },
          ],
        });
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(body);
      };
      if (req.url === '/bulk-data-real') {
        sendBulk();
        return;
      }
      if (req.url === '/bulk-data') {
        state.headers = req.headers;
        if (state.mode === '500') {
          res.writeHead(500, { 'content-type': 'text/plain' });
          res.end('no');
          return;
        }
        if (state.mode === 'redirect') {
          res.writeHead(302, { location: 'https://example.com/bulk-data' });
          res.end();
          return;
        }
        if (state.mode === 'redirect-ok') {
          res.writeHead(302, { location: `http://127.0.0.1:${srv.address().port}/bulk-data-real` });
          res.end();
          return;
        }
        sendBulk();
        return;
      }
      if (req.url === '/cards') {
        const body = servedBody('cards');
        if (state.mode === 'slow') return streamSlow(res, body, 250);
        if (state.mode === 'cancel') return streamSlow(res, body, 700);
        if (state.mode === 'split') {
          // Cut inside the 3 bytes of the em dash in the first type line.
          const dash = body.indexOf(Buffer.from('—', 'utf8'));
          return streamSlow(res, body, 50, dash + 1);
        }
        res.writeHead(200, {
          'content-type': body[0] === 0x1f ? 'application/gzip' : 'application/x-ndjson',
        });
        res.end(body);
        return;
      }
      if (req.url === '/rulings') {
        const body = servedBody('rulings');
        res.writeHead(200, {
          'content-type': body[0] === 0x1f ? 'application/gzip' : 'application/x-ndjson',
        });
        res.end(body);
        return;
      }
      res.writeHead(404);
      res.end();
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

function newLoader(fake, events, reuseDir, loaderOpts = {}) {
  const dir = reuseDir || fs.mkdtempSync(path.join(os.tmpdir(), 'fortyfall-cards-'));
  const loader = makeLoader({
    dir,
    source: `${fake.url}/bulk-data`,
    hosts: ['127.0.0.1'],
    parts: partsDir,
    onChange: (status) => {
      if (events) events.push({ at: Date.now(), status: { ...status } });
    },
    ...loaderOpts,
  });
  return { loader, dir, dataFile: path.join(dir, 'cards.sqlite'), tmpFile: path.join(dir, 'cards.new.sqlite') };
}

async function stop(loader, fake) {
  try {
    loader.close();
  } finally {
    await fake.close();
  }
}

test('a full run downloads cards and rulings and is ready', async () => {
  const fake = await fakeScryfall();
  const { loader, dataFile, tmpFile } = newLoader(fake);
  try {
    assert.deepEqual(loader.status(), { state: 'none', percent: 0, cards: 0, updated: '', error: '', source: '' });
    assert.equal(loader.start(), true);
    await waitFor(() => loader.status().state === 'ready' && loader.status());
    assert.deepEqual(loader.status(), { state: 'ready', percent: 0, cards: 2, updated: '2026-01-02', error: '', source: 'scryfall' });
    assert.equal(fake.state.headers['user-agent'], 'Fortyfall');
    assert.ok(fake.state.headers.accept.includes('application/json'));
    assert.ok(fs.existsSync(dataFile));
    assert.equal(fs.existsSync(tmpFile), false);
    const store = loader.store();
    assert.deepEqual(store.info(), { cards: 2, rulings: 2, updated: '2026-01-02' });
    assert.equal(store.cards[0].id, 'oracle-1');
    assert.equal(store.cards[0].sid, 'print-1');
    assert.equal(store.cards[0].setType, 'core');
    assert.deepEqual(store.cards[0].keywords, ['Kitten']);
    assert.deepEqual(store.cards[0].faces[0], {
      name: 'Alpha Cat', mana: '{1}{W}', type: 'Creature — Cat', text: 'Meow.',
      power: '2', toughness: '2', loyalty: '', defense: '', artist: 'Ann',
      image: 'https://images.example/cat.png',
    });
    assert.equal(store.cards[1].faces.length, 2);
    assert.equal(store.cards[1].faces[1].text, '');
    assert.equal(store.cards[1].faces[1].image, '');
    assert.deepEqual(store.rulings[0], { id: 'oracle-1', date: '2024-01-01', source: 'official', text: 'Meow counts.' });
  } finally {
    await stop(loader, fake);
  }
});

test('progress is reported while loading, at most 4 times a second', async () => {
  const fake = await fakeScryfall();
  fake.state.mode = 'slow';
  const events = [];
  const { loader } = newLoader(fake, events);
  try {
    const seen = [];
    assert.equal(loader.start(), true);
    await waitFor(() => {
      const status = loader.status();
      seen.push({ ...status });
      return status.state === 'ready' && status;
    });
    await sleep(300); // the last change is sent a little later
    assert.ok(seen.some((s) => s.state === 'loading' && s.percent > 0 && s.percent < 100));
    assert.ok(events.some((e) => e.status.state === 'loading' && e.status.percent > 0 && e.status.percent < 100));
    assert.deepEqual(events.at(-1).status, loader.status());
    for (let i = 1; i < events.length; i += 1) assert.ok(events[i].at - events[i - 1].at >= 200, `events ${i - 1} and ${i} too close`);
  } finally {
    await stop(loader, fake);
  }
});

test('cancel in the middle stops and leaves no error', async () => {
  const fake = await fakeScryfall();
  fake.state.mode = 'cancel';
  const { loader, tmpFile } = newLoader(fake);
  try {
    assert.equal(loader.start(), true);
    await waitFor(() => loader.status().state === 'loading' && loader.status().percent > 0 && loader.status());
    loader.cancel();
    assert.deepEqual(loader.status(), { state: 'none', percent: 0, cards: 0, updated: '', error: '', source: '' });
    await sleep(800);
    assert.equal(fs.existsSync(tmpFile), false);
    assert.equal(loader.store(), null);
    assert.deepEqual(loader.status(), { state: 'none', percent: 0, cards: 0, updated: '', error: '', source: '' });
  } finally {
    await stop(loader, fake);
  }
});

test('a broken card file is cards.badFile', async () => {
  const fake = await fakeScryfall();
  fake.state.mode = 'bad';
  const { loader, dataFile, tmpFile } = newLoader(fake);
  try {
    assert.equal(loader.start(), true);
    await waitFor(() => loader.status().error === 'cards.badFile' && loader.status());
    assert.deepEqual(loader.status(), { state: 'none', percent: 0, cards: 0, updated: '', error: 'cards.badFile', source: '' });
    assert.equal(loader.store(), null);
    assert.equal(fs.existsSync(dataFile), false);
    assert.equal(fs.existsSync(tmpFile), false);
  } finally {
    await stop(loader, fake);
  }
});

test('a plain (not gzipped) JSON lines file works', async () => {
  const fake = await fakeScryfall();
  fake.state.mode = 'plain';
  const { loader } = newLoader(fake);
  try {
    assert.equal(loader.start(), true);
    await waitFor(() => loader.status().state === 'ready' && loader.status());
    assert.deepEqual(loader.status(), { state: 'ready', percent: 0, cards: 2, updated: '2026-01-02', error: '', source: 'scryfall' });
    assert.equal(loader.store().cards[0].name, 'Alpha Cat');
    assert.deepEqual(loader.store().rulings[0], { id: 'oracle-1', date: '2024-01-01', source: 'official', text: 'Meow counts.' });
  } finally {
    await stop(loader, fake);
  }
});

test('a cut-off gzip file is cards.badFile', async () => {
  const fake = await fakeScryfall();
  fake.state.mode = 'cut-gzip';
  const { loader, dataFile, tmpFile } = newLoader(fake);
  try {
    assert.equal(loader.start(), true);
    await waitFor(() => loader.status().error === 'cards.badFile' && loader.status());
    assert.deepEqual(loader.status(), { state: 'none', percent: 0, cards: 0, updated: '', error: 'cards.badFile', source: '' });
    assert.equal(loader.store(), null);
    assert.equal(fs.existsSync(dataFile), false);
    assert.equal(fs.existsSync(tmpFile), false);
  } finally {
    await stop(loader, fake);
  }
});

test('an unpacked file over the limit is cards.badFile', async () => {
  const fake = await fakeScryfall();
  fake.state.mode = 'huge';
  const { loader } = newLoader(fake, null, null, { maxUnpackedBytes: 512 });
  try {
    assert.equal(loader.start(), true);
    await waitFor(() => loader.status().error === 'cards.badFile' && loader.status());
    assert.deepEqual(loader.status(), { state: 'none', percent: 0, cards: 0, updated: '', error: 'cards.badFile', source: '' });
    assert.equal(loader.store(), null);
  } finally {
    await stop(loader, fake);
  }
});

test('a multi-byte character split over two chunks stays whole', async () => {
  const fake = await fakeScryfall();
  fake.state.mode = 'split';
  const { loader } = newLoader(fake);
  try {
    assert.equal(loader.start(), true);
    await waitFor(() => loader.status().state === 'ready' && loader.status());
    assert.equal(loader.store().cards[0].faces[0].type, 'Creature — Cat');
    assert.ok(!JSON.stringify(loader.store().cards).includes('�'));
  } finally {
    await stop(loader, fake);
  }
});

test('a bulk list over the limit is cards.badFile', async () => {
  const fake = await fakeScryfall();
  const { loader } = newLoader(fake, null, null, { maxListBytes: 32 });
  try {
    assert.equal(loader.start(), true);
    await waitFor(() => loader.status().error === 'cards.badFile' && loader.status());
    assert.deepEqual(loader.status(), { state: 'none', percent: 0, cards: 0, updated: '', error: 'cards.badFile', source: '' });
  } finally {
    await stop(loader, fake);
  }
});

test('HTTP 500 is cards.noNet', async () => {
  const fake = await fakeScryfall();
  fake.state.mode = '500';
  const { loader } = newLoader(fake);
  try {
    assert.equal(loader.start(), true);
    await waitFor(() => loader.status().error === 'cards.noNet' && loader.status());
    assert.deepEqual(loader.status(), { state: 'none', percent: 0, cards: 0, updated: '', error: 'cards.noNet', source: '' });
    assert.equal(loader.store(), null);
  } finally {
    await stop(loader, fake);
  }
});

test('a redirect to a foreign host is not followed and is cards.noNet', async () => {
  const fake = await fakeScryfall();
  fake.state.mode = 'redirect';
  const { loader } = newLoader(fake);
  try {
    assert.equal(loader.start(), true);
    await waitFor(() => loader.status().error === 'cards.noNet' && loader.status());
    assert.deepEqual(loader.status(), { state: 'none', percent: 0, cards: 0, updated: '', error: 'cards.noNet', source: '' });
  } finally {
    await stop(loader, fake);
  }
});

test('an update that fails leaves the old data usable', async () => {
  const fake = await fakeScryfall();
  const { loader, dataFile } = newLoader(fake);
  try {
    assert.equal(loader.start(), true);
    await waitFor(() => loader.status().state === 'ready' && loader.status());
    assert.equal(loader.status().updated, '2026-01-02');

    fake.state.mode = '500';
    fake.state.updated = '2026-02-01';
    assert.equal(loader.start(), true);
    await waitFor(() => loader.status().error === 'cards.noNet' && loader.status().state === 'ready' && loader.status());
    assert.deepEqual(loader.status(), { state: 'ready', percent: 0, cards: 2, updated: '2026-01-02', error: 'cards.noNet', source: 'scryfall' });
    assert.deepEqual(loader.store().info(), { cards: 2, rulings: 2, updated: '2026-01-02' });
    assert.ok(fs.existsSync(dataFile));

    fake.state.mode = 'ok';
    assert.equal(loader.start(), true);
    await waitFor(() => loader.status().state === 'ready' && loader.status().updated === '2026-02-01' && loader.status());
    assert.equal(loader.status().error, '');
  } finally {
    await stop(loader, fake);
  }
});

test('start twice while running does nothing the second time', async () => {
  const fake = await fakeScryfall();
  fake.state.mode = 'slow';
  const { loader } = newLoader(fake);
  try {
    assert.equal(loader.start(), true);
    assert.equal(loader.start(), false);
    assert.equal(loader.start(), false);
    await waitFor(() => loader.status().state === 'ready' && loader.status());
    fake.state.mode = 'ok';
    assert.equal(loader.start(), true);
    await waitFor(() => loader.status().state === 'ready' && loader.status());
    assert.equal(loader.status().cards, 2);
  } finally {
    await stop(loader, fake);
  }
});

test('a redirect to an allowed host is followed', async () => {
  const fake = await fakeScryfall();
  fake.state.mode = 'redirect-ok';
  const { loader } = newLoader(fake);
  try {
    assert.equal(loader.start(), true);
    await waitFor(() => loader.status().state === 'ready' && loader.status());
    assert.equal(loader.status().cards, 2);
  } finally {
    await stop(loader, fake);
  }
});

test('existing data is ready at once and a leftover work file is deleted', async () => {
  const fake = await fakeScryfall();
  const first = newLoader(fake);
  let second = null;
  try {
    assert.equal(first.loader.start(), true);
    await waitFor(() => first.loader.status().state === 'ready' && first.loader.status());
    first.loader.close();
    fs.writeFileSync(first.tmpFile, 'leftover');
    second = newLoader(fake, null, first.dir).loader;
    assert.equal(fs.existsSync(first.tmpFile), false);
    assert.deepEqual(second.status(), { state: 'ready', percent: 0, cards: 2, updated: '2026-01-02', error: '', source: 'scryfall' });
  } finally {
    if (second) second.close();
    await stop(first.loader, fake);
  }
});

test('remove deletes the data', async () => {
  const fake = await fakeScryfall();
  const { loader, dataFile, tmpFile } = newLoader(fake);
  try {
    assert.equal(loader.start(), true);
    await waitFor(() => loader.status().state === 'ready' && loader.status());
    assert.ok(fs.existsSync(dataFile));
    loader.remove();
    assert.deepEqual(loader.status(), { state: 'none', percent: 0, cards: 0, updated: '', error: '', source: '' });
    assert.equal(loader.store(), null);
    assert.equal(fs.existsSync(dataFile), false);
    assert.equal(fs.existsSync(tmpFile), false);
    loader.remove();
    assert.equal(loader.status().state, 'none');
  } finally {
    await stop(loader, fake);
  }
});
