// Shared by the browser tests (Playwright, Chromium) of the built app folder, served the way routes.json says.
// Needs the browser once: npx playwright install chromium
'use strict';

const { before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { launch } = require('../helpers');

const ROOT = path.join(__dirname, '..', '..');
const ROUTES = JSON.parse(fs.readFileSync(path.join(ROOT, 'mobile', 'routes.json'), 'utf8'));

let chromium, devices;
try {
  ({ chromium, devices } = require('playwright'));
} catch {
  /* not installed: the tests are skipped */
}
const skip = !chromium && 'playwright is not installed (npm install, npx playwright install chromium)';

let browser, dist, errors, contexts;
const app = {}; // { url } of the built app
before(async () => {
  if (skip) return;
  dist = fs.mkdtempSync(path.join(os.tmpdir(), 'ff-e2e-'));
  execFileSync(process.execPath, [path.join(ROOT, 'mobile', 'scripts', 'build.mjs'), dist], { cwd: ROOT, stdio: 'pipe' });
  Object.assign(app, await serveApp(dist));
  browser = await launch(chromium);
});
after(async () => {
  if (browser) await browser.close();
  if (app.close) app.close();
  if (dist) fs.rmSync(dist, { recursive: true, force: true });
});

const MIME = {
  html: 'text/html; charset=utf-8', js: 'application/javascript', css: 'text/css', json: 'application/json',
  svg: 'image/svg+xml', woff2: 'font/woff2', png: 'image/png', ico: 'image/x-icon', webmanifest: 'application/manifest+json',
  mp4: 'video/mp4', txt: 'text/plain; charset=utf-8',
};

// The app's root as the phone serves it: routes.json for the pages, files for the rest.
function serveApp(dir) {
  const srv = http.createServer((req, res) => {
    const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const file = p === '/' ? 'index.html' : ROUTES.app[p] || p.slice(1);
    const full = path.join(dir, file);
    if (file.includes('..') || !full.startsWith(dir + path.sep) || !fs.existsSync(full) || !fs.statSync(full).isFile()) {
      res.writeHead(404);
      res.end();
      return;
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(full).slice(1)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    fs.createReadStream(full).pipe(res);
  });
  return new Promise((resolve) => srv.listen(0, '127.0.0.1', () => {
    const url = `http://127.0.0.1:${srv.address().port}`;
    resolve({ url, close: () => srv.close() });
  }));
}

// Every test: fresh contexts, the errors of the pages, the server stopped at the end.
async function run(fn) {
  errors = [];
  contexts = [];
  try {
    await fn();
  } finally {
    for (const c of contexts) await c.close();
  }
  assert.deepEqual(errors, [], 'no script errors or CSP violations in the pages');
}

// A phone page of the app. A fresh context has empty storage, so each test starts from nothing saved.
async function phone(name, { viewport = { width: 390, height: 844 }, native = null, init = null, locale = 'en-US', draw } = {}) {
  const ctx = await browser.newContext({ viewport, hasTouch: true, isMobile: true, locale, draw });
  contexts.push(ctx);
  if (native) {
    await ctx.route('**/native.js', (route) => route.fulfill({ contentType: 'application/javascript', body: native }));
  }
  if (init) await ctx.addInitScript(init);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
  p.on('console', (m) => { if (m.type() === 'error' && !/status of 404/.test(m.text())) errors.push(`${name}: ${m.text()}`); });
  return p;
}

// The shell's frame: the page that is shown (the page of the table can stay alive, hidden, beside another one).
const frame = (p) => p.frameLocator('iframe.page-view:not([inert])');

// This page is shown, and nothing else.
const at = (p, route) => p.waitForFunction((r) => {
  const l = document.querySelector('iframe.page-view:not([inert])').contentWindow.location;
  return l.pathname + l.search === r;
}, route);

// Opens the circle of the table bar in the frame, if the page shown has one that is still closed.
// On the shared table every action of the bar sits in it and is only visible while it is open.
async function openCircle(p) {
  const c = frame(p).locator('.radial-centre:visible');
  if (await c.count() && await c.first().getAttribute('aria-expanded') === 'false') await c.first().click({ timeout: 2000 }).catch(() => {}); // a state change may take the button away: the caller tries again
}

// The menu button of the page that is shown. A page without one gets it here, the way the pages add it themselves.
// On the shared table the button sits in the circle, so the circle is opened first. A state that arrives
// just after opening (the phase changes) closes it again, so opening is repeated until the button shows.
async function menuButton(p) {
  const b = frame(p).locator('[data-app-menu]:visible').first();
  const until = Date.now() + 8000;
  for (;;) {
    await openCircle(p);
    if (await b.waitFor({ timeout: 300 }).then(() => true, () => false)) return b;
    if (Date.now() >= until) break;
  }
  // No button of the page showed up either: put the menu button here, as the pages do themselves.
  await p.waitForFunction(() => {
    const w = document.querySelector('iframe.page-view:not([inert])').contentWindow;
    return w.location.href !== 'about:blank' && w.document.readyState === 'complete' && w.VL;
  });
  await frame(p).locator('body').evaluate((body) => {
    const host = body.appendChild(body.ownerDocument.createElement('div'));
    Object.assign(host.style, { position: 'fixed', inset: '0 0 auto auto', width: '60px', height: '60px', zIndex: 999 }); // over the seat's bar
    body.ownerDocument.defaultView.VL.appMenu(host, { place: 'corner' });
  });
  return b;
}

// Opens the app's menu of the page shown. On the shared table the button sits in the circle, and a
// state can close the circle again between showing the item and clicking it, so the whole way to the
// open menu is repeated until #menu shows or the time is over.
async function openMenu(p) {
  const until = Date.now() + 8000;
  for (;;) {
    await openCircle(p);
    await frame(p).locator('[data-app-menu]:visible').first().click({ timeout: 500 }).catch(() => {});
    if (await p.locator('#menu').waitFor({ state: 'visible', timeout: 300 }).then(() => true, () => false)) return;
    if (Date.now() >= until) break;
  }
  await p.locator('#menu').waitFor({ state: 'visible', timeout: 500 });
}

// Chooses an entry of the app's menu: table or players, dashboard, settings, leave.
async function go(p, id) {
  await openMenu(p);
  await p.click(`#menu [data-id="${id}"]`);
}

async function open(p) {
  await p.goto(app.url + '/');
  await p.waitForFunction(() => !document.querySelector('#device').disabled);
}

// The fake of the lan mode: the calls the shell makes and the answers it gets, set by the test.
const FAKE_LAN = `
window.FortyfallNative = {
  storage: {
    read: async () => localStorage.getItem('ff-session'),
    write: async (text) => localStorage.setItem('ff-session', text),
  },
  openSettings() { window.FortyfallNative.lan.calls.push(['openSettings']); },
  onBack(fn) { window.__back = fn; },
  lan: {
    calls: [], busy: [], permission: false, network: false, sent: [], listeners: {},
    start(o) {
      this.calls.push(['start', o.port, o.root]);
      if (this.permission) return Promise.reject(Object.assign(new Error('denied'), { code: 'PERMISSION' }));
      if (this.network) return Promise.reject(Object.assign(new Error('no network'), { code: 'NETWORK' }));
      if (this.busy.includes(o.port)) return Promise.reject(Object.assign(new Error('busy'), { code: 'PORT' }));
      const info = { port: o.port, addresses: ['192.168.1.5'] };
      // hold: the start is answered when the test calls release().
      if (!this.hold) { this.running = true; return Promise.resolve(info); }
      return new Promise((resolve) => { this.release = () => { this.running = true; resolve(info); }; });
    },
    stop() { this.calls.push(['stop']); this.running = false; return Promise.resolve(); },
    send(o) { this.sent.push(o); return Promise.resolve(); },
    close(o) { this.calls.push(['close', o.id]); return Promise.resolve(); },
    keepAwake(o) { this.calls.push(['keepAwake', o.on]); return Promise.resolve(); },
    addListener(name, fn) { this.listeners[name] = fn; },
  },
};`;

// What a phone shows once the game runs: the table of all seats on this device, or one seat's own screen.
const IN_GAME = '#table:visible, #gameScreen:visible';

// Players join on this device, the console starts the game, and the phone shows the table.
// The frame shows this page and has loaded it: before that its styles and the shell's hold on its links are missing.
const loaded = (p, path) => p.waitForFunction((at) => {
  const w = document.querySelector('iframe.page-view:not([inert])').contentWindow;
  return w.location.pathname === at && w.document.readyState === 'complete';
}, path);

async function playGame(p, names) {
  await p.click('#device');
  const f = frame(p);
  for (let i = 0; i < names.length; i++) {
    if (i > 0) await f.locator('.seat-add:visible').click();
    await f.locator('#nameInput').fill(names[i]);
    await f.locator('#joinBtn').click();
  }
  await go(p, 'settings');
  const c = frame(p);
  await c.locator('#adminView').waitFor({ state: 'visible' });
  await c.locator('#adminActions button.primary').first().click();
  await go(p, 'table');
  // More than one seat: the players confirm the order on their phones first, if the game asks.
  const g = frame(p);
  for (let i = 0; i < 10 && !(await g.locator(IN_GAME).first().isVisible()); i++) {
    // The button can go away before the click: then the next round looks again.
    if (await g.locator('#confirmYes').isVisible()) await g.locator('#confirmYes').click({ timeout: 1000 }).catch(() => {});
    else await g.locator(IN_GAME).first().waitFor({ state: 'visible', timeout: 1000 }).catch(() => {});
  }
  await g.locator(IN_GAME).first().waitFor({ state: 'visible' });
}

// The life of the first seat, on the table or on its own screen.
// Before the page is loaded, the placeholder of play.html would be read.
const lifeOf = async (p) => {
  await loaded(p, '/play');
  return Number((await frame(p).locator('#gameScreen:visible #gLife, #table .g-life').first().textContent()).trim());
};

// +1 on the first seat.
async function lifePlus(p) {
  await frame(p).locator('#gameScreen:visible [data-d="1"], #table [data-d="1"]').first().click();
}

// Leaves the game through the menu.
async function leave(p) {
  await go(p, 'leave');
  await p.locator('#dlgYes').click();
  await p.locator('#continue').waitFor({ state: 'visible' });
}

// A phone that hosts other phones: the lan of the fake is started and the join address is shown.
async function lanGame(p) {
  await open(p);
  await p.click('#lan');
  await frame(p).locator('#consoleJoinUrl').filter({ hasText: ':3000/play' }).waitFor();
}

// The fake lan tells the shell about another phone, and about the end of the lan.
const remote = (p, id) => p.evaluate((i) => window.FortyfallNative.lan.listeners.open({ id: i }), id);

const stopped = (p, reason) => p.evaluate((r) => window.FortyfallNative.lan.listeners.stopped({ reason: r, message: '' }), reason);

const starts = (p) => p.evaluate(() => window.FortyfallNative.lan.calls.filter((c) => c[0] === 'start').map((c) => c[1]));

// The page visible or hidden, as the system tells it: the shell looks at document.visibilityState.
async function visible(p, on) {
  await p.evaluate((v) => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (v ? 'visible' : 'hidden') });
    document.dispatchEvent(new Event('visibilitychange'));
  }, on);
}

const held = (p) => p.waitForFunction(() => !!window.FortyfallNative.lan.release);

// The shell of the dev run: the game host and the lan of this computer, in a browser window.
async function devShell(dev) {
  const ctx = await browser.newContext({ viewport: { width: 1300, height: 900 } });
  contexts.push(ctx);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(`shell: ${e.message}`));
  p.on('console', (m) => { if (m.type() === 'error' && !/status of 404/.test(m.text())) errors.push(`shell: ${m.text()}`); });
  await p.goto(dev.shellUrl);
  await p.waitForFunction(() => !document.querySelector('#device').disabled);
  return p;
}

// A phone of the network: another browser (iPhone 13) that loads the page over the address of the lan.
async function netPhone(name) {
  const ctx = await browser.newContext({ ...devices['iPhone 13'] });
  contexts.push(ctx);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
  p.on('console', (m) => { if (m.type() === 'error' && !/status of 404/.test(m.text())) errors.push(`${name}: ${m.text()}`); });
  return p;
}

module.exports = {
  app, skip, ROOT, run, phone, frame, at, menuButton, openCircle, openMenu, go, open, FAKE_LAN, IN_GAME, loaded,
  playGame, lifeOf, lifePlus, leave, lanGame, remote, stopped, starts, visible, held, devShell, netPhone,
};
