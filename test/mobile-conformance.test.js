// The network part of the phone app: the reference LanHost (mobile/dev/lanhost.mjs) must pass the
// conformance suite (mobile/conformance/run.mjs) with a real hub and host app behind it, and the suite
// must catch each broken variant. The variants are the same source with one rule taken out.
'use strict';

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');
const { execFileSync, spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const LANHOST = path.join(ROOT, 'mobile', 'dev', 'lanhost.mjs');
const SUITE = path.join(ROOT, 'mobile', 'conformance', 'run.mjs');
const WS_ESM = pathToFileURL(path.join(ROOT, 'node_modules', 'ws', 'wrapper.mjs')).href;

let dist, lanDir, dir, lanModule;

before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ff-conf-'));
  dist = path.join(dir, 'app');
  execFileSync(process.execPath, [path.join(ROOT, 'mobile', 'scripts', 'build.mjs'), dist], { cwd: ROOT, stdio: 'pipe' });
  lanDir = path.join(dist, 'lan');
  lanModule = await import(pathToFileURL(LANHOST).href);
});

after(() => {
  if (dir) fs.rmSync(dir, { recursive: true, force: true });
});

// The suite against a LanHost: its output lines and exit code.
function runSuite(url) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [SUITE, '--url', url], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { out += d; });
    child.on('error', reject);
    child.on('close', (code) => resolve({ code, out }));
  });
}

// The app behind the LanHost, as the shell wires it: the hub, the host app, the game in memory.
async function realHost(lan) {
  const { createHub } = require(path.join(ROOT, 'mobile', 'host', 'hub.js'));
  const { createHostApp } = require(path.join(ROOT, 'mobile', 'host', 'app.js'));
  const QRCode = require('qrcode');
  const gamemodes = fs.readdirSync(path.join(ROOT, 'gamemodes')).filter((f) => f.endsWith('.json')).sort()
    .map((f) => ({ file: f, read: () => fs.readFileSync(path.join(ROOT, 'gamemodes', f), 'utf8') }));
  let saved = null;
  const hub = createHub({
    send: (id, text) => { lan.send({ id, text }).catch(() => hub.closed(id)); },
    close: (id) => { lan.close({ id }).catch(() => {}); },
  });
  const app = createHostApp({
    hub,
    storage: { read: async () => saved, write: async (text) => { saved = text; } },
    version: 'test',
    modes: gamemodes,
    joinUrl: () => '',
    qrSvg: (url) => QRCode.toString(url, { type: 'svg', margin: 1 }),
  });
  lan.on('open', ({ id }) => hub.open(id, { local: false }));
  lan.on('message', ({ id, text }) => hub.message(id, text));
  lan.on('close', ({ id }) => hub.closed(id));
  await app.start();
}

// A stand-in host for the broken variants: it greets, and echoes every message back. The real hub
// would close an over-long message itself, so only the echo shows a LanHost that let it through.
function echoHost(lan) {
  lan.on('open', ({ id }) => {
    lan.send({ id, text: JSON.stringify(['c', id]) }).catch(() => {});
    lan.send({ id, text: JSON.stringify(['e', 'state', {}]) }).catch(() => {});
  });
  lan.on('message', ({ id, text }) => { lan.send({ id, text }).catch(() => {}); });
}

// The same source with one rule taken out. The edit must change the source, or the test is void.
function variant(name, edits) {
  // The copy lives in a temporary folder: it finds mobile/routes.json where the original does.
  let src = fs.readFileSync(LANHOST, 'utf8')
    .replace("from 'ws'", `from '${WS_ESM}'`)
    .replace('const HERE = path.dirname(fileURLToPath(import.meta.url));', `const HERE = ${JSON.stringify(path.dirname(LANHOST))};`);
  for (const [from, to] of edits) {
    assert.ok(src.includes(from), `${name}: the source has no ${JSON.stringify(from)}`);
    src = src.replace(from, to);
  }
  const file = path.join(dir, `${name}.mjs`);
  fs.writeFileSync(file, src);
  return import(pathToFileURL(file).href);
}

test('lanhost: start on port 0, stop, and start again on the same port at once', { timeout: 20000 }, async () => {
  const lan = lanModule.createLanHost();
  const first = await lan.start({ port: 0, root: lanDir });
  assert.ok(first.port > 0);
  assert.ok(Array.isArray(first.addresses));
  await lan.stop();
  const again = await lan.start({ port: first.port, root: lanDir });
  assert.equal(again.port, first.port, 'the port is free again after stop()');
  await lan.stop();
});

test('lanhost: a port in use gives the code PORT', { timeout: 20000 }, async () => {
  const blocker = net.createServer();
  await new Promise((resolve) => blocker.listen(0, '0.0.0.0', resolve));
  const { port } = blocker.address();
  const lan = lanModule.createLanHost();
  try {
    await assert.rejects(lan.start({ port, root: lanDir }), (e) => e.code === 'PORT');
  } finally {
    await lan.stop();
    await new Promise((resolve) => blocker.close(resolve));
  }
});

test('lanhost: stop() ends the open connections and sends no events for them', { timeout: 20000 }, async () => {
  const lan = lanModule.createLanHost();
  const { port } = await lan.start({ port: 0, root: lanDir });
  const WebSocket = require('ws');
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, { headers: { Origin: `http://127.0.0.1:${port}` } });
  await new Promise((resolve, reject) => { ws.once('open', resolve); ws.once('error', reject); });
  const closed = new Promise((resolve) => ws.once('close', resolve));
  const events = [];
  lan.on('close', (e) => events.push(e));
  await lan.stop();
  await closed;
  assert.deepEqual(events, [], 'stop() is not reported as a close event');
});

test('the suite passes against lanhost.mjs with a real hub and host app behind it', { timeout: 300000 }, async () => {
  const lan = lanModule.createLanHost();
  await realHost(lan);
  const { port } = await lan.start({ port: 0, root: lanDir });
  try {
    const r = await runSuite(`http://127.0.0.1:${port}`);
    assert.equal(r.code, 0, r.out);
    assert.equal(r.out.split('\n').filter((l) => l.startsWith('ok ')).length >= 30, true, r.out);
    assert.doesNotMatch(r.out, /FAILED/);
  } finally {
    await lan.stop();
  }
});

// Each broken variant must fail the suite on its own line.
const VARIANTS = [
  ['no-origin', [["function originOk(req) {", "function originOk(req) { return true;"]], 'Origin is checked before the upgrade'],
  ['no-host', [["function hostOk(host) {", "function hostOk(host) { return true;"]], 'a foreign Host gets 403 on files and /ws'],
  ['traversal', [["function lanFile(root, urlPath) {", "function lanFile(root, urlPath) { return path.join(root, decodeURIComponent(urlPath.split('?')[0]).slice(1));"]], 'no file outside lan/ is served'],
  ['no-size-limit', [["maxPayload: MAX_MESSAGE", "maxPayload: 1 << 30"]], 'a message over 65536 bytes closes the connection'],
];

// At the same time: each has its own host and port, and most of a run is waiting.
describe('broken variants', { concurrency: true }, () => {
  for (const [name, edits, failing] of VARIANTS) {
    test(`the suite fails on a LanHost without the rule of "${failing}"`, { timeout: 300000 }, async () => {
      const mod = await variant(name, edits);
      const lan = mod.createLanHost();
      echoHost(lan);
      const { port } = await lan.start({ port: 0, root: lanDir });
      try {
        const r = await runSuite(`http://127.0.0.1:${port}`);
        assert.notEqual(r.code, 0, r.out);
        assert.match(r.out, new RegExp(`^FAILED ${failing.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}`, 'm'), r.out);
      } finally {
        await lan.stop();
      }
    });
  }
});
