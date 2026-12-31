// Phone reachability (server/phones.js): made-up handshakes only, no server, no real data.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

// Server modules load the state from STATE_FILE at require time, so a temp folder keeps the
// real data untouched (the same way test/helpers.js does for the server it starts).
process.env.STATE_FILE = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'fortyfall-phones-')), 'state.json');

const phones = require('../server/phones');

// A phone: play page on a touch screen, from another machine on the network.
const phoneHandshake = (over = {}) => ({
  address: '192.168.1.20',
  headers: { host: '192.168.1.5:3000' },
  auth: { page: 'play', touch: true },
  ...over,
});

test('a phone counts, a close second does not, a later one does again', () => {
  // First phone ever: counts, and it is remembered.
  assert.equal(phones.arrived(phoneHandshake(), 1000000), true);
  assert.equal(phones.lastSeen(), 1000000);

  // A second one 5 s later: no refresh needed, but the time still moves.
  assert.equal(phones.arrived(phoneHandshake(), 1005000), false);
  assert.equal(phones.lastSeen(), 1005000);

  // One 2 minutes later: counts again, and lastSeen() is that time.
  assert.equal(phones.arrived(phoneHandshake(), 1125000), true);
  assert.equal(phones.lastSeen(), 1125000);
});

test('not a phone: no touch, no play page, no auth, a local request', () => {
  const cases = [
    ['no touch screen', phoneHandshake({ auth: { page: 'play', touch: false } })],
    ['page missing', phoneHandshake({ auth: { touch: true } })],
    ['auth missing', { address: '192.168.1.20', headers: { host: '192.168.1.5:3000' } }],
    // A local request: the server machine itself, not a phone on the network.
    ['local request', phoneHandshake({ address: '127.0.0.1', headers: { host: 'localhost:3000' } })],
  ];
  for (const [name, handshake] of cases) {
    assert.equal(phones.arrived(handshake, 2000000), false, name + ' does not count');
    assert.equal(phones.lastSeen(), 1125000, name + ' leaves lastSeen() unchanged');
  }
});

test('behind a reverse proxy: local address, real one in x-forwarded-for', () => {
  const handshake = {
    address: '127.0.0.1',
    headers: { host: 'localhost:3000', 'x-forwarded-for': '192.168.1.20' },
    auth: { page: 'play', touch: true },
  };
  assert.equal(phones.arrived(handshake, 5000000), true);
  assert.equal(phones.lastSeen(), 5000000);
});