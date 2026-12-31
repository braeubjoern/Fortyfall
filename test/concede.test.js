// Giving up (concede): with shared team life the whole team goes out, so the question says so; alone it
// stays as it was. The choice of the text key is VL.concedeQuestion in public/rules.js (plain Node);
// the asking itself is the one place in public/seat.js, used by the phone and the table alike.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const VL = require('../public/rules.js');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const seat = read('public/seat.js');
const i18n = read('public/i18n.js');
const play = read('public/play.js');
const table = read('public/table.js');

const player = (id, team = null) => ({ id, team });
const state = (players, sharedLife = true) => ({ players, settings: { sharedLife } });

test('concede question: a shared team of more than one player asks for the whole team', () => {
  const st = state([player('a', 1), player('b', 1), player('c', 2), player('d', 2)]);
  assert.equal(VL.concedeQuestion(st.players[0], st), 'concede.qTeam');
  assert.equal(VL.concedeQuestion(st.players[2], st), 'concede.qTeam');
});

test('concede question: without shared life for more than one player it stays the old question', () => {
  const teams = [player('a', 1), player('b', 1)];
  assert.equal(VL.concedeQuestion(teams[0], state(teams, false)), 'concede.q', 'teams but no shared life');
  assert.equal(VL.concedeQuestion(player('a'), state([player('a'), player('b')])), 'concede.q', 'no team');
  assert.equal(VL.concedeQuestion(teams[0], state([teams[0], player('c', 2)])), 'concede.q', 'a team of one');
});

test('concede question: the team text exists in English and German, the old one unchanged', () => {
  assert.ok(i18n.includes(`'concede.qTeam': 'Really concede? Your whole team is out of the game but stays on the dashboard.'`));
  assert.ok(i18n.includes(`'concede.qTeam': 'Wirklich aufgeben? Dein ganzes Team scheidet aus, bleibt aber auf dem Dashboard.'`));
  assert.ok(i18n.includes(`'concede.q': 'Really concede? You are out of the game but stay on the dashboard.'`));
  assert.ok(i18n.includes(`'concede.q': 'Wirklich aufgeben? Du scheidest aus, bleibst aber auf dem Dashboard.'`));
});

test('seat asks with the chosen key, and the phone and the table ask through the seat', () => {
  assert.match(seat, /VL\.concedeQuestion\(p, o\.state\(\)\)/, 'the one place that asks');
  assert.doesNotMatch(seat, /I18N\.t\('concede\.q'\)/, 'no hard-coded old question left');
  assert.match(play, /seat\.concede/, 'the phone button goes through the seat');
  assert.match(table, /case 'concede': s\.concede\(\);/, 'the table button goes through its seat');
});
