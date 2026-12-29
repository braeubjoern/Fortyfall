// The Socket.IO stand-in of the phone app (mobile/client/socket.io.js) runs in a vm context with a
// fake window, document, location, WebSocket and clock. The clock moves only when a test asks, so no
// test waits for a timer.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SCRIPT = path.join(__dirname, '..', 'mobile', 'client', 'socket.io.js');

function makeClock() {
  let now = 1000000;
  let seq = 0;
  const timers = new Map();
  const errors = [];
  const add = (fn, ms, every) => {
    const id = ++seq;
    const wait = Math.max(0, Number(ms) || 0);
    timers.set(id, { at: now + wait, fn, every: every ? wait : 0 });
    return id;
  };
  return {
    setTimeout: (fn, ms) => add(fn, ms, false),
    setInterval: (fn, ms) => add(fn, ms, true),
    clearTimeout: (id) => timers.delete(id),
    clearInterval: (id) => timers.delete(id),
    now: () => now,
    count: () => timers.size,
    errors,
    // Runs every timer due up to now + ms, in order of due time. A throw is kept, not rethrown.
    advance(ms) {
      const end = now + ms;
      for (;;) {
        let next = null;
        for (const [id, t] of timers) if (t.at <= end && (!next || t.at < next.t.at)) next = { id, t };
        if (!next) break;
        now = next.t.at;
        if (next.t.every) next.t.at += next.t.every;
        else timers.delete(next.id);
        try {
          next.t.fn();
        } catch (e) {
          errors.push(e);
        }
      }
      now = end;
    },
  };
}

// One page with the client script loaded. inApp: the page sits in the app's frame, so the parent
// has FortyfallHost. parentThrows: the parent is foreign, and reading its FortyfallHost throws.
function env({ inApp = false, parentThrows = false, fetch = async () => 'original' } = {}) {
  const clock = makeClock();
  const sockets = [];
  const log = [];
  const listeners = new Map();
  const listen = (name) => (type, fn) => {
    const key = `${name}:${type}`;
    if (!listeners.has(key)) listeners.set(key, []);
    listeners.get(key).push(fn);
  };
  const fire = (name, type, ev = {}) => {
    for (const fn of listeners.get(`${name}:${type}`) || []) fn(ev);
  };

  class FakeWS {
    constructor(url) {
      this.url = url;
      this.sent = [];
      this.closed = false;
      this.failSend = false;
      this.onSend = null;
      this.onmessage = null;
      this.onclose = null;
      sockets.push(this);
    }
    send(text) {
      if (this.failSend) throw new Error('send failed');
      this.sent.push(text);
      if (this.onSend) this.onSend(text);
    }
    close() { this.closed = true; }
    serverSend(text) { if (this.onmessage) this.onmessage({ data: text }); }
    serverClose() { if (this.onclose) this.onclose({}); }
  }

  const hostTransports = [];
  const host = {
    joinInfo: async () => ({ url: 'http://fortyfall.local:3000/play', svg: '<svg/>', dashUrl: '', localUrl: null }),
    connect() {
      const t = {
        sent: [],
        closed: false,
        failSend: false,
        onSend: null,
        onmessage: null,
        onclose: null,
        send(text) {
          if (t.failSend) throw new Error('send failed');
          t.sent.push(text);
          if (t.onSend) t.onSend(text);
        },
        close() { t.closed = true; },
        serverSend(text) { if (t.onmessage) t.onmessage(text); },
        serverClose() { if (t.onclose) t.onclose(); },
      };
      hostTransports.push(t);
      return t;
    },
  };

  class FakeResponse {
    constructor(body, init) { this.body = body; this.status = init && init.status; this.headers = init && init.headers; }
    async json() { return JSON.parse(this.body); }
  }

  const parent = {};
  if (inApp) parent.FortyfallHost = host;
  if (parentThrows) Object.defineProperty(parent, 'FortyfallHost', { get() { throw new Error('SecurityError'); } });

  const sb = {
    setTimeout: clock.setTimeout,
    setInterval: clock.setInterval,
    clearTimeout: clock.clearTimeout,
    clearInterval: clock.clearInterval,
    Date: { now: clock.now },
    URL,
    Response: FakeResponse,
    WebSocket: FakeWS,
    console,
    location: { protocol: 'http:', host: 'fortyfall.local:3000', origin: 'http://fortyfall.local:3000', href: 'http://fortyfall.local:3000/play' },
    document: { visibilityState: 'visible', addEventListener: listen('document') },
    addEventListener: listen('window'),
    fetch,
  };
  sb.window = sb;
  sb.parent = inApp || parentThrows ? parent : sb;
  vm.createContext(sb);
  vm.runInContext(fs.readFileSync(SCRIPT, 'utf8'), sb, { filename: 'socket.io.js' });

  const transports = () => (inApp ? hostTransports : sockets);
  return {
    io: sb.window.io,
    window: sb.window,
    clock,
    log,
    fire,
    sockets,
    hostTransports,
    transports,
    latest: () => transports()[transports().length - 1],
    originalFetch: fetch,
  };
}

// The first message the host sends on a connection, and later ones, as the page sees them.
const deliver = (t, msg) => t.serverSend(JSON.stringify(msg));
const sentOf = (t) => t.sent.map((s) => JSON.parse(s));

// Opens the connection of the newest transport: the start timer, then the host's greeting.
function connect(e, id = 'c1') {
  e.clock.advance(0);
  deliver(e.latest(), ['c', id]);
}

test('io() returns a socket that is not connected until the host greets it', () => {
  const e = env();
  const s = e.io({ auth: { v: '1' } });
  assert.equal(s.connected, false);
  assert.equal(s.id, undefined);
  assert.equal(typeof s.on, 'function');
  assert.equal(typeof s.emit, 'function');
  assert.equal(typeof s.disconnect, 'function');
  assert.equal(e.transports().length, 0, 'the first connect waits for the current script');
  e.clock.advance(0);
  assert.equal(e.transports().length, 1);
  assert.equal(e.sockets[0].url, 'ws://fortyfall.local:3000/ws');
  assert.equal(s.connected, false, 'no connection before ["c", id]');
  deliver(e.latest(), ['c', 'c1']);
  assert.equal(s.connected, true);
  assert.equal(s.id, 'c1');
});

test('wss is used on https pages', () => {
  const e = env();
  e.window.location.protocol = 'https:';
  e.io();
  e.clock.advance(0);
  assert.equal(e.sockets[0].url, 'wss://fortyfall.local:3000/ws');
});

test('two io() calls are independent connections', () => {
  const e = env();
  const a = e.io();
  const b = e.io();
  e.clock.advance(0);
  assert.equal(e.sockets.length, 2);
  deliver(e.sockets[0], ['c', 'a1']);
  assert.equal(a.connected, true);
  assert.equal(b.connected, false);
  deliver(e.sockets[1], ['c', 'b1']);
  assert.equal(b.id, 'b1');
  assert.equal(a.id, 'a1');
  a.emit('x', 1);
  assert.deepEqual(sentOf(e.sockets[0]).map((m) => m[1]), ['x']);
  assert.deepEqual(e.sockets[1].sent, []);
  a.disconnect();
  assert.equal(e.sockets[0].closed, true);
  assert.equal(e.sockets[1].closed, false);
  assert.equal(b.connected, true);
});

test('connect handlers run after the queue is sent, each event handler in order', () => {
  const e = env();
  const s = e.io();
  const seen = [];
  s.on('connect', () => seen.push(`connect:${s.connected}`));
  s.on('state', (d) => seen.push(['first', d]));
  s.on('state', (d) => seen.push(['second', d]));
  s.emit('early', { n: 1 });
  e.clock.advance(0);
  const t = e.latest();
  t.sent.length = 0;
  deliver(t, ['c', 'c1']);
  assert.deepEqual(sentOf(t).map((m) => m[1]), ['early']);
  assert.equal(seen[0], 'connect:true');
  deliver(t, ['e', 'state', { s: 1 }]);
  deliver(t, ['e', 'state', null]);
  // Values made in the vm context have its prototypes: compare their JSON text.
  assert.equal(JSON.stringify(seen.slice(1)), JSON.stringify([['first', { s: 1 }], ['second', { s: 1 }], ['first', null], ['second', null]]));
});

test('a throwing handler does not stop the others and is reported later', () => {
  const e = env();
  const s = e.io();
  const seen = [];
  s.on('state', () => { throw new Error('boom'); });
  s.on('state', (d) => seen.push(d));
  connect(e);
  deliver(e.latest(), ['e', 'state', 7]);
  assert.deepEqual(seen, [7]);
  assert.equal(e.clock.errors.length, 0, 'not thrown inside the handler');
  e.clock.advance(0);
  assert.equal(e.clock.errors.length, 1);
  assert.equal(e.clock.errors[0].message, 'boom');
});

test('emit forms: data, ack and undefined data', () => {
  const e = env();
  const s = e.io();
  connect(e);
  const t = e.latest();
  t.sent.length = 0;
  s.emit('a');
  s.emit('b', { x: 1 });
  s.emit('c', { x: 2 }, () => {});
  s.emit('d', () => {});
  s.emit('f', undefined, () => {});
  s.emit('g', undefined);
  const m = sentOf(t);
  assert.deepEqual(m[0], ['e', 'a', null, null]);
  assert.deepEqual(m[1], ['e', 'b', { x: 1 }, null]);
  assert.equal(m[2][0], 'e');
  assert.deepEqual(m[2].slice(1, 3), ['c', { x: 2 }]);
  assert.equal(typeof m[2][3], 'number');
  assert.deepEqual(m[3].slice(1, 3), ['d', null]);
  assert.deepEqual(m[4].slice(1, 3), ['f', null]);
  assert.equal(m[5][3], null);
  assert.deepEqual(m[5].slice(1, 3), ['g', null]);
});

test('answers go to their callback once, with the payload', () => {
  const e = env();
  const s = e.io();
  connect(e);
  const t = e.latest();
  const got = [];
  s.emit('q', {}, (r) => got.push(r));
  const id = sentOf(t)[0][3];
  deliver(t, ['a', id, { ok: true }]);
  deliver(t, ['a', id, { ok: false }]);
  deliver(t, ['a', 999, 'unknown']);
  assert.equal(JSON.stringify(got), JSON.stringify([{ ok: true }]));
});

test('events emitted while offline are queued, in order, and the oldest go when 100 are waiting', () => {
  const e = env();
  const s = e.io();
  for (let i = 0; i < 105; i++) s.emit('n', i);
  connect(e);
  const sent = sentOf(e.latest()).map((m) => m[2]);
  assert.equal(sent.length, 100);
  assert.equal(sent[0], 5);
  assert.equal(sent[99], 104);
});

test('an answer that arrives while send() runs (inside the app) reaches its callback', () => {
  const e = env({ inApp: true });
  const s = e.io();
  connect(e);
  const t = e.latest();
  const got = [];
  t.onSend = (text) => {
    const [, , , id] = JSON.parse(text);
    t.serverSend(JSON.stringify(['a', id, 'sync']));
  };
  s.emit('x', null, (r) => got.push(r));
  assert.deepEqual(got, ['sync']);
});

test('a callback that emits keeps the order of queued events', () => {
  const e = env({ inApp: true });
  const s = e.io();
  s.emit('a', null, () => s.emit('c', null));
  s.emit('b', null);
  e.clock.advance(0);
  const t = e.latest();
  t.onSend = (text) => {
    const [, ev, , id] = JSON.parse(text);
    if (ev === 'a') t.serverSend(JSON.stringify(['a', id, 'sync']));
  };
  deliver(t, ['c', 'c1']);
  assert.deepEqual(sentOf(t).map((m) => m[1]), ['a', 'b', 'c']);
});

test('a handler that emits or disconnects during connect does not break the state', () => {
  const e = env();
  const s = e.io();
  s.on('connect', () => s.emit('hello', null));
  connect(e);
  assert.equal(sentOf(e.latest()).map((m) => m[1]).includes('hello'), true);
  s.on('state', () => s.disconnect());
  deliver(e.latest(), ['e', 'state', 1]);
  assert.equal(s.connected, false);
  e.clock.advance(60000);
  assert.equal(e.transports().length, 1, 'no reconnect after disconnect() from a handler');
});

test('loss: connected false, disconnect handlers get a reason, answers are forgotten', () => {
  const e = env();
  const s = e.io();
  const reasons = [];
  s.on('disconnect', (r) => reasons.push(r));
  connect(e);
  const t = e.latest();
  let answered = false;
  s.emit('q', null, () => { answered = true; });
  const id = sentOf(t)[0][3];
  t.serverClose();
  assert.equal(s.connected, false);
  assert.equal(reasons.length, 1);
  assert.equal(typeof reasons[0], 'string');
  assert.ok(reasons[0].length > 0);
  e.clock.advance(500);
  deliver(e.latest(), ['c', 'c2']);
  deliver(e.latest(), ['a', id, 'late']);
  assert.equal(answered, false);
  assert.equal(s.id, 'c2');
});

test('a failed attempt before ["c"] does not fire disconnect', () => {
  const e = env();
  const s = e.io();
  let calls = 0;
  s.on('disconnect', () => calls++);
  e.clock.advance(0);
  e.latest().serverClose();
  assert.equal(calls, 0);
});

test('reconnect delays are 500, 1000, 2000, 3000, 3000 and start again at 500 after a success', () => {
  const e = env();
  e.io();
  e.clock.advance(0);
  for (const d of [500, 1000, 2000, 3000, 3000]) {
    const n = e.transports().length;
    e.latest().serverClose();
    e.clock.advance(d - 1);
    assert.equal(e.transports().length, n, `not before ${d} ms`);
    e.clock.advance(1);
    assert.equal(e.transports().length, n + 1, `after ${d} ms`);
  }
  deliver(e.latest(), ['c', 'ok']);
  const n = e.transports().length;
  e.latest().serverClose();
  e.clock.advance(499);
  assert.equal(e.transports().length, n);
  e.clock.advance(1);
  assert.equal(e.transports().length, n + 1, 'after a success the delay is 500 again');
});

test('the host is pinged every 5 s; answers keep the connection alive', () => {
  const e = env();
  e.io();
  connect(e);
  const t = e.latest();
  for (let i = 0; i < 12; i++) {
    e.clock.advance(5000);
    assert.equal(sentOf(t).at(-1).length, 1, 'the last message is a ping');
    assert.deepEqual(JSON.parse(t.sent.at(-1)), ['p']);
    deliver(t, ['p']);
  }
  assert.equal(t.closed, false);
  assert.equal(e.transports().length, 1);
});

test('no message for 12 s: the connection is closed and a new one follows after 500 ms', () => {
  const e = env();
  const s = e.io();
  let lost = 0;
  s.on('disconnect', () => lost++);
  connect(e);
  const t = e.latest();
  e.clock.advance(11999);
  assert.equal(t.closed, false);
  assert.equal(s.connected, true);
  e.clock.advance(1);
  assert.equal(t.closed, true);
  assert.equal(s.connected, false);
  assert.equal(lost, 1);
  e.clock.advance(499);
  assert.equal(e.transports().length, 1);
  e.clock.advance(1);
  assert.equal(e.transports().length, 2);
});

test('any valid message restarts the 12 s silence', () => {
  const e = env();
  e.io();
  connect(e);
  const t = e.latest();
  e.clock.advance(10000);
  deliver(t, ['e', 'state', 1]);
  e.clock.advance(11999);
  assert.equal(t.closed, false);
  e.clock.advance(1);
  assert.equal(t.closed, true);
});

test('no ["c"] within 5 s after the start counts as lost', () => {
  const e = env();
  e.io();
  e.clock.advance(0);
  const t = e.latest();
  e.clock.advance(4999);
  assert.equal(t.closed, false);
  e.clock.advance(1);
  assert.equal(t.closed, true);
  assert.equal(e.transports().length, 1);
  e.clock.advance(500);
  assert.equal(e.transports().length, 2);
});

test('a failing send counts as a lost connection, queued events wait for the next one', () => {
  const e = env();
  const s = e.io();
  let lost = 0;
  s.on('disconnect', () => lost++);
  connect(e);
  e.latest().failSend = true;
  s.emit('x', 1);
  assert.equal(s.connected, false);
  assert.equal(lost, 1);
  e.clock.advance(500);
  deliver(e.latest(), ['c', 'c2']);
  assert.deepEqual(sentOf(e.latest()).map((m) => m[1]), ['x']);
});

test('a ping that cannot be sent counts as a lost connection', () => {
  const e = env();
  e.io();
  connect(e);
  e.latest().failSend = true;
  e.clock.advance(5000);
  assert.equal(e.latest().closed, true);
  assert.equal(e.transports().length, 1);
});

test('visible page or online while waiting for a reconnect connects at once', () => {
  const e = env();
  e.io();
  e.clock.advance(0);
  e.latest().serverClose();
  e.clock.advance(100);
  assert.equal(e.transports().length, 1);
  e.window.document.visibilityState = 'hidden';
  e.fire('document', 'visibilitychange');
  assert.equal(e.transports().length, 1, 'hidden does nothing');
  e.window.document.visibilityState = 'visible';
  e.fire('document', 'visibilitychange');
  assert.equal(e.transports().length, 2);
  e.latest().serverClose();
  e.clock.advance(100);
  e.fire('window', 'online');
  assert.equal(e.transports().length, 3);
});

test('visible page with an old last message: ping, lost if nothing arrives within 3 s', () => {
  const e = env();
  e.io();
  connect(e);
  const t = e.latest();
  e.clock.advance(6000);
  const pings = t.sent.length;
  e.window.document.visibilityState = 'visible';
  e.fire('document', 'visibilitychange');
  assert.equal(t.sent.length, pings + 1);
  assert.equal(JSON.parse(t.sent.at(-1))[0], 'p');
  e.clock.advance(2999);
  assert.equal(t.closed, false);
  e.clock.advance(1);
  assert.equal(t.closed, true);
});

test('an answer within 3 s after such a ping keeps the connection', () => {
  const e = env();
  e.io();
  connect(e);
  const t = e.latest();
  e.clock.advance(6000);
  e.fire('window', 'online');
  e.clock.advance(1000);
  deliver(t, ['p']);
  e.clock.advance(3000);
  assert.equal(t.closed, false);
});

test('a recent last message: no ping on becoming visible', () => {
  const e = env();
  e.io();
  connect(e);
  const t = e.latest();
  e.clock.advance(1000);
  const n = t.sent.length;
  e.fire('document', 'visibilitychange');
  assert.equal(t.sent.length, n);
});

test('pagehide closes without reconnecting; pageshow with persisted connects again', () => {
  const e = env();
  const s = e.io();
  let lost = 0;
  s.on('disconnect', () => lost++);
  connect(e);
  const t = e.latest();
  e.fire('window', 'pagehide');
  assert.equal(t.closed, true);
  assert.equal(s.connected, false);
  assert.equal(lost, 1);
  e.clock.advance(60000);
  assert.equal(e.transports().length, 1, 'no reconnect while the page is hidden');
  e.fire('window', 'pageshow', { persisted: false });
  assert.equal(e.transports().length, 1, 'not persisted: nothing');
  e.fire('window', 'pageshow', { persisted: true });
  assert.equal(e.transports().length, 2);
});

test('disconnect() closes, leaves no timers and never reconnects', () => {
  const e = env();
  const s = e.io();
  connect(e);
  const t = e.latest();
  s.disconnect();
  assert.equal(t.closed, true);
  assert.equal(s.connected, false);
  assert.equal(e.clock.count(), 0, 'no timers left');
  e.clock.advance(60000);
  assert.equal(e.transports().length, 1);
  e.fire('document', 'visibilitychange');
  e.fire('window', 'online');
  e.fire('window', 'pageshow', { persisted: true });
  assert.equal(e.transports().length, 1);
});

test('a late message or close of an old connection does not touch the new one', () => {
  const e = env({ inApp: true });
  const s = e.io();
  const seen = [];
  s.on('state', (d) => seen.push(d));
  connect(e, 'c1');
  const old = e.latest();
  const oldMessage = old.onmessage;
  const oldClose = old.onclose;
  old.serverClose();
  e.clock.advance(500);
  deliver(e.latest(), ['c', 'c2']);
  oldMessage(JSON.stringify(['c', 'zzz']));
  oldMessage(JSON.stringify(['e', 'state', 'stale']));
  oldClose();
  deliver(e.latest(), ['e', 'state', 'fresh']);
  assert.deepEqual(seen, ['fresh']);
  assert.equal(s.id, 'c2');
  assert.equal(s.connected, true);
  assert.equal(e.transports().length, 2);
  e.clock.advance(5000);
  assert.equal(e.latest().sent.length, 1, 'the new connection pings itself');
});

test('invalid messages are ignored and do not close the connection', () => {
  const e = env();
  const s = e.io();
  const seen = [];
  s.on('state', (d) => seen.push(d));
  connect(e);
  const t = e.latest();
  const bad = [
    'not json', '{"a":1}', '[]', '["x"]', '["e","state"]', '["e","state",1,5]', '["e",1,null]',
    '["a","x"]', '["a",0,1]', '["p",1]', '["c"]', '["c","c9"]',
  ];
  for (const b of bad) t.serverSend(b);
  assert.deepEqual(seen, []);
  assert.equal(s.connected, true);
  assert.equal(s.id, 'c1', 'a second greeting changes nothing');
  assert.equal(t.closed, false);
  deliver(t, ['e', 'state', 'ok']);
  assert.deepEqual(seen, ['ok']);
});

test('inside the app the FortyfallHost transport is used and no WebSocket', () => {
  const e = env({ inApp: true });
  const s = e.io();
  e.clock.advance(0);
  assert.equal(e.sockets.length, 0);
  assert.equal(e.hostTransports.length, 1);
  deliver(e.latest(), ['c', 'h1']);
  assert.equal(s.connected, true);
  s.emit('ping', 1);
  assert.deepEqual(sentOf(e.latest()).map((m) => m[1]), ['ping']);
});

test('a foreign parent that throws is treated as not inside the app', () => {
  const e = env({ parentThrows: true });
  e.io();
  e.clock.advance(0);
  assert.equal(e.sockets.length, 1);
  assert.equal(e.hostTransports.length, 0);
  assert.equal(e.window.fetch, e.originalFetch, 'fetch is not wrapped outside the app');
});

test('inside the app /api/join-info is answered from joinInfo(), other calls reach fetch unchanged', async () => {
  const calls = [];
  const original = async (...args) => { calls.push(args); return 'original'; };
  const e = env({ inApp: true, fetch: original });
  assert.notEqual(e.window.fetch, original);
  const r = await e.window.fetch('/api/join-info');
  assert.deepEqual(await r.json(), { url: 'http://fortyfall.local:3000/play', svg: '<svg/>', dashUrl: '', localUrl: null });
  assert.equal(r.status, 200);
  assert.equal(r.headers['Content-Type'], 'application/json');
  const r2 = await e.window.fetch(new URL('/api/join-info', 'http://fortyfall.local:3000/x'));
  assert.equal((await r2.json()).url, 'http://fortyfall.local:3000/play');
  const r3 = await e.window.fetch({ url: 'http://fortyfall.local:3000/api/join-info' });
  assert.equal((await r3.json()).url, 'http://fortyfall.local:3000/play');
  assert.equal(await e.window.fetch('/api/other', { method: 'GET' }), 'original');
  assert.equal(await e.window.fetch('https://example.org/api/join-info'), 'original');
  assert.equal(await e.window.fetch('/api/join-info/more'), 'original');
  assert.deepEqual(calls[0], ['/api/other', { method: 'GET' }]);
  assert.equal(calls.length, 3);
});

test('outside the app fetch is left alone', () => {
  const original = async () => 'original';
  const e = env({ fetch: original });
  assert.equal(e.window.fetch, original);
});

test('client and hub together inside the app: events sent at once reach their handlers', () => {
  const { createHub } = require('../mobile/host/hub');
  const e = env({ inApp: true });
  const ends = new Map();
  const hub = createHub({ send: (id, text) => ends.get(id).onmessage(text), close: (id) => ends.get(id).onclose() });
  hub.onConnection((socket) => {
    socket.emit('state', 1);
    socket.on('hello', (data, cb) => cb(`welcome ${data}`));
  });
  // Both directions are plain calls, the shortest way there is.
  e.window.parent.FortyfallHost.connect = () => {
    const end = { send: (text) => hub.message('a', text), close: () => hub.closed('a') };
    ends.set('a', end);
    e.window.setTimeout(() => hub.open('a', { local: true }));
    return end;
  };
  const seen = [];
  const s = e.io();
  s.on('state', () => seen.push('state'));
  s.on('connect', () => s.emit('hello', 'connect', (r) => seen.push(r)));
  s.emit('hello', 'early', (r) => seen.push(r));
  e.clock.advance(1);
  assert.deepEqual(seen, ['state', 'welcome early', 'welcome connect']);
  s.disconnect();
  assert.equal(hub.io.sockets.size, 0);
});
