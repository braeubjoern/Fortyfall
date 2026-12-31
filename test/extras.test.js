// The optional parts (server/extras/) and the group ("game") of a mode in the pages' state.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { startServer, admin, nextState } = require('./helpers');
const { start } = require('../server/extras/index');
const host = require('../server/core/host');
const coreState = require('../server/core/state');
const { gameView } = require('../server/core/view');

test('an extra that throws does not stop the next one and is reported', () => {
  const warnings = [];
  const original = console.warn;
  console.warn = (text) => warnings.push(text);
  const ctx = { app: {}, io: {} };
  const started = [];
  try {
    start(ctx, [
      { name: 'bad', start: () => { throw new Error('boom'); } },
      { name: 'good', start: (c) => started.push(c) },
    ]);
  } finally {
    console.warn = original;
  }
  assert.deepEqual(warnings, ['Extra bad not started: boom']);
  assert.deepEqual(started, [ctx]);
});

test('the state of a started server has no features', async () => {
  const srv = await startServer();
  try {
    const gm = await admin(srv);
    const st = await nextState(gm, (s) => Array.isArray(s.formats));
    assert.deepEqual(st.features, { cards: false });
  } finally {
    await srv.stop();
  }
});

test('gameView passes the group of a mode on and leaves it out when missing', () => {
  coreState.store.state = coreState.initialState(null);
  const formats = host.formats;
  try {
    host.formats = [
      { id: 'magic', name: 'Magic', life: 40, shared: false, game: 'mtg' },
      { id: 'other', name: 'Other', life: 20, shared: false, game: 'other' },
      { id: 'plain', name: 'Plain', life: 30, shared: false },
      { id: 'custom', name: 'Custom life total', life: null },
    ];
    const byId = Object.fromEntries(gameView(0).formats.map((f) => [f.id, f]));
    assert.equal(byId.magic.game, 'mtg');
    assert.equal(byId.other.game, 'other');
    assert.equal('game' in byId.plain, false);
    assert.equal('game' in byId.custom, false);
  } finally {
    host.formats = formats;
  }
});

// The JS files under a folder, in every subfolder.
function jsFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const file = path.join(dir, e.name);
    if (e.isDirectory()) return jsFiles(file);
    return e.name.endsWith('.js') ? [file] : [];
  });
}

test('no file in server/core or public requires extras', () => {
  const root = path.join(__dirname, '..');
  for (const dir of ['server/core', 'public']) {
    for (const file of jsFiles(path.join(root, dir))) {
      const text = fs.readFileSync(file, 'utf8');
      assert.ok(!/require\s*\([^)]*extras/.test(text), file);
    }
  }
});
