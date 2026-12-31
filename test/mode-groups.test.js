// The game mode groups of the pages (public/common.js, public/i18n.js).
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const VL = require('../public/common.js');
const I18N = require('../public/i18n.js');
global.I18N = I18N;
I18N.setLang('en');

test.after(() => {
  I18N.setLang('en');
  delete global.I18N;
});

const selectHtml = (formats, format) => VL.formatSelectHtml({ settings: { format }, formats }, 'mode');

test('modeGroups: Magic, other games, then the rest, in the given order inside a group', () => {
  const own1 = { id: 'own1', name: 'Own 1' };
  const other1 = { id: 'other1', name: 'Other 1', game: 'other' };
  const mtg1 = { id: 'mtg1', name: 'Magic 1', game: 'mtg' };
  const own2 = { id: 'own2', name: 'Own 2' };
  const mtg2 = { id: 'mtg2', name: 'Magic 2', game: 'mtg' };
  const other2 = { id: 'other2', name: 'Other 2', game: 'other' };
  assert.deepEqual(VL.modeGroups([own1, other1, mtg1, own2, mtg2, other2]), [
    { id: 'mtg', modes: [mtg1, mtg2] },
    { id: 'other', modes: [other1, other2] },
    { id: 'own', modes: [own1, own2] },
  ]);
});

test('modeGroups: empty groups are left out, a missing or unknown game is own', () => {
  const custom = { id: 'custom', name: 'Custom' }; // the custom mode has no game
  const odd = { id: 'odd', name: 'Odd', game: 'something' };
  assert.deepEqual(VL.modeGroups([custom, odd]), [{ id: 'own', modes: [custom, odd] }]);
  assert.deepEqual(VL.modeGroups([{ id: 'a', game: 'mtg' }]).map((g) => g.id), ['mtg']);
  assert.deepEqual(VL.modeGroups([{ id: 'a', game: 'other' }]).map((g) => g.id), ['other']);
  assert.deepEqual(VL.modeGroups([]), []);
});

test('formatSelectHtml: one optgroup per group, the selected mode marked', () => {
  const html = selectHtml([
    { id: 'mine', name: 'Mine', life: 30 },
    { id: 'other', name: 'Other', game: 'other', life: 20 },
    { id: 'commander', name: 'Commander', game: 'mtg', life: 40 },
  ], 'other');
  assert.equal(html, '<select id="mode">'
    + '<optgroup label="Magic"><option value="commander">Commander – 40 life</option></optgroup>'
    + '<optgroup label="Other games"><option value="other" selected>Other – 20 life</option></optgroup>'
    + '<optgroup label="Your own"><option value="mine">Mine – 30 life</option></optgroup>'
    + '</select>');
});

test('formatSelectHtml: with one group there is no optgroup', () => {
  const html = selectHtml([
    { id: 'a', name: 'Alpha', game: 'mtg', life: 40 },
    { id: 'b', name: 'Beta', game: 'mtg', life: 20 },
  ], 'b');
  assert.equal(html, '<select id="mode"><option value="a">Alpha – 40 life</option><option value="b" selected>Beta – 20 life</option></select>');
  assert.ok(!html.includes('optgroup'));
});

test('formatSelectHtml: the group label is escaped', () => {
  const t = I18N.t;
  I18N.t = (key, params) => (key.startsWith('fmt.group.') ? 'A "B" <C> & \'D\'' : t(key, params));
  try {
    const html = selectHtml([
      { id: 'a', name: 'Alpha', game: 'mtg', life: 40 },
      { id: 'b', name: 'Beta', life: 20 },
    ], 'a');
    assert.ok(html.includes('label="A &quot;B&quot; &lt;C&gt; &amp; &#39;D&#39;"'));
    assert.ok(!html.includes('<C>'));
    assert.ok(!html.includes('label="A "B"'));
  } finally {
    I18N.t = t;
  }
});

test('formatSelectHtml: the group labels in English and German', () => {
  const formats = [
    { id: 'commander', name: 'Commander', game: 'mtg', life: 40 },
    { id: 'other', name: 'Other', game: 'other', life: 20 },
    { id: 'mine', name: 'Mine', life: 30 },
  ];
  try {
    let html = selectHtml(formats, 'commander');
    assert.ok(html.includes('<optgroup label="Magic">'));
    assert.ok(html.includes('<optgroup label="Other games">'));
    assert.ok(html.includes('<optgroup label="Your own">'));
    assert.ok(html.includes('40 life'));

    I18N.setLang('de');
    html = selectHtml(formats, 'commander');
    assert.ok(html.includes('<optgroup label="Magic">'));
    assert.ok(html.includes('<optgroup label="Andere Spiele">'));
    assert.ok(html.includes('<optgroup label="Eigene">'));
    assert.ok(html.includes('40 Leben'));
  } finally {
    I18N.setLang('en');
  }
});
