'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { targets, probe, search } = require('../server/find');

// A local server on a free port; `handler` gets (req, res).
function serve(handler) {
  return new Promise((resolve) => {
    const server = http.createServer(handler);
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}
const portOf = (server) => server.address().port;
const stop = (server) => new Promise((resolve) => {
  server.closeAllConnections();
  server.close(resolve);
});

test('targets: .1 to .254 of each /24, no duplicates, own addresses included', () => {
  const list = targets([{ address: '192.168.1.5' }, { address: '192.168.1.77' }, { address: '10.1.2.3' }]);
  assert.equal(list.length, 254 * 2);
  assert.equal(new Set(list).size, list.length);
  assert.equal(list[0], '192.168.1.1');
  assert.ok(list.includes('192.168.1.254'));
  assert.ok(list.includes('192.168.1.5'));
  assert.ok(!list.includes('192.168.1.0'));
  assert.ok(!list.includes('192.168.1.255'));
  assert.ok(list.includes('10.1.2.254'));
  assert.deepEqual(targets([]), []);
  assert.deepEqual(targets([{ address: 'not-an-ip' }, { address: '1.2.3.300' }]), []);
});

test('probe: Fortyfall /healthz gives a server card', async () => {
  const server = await serve((req, res) => {
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ ok: true, app: 'fortyfall', name: 'Hall', kind: 'desktop', shownVersion: '0.6.1-long-version-string-that-is-cut', version: '1' }));
  });
  try {
    const r = await probe('127.0.0.1', portOf(server));
    assert.deepEqual(r.server, {
      url: `http://127.0.0.1:${portOf(server)}`,
      name: 'Hall',
      kind: 'desktop',
      version: '0.6.1-long-version-string-that-is-cut'.slice(0, 30),
    });
  } finally {
    await stop(server);
  }
});

test('probe: unknown kind and long name fall back', async () => {
  const server = await serve((req, res) => {
    res.end(JSON.stringify({ ok: true, app: 'fortyfall', name: 'x'.repeat(81), kind: 'toaster', version: '0.9' }));
  });
  try {
    const { server: card } = await probe('127.0.0.1', portOf(server));
    assert.equal(card.name, '127.0.0.1');
    assert.equal(card.kind, null);
    assert.equal(card.version, '0.9');
  } finally {
    await stop(server);
  }
});

test('probe: phone answers 404 on /healthz and has Fortyfall on /play', async () => {
  const server = await serve((req, res) => {
    if (req.url === '/play') res.end('<html><title>Fortyfall</title></html>');
    else { res.statusCode = 404; res.end('nope'); }
  });
  try {
    const r = await probe('127.0.0.1', portOf(server));
    assert.deepEqual(r.server, { url: `http://127.0.0.1:${portOf(server)}`, name: '127.0.0.1', kind: 'phone', version: '' });
  } finally {
    await stop(server);
  }
});

test('probe: something else that answers is alive, not a server', async () => {
  const server = await serve((req, res) => res.end('hello'));
  try {
    assert.deepEqual(await probe('127.0.0.1', portOf(server)), { alive: true });
  } finally {
    await stop(server);
  }
});

test('probe: a huge answer is cut off and does not hang', async () => {
  const server = await serve((req, res) => {
    res.writeHead(200);
    const chunk = Buffer.alloc(64 * 1024, 'a');
    const timer = setInterval(() => res.write(chunk), 1);
    res.on('close', () => clearInterval(timer));
  });
  try {
    assert.deepEqual(await probe('127.0.0.1', portOf(server), 2000), { alive: true });
  } finally {
    await stop(server);
  }
});

test('probe: closed port is alive (refused), not a server', async () => {
  const server = await serve((req, res) => res.end());
  const port = portOf(server);
  await stop(server);
  assert.deepEqual(await probe('127.0.0.1', port), { alive: true });
});

test('probe: a server that never answers is not alive', async () => {
  const sockets = [];
  const server = http.createServer(() => {});
  server.on('connection', (s) => sockets.push(s));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const started = Date.now();
    assert.deepEqual(await probe('127.0.0.1', portOf(server), 100), { alive: false });
    assert.ok(Date.now() - started < 1000);
  } finally {
    sockets.forEach((s) => s.destroy());
    await stop(server);
  }
});

test('search: dead hosts are asked on the first port only, live ones on all', async () => {
  const calls = [];
  const fake = async (host, port) => {
    calls.push(`${host}:${port}`);
    if (host === '10.0.0.8') return { alive: true };
    return { alive: false };
  };
  await search({ addresses: [{ address: '10.0.0.5' }], probe: fake });
  const liveCalls = calls.filter((c) => c.startsWith('10.0.0.8:'));
  assert.equal(liveCalls.length, 10);
  const deadCalls = calls.filter((c) => c.startsWith('10.0.0.9:'));
  assert.deepEqual(deadCalls, ['10.0.0.9:3000']);
  assert.equal(calls.length, 254 + 9);
});

test('search: a server found on the first port makes the others asked', async () => {
  const calls = [];
  const fake = async (host, port) => {
    calls.push(`${host}:${port}`);
    return host === '10.0.0.7' && port === 3000 ? { server: { url: 'http://10.0.0.7:3000', name: 'a', kind: null, version: '' } } : { alive: false };
  };
  const found = await search({ addresses: [{ address: '10.0.0.5' }], probe: fake });
  assert.equal(calls.filter((c) => c.startsWith('10.0.0.7:')).length, 10);
  assert.equal(found.length, 1);
});

test('search: skip is not asked, but the host still counts as alive', async () => {
  const calls = [];
  const fake = async (host, port) => {
    calls.push(`${host}:${port}`);
    return { alive: false };
  };
  const skip = (host, port) => host === '10.0.0.8' && port === 3000;
  await search({ addresses: [{ address: '10.0.0.5' }], skip, probe: fake });
  assert.ok(!calls.includes('10.0.0.8:3000'));
  assert.equal(calls.filter((c) => c.startsWith('10.0.0.8:')).length, 9);
});

test('search: never more probes at once than limit', async () => {
  let active = 0;
  let max = 0;
  const fake = async () => {
    active++;
    max = Math.max(max, active);
    await new Promise((resolve) => setTimeout(resolve, 2));
    active--;
    return { alive: true };
  };
  await search({ addresses: [{ address: '10.0.0.5' }], probe: fake, limit: 3 });
  assert.ok(max <= 3, `max concurrency ${max}`);
  assert.ok(max > 0);
});

test('search: result sorted by name, then url', async () => {
  const card = (name, url) => ({ server: { url, name, kind: null, version: '' } });
  const fake = async (host, port) => {
    if (port !== 3000) return { alive: false };
    if (host === '10.0.0.3') return card('zeta', 'http://10.0.0.3:3000');
    if (host === '10.0.0.2') return card('alpha', 'http://10.0.0.2:3000');
    if (host === '10.0.0.4') return card('alpha', 'http://10.0.0.4:3000');
    return { alive: false };
  };
  const found = await search({ addresses: [{ address: '10.0.0.5' }], probe: fake });
  assert.deepEqual(found.map((s) => s.url), ['http://10.0.0.2:3000', 'http://10.0.0.4:3000', 'http://10.0.0.3:3000']);
});
