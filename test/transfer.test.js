// The PIN-guarded history door of server/transfer.js, in this process with an express app on a free port.
'use strict';

const { test, before, after, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const transfer = require('../server/transfer');
const archive = require('../server/core/archive');
const { AVATARS, COLORS } = require('./helpers');

let server, base;
const ends = [];

before(async () => {
  const app = express();
  transfer.routes(app);
  server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => new Promise((r) => server.close(r)));

beforeEach(() => {
  ends.length = 0;
  transfer.onEnd((how) => ends.push(how));
  archive.save = () => {};
  archive.backup = () => {};
  archive.data = { profiles: [], games: [] };
});
afterEach(() => transfer.close());

const player = (extra = {}) => ({ id: 'aaaaaaaa', name: 'Anna', avatar: AVATARS.ids[0], color: COLORS[0], theme: null, createdAt: 1, seenAt: 10, ...extra });
const seat = (extra = {}) => ({ profile: 'aaaaaaaa', name: 'Anna', avatar: AVATARS.ids[0], color: COLORS[0], theme: null, team: null, place: 1, won: true, how: null, life: 5, hit: 3, ...extra });
const game = (extra = {}) => ({ id: 'bbbbbbbb', endedAt: 100, ms: 60, format: { id: 'commander', name: 'Commander', life: 40 }, players: [seat()], ...extra });
const file = (players, games, extra = {}) => JSON.stringify({ app: 'Fortyfall', format: 1, players, games, ...extra });

// One request with the PIN header; body is sent as JSON text when given.
async function req(method, path, { pin, body } = {}) {
  const headers = { 'content-type': 'application/json' };
  if (pin !== undefined) headers['x-transfer-pin'] = pin;
  const res = await fetch(base + path, { method, headers, body });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, text, json };
}

test('closed: the door answers 404', async () => {
  const r = await req('GET', '/api/transfer', { pin: '000000' });
  assert.equal(r.status, 404);
  assert.deepEqual(r.json, { error: 'err.transferClosed' });
  const p = await req('POST', '/api/transfer/check', { pin: '000000', body: file([], []) });
  assert.equal(p.status, 404);
  assert.deepEqual(p.json, { error: 'err.transferClosed' });
});

test('a wrong PIN answers 403 and the header is required', async () => {
  const { pin } = transfer.open();
  const wrong = pin === '111111' ? '222222' : '111111';
  const r = await req('GET', '/api/transfer', { pin: wrong });
  assert.equal(r.status, 403);
  assert.deepEqual(r.json, { error: 'err.transferPin' });
  const none = await req('GET', '/api/transfer');
  assert.equal(none.status, 403);
  assert.deepEqual(ends, []);
});

test('the 5th wrong PIN ends the share with failed; the right PIN is closed then', async () => {
  const { pin } = transfer.open();
  const wrong = pin === '111111' ? '222222' : '111111';
  for (let i = 1; i <= 4; i++) {
    assert.equal((await req('GET', '/api/transfer', { pin: wrong })).status, 403);
    assert.deepEqual(ends, []);
  }
  assert.equal((await req('GET', '/api/transfer', { pin: wrong })).status, 403);
  assert.deepEqual(ends, ['failed']);
  const r = await req('GET', '/api/transfer', { pin });
  assert.equal(r.status, 404);
  assert.deepEqual(r.json, { error: 'err.transferClosed' });
});

test('GET gives the export without any key, and works once', async () => {
  archive.data = { profiles: [player({ key: 'secret-key' })], games: [game()] };
  const { pin } = transfer.open();
  const r = await req('GET', '/api/transfer', { pin });
  assert.equal(r.status, 200);
  assert.equal(r.text.includes('"key"'), false);
  assert.equal(r.text.includes('secret-key'), false);
  assert.equal(r.json.app, 'Fortyfall');
  assert.equal(r.json.players.length, 1);
  assert.equal(r.json.games.length, 1);
  assert.deepEqual(ends, ['sent']);
  const again = await req('GET', '/api/transfer', { pin });
  assert.equal(again.status, 404);
});

test('check writes nothing and keeps the share', async () => {
  const { pin } = transfer.open();
  const before = JSON.stringify(archive.data);
  const text = file([player({ id: 'cccccccc' })], [game({ id: 'c1c1c1c1' })]);
  for (let i = 0; i < 2; i++) {
    const r = await req('POST', '/api/transfer/check', { pin, body: text });
    assert.equal(r.status, 200);
    assert.deepEqual(r.json, { ok: true, players: 1, games: 1, known: 0 });
  }
  assert.equal(JSON.stringify(archive.data), before);
  assert.deepEqual(ends, []);
  assert.equal((await req('GET', '/api/transfer', { pin })).status, 200);
});

test('POST adds the data once and ends the share with received', async () => {
  const { pin } = transfer.open();
  const text = file([player({ id: 'dddddddd' })], [game({ id: 'd1d1d1d1', players: [seat({ profile: 'dddddddd' })] })]);
  const r = await req('POST', '/api/transfer', { pin, body: text });
  assert.equal(r.status, 200);
  assert.deepEqual(r.json, { ok: true });
  assert.equal(archive.data.profiles.length, 1);
  assert.equal(archive.data.games.length, 1);
  assert.deepEqual(ends, ['received']);
  const again = await req('POST', '/api/transfer', { pin, body: text });
  assert.equal(again.status, 404);
  assert.equal(archive.data.games.length, 1);
});

test('damaged text answers 400 and keeps the share', async () => {
  const { pin } = transfer.open();
  const r = await req('POST', '/api/transfer/check', { pin, body: 'this is not json' });
  assert.equal(r.status, 400);
  assert.deepEqual(r.json, { error: 'err.importFile' });
  const w = await req('POST', '/api/transfer', { pin, body: '[]' });
  assert.equal(w.status, 400);
  assert.deepEqual(w.json, { error: 'err.importFile' });
  assert.deepEqual(ends, []);
  assert.equal(archive.data.games.length, 0);
  assert.equal((await req('GET', '/api/transfer', { pin })).status, 200);
});

test('the PIN has 6 digits', () => {
  for (let i = 0; i < 300; i++) {
    const { pin } = transfer.open();
    assert.match(pin, /^\d{6}$/);
  }
});
