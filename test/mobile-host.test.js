// The game host of the phone app runs without Node.js: mobile/host/ and the core are loaded in a vm
// context that has only Web Crypto, console, timers, TextEncoder and a frozen clock. The loader
// refuses every other module, so a Node feature in the host fails here.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const HOST = path.join(ROOT, 'mobile', 'host');
const CORE = path.join(ROOT, 'server', 'core');
const SHARED = ['rules.js', 'i18n.js', 'avatars.js', 'themes.js'].map((f) => path.join(ROOT, 'public', f));
const VERSION = '9.9.9-test';
const PIN = '1234';

const MODE_FILES = fs.readdirSync(path.join(ROOT, 'gamemodes')).filter((f) => f.endsWith('.json')).map((file) => ({
  file,
  read: () => fs.readFileSync(path.join(ROOT, 'gamemodes', file), 'utf8'),
}));

// Turn timers, undo and the rate limit read the clock; the tests move it by hand.
const RealDate = Date;
const clock = { now: 1800000000000 };
class FrozenDate extends RealDate {
  static now() {
    return clock.now;
  }
}

function createLoader() {
  const context = vm.createContext({
    crypto: globalThis.crypto, console, setTimeout, clearTimeout, TextEncoder, URL, Promise, JSON, Date: FrozenDate,
  });
  const cache = new Map();
  const allowed = (file) => file.startsWith(HOST + path.sep) || file.startsWith(CORE + path.sep) || SHARED.includes(file);

  // require as seen by a module in dir: relative paths only, and only to allowed files.
  function requireFrom(dir) {
    return (id) => {
      if (typeof id !== 'string' || !id.startsWith('.')) throw new Error(`host test: "${id}" is not allowed in the host`);
      let file = path.resolve(dir, id);
      if (!file.endsWith('.js')) file += '.js';
      if (!allowed(file)) throw new Error(`host test: "${id}" is outside the host and the core`);
      return load(file);
    };
  }

  function load(file) {
    if (cache.has(file)) return cache.get(file).exports;
    const module = { exports: {} };
    cache.set(file, module);
    const code = fs.readFileSync(file, 'utf8');
    const fn = vm.runInContext(`(function (module, exports, require) {${code}\n})`, context, { filename: file });
    fn(module, module.exports, requireFrom(path.dirname(file)));
    return module.exports;
  }

  return { load: (rel) => load(path.resolve(ROOT, rel)) };
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const tick = () => wait(0);

// Storage in memory. fail: how many of the first writes fail; delay: how long a write takes.
function memoryStorage(text = null, { fail = 0, delay = 0 } = {}) {
  const storage = {
    writes: [], // successful writes: { text, at }
    attempts: 0,
    inFlight: 0,
    maxInFlight: 0,
    current: text,
    read: async () => storage.current,
    write: async (t) => {
      storage.attempts += 1;
      storage.inFlight += 1;
      storage.maxInFlight = Math.max(storage.maxInFlight, storage.inFlight);
      try {
        if (delay) await wait(delay);
        if (storage.attempts <= fail) throw new Error('disk full');
        storage.writes.push({ text: t, at: clock.now });
        storage.current = t;
      } finally {
        storage.inFlight -= 1;
      }
    },
  };
  return storage;
}

// Hub on its own: every connection's messages are kept in wire.sent, in order.
function bareHub(onSocket = () => {}, { failSend = () => false } = {}) {
  const loader = createLoader();
  const { createHub } = loader.load('mobile/host/hub.js');
  const wire = { sent: new Map(), closed: [], errors: [], accepted: [] };
  const hub = createHub({
    send(id, text) {
      if (failSend(id, text)) throw new Error('send failed');
      if (!wire.sent.has(id)) wire.sent.set(id, []);
      wire.sent.get(id).push(JSON.parse(text));
    },
    close(id) {
      wire.closed.push(id);
    },
    onError: (event, error) => wire.errors.push({ event, error }),
  });
  hub.onConnection((socket) => {
    wire.accepted.push(socket.id);
    onSocket(socket);
  });
  return { hub, wire, loader };
}

// A whole host (app.js) in its own vm context, on the same fake connection layer.
async function startHost({ storage = memoryStorage(), joinUrl = () => '', qrSvg = async (u) => `<svg>${u}</svg>`, language, dashOn } = {}) {
  const loader = createLoader();
  const { createHub } = loader.load('mobile/host/hub.js');
  const { createHostApp } = loader.load('mobile/host/app.js');
  const wire = { sent: new Map(), closed: [], errors: [], accepted: [] };
  const hub = createHub({
    send(id, text) {
      if (!wire.sent.has(id)) wire.sent.set(id, []);
      wire.sent.get(id).push(JSON.parse(text));
    },
    close(id) {
      wire.closed.push(id);
    },
    onError: (event, error) => wire.errors.push({ event, error }),
  });
  const app = createHostApp({ hub, storage, version: VERSION, modes: MODE_FILES, joinUrl, qrSvg, language, dashOn, saveDelay: 100 });
  await app.start();
  const core = loader.load('server/core/state.js');
  return { app, hub, wire, storage, loader, core };
}

// A connection of the test. ask() sends an event with an ackId and returns the answer (undefined if none).
function connect(h, id, { local = false } = {}) {
  h.hub.open(id, { local });
  const received = h.wire.sent.get(id) || [];
  const client = { id, received, n: 0 };
  client.ask = async (event, data) => {
    client.n += 1;
    const ackId = client.n;
    h.hub.message(id, JSON.stringify(['e', event, data === undefined ? null : data, ackId]));
    await tick();
    const answer = received.find((m) => m[0] === 'a' && m[1] === ackId);
    return answer && answer[2];
  };
  client.send = (event, data) => h.hub.message(id, JSON.stringify(['e', event, data === undefined ? null : data, null]));
  return client;
}

const lastState = (client) => client.received.filter((m) => m[0] === 'e' && m[1] === 'state').at(-1)[2];
const lifeOf = (state, id) => state.players.find((p) => p.id === id).life;

// Joins with the colour and avatar of seat i, as the core test does.
async function joinPlayer(h, client, i) {
  const limits = h.loader.load('server/core/limits.js');
  const avatars = h.loader.load('public/avatars.js');
  const r = await client.ask('player:join', { name: `Player ${i + 1}`, color: limits.COLORS[i], avatar: avatars.ids[i] });
  assert.equal(r.ok, true, JSON.stringify(r));
  return { client, id: r.id, token: r.token, name: `Player ${i + 1}` };
}

// Every admin event the core and the host register: the names of their handlers (admin:auth excluded).
function adminEventNames() {
  const files = [
    ...fs.readdirSync(path.join(CORE, 'events')).map((f) => path.join(CORE, 'events', f)),
    path.join(ROOT, 'server', 'sockets', 'admin.js'),
  ];
  const names = new Set();
  for (const file of files) {
    for (const m of fs.readFileSync(file, 'utf8').matchAll(/\b(?:adminOn|on)\(\s*'(admin:[A-Za-z]+)'/g)) names.add(m[1]);
  }
  names.delete('admin:auth');
  return [...names].sort();
}

// ---------- hub

test('hub: the first message to a connection is ["c", id], before the connection handler runs', () => {
  const sentBefore = [];
  const h = bareHub((socket) => sentBefore.push((h.wire.sent.get(socket.id) || []).length));
  h.hub.open('a');
  assert.deepEqual(h.wire.sent.get('a')[0], ['c', 'a']);
  assert.deepEqual(sentBefore, [1]);
});

test('hub: an answer reaches only the connection that asked', () => {
  const h = bareHub((s) => s.on('echo', (d, cb) => cb({ got: d })));
  h.hub.open('a');
  h.hub.open('b');
  h.hub.message('a', '["e","echo",1,5]');
  assert.deepEqual(h.wire.sent.get('a').at(-1), ['a', 5, { got: 1 }]);
  assert.deepEqual(h.wire.sent.get('b'), [['c', 'b']]);
});

test('hub: io.emit reaches all connections, io.to one, unknown ids nothing', () => {
  const h = bareHub();
  h.hub.open('a');
  h.hub.open('b');
  h.hub.io.emit('news', { x: 1 });
  assert.deepEqual(h.wire.sent.get('a').at(-1), ['e', 'news', { x: 1 }]);
  assert.deepEqual(h.wire.sent.get('b').at(-1), ['e', 'news', { x: 1 }]);
  h.hub.io.to('a').emit('solo', null);
  assert.deepEqual(h.wire.sent.get('a').at(-1), ['e', 'solo', null]);
  assert.equal(h.wire.sent.get('b').at(-1)[1], 'news');
  assert.doesNotThrow(() => h.hub.io.to('nobody').emit('x', 1));
  assert.deepEqual([...h.hub.io.sockets.keys()].sort(), ['a', 'b']);
});

test('hub: the 21st event in one second is dropped, the next second works again', () => {
  clock.now = 1800000000000;
  let calls = 0;
  const h = bareHub((s) => s.on('tick', (d, cb) => {
    calls += 1;
    cb(calls);
  }));
  h.hub.open('a');
  for (let i = 1; i <= 21; i++) h.hub.message('a', `["e","tick",null,${i}]`);
  assert.equal(calls, 20);
  assert.ok(h.wire.sent.get('a').some((m) => m[0] === 'a' && m[1] === 20));
  assert.ok(!h.wire.sent.get('a').some((m) => m[0] === 'a' && m[1] === 21), 'the dropped event gets no answer');
  clock.now += 1000;
  h.hub.message('a', '["e","tick",null,22]');
  assert.equal(calls, 21);
  assert.deepEqual(h.wire.sent.get('a').at(-1), ['a', 22, 21]);
});

test('hub: pings are answered and do not count against the event limit', () => {
  clock.now = 1800000000000;
  let calls = 0;
  const h = bareHub((s) => s.on('tick', () => { calls += 1; }));
  h.hub.open('a');
  for (let i = 0; i < 30; i++) h.hub.message('a', '["p"]');
  assert.equal(h.wire.sent.get('a').filter((m) => m[0] === 'p').length, 30);
  for (let i = 1; i <= 20; i++) h.hub.message('a', `["e","tick",null,${i}]`);
  assert.equal(calls, 20);
});

test('hub: 65536 bytes are fine, 65537 close the connection (umlauts count two bytes)', () => {
  const h = bareHub();
  const prefix = '["e","note","';
  const suffix = '",null]';
  const room = 65536 - Buffer.byteLength(prefix + suffix);
  const exact = prefix + 'ä'.repeat(Math.floor(room / 2)) + 'a'.repeat(room % 2) + suffix;
  assert.equal(Buffer.byteLength(exact), 65536);
  h.hub.open('ok');
  h.hub.message('ok', exact);
  assert.deepEqual(h.wire.closed, []);
  const over = prefix + 'ä'.repeat(Math.floor(room / 2)) + 'a'.repeat(room % 2 + 1) + suffix;
  assert.equal(Buffer.byteLength(over), 65537);
  h.hub.open('over');
  h.hub.message('over', over);
  assert.deepEqual(h.wire.closed, ['over']);
});

test('hub: messages that are not valid kinds close the connection', () => {
  const bad = ['{}', 'x', '[]', '["e"]', '["e",5]', '["e","x",null,"a"]', '["e","x",null,0]', '["e","x",null,1.5]', '["x"]', '["p",1]'];
  let calls = 0;
  const h = bareHub((s) => s.on('x', (d, cb) => {
    calls += 1;
    if (cb) cb('ok');
  }));
  bad.forEach((text, i) => {
    const id = `bad${i}`;
    h.hub.open(id);
    h.hub.message(id, text);
    assert.ok(h.wire.closed.includes(id), `${text} must close`);
  });
  assert.equal(calls, 0);
  // the same handler with a valid ackId works, so the rejects above are about the message only
  h.hub.open('good');
  h.hub.message('good', '["e","x",null,1]');
  assert.equal(calls, 1);
  assert.deepEqual(h.wire.sent.get('good').at(-1), ['a', 1, 'ok']);
});

test('hub: throwing and rejecting handlers answer err.invalid and the connection goes on', async () => {
  const h = bareHub((s) => {
    s.on('boom', () => { throw new Error('boom'); });
    s.on('late', async () => { throw new Error('late'); });
    s.on('ok', (d, cb) => cb('fine'));
  });
  h.hub.open('a');
  h.hub.message('a', '["e","boom",null,3]');
  assert.deepEqual(h.wire.sent.get('a').at(-1), ['a', 3, { error: 'err.invalid' }]);
  h.hub.message('a', '["e","late",null,4]');
  await tick();
  assert.deepEqual(h.wire.sent.get('a').at(-1), ['a', 4, { error: 'err.invalid' }]);
  assert.deepEqual(h.wire.errors.map((e) => e.event), ['boom', 'late']);
  h.hub.message('a', '["e","ok",null,5]');
  assert.deepEqual(h.wire.sent.get('a').at(-1), ['a', 5, 'fine']);
  assert.deepEqual(h.wire.closed, []);
});

test('hub: a second cb call sends nothing', () => {
  const h = bareHub((s) => s.on('twice', (d, cb) => {
    cb(1);
    cb(2);
  }));
  h.hub.open('a');
  h.hub.message('a', '["e","twice",null,6]');
  const answers = h.wire.sent.get('a').filter((m) => m[0] === 'a' && m[1] === 6);
  assert.deepEqual(answers, [['a', 6, 1]]);
});

test('hub: a 33rd connection from another phone is closed at once; local ones do not count', () => {
  let seen = 0;
  const h = bareHub(() => { seen += 1; });
  h.hub.open('local1', { local: true });
  h.hub.open('local2', { local: true });
  for (let i = 0; i < 32; i++) h.hub.open(`r${i}`);
  assert.equal(seen, 34);
  h.hub.open('r32');
  assert.deepEqual(h.wire.closed, ['r32']);
  assert.equal(h.wire.sent.get('r32'), undefined);
  assert.equal(seen, 34);
  h.hub.open('local3', { local: true });
  assert.equal(seen, 35);
});

test('hub: a page cannot trigger disconnect; closed() runs it once', () => {
  const reasons = [];
  const h = bareHub((s) => s.on('disconnect', (reason) => reasons.push(reason)));
  h.hub.open('a');
  h.hub.message('a', '["e","disconnect",null,null]');
  h.hub.message('a', '["e","disconnect",null,7]');
  assert.deepEqual(reasons, []);
  h.hub.closed('a');
  assert.equal(reasons.length, 1);
  assert.equal(typeof reasons[0], 'string');
  h.hub.closed('a');
  h.hub.message('a', '["e","disconnect",null,null]');
  assert.equal(reasons.length, 1);
  assert.deepEqual(h.wire.closed, []);
});

test('hub: a send() that throws closes only that connection', () => {
  const reasons = [];
  const h = bareHub((s) => s.on('disconnect', (reason) => reasons.push(reason)), {
    failSend: (id, text) => id === 'bad' && text.startsWith('["e"'),
  });
  h.hub.open('good');
  h.hub.open('bad');
  h.hub.io.emit('x', 1);
  assert.equal(h.wire.sent.get('good').at(-1)[1], 'x');
  assert.deepEqual(h.wire.closed, ['bad']);
  assert.equal(reasons.length, 1);
  h.hub.io.emit('y', 2);
  assert.equal(h.wire.sent.get('good').at(-1)[1], 'y');
  assert.deepEqual([...h.hub.io.sockets.keys()], ['good']);
});

test('hub: a connection that fails during io.emit does not leave the others with an older state', () => {
  let n = 0;
  const h = bareHub((s) => s.on('disconnect', () => h.hub.io.emit('state', ++n)), {
    failSend: (id, text) => id === 'b' && text.startsWith('["e"'),
  });
  for (const id of ['a', 'b', 'c']) h.hub.open(id);
  h.hub.io.emit('state', 0);
  for (const id of ['a', 'c']) assert.deepEqual(h.wire.sent.get(id).slice(1), [['e', 'state', 0], ['e', 'state', 1]], id);
});

test('hub: messages during the setup wait for the handlers; a flood of them closes the connection', () => {
  const { createHub } = createLoader().load('mobile/host/hub.js');
  for (const [count, open] of [[3, true], [500, false]]) {
    let calls = 0;
    const hub = createHub({
      send: (id, text) => {
        if (text.startsWith('["c"')) for (let i = 0; i < count; i++) hub.message(id, '["e","x",null,null]');
      },
      close: () => {},
    });
    hub.onConnection((s) => s.on('x', () => { calls += 1; }));
    hub.open('a');
    assert.equal(hub.io.sockets.size, open ? 1 : 0);
    assert.equal(calls, open ? count : 0);
  }
});

// ---------- host

test('host: a local connection becomes admin and starts a game', async () => {
  const h = await startHost();
  const local = connect(h, 'local', { local: true });
  assert.deepEqual(await local.ask('admin:auth', { pin: PIN }), { ok: true });
  for (let i = 0; i < 4; i++) {
    const phone = connect(h, `p${i}`);
    await joinPlayer(h, phone, i);
  }
  assert.deepEqual(await local.ask('admin:start'), { ok: true });
  assert.equal(lastState(local).phase, 'running');
  assert.deepEqual(await local.ask('admin:auth', { pin: '' }), { ok: false });
});

test('host: after a win the phone that hosts starts the next game, the others cannot', async () => {
  const h = await startHost();
  const local = connect(h, 'local', { local: true });
  await local.ask('admin:auth', { pin: PIN });
  const phones = [connect(h, 'p0'), connect(h, 'p1')];
  for (const [i, phone] of phones.entries()) await joinPlayer(h, phone, i);
  await local.ask('admin:start');
  await local.ask('admin:life', { id: lastState(local).players[1].id, value: '0' });
  assert.deepEqual(await phones[0].ask('player:again', {}), { error: 'err.tableOthers' });
  assert.deepEqual(await local.ask('player:again', { quit: true }), { error: 'err.tableOthers' }, 'the others are not signed out');
  assert.deepEqual(await local.ask('player:again', {}), { ok: true });
  assert.ok(lastState(local).players.every((p) => p.life > 0));
});

test('host: a remote connection never becomes admin, whatever it sends', async () => {
  const h = await startHost();
  const remote = connect(h, 'remote');
  for (const pin of ['', PIN, 'x']) assert.deepEqual(await remote.ask('admin:auth', { pin }), { ok: false });
  assert.deepEqual(await remote.ask('admin:auth', { local: true, isAdmin: true, pin: PIN }), { ok: false });
  const names = adminEventNames();
  assert.ok(names.length >= 29, `only ${names.length} admin events found: ${names}`);
  for (const name of ['admin:setupPin', 'admin:changePin', 'admin:log', 'admin:claimCode']) assert.ok(names.includes(name), name);
  const before = JSON.stringify(h.core.store.state);
  const received = remote.received.length;
  for (const name of names) {
    clock.now += 1000; // a remote gets 20 events per second
    assert.deepEqual(
      await remote.ask(name, { id: 'nobody', pin: PIN, local: true, isAdmin: true, value: 0, delta: 1 }),
      { error: 'err.noAdmin' },
      name,
    );
  }
  assert.equal(JSON.stringify(h.core.store.state), before, 'the state did not change');
  assert.equal(remote.received.length, received + names.length, 'only the answers, no state');
});

test('host: the console setup events answer as the brief says', async () => {
  const h = await startHost();
  const local = connect(h, 'local', { local: true });
  const other = connect(h, 'other', { local: true });
  assert.deepEqual(await local.ask('admin:setupPin', { pin: PIN }), { error: 'err.noAdmin' });
  await local.ask('admin:auth', { pin: PIN });
  assert.deepEqual(await local.ask('admin:setupPin', { pin: PIN }), { error: 'err.pinEnv' });
  assert.deepEqual(await local.ask('admin:changePin', { current: PIN, pin: '4321' }), { error: 'err.pinEnv' });
  assert.deepEqual(await other.ask('admin:changePin', { current: PIN, pin: '4321' }), { error: 'err.noAdmin' });
  assert.deepEqual(await local.ask('admin:log'), { ok: true, text: '', file: '', cut: false });
});

test('host: a remote with local and isAdmin in its data changes nothing', async () => {
  const h = await startHost();
  const remote = connect(h, 'remote');
  const before = JSON.stringify(h.core.store.state);
  assert.deepEqual(await remote.ask('admin:start', { local: true, isAdmin: true }), { error: 'err.noAdmin' });
  assert.deepEqual(await remote.ask('admin:settings', { local: true, isAdmin: true, startingLife: 1 }), { error: 'err.noAdmin' });
  assert.equal(JSON.stringify(h.core.store.state), before);
});

test('host: a whole game of four over the hub, three remote and one local', async () => {
  const h = await startHost();
  const local = connect(h, 'L', { local: true });
  const phones = [connect(h, 'a'), connect(h, 'b'), connect(h, 'c')];
  const players = [await joinPlayer(h, local, 0)];
  for (let i = 0; i < 3; i++) players.push(await joinPlayer(h, phones[i], i + 1));
  const [p0, p1, p2, p3] = players;
  assert.deepEqual(await local.ask('admin:auth', { pin: PIN }), { ok: true });
  assert.deepEqual(await local.ask('admin:start'), { ok: true });

  assert.deepEqual(await p0.client.ask('player:life', { delta: -5 }), { ok: true });
  assert.equal(lifeOf(lastState(local), p0.id), 35);
  assert.deepEqual(await p0.client.ask('player:undo'), { ok: true });
  assert.equal(lifeOf(lastState(local), p0.id), 40);

  // commander damage: p1 takes three from p0's first commander
  for (let i = 0; i < 3; i++) assert.deepEqual(await p1.client.ask('player:cmd', { fromId: p0.id, delta: 1, slot: 1 }), { ok: true });
  assert.equal(lifeOf(lastState(local), p1.id), 37);
  assert.equal(lastState(local).players.find((p) => p.id === p1.id).cmd[p0.id][0], 3);

  assert.equal(lastState(local).recap, null);
  for (const p of [p1, p2, p3]) assert.deepEqual(await local.ask('admin:life', { id: p.id, value: 0 }), { ok: true });
  assert.ok(lastState(local).recap, 'the game is won');

  // no message reaches anybody with another player's token; the own token only in its own answer
  const tokens = players.map((p) => ({ id: p.id, token: p.token, conn: p.client.id }));
  for (const [id, msgs] of h.wire.sent) {
    for (const m of msgs) {
      const text = JSON.stringify(m);
      if (m[0] === 'e') assert.ok(!text.includes('"token"'), `token key in ${text.slice(0, 80)}`);
      for (const t of tokens) {
        if (text.includes(t.token)) assert.ok(id === t.conn && m[0] === 'a', `token of ${t.id} sent to ${id}`);
      }
    }
  }
});

test('host: a saved game comes back after a restart, and only the same players may log in', async () => {
  const storage = memoryStorage();
  const h1 = await startHost({ storage });
  const local = connect(h1, 'L', { local: true });
  const phones = [connect(h1, 'a'), connect(h1, 'b'), connect(h1, 'c'), connect(h1, 'd')];
  const players = [];
  for (let i = 0; i < 4; i++) players.push(await joinPlayer(h1, phones[i], i));
  await local.ask('admin:auth', { pin: PIN });
  await local.ask('admin:start');
  await players[0].client.ask('player:life', { delta: -5 });
  await h1.app.flush();
  const saved = storage.writes.at(-1).text;

  const h2 = await startHost({ storage: memoryStorage(saved) });
  const local2 = connect(h2, 'L2', { local: true });
  const restore = lastState(local2).restore;
  assert.equal(restore.phase, 'running');
  assert.deepEqual(restore.players, ['Player 1', 'Player 2', 'Player 3', 'Player 4']);
  const again = connect(h2, 'a2');
  assert.deepEqual(await again.ask('player:hello', { token: players[0].token }), { ok: false, pending: true });
  const baseline = h2.storage.writes.length;
  const seen = local2.received.length;
  connect(h2, 'tv').send('display:hello'); // sends a new state to everybody
  await tick();
  assert.ok(local2.received.length > seen, 'there was a broadcast');
  await wait(200);
  await h2.app.flush();
  assert.equal(h2.storage.writes.length, baseline, 'nothing is saved while the decision is open');
  assert.deepEqual(await local2.ask('admin:auth', { pin: PIN }), { ok: true });
  assert.deepEqual(await local2.ask('admin:restore', { restore: true }), { ok: true });
  assert.deepEqual(await again.ask('player:hello', { token: players[0].token }), { ok: true, id: players[0].id });
  assert.equal(lifeOf(lastState(local2), players[0].id), 35);
  assert.deepEqual(await again.ask('player:hello', { token: 'not-a-token' }), { ok: false });
});

test('host: broken or wrong saved texts start a fresh session without an error', async () => {
  for (const text of ['', '{', 'null', '[]', '{"state":5}', '{"savedAt":1,"state":{"players":5}}']) {
    const h = await startHost({ storage: memoryStorage(text) });
    assert.equal(h.core.store.pendingRestore, null, JSON.stringify(text));
    // the array comes from the vm context: compare its length, deepEqual would compare prototypes too
    assert.equal(h.core.store.state.players.length, 0, JSON.stringify(text));
    assert.deepEqual(h.wire.errors, [], JSON.stringify(text));
  }
});

// The saved text of a game in the given language, with no players: a lobby that is kept as it is.
const savedText = (language) => JSON.stringify({ savedAt: 1, state: { version: VERSION, players: [], phase: 'lobby', settings: { language } } });

test('host: a new game takes the language of the phone; a saved game keeps its own', async () => {
  const fresh = await startHost({ language: 'de' });
  assert.equal(fresh.core.store.state.settings.language, 'de');
  const unknown = await startHost({ language: 'fr' });
  assert.equal(unknown.core.store.state.settings.language, 'en', 'a language without texts is not used');
  const none = await startHost();
  assert.equal(none.core.store.state.settings.language, 'en');
  const kept = await startHost({ storage: memoryStorage(savedText('de')), language: 'en' });
  assert.equal(kept.core.store.state.settings.language, 'de', 'the saved language is not overwritten');
  const broken = await startHost({ storage: memoryStorage('{'), language: 'de' });
  assert.equal(broken.core.store.state.settings.language, 'de', 'a damaged save starts fresh, in the phone language');
});

test('host: the view carries the app fields and no tokens', async () => {
  const h = await startHost();
  const local = connect(h, 'L', { local: true });
  await joinPlayer(h, connect(h, 'a'), 0);
  await local.ask('admin:auth', { pin: PIN });
  const view = lastState(local);
  assert.equal(view.app, true);
  assert.equal(view.version, VERSION);
  assert.equal(view.localHost, null);
  assert.equal(view.pinSetup, false);
  assert.equal(view.pinFromEnv, true);
  assert.equal(view.updateFromEnv, true);
  assert.equal(view.ownAddress, '');
  assert.equal(view.displays, 0);
  assert.ok(!('token' in view.players[0]));
});

test('host: joinInfo and claim codes need a join address', async () => {
  const joinUrl = 'http://192.168.1.5:8080/join';
  const h = await startHost({ joinUrl: () => joinUrl, qrSvg: async (u) => `<svg data-u="${u}"/>` });
  const info = await h.app.joinInfo();
  assert.equal(info.url, joinUrl);
  assert.match(info.svg, /<svg/);
  assert.equal(info.dashUrl, '');
  assert.equal(info.localUrl, null);
  const local = connect(h, 'L', { local: true });
  const p = await joinPlayer(h, connect(h, 'a'), 0);
  await local.ask('admin:auth', { pin: PIN });
  const claim = await local.ask('admin:claimCode', { id: p.id });
  assert.equal(claim.ok, true);
  assert.ok(claim.url.startsWith(`${joinUrl}?claim=`));
  assert.match(claim.svg, /<svg/);
  assert.equal(claim.minutes, 10);
  assert.deepEqual(await local.ask('admin:claimCode', { id: 'nobody' }), { error: 'err.playerNotFound' });

  const none = await startHost();
  const info2 = await none.app.joinInfo();
  assert.deepEqual([info2.url, info2.svg], ['', '']);
  const local2 = connect(none, 'L', { local: true });
  const p2 = await joinPlayer(none, connect(none, 'a'), 0);
  await local2.ask('admin:auth', { pin: PIN });
  assert.deepEqual(await local2.ask('admin:claimCode', { id: p2.id }), { error: 'err.notPossible' });
});

test('host: the dashboard for other devices is off by default and shows its link only when on', async () => {
  const joinUrl = 'http://192.168.1.5:8080/';
  const off = await startHost({ joinUrl: () => joinUrl });
  const local = connect(off, 'L', { local: true });
  await joinPlayer(off, connect(off, 'a'), 0);
  await local.ask('admin:auth', { pin: PIN });
  assert.equal(lastState(local).dash, false);
  assert.equal((await off.app.joinInfo()).dashUrl, '');

  let on = false;
  const h = await startHost({ joinUrl: () => joinUrl, dashOn: () => on });
  const l2 = connect(h, 'L', { local: true });
  await joinPlayer(h, connect(h, 'a'), 0);
  await l2.ask('admin:auth', { pin: PIN });
  on = true;
  assert.equal((await h.app.joinInfo()).dashUrl, 'http://192.168.1.5:8080/dash');
  await h.app.refresh();
  assert.equal(lastState(l2).dash, true);
  on = false;
  assert.equal((await h.app.joinInfo()).dashUrl, '');
});

// ---------- saving

test('saving: 20 changes in a row make one write, and it has the last change', async () => {
  const storage = memoryStorage();
  const h = await startHost({ storage });
  const a = connect(h, 'a');
  await joinPlayer(h, a, 0);
  await h.app.flush();
  const baseline = storage.writes.length;
  clock.now += 1000; // one second for the 20 events of this connection
  for (let i = 1; i <= 20; i++) a.send('player:update', { name: `Name ${i}` });
  await wait(200);
  assert.equal(storage.writes.length - baseline, 1);
  assert.equal(JSON.parse(storage.writes.at(-1).text).state.players[0].name, 'Name 20');
  await h.app.flush();
  assert.equal(storage.writes.length - baseline, 1, 'nothing new to write');
});

test('saving: a write slower than the next change does not overlap, the newest state follows', async () => {
  const storage = memoryStorage(null, { delay: 200 });
  const h = await startHost({ storage });
  const a = connect(h, 'a');
  await joinPlayer(h, a, 0);
  await h.app.flush();
  const baseline = storage.writes.length;
  a.send('player:update', { name: 'X1' });
  await wait(150); // the first write is on its way
  a.send('player:update', { name: 'X2' });
  await wait(700);
  assert.equal(storage.maxInFlight, 1);
  assert.equal(storage.writes.length - baseline, 2);
  assert.equal(JSON.parse(storage.writes.at(-1).text).state.players[0].name, 'X2');
});

test('saving: a failed write does not stop the game and is tried again with the next change', async () => {
  const storage = memoryStorage(null, { fail: 1 });
  const h = await startHost({ storage });
  const a = connect(h, 'a');
  await joinPlayer(h, a, 0);
  await wait(200);
  assert.equal(storage.attempts, 1);
  assert.equal(storage.writes.length, 0);
  assert.deepEqual(await a.ask('player:update', { name: 'Y' }), { ok: true });
  await wait(200);
  assert.equal(storage.attempts, 2);
  assert.equal(JSON.parse(storage.writes.at(-1).text).state.players[0].name, 'Y');
});

test('saving: a change during a write that fails is written without waiting for another change', async () => {
  const storage = memoryStorage(null, { fail: 1, delay: 200 });
  const h = await startHost({ storage });
  const a = connect(h, 'a');
  await joinPlayer(h, a, 0);
  await wait(150); // the first write is on its way and will fail
  assert.equal(storage.inFlight, 1);
  a.send('player:update', { name: 'Z' });
  await wait(700);
  assert.equal(storage.attempts, 2);
  assert.equal(JSON.parse(storage.writes.at(-1).text).state.players[0].name, 'Z');
});

test('saving: flush reports a failed write, and the next flush writes the newest state', async () => {
  const storage = memoryStorage(null, { fail: 1 });
  const h = await startHost({ storage });
  const a = connect(h, 'a');
  await joinPlayer(h, a, 0);
  await assert.rejects(() => h.app.flush(), /disk full/);
  assert.equal(storage.writes.length, 0, 'nothing was written');
  await h.app.flush();
  assert.equal(storage.writes.length, 1, 'the failed write is tried again');
  assert.equal(JSON.parse(storage.writes.at(-1).text).state.players[0].name, 'Player 1');
});

// The shell replaces a stale save with a fresh game: there is no saved game to answer, so it
// sends the host's state once (refresh) and writes it at once (flush). Only then is the old
// text in the storage really gone; a failed write leaves it there.
test('saving: refresh and flush replace a saved game of another version, and a failed write keeps it', async () => {
  const first = await startHost();
  const local = connect(first, 'L', { local: true });
  await local.ask('admin:auth', { pin: PIN });
  await local.ask('admin:settings', { playerThemes: false, lifeLayout: 'value', animations: false });
  await joinPlayer(first, connect(first, 'a'), 0);
  await first.app.flush();
  const saved = JSON.parse(first.storage.writes.at(-1).text);
  saved.state.schema = 0; // a game of another version, with its settings
  const tampered = JSON.stringify(saved);

  const storage = memoryStorage(tampered, { fail: 1 }); // the first write fails
  const h = await startHost({ storage });
  const master = connect(h, 'L2', { local: true });
  await master.ask('admin:auth', { pin: PIN });
  assert.equal(lastState(master).players.length, 0, 'the host started fresh from the old game');
  assert.equal(storage.current, tampered, 'connecting and signing in write nothing');

  h.app.refresh(); // a state goes out: the host marks the fresh session dirty
  await assert.rejects(() => h.app.flush(), /disk full/);
  assert.equal(storage.current, tampered, 'the old save is still there after the failed write');

  h.app.refresh();
  await h.app.flush();
  assert.equal(storage.writes.length, 1, 'the retry writes at once');
  const written = JSON.parse(storage.current);
  assert.equal(written.state.schema, h.core.SCHEMA, 'the fresh session has this version');
  assert.deepEqual(written.state.players, [], 'no players of the old game');
  assert.deepEqual(
    [written.state.settings.playerThemes, written.state.settings.lifeLayout, written.state.settings.animations],
    [false, 'value', false],
    'the settings of the old save stay',
  );
});
