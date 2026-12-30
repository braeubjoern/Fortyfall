// Test helpers: start a real server in a temp folder and talk to it like a phone or console would.
'use strict';

const { spawn } = require('child_process');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const net = require('net');
const { io } = require('socket.io-client');
const AVATARS = require('../public/avatars.js');

// VIBELIFE_ROOT runs the tests against another copy of the app (e.g. the pruned one, runtime.test.js).
// keeps the old name: VIBELIFE_ROOT is the variable the tests read
const ROOT = process.env.VIBELIFE_ROOT || path.join(__dirname, '..');
const PIN = '4711';

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

// Starts server.js with its own state folder. env overrides the defaults (ADMIN_PIN: '' = no PIN).
// dir: reuse a state folder (to test a restart).
// Another test process can take the free port before the server does: then it tries again with a new one.
async function startServer(options = {}, tries = 5) {
  try {
    return await startOnce(options);
  } catch (e) {
    if (tries > 1 && /EADDRINUSE|already in use/.test(e.message) && !(options.env && options.env.PORT)) return startServer(options, tries - 1);
    throw e;
  }
}
async function startOnce({ env = {}, dir, startMode = 'auto' } = {}) {
  const port = await freePort();
  // Most tests want a starting player at once, without everybody rolling for it: startMode 'roll' is the default of the app.
  if (!dir) {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fortyfall-test-'));
    if (startMode !== 'roll') fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify({ schema: 0, settings: { startMode } }), { mode: 0o600 });
  }
  const child = spawn(process.execPath, [path.join(ROOT, 'server.js')], {
    cwd: ROOT,
    env: {
      ...process.env,
      PORT: String(port),
      STATE_FILE: path.join(dir, 'state.json'),
      ADMIN_PIN: PIN,
      OPEN_BROWSER: '0',
      UPDATE_CHECK: '0', // no request to GitHub (test/update.test.js uses its own server)
      PUBLIC_URL: '',
      MDNS_NAME: '0', // no local name (test/mdns.test.js turns it on)
      ...env,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  child.stdout.on('data', (d) => { log += d; });
  child.stderr.on('data', (d) => { log += d; });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('server did not start:\n' + log)), 10000);
    child.stdout.on('data', () => {
      if (log.includes('Fortyfall is running')) { clearTimeout(timer); resolve(); }
    });
    child.on('exit', (code) => { clearTimeout(timer); reject(new Error(`server exited (${code}):\n${log}`)); });
  });
  const url = `http://localhost:${port}`;
  const clients = [];
  return {
    url,
    port,
    dir,
    log: () => log,
    // Socket.IO client like a browser on this machine. opts are passed to io() (e.g. extraHeaders).
    async connect(opts = {}) {
      const s = io(url, { transports: ['websocket'], forceNew: true, reconnection: false, ...opts });
      clients.push(s);
      s.last = null;
      s.on('state', (st) => { s.last = st; });
      await new Promise((resolve, reject) => {
        s.once('connect', resolve);
        s.once('connect_error', reject);
      });
      await waitFor(() => s.last);
      return s;
    },
    // Stops the server. It writes the state on SIGTERM (server.js).
    async stop() {
      for (const s of clients) s.close();
      if (child.exitCode !== null) return;
      child.kill('SIGTERM');
      await new Promise((r) => child.once('exit', r));
    },
  };
}

// A stand-in for GitHub's "latest release": answer() returns the JSON, or null for an error.
async function fakeGithub(answer) {
  const own = { requests: 0 };
  const srv = http.createServer((_req, res) => {
    own.requests++;
    const body = answer();
    res.writeHead(body === null ? 500 : 200, { 'content-type': 'application/json' });
    res.end(typeof body === 'string' ? body : JSON.stringify(body));
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  own.url = `http://127.0.0.1:${srv.address().port}/`;
  own.close = () => { srv.closeAllConnections(); srv.close(); };
  return own;
}

// Emits an event and resolves with the server's answer. Stays below the server's limit of
// 20 events per second and connection (more would be dropped without an answer).
async function call(socket, event, data) {
  if (socket.local) return socket.emitWithAck(event, data); // core-host.js: no server, no limit
  const t = (socket._sent = (socket._sent || []).filter((x) => Date.now() - x < 1050));
  if (t.length >= 19) await new Promise((r) => setTimeout(r, 1050 - (Date.now() - t[0])));
  socket._sent.push(Date.now());
  return socket.timeout(3000).emitWithAck(event, data);
}

async function waitFor(fn, ms = 3000) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error('waitFor timed out: ' + fn);
    await new Promise((r) => setTimeout(r, 20));
  }
}

// Waits for the next state broadcast that satisfies pred.
function nextState(socket, pred = () => true) {
  return waitFor(() => socket.last && pred(socket.last) && socket.last);
}

async function admin(srv) {
  const s = await srv.connect();
  const r = await call(s, 'admin:auth', { pin: PIN });
  if (!r.ok) throw new Error('admin login failed: ' + JSON.stringify(r));
  return s;
}

const COLORS = ['red', 'blue', 'green', 'yellow', 'purple', 'orange', 'teal', 'grey', 'pink'];

// Joins n players; returns [{ socket, id, token }].
async function joinPlayers(srv, n, avatars = AVATARS.ids) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const s = await srv.connect();
    const r = await call(s, 'player:join', { name: `P${i + 1}`, color: COLORS[i], avatar: avatars[i] });
    if (!r.ok) throw new Error('join failed: ' + JSON.stringify(r));
    out.push({ socket: s, id: r.id, token: r.token });
  }
  return out;
}

// A browser for the tests, or null without Playwright. Its pages go without what only costs time: animations are off
// (reducedMotion), the draw of the starting player is tapped away and a roll for it is made at once. newContext({ draw: true })
// keeps all of it.
// Nothing here takes 8 seconds, so a page that waits longer is a failure.
async function launch(chromium) {
  if (!chromium) return null;
  const browser = await chromium.launch({
    ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
    // A page that a test answers itself has no address: Chromium would refuse it the WebSocket to this computer.
    args: ['--disable-features=LocalNetworkAccessChecks,LocalNetworkAccessChecksWebSockets,BlockInsecurePrivateNetworkRequests'],
  });
  const newContext = browser.newContext.bind(browser);
  browser.newContext = async ({ draw = false, ...options } = {}) => {
    const ctx = await newContext(draw ? options : { reducedMotion: 'reduce', ...options });
    ctx.setDefaultTimeout(8000);
    if (!draw) await ctx.addInitScript(() => setInterval(() => {
      const ov = document.getElementById('draw');
      for (let i = 0; ov && !ov.classList.contains('hidden') && i < 2; i++) ov.click(); // the result, then away
      for (const b of document.querySelectorAll('.start-roll:not(.hidden) .sr-btn:not(.hidden), .start-roll.done:not(.hidden)')) b.click();
    }, 20));
    return ctx;
  };
  return browser;
}

module.exports = { startServer, fakeGithub, call, waitFor, nextState, admin, joinPlayers, PIN, COLORS, AVATARS, launch };
