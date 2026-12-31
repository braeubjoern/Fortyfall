// The layout of the life buttons (setting lifeLayout): server, saved games, texts and the grids.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { store, freshState, completeState, SCHEMA } = require('../server/core/state');
const host = require('../server/core/host');
const adminEvents = require('../server/core/events/admin');
const I18N = require('../public/i18n.js');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

// The settings handler of the console, with two made-up modes that fit the default rules.
function setupSettings() {
  const handlers = {};
  const base = freshState().settings;
  const mode = (id, life) => ({ id, name: id, life, shared: false, goal: null, steps: [1, 5], cmdLethal: 21, parts: { ...base.parts }, opts: { ...base.opts } });
  const formats = host.formats;
  host.formats = [mode('commander', 40), mode('duel', 20), { id: 'custom', name: 'Custom life total', life: null }];
  store.state = freshState();
  adminEvents({
    io: { emit() {} },
    adminOn: (name, fn) => { handlers[name] = fn; },
    removePlayer() {},
    logEvent() {},
    hostSettings: () => ({ error: null, apply() {} }),
  });
  return { settings: handlers['admin:settings'], restore: () => { host.formats = formats; } };
}

test('lifeLayout: sign is the default, value can be set, an unknown value changes nothing', () => {
  const { settings, restore } = setupSettings();
  try {
    assert.equal(store.state.settings.lifeLayout, 'sign');
    assert.equal(settings({ lifeLayout: 'value' }), undefined);
    assert.equal(store.state.settings.lifeLayout, 'value');
    assert.equal(store.state.settings.format, 'commander', 'the layout is not a rule of a mode');
    assert.equal(settings({ lifeLayout: 'sideways', language: 'de' }), 'err.notPossible');
    assert.equal(store.state.settings.lifeLayout, 'value');
    assert.equal(store.state.settings.language, 'en', 'a refused message changes nothing');
  } finally {
    restore();
  }
});

test('lifeLayout: changing the mode keeps it and setting it does not make the mode custom', () => {
  const { settings, restore } = setupSettings();
  try {
    settings({ lifeLayout: 'value' });
    settings({ format: 'duel' });
    assert.equal(store.state.settings.format, 'duel');
    assert.equal(store.state.settings.startingLife, 20);
    assert.equal(store.state.settings.lifeLayout, 'value');
    settings({ lifeLayout: 'sign' });
    assert.equal(store.state.settings.format, 'duel');
  } finally {
    restore();
  }
});

test('lifeLayout: an old saved game gets sign, a saved value stays', () => {
  assert.equal(freshState().schema, SCHEMA);
  const mode = (settings) => completeState({ ...freshState(), settings }).settings;
  assert.equal(mode({}).lifeLayout, 'sign');
  assert.equal(mode({ lifeLayout: 'value' }).lifeLayout, 'value');
  assert.equal(mode({ lifeLayout: 'bogus' }).lifeLayout, 'sign');
  const old = JSON.parse(JSON.stringify(freshState()));
  delete old.settings.lifeLayout;
  old.schema = 6;
  assert.equal(completeState(old).settings.lifeLayout, 'sign');
});

test('lifeLayout: the texts in English and German', () => {
  try {
    I18N.setLang('en');
    assert.equal(I18N.t('con.layout'), 'Layout');
    assert.equal(I18N.t('set.lifeLayout'), 'Life buttons');
    assert.equal(I18N.t('set.lifeLayoutSign'), 'Minus left, plus right');
    assert.equal(I18N.t('set.lifeLayoutValue'), 'Same number on one side');
    assert.equal(I18N.t('set.lifeLayoutInfo'), 'Applies to all players, on their own phones and on a shared device.');
    I18N.setLang('de');
    assert.equal(I18N.t('con.layout'), 'Layout');
    assert.equal(I18N.t('set.lifeLayout'), 'Lebensknöpfe');
    assert.equal(I18N.t('set.lifeLayoutSign'), 'Minus links, Plus rechts');
    assert.equal(I18N.t('set.lifeLayoutValue'), 'Gleiche Zahl auf einer Seite');
    assert.equal(I18N.t('set.lifeLayoutInfo'), 'Gilt für alle Spieler auf ihrem eigenen Handy und auf einem gemeinsamen Gerät.');
  } finally {
    I18N.setLang('en');
  }
});

test('lifeLayout: the setting in the System tab and on the life containers of the pages', () => {
  const html = read('public/index.html');
  assert.ok(html.includes('id="setLifeLayout"'));
  assert.ok(html.includes('<option value="sign" data-i18n="set.lifeLayoutSign">'));
  assert.ok(html.includes('<option value="value" data-i18n="set.lifeLayoutValue">'));
  assert.ok(read('public/console-settings.js').includes("setLifeLayout: (el) => ({ lifeLayout: el.value })"));
  assert.ok(read('public/play.js').includes("dataset.layout = state.settings.lifeLayout === 'value' ? 'value' : 'sign'"));
  assert.ok(read('public/table.js').includes("dataset.layout = state.settings.lifeLayout === 'value' ? 'value' : 'sign'"));
});

test('gave up: the life buttons on the phone and at the table are disabled', () => {
  const play = read('public/play.js');
  const table = read('public/table.js');
  const css = read('styles/play.css');
  assert.ok(play.includes('const gaveUp = VL.gaveUp(p, state)'));
  assert.ok(play.includes('b.disabled = gaveUp'), 'phone life buttons');
  assert.ok(!play.includes('aria-disabled'), 'the life number keeps its full look');
  assert.ok(!css.includes('.g-life[aria-disabled="true"]'), 'the read-only sheet of the last changes stays open for everybody');
  assert.ok(table.includes('VL.gaveUp(p, state)'));
  assert.ok(table.includes('b.disabled = gaveUp'), 'table life buttons');
  assert.ok(css.includes('.lbtn:disabled'), 'the look of disabled buttons');
});

test('lifeLayout: every grid of the life buttons has the value areas, one step stays unchanged', () => {
  const css = read('styles/play.css');
  const count = (text) => css.split(text).length - 1;
  // p1 over m1 on the left, p2 over m2 on the right: with the life above (portrait, high and narrow panels)
  assert.ok(count('.life-area[data-layout="value"][data-n="2"]') >= 2, 'own phone upright and landscape');
  assert.ok(count('"life life" "p1 p2" "m1 m2"') >= 3, 'life above: own phone, high panel, narrow panel');
  // ... and with the life in the middle (landscape phone, the shared panels, the case with own buttons)
  assert.ok(count('"p1 life p2" "m1 life m2"') >= 4, 'life in the middle');
  assert.ok(css.includes('.seat .seat-body:has(.s-btns) .s-life[data-layout="value"][data-n="2"]'));
  assert.ok(count('[data-layout="value"][data-n="2"]') >= 7);
  assert.equal(count('[data-layout="value"][data-n="1"]'), 0);
});
