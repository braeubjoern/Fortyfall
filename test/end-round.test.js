// The table's lobby offers "End the round" (public/table.js wait panel) when everybody sits on this
// device, with the same text and confirmation as the other exits there; the server signs everybody out
// (covered in server.test.js, "ending a running game"). Plain Node checks of the lines, as in
// cards-button.test.js.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const table = read('public/table.js');
const i18n = read('public/i18n.js');
const VL = require('../public/rules.js');

test('table lobby: End the round beside Edit and Leave, shown only when all players sit on this device', () => {
  assert.match(table, /data-act="leave">\$\{t\('wait\.leave'\)\}<\/button>\s*<button[^>]*data-act="end-round"[^>]*>\$\{t\('end\.quit'\)\}/, 'in the same row, with the text of the dialog after a win');
  assert.match(table, /querySelector\('\[data-act="end-round"\]'\)\?\.classList\.toggle\('hidden', !allHere\(\)\)/, 'hidden unless allHere()');
});

test('table lobby: End the round asks first, then signs everybody out like the dialog after a win', () => {
  assert.match(table, /case 'end-round':[\s\S]*?ask\(s, t\('end\.quitQ'\), t\('end\.quit'\)\)/, 'the in-panel question, as with Leave there');
  assert.match(table, /case 'end-round':[\s\S]*?emit\('player:again', \{ quit: true, tokens: tokens\(\) \}/, 'the same quit, with the logins of all seats');
  assert.match(table, /case 'end-round':[\s\S]*?VLShared\.setAll\(\[\]\); location\.replace\('\/play'\)/, 'this device forgets its seats, as in end.js');
});

test('allHere: every seat holds a player and no player sits elsewhere', () => {
  const state = { players: [{ id: 'a' }, { id: 'b' }] };
  assert.equal(VL.allHere(state, [{ id: 'a' }, { id: 'b' }]), true);
  assert.equal(VL.allHere(state, [{ id: 'a' }, null]), false, 'one seat has not signed in');
  assert.equal(VL.allHere(state, [{ id: 'a' }]), false, 'a player sits on another device');
  assert.equal(VL.allHere(null, []), false, 'no state yet');
});

test('table: a changed allHere() is shown on the other seats at once, only their button toggled', () => {
  assert.match(table, /const allHere = \(\) => VL\.allHere\(state, seats\.map\(me\)\);/);
  assert.match(table, /function syncHere\(\) \{[\s\S]*?if \(here === hereShown\) return;/, 'only when the answer really changed, so no loop');
  assert.match(table, /seats\.forEach\(\(x\) => x\.body\.querySelector\('\[data-act="end-round"\]'\)\?\.classList\.toggle\('hidden', !here\)\);/, 'toggle the button only: no open sheet or form of theirs is rebuilt');
  assert.match(table, /function refresh\(s\) \{\s*render\(s\);\s*syncHere\(\);/, 'every redraw of a seat (hello, join, sign-out) reaches the others');
  assert.match(table, /function renderAll\(\) \{\s*seats\.forEach\(render\);\s*hereShown = allHere\(\);/, 'a new state shows it everywhere and keeps the shown answer');
  assert.match(table, /!allHere\(\)[\s\S]*?data-act="stop"/, 'the More sheet reads allHere() fresh when it next opens');
});

test('End the round: the question exists in English and German', () => {
  assert.ok(i18n.includes(`'end.quitQ': 'End the round? Everybody on this device is signed out.'`));
  assert.ok(i18n.includes(`'end.quitQ': 'Runde beenden? Alle auf diesem Gerät werden abgemeldet.'`));
});
