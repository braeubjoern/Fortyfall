// The phone app's build (mobile/scripts/build.mjs): the app root, the folder other phones may load (lan/),
// and the rules the two must keep. The build runs in a temp folder; nothing of the repository changes.
'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
const BUILD = path.join(ROOT, 'mobile', 'scripts', 'build.mjs');
const ROUTES = JSON.parse(fs.readFileSync(path.join(ROOT, 'mobile', 'routes.json'), 'utf8'));

// Files other phones must never get: the app's shell, its own code and the card download worker
// (the host of the hosting phone starts downloads; other phones only read over the socket).
// The dashboard (/dash) is the console's HTML file, so its scripts (console*.js, display.js) are
// in lan/ too; /admin itself is not served.
const FORBIDDEN_IN_LAN = ['index.html', 'host.js', 'cards-worker.js', 'shell.js', 'native.js', 'menu.js', 'connect.js', 'address.js'];
// Links that lan/ does not serve on purpose: /admin is the game master (PIN), / is the app's start screen.
const LAN_EXCLUDED = ['/admin', '/'];
// play.html links its manifest, which the app root does not have (the manifest is for the lan/ pages only).
// The link is a harmless 404 inside the shell's frame, where the page is not installable anyway.
const APP_EXCLUDED = ['/manifest.webmanifest'];

let out;
let second;
function build(dir) {
  execFileSync(process.execPath, [BUILD, dir], { cwd: ROOT, stdio: 'pipe' });
}

// Every file of a tree as { relative path: sha256 }.
function tree(dir) {
  const files = {};
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else files[path.relative(dir, p).split(path.sep).join('/')] = crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
    }
  };
  walk(dir);
  return files;
}

// The references of a file: src, href and css url(). Data and external links are not checked.
function refsOf(file, text) {
  const refs = [];
  if (file.endsWith('.html')) {
    for (const m of text.matchAll(/\b(?:src|href)\s*=\s*["']([^"']+)["']/g)) refs.push(m[1]);
  } else if (file.endsWith('.css')) {
    for (const m of text.matchAll(/url\(\s*["']?([^"')]+?)["']?\s*\)/g)) refs.push(m[1]);
  }
  return refs.filter((r) => !/^(data:|https?:|\/\/|mailto:|javascript:|#)/.test(r) && r !== '');
}

// Resolves a reference of a file in dir to a path of the served root ('/x/y') without query and hash.
function served(file, ref) {
  const clean = ref.split(/[?#]/)[0];
  if (clean.startsWith('/')) return clean;
  return '/' + path.posix.normalize(path.posix.join(path.posix.dirname(file), clean));
}

// A route counts when its table has it; '/' is the root's index.html.
function resolves(dir, file, ref, routes) {
  const target = served(file, ref);
  if (routes[target]) return true;
  if (target === '/') return fs.existsSync(path.join(dir, 'index.html'));
  return fs.existsSync(path.join(dir, target)) && fs.statSync(path.join(dir, target)).isFile();
}

function pagesAndStyles(dir) {
  return Object.keys(tree(dir)).filter((f) => /\.(html|css)$/.test(f));
}

// Two builds of the same sources: the second one checks that the output is the same.
before(() => {
  out = fs.mkdtempSync(path.join(os.tmpdir(), 'ff-build-'));
  second = fs.mkdtempSync(path.join(os.tmpdir(), 'ff-build2-'));
  build(out);
  build(second);
});
after(() => {
  if (out) fs.rmSync(out, { recursive: true, force: true });
  if (second) fs.rmSync(second, { recursive: true, force: true });
});

test('routes.json: an app table and a lan table, each path points to a page of public/', () => {
  assert.deepEqual(Object.keys(ROUTES).sort(), ['app', 'lan']);
  for (const table of [ROUTES.app, ROUTES.lan]) {
    for (const [route, file] of Object.entries(table)) {
      assert.match(route, /^\//);
      // dashboard.html is public/index.html under another name (see scripts/build.mjs)
      const source = file === 'dashboard.html' ? 'index.html' : file;
      assert.ok(fs.existsSync(path.join(ROOT, 'public', source)), `${route} -> ${file}`);
    }
  }
  assert.equal(ROUTES.app['/play'], 'play.html');
  assert.equal(ROUTES.app['/admin'], 'dashboard.html');
  assert.equal(ROUTES.lan['/admin'], undefined, 'other phones get no console route');
});

test('the network parts of Android and iOS serve the lan pages of routes.json', () => {
  const kotlin = fs.readFileSync(path.join(ROOT, 'mobile', 'lanserver-android', 'cli', 'src', 'main', 'kotlin', 'io', 'github', 'braeubjoern', 'fortyfall', 'lan', 'cli', 'Main.kt'), 'utf8');
  const swift = fs.readFileSync(path.join(ROOT, 'mobile', 'lanserver-ios', 'Sources', 'LanServer', 'LanServer.swift'), 'utf8');
  const kotlinLine = kotlin.split('\n').find((l) => l.includes('val ROUTES = mapOf('));
  const swiftLine = swift.split('\n').find((l) => l.includes('static let defaultRoutes = ['));
  const kotlinRoutes = Object.fromEntries([...kotlinLine.matchAll(/"([^"]+)" to "([^"]+)"/g)].map((m) => [m[1], m[2]]));
  const swiftRoutes = Object.fromEntries([...swiftLine.matchAll(/"([^"]+)": "([^"]+)"/g)].map((m) => [m[1], m[2]]));
  assert.deepEqual(kotlinRoutes, ROUTES.lan);
  assert.deepEqual(swiftRoutes, ROUTES.lan);
});

test('app root: the shell is index.html, the dashboard is dashboard.html, no service worker or manifest', () => {
  const files = tree(out);
  for (const f of ['index.html', 'shell.js', 'menu.js', 'connect.js', 'address.js', 'native.js', 'host.js', 'cards-worker.js', 'css/shell.css', 'dashboard.html', 'play.html', 'about.html', 'socket.io/socket.io.js']) {
    assert.ok(files[f], `${f} is in the app root`);
  }
  // The card extras are in the app (the pages read through source.js there, too).
  for (const f of ['extras/source.js', 'extras/texts.js', 'extras/cards.js', 'extras/cards.css', 'extras/cast.js', 'extras/cast.css', 'extras/planes.js', 'extras/planes.css']) {
    assert.ok(files[f], `${f} is in the app root`);
  }
  assert.equal(fs.readFileSync(path.join(out, 'extras/source.js'), 'utf8'), fs.readFileSync(path.join(ROOT, 'public/extras/source.js'), 'utf8'));
  assert.ok(!files['sw.js'] && !files['manifest.webmanifest'], 'sw.js and the manifest are not for the app root');
  const shell = fs.readFileSync(path.join(out, 'index.html'), 'utf8');
  assert.match(shell, /shell\.js/);
  assert.equal(fs.readFileSync(path.join(out, 'dashboard.html'), 'utf8'), fs.readFileSync(path.join(ROOT, 'public', 'index.html'), 'utf8'));
});

test('host.js: the game host is bundled for the browser, without a source map, with the version and the modes', () => {
  const host = fs.readFileSync(path.join(out, 'host.js'), 'utf8');
  assert.match(host, /FortyfallApp/);
  assert.ok(!/sourceMappingURL/.test(host), 'no source map');
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.ok(host.includes(pkg.version), 'version from package.json');
  // The file names are in the bundle as JSON strings (the names themselves are escaped by esbuild).
  for (const f of fs.readdirSync(path.join(ROOT, 'gamemodes')).filter((x) => x.endsWith('.json'))) {
    assert.ok(host.includes(JSON.stringify(f)), `game mode ${f} is built in`);
  }
  assert.ok(!/require\(\s*['"]fs['"]\s*\)|require\(\s*['"]express['"]\s*\)|require\(\s*['"]socket\.io['"]\s*\)/.test(host), 'no Node module in the host');
});

test('cards-worker.js: the download worker is built for the app root only, never for lan/', () => {
  const worker = path.join(out, 'cards-worker.js');
  assert.ok(fs.existsSync(worker), 'cards-worker.js is in the app root');
  const code = fs.readFileSync(worker, 'utf8');
  assert.ok(code.length > 1000, 'the worker is bundled, not empty');
  assert.match(code, /message/, 'the worker listens for its messages');
  execFileSync(process.execPath, ['--check', worker]);
  assert.ok(!fs.existsSync(path.join(out, 'lan', 'cards-worker.js')), 'other phones get no worker');
});

test('lan/: the card extras are there for the other phones, source.js first', () => {
  const lan = path.join(out, 'lan');
  for (const f of ['extras/source.js', 'extras/texts.js', 'extras/cards.js', 'extras/cards.css', 'extras/cast.js', 'extras/cast.css', 'extras/planes.js', 'extras/planes.css', 'extras/keywords-1.js']) {
    assert.ok(fs.existsSync(path.join(lan, f)), `${f} is in lan/`);
  }
  assert.equal(fs.readFileSync(path.join(lan, 'extras/source.js'), 'utf8'), fs.readFileSync(path.join(ROOT, 'public/extras/source.js'), 'utf8'));
  // No page for other phones names a download address of the card sources;
  // the only outside addresses in lan/ are the tapped source links of i18n.js.
  for (const f of Object.keys(tree(lan))) {
    if (!/\.(js|html|css)$/.test(f)) continue;
    const text = fs.readFileSync(path.join(lan, f), 'utf8');
    assert.doesNotMatch(text, /api\.scryfall\.com|data\.scryfall\.io|cards\.scryfall\.io|mtgjson\.com\/api/, `${f} names a card source address`);
  }
});

test('every src, href and css url() of the root pages and styles resolves to a file or a route of routes.json', () => {
  const broken = [];
  for (const file of pagesAndStyles(out)) {
    for (const ref of refsOf(file, fs.readFileSync(path.join(out, file), 'utf8'))) {
      if (APP_EXCLUDED.includes(served(file, ref))) continue;
      if (!resolves(out, file, ref, ROUTES.app)) broken.push(`${file}: ${ref}`);
    }
  }
  assert.deepEqual(broken, []);
});

test('lan/: every reference resolves to a file or to a route of the lan table; excluded links are listed', () => {
  const lan = path.join(out, 'lan');
  assert.ok(fs.existsSync(lan), 'lan/ exists');
  const broken = [];
  const excluded = new Set();
  for (const file of pagesAndStyles(lan)) {
    for (const ref of refsOf(file, fs.readFileSync(path.join(lan, file), 'utf8'))) {
      const target = served(file, ref);
      if (LAN_EXCLUDED.includes(target)) {
        excluded.add(target);
        continue;
      }
      if (!resolves(lan, file, ref, ROUTES.lan)) broken.push(`${file}: ${ref}`);
    }
  }
  // play.html links to the console (/admin): the phone shows it, but other phones have no console here.
  assert.deepEqual([...excluded].sort(), ['/admin'], 'only the console link is excluded');
  assert.deepEqual(broken, []);
});

test('lan/: none of the app files, and only the dashboard\'s own scripts mention the admin login', () => {
  const lan = path.join(out, 'lan');
  const files = tree(lan);
  for (const f of FORBIDDEN_IN_LAN) assert.ok(!files[f], `${f} is not in lan/`);
  // The dashboard loads these scripts; hostAdmin() refuses admin:auth from other phones (see test/mobile-host.test.js).
  const dashScripts = refsOf('dashboard.html', fs.readFileSync(path.join(lan, 'dashboard.html'), 'utf8'))
    .map((r) => served('dashboard.html', r).slice(1));
  for (const f of Object.keys(files)) {
    if (dashScripts.includes(f)) continue;
    const text = fs.readFileSync(path.join(lan, f));
    assert.ok(!text.includes('admin:auth'), `${f} has no admin login`);
  }
});

test('lan/: /dash is the dashboard, an HTML page of the same file as the console', () => {
  assert.equal(ROUTES.lan['/dash'], 'dashboard.html');
  assert.equal(fs.readFileSync(path.join(out, 'lan', 'dashboard.html'), 'utf8'), fs.readFileSync(path.join(ROOT, 'public', 'index.html'), 'utf8'));
});

test('lan/: has what the pages load by script and the client, manifest and service worker', () => {
  const files = tree(path.join(out, 'lan'));
  for (const f of ['play.html', 'about.html', 'socket.io/socket.io.js', 'manifest.webmanifest', 'sw.js', 'licenses.json', 'licenses.txt', 'keep-awake.mp4', 'img/icon-192.png']) {
    assert.ok(files[f], `${f} is in lan/`);
  }
});

test('the fonts: only the files the built css uses, under the same URLs', () => {
  const css = pagesAndStyles(path.join(out, 'css')).map((f) => fs.readFileSync(path.join(out, 'css', f), 'utf8')).join('\n');
  const used = [...css.matchAll(/url\(\s*["']?\/fonts\/([^"')]+)/g)].map((m) => m[1]);
  const files = tree(path.join(out, 'fonts'));
  assert.ok(used.length > 0);
  for (const u of used) assert.ok(files[u], `fonts/${u} exists`);
  assert.equal(Object.keys(files).length, new Set(used).size, 'no font that the css does not use');
});

test('the pictures of the avatars are in the app root and in lan/', () => {
  for (const dir of [out, path.join(out, 'lan')]) {
    for (const f of ['avatar-styles.js', ...fs.readdirSync(path.join(ROOT, 'public', 'avatars')).map((x) => `avatars/${x}`)]) {
      assert.equal(fs.readFileSync(path.join(dir, f), 'utf8'), fs.readFileSync(path.join(ROOT, 'public', f), 'utf8'), f);
    }
  }
});

test('two builds give identical trees', () => {
  assert.deepEqual(tree(second), tree(out));
});

test('a foreign non-empty folder is refused and left as it is', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ff-foreign-'));
  try {
    fs.writeFileSync(path.join(dir, 'keep.txt'), 'mine');
    const r = spawnSync(process.execPath, [BUILD, dir], { cwd: ROOT, stdio: 'pipe' });
    assert.notEqual(r.status, 0);
    assert.deepEqual(fs.readdirSync(dir), ['keep.txt']);
    assert.equal(fs.readFileSync(path.join(dir, 'keep.txt'), 'utf8'), 'mine');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('an earlier build folder is replaced, and an empty folder is used', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ff-again-'));
  try {
    build(dir);
    fs.writeFileSync(path.join(dir, 'stale.txt'), 'old');
    build(dir);
    assert.ok(!fs.existsSync(path.join(dir, 'stale.txt')));
    assert.deepEqual(tree(dir), tree(out));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
