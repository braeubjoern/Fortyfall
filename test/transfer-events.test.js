// The console events of the history transfer (server/sockets/transfer.js) between two real servers:
// A is a normal server, B is a desktop server (FORTYFALL_DESKTOP=1) that fetches and sends.
'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const net = require('net');
const path = require('path');
const { startServer, admin, call, waitFor, AVATARS, COLORS } = require('./helpers');
const { address } = require('../server/sockets/transfer');

const player = (id, name, extra = {}) => ({ id, key: `key-${id}`, name, avatar: AVATARS.ids[0], color: COLORS[0], theme: null, createdAt: 1, seenAt: 10, ...extra });
const seat = (profile, name) => ({ profile, name, avatar: AVATARS.ids[0], color: COLORS[0], theme: null, team: null, place: 1, won: true, how: null, life: 5, hit: 3 });
const game = (id, profile, name) => ({ id, endedAt: 100, ms: 60, format: { id: 'commander', name: 'Commander', life: 40 }, players: [seat(profile, name)] });

// A state folder with a history in archive.json, before the server starts.
function folder(data) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fortyfall-transfer-'));
  fs.writeFileSync(path.join(dir, 'archive.json'), JSON.stringify(data));
  return dir;
}

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

const other = (pin) => (pin === '111111' ? '222222' : '111111');

let A, B, aCon, bCon, aEnds;

before(async () => {
  // A knows Anna and one game; B knows Ben and one game.
  A = await startServer({ dir: folder({ profiles: [player('aaaaaaaa', 'Anna')], games: [game('bbbbbbbb', 'aaaaaaaa', 'Anna')] }) });
  B = await startServer({ dir: folder({ profiles: [player('cccccccc', 'Ben')], games: [game('c1c1c1c1', 'cccccccc', 'Ben')] }), env: { FORTYFALL_DESKTOP: '1' } });
  aCon = await admin(A);
  bCon = await admin(B);
  aEnds = [];
  aCon.on('transfer:end', (e) => aEnds.push(e.how));
});

after(async () => {
  for (const s of [A, B]) if (s) await s.stop();
});

test('address: the forms the console accepts, and the ones it refuses', () => {
  assert.equal(address('192.168.1.5'), 'http://192.168.1.5:3000');
  assert.equal(address(' localhost '), 'http://localhost:3000');
  assert.equal(address('pc:8080'), 'http://pc:8080');
  assert.equal(address('https://pc:8443'), 'https://pc:8443');
  assert.equal(address('http://pc/'), 'http://pc');
  assert.equal(address('http://[::1]:3000'), 'http://[::1]:3000');
  assert.equal(address('pc:80'), 'http://pc', 'an own port 80 is kept, URL drops it');
  assert.equal(address('[::1]'), 'http://[::1]:3000', 'IPv6 without a port gets 3000');
  assert.equal(address('[::1]:8080'), 'http://[::1]:8080');
  for (const bad of ['', '   ', null, undefined, 'ftp://pc', 'javascript:alert(1)', 'http://u:p@pc', 'http://pc/api', 'http://pc/?a=1', 'http://pc/#x', 'http://pc:99999', 'http://a b']) {
    assert.equal(address(bad), null, String(bad));
  }
});

test('only the console may use the transfer events', async () => {
  const anon = await B.connect();
  for (const ev of ['admin:transferOpen', 'admin:transferClose', 'admin:transferFind']) {
    assert.deepEqual(await call(anon, ev, {}), { error: 'err.noAdmin' }, ev);
  }
  assert.deepEqual(await call(anon, 'admin:transferPrepare', { url: 'http://pc', pin: '123456', dir: 'get' }), { error: 'err.noAdmin' });
  assert.deepEqual(await call(anon, 'admin:transferRun', {}), { error: 'err.noAdmin' });
});

test('a server that is not a desktop refuses fetch, send and find', async () => {
  const { pin } = await call(aCon, 'admin:transferOpen', {});
  assert.deepEqual(await call(aCon, 'admin:transferPrepare', { url: `http://localhost:${B.port}`, pin, dir: 'get' }), { error: 'err.notPossible' });
  assert.deepEqual(await call(aCon, 'admin:transferFind', {}), { error: 'err.notPossible' });
  await call(aCon, 'admin:transferClose', {});
});

test('get: A gives its history to B, B previews it and then keeps it', async () => {
  const { pin } = await call(aCon, 'admin:transferOpen', {});
  const prep = await call(bCon, 'admin:transferPrepare', { url: `http://localhost:${A.port}`, pin, dir: 'get' });
  assert.deepEqual(prep, { ok: true, players: 1, games: 1, known: 0 });
  assert.deepEqual(await call(bCon, 'admin:transferRun', {}), { ok: true });
  // what was prepared is used once
  assert.equal((await call(bCon, 'admin:transferRun', {})).error, 'err.notPossible');
  const h = await call(bCon, 'admin:history', {});
  assert.deepEqual(h.players.map((p) => p.name).sort(), ['Anna', 'Ben']);
  assert.equal(h.games.length, 2);
  await waitFor(() => aEnds.includes('sent'));
});

test('send: B sends its history to A, A gets transfer:end received and the data', async () => {
  const { pin } = await call(aCon, 'admin:transferOpen', {});
  const prep = await call(bCon, 'admin:transferPrepare', { url: `http://localhost:${A.port}`, pin, dir: 'send' });
  assert.equal(prep.ok, true);
  assert.deepEqual(prep, { ok: true, players: 1, games: 1, known: 2 });
  assert.deepEqual(await call(bCon, 'admin:transferRun', {}), { ok: true });
  await waitFor(() => aEnds.includes('received'));
  const h = await call(aCon, 'admin:history', {});
  assert.deepEqual(h.players.map((p) => p.name).sort(), ['Anna', 'Ben']);
  assert.equal(h.games.length, 2);
});

test('a wrong PIN is refused and leaves the share open', async () => {
  const { pin } = await call(aCon, 'admin:transferOpen', {});
  const prep = await call(bCon, 'admin:transferPrepare', { url: `http://localhost:${A.port}`, pin: other(pin), dir: 'get' });
  assert.deepEqual(prep, { error: 'err.transferPin' });
  assert.deepEqual(await call(bCon, 'admin:transferRun', {}), { error: 'err.notPossible' });
  // still shared: the right PIN works
  assert.equal((await call(bCon, 'admin:transferPrepare', { url: `http://localhost:${A.port}`, pin, dir: 'get' })).ok, true);
  await call(aCon, 'admin:transferClose', {});
});

test('not shared: the server answers that the transfer is closed', async () => {
  await call(aCon, 'admin:transferClose', {});
  const r = await call(bCon, 'admin:transferPrepare', { url: `http://localhost:${A.port}`, pin: '123456', dir: 'get' });
  assert.deepEqual(r, { error: 'err.transferClosed' });
});

test('an unreachable port gives err.transferReach', async () => {
  const port = await freePort();
  const r = await call(bCon, 'admin:transferPrepare', { url: `http://127.0.0.1:${port}`, pin: '123456', dir: 'get' });
  assert.deepEqual(r, { error: 'err.transferReach' });
});

test('prepare checks the address, the PIN and the direction', async () => {
  assert.deepEqual(await call(bCon, 'admin:transferPrepare', { url: 'ftp://x', pin: '123456', dir: 'get' }), { error: 'err.transferUrl' });
  assert.deepEqual(await call(bCon, 'admin:transferPrepare', { url: `http://localhost:${A.port}`, pin: '12345', dir: 'get' }), { error: 'err.transferPin' });
  assert.deepEqual(await call(bCon, 'admin:transferPrepare', { url: `http://localhost:${A.port}`, pin: '123456', dir: 'both' }), { error: 'err.notPossible' });
});
