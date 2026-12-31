// Checks a LanHost from outside, with the phone app's rules (mobile/PROTOCOL.md, "The network part"):
//   node mobile/conformance/run.mjs --url http://<ip>:<port>
// The app behind it needs a game in the lobby; no player is needed. Only Node.js and ws: raw requests
// and raw sockets where a client would change the request. One line per check, exit code 0 only if all pass.
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';

const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const { COLORS } = require(path.join(ROOT, 'server', 'core', 'limits.js'));
const AVATARS = require(path.join(ROOT, 'public', 'avatars.js'));

const argUrl = process.argv[process.argv.indexOf('--url') + 1];
if (process.argv.indexOf('--url') < 0 || !argUrl) {
  console.error('usage: node mobile/conformance/run.mjs --url http://<ip>:<port>');
  process.exit(2);
}
const base = new URL(argUrl);
const HOST = base.host;
const ORIGIN = `http://${HOST}`;
const WS_URL = `ws://${HOST}/ws`;
const CHECK_MS = 6000;
// How long an answer may take while another client does not read. Only a run beside many other programs sets more.
const ANSWER_MS = Number(process.env.FORTYFALL_ANSWER_MS) || 1000;
const SECURITY = {
  // Word for word the one of the server.
  'content-security-policy': /'Content-Security-Policy': "([^"]+)"/.exec(fs.readFileSync(path.join(ROOT, 'server', 'http.js'), 'utf8'))[1],
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
};

const sockets = new Set(); // everything opened by a check: closed at the end of it
let ackSeq = 0;

// ---------- raw requests

function raw({ method = 'GET', target, headers = {}, noHost = false }) {
  return new Promise((resolve, reject) => {
    const h = { ...headers };
    if (!noHost) h.Host ??= HOST;
    const req = http.request({ host: base.hostname, port: base.port, method, path: target, headers: h, setHost: false }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
      res.on('error', reject);
    });
    req.setTimeout(CHECK_MS - 500, () => req.destroy(new Error('no answer')));
    req.on('error', reject);
    req.end();
  });
}

// An upgrade request as raw HTTP: 101 when accepted, else the status of the refusal.
function rawUpgrade({ target = '/ws', headers = {}, noHost = false }) {
  return new Promise((resolve, reject) => {
    const h = { Connection: 'Upgrade', Upgrade: 'websocket', 'Sec-WebSocket-Version': '13', 'Sec-WebSocket-Key': crypto.randomBytes(16).toString('base64'), ...headers };
    if (!noHost) h.Host ??= HOST;
    const req = http.request({ host: base.hostname, port: base.port, path: target, headers: h, setHost: false });
    req.on('upgrade', (res, socket) => { socket.destroy(); resolve({ status: 101 }); });
    req.on('response', (res) => { res.resume(); resolve({ status: res.statusCode }); });
    req.setTimeout(CHECK_MS - 500, () => req.destroy(new Error('no answer')));
    req.on('error', reject);
    req.end();
  });
}

// ---------- WebSocket clients

const isObj = (t) => { try { return JSON.parse(t); } catch { return undefined; } };

class Phone {
  constructor(ws) {
    this.ws = ws;
    this.inbox = [];
    this.waiters = [];
    this.closedAt = null;
    ws.on('message', (d) => { this.inbox.push(d.toString('utf8')); this.pump(); });
    ws.on('close', () => { this.closedAt = Date.now(); this.pump(); });
    ws.on('error', () => {});
  }

  pump() {
    for (let i = 0; i < this.waiters.length;) {
      const idx = this.inbox.findIndex(this.waiters[i].pred);
      if (idx < 0) { i++; continue; }
      const [m] = this.inbox.splice(idx, 1);
      this.waiters.splice(i, 1)[0].resolve(m);
    }
  }

  // The next message that matches, in the order they came; no match in time is a failure.
  next(pred, ms = 2000) {
    return new Promise((resolve, reject) => {
      const w = { pred, resolve: (m) => { clearTimeout(timer); resolve(m); } };
      const timer = setTimeout(() => {
        this.waiters = this.waiters.filter((x) => x !== w);
        reject(new Error(`no matching message in ${ms} ms`));
      }, ms);
      this.waiters.push(w);
      this.pump();
    });
  }

  send(arr) { this.ws.send(JSON.stringify(arr)); }

  async ask(event, data) {
    const id = ++ackSeq;
    this.send(['e', event, data ?? null, id]);
    const m = await this.next((t) => { const a = isObj(t); return Array.isArray(a) && a[0] === 'a' && a[1] === id; });
    return isObj(m)[2];
  }

  closed(ms = 2000) {
    return new Promise((resolve, reject) => {
      if (this.closedAt) return resolve();
      const t = setTimeout(() => reject(new Error(`still open after ${ms} ms`)), ms);
      this.ws.once('close', () => { clearTimeout(t); resolve(); });
    });
  }
}

function connect(origin = ORIGIN) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(WS_URL, { headers: { Origin: origin }, handshakeTimeout: 3000 });
    sockets.add(ws);
    ws.once('open', () => resolve(new Phone(ws)));
    ws.once('error', reject);
    ws.once('unexpected-response', (req, res) => reject(new Error(`refused with ${res.statusCode}`)));
  });
}

async function greeted() {
  const p = await connect();
  const c = await p.next((t) => Array.isArray(isObj(t)) && isObj(t)[0] === 'c');
  const s = await p.next((t) => Array.isArray(isObj(t)) && isObj(t)[0] === 'e' && isObj(t)[1] === 'state');
  return { p, id: isObj(c)[1], state: isObj(s)[2] };
}

const big = (bytes, prefix, suffix) => prefix + 'a'.repeat(bytes - Buffer.byteLength(prefix + suffix)) + suffix;
const PAD_PREFIX = '["e","noop",{"pad":"';
const PAD_SUFFIX = '"},null]';

// ---------- checks

const checks = [];
const check = (name, fn, ms = CHECK_MS) => checks.push({ name, fn, ms });
const fail = (why) => { throw new Error(why); };
const expect = (cond, why) => { if (!cond) fail(why); };

function sameBody(res) { return res.body.toString('utf8'); }

check('GET /play gives the page with the headers of server/http.js', async () => {
  const r = await raw({ target: '/play' });
  expect(r.status === 200, `status ${r.status}`);
  expect(/^text\/html/.test(r.headers['content-type'] || ''), `type ${r.headers['content-type']}`);
  expect(r.headers['cache-control'] === 'no-cache', `cache-control ${r.headers['cache-control']}`);
  for (const [k, v] of Object.entries(SECURITY)) {
    expect(r.headers[k] === v, `${k} is ${r.headers[k]}`);
  }
});

check('GET /about gives the page', async () => {
  const r = await raw({ target: '/about' });
  expect(r.status === 200 && /^text\/html/.test(r.headers['content-type'] || ''), `status ${r.status}`);
});

check('HEAD /play gives the headers and no body', async () => {
  const r = await raw({ method: 'HEAD', target: '/play' });
  expect(r.status === 200, `status ${r.status}`);
  expect(r.body.length === 0, 'a body on HEAD');
  expect(r.headers['x-frame-options'] === 'DENY', 'no X-Frame-Options');
});

check('a file of lan/ is served with its type', async () => {
  const r = await raw({ target: '/socket.io/socket.io.js' });
  expect(r.status === 200, `status ${r.status}`);
  expect(/javascript/.test(r.headers['content-type'] || ''), `type ${r.headers['content-type']}`);
});

check('fonts are cached for a month', async () => {
  const page = await raw({ target: '/play' });
  const hrefs = [...sameBody(page).matchAll(/href="([^"]+\.css[^"]*)"/g)].map((m) => new URL(m[1], new URL('/play', base)));
  for (const u of hrefs) {
    const css = await raw({ target: u.pathname + u.search });
    const font = /url\(\s*["']?(\/fonts\/[^"')\s]+)/.exec(sameBody(css));
    if (!font) continue;
    const r = await raw({ target: font[1] });
    expect(r.status === 200, `${font[1]} status ${r.status}`);
    expect(r.headers['cache-control'] === 'public, max-age=2592000, immutable', `cache-control ${r.headers['cache-control']}`);
    return;
  }
  fail('no font is linked from the page');
});

check('GET / redirects to /play', async () => {
  const r = await raw({ target: '/' });
  expect(r.status === 302 && r.headers.location === '/play', `status ${r.status} location ${r.headers.location}`);
});

check('POST, PUT and DELETE get 405', async () => {
  for (const method of ['POST', 'PUT', 'DELETE']) {
    const r = await raw({ method, target: '/play' });
    expect(r.status === 405, `${method} status ${r.status}`);
  }
});

check('unknown paths get 404', async () => {
  const r = await raw({ target: '/nothing-here.html' });
  expect(r.status === 404, `status ${r.status}`);
});

// /dash is the dashboard (the console's page, see routes.json "lan"); its scripts are served too. The shell and the host are not.
check('the pages of the app are not served', async () => {
  for (const target of ['/admin', '/index.html', '/host.js', '/shell.js', '/native.js']) {
    const r = await raw({ target });
    expect(r.status === 404, `${target} status ${r.status}`);
  }
});

check('GET /dash gives the dashboard as HTML', async () => {
  const r = await raw({ target: '/dash' });
  expect(r.status === 200 && /^text\/html/.test(r.headers['content-type'] || ''), `status ${r.status}`);
});

check('no file outside lan/ is served', async () => {
  const targets = ['/../host.js', '/..%2fhost.js', '/%2e%2e/host.js', '/%2e%2e%2fhost.js', '/..\\host.js', '/%2e%2e%5chost.js',
    '/play%00.html', '//host.js', '/css/../../host.js', '/..%2f..%2fshell.js', '/%2e%2e/index.html', '/play.html%00'];
  for (const target of targets) {
    const r = await raw({ target });
    expect(r.status === 400 || r.status === 404, `${target} status ${r.status}`);
  }
});

check('a foreign Host gets 403 on files and /ws', async () => {
  for (const host of ['example.com', 'evil.example.com:80', 'localhost.evil.com', 'x.local.example.com']) {
    const r = await raw({ target: '/play', headers: { Host: host } });
    expect(r.status === 403, `Host ${host} status ${r.status}`);
  }
  const u = await rawUpgrade({ headers: { Host: 'example.com', Origin: 'http://example.com' } });
  expect(u.status === 403, `/ws with Host example.com status ${u.status}`);
});

check('no Host gets 400 or 403', async () => {
  const r = await raw({ target: '/play', noHost: true });
  expect(r.status === 400 || r.status === 403, `status ${r.status}`);
});

check('an address, localhost or a .local name is served', async () => {
  for (const host of [HOST, `localhost:${base.port}`, `phone.local:${base.port}`]) {
    const r = await raw({ target: '/play', headers: { Host: host } });
    expect(r.status === 200, `Host ${host} status ${r.status}`);
  }
});

check('WebSocket only on /ws', async () => {
  for (const target of ['/play', '/socket.io/?EIO=4&transport=websocket', '/ws2']) {
    const u = await rawUpgrade({ target, headers: { Origin: ORIGIN } });
    expect(u.status !== 101, `${target} upgraded`);
  }
});

check('Origin is checked before the upgrade', async () => {
  const none = await rawUpgrade({});
  expect(none.status === 403, `without Origin status ${none.status}`);
  for (const origin of ['http://example.com', `http://${base.hostname}:${Number(base.port) + 1}`, 'null']) {
    const u = await rawUpgrade({ headers: { Origin: origin } });
    expect(u.status === 403, `Origin ${origin} status ${u.status}`);
  }
  const ok = await rawUpgrade({ headers: { Origin: ORIGIN } });
  expect(ok.status === 101, `the page's own Origin status ${ok.status}`);
});

check('broken handshakes take no place from other phones', async () => {
  for (let i = 0; i < 40; i++) {
    const u = await rawUpgrade({ headers: { Origin: ORIGIN, 'Sec-WebSocket-Key': 'broken' } });
    expect(u.status !== 101, 'a broken key was accepted');
  }
  (await greeted()).p.ws.close();
}, 20000);

check('a connection is greeted with c, then a state', async () => {
  const { p, id, state } = await greeted();
  expect(typeof id === 'string' && id.length > 0, 'no connection id');
  expect(state && typeof state === 'object' && Array.isArray(state.players), 'the state has no players');
  p.ws.close();
});

check('ping is answered', async () => {
  const { p } = await greeted();
  p.send(['p']);
  await p.next((t) => t === '["p"]');
  p.ws.close();
});

check('an event gets its answer', async () => {
  const { p } = await greeted();
  const a = await p.ask('player:hello', { token: 'not-a-token' });
  expect(a && a.ok === false, `answer ${JSON.stringify(a)}`);
  p.ws.close();
});

check('admin:auth with any PIN is refused from outside', async () => {
  const { p } = await greeted();
  const a = await p.ask('admin:auth', { pin: '4711' });
  expect(a && a.ok !== true, `answer ${JSON.stringify(a)}`);
  p.ws.close();
});

check('admin:start is refused from outside', async () => {
  const { p } = await greeted();
  const a = await p.ask('admin:start', {});
  expect(a && a.ok !== true && a.error, `answer ${JSON.stringify(a)}`);
  p.ws.close();
});

check('a binary message closes the connection', async () => {
  const { p } = await greeted();
  p.ws.send(Buffer.from([1, 2, 3]), { binary: true });
  await p.closed();
});

check('a message over 65536 bytes closes the connection', async () => {
  const { p } = await greeted();
  p.ws.send(big(65537, PAD_PREFIX, PAD_SUFFIX));
  await p.closed();
});

check('a message of exactly 65536 bytes is kept', async () => {
  const { p } = await greeted();
  p.ws.send(big(65536, PAD_PREFIX, PAD_SUFFIX));
  p.send(['p']);
  await p.next((t) => t === '["p"]');
  p.ws.close();
});

check('a message that is not JSON closes the connection', async () => {
  const { p } = await greeted();
  p.ws.send('not json');
  await p.closed();
});

check('an event with three items closes the connection', async () => {
  const { p } = await greeted();
  p.ws.send('["e","player:hello",null]');
  await p.closed();
});

check('umlauts and emoji in a player name come back unchanged', async () => {
  const { p } = await greeted();
  const name = 'Jörg 🎲 Åsa';
  const a = await p.ask('player:join', { name, color: COLORS[0], avatar: AVATARS.ids[0] });
  expect(a && a.ok === true, `join answer ${JSON.stringify(a)}`);
  // U+2028 is white space for the core's cleanName, which collapses it to a space: that is the
  // host's rule (server/core/state.js), so the name is checked as the host keeps it.
  await p.next((t) => { const m = isObj(t); return Array.isArray(m) && m[1] === 'state' && m[2].players.some((x) => x.name === name); });
  await p.ask('player:leave', {});
  const again = await p.ask('player:join', { name: 'Jörg 🎲 Åsa \u2028x', color: COLORS[1], avatar: AVATARS.ids[1] });
  expect(again && again.ok === true, `join with U+2028 ${JSON.stringify(again)}`);
  await p.next((t) => { const m = isObj(t); return Array.isArray(m) && m[1] === 'state' && m[2].players.some((x) => x.name === 'Jörg 🎲 Åsa x'); });
  await p.ask('player:leave', {});
  p.ws.close();
});

check('ten clients with 15 pings and 3 events each get all answers in order', async () => {
  const clients = [];
  for (let i = 0; i < 10; i++) clients.push((await greeted()).p);
  const plans = clients.map(() => {
    const plan = [];
    for (let i = 0; i < 18; i++) plan.push(i % 6 === 5 ? { event: true, id: ++ackSeq } : { event: false });
    return plan;
  });
  clients.forEach((p, ci) => {
    for (const item of plans[ci]) {
      if (item.event) p.send(['e', 'player:hello', { token: 'x' }, item.id]);
      else p.send(['p']);
    }
  });
  for (let ci = 0; ci < clients.length; ci++) {
    const got = [];
    for (let k = 0; k < plans[ci].length; k++) {
      const m = await clients[ci].next((t) => { const a = isObj(t); return t === '["p"]' || (Array.isArray(a) && a[0] === 'a'); });
      got.push(m);
    }
    const want = plans[ci].map((it) => (it.event ? null : '["p"]'));
    plans[ci].forEach((it, k) => {
      if (it.event) expect(isObj(got[k])[1] === it.id, `client ${ci}: answer ${k} is out of order`);
      else expect(got[k] === want[k], `client ${ci}: answer ${k} is ${got[k]}`);
    });
  }
});

check('at most 32 connections; the 33rd is refused without a message', async () => {
  for (let i = 0; i < 32; i++) await greeted();
  const r = await new Promise((resolve) => {
    const ws = new WebSocket(WS_URL, { headers: { Origin: ORIGIN }, handshakeTimeout: 3000 });
    sockets.add(ws);
    let got = false;
    let opened = false;
    ws.on('message', () => { got = true; });
    ws.on('error', () => resolve({ got, opened }));
    ws.on('close', () => resolve({ got, opened }));
    ws.on('open', () => { opened = true; setTimeout(() => resolve({ got, opened }), 1500); });
  });
  expect(!r.got, 'the 33rd connection got a message');
  expect(!r.opened, 'the 33rd connection was accepted');
}, 20000);

check('a closed connection can connect again', async () => {
  const first = await greeted();
  first.p.ws.close();
  await first.p.closed();
  const second = await greeted();
  expect(second.id !== first.id, 'the same connection id again');
  second.p.ws.close();
});

check('order is kept in both directions', async () => {
  const { p } = await greeted();
  const sent = [];
  for (let i = 0; i < 12; i++) {
    if (i % 4 === 3) { const id = ++ackSeq; p.send(['e', 'player:hello', { token: 'x' }, id]); sent.push(`a${id}`); }
    else { p.send(['p']); sent.push('p'); }
  }
  const got = [];
  for (let k = 0; k < sent.length; k++) {
    const m = await p.next((t) => t === '["p"]' || (Array.isArray(isObj(t)) && isObj(t)[0] === 'a'));
    got.push(m === '["p"]' ? 'p' : `a${isObj(m)[1]}`);
  }
  expect(got.join(' ') === sent.join(' '), `got ${got.join(' ')}`);
  p.ws.close();
});

check(`a client that does not read is closed, the others are answered within ${ANSWER_MS / 1000} s`, async () => {
  // Every event that the host answers with a new state goes to every connection: the slow client's
  // waiting messages grow until the host closes it. 31 connections at most, so 29 flooders.
  const pinger = (await greeted()).p;
  const flooders = [];
  for (let i = 0; i < 29; i++) flooders.push((await greeted()).p);
  // The slow client: its handshake is read, then it reads nothing.
  const slow = net.connect(base.port, base.hostname);
  const key = crypto.randomBytes(16).toString('base64');
  slow.write(`GET /ws HTTP/1.1\r\nHost: ${HOST}\r\nOrigin: ${ORIGIN}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: ${key}\r\nSec-WebSocket-Version: 13\r\n\r\n`);
  const first = await new Promise((resolve, reject) => {
    slow.once('data', (c) => resolve(c.toString('latin1')));
    slow.once('error', reject);
    slow.once('close', () => reject(new Error('the slow client was refused')));
  });
  expect(first.startsWith('HTTP/1.1 101'), `the slow client: ${first.slice(0, 40)}`);
  slow.pause();
  const timers = [];
  // About 400 states of 2.4 KB a second for each connection, near what this process can read itself.
  for (const p of flooders) {
    timers.push(setInterval(() => { if (p.ws.readyState === WebSocket.OPEN) p.send(['e', 'display:hello', null, null]); }, 75));
  }
  let worst = 0;
  const t0 = Date.now();
  while (Date.now() - t0 < 12000) {
    const s = Date.now();
    pinger.send(['p']);
    await pinger.next((t) => t === '["p"]', ANSWER_MS);
    worst = Math.max(worst, Date.now() - s);
    await new Promise((r) => setTimeout(r, 50));
  }
  for (const t of timers) clearInterval(t);
  expect(worst < ANSWER_MS, `a ping took ${worst} ms`);
  // The slow client reads now: the host has closed it, so the stream ends.
  const ended = await new Promise((resolve) => {
    const t = setTimeout(() => resolve(false), 4000);
    slow.on('data', () => {});
    slow.resume();
    slow.once('end', () => { clearTimeout(t); resolve(true); });
    slow.once('close', () => { clearTimeout(t); resolve(true); });
    slow.once('error', () => { clearTimeout(t); resolve(true); });
  });
  slow.destroy();
  expect(ended, 'the slow client was not closed');
}, 40000);

// ---------- run

let failed = 0;
for (const c of checks) {
  let timer;
  try {
    await Promise.race([
      c.fn(),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`time limit of ${c.ms / 1000} s is over`)), c.ms); }),
    ]);
    console.log(`ok ${c.name}`);
  } catch (e) {
    failed += 1;
    console.log(`FAILED ${c.name}: ${e && e.message}`);
  } finally {
    clearTimeout(timer);
    for (const s of sockets) {
      if (s instanceof WebSocket) s.terminate();
      else if (s.destroy) s.destroy();
    }
    sockets.clear();
  }
}
console.log(failed ? `${failed} of ${checks.length} checks FAILED` : `all ${checks.length} checks passed`);
process.stdout.write('', () => process.exit(failed ? 1 : 0));
