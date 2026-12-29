// The bridge that checks a LanHost in another language (mobile/conformance/bridge.mjs), tried with the
// reference host on Node.js behind the same JSON lines.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { pathToFileURL } = require('url');

const ROOT = path.join(__dirname, '..');
const LANHOST = pathToFileURL(path.join(ROOT, 'mobile', 'dev', 'lanhost.mjs')).href;
const ADAPTER = `
import { createLanHost } from ${JSON.stringify(LANHOST)};
const arg = (n) => process.argv[process.argv.indexOf(n) + 1];
const say = (m) => process.stdout.write(JSON.stringify(m) + '\\n');
const lan = createLanHost();
for (const ev of ['open', 'message', 'close']) lan.on(ev, (d) => say({ ev, ...d }));
let rest = '';
const onLine = async (l) => {
  const m = JSON.parse(l);
  if (m.op === 'stop') { await lan.stop(); process.exit(0); }
  await lan[m.op](m).catch(() => {});
};
process.stdin.setEncoding('utf8').on('data', (c) => { const p = (rest + c).split('\\n'); rest = p.pop(); p.forEach(onLine); });
say({ ev: 'ready', port: (await lan.start({ port: Number(arg('--port')), root: arg('--root') })).port });
`;

function bridge(...cmd) {
  const r = spawnSync(process.execPath, [path.join(ROOT, 'mobile', 'conformance', 'bridge.mjs'), '--', ...cmd], { cwd: ROOT, encoding: 'utf8', timeout: 180000, env: { ...process.env, FORTYFALL_ANSWER_MS: '5000' } });
  return { code: r.status, out: r.stdout + r.stderr };
}

test('the bridge: a good host passes, a program that ends early or talks nonsense fails', { timeout: 300000 }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ff-bridge-test-'));
  try {
    const good = path.join(dir, 'good.mjs');
    fs.writeFileSync(good, ADAPTER);
    const r = bridge(process.execPath, good);
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /all \d+ checks passed/);

    const noisy = path.join(dir, 'noisy.mjs');
    fs.writeFileSync(noisy, ADAPTER.replace('const lan = createLanHost();', "console.log('hello');\nconst lan = createLanHost();"));
    const n = bridge(process.execPath, noisy);
    assert.equal(n.code, 1, n.out);
    assert.match(n.out, /not JSON on stdout: hello/);

    const gone = path.join(dir, 'gone.mjs');
    fs.writeFileSync(gone, 'process.exit(3);');
    const early = bridge(process.execPath, gone);
    assert.equal(early.code, 1, early.out);
    assert.match(early.out, /ended \(3\) before it was ready/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
