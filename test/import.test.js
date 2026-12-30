// Importing an exported history: core/import.js and its events.
'use strict';

const { test, before, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { startCore } = require('./core-host');
const { call, COLORS, AVATARS } = require('./helpers');
const archive = require('../server/core/archive');
const files = require('../server/core/import');
const { store } = require('../server/core/state');

let srv, gm;
before(async () => {
  srv = startCore();
  gm = await srv.connect();
  await call(gm, 'admin:auth', { pin: '4711' });
});
beforeEach(async () => {
  for (const p of [...store.state.players]) await call(gm, 'admin:kick', { id: p.id });
  await call(gm, 'admin:resetAll');
  archive.data = { profiles: [], games: [] };
});

const player = (extra = {}) => ({ id: 'aaaaaaaa', name: 'Anna', avatar: AVATARS.ids[0], color: COLORS[0], theme: null, createdAt: 1, seenAt: 10, ...extra });
const seat = (extra = {}) => ({ profile: 'aaaaaaaa', name: 'Anna', avatar: AVATARS.ids[0], color: COLORS[0], theme: null, team: null, place: 1, won: true, how: null, life: 5, hit: 3, ...extra });
const game = (extra = {}) => ({ id: 'bbbbbbbb', endedAt: 100, ms: 60, format: { id: 'commander', name: 'Commander', life: 40 }, players: [seat()], ...extra });
const file = (players, games, extra = {}) => JSON.stringify({ app: 'Fortyfall', format: 1, players, games, ...extra });

test('read refuses files that are not ours, or are newer', () => {
  for (const bad of ['x', '[]', 'null', file([], [], { app: 'x' }), file([], [], { format: undefined }), file({}, [])]) {
    assert.deepEqual(files.read(bad), { error: 'err.importFile' });
  }
  assert.deepEqual(files.read(file([], [], { format: 2 })), { error: 'err.importNewer' });
});

test('read leaves damaged entries out', () => {
  const out = files.read(file(
    [null, 5, {}, player({ evil: 1 }), player(), player({ id: '<img>' }), player({ id: 'cccccccc', avatar: 'none' })],
    [null, {}, game({ evil: 1 }), game({ id: 'c1c1c1c1', players: Array(9).fill(seat()) }), game({ id: 'c2c2c2c2', ms: -1 }), game({ id: 'c3c3c3c3', players: [seat({ place: 0 })] }), game({ id: '"><b>' })]
  ));
  assert.deepEqual(out, { profiles: [player()], games: [game()] });
  // a seat without a name keeps neither the profile nor the avatar
  const [q] = files.read(file([], [game({ id: 'c4c4c4c4', players: [seat({ name: null })] })])).games[0].players;
  assert.equal(q.name, null);
  assert.equal(q.profile, null);
  assert.equal(q.avatar, null);
});

test('merge keeps the key of a known profile, the newer seenAt wins', () => {
  archive.data.profiles = [{ ...player(), key: 'secret' }];
  assert.equal(files.merge(files.read(file([player({ seenAt: 5, name: 'Old' })], []))), null);
  assert.equal(archive.data.profiles[0].name, 'Anna');
  assert.equal(files.merge(files.read(file([player({ seenAt: 20, name: 'New' })], []))), null);
  assert.equal(archive.data.profiles[0].name, 'New');
  assert.equal(archive.data.profiles[0].key, 'secret');
});

test('merge keeps only the name of a seat whose profile is unknown', () => {
  assert.equal(files.merge(files.read(file([], [game({ players: [seat({ profile: 'dddddddd' })] })]))), null);
  const q = archive.data.games[0].players[0];
  assert.equal(q.profile, null);
  assert.equal(q.name, 'Anna');
});

test('merge refuses without room, and backs up once before it writes', () => {
  archive.data.profiles = Array.from({ length: archive.MAX_PROFILES }, (_, i) => ({ id: i.toString(16).padStart(8, '0'), key: 'k' }));
  assert.equal(files.merge(files.read(file([player({ id: 'ffffffff' })], []))), 'err.importFull');
  assert.equal(archive.data.profiles.length, archive.MAX_PROFILES);

  archive.data.profiles = [];
  archive.data.games = [];
  const real = archive.backup;
  let count = 0;
  archive.backup = () => { count += 1; };
  try {
    assert.equal(files.merge(files.read(file([player({ id: 'ffffffff' })], []))), null);
    assert.equal(count, 1);
  } finally {
    archive.backup = real;
  }
});

async function join(name, i) {
  const socket = await srv.connect();
  return { socket, ...(await call(socket, 'player:join', { name, color: COLORS[i], avatar: AVATARS.ids[i], remember: true })) };
}

test('import: an exported history comes back complete, with new keys, and only once', async () => {
  const a = await join('Anna', 0), b = await join('Ben', 1);
  await call(gm, 'admin:start');
  await call(gm, 'admin:life', { id: b.id, value: 0 });
  await call(gm, 'admin:toLobby');
  const text = JSON.stringify((await call(gm, 'admin:historyExport')).data);
  assert.ok(!text.includes(a.key));
  assert.ok(!text.includes(b.key));
  archive.data = { profiles: [], games: [] };
  const load = async () => {
    const half = text.length >> 1;
    assert.ok((await call(gm, 'admin:importPart', { n: 0, text: text.slice(0, half) })).ok);
    assert.ok((await call(gm, 'admin:importPart', { n: 1, text: text.slice(half) })).ok);
    return call(gm, 'admin:importCheck');
  };
  assert.deepEqual(await load(), { ok: true, players: 2, games: 1, known: 0 });
  assert.equal(archive.data.profiles.length, 0);
  assert.ok((await call(gm, 'admin:importRun')).ok);
  assert.equal(archive.data.profiles.length, 2);
  assert.equal(archive.data.games.length, 1);
  for (const x of archive.data.profiles) {
    assert.notEqual(x.key, a.key);
    assert.notEqual(x.key, b.key);
    assert.match(x.key, /^[0-9a-f-]{36}$/);
  }
  const history = await call(gm, 'admin:history');
  assert.equal(history.players.find((x) => x.name === 'Anna').wins, 1);
  assert.deepEqual(await load(), { ok: true, players: 0, games: 0, known: 3 });
  assert.ok((await call(gm, 'admin:importRun')).ok);
  assert.equal(archive.data.profiles.length, 2);
  assert.equal(archive.data.games.length, 1);
});

test('import: only the game master, only in order, and only after the check', async () => {
  const other = await srv.connect();
  for (const event of ['admin:importPart', 'admin:importCheck', 'admin:importRun']) {
    assert.deepEqual(await call(other, event, {}), { error: 'err.noAdmin' });
  }
  assert.deepEqual(await call(gm, 'admin:importPart', { n: 3, text: 'x' }), { error: 'err.importFile' });
  assert.deepEqual(await call(gm, 'admin:importRun', {}), { error: 'err.importFile' });
  assert.ok((await call(gm, 'admin:importPart', { n: 0, text: file([player()], []) })).ok);
  assert.ok((await call(gm, 'admin:importCheck')).ok);
  assert.ok((await call(gm, 'admin:importRun')).ok);
  assert.deepEqual(await call(gm, 'admin:importRun', {}), { error: 'err.importFile' });
});