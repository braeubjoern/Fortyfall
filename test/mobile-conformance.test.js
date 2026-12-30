// The network part of the phone app: the reference LanHost (mobile/dev/lanhost.mjs) must pass the
// conformance suite (mobile/conformance/run.mjs) with a real hub and host app behind it.
'use strict';

const { test, before, after } = require('node:test');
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
