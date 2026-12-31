// Builds the phone app's files into <out> (default mobile/www):
//   the app root: the shell (index.html), the pages of public/ (index.html becomes dashboard.html,
//   public/extras/ included), the host bundle (host.js), the card download worker (cards-worker.js,
//   for the host of this phone only), socket.io/, css/ and fonts/;
//   lan/: the pages other phones may load (routes.json, "lan"), with what they need, and nothing else.
//   node mobile/scripts/build.mjs [out dir]
//   node mobile/scripts/build.mjs --native capacitor [out dir]: the Android app's native part (native.capacitor.js
//   as native.js) and routes.json in the app root; the RouteProcessor of the app reads routes.json from the assets.
//   old-webview.html is also copied there: Capacitor's error page, which it shows when the WebView is too old.
// The output is the same for the same sources, so the build can be repeated and checked.
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { build as esbuild } from 'esbuild';

const { SHOWN_VERSION } = createRequire(import.meta.url)('../../server/config.js');

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const mobile = join(root, 'mobile');
const args = process.argv.slice(2);
const flagAt = args.indexOf('--native');
const native = flagAt >= 0 ? args[flagAt + 1] : 'browser';
if (!['browser', 'capacitor'].includes(native)) throw new Error(`--native takes capacitor, not ${native}`);
const positional = flagAt >= 0 ? args.filter((_, i) => i !== flagAt && i !== flagAt + 1) : args;
const out = resolve(positional[0] || join(mobile, 'www'));
const MARK = '.fortyfall-www';
const routes = JSON.parse(readFileSync(join(mobile, 'routes.json'), 'utf8'));
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));

// Files of public/ that the app root does not get: the service worker and manifest belong to the lan pages.
const NOT_IN_ROOT = ['index.html', 'sw.js', 'manifest.webmanifest'];
// Other phones load only these kinds of files by script (the pages' own references are followed too).
const SCRIPT_FILES = /(['"`])(\/[\w./-]+\.(?:js|css|json|txt|mp4|png|svg|webp|jpg|woff2|webmanifest))\1/g;
// The links lan/ leaves out on purpose (see test/mobile-build.test.js).
const LAN_EXCLUDED = ['/admin', '/'];

function prepareOut() {
  if (existsSync(out) && readdirSync(out).length && !existsSync(join(out, MARK))) {
    throw new Error(`${out} is not empty and is not a phone app build: refusing to empty it`);
  }
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
}

function copy(from, to) {
  mkdirSync(dirname(to), { recursive: true });
  cpSync(from, to);
}

function copyPublic() {
  const pub = join(root, 'public');
  cpSync(pub, out, {
    recursive: true,
    filter: (src) => {
      const rel = relative(pub, src);
      const parts = rel.split(sep);
      return !(parts.length === 1 && NOT_IN_ROOT.includes(rel));
    },
  });
  copy(join(pub, 'index.html'), join(out, 'dashboard.html'));
}

function buildCss() {
  mkdirSync(join(out, 'css'), { recursive: true });
  execFileSync(join(root, 'node_modules', '.bin', 'tailwindcss'), [
    '-i', join(mobile, 'shell', 'shell.css'), '-o', join(out, 'css', 'shell.css'), '--minify',
  ], { cwd: root, stdio: 'inherit' });
}

// Fonts: only the files the built css refers to, under the same URLs (/fonts/...).
function copyFonts() {
  const fontUrl = /url\(\s*["']?\/fonts\/([^"')]+)/g;
  const cssFiles = walk(join(out, 'css')).filter((f) => f.endsWith('.css'));
  for (const css of cssFiles) {
    for (const m of readFileSync(css, 'utf8').matchAll(fontUrl)) {
      const from = join(root, 'node_modules', '@fontsource', m[1]);
      if (!existsSync(from)) throw new Error(`${relative(out, css)} uses /fonts/${m[1]}, which is not installed`);
      copy(from, join(out, 'fonts', m[1]));
    }
  }
}

function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    return e.isDirectory() ? walk(p) : [p];
  });
}

async function buildHost() {
  const modes = readdirSync(join(root, 'gamemodes'))
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((f) => [f, readFileSync(join(root, 'gamemodes', f), 'utf8')]);
  await esbuild({
    entryPoints: [join(mobile, 'host', 'main.js')],
    bundle: true,
    format: 'iife',
    platform: 'browser',
    target: 'es2022',
    minify: true,
    sourcemap: false,
    legalComments: 'none',
    logLevel: 'warning',
    outfile: join(out, 'host.js'),
    define: {
      __FF_VERSION__: JSON.stringify(pkg.version),
      __FF_SHOWN_VERSION__: JSON.stringify(SHOWN_VERSION),
      __FF_MODES__: JSON.stringify(modes),
    },
  });
}

// The card download worker of the host (mobile/host/cards/worker.js), started by the host of this
// phone as /cards-worker.js. It stays in the app root only: other phones never start a download.
async function buildWorker() {
  await esbuild({
    entryPoints: [join(mobile, 'host', 'cards', 'worker.js')],
    bundle: true,
    format: 'iife',
    platform: 'browser',
    target: 'es2022',
    minify: true,
    sourcemap: false,
    legalComments: 'none',
    logLevel: 'warning',
    outfile: join(out, 'cards-worker.js'),
  });
}

// The served path ('/x/y.css') of a reference in file (a path below out), or null for external ones.
function servedOf(file, ref) {
  if (/^(data:|https?:|\/\/|mailto:|javascript:|#)/.test(ref) || ref === '') return null;
  const clean = ref.split(/[?#]/)[0];
  if (clean.startsWith('/')) return clean;
  return '/' + join(dirname(file), clean).split(sep).join('/');
}

// The lan/ folder: the pages of routes.lan with every file they load, found in html, css and the
// script literals. Only these files leave the phone's own app.
function buildLan() {
  const lan = join(out, 'lan');
  mkdirSync(lan, { recursive: true });
  const queue = [...Object.values(routes.lan), 'manifest.webmanifest', 'sw.js', 'socket.io/socket.io.js'];
  const seen = new Set();
  while (queue.length) {
    const file = queue.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    // The service worker and the manifest are not in the app root, only in lan/.
    const from = NOT_IN_ROOT.includes(file) ? join(root, 'public', file) : join(out, file);
    if (!existsSync(from) || !statSync(from).isFile()) throw new Error(`lan/ needs ${file}, which is not in the build`);
    copy(from, join(lan, file));
    const text = readFileSync(from, 'utf8');
    const refs = [];
    if (/\.(html|css)$/.test(file)) {
      const re = file.endsWith('.html') ? /\b(?:src|href)\s*=\s*["']([^"']+)["']/g : /url\(\s*["']?([^"')]+?)["']?\s*\)/g;
      for (const m of text.matchAll(re)) refs.push(m[1]);
    } else if (file.endsWith('.webmanifest')) {
      const m = JSON.parse(text);
      refs.push(m.start_url, ...(m.icons || []).map((i) => i.src));
    }
    if (file.endsWith('.js') || file.endsWith('.html')) {
      for (const m of text.matchAll(SCRIPT_FILES)) refs.push(m[2]);
    }
    for (const ref of refs) {
      const p = servedOf(file, ref);
      if (!p) continue;
      const target = p.split(/[?#]/)[0];
      if (LAN_EXCLUDED.includes(target)) continue;
      // The download worker belongs to the host of this phone (see buildWorker), never to lan/.
      if (target === '/cards-worker.js') continue;
      const route = routes.lan[p.split('?')[0]];
      queue.push(route || p.slice(1));
    }
  }
  return [...seen].sort();
}

prepareOut();
writeFileSync(join(out, MARK), 'Built by mobile/scripts/build.mjs. Only this folder is emptied by the build.\n');
copyPublic();
for (const f of ['index.html', 'shell.js', 'address.js', 'menu.js', 'connect.js']) copy(join(mobile, 'shell', f), join(out, f));
copy(join(mobile, 'shell', native === 'capacitor' ? 'native.capacitor.js' : 'native.js'), join(out, 'native.js'));
if (native === 'capacitor') {
  copy(join(mobile, 'routes.json'), join(out, 'routes.json'));
  // Shown by Capacitor instead of the app when the WebView is older than capacitor.config.json says (server.errorPath).
  copy(join(mobile, 'shell', 'old-webview.html'), join(out, 'old-webview.html'));
}
buildCss();
copy(join(mobile, 'client', 'socket.io.js'), join(out, 'socket.io', 'socket.io.js'));
copyFonts();
await buildHost();
await buildWorker();
const lanFiles = buildLan();
console.log(`Phone app built in ${out} (${lanFiles.length} files in lan/)`);
