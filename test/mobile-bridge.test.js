// The bridge that checks a LanHost in another language (mobile/conformance/bridge.mjs). The builds of the apps run it
// with the real hosts, here only its answer to a program that ends.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
function bridge(...cmd) {
  const r = spawnSync(process.execPath, [path.join(ROOT, 'mobile', 'conformance', 'bridge.mjs'), '--', ...cmd], { cwd: ROOT, encoding: 'utf8', timeout: 20000, env: { ...process.env, FORTYFALL_ANSWER_MS: '5000' } });
  return { code: r.status, out: r.stdout + r.stderr };
}

test('the bridge: a program that ends early fails', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ff-bridge-test-'));
  try {
    const gone = path.join(dir, 'gone.mjs');
    fs.writeFileSync(gone, 'process.exit(3);');
    const early = bridge(process.execPath, gone);
    assert.equal(early.code, 1, early.out);
    assert.match(early.out, /ended \(3\) before it was ready/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
