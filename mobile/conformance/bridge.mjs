// Runs the conformance suite against a LanHost in another language, without a phone: the program serves
// the network part and speaks JSON lines on stdin and stdout, and the real game host answers behind it.
//   node mobile/conformance/bridge.mjs -- <program> [args...]
// The program gets --port 0 --root <lan folder> added to its arguments and writes one JSON object per line:
//   {"ev":"ready","port":n} once, then {"ev":"open","id"}, {"ev":"message","id","text"}, {"ev":"close","id"}
// and reads {"op":"send","id","text"}, {"op":"close","id"} and {"op":"stop"} (it ends after that, exit code 0).
// Anything else it wants to say goes to stderr. Exit code: that of the suite, or 1 if the program misbehaves.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..', '..');
const { createHub } = require('../host/hub.js');
const { createHostApp } = require('../host/app.js');

const cmd = process.argv.slice(process.argv.indexOf('--') + 1);
if (!process.argv.includes('--') || !cmd.length) {
  console.error('usage: node mobile/conformance/bridge.mjs -- <program> [args...]');
  process.exit(2);
}

const www = fs.mkdtempSync(path.join(os.tmpdir(), 'ff-bridge-'));
process.on('exit', () => fs.rmSync(www, { recursive: true, force: true }));
execFileSync(process.execPath, [path.join(ROOT, 'mobile', 'scripts', 'build.mjs'), www], { cwd: ROOT, stdio: ['ignore', 'ignore', 'inherit'] });

const child = spawn(cmd[0], [...cmd.slice(1), '--port', '0', '--root', path.join(www, 'lan')], { stdio: ['pipe', 'pipe', 'inherit'] });
const tell = (m) => child.stdin.write(JSON.stringify(m) + '\n');
child.stdin.on('error', () => {});
const ended = new Promise((resolve) => child.on('close', (code, signal) => resolve(signal || code)));
child.on('error', (e) => { console.error(e.message); process.exit(1); });

const hub = createHub({
  send: (id, text) => tell({ op: 'send', id, text }),
  close: (id) => tell({ op: 'close', id }),
});
const modes = fs.readdirSync(path.join(ROOT, 'gamemodes')).filter((f) => f.endsWith('.json')).sort()
  .map((f) => ({ file: f, read: () => fs.readFileSync(path.join(ROOT, 'gamemodes', f), 'utf8') }));
let saved = null;
const app = createHostApp({
  hub,
  storage: { read: async () => saved, write: async (text) => { saved = text; } },
  version: 'conformance',
  modes,
  joinUrl: () => '',
  qrSvg: async () => '',
});
await app.start();

// One JSON text per line. Not node:readline: it also ends a line at U+2028, which JSON allows inside a text.
function lines(stream, fn) {
  let rest = '';
  stream.setEncoding('utf8').on('data', (chunk) => {
    const parts = (rest + chunk).split('\n');
    rest = parts.pop();
    parts.forEach(fn);
  });
}

let bad = '';
const port = await new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error('the program did not say {"ev":"ready","port":n} in 60 s')), 60000);
  ended.then((code) => reject(new Error(`the program ended (${code}) before it was ready`)));
  lines(child.stdout, (line) => {
    let m;
    try { m = JSON.parse(line); } catch { bad ||= `not JSON on stdout: ${line.slice(0, 120)}`; return; }
    if (m.ev === 'ready') { clearTimeout(timer); resolve(m.port); }
    else if (m.ev === 'open') hub.open(m.id, { local: false });
    else if (m.ev === 'message') hub.message(m.id, m.text);
    else if (m.ev === 'close') hub.closed(m.id);
    else bad ||= `unknown event: ${line.slice(0, 120)}`;
  });
}).catch((e) => { console.error(e.message); child.kill(); process.exit(1); });

const suite = spawn(process.execPath, [path.join(HERE, 'run.mjs'), '--url', `http://127.0.0.1:${port}`], { stdio: 'inherit' });
const result = await new Promise((resolve) => suite.on('close', resolve));
tell({ op: 'stop' });
const code = await Promise.race([ended, new Promise((resolve) => setTimeout(() => resolve('still running'), 10000).unref())]);
if (code !== 0) bad ||= `after "stop" the program should end with 0: ${code}`;
if (bad) console.error(`FAILED the program: ${bad}`);
child.kill();
process.exit(result || (bad ? 1 : 0));
