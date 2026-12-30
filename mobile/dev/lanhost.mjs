// The network part of the phone app on Node.js, for development: it serves the lan/ folder of a build to
// other phones and carries their WebSocket messages to the host. The rules are in mobile/PROTOCOL.md
// ("The network part"); the Android and iOS parts must give the same answers (test/mobile-conformance.test.js).
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROUTES = JSON.parse(fs.readFileSync(path.join(HERE, '..', 'routes.json'), 'utf8'));

// The same answers as server/http.js.
const SECURITY = {
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; media-src 'self'; connect-src 'self' ws: wss:; frame-src 'none'; frame-ancestors 'none'; worker-src 'self'; manifest-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'",
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
};

const MAX_MESSAGE = 65536; // bytes of one message; a larger one closes the connection
const MAX_CLIENTS = 32; // other phones; a 33rd is refused before the upgrade
const MAX_WAITING = 256; // messages waiting for one client; that client is closed
const TYPES = {
  html: 'text/html; charset=utf-8', js: 'application/javascript; charset=utf-8', css: 'text/css; charset=utf-8',
  json: 'application/json', webmanifest: 'application/manifest+json', svg: 'image/svg+xml', png: 'image/png',
  jpg: 'image/jpeg', webp: 'image/webp', ico: 'image/x-icon', woff2: 'font/woff2', mp4: 'video/mp4',
  txt: 'text/plain; charset=utf-8',
};

// Host names the phones may use: an address, localhost, or a name in the local network (.local).
function hostOk(host) {
  const m = /^(?:\[([0-9a-fA-F:.]+)\]|([A-Za-z0-9.-]+))(?::(\d{1,5}))?$/.exec(host || '');
  if (!m) return false;
  const name = (m[1] || m[2]).toLowerCase();
  return net.isIP(name) !== 0 || name === 'localhost' || name.endsWith('.local');
}

// The page that opens /ws must come from the host it is talking to, on the same port.
function originOk(req) {
  const origin = req.headers.origin;
  if (!origin) return false;
  try {
    return new URL(origin).host.toLowerCase() === String(req.headers.host).toLowerCase();
  } catch {
    return false;
  }
}

// The file of lan/ for a request path, or null. Only plain names: no escapes, no empty or dot segments.
function lanFile(root, urlPath) {
  if (!/^\/[A-Za-z0-9._\-/]*$/.test(urlPath) || urlPath.includes('//')) return null;
  const parts = urlPath.slice(1).split('/');
  if (parts.some((p) => p === '' || p.startsWith('.'))) return null;
  const file = path.join(root, ROUTES.lan[urlPath] || urlPath.slice(1));
  return file.startsWith(root + path.sep) ? file : null;
}

function privateAddresses() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list || []) {
      if (a.family !== 'IPv4' || a.internal) continue;
      const [x, y] = a.address.split('.').map(Number);
      if (x === 10 || (x === 172 && y >= 16 && y <= 31) || (x === 192 && y === 168)) out.push(a.address);
    }
  }
  return out;
}

function coded(code, message) {
  return Object.assign(new Error(message), { code });
}

export function createLanHost() {
  const listeners = {};
  const clients = new Map(); // id -> { ws, waiting }
  let server = null;
  let root = null;
  let nextId = 1;

  function emit(name, data) {
    for (const fn of listeners[name] || []) {
      try {
        fn(data);
      } catch (e) {
        console.warn(`LanHost ${name} listener:`, e && e.message);
      }
    }
  }

  function answer(res, status, extra = {}) {
    res.writeHead(status, { ...SECURITY, 'Cache-Control': 'no-cache', ...extra });
    res.end();
  }

  function serveFile(req, res, file) {
    const ext = path.extname(file).slice(1);
    const cache = req.url.startsWith('/fonts/') ? 'public, max-age=2592000, immutable' : 'no-cache';
    const headers = { ...SECURITY, 'Content-Type': TYPES[ext] || 'application/octet-stream', 'Cache-Control': cache, 'Content-Length': fs.statSync(file).size };
    res.writeHead(200, headers);
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).on('error', () => res.destroy()).pipe(res);
  }

  function handle(req, res) {
    if (!req.headers.host) return answer(res, 400);
    if (!hostOk(req.headers.host)) return answer(res, 403);
    if (req.method !== 'GET' && req.method !== 'HEAD') return answer(res, 405, { Allow: 'GET, HEAD' });
    const urlPath = req.url.split('?')[0];
    if (urlPath.includes('//')) return answer(res, 400);
    if (urlPath === '/') return answer(res, 302, { Location: '/play' });
    const file = lanFile(root, urlPath);
    if (!file || !fs.existsSync(file) || !fs.statSync(file).isFile()) return answer(res, 404);
    serveFile(req, res, file);
  }

  function refuse(socket, status, text) {
    socket.on('error', () => {});
    socket.end(`HTTP/1.1 ${status} ${text}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`, () => socket.destroy());
  }

  function drop(id) {
    const c = clients.get(id);
    if (!c) return;
    clients.delete(id);
    c.ws.terminate();
    emit('close', { id });
  }

  function connect(ws) {
    const id = String(nextId++);
    clients.set(id, { ws, waiting: 0 });
    ws.on('message', (data, isBinary) => {
      if (isBinary) return ws.close(1003, 'binary');
      emit('message', { id, text: data.toString('utf8') });
    });
    ws.on('close', () => {
      if (clients.delete(id)) emit('close', { id });
    });
    ws.on('error', () => {});
    emit('open', { id });
  }

  function listen(port) {
    return new Promise((resolve, reject) => {
      const srv = http.createServer(handle);
      const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE });
      srv.on('upgrade', (req, socket, head) => {
        const path0 = req.url.split('?')[0];
        if (path0 !== '/ws') return refuse(socket, 404, 'Not Found');
        if (!hostOk(req.headers.host)) return refuse(socket, 403, 'Forbidden');
        if (!originOk(req)) return refuse(socket, 403, 'Forbidden');
        if (clients.size >= MAX_CLIENTS) return refuse(socket, 503, 'Service Unavailable');
        // Calls back at once, or not at all when the handshake is broken.
        wss.handleUpgrade(req, socket, head, connect);
      });
      srv.once('error', (e) => {
        const code = e.code === 'EADDRINUSE' ? 'PORT' : e.code === 'EACCES' ? 'PERMISSION' : 'NETWORK';
        reject(coded(code, e.message));
      });
      srv.listen(port, '0.0.0.0', () => {
        srv.removeAllListeners('error');
        srv.on('error', (e) => {
          // the server stopped by itself: the phones are gone, the host is told
          for (const id of [...clients.keys()]) drop(id);
          server = null;
          emit('stopped', { reason: e.code || 'error', message: e.message });
        });
        resolve({ srv, wss });
      });
    });
  }

  return {
    // root: the folder whose files are served (the lan/ folder of a build). port 0: any free port.
    async start({ port = 0, root: dir } = {}) {
      if (server) throw coded('STARTED', 'the LanHost runs already');
      const addresses = privateAddresses();
      if (!addresses.length) throw coded('NETWORK', 'no private IPv4 address');
      root = path.resolve(dir);
      const { srv } = await listen(port);
      server = srv;
      return { port: srv.address().port, addresses };
    },

    // Ends every connection without events: the caller knows it stopped.
    async stop() {
      if (!server) return;
      const srv = server;
      server = null;
      for (const [id, c] of clients) {
        clients.delete(id);
        c.ws.terminate();
      }
      const closed = new Promise((resolve) => srv.close(resolve));
      srv.closeAllConnections();
      await closed;
    },

    async send({ id, text }) {
      const c = clients.get(String(id));
      if (!c) throw coded('GONE', 'no such connection');
      if (typeof text !== 'string') throw coded('INVALID', 'text expected');
      if (c.waiting >= MAX_WAITING) {
        drop(String(id));
        throw coded('GONE', 'the connection does not read');
      }
      c.waiting += 1;
      c.ws.send(text, () => { c.waiting -= 1; });
    },

    async close({ id }) {
      const c = clients.get(String(id));
      if (c) c.ws.close(1000);
    },

    // Nothing to keep awake on Node.js; the phone app keeps the screen on while it serves.
    async keepAwake() {},

    on(name, fn) {
      (listeners[name] ||= []).push(fn);
    },
  };
}
