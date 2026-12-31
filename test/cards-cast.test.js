// Showing a card or word on the dashboard (server/extras/cards/cast.js), the two card
// settings, and the words in the search routes. Small made-up data, no internet.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { makeCast } = require('../server/extras/cards/cast');
const { register, searchWords } = require('../server/extras/cards/routes');
const events = require('../server/extras/cards/events');
const coreState = require('../server/core/state');
const { store, freshState, completeState, newPlayer, newSession, SCHEMA } = coreState;
const host = require('../server/core/host');
const adminEvents = require('../server/core/events/admin');
const { sockets } = require('../server/core/clients');
const { createWriter } = require('../server/extras/cards/store');

const CARD_ID = '11111111-1111-4111-8111-111111111111';
const WORDS = [
  { id: 'flying', name: 'Flying', de: 'Fliegend' },
  { id: 'create', name: 'Create', common: true, forms: ['Created'] },
  { id: 'test-card-word', name: 'Testword' },
];
const GM = { gm: true, by: '', byId: null, key: 'gm' };
const ADA = { id: 'p1', name: 'Ada' };
const BO = { id: 'p2', name: 'Bo' };

// A cast with a made-up store, a clock and timers that only run when the test fires them.
function setupCast(extraDeps = {}) {
  const features = { cards: true, cast: null };
  const settings = { cardShowSec: 0, cardCommonWords: false };
  const cards = new Map([[CARD_ID, { id: CARD_ID, name: 'Test Card', faces: [{ name: 'Test Card', text: '' }] }]]);
  const state = { now: 1700000000000, displays: 1, broadcasts: 0 };
  const timers = [];
  const cast = makeCast({
    getStore: () => ({ card: (id) => cards.get(id) || null }),
    words: WORDS,
    features,
    getSettings: () => settings,
    getDisplays: () => state.displays,
    broadcast: () => { state.broadcasts += 1; },
    now: () => state.now,
    setTimer: (fn, ms) => {
      const timer = { fn, ms, cleared: false, unrefed: false, unref() { this.unrefed = true; } };
      timers.push(timer);
      return timer;
    },
    clearTimer: (timer) => { timer.cleared = true; },
    ...extraDeps,
  });
  return { cast, features, settings, cards, state, timers };
}

test('cast: a card by the game master, then a word by a player replaces it', async () => {
  const { cast, features, state } = setupCast();
  assert.deepEqual(await cast.show({ kind: 'card', id: CARD_ID }, GM), {
    ok: true,
    cast: { seq: 1, kind: 'card', id: CARD_ID, name: 'Test Card', by: '', byId: null, until: 0 },
  });
  assert.deepEqual(features.cast, { seq: 1, kind: 'card', id: CARD_ID, name: 'Test Card', by: '', byId: null, until: 0 });
  assert.equal(state.broadcasts, 1);

  const shown = await cast.show({ kind: 'word', id: 'flying' }, ADA);
  assert.equal(shown.ok, true);
  assert.deepEqual(features.cast, { seq: 2, kind: 'word', id: 'flying', name: 'Flying', by: 'Ada', byId: 'p1', until: 0 });
  assert.equal(state.broadcasts, 2);
});

test('cast: tooFast within 3 seconds per person, noDash without a dashboard, notFound and bad asks', async () => {
  const { cast, features, state } = setupCast();
  assert.equal((await cast.show({ kind: 'word', id: 'flying' }, GM)).ok, true);
  assert.deepEqual(await cast.show({ kind: 'card', id: CARD_ID }, GM), { error: 'cards.tooFast' });
  assert.equal(features.cast.seq, 1, 'the shown thing stays');
  assert.deepEqual(await cast.show({ kind: 'card', id: 'unknown' }, GM), { error: 'cards.notFound' });
  state.now += 2999;
  assert.deepEqual(await cast.show({ kind: 'card', id: CARD_ID }, GM), { error: 'cards.tooFast' });
  state.now += 1; // exactly 3 seconds after the last one
  assert.equal((await cast.show({ kind: 'card', id: CARD_ID }, GM)).ok, true);
  assert.equal(features.cast.seq, 2, 'only successful showings count up');
  // Another person is not held back by the game master.
  assert.equal((await cast.show({ kind: 'word', id: 'flying' }, ADA)).ok, true);

  assert.deepEqual(await cast.show({ kind: 'thing', id: 'flying' }, BO), { error: 'err.notPossible' });
  assert.deepEqual(await cast.show({ kind: 'word', id: '' }, BO), { error: 'err.notPossible' });
  assert.deepEqual(await cast.show({ kind: 'word', id: 42 }, BO), { error: 'err.notPossible' });
  assert.deepEqual(await cast.show({}, BO), { error: 'err.notPossible' });
  assert.deepEqual(await cast.show({ kind: 'word', id: 'nope' }, BO), { error: 'cards.notFound' });

  // Without a dashboard the ask fails and does not use up the 3 seconds.
  state.displays = 0;
  state.now += 3000;
  assert.deepEqual(await cast.show({ kind: 'word', id: 'flying' }, BO), { error: 'cards.noDash' });
  state.displays = 1;
  assert.equal((await cast.show({ kind: 'word', id: 'flying' }, BO)).ok, true);
});

test('cast: common words only with the setting, and nothing without the feature', async () => {
  const { cast, features, settings } = setupCast();
  assert.deepEqual(await cast.show({ kind: 'word', id: 'create' }, GM), { error: 'cards.notFound' });
  settings.cardCommonWords = true;
  assert.equal((await cast.show({ kind: 'word', id: 'create' }, GM)).ok, true);
  assert.equal(features.cast.name, 'Create');
  features.cards = false;
  assert.deepEqual(await cast.show({ kind: 'word', id: 'flying' }, ADA), { error: 'cards.notFound' });
  assert.deepEqual(await cast.show({ kind: 'card', id: CARD_ID }, ADA), { error: 'cards.notFound' });
});

test('cast: in a game of the other games, nothing is shown', async () => {
  const { cast } = setupCast({ getModeGame: () => 'other' });
  assert.deepEqual(await cast.show({ kind: 'word', id: 'flying' }, GM), { error: 'err.notPossible' });
});

test('cast: the timer uses the setting at the moment of showing and ends it', async () => {
  const { cast, features, settings, state, timers } = setupCast();
  settings.cardShowSec = 30;
  const at = state.now;
  await cast.show({ kind: 'card', id: CARD_ID }, GM);
  assert.equal(features.cast.until, at + 30000);
  assert.equal(timers.length, 1);
  assert.equal(timers[0].ms, 30000);
  assert.equal(timers[0].unrefed, true, 'the timer must not keep the process alive');

  // The setting changes afterwards: the shown thing keeps its time, the next one uses the new one.
  settings.cardShowSec = 300;
  state.now += 4000;
  await cast.show({ kind: 'word', id: 'flying' }, ADA);
  assert.equal(features.cast.until, state.now + 300000);
  assert.equal(timers[0].cleared, true, 'the old timer is gone');
  timers[0].fn(); // a stale timer must not end the new showing
  assert.equal(features.cast.kind, 'word');
  const broadcasts = state.broadcasts;
  timers[1].fn();
  assert.equal(features.cast, null);
  assert.equal(state.broadcasts, broadcasts + 1);
  timers[1].fn(); // firing again does nothing
  assert.equal(features.cast, null);
});

test('cast: a player hides only their own, the game master always; clear ends it all', async () => {
  const { cast, features, state } = setupCast();
  await cast.show({ kind: 'word', id: 'flying' }, ADA);
  assert.deepEqual(cast.hide(BO), { error: 'err.notPossible' });
  assert.equal(features.cast.byId, 'p1', 'still shown');
  assert.deepEqual(cast.hide(ADA), { ok: true });
  assert.equal(features.cast, null);
  const broadcasts = state.broadcasts;
  assert.deepEqual(cast.hide(ADA), { ok: true }, 'hiding nothing is fine');
  assert.equal(state.broadcasts, broadcasts, 'and sends nothing');

  state.now += 3000;
  await cast.show({ kind: 'word', id: 'flying' }, ADA);
  assert.deepEqual(cast.hide(GM), { ok: true });
  assert.equal(features.cast, null);

  await cast.show({ kind: 'word', id: 'flying' }, GM);
  assert.deepEqual(cast.hide(ADA), { error: 'err.notPossible' }, 'a player cannot hide the game master\u2019s');
  cast.clear();
  assert.equal(features.cast, null);
});

test('cast: when the last dashboard leaves, the shown thing stays until its time is over', async () => {
  const { cast, features, state } = setupCast();
  await cast.show({ kind: 'word', id: 'flying' }, GM);
  state.displays = 0;
  assert.equal(features.cast.kind, 'word');
});

// ---------- the settings ----------

function setupSettings() {
  const handlers = {};
  const base = freshState().settings;
  const mode = (id, life) => ({ id, name: id, life, shared: false, goal: null, steps: [1, 5], cmdLethal: 21, parts: { ...base.parts }, opts: { ...base.opts } });
  const formats = host.formats;
  host.formats = [mode('commander', 40), mode('duel', 20), { id: 'custom', name: 'Custom life total', life: null }];
  store.state = freshState();
  adminEvents({
    io: { emit() {} },
    adminOn: (name, fn) => { handlers[name] = fn; },
    removePlayer() {},
    logEvent() {},
    hostSettings: () => ({ error: null, apply() {} }),
  });
  return { settings: handlers['admin:settings'], restore: () => { host.formats = formats; } };
}

test('cardShowSec and cardCommonWords: defaults, setting, refusal changes nothing, no rule of a mode', () => {
  const { settings, restore } = setupSettings();
  try {
    assert.equal(store.state.schema, SCHEMA);
    assert.equal(store.state.settings.cardShowSec, 120);
    assert.equal(store.state.settings.cardCommonWords, false);
    assert.equal(settings({ format: 'duel' }), undefined);
    assert.equal(settings({ cardShowSec: 30 }), undefined);
    assert.equal(store.state.settings.cardShowSec, 30);
    assert.equal(store.state.settings.format, 'duel', 'the show time is not a rule of a mode');
    assert.equal(settings({ cardShowSec: 45, cardCommonWords: true }), 'err.notPossible');
    assert.equal(store.state.settings.cardShowSec, 30, 'a refused message changes nothing');
    assert.equal(store.state.settings.cardCommonWords, false);
    assert.equal(settings({ cardShowSec: '60' }), 'err.notPossible', 'only the numbers of the list count');
    for (const sec of [60, 300, 0, 120]) {
      assert.equal(settings({ cardShowSec: sec }), undefined);
      assert.equal(store.state.settings.cardShowSec, sec);
    }
    assert.equal(settings({ cardCommonWords: true }), undefined);
    assert.equal(store.state.settings.cardCommonWords, true);
    assert.equal(store.state.settings.format, 'duel', 'common words are not a rule of a mode either');
    assert.equal(settings({ cardCommonWords: 0 }), undefined);
    assert.equal(store.state.settings.cardCommonWords, false);
  } finally {
    restore();
  }
});

test('cardShowSec and cardCommonWords: an old saved game gets the defaults, a wrong value falls back', () => {
  const mode = (settings) => completeState({ ...freshState(), settings }).settings;
  assert.equal(mode({}).cardShowSec, 120);
  assert.equal(mode({}).cardCommonWords, false);
  assert.equal(mode({ cardShowSec: 300, cardCommonWords: true }).cardShowSec, 300);
  assert.equal(mode({ cardShowSec: 300, cardCommonWords: true }).cardCommonWords, true);
  assert.equal(mode({ cardShowSec: 0 }).cardShowSec, 0);
  assert.equal(mode({ cardShowSec: 99 }).cardShowSec, 120);
  assert.equal(mode({ cardShowSec: '60' }).cardShowSec, 120);
  const old = JSON.parse(JSON.stringify(freshState()));
  delete old.settings.cardShowSec;
  delete old.settings.cardCommonWords;
  assert.equal(completeState(old).settings.cardShowSec, 120);
  assert.equal(completeState(old).settings.cardCommonWords, false);
});

test('a new session ends a shown card or word', () => {
  const formats = host.features;
  host.features = { cards: true, cast: { seq: 1, kind: 'word', id: 'flying', name: 'Flying', by: '', byId: null, until: 0 } };
  try {
    newSession(freshState());
    assert.equal(host.features.cast, null);
  } finally {
    host.features = formats;
  }
});

// ---------- the word search ----------

const SEARCH_ENTRIES = [
  { id: 'strike', name: 'Strike' },
  { id: 'double-strike', name: 'Double strike' },
  { id: 'first-strike', name: 'First strike' },
  { id: 'create', name: 'Create', common: true, forms: ['Created'] },
  { id: 'luck', name: 'Luck', de: 'Glück' },
  { id: 'bestow', name: 'Bestow', de: 'Göttergabe' },
  ...'abcdefghijkl'.split('').map((c) => ({ id: `tag-${c}`, name: `Tagword ${c}` })),
];

test('word search: English and German, case and accents ignored, prefix hits first', () => {
  assert.deepEqual(searchWords(SEARCH_ENTRIES, 'strike'), ['strike', 'double-strike', 'first-strike']);
  assert.deepEqual(searchWords(SEARCH_ENTRIES, 'STRIKE'), ['strike', 'double-strike', 'first-strike']);
  assert.deepEqual(searchWords(SEARCH_ENTRIES, 'dou'), ['double-strike']);
  assert.deepEqual(searchWords(SEARCH_ENTRIES, 'trike'), ['double-strike', 'first-strike', 'strike'], 'in-the-word hits only, by name');
  assert.deepEqual(searchWords(SEARCH_ENTRIES, 'gluck'), ['luck']);
  assert.deepEqual(searchWords(SEARCH_ENTRIES, 'Glück'), ['luck']);
  assert.deepEqual(searchWords(SEARCH_ENTRIES, 'glueck'), ['luck'], 'typed the German way');
  assert.deepEqual(searchWords(SEARCH_ENTRIES, 'gottergabe'), ['bestow']);
  assert.deepEqual(searchWords(SEARCH_ENTRIES, 'goettergabe'), ['bestow']);
  assert.deepEqual(searchWords(SEARCH_ENTRIES, ''), []);
  assert.deepEqual(searchWords(SEARCH_ENTRIES, 'zzz'), []);
});

test('word search: common words only with the setting, at most 10 ids', () => {
  assert.deepEqual(searchWords(SEARCH_ENTRIES, 'crea'), []);
  assert.deepEqual(searchWords(SEARCH_ENTRIES, 'crea', { common: true }), ['create']);
  assert.deepEqual(searchWords(SEARCH_ENTRIES, 'created', { common: true }), ['create']);
  assert.deepEqual(searchWords(SEARCH_ENTRIES, 'created'), []);
  const hits = searchWords(SEARCH_ENTRIES, 'tagword');
  assert.equal(hits.length, 10);
  assert.deepEqual(hits, 'abcdefghij'.split('').map((c) => `tag-${c}`));
});

// ---------- the words in the routes ----------

function routeCard() {
  return {
    id: CARD_ID, sid: 'sid-1', name: 'Test Card', layout: 'normal', setType: 'expansion',
    keywords: ['Double strike'],
    faces: [{ name: 'Test Card', text: 'Flying. Destroy target. (Hexproof)' }],
  };
}

// The route handlers of a fake app, called with made-up req and res objects.
function routeHandlers(common) {
  const handlers = new Map();
  const app = {
    get: (path, handler) => handlers.set(path, handler),
    use: () => {},
  };
  register(app, {
    getStore: () => ({
      search: async () => [{ id: CARD_ID, name: 'Test Card', type: 'Creature' }],
      card: async () => routeCard(),
      rulings: async () => [],
    }),
    getStatus: () => ({}),
    images: { get: async () => null },
    getSettings: () => ({ cardCommonWords: common.value }),
  });
  return handlers;
}

async function callHandler(handlers, path, req) {
  const res = {
    code: null,
    body: null,
    set() { return this; },
    status(code) { this.code = code; return this; },
    json(body) { this.body = body; return this; },
    sendFile() { this.sent = true; },
  };
  await handlers.get(path)({ ip: '127.0.0.1', socket: {}, ...req }, res);
  assert.equal(res.code, 200, path);
  return res.body;
}

test('routes: search and card carry the words, common ones only with the setting', async () => {
  const common = { value: false };
  const handlers = routeHandlers(common);
  const search = (q) => callHandler(handlers, '/api/cards/search', { query: { q } });
  assert.deepEqual((await search('flie')).words, ['flying']);
  assert.deepEqual((await search('gottergabe')).words, ['bestow']);
  assert.deepEqual((await search('crea')).words, []);
  assert.deepEqual((await search('cast')).words, ['forecast'], 'no common hit, the substring still counts');

  const card = () => callHandler(handlers, '/api/cards/card/:id', { params: { id: CARD_ID } });
  assert.deepEqual((await card()).words, ['flying', 'double-strike']);

  common.value = true;
  assert.deepEqual((await search('crea')).words, ['create']);
  assert.deepEqual((await search('cast')).words, ['cast', 'forecast']);
  assert.deepEqual((await card()).words, ['flying', 'destroy', 'double-strike']);
});

// ---------- the socket events ----------

function setupEvents(t) {
  store.state = freshState();
  const ada = { ...newPlayer({ name: 'Ada', color: 'red', avatar: 'x', life: 40 }), id: 'p1' };
  const bo = { ...newPlayer({ name: 'Bo', color: 'blue', avatar: 'y', life: 40 }), id: 'p2' };
  store.state.players = [ada, bo];
  sockets.clear();
  sockets.set('s-ada', 'p1');
  sockets.set('s-bo', 'p2');
  t.after(() => sockets.clear());
  const ctx = setupCast();
  const io = {
    connection: null,
    on(event, fn) { this.connection = fn; },
    of() { return { sockets: new Map() }; },
  };
  events.register(io, {
    loader: { status: () => ({ state: 'ready', percent: 0, cards: 1, updated: '', error: '', source: '' }), start() {}, cancel() {} },
    removeCards: () => {},
    cast: ctx.cast,
  });
  function socket(id, isAdmin) {
    const s = { id, data: { isAdmin }, handlers: {}, on(event, fn) { this.handlers[event] = fn; }, emit() {} };
    io.connection(s);
    return s;
  }
  const emit = (s, event, data) => new Promise((resolve) => s.handlers[event](data, resolve));
  return { ...ctx, emit, socket };
}

test('events: a player shows as the player of the socket, the game master always hides', async (t) => {
  const { emit, socket, features, state } = setupEvents(t);
  const adaSocket = socket('s-ada', false);
  const boSocket = socket('s-bo', false);
  const gmSocket = socket('s-gm', true);
  const guest = socket('s-guest', false);

  assert.deepEqual(await emit(guest, 'player:cardShow', { kind: 'word', id: 'flying' }), { error: 'err.notPossible' });
  assert.deepEqual(await emit(guest, 'admin:cardShow', { kind: 'word', id: 'flying' }), { error: 'err.noAdmin' });

  assert.deepEqual(await emit(adaSocket, 'player:cardShow', { kind: 'word', id: 'flying' }), { ok: true });
  assert.equal(features.cast.by, 'Ada');
  assert.equal(features.cast.byId, 'p1');
  assert.deepEqual(await emit(boSocket, 'player:cardHide', {}), { error: 'err.notPossible' });
  assert.deepEqual(await emit(boSocket, 'player:cardShow', { kind: 'card', id: CARD_ID }), { ok: true });
  assert.equal(features.cast.by, 'Bo');
  assert.deepEqual(await emit(adaSocket, 'player:cardHide', {}), { error: 'err.notPossible' }, 'no longer hers');
  assert.deepEqual(await emit(boSocket, 'player:cardHide', {}), { ok: true });
  assert.equal(features.cast, null);

  assert.deepEqual(await emit(gmSocket, 'admin:cardShow', { kind: 'word', id: 'flying' }), { ok: true });
  assert.equal(features.cast.by, '');
  assert.equal(features.cast.byId, null);
  assert.deepEqual(await emit(gmSocket, 'admin:cardShow', { kind: 'word', id: 'flying' }), { error: 'cards.tooFast' });
  assert.deepEqual(await emit(adaSocket, 'player:cardHide', {}), { error: 'err.notPossible' });
  assert.deepEqual(await emit(gmSocket, 'admin:cardHide', {}), { ok: true });
  assert.equal(features.cast, null);

  // One device, several players (the shared table): who shows is who the socket serves now.
  state.now += 3000;
  assert.deepEqual(await emit(adaSocket, 'player:cardShow', { kind: 'word', id: 'flying' }), { ok: true });
  sockets.set('s-ada', 'p2');
  assert.deepEqual(await emit(adaSocket, 'player:cardHide', {}), { error: 'err.notPossible' }, 'Bo on Ada\u2019s device cannot hide hers');
  sockets.set('s-ada', 'p1');
  assert.deepEqual(await emit(adaSocket, 'player:cardHide', {}), { ok: true });
});

// ---------- on a real server ----------

test('on a real server: show, rate limit, settings, words, reset and remove', async (t) => {
  const { startServer, admin, call, waitFor, joinPlayers, COLORS, AVATARS } = require('./helpers');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fortyfall-cast-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const cardsDir = path.join(dir, 'cards');
  fs.mkdirSync(cardsDir, { recursive: true });
  const writer = createWriter(path.join(cardsDir, 'cards.sqlite'));
  try {
    writer.addCard({
      id: CARD_ID, sid: 'sid-1', name: 'Alpha Cat', layout: 'normal', setType: 'expansion', keywords: [],
      faces: [{ name: 'Alpha Cat', mana: '', type: 'Creature - Cat', text: 'Flying. Destroy it.', power: '2', toughness: '2', loyalty: '', defense: '', artist: '', image: '' }],
    });
    writer.finish({ updated: '2026-01-01', source: 'scryfall' });
  } catch (e) {
    writer.abort();
    throw e;
  }

  const srv = await startServer({ dir });
  try {
    const gm = await admin(srv);
    assert.equal(gm.last.features.cards, true);
    assert.equal(gm.last.features.cast, null);
    assert.equal(gm.last.settings.cardShowSec, 120);
    assert.equal(gm.last.settings.cardCommonWords, false);

    const [playerJoin] = await joinPlayers(srv, 1);
    const player = playerJoin.socket;
    // No dashboard yet.
    assert.deepEqual(await call(player, 'player:cardShow', { kind: 'word', id: 'flying' }), { error: 'cards.noDash' });
    const dash = await srv.connect();
    dash.emit('display:hello');
    await waitFor(() => gm.last.displays >= 1);

    const before = Date.now();
    assert.deepEqual(await call(player, 'player:cardShow', { kind: 'word', id: 'flying' }), { ok: true });
    await waitFor(() => player.last.features.cast && player.last.features.cast.kind === 'word');
    const shown = player.last.features.cast;
    assert.equal(shown.id, 'flying');
    assert.equal(shown.name, 'Flying');
    assert.equal(shown.by, 'P1');
    assert.equal(shown.byId, playerJoin.id);
    assert.ok(shown.until >= before + 119000 && shown.until <= before + 121000, `until ${shown.until} around ${before} + 120 s`);
    assert.deepEqual(await call(player, 'player:cardShow', { kind: 'card', id: CARD_ID }), { error: 'cards.tooFast' });

    assert.deepEqual(await call(gm, 'admin:cardShow', { kind: 'card', id: CARD_ID }), { ok: true });
    await waitFor(() => player.last.features.cast && player.last.features.cast.kind === 'card');
    assert.equal(player.last.features.cast.by, '');
    assert.equal(player.last.features.cast.byId, null);
    assert.equal(player.last.features.cast.name, 'Alpha Cat');
    assert.deepEqual(await call(player, 'player:cardHide', {}), { error: 'err.notPossible' });
    assert.deepEqual(await call(gm, 'admin:cardHide', {}), { ok: true });
    await waitFor(() => player.last.features.cast === null);

    assert.deepEqual(await call(gm, 'admin:settings', { cardShowSec: 45 }), { error: 'err.notPossible' });
    assert.deepEqual(await call(gm, 'admin:settings', { cardShowSec: 0 }), { ok: true });
    await waitFor(() => gm.last.settings.cardShowSec === 0);

    const getJson = async (p) => (await (await fetch(`${srv.url}${p}`)).json());
    assert.deepEqual((await getJson('/api/cards/search?q=create')).words, []);
    assert.deepEqual((await getJson(`/api/cards/card/${CARD_ID}`)).words, ['flying']);
    assert.deepEqual(await call(gm, 'admin:settings', { cardCommonWords: true }), { ok: true });
    assert.deepEqual((await getJson('/api/cards/search?q=create')).words, ['create']);
    assert.deepEqual((await getJson(`/api/cards/card/${CARD_ID}`)).words, ['flying', 'destroy']);
    assert.deepEqual(await call(gm, 'admin:settings', { cardCommonWords: false }), { ok: true });

    // A new session ends the showing; the settings stay. (A second player, with a free
    // colour and avatar: the first one is still seated.)
    const secondSocket = await srv.connect();
    const secondJoin = await call(secondSocket, 'player:join', { name: 'P2', color: COLORS[1], avatar: AVATARS.ids[1] });
    assert.equal(secondJoin.ok, true, JSON.stringify(secondJoin));
    const second = { socket: secondSocket, id: secondJoin.id };
    assert.deepEqual(await call(second.socket, 'player:cardShow', { kind: 'word', id: 'create' }), { error: 'cards.notFound' });
    assert.deepEqual(await call(second.socket, 'player:cardShow', { kind: 'word', id: 'flying' }), { ok: true });
    await waitFor(() => gm.last.features.cast && gm.last.features.cast.byId === second.id);
    assert.equal(gm.last.features.cast.until, 0, 'cardShowSec 0 stayed');
    assert.deepEqual(await call(gm, 'admin:resetAll', {}), { ok: true });
    await waitFor(() => gm.last.features.cast === null);
    assert.equal(gm.last.settings.cardShowSec, 0);

    // Removing the cards ends a showing too.
    const [third] = await joinPlayers(srv, 1);
    assert.deepEqual(await call(third.socket, 'player:cardShow', { kind: 'card', id: CARD_ID }), { ok: true });
    await waitFor(() => gm.last.features.cast && gm.last.features.cast.kind === 'card');
    const removed = await call(gm, 'admin:cardsRemove', {});
    assert.equal(removed.ok, true);
    await waitFor(() => gm.last.features.cards === false && gm.last.features.cast === null);
  } finally {
    await srv.stop();
  }
});
