// The short summary of a game mode (public/rules-summary.js), run in node:vm with VL from public/rules.js.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'public', 'rules-summary.js'), 'utf8');

// t turns a key and its params into text: 'sum.start' with { n: 40 } becomes 'sum.start:40'.
const t = (k, p) => (p ? k + ':' + Object.values(p).join('/') : k);

// Run the script in a vm with a fake window and the real rules (VL, as the pages get it).
function summary(state) {
  const ctx = vm.createContext({ window: {}, VL: require('../public/rules.js') });
  vm.runInContext(SRC, ctx);
  return ctx.window.VLRuleSummary(state, t);
}

// A state with every value set: all parts on or off, opts given, no goal, steps left to the default.
function stateWith({ parts, settings = {} }) {
  return {
    settings: {
      startingLife: 40,
      turnTimer: null,
      steps: [5, 1], // stepsOf sorts them: '1 / 5'
      parts,
      opts: { poisonOut: 10, poisonTeam: 15, taxStep: 2, matchTime: 0, bestOf: 1 },
      ...settings,
    },
  };
}

const allParts = () => Object.fromEntries(require('../public/rules.js').PARTS.map((k) => [k, true]));
const noParts = () => Object.fromEntries(require('../public/rules.js').PARTS.map((k) => [k, false]));

test('the defaults of a Commander game: the seven strings', () => {
  const out = summary(stateWith({ parts: allParts() }));
  assert.deepEqual({ ...out }, {
    life: 'sum.start:40, sum.steps:1 / 5',
    flow: 'sum.noTimer',
    commander: 'sum.lethal:21, sum.tax:2',
    titles: 'part.monarch, part.initiative, part.blessing',
    counters: 'sum.poison:10/15, part.energy, part.experience, part.counters',
    table: 'part.dayNight, part.storm, part.planechase',
    actions: 'sum.on:4',
  });
  for (const v of Object.values(out)) assert.equal(typeof v, 'string');
});

test('a goal, a timer of 120 s, a time limit of 60 and best of 3', () => {
  const out = summary(stateWith({
    parts: allParts(),
    settings: { goal: 20, turnTimer: 120, opts: { poisonOut: 10, poisonTeam: 15, taxStep: 2, matchTime: 60, bestOf: 3 } },
  }));
  assert.equal(out.life, 'sum.start:40, sum.goal:20, sum.steps:1 / 5');
  assert.equal(out.flow, 'sum.timer:2, sum.limit:60, opt.bestOf3');
  // The other strings do not change.
  assert.equal(out.commander, 'sum.lethal:21, sum.tax:2');
  assert.equal(out.titles, 'part.monarch, part.initiative, part.blessing');
  assert.equal(out.counters, 'sum.poison:10/15, part.energy, part.experience, part.counters');
  assert.equal(out.table, 'part.dayNight, part.storm, part.planechase');
  assert.equal(out.actions, 'sum.on:4');
});

test('planechase alone: the table summary names only it', () => {
  const parts = { ...noParts(), planechase: true };
  assert.equal(summary(stateWith({ parts })).table, 'part.planechase');
  const withStorm = { ...noParts(), storm: true, planechase: true };
  assert.equal(summary(stateWith({ parts: withStorm })).table, 'part.storm, part.planechase');
});

test('everything off: sum.off for commander, titles, counters, table, actions', () => {
  const out = summary(stateWith({ parts: noParts() }));
  assert.equal(out.commander, 'sum.off');
  assert.equal(out.titles, 'sum.off');
  assert.equal(out.counters, 'sum.off');
  assert.equal(out.table, 'sum.off');
  assert.equal(out.actions, 'sum.off');
  // life and flow still say what they say with no parts.
  assert.equal(out.life, 'sum.start:40, sum.steps:1 / 5');
  assert.equal(out.flow, 'sum.noTimer');
});