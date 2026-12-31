// The "Problems?" help for phones that cannot connect (public/connect-help.js). Plain node, no browser.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const VLConnectHelp = require('../public/connect-help.js');
const I18N = require('../public/i18n.js');

const NOW = 1_700_000_000_000;
const MIN = 60 * 1000;

test('loadsKey: the answer depends on what runs the server', () => {
  assert.equal(VLConnectHelp.loadsKey({ tvServer: true, kind: 'tv' }), 'help.loadsTv');
  assert.equal(VLConnectHelp.loadsKey({ kind: 'docker' }), 'help.loadsDocker');
  assert.equal(VLConnectHelp.loadsKey({ kind: 'desktop' }), 'help.loadsPc');
  assert.equal(VLConnectHelp.loadsKey({ kind: 'server' }), 'help.loadsPc');
});

test('loadsKey: a game hosted by the phone app gets its own answer, before the other cases', () => {
  assert.equal(VLConnectHelp.loadsKey({ app: true, kind: 'desktop' }), 'help.loadsApp');
  assert.equal(VLConnectHelp.loadsKey({ app: true, tvServer: true, kind: 'tv' }), 'help.loadsApp');
});

test('update: a phone app host shows the answer and neither the wait nor the ok line', () => {
  const parts = {};
  const part = (name) => (parts[name] ||= {
    dataset: {}, parentElement: {}, hidden: null, classList: { toggle: (c, on) => { parts[name].hidden = on; } },
  });
  const el = { querySelector: (sel) => part(sel.match(/"(\w+)"/)[1]) };
  const applied = I18N.apply;
  I18N.apply = () => {};
  try {
    VLConnectHelp.update(el, { app: true, phoneSeen: 0, serverNow: NOW });
  } finally {
    I18N.apply = applied;
  }
  assert.equal(parts.loads.dataset.i18nHtml, 'help.loadsApp');
  assert.equal(parts.wait.hidden, true);
  assert.equal(parts.ok.hidden, true);
});

test('phoneArrived: a phone seen within the last ten minutes', () => {
  assert.equal(VLConnectHelp.phoneArrived({ phoneSeen: 0, serverNow: NOW }), false); // never
  assert.equal(VLConnectHelp.phoneArrived({ serverNow: NOW }), false); // not reported
  assert.equal(VLConnectHelp.phoneArrived({ phoneSeen: NOW, serverNow: NOW }), true); // just now
  assert.equal(VLConnectHelp.phoneArrived({ phoneSeen: NOW - 11 * MIN, serverNow: NOW }), false); // 11 minutes ago
});

test('every help key exists in English and German', () => {
  const keys = [
    'help.title', 'help.wait', 'help.ok', 'help.ask', 'help.loads', 'help.loadsPc', 'help.loadsDocker',
    'help.loadsTv', 'help.loadsApp', 'help.notFound', 'help.notFoundText', 'help.guest', 'help.guestText',
  ];
  try {
    for (const lang of ['en', 'de']) {
      I18N.setLang(lang);
      for (const key of keys) assert.notEqual(I18N.t(key), key, `${key} missing in ${lang}`);
    }
  } finally {
    I18N.setLang('en');
  }
});
