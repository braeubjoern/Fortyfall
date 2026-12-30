// Quickplay straight at the core (server/core/quick.js): the rules as they are set (format 'current') or the defaults of a mode.
'use strict';

const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const { startCore } = require('./core-host');
const { store, initialState } = require('../server/core/state');
const { quickGame } = require('../server/core/quick');
const { formatById, applyFormat } = require('../server/core/gamemodes');

before(() => startCore());

// An empty lobby with the rules of a mode, then changed as on the start screen.
function lobby(mode, changes = {}) {
  store.state = initialState(null);
  store.state.settings.startMode = 'auto';
  applyFormat(store.state.settings, formatById(mode));
  Object.assign(store.state.settings, changes);
}

test('quickplay as set: the rules, the turn timer and the life stay; the players start at once', () => {
  lobby('commander', { turnTimer: 90, cmdAffectsLife: false });
  const r = quickGame({ format: 'current', count: 3 });
  assert.equal(r.ok, true);
  assert.equal(r.tokens.length, 3);
  const { settings, players, phase } = store.state;
  assert.equal(phase, 'running');
  assert.deepEqual([settings.format, settings.turnTimer, settings.cmdAffectsLife], ['commander', 90, false]);
  assert.ok(players.every((p) => p.life === 40), 'the starting life of the rules');
});

test('quickplay as set: manual start becomes a roll, the players are paired when the rules share a life', () => {
  lobby('riftbound2v2', { startMode: 'manual' });
  assert.deepEqual(quickGame({ format: 'current', count: 3 }), { error: 'err.notPossible' }, 'odd count with shared life');
  assert.deepEqual(quickGame({ format: 'current', count: 2 }), { error: 'err.notPossible' }, 'too few for teams');
  assert.equal(store.state.players.length, 0, 'a refused game leaves nobody behind');
  assert.equal(quickGame({ format: 'current', count: 4 }).ok, true);
  const { settings, players, phase, goal } = store.state;
  assert.equal(phase, 'running');
  assert.equal(settings.startMode, 'roll');
  assert.equal(settings.format, 'riftbound2v2');
  assert.equal(goal, 11, 'the goal of the rules');
  assert.ok(players.every((p) => p.life === 0 && p.team), 'life of the rules, teams of two');
});

test('quickplay as set: a mode still starts with its defaults', () => {
  lobby('commander', { turnTimer: 90 });
  assert.equal(quickGame({ format: 'commander', count: 2 }).ok, true);
  assert.equal(store.state.settings.turnTimer, null, 'the defaults of the mode');
});
