'use strict';

// Finds Fortyfall servers on the local network: asks /healthz on each host, /play for phones.
// Only node:http, so the code runs in Node and Bun alike.
const http = require('http');

const KINDS = ['docker', 'desktop', 'tv', 'server'];
const MAX_BODY = 64 * 1024;

// Every host .1 to .254 of the /24 network of each IPv4 address, without duplicates.
function targets(addresses = []) {
  const seen = new Set();
  const out = [];
  for (const { address } of addresses) {
    const octets = String(address || '').split('.');
    if (octets.length !== 4 || octets.some((o) => !/^\d{1,3}$/.test(o) || Number(o) > 255)) continue;
    const net = octets.slice(0, 3).join('.');
    for (let i = 1; i <= 254; i++) {
      const host = `${net}.${i}`;
      if (!seen.has(host)) {
        seen.add(host);
        out.push(host);
      }
    }
  }
  return out;
}

// GET one path. Resolves { status, body } or { error }, never rejects. Reads at most 64 KB, then destroys the request.
function get(host, port, path, timeoutMs) {
  return new Promise((resolve) => {
    let req = null;
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (req) req.destroy();
      resolve(result);
    };
    const timer = setTimeout(() => finish({ error: 'timeout' }), timeoutMs);
    try {
      req = http.get({ host, port, path, agent: false }, (res) => {
        const chunks = [];
        let size = 0;
        const body = () => Buffer.concat(chunks).subarray(0, MAX_BODY).toString('utf8');
        res.on('data', (c) => {
          chunks.push(c);
          size += c.length;
          if (size >= MAX_BODY) finish({ status: res.statusCode, body: body() });
        });
        res.on('end', () => finish({ status: res.statusCode, body: body() }));
        res.on('error', () => finish({ error: 'error' }));
      });
      req.on('error', (e) => finish({ error: e.code === 'ECONNREFUSED' ? 'refused' : 'error' }));
    } catch {
      finish({ error: 'error' });
    }
  });
}

// The server card from a /healthz answer, or null if it is no Fortyfall.
function parseHealth(body, url, host) {
  let j;
  try { j = JSON.parse(body); } catch { return null; }
  if (!j || j.ok !== true || j.app !== 'fortyfall') return null;
  const name = typeof j.name === 'string' && j.name.length <= 80 ? j.name : host;
  const kind = KINDS.includes(j.kind) ? j.kind : null;
  const version = typeof j.shownVersion === 'string' ? j.shownVersion : typeof j.version === 'string' ? j.version : '';
  return { url, name, kind, version: version.slice(0, 30) };
}

// { server } if a Fortyfall answers on host:port, { alive: true } if something answers or refuses, else { alive: false }.
async function probe(host, port, timeoutMs = 600) {
  const url = `http://${host}:${port}`;
  const deadline = Date.now() + timeoutMs;
  const health = await get(host, port, '/healthz', timeoutMs);
  if (health.error) return { alive: health.error === 'refused' };
  const server = parseHealth(health.body, url, host);
  if (server) return { server };
  // Something else answered: a phone serves its web app at /play.
  const play = await get(host, port, '/play', Math.max(1, deadline - Date.now()));
  if (!play.error && play.body.includes('Fortyfall')) {
    return { server: { url, name: host, kind: 'phone', version: '' } };
  }
  return { alive: true };
}

// At most `limit` calls run at the same time.
function gate(limit) {
  let active = 0;
  const queue = [];
  const next = () => {
    if (active < limit && queue.length) {
      active++;
      queue.shift()();
    }
  };
  return (fn) => new Promise((resolve, reject) => {
    queue.push(() => Promise.resolve().then(fn).then(resolve, reject).finally(() => { active--; next(); }));
    next();
  });
}

const byNameThenUrl = (a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : a.url < b.url ? -1 : a.url > b.url ? 1 : 0);

// Probes every host of the given networks. The first port decides whether a host gets the other ports.
async function search({
  addresses = [],
  skip = () => false,
  ports = Array.from({ length: 10 }, (_, i) => 3000 + i),
  probe: probeFn = probe,
  limit = 128,
} = {}) {
  const run = gate(limit);
  const one = (host, port) => run(() => probeFn(host, port)).catch(() => ({ alive: false }));

  const scanHost = async (host) => {
    const found = [];
    let alive = false;
    const [first, ...rest] = ports;
    if (first === undefined) return found;
    if (skip(host, first)) {
      alive = true;
    } else {
      const r = await one(host, first);
      if (r.server) found.push(r.server);
      alive = Boolean(r.server || r.alive);
    }
    if (!alive) return found;
    const others = await Promise.all(rest.filter((p) => !skip(host, p)).map((p) => one(host, p)));
    for (const r of others) if (r.server) found.push(r.server);
    return found;
  };

  const results = await Promise.all(targets(addresses).map(scanHost));
  return results.flat().sort(byNameThenUrl);
}

module.exports = { targets, probe, search };
