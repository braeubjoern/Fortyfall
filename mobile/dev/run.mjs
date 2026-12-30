// The phone app on this computer, for development: the shell opens in a normal browser, and the network
// part of the app (lanhost.mjs) takes the place of the app's native layer, so real phones can join.
//   node mobile/dev/run.mjs [--port 3000] [--shell-port 8080]
// --port: the first of the ten ports the shell tries for the phones; 0 lets the system choose.
// --shell-port: the port of the shell on 127.0.0.1; 0 lets the system choose.
// Exports startDevServer() for the browser test.
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { createLanHost } from './lanhost.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..', '..');
const ROUTES = JSON.parse(fs.readFileSync(path.join(ROOT, 'mobile', 'routes.json'), 'utf8'));
// The shell asks for these ports in turn (mobile/shell/shell.js).
const SHELL_FIRST_PORT = 3000;
const MIME = {
  html: 'text/html; charset=utf-8', js: 'application/javascript', css: 'text/css', json: 'application/json',
  svg: 'image/svg+xml', woff2: 'font/woff2', png: 'image/png', ico: 'image/x-icon', webmanifest: 'application/manifest+json',
  mp4: 'video/mp4', txt: 'text/plain; charset=utf-8', jpg: 'image/jpeg', webp: 'image/webp',
};

// Replaces mobile/shell/native.js: the same two objects, the LanHost calls go to this computer's
// network part over /dev, one message per call and per event.
const SHIM = `// The native part of the phone app on this computer (mobile/dev/run.mjs).
(function () {
  'use strict';
  var listeners = {};
  var waiting = new Map();
  var n = 0;
  var ws;
  var opened;
  var ready = new Promise(function (resolve) { opened = resolve; });
  // After a reload the connection of the old page may still be there and this one is refused: again.
  function open() {
    var up = false;
    ws = new WebSocket('ws://' + location.host + '/dev');
    ws.onopen = function () { up = true; opened(); };
    ws.onmessage = receive;
    ws.onclose = function () {
      if (!up) return setTimeout(open, 200);
      waiting.forEach(function (w) { w.reject(new Error('the dev host is gone')); });
      waiting.clear();
    };
  }
  function receive(e) {
    var m = JSON.parse(e.data);
    if (m.ev) {
      if (listeners[m.ev]) listeners[m.ev](m.data);
      return;
    }
    var w = waiting.get(m.n);
    if (!w) return;
    waiting.delete(m.n);
    if (m.ok) w.resolve(m.value);
    else w.reject(Object.assign(new Error(m.error.message), { code: m.error.code }));
  }
  open();
  function call(op, args) {
    return ready.then(function () {
      return new Promise(function (resolve, reject) {
        n += 1;
        waiting.set(n, { resolve: resolve, reject: reject });
        ws.send(JSON.stringify({ n: n, op: op, args: args === undefined ? null : args }));
      });
    });
  }
  window.FortyfallNative = {
    storage: {
      read: async () => localStorage.getItem('ff-session'),
      write: async (text) => localStorage.setItem('ff-session', text),
    },
    lan: {
      start: (o) => call('start', o),
      stop: () => call('stop'),
      send: (o) => call('send', o),
      close: (o) => call('close', o),
      keepAwake: (o) => call('keepAwake', o),
      addListener: (name, fn) => { listeners[name] = fn; },
    },
  };
})();
`;

function listen(srv, port) {
  return new Promise((resolve, reject) => {
    srv.once('error', reject);
    srv.listen(port, '127.0.0.1', () => {
      srv.removeAllListeners('error');
      resolve(srv.address().port);
    });
  });
}

export async function startDevServer({ port = 3000, shellPort = 8080, log = () => {} } = {}) {
  const www = fs.mkdtempSync(path.join(os.tmpdir(), 'ff-dev-'));
  let lan = null;
  let info = null; // { port, addresses } while the phones can join
  let lastPort = 0; // the port of the last start: the phones find it again after Continue
  let dev = null; // the one page of this computer that talks to the network part
  let shellOrigin = '';
  const clients = new Set();

  const send = (ws, obj) => ws.send(JSON.stringify(obj));

  // The shell asks for 3000 to 3009; --port moves that range. 0: any port, the same one again if free.
  function mapPort(asked) {
    return port === 0 ? 0 : Number(asked) - SHELL_FIRST_PORT + port;
  }

  async function call(op, args) {
    if (op === 'start') {
      if (!args || args.root !== 'lan') throw Object.assign(new Error('unknown root'), { code: 'NETWORK' });
      const root = path.join(www, 'lan');
      try {
        info = await lan.start({ port: port === 0 && lastPort ? lastPort : mapPort(args.port), root });
      } catch (e) {
        if (port !== 0 || !lastPort || e.code !== 'PORT') throw e;
        info = await lan.start({ port: 0, root });
      }
      lastPort = info.port;
      log(`phones: http://${info.addresses[0]}:${info.port}/play`);
      return info;
    }
    if (op === 'stop') {
      info = null;
      return lan.stop();
    }
    // A phone that is gone is skipped, as in the native parts: its 'close' event tells the shell.
    if (op === 'send') return Promise.all(args.ids.map((id) => lan.send({ id, text: args.text }).catch(() => {}))).then(() => {});
    if (op === 'close') return lan.close(args);
    if (op === 'keepAwake') return lan.keepAwake(args);
    throw new Error(`unknown call ${op}`);
  }

  function attach(ws) {
    dev = ws;
    clients.add(ws);
    lan = createLanHost();
    for (const name of ['open', 'message', 'close', 'stopped']) {
      lan.on(name, (data) => send(ws, { ev: name, data: data === undefined ? null : data }));
    }
    ws.on('message', async (raw) => {
      let m;
      try {
        m = JSON.parse(raw.toString('utf8'));
      } catch {
        return ws.close(1003, 'not JSON');
      }
      try {
        send(ws, { n: m.n, ok: true, value: await call(m.op, m.args) });
      } catch (e) {
        send(ws, { n: m.n, ok: false, error: { code: e.code || 'ERR', message: e.message } });
      }
    });
    ws.on('close', async () => {
      clients.delete(ws);
      if (dev === ws) dev = null;
      info = null;
      await lan.stop();
    });
  }

  const srv = http.createServer((req, res) => {
    const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p === '/native.js') {
      res.writeHead(200, { 'Content-Type': MIME.js, 'Cache-Control': 'no-cache' });
      return res.end(SHIM);
    }
    const file = p === '/' ? 'index.html' : ROUTES.app[p] || p.slice(1);
    const full = path.join(www, file);
    if (file.includes('..') || !full.startsWith(www + path.sep) || !fs.existsSync(full) || !fs.statSync(full).isFile()) {
      res.writeHead(404);
      return res.end();
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(full).slice(1)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    fs.createReadStream(full).pipe(res);
  });

  const devSocket = new WebSocketServer({ noServer: true, maxPayload: 1 << 20 });
  srv.on('upgrade', (req, socket, head) => {
    const refuse = (status) => {
      socket.write(`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
      socket.destroy();
    };
    if (req.url !== '/dev') return refuse('404 Not Found');
    // Only the shell page of this computer may ask for the network part.
    if (req.headers.origin !== shellOrigin) return refuse('403 Forbidden');
    if (dev) return refuse('409 Conflict');
    devSocket.handleUpgrade(req, socket, head, (ws) => attach(ws));
  });

  execFileSync(process.execPath, [path.join(HERE, '..', 'scripts', 'build.mjs'), www], { cwd: ROOT, stdio: 'pipe' });
  const shellPortActual = await listen(srv, shellPort);
  shellOrigin = `http://127.0.0.1:${shellPortActual}`;
  const shellUrl = `${shellOrigin}/`;
  log(`shell: ${shellUrl}`);

  return {
    shellUrl,
    // The address other phones type or scan, '' while none can join.
    joinUrl: () => (info ? `http://${info.addresses[0]}:${info.port}/play` : ''),
    async close() {
      for (const ws of clients) ws.terminate();
      await new Promise((resolve) => srv.close(resolve));
      if (lan) await lan.stop();
      fs.rmSync(www, { recursive: true, force: true });
    },
  };
}

// The command line: the shell and the phones' address are printed.
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const opt = (name, fallback) => {
    const i = process.argv.indexOf(name);
    return i < 0 ? fallback : Number(process.argv[i + 1]);
  };
  const dev = await startDevServer({ port: opt('--port', 3000), shellPort: opt('--shell-port', 8080), log: console.log });
  const stop = () => dev.close().then(() => process.exit(0));
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}
