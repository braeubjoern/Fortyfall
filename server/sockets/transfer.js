// Console events for the history transfer between two servers (server/transfer.js holds the PIN and the
// routes; this file talks to the other server). Only the console of a desktop server may fetch or send a
// history, and only after the PIN login. The network calls go out with global fetch, never to redirects.
'use strict';

const { KIND, PORT } = require('../config');
const transfer = require('../transfer');
const files = require('../core/import');
const archive = require('../core/archive');
const { search } = require('../find');
const { lanAddresses } = require('../network');
const { broadcast } = require('../broadcast');

const TIMEOUT_MS = 20000;
const MAX_ANSWER = 24 * 1024 * 1024;
const KNOWN_ERRORS = new Set(['err.transferClosed', 'err.transferPin', 'err.importFile', 'err.importNewer', 'err.importBig', 'err.importFull']);

// One search at a time in the whole server: a second call waits for the same promise.
let scan = null;

// The origin of a server address as the console types it: 'host' means http://host:3000, a scheme must be
// http or https, and there is no user, password, query, hash or path. Returns null if it is not one.
function address(text) {
  let s = String(text === undefined || text === null ? '' : text).trim();
  if (!s) return null;
  const hasScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(s);
  if (!hasScheme) s = `http://${s}`;
  let u;
  try {
    u = new URL(s);
  } catch {
    return null;
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
  if (u.username || u.password || u.search || u.hash) return null;
  if (u.pathname !== '/' && u.pathname !== '') return null;
  // Without a scheme and without a port of its own (the port of [::1] is after the bracket) the port is 3000.
  const authority = hasScheme ? '' : String(text).trim().split('/')[0];
  const hasPort = authority.startsWith('[') ? /\]:/.test(authority) : authority.includes(':');
  if (!hasScheme && !hasPort) u.port = '3000';
  return u.origin;
}

// Reads the answer body, at most MAX_ANSWER bytes. More: the stream is cancelled and 'big' is thrown.
async function readCapped(res) {
  if (!res.body) return '';
  const reader = res.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_ANSWER) {
      await reader.cancel();
      throw new Error('big');
    }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks).toString('utf8');
}

// One request to the other server. Resolves { text } for a 2xx answer, else { error } with the key of the answer.
async function request(url, { method, pin, body }) {
  let res;
  try {
    res = await fetch(url, {
      method,
      body,
      redirect: 'error',
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { 'content-type': 'application/json', 'x-transfer-pin': pin },
    });
  } catch {
    return { error: 'err.transferReach' };
  }
  let text;
  try {
    text = await readCapped(res);
  } catch (e) {
    return { error: e.message === 'big' ? 'err.importBig' : 'err.transferReach' };
  }
  if (res.ok) return { text };
  let j = null;
  try { j = JSON.parse(text); } catch { /* not an answer of ours */ }
  return { error: j && KNOWN_ERRORS.has(j.error) ? j.error : 'err.transferOld' };
}

// The JSON of a 2xx answer to a POST, or null if it is not JSON.
function parse(text) {
  try { return JSON.parse(text); } catch { return null; }
}

const isCount = (x) => Number.isInteger(x) && x >= 0;

module.exports = ({ socket, on, ack }) => {
  // Every event: console only, then the desktop check where it applies.
  const adminOn = (event, handler) => on(event, (data, cb) => {
    if (!socket.data.isAdmin) return ack(cb, { error: 'err.noAdmin' });
    return handler(data || {}, cb);
  });
  const desktopOn = (event, handler) => adminOn(event, (data, cb) => {
    if (KIND !== 'desktop') return ack(cb, { error: 'err.notPossible' });
    return handler(data, cb);
  });

  adminOn('admin:transferOpen', (_data, cb) => {
    ack(cb, { ok: true, ...transfer.open() });
  });

  adminOn('admin:transferClose', (_data, cb) => {
    transfer.close();
    ack(cb, { ok: true });
  });

  desktopOn('admin:transferFind', async (_data, cb) => {
    if (!scan) {
      const own = new Set(lanAddresses().map((a) => a.address));
      scan = search({
        addresses: lanAddresses(),
        skip: (host, port) => port === PORT && own.has(host),
      }).finally(() => { scan = null; });
    }
    const servers = await scan;
    ack(cb, { ok: true, servers });
  });

  // Prepares a transfer: 'get' reads the history of the other server, 'send' checks what would go there.
  // Nothing changes here until admin:transferRun. A new prepare forgets the one before.
  desktopOn('admin:transferPrepare', async (data, cb) => {
    socket.data.prepared = null;
    const { url, pin, dir } = data;
    if (dir !== 'get' && dir !== 'send') return ack(cb, { error: 'err.notPossible' });
    const origin = address(url);
    if (!origin) return ack(cb, { error: 'err.transferUrl' });
    if (typeof pin !== 'string' || !/^\d{6}$/.test(pin)) return ack(cb, { error: 'err.transferPin' });

    if (dir === 'get') {
      const r = await request(`${origin}/api/transfer`, { method: 'GET', pin });
      if (r.error) return ack(cb, { error: r.error });
      const read = files.read(r.text);
      if (read.error) return ack(cb, { error: read.error });
      socket.data.prepared = { dir, data: read };
      return ack(cb, { ok: true, ...files.plan(read) });
    }

    const text = JSON.stringify(archive.dump());
    const r = await request(`${origin}/api/transfer/check`, { method: 'POST', pin, body: text });
    if (r.error) return ack(cb, { error: r.error });
    const j = parse(r.text);
    if (!j || !isCount(j.players) || !isCount(j.games) || !isCount(j.known)) return ack(cb, { error: 'err.transferOld' });
    socket.data.prepared = { dir, origin, pin, text };
    return ack(cb, { ok: true, players: j.players, games: j.games, known: j.known });
  });

  // Runs what was prepared, once. 'get' adds the data here, 'send' adds it on the other server.
  desktopOn('admin:transferRun', async (_data, cb) => {
    const prep = socket.data.prepared;
    socket.data.prepared = null;
    if (!prep) return ack(cb, { error: 'err.notPossible' });
    if (prep.dir === 'get') {
      const err = files.merge(prep.data);
      if (err) return ack(cb, { error: err });
      broadcast();
      return ack(cb, { ok: true });
    }
    const r = await request(`${prep.origin}/api/transfer`, { method: 'POST', pin: prep.pin, body: prep.text });
    if (r.error) return ack(cb, { error: r.error });
    if (!parse(r.text)) return ack(cb, { error: 'err.transferOld' });
    return ack(cb, { ok: true });
  });
};

// Called once, in createIo: the end of a shared history goes to every console that is logged in.
// A received history changes the state, so everybody gets it.
module.exports.attach = (io) => {
  transfer.onEnd((how) => {
    for (const s of io.of('/').sockets.values()) {
      if (s.data.isAdmin) s.emit('transfer:end', { how });
    }
    if (how === 'received') broadcast();
  });
};

module.exports.address = address;
