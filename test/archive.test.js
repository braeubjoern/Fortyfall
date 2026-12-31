// Known players (profiles) and the history of games: core/archive.js, its events and the file of the server.
'use strict';

const { test, before, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { startCore } = require('./core-host');
const { startServer, call, admin, COLORS, AVATARS } = require('./helpers');
const archive = require('../server/core/archive');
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

// Joins with the i-th colour and avatar, remembered unless told otherwise.
async function join(name, i, extra = {}, on = srv) {
  const socket = await on.connect();
  const r = await call(socket, 'player:join', { name, color: COLORS[i], avatar: AVATARS.ids[i], remember: true, ...extra });
  return { socket, ...r };
}
const history = (games) => call(gm, 'admin:history', { games });
const setLife = (p, value) => call(gm, 'admin:life', { id: p.id, value });
const start = () => call(gm, 'admin:start');
const again = async () => { await call(gm, 'admin:toLobby'); };

test('profile: a remembered phone is known again, with the newest name, avatar and colour; its key goes nowhere else', async () => {
  const anna = await join('Anna', 0);
  assert.match(anna.key, /^[0-9a-f-]{36}$/);
  await call(anna.socket, 'player:update', { name: 'Annika', color: COLORS[3], avatar: AVATARS.ids[5] });
  let { profiles } = await call(anna.socket, 'player:profiles', { keys: [anna.key, 'unknown', 7] });
  assert.equal(profiles[0].playing, true);
  assert.deepEqual(profiles.slice(1), [null, null]);
  assert.equal((await join('Twice', 1, { key: anna.key })).error, 'err.profileBusy');
  await call(anna.socket, 'player:leave');
  ({ profiles } = await call(anna.socket, 'player:profiles', { keys: [anna.key] }));
  const { name, color, avatar, playing, games, wins } = profiles[0];
  assert.deepEqual({ name, color, avatar, playing, games, wins }, { name: 'Annika', color: COLORS[3], avatar: AVATARS.ids[5], playing: false, games: 0, wins: 0 });
  // Joining again goes on with the same profile, also under another name that somebody has already.
  await join('Ben', 1);
  const back = await join('Ben', 0, { key: anna.key });
  assert.equal(back.key, anna.key);
  assert.deepEqual(archive.data.profiles.map((x) => x.name), ['Ben', 'Ben'], 'without the number of the second Ben');
  const seen = JSON.stringify([back.socket.last, await history(), await call(gm, 'admin:historyExport')]);
  assert.ok(!seen.includes(anna.key));
  assert.ok(!('profile' in back.socket.last.players[0]));
});

test('guest: without "remember" nothing is kept, the known profile stays as it is', async () => {
  const anna = await join('Anna', 0);
  await call(anna.socket, 'player:leave');
  const guest = await join('Somebody', 1, { remember: false, key: anna.key });
  assert.equal(guest.key, undefined);
  assert.deepEqual(archive.data.profiles.map((x) => x.name), ['Anna']);
  assert.equal((await join('Old page', 2, { remember: undefined })).key, undefined);
});

test('history: a won game is recorded once with places and hits, an undo takes it back, an aborted one does not count', async () => {
  const [a, b, c] = [await join('Anna', 0), await join('Ben', 1), await join('Cleo', 2, { remember: false })];
  await start();
  await call(gm, 'admin:toLobby'); // aborted
  assert.equal((await history()).total, 0);
  await start();
  const at = await call(a.socket, 'player:attack', { to: b.id, dmg: 12, cmd: 0 });
  assert.ok(at.ok, JSON.stringify(at));
  await call(b.socket, 'player:block', { id: store.state.attacks[0].id, block: 0, blockCmd: 0 });
  await setLife(c, 0);
  assert.equal((await history()).total, 0, 'two are still in');
  await setLife(b, 0);
  assert.equal((await history()).total, 1);
  await setLife(b, 5);
  assert.equal((await history()).total, 0, 'reopened');
  await new Promise((r) => setTimeout(r, 5));
  await setLife(b, 0);
  await setLife(c, -1);
  // Leaving after the end keeps the record, also when only one is left.
  await call(b.socket, 'player:leave');
  await call(c.socket, 'player:leave');
  const h = await history();
  assert.equal(h.total, 1);
  assert.deepEqual(h.games[0].players.map((p) => [p.name, p.place, p.won, p.how, p.hit]), [['Anna', 1, true, null, 12], ['Ben', 2, false, 'life', 0], ['Cleo', 3, false, 'life', 0]]);
  assert.equal(h.games[0].players[2].profile, null);
  assert.equal(h.games[0].format.id, 'commander');
  assert.deepEqual(h.players.map((p) => [p.name, p.games, p.wins, p.place, p.hit]), [['Anna', 1, 1, 1, 12], ['Ben', 1, 0, 2, 0]], 'guests have no statistics');
});

test('history: only the game master reads and deletes; a deleted player leaves the games without a name', async () => {
  const [a, b] = [await join('Anna', 0), await join('Ben', 1)];
  for (let i = 0; i < 3; i++) { await start(); await setLife(b, 0); await again(); }
  for (const event of ['admin:history', 'admin:historyExport', 'admin:gameDelete', 'admin:historyClear', 'admin:profileDelete']) {
    assert.equal((await call(a.socket, event, {})).error, 'err.noAdmin', event);
  }
  let h = await history(2);
  assert.deepEqual([h.games.length, h.total], [2, 3]);
  assert.ok(h.games[0].endedAt >= h.games[1].endedAt, 'newest first');
  assert.equal((await call(gm, 'admin:gameDelete', {})).error, 'err.notPossible', 'no id does not mean all');
  await call(gm, 'admin:gameDelete', { id: h.games[0].id });
  assert.equal((await history()).total, 2);

  const ben = h.players.find((p) => p.name === 'Ben');
  await call(gm, 'admin:profileDelete', { id: ben.id });
  h = await history();
  assert.deepEqual(h.players.map((p) => p.name), ['Anna']);
  assert.deepEqual(h.games[0].players.map((p) => p.name), ['Anna', null]);
  assert.equal(store.state.players.length, 2, 'Ben plays on as a guest');
  assert.equal(store.state.players[1].profile, null);
  const { data } = await call(gm, 'admin:historyExport');
  assert.equal(data.games.length, 2);
  // "Forget me" on the phone does the same.
  assert.equal((await call(b.socket, 'player:profileForget', { key: b.key })).error, 'err.playerNotFound');
  assert.ok((await call(a.socket, 'player:profileForget', { key: a.key })).ok);
  await call(gm, 'admin:historyClear');
  h = await history();
  assert.deepEqual([h.players, h.games, h.total], [[], [], 0]);
});

test('archive: damaged entries are left out when it is read', () => {
  const ok = { id: 'a', key: 'k', name: 'Anna', avatar: AVATARS.ids[0], color: 'red', theme: null };
  archive.load({ profiles: [ok, null, { ...ok, avatar: 'none' }, { ...ok, key: 1 }], games: [{ id: 'g' }, 5] });
  assert.deepEqual(archive.data, { profiles: [ok], games: [] });
  archive.load('x');
  assert.deepEqual(archive.data, { profiles: [], games: [] });
});

test('server: a new phone takes a profile over with a code, and all of it survives a restart', async () => {
  let server = await startServer();
  try {
    let console_ = await admin(server);
    const anna = await join('Anna', 0, {}, server);
    const { players: [p] } = await call(console_, 'admin:history');
    const code = await call(console_, 'admin:claimCode', { profile: p.id });
    assert.match(code.url, /\/play\?claim=/);
    assert.equal((await call(console_, 'admin:claimCode', { profile: 'nobody' })).error, 'err.playerNotFound');
    await call(anna.socket, 'player:leave');
    const phone = await server.connect();
    const r = await call(phone, 'player:claim', { code: code.code });
    assert.ok(r.ok && r.key && r.key !== anna.key && !r.id, 'known, but not in the game yet');
    assert.deepEqual((await call(phone, 'player:profiles', { keys: [anna.key] })).profiles, [null], 'the old phone is no longer known');
    assert.ok(!server.log().includes(r.key) && !server.log().includes(anna.key), 'no key in the log');
    const file = path.join(server.dir, 'archive.json');
    if (process.platform !== 'win32') assert.equal(fs.statSync(file).mode & 0o777, 0o600);
    await server.stop();
    server = await startServer({ dir: server.dir });
    const { profiles } = await call(await server.connect(), 'player:profiles', { keys: [r.key] });
    assert.equal(profiles[0].name, 'Anna');
    // A damaged file does not stop the server and is kept.
    await server.stop();
    fs.writeFileSync(file, '{"profiles":[');
    server = await startServer({ dir: server.dir });
    console_ = await admin(server);
    assert.deepEqual((await call(console_, 'admin:history')).players, []);
    assert.equal(fs.readFileSync(`${file}.broken`, 'utf8'), '{"profiles":[');
  } finally {
    await server.stop();
  }
});

// A profile code while the profile sits in the game: the new device takes over the seat (new token, the old
// device is replaced) and gets the profile's new key in the same answer.
test('profile code: with a seat it takes the seat over and brings the new key along', async () => {
  const server = await startServer();
  try {
    const console_ = await admin(server);
    const anna = await join('Anna', 0, {}, server);
    const { players: [profile] } = await call(console_, 'admin:history');
    const code = await call(console_, 'admin:claimCode', { profile: profile.id });
    const replaced = new Promise((res) => anna.socket.once('replaced', res));
    const phone = await server.connect();
    const r = await call(phone, 'player:claim', { code: code.code });
    assert.equal(r.ok, true);
    assert.equal(r.id, anna.id, 'the seat');
    assert.notEqual(r.token, anna.token, 'a new token');
    assert.ok(r.key && r.key !== anna.key, 'the new key, in the same answer');
    assert.equal(r.waiting, undefined);
    await replaced;
    assert.deepEqual(await call(await server.connect(), 'player:hello', { token: anna.token }), { ok: false }, 'the old device is out');
    assert.equal((await call(await server.connect(), 'player:hello', { token: r.token })).id, anna.id, 'the new device is in');
    assert.deepEqual((await call(phone, 'player:profiles', { keys: [anna.key] })).profiles, [null], 'the old key no longer works');
    const { profiles } = await call(phone, 'player:profiles', { keys: [r.key] });
    assert.deepEqual([profiles[0].name, profiles[0].playing], ['Anna', true]);
  } finally {
    await server.stop();
  }
});

test('profile code: on the waiting list it takes that place over', async () => {
  const server = await startServer();
  try {
    const console_ = await admin(server);
    await join('Anna', 0, {}, server);
    await join('Ben', 1, {}, server);
    await call(console_, 'admin:start');
    const cara = await join('Cara', 2, {}, server);
    assert.equal(cara.waiting, true, 'she waits for the next game');
    const { players } = await call(console_, 'admin:history');
    const code = await call(console_, 'admin:claimCode', { profile: players.find((x) => x.name === 'Cara').id });
    const replaced = new Promise((res) => cara.socket.once('replaced', res));
    const phone = await server.connect();
    const r = await call(phone, 'player:claim', { code: code.code });
    assert.deepEqual([r.ok, r.id, r.waiting], [true, cara.id, true]);
    assert.notEqual(r.token, cara.token);
    assert.ok(r.key && r.key !== cara.key);
    await replaced;
    assert.deepEqual(await call(await server.connect(), 'player:hello', { token: cara.token }), { ok: false });
    assert.ok(console_.last.waiting.some((x) => x.id === cara.id), 'still on the waiting list, on the new device');
  } finally {
    await server.stop();
  }
});
