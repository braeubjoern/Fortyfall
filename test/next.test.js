// The countdown to the next game after a won one: any player who joined can begin it, any player can stop it,
// and when it runs out the next game starts by itself. No server here, only the core.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { COLORS, AVATARS } = require('./helpers');

// A running game with two players. The clock of next.js is replaced (waitMs = 20) so the countdown runs out quickly.
function twoPlayers(settings = {}) {
  process.env.STATE_FILE ||= path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'fortyfall-next-')), 'state.json');
  const { store, newPlayer, newSession } = require('../server/state');
  const game = require('../server/core/game');
  const next = require('../server/core/next');
  const view = require('../server/core/view');
  const old = { state: store.state, now: next.now, waitMs: next.waitMs };
  next.now = () => 1000000;
  next.waitMs = 20;
  store.state = newSession(store.state);
  Object.assign(store.state.settings, { sharedLife: false, cmdAffectsLife: true, parts: { attack: true }, startingLife: 40, nextGame: true, ...settings });
  store.state.players = ['Ada', 'Ben'].map((name, i) => newPlayer({ name, color: COLORS[i], avatar: AVATARS.ids[i], life: 40 }));
  game.startGame();
  let broadcasts = 0;
  const broadcast = () => { broadcasts += 1; };
  const restore = () => { store.state = old.state; next.now = old.now; next.waitMs = old.waitMs; };
  return { store, game, next, view, broadcast, restore, players: store.state.players, broadcasts: () => broadcasts };
}

// The countdown that is waiting for a win: b loses all life, so a won the game.
function won(t) {
  t.game.addLife(t.players[1], -40, t.players[0].id);
  return t.players[0];
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test('a countdown needs a won game', () => {
  const t = twoPlayers();
  try {
    assert.equal(t.next.begin(t.players[0], t.broadcast), 'err.notPossible');
    assert.equal(t.store.state.next, null);
    assert.equal(t.broadcasts(), 0);
  } finally { t.restore(); }
});

test('the game master can switch the countdown off', () => {
  const t = twoPlayers({ nextGame: false });
  try {
    won(t);
    assert.equal(t.next.begin(t.players[0], t.broadcast), 'err.nextOff');
    assert.equal(t.store.state.next, null);
  } finally { t.restore(); }
});

test('after a won game the countdown starts the next one', async () => {
  const t = twoPlayers();
  try {
    const winner = won(t);
    const before = t.store.state.round;
    assert.equal(t.next.begin(winner, t.broadcast), null);
    assert.deepEqual(t.store.state.next, { by: winner.id, at: 1000000 + 20 });
    await wait(60);
    assert.equal(t.store.state.next, null);
    assert.equal(t.store.state.round, before + 1); // the next game began
    assert.equal(t.players[0].life, 40); // the life is back
    assert.equal(t.players[0].conceded, false);
    assert.equal(t.broadcasts(), 1);
  } finally { t.restore(); }
});

test('a second begin keeps the first countdown', async () => {
  const t = twoPlayers();
  try {
    const winner = won(t);
    const before = t.store.state.round;
    assert.equal(t.next.begin(winner, t.broadcast), null);
    const mine = t.store.state.next;
    assert.equal(t.next.begin(t.players[1], t.broadcast), null); // two taps are one countdown
    assert.equal(t.store.state.next, mine);
    await wait(60);
    assert.equal(t.store.state.next, null);
    assert.equal(t.store.state.round, before + 1); // it began only once
    assert.equal(t.broadcasts(), 1);
  } finally { t.restore(); }
});

test('any player can stop the countdown, then nothing begins', async () => {
  const t = twoPlayers();
  try {
    const winner = won(t);
    const before = t.store.state.round;
    assert.equal(t.next.begin(winner, t.broadcast), null);
    t.next.stop();
    assert.equal(t.store.state.next, null);
    await wait(60);
    assert.equal(t.store.state.next, null);
    assert.equal(t.store.state.round, before); // the game is still the won one
    assert.equal(t.players[1].life, 0);
    assert.equal(t.broadcasts(), 0);
  } finally { t.restore(); }
});

test('a win that is taken back drops the countdown', async () => {
  const t = twoPlayers();
  try {
    const winner = won(t);
    const before = t.store.state.round;
    assert.equal(t.next.begin(winner, t.broadcast), null);
    t.game.addLife(t.players[1], 40, t.players[0].id);
    assert.ok(t.players[1].life > 0); // the game goes on
    t.view.settle();
    assert.equal(t.store.state.next, null);
    await wait(60);
    assert.equal(t.store.state.round, before); // nothing began
    assert.equal(t.broadcasts(), 0);
  } finally { t.restore(); }
});