// The hint about a newer release (server/update.js), against a stand-in for GitHub.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, fakeGithub, call, admin, waitFor } = require('./helpers');
const { version } = require('../package.json');

const pause = (ms) => new Promise((r) => setTimeout(r, ms));

test('update hint: a newer release is shown, the console turns it off', async () => {
  const github = await fakeGithub(() => ({ tag_name: 'v99.1.0', html_url: 'https://evil.example/' }));
  const own = await startServer({ env: { UPDATE_CHECK: '', UPDATE_URL: github.url } });
  try {
    const gm = await admin(own);
    await waitFor(() => gm.last.update);
    assert.deepEqual(gm.last.update, { version: '99.1.0', url: 'https://github.com/braeubjoern/Fortyfall/releases/tag/v99.1.0', container: false }, 'the link is not taken from the answer');
    assert.match(own.log(), /Fortyfall 99\.1\.0 is available/);
    await call(gm, 'admin:settings', { updateCheck: false });
    await waitFor(() => !gm.last.update);
    await call(gm, 'admin:settings', { updateCheck: true });
    await waitFor(() => gm.last.update);
    assert.equal(github.requests, 1, 'switching does not ask GitHub again');
  } finally {
    await own.stop();
    github.close();
  }
});

test('update hint: nothing for the same or an older version, broken answers or an error', async () => {
  for (const answer of [{ tag_name: `v${version}` }, { tag_name: 'v0.0.1' }, { tag_name: 'v99.0.0<b>' }, {}, 'no json', 'null', null]) {
    const github = await fakeGithub(() => answer);
    const own = await startServer({ env: { UPDATE_CHECK: '1', UPDATE_URL: github.url } });
    try {
      const s = await own.connect();
      await waitFor(() => github.requests === 1);
      await pause(100);
      const s2 = await own.connect();
      assert.equal(s2.last.update, null, JSON.stringify(answer));
      assert.ok(s.connected, 'the server keeps running');
    } finally {
      await own.stop();
      github.close();
    }
  }
});

test('update hint: UPDATE_CHECK=0 and the stored setting send no request', async () => {
  const github = await fakeGithub(() => ({ tag_name: 'v99.1.0' }));
  const env = { UPDATE_CHECK: '0', UPDATE_URL: github.url };
  let own = await startServer({ env });
  try {
    const gm = await admin(own);
    assert.equal(gm.last.updateFromEnv, true);
    await call(gm, 'admin:settings', { updateCheck: true });
    await call(gm, 'admin:settings', { updateCheck: false });
    await own.stop();
    own = await startServer({ env: { ...env, UPDATE_CHECK: '1' }, dir: own.dir });
    const s = await own.connect();
    await pause(300);
    assert.equal(s.last.settings.updateCheck, false, 'kept over a restart');
    assert.equal(s.last.update, null);
    assert.equal(github.requests, 0);
  } finally {
    await own.stop();
    github.close();
  }
});
