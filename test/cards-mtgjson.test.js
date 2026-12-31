// The second card source (MTGJSON AtomicCards): streaming reader, loader,
// store source and German search. Small made-up data, a local server on
// 127.0.0.1, no internet.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { mtgjsonParser, parseAtomicEntry } = require('../server/extras/cards/parse');
const { createWriter, openStore } = require('../server/extras/cards/store');
const { makeLoader } = require('../server/extras/cards/load');
const { register } = require('../server/extras/cards/routes');
const events = require('../server/extras/cards/events');

const ID_FIRE = '11111111-1111-4111-8111-111111111111';
const ID_TWIN_A = '22222222-2222-4222-8222-222222222222';
const ID_TWIN_B = '33333333-3333-4333-8333-333333333333';
const ID_LUCKY = '44444444-4444-4444-8444-444444444444';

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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fortyfall-mtgjson-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

// Small made-up AtomicCards content, as the real file is built.
function atomicData() {
  return {
    meta: { date: '2026-12-30', version: 'made-up' },
    data: {
      'Fire // Ice': [
        {
          name: 'Fire // Ice',
          faceName: 'Fire',
          layout: 'split',
          manaCost: '{1}{R}',
          type: 'Instant',
          text: 'Fire deals 2 damage to any target.',
          keywords: ['Flying'],
          identifiers: { scryfallOracleId: ID_FIRE },
          foreignData: [
            { language: 'Spanish', name: 'Fuego', type: 'Instant', text: 'Texto.' },
            { language: 'German', name: 'Feuer // Eis', faceName: 'Feuer', type: 'Zauber', text: 'Feuer macht 2 Schaden.' },
          ],
          rulings: [{ date: '2024-01-01', text: 'Fire ruling.' }],
        },
        { name: 'Ghost Face', layout: 'split', type: 'Instant', text: 'No oracle id.' },
        {
          name: 'Fire // Ice',
          faceName: 'Ice',
          layout: 'split',
          manaCost: '{1}{U}',
          type: 'Instant',
          text: 'Counter target spell.',
          keywords: ['Flash'],
          identifiers: { scryfallOracleId: ID_FIRE },
          foreignData: [
            { language: 'German', name: 'Eis' },
          ],
          rulings: [{ date: '2024-01-01', text: 'Fire ruling.' }],
        },
      ],
      'Twin Card': [
        {
          name: 'Twin Card',
          layout: 'normal',
          type: 'Creature — Twin',
          text: 'First twin.',
          power: '1',
          toughness: '1',
          identifiers: { scryfallOracleId: ID_TWIN_A },
        },
        {
          name: 'Twin Card',
          layout: 'normal',
          type: 'Creature — Twin',
          text: 'Second twin.',
          power: '3',
          toughness: '3',
          identifiers: { scryfallOracleId: ID_TWIN_B },
        },
      ],
      'Lucky Cat': [
        {
          name: 'Lucky Cat',
          layout: 'normal',
          type: 'Creature — Cat',
          text: 'Meow.',
          power: 2,
          toughness: '2',
          keywords: ['Kitten'],
          identifiers: { scryfallOracleId: ID_LUCKY },
          foreignData: [
            { language: 'German', name: 'Glückskatze', type: 'Kreatur — Katze', text: 'Miau.' },
          ],
        },
      ],
      'Ghost Card': [
        { name: 'Ghost Card', layout: 'normal', type: 'Instant', text: 'Boo.' },
      ],
    },
  };
}

// Feed byte chunks through a streaming decoder (like the worker does), so a
// multi-byte character can be split between two chunks.
function runParser(chunks) {
  const entries = [];
  const metas = [];
  const parser = mtgjsonParser(
    (name, faces) => entries.push([name, faces]),
    (meta) => metas.push(meta),
  );
  const decoder = new TextDecoder();
  for (const chunk of chunks) parser.push(decoder.decode(chunk, { stream: true }));
  parser.push(decoder.decode());
  parser.end();
  return { entries, metas, date: parser.date };
}

test('mtgjson parser: every byte border of a small sample gives the same entries', () => {
  const sample = {
    meta: { date: '2026-12-30', version: '1' },
    data: {
      'Fire // Ice': [
        {
          name: 'Fire // Ice',
          faceName: 'Fire',
          type: 'Instant',
          text: 'Brackets [x] {y} "quote" \\ slash\nline\tü 🐱 Glück ]}',
          identifiers: { scryfallOracleId: ID_FIRE },
        },
      ],
      Second: [
        { name: 'Second', type: 'Creature', text: '{} \\ " []', identifiers: { scryfallOracleId: ID_LUCKY } },
      ],
    },
  };
  const buf = Buffer.from(JSON.stringify(sample), 'utf8');
  const expected = Object.entries(sample.data);

  const whole = runParser([buf]);
  assert.deepEqual(whole.entries, expected);
  assert.equal(whole.date, '2026-12-30');
  assert.deepEqual(whole.metas, [sample.meta]);

  // One cut at every byte position, and one byte at a time.
  for (let at = 0; at <= buf.length; at += 1) {
    const split = runParser([buf.subarray(0, at), buf.subarray(at)]);
    assert.deepEqual(split.entries, expected, `cut at byte ${at}`);
    assert.equal(split.date, '2026-12-30', `cut at byte ${at}`);
  }
  const singles = [];
  for (let i = 0; i < buf.length; i += 1) singles.push(buf.subarray(i, i + 1));
  assert.deepEqual(runParser(singles).entries, expected);
});

test('mtgjson parser: escapes split over chunks are read whole', () => {
  // The raw file text has \\uXXXX escapes (also in the name) and \" and \\.
  const text = '{"meta":{"date":"2026-12-30"},"data":{"Gl\\u00fcck":[{"name":"Gl\\u00fcck","type":"Creature","text":"\\u00fc \\ud83d\\udc31 \\"x\\" \\\\ [] {}"}]}}';
  const buf = Buffer.from(text, 'utf8');
  const expected = [[
    'Glück',
    [{
      name: 'Glück',
      type: 'Creature',
      text: 'ü 🐱 "x" \\ [] {}',
    }],
  ]];
  for (let at = 0; at <= buf.length; at += 1) {
    const split = runParser([buf.subarray(0, at), buf.subarray(at)]);
    assert.deepEqual(split.entries, expected, `cut at byte ${at}`);
  }
});

test('mtgjson parser: broken data is cards.badFile', () => {
  const badTexts = [
    '',
    '{',
    '{"meta":{}}',
    '{"meta":{},"data":{}}',
    '{"meta":{},"data":{"A":{}}}',
    `${JSON.stringify(atomicData()).slice(0, 80)}`,
    `${JSON.stringify(atomicData())}x`,
    '[{"not":"atomic"}]',
  ];
  for (const text of badTexts) {
    assert.throws(
      () => runParser([Buffer.from(text, 'utf8')]),
      { message: 'cards.badFile' },
      text.slice(0, 40),
    );
  }
});

test('mtgjson conversion: split card with German, two cards under one name', () => {
  const data = atomicData().data;

  const fire = parseAtomicEntry('Fire // Ice', data['Fire // Ice']);
  assert.equal(fire.cards.length, 1);
  assert.deepEqual(fire.cards[0], {
    id: ID_FIRE,
    sid: '',
    name: 'Fire // Ice',
    layout: 'split',
    setType: '',
    keywords: ['Flying', 'Flash'],
    faces: [
      {
        name: 'Fire', mana: '{1}{R}', type: 'Instant',
        text: 'Fire deals 2 damage to any target.',
        power: '', toughness: '', loyalty: '', defense: '',
        artist: '', image: '',
        de: { name: 'Feuer', type: 'Zauber', text: 'Feuer macht 2 Schaden.' },
      },
      {
        name: 'Ice', mana: '{1}{U}', type: 'Instant',
        text: 'Counter target spell.',
        power: '', toughness: '', loyalty: '', defense: '',
        artist: '', image: '',
        de: { name: 'Eis', type: '', text: '' },
      },
    ],
  });
  // The same ruling on both faces is kept once, with an empty source.
  assert.deepEqual(fire.rulings, [
    { id: ID_FIRE, date: '2024-01-01', source: '', text: 'Fire ruling.' },
  ]);

  // Two entries under one name with another oracle id are two cards.
  const twins = parseAtomicEntry('Twin Card', data['Twin Card']);
  assert.deepEqual(twins.cards.map((card) => card.id), [ID_TWIN_A, ID_TWIN_B]);
  assert.deepEqual(twins.cards.map((card) => card.name), ['Twin Card', 'Twin Card']);
  assert.equal(twins.cards[0].faces[0].text, 'First twin.');
  assert.equal(twins.cards[1].faces[0].text, 'Second twin.');
  assert.equal('de' in twins.cards[0].faces[0], false);

  // Entries without an oracle id are skipped, in a group and on their own.
  assert.deepEqual(parseAtomicEntry('Ghost Card', data['Ghost Card']), { cards: [], rulings: [] });

  // A number power becomes its text, and a German name without faceName
  // is taken from the German entry's name.
  const lucky = parseAtomicEntry('Lucky Cat', data['Lucky Cat']);
  assert.equal(lucky.cards[0].faces[0].power, '2');
  assert.deepEqual(lucky.cards[0].faces[0].de, {
    name: 'Glückskatze', type: 'Kreatur — Katze', text: 'Miau.',
  });

  // Without faceName, a split face takes its part of the full name.
  const noFaceNames = parseAtomicEntry('Left // Right', [
    { name: 'Left // Right', layout: 'split', type: 'Instant', identifiers: { scryfallOracleId: ID_FIRE } },
    { name: 'Left // Right', layout: 'split', type: 'Instant', identifiers: { scryfallOracleId: ID_FIRE } },
  ]);
  assert.deepEqual(noFaceNames.cards[0].faces.map((face) => face.name), ['Left', 'Right']);
});

// A local stand-in for the MTGJSON file download.
async function fakeMtgjson(t, body) {
  const state = { headers: null, hits: 0, body };
  const srv = http.createServer((req, res) => {
    state.headers = req.headers;
    state.hits += 1;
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

function mtgLoader(dir, fake) {
  return makeLoader({ dir, mtgjsonSource: fake.url, hosts: ['127.0.0.1'] });
}

test('loader: AtomicCards download stores the source, German search works, restart keeps it', async (t) => {
  const dir = tempDir(t);
  const fake = await fakeMtgjson(t, zlib.gzipSync(JSON.stringify(atomicData())));
  const loader = mtgLoader(dir, fake);
  let second = null;
  try {
    assert.deepEqual(loader.status(), {
      state: 'none', percent: 0, cards: 0, updated: '', error: '', source: '',
    });

    // An unknown source starts nothing and changes nothing. Only
    // { source: '<kind>' } counts: no plain string and no address.
    assert.equal(loader.start({ source: 'bogus' }), false);
    assert.equal(loader.start('mtgjson'), false);
    assert.equal(loader.start({ source: 'https://example.com/AtomicCards.json.gz' }), false);
    assert.deepEqual(loader.status(), {
      state: 'none', percent: 0, cards: 0, updated: '', error: '', source: '',
    });

    assert.equal(loader.start({ source: 'mtgjson' }), true);
    await waitFor(() => loader.status().state === 'ready' || loader.status().error);
    assert.deepEqual(loader.status(), {
      state: 'ready', percent: 0, cards: 4, updated: '2026-12-30', error: '', source: 'mtgjson',
    });
    assert.equal(fake.state.headers['user-agent'], 'Fortyfall');

    const store = loader.store();
    assert.deepEqual(store.info(), {
      cards: 4, rulings: 1, updated: '2026-12-30', source: 'mtgjson',
    });
    assert.deepEqual(store.rulings(ID_FIRE), [
      { id: ID_FIRE, date: '2024-01-01', source: '', text: 'Fire ruling.' },
    ]);
    assert.equal(store.card(ID_FIRE).faces[0].de.name, 'Feuer');
    assert.equal(store.card(ID_FIRE).faces[0].image, '');

    assert.deepEqual(store.search('Glueck'), [
      { id: ID_LUCKY, name: 'Lucky Cat', type: 'Creature — Cat', de: 'Glückskatze' },
    ]);
    assert.deepEqual(store.search('Gluck'), store.search('Glueck'));
    assert.deepEqual(store.search('Feuer'), [
      { id: ID_FIRE, name: 'Fire // Ice', type: 'Instant', de: 'Feuer // Eis' },
    ]);
    assert.deepEqual(store.search('Lucky'), [
      { id: ID_LUCKY, name: 'Lucky Cat', type: 'Creature — Cat' },
    ]);

    // The stored source is still there after a restart (a new loader).
    loader.close();
    second = mtgLoader(dir, fake);
    assert.deepEqual(second.status(), {
      state: 'ready', percent: 0, cards: 4, updated: '2026-12-30', error: '', source: 'mtgjson',
    });
    second.close();
    second = null;
  } finally {
    loader.close();
    if (second) second.close();
  }
});

test('loader: a plain (not gzipped) AtomicCards file works too', async (t) => {
  const dir = tempDir(t);
  const fake = await fakeMtgjson(t, Buffer.from(JSON.stringify(atomicData()), 'utf8'));
  const loader = mtgLoader(dir, fake);
  try {
    assert.equal(loader.start({ source: 'mtgjson' }), true);
    await waitFor(() => loader.status().state === 'ready' || loader.status().error);
    assert.deepEqual(loader.status(), {
      state: 'ready', percent: 0, cards: 4, updated: '2026-12-30', error: '', source: 'mtgjson',
    });
  } finally {
    loader.close();
  }
});

test('loader: an mtgjson update that fails leaves the old data usable', async (t) => {
  const dir = tempDir(t);
  const good = zlib.gzipSync(JSON.stringify(atomicData()));
  const fake = await fakeMtgjson(t, good);
  const loader = mtgLoader(dir, fake);
  try {
    assert.equal(loader.start({ source: 'mtgjson' }), true);
    await waitFor(() => loader.status().state === 'ready' || loader.status().error);
    assert.equal(loader.status().source, 'mtgjson');

    fake.state.body = good.subarray(0, good.length - 12);
    assert.equal(loader.start({ source: 'mtgjson' }), true);
    await waitFor(() => loader.status().error);
    assert.deepEqual(loader.status(), {
      state: 'ready', percent: 0, cards: 4, updated: '2026-12-30',
      error: 'cards.badFile', source: 'mtgjson',
    });
    assert.deepEqual(loader.store().search('Glueck'), [
      { id: ID_LUCKY, name: 'Lucky Cat', type: 'Creature — Cat', de: 'Glückskatze' },
    ]);
    assert.equal(fs.existsSync(path.join(dir, 'cards.new.sqlite')), false);
  } finally {
    loader.close();
  }
});

test('loader: a cut-off AtomicCards file is cards.badFile and leaves nothing', async (t) => {
  const dir = tempDir(t);
  const gz = zlib.gzipSync(JSON.stringify(atomicData()));
  const fake = await fakeMtgjson(t, gz.subarray(0, gz.length - 12));
  const loader = mtgLoader(dir, fake);
  try {
    assert.equal(loader.start({ source: 'mtgjson' }), true);
    await waitFor(() => loader.status().error);
    assert.deepEqual(loader.status(), {
      state: 'none', percent: 0, cards: 0, updated: '', error: 'cards.badFile', source: '',
    });
    assert.equal(loader.store(), null);
    assert.equal(fs.existsSync(path.join(dir, 'cards.sqlite')), false);
    assert.equal(fs.existsSync(path.join(dir, 'cards.new.sqlite')), false);
  } finally {
    loader.close();
  }
});

test('pictures: an mtgjson card answers 404 and the internet is never asked', async (t) => {
  const dir = tempDir(t);
  const file = path.join(dir, 'cards.db');
  const writer = createWriter(file);
  // Even a card that (wrongly) carries a picture address gets no download.
  writer.addCard({
    id: ID_LUCKY, sid: '', name: 'Lucky Cat', layout: 'normal', setType: '', keywords: [],
    faces: [{
      name: 'Lucky Cat', mana: '', type: 'Creature — Cat', text: 'Meow.',
      power: '2', toughness: '2', loyalty: '', defense: '', artist: '',
      image: 'https://cards.scryfall.io/lucky.jpg',
    }],
  });
  writer.finish({ updated: '2026-12-30', source: 'mtgjson' });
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
    getStatus: () => ({ source: 'mtgjson' }),
    images: {
      get(url, name) {
        imageCalls.push({ url, name });
        return '/nowhere.jpg';
      },
    },
  });

  const res = {
    code: null,
    body: null,
    set() { return this; },
    status(code) { this.code = code; return this; },
    json(body) { this.body = body; return this; },
    sendFile() { this.sent = true; },
  };
  await handlers.get('/api/cards/image/:id/:face')(
    { params: { id: ID_LUCKY, face: '0' } },
    res,
  );
  assert.equal(res.code, 404);
  assert.deepEqual(res.body, { error: 'cards.notFound' });
  assert.deepEqual(imageCalls, []);
});

test('events: start takes { source }, unknown is err.notPossible, guests are refused first', async () => {
  const starts = [];
  const loader = {
    start(arg) { starts.push(arg); return true; },
    cancel() {},
    status() {
      return { state: 'loading', percent: 0, cards: 0, updated: '', error: '', source: 'mtgjson' };
    },
  };
  const io = {
    connection: null,
    on(event, fn) { this.connection = fn; },
    of() { return { sockets: new Map() }; },
  };
  events.register(io, {
    loader,
    removeCards: () => {},
    cast: { show: async () => ({ ok: true }), hide: () => ({ ok: true }), clear: () => {}, current: () => null },
  });

  function socket(isAdmin) {
    const s = {
      data: { isAdmin },
      handlers: {},
      on(event, fn) { this.handlers[event] = fn; },
      emit() {},
    };
    io.connection(s);
    return s;
  }
  function emit(s, event, data) {
    return new Promise((resolve) => s.handlers[event](data, resolve));
  }

  const guest = socket(false);
  const admin = socket(true);

  assert.deepEqual(await emit(guest, 'admin:cardsStart', { source: 'mtgjson' }), { error: 'err.noAdmin' });
  assert.deepEqual(await emit(guest, 'admin:cardsStart', { source: 'bogus' }), { error: 'err.noAdmin' });
  assert.deepEqual(starts, []);

  assert.deepEqual(await emit(admin, 'admin:cardsStart', { source: 'bogus' }), { error: 'err.notPossible' });
  // Only an object with the field `source` counts; a plain string starts nothing.
  assert.deepEqual(await emit(admin, 'admin:cardsStart', 'mtgjson'), { error: 'err.notPossible' });
  assert.deepEqual(starts, []);

  const missing = await emit(admin, 'admin:cardsStart', {});
  assert.equal(missing.ok, true);
  assert.equal(missing.status.source, 'mtgjson');
  assert.deepEqual(starts, [{ source: 'scryfall' }]);

  const mtg = await emit(admin, 'admin:cardsStart', { source: 'mtgjson' });
  assert.equal(mtg.ok, true);
  assert.deepEqual(starts, [{ source: 'scryfall' }, { source: 'mtgjson' }]);

  const both = await emit(admin, 'admin:cardsStart', { source: 'both' });
  assert.equal(both.ok, true);
  assert.deepEqual(starts, [{ source: 'scryfall' }, { source: 'mtgjson' }, { source: 'both' }]);
});
