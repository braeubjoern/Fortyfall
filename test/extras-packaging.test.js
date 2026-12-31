// The optional parts (server/extras/ and public/extras/) stay out of the Android TV app,
// but the desktop app, the container and the phone app ship them. copyServerFiles
// (scripts/stage-files.mjs) does the copying for the server builds.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');

const ROOT = path.join(__dirname, '..');

function write(root, file) {
  const p = path.join(root, file);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, `${file}\n`);
}

test('copyServerFiles: with extras everything is copied, without them only server/extras and public/extras stay out', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ff-extras-'));
  try {
    const project = path.join(tmp, 'project');
    for (const f of [
      'server/a.js',
      'server/extras/index.js',
      'server/core/extras/keep.js',
      'public/a.js',
      'public/extras/cards.js',
      'gamemodes/x.json',
      'server.js',
      'package.json',
      'package-lock.json',
    ]) {
      write(project, f);
    }

    const { copyServerFiles } = await import(pathToFileURL(path.join(ROOT, 'scripts', 'stage-files.mjs')).href);

    const withExtras = path.join(tmp, 'with-extras');
    const withoutExtras = path.join(tmp, 'without-extras');
    copyServerFiles(project, withExtras);
    copyServerFiles(project, withoutExtras, { extras: false });

    const has = (dir, file) => fs.existsSync(path.join(dir, file));
    const always = [
      'server.js',
      'package.json',
      'package-lock.json',
      'server/a.js',
      // A folder called extras deeper in the tree is not an optional part and is always copied.
      'server/core/extras/keep.js',
      'public/a.js',
      'gamemodes/x.json',
    ];
    for (const f of always) {
      assert.ok(has(withExtras, f), `${f} is copied with extras`);
      assert.ok(has(withoutExtras, f), `${f} is copied without extras`);
    }
    assert.ok(has(withExtras, 'server/extras/index.js'), 'server/extras/index.js is copied with extras');
    assert.ok(has(withExtras, 'public/extras/cards.js'), 'public/extras/cards.js is copied with extras');
    assert.ok(!has(withoutExtras, 'server/extras/index.js'), 'server/extras/index.js stays out without extras');
    assert.ok(!has(withoutExtras, 'public/extras/cards.js'), 'public/extras/cards.js stays out without extras');
    assert.ok(!has(withoutExtras, 'server/extras'), 'the server/extras folder stays out');
    assert.ok(!has(withoutExtras, 'public/extras'), 'the public/extras folder stays out');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('the Android TV app passes --no-extras, the desktop build does not, and the phone build ships the extras', () => {
  const gradle = fs.readFileSync(path.join(ROOT, 'android-tv', 'app', 'build.gradle.kts'), 'utf8');
  assert.match(gradle, /--no-extras/);
  assert.ok(gradle.includes('stage-files.mjs'), 'stage-files.mjs is an input of the TV staging task');

  const desktop = fs.readFileSync(path.join(ROOT, 'desktop', 'scripts', 'stage.mjs'), 'utf8');
  assert.ok(!desktop.includes('--no-extras'), 'the desktop build ships the extras');

  const mobile = fs.readFileSync(path.join(ROOT, 'mobile', 'scripts', 'build.mjs'), 'utf8');
  assert.match(mobile, /extras/, 'the phone build ships public/extras');
  assert.match(mobile, /cards-worker\.js/, 'and builds the card download worker for the app');
  assert.doesNotMatch(mobile, /parts\[0\] === 'extras'/, 'the phone build no longer leaves public/extras out');
});
