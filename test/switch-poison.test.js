// The poison limits as the rules read them: settings.opts (poisonOut, poisonTeam), the core's own rules.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

// Loads public/rules.js the way the core does: a vm context with only Web Crypto, console and timers.
const ROOT = process.env.FORTYFALL_ROOT || path.join(__dirname, '..');
function loadRules() {
  const file = path.join(ROOT, 'public', 'rules.js');
  const context = vm.createContext({ crypto: globalThis.crypto, console, setTimeout, clearTimeout });
  const module = { exports: {} };
  const fn = vm.runInContext(`(function (module, exports, require) {${fs.readFileSync(file, 'utf8')}\n})`, context, { filename: file });
  fn(module, module.exports, (id) => require(path.join(path.dirname(file), id)));
  return module.exports;
}
const Rules = loadRules();

// A running game; sharedLife with teams = Two-Headed Giant. opts = settings.opts (own limits).
function game({ teams = null, opts } = {}) {
  const players = [0, 1, 2, 3].map((i) => ({ id: `p${i}`, team: teams ? teams[i] : null, poison: 0, life: 40, out: false, counters: [], cmd: {} }));
  const settings = { sharedLife: !!teams, parts: {}, ...(opts ? { opts } : {}) };
  return { phase: 'running', settings, players };
}

test('default limits: 10 poison for a player, 15 for a team with shared life', () => {
  const single = game();
  assert.equal(Rules.poisonMax(single.players[0], single), 10);
  single.players[0].poison = 9;
  assert.equal(Rules.poisonLethal(single.players[0], single), false);
  single.players[0].poison = 10;
  assert.equal(Rules.isDead(single.players[0], single), true);

  const team = game({ teams: [1, 1, 2, 2] });
  assert.equal(Rules.poisonMax(team.players[0], team), 15);
  team.players[0].poison = 8;
  team.players[1].poison = 6; // 14 together: one short of the team limit
  assert.equal(Rules.isDead(team.players[0], team), false);
  team.players[1].poison = 7; // 15 together
  assert.equal(Rules.isDead(team.players[0], team), true);
});

test('own limits decide exactly at the limit, for a player and for a team', () => {
  const single = game({ opts: { poisonOut: 5, poisonTeam: 8 } });
  single.players[0].poison = 4;
  assert.equal(Rules.isDead(single.players[0], single), false);
  single.players[0].poison = 5;
  assert.equal(Rules.isDead(single.players[0], single), true);

  const team = game({ teams: [1, 1, 2, 2], opts: { poisonOut: 5, poisonTeam: 8 } });
  assert.equal(Rules.poisonMax(team.players[2], team), 8);
  team.players[0].poison = 4;
  team.players[1].poison = 3; // 7 together
  assert.equal(Rules.isDead(team.players[0], team), false);
  team.players[1].poison = 4; // 8 together
  assert.equal(Rules.isDead(team.players[1], team), true);
  assert.equal(Rules.isDead(team.players[2], team), false, 'the other team is not out');
});

test('with the poison part off nothing is lethal, whatever the limit', () => {
  const off = game({ opts: { poisonOut: 1 } });
  off.settings.parts = { poison: false };
  off.players[0].poison = 50;
  assert.equal(Rules.poisonLethal(off.players[0], off), false);
  assert.equal(Rules.isDead(off.players[0], off), false);
});
