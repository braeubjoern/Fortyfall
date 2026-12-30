// The builds ship only the dependency files found by scripts/runtime-files.mjs. This prunes a copy of
// the app like the desktop build and the container do, and plays a short game on it:
// a file the app needs but the analysis missed makes it fail.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');

test('the pruned app starts and plays a game', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fortyfall-pruned-'));
  try {
    for (const f of ['server.js', 'server', 'package.json', 'public', 'gamemodes', 'node_modules']) {
      fs.cpSync(path.join(ROOT, f), path.join(dir, f), { recursive: true });
    }
    const out = execFileSync(process.execPath, [path.join(ROOT, 'scripts/prune-deps.mjs'), dir], { encoding: 'utf8' });
    assert.match(out, /kept \d+ files/);
    assert.ok(!fs.existsSync(path.join(dir, 'node_modules/@types')), 'type definitions removed');
    assert.ok(!fs.existsSync(path.join(dir, 'node_modules/yargs')), 'qrcode command line tool removed');
    assert.ok(fs.existsSync(path.join(dir, 'node_modules/express/LICENSE')), 'license files kept');

    // keeps the old name: VIBELIFE_ROOT is the variable the helpers read
    const game = `const h = require('./test/helpers');
      (async () => {
        const srv = await h.startServer();
        const gm = await h.admin(srv);
        const [a] = await h.joinPlayers(srv, 2);
        await h.call(gm, 'admin:start');
        await h.call(a.socket, 'player:life', { delta: -1 });
        const st = await h.nextState(gm, (x) => x.players.some((p) => p.life === 39));
        const pages = await Promise.all(['/', '/play', '/admin', '/about', '/api/join-info', '/socket.io/socket.io.js'].map(async (u) => (await fetch(srv.url + u)).status));
        await srv.stop();
        console.log(JSON.stringify([st.phase, ...pages]));
        process.exit(0);
      })().catch((e) => { console.error(e); process.exit(1); });`;
    const r = spawnSync(process.execPath, ['-e', game], { cwd: ROOT, env: { ...process.env, VIBELIFE_ROOT: dir }, encoding: 'utf8', timeout: 20000 });
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(JSON.parse(r.stdout.trim().split('\n').at(-1)), ['running', 200, 200, 200, 200, 200, 200]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
