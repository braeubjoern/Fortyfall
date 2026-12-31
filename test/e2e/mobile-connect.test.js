// The phone app's start screen and the step that joins a server (mobile/shell/connect.js), in Chromium with the built
// app folder. The native part (the server's page, the scanner, the system settings) is a fake.
'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { launch } = require('../helpers');

const ROOT = path.join(__dirname, '..', '..');
const ROUTES = JSON.parse(fs.readFileSync(path.join(ROOT, 'mobile', 'routes.json'), 'utf8'));
const MIME = {
  html: 'text/html; charset=utf-8', js: 'application/javascript', css: 'text/css', json: 'application/json',
  svg: 'image/svg+xml', woff2: 'font/woff2', png: 'image/png', ico: 'image/x-icon',
};

let chromium;
try {
  ({ chromium } = require('playwright'));
} catch {
  /* not installed: the tests are skipped */
}
const skip = !chromium && 'playwright is not installed (npm install, npx playwright install chromium)';

let browser, dist, srv, url;
before(async () => {
  if (skip) return;
  dist = fs.mkdtempSync(path.join(os.tmpdir(), 'ff-connect-'));
  execFileSync(process.execPath, [path.join(ROOT, 'mobile', 'scripts', 'build.mjs'), dist], { cwd: ROOT, stdio: 'pipe' });
  srv = http.createServer((req, res) => {
    const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const full = path.join(dist, p === '/' ? 'index.html' : ROUTES.app[p] || p.slice(1));
    if (!full.startsWith(dist + path.sep) || !fs.existsSync(full) || !fs.statSync(full).isFile()) {
      res.writeHead(404);
      res.end();
      return;
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(full).slice(1)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    fs.createReadStream(full).pipe(res);
  });
  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
  url = `http://127.0.0.1:${srv.address().port}/`;
  browser = await launch(chromium);
});
after(async () => {
  if (browser) await browser.close();
  if (srv) srv.close();
  if (dist) fs.rmSync(dist, { recursive: true, force: true });
});

// window.fake: answer is what the next open() gives: 'ok', an error code, or 'hold' (until fake.settle(answer)).
// scan is what the scanner gives. closed(reason) is the event of the native part.
const native = (platform) => `
window.fake = {
  answer: 'ok', scan: { cancelled: true }, opened: [], calls: [], running: false,
  closed(reason) { this.running = false; this.listener({ reason }); },
};
window.FortyfallNative = {
  platform: '${platform}',
  storage: {
    read: async () => localStorage.getItem('ff-session'),
    write: async (text) => localStorage.setItem('ff-session', text),
  },
  openSettings() { fake.calls.push('settings'); },
  onBack(fn) { window.__back = fn; },
  lan: null,
  ui: null,
  server: {
    open(o) {
      fake.opened.push(o);
      if (fake.running) return Promise.reject(Object.assign(new Error('busy'), { code: 'BUSY' }));
      fake.running = true;
      const settle = (answer) => new Promise((resolve, reject) => {
        if (answer === 'ok') return resolve({ full: true });
        fake.running = false;
        reject(Object.assign(new Error('x'), { code: answer }));
      });
      if (fake.answer !== 'hold') return settle(fake.answer);
      return new Promise((resolve, reject) => { fake.settle = (answer) => settle(answer).then(resolve, reject); });
    },
    close() {
      fake.calls.push('close');
      if (fake.settle) fake.settle('CANCELLED');
      fake.settle = null;
      fake.running = false;
      return Promise.resolve();
    },
    addListener(name, fn) { if (name === 'closed') fake.listener = fn; },
  },
  statusBar({ hidden }) { fake.bar = hidden; return Promise.resolve(); },
  search: {
    start(o) {
      fake.searches = (fake.searches || 0) + 1;
      fake.ports = o.ports;
      return new Promise((resolve, reject) => {
        fake.searchEnd = (code) => (code ? reject(Object.assign(new Error('x'), { code })) : resolve());
      });
    },
    stop() { fake.calls.push('searchStop'); if (fake.searchEnd) fake.searchEnd(); return Promise.resolve(); },
    addListener(name, fn) { if (name === 'found') fake.found = fn; },
  },
  scan(o) { fake.scanAsked = o; return fake.scan.throws ? Promise.reject(new Error('x')) : Promise.resolve(fake.scan); },
};`;

// Opens the app in a fresh context and runs fn(page).
async function app(fn, { width = 390, height = 844, platform = 'android', locale = 'en-US', servers = [], init = null, browserOnly = false } = {}) {
  const errors = [];
  const ctx = await browser.newContext({ viewport: { width, height }, hasTouch: true, isMobile: true, locale });
  try {
    if (!browserOnly) await ctx.route('**/native.js', (r) => r.fulfill({ contentType: 'application/javascript', body: native(platform) }));
    if (servers.length) {
      await ctx.addInitScript((list) => {
        if (!localStorage.getItem('ff-servers')) localStorage.setItem('ff-servers', JSON.stringify(list));
      }, servers.map((s, i) => ({ url: s, name: new URL(s).host, at: 1767000000000 - i * 86400000 })));
    }
    if (init) await ctx.addInitScript(init);
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errors.push(e.message));
    p.on('console', (m) => { if (m.type() === 'error' && !/status of 404/.test(m.text())) errors.push(m.text()); });
    await p.goto(url);
    await ready(p);
    await fn(p);
  } finally {
    await ctx.close();
  }
  assert.deepEqual(errors, [], 'no script errors or CSP violations');
}

const ready = (p) => p.waitForFunction(() => !document.querySelector('#device').disabled);
const set = (p, o) => p.evaluate((x) => { Object.assign(window.fake, x); }, o);
const opened = (p) => p.evaluate(() => window.fake.opened.map((o) => o.url));
const stored = (p) => p.evaluate(() => JSON.parse(localStorage.getItem('ff-servers') || '[]').map((s) => s.url));
const focus = (p) => p.evaluate(() => document.activeElement.id);
const back = (p) => p.evaluate(() => window.__back());
async function type(p, text) {
  await p.fill('#addr', text);
  await p.press('#addr', 'Enter');
}
// Shows the step and tries the address, which ends with this answer.
async function fail(p, answer, address = '192.168.1.5') {
  if (await p.locator('#join').isVisible()) await p.click('#join');
  await set(p, { answer });
  await type(p, address);
}
const errorText = async (p) => {
  await p.locator('#connError').waitFor();
  return p.locator('#connErrorText').innerText();
};
const inside = (p, ids) => p.evaluate((list) => list.filter((id) => {
  const r = document.getElementById(id).getBoundingClientRect();
  return !(r.width && r.top >= 0 && r.left >= 0 && r.bottom <= innerHeight && r.right <= innerWidth);
}), ids);

test('an address: the server opens with all labels, it is kept, and Leave leads back to the start screen', { skip }, async () => {
  await app(async (p) => {
    await p.click('#join');
    assert.equal(await p.locator('#start').isVisible(), false);
    assert.equal(await focus(p), 'connTitle', 'the keyboard does not open by itself');
    await type(p, '192.168.1.5');
    await p.locator('#start').waitFor();
    const [o] = await p.evaluate(() => window.fake.opened);
    assert.equal(o.url, 'http://192.168.1.5:3000/play');
    assert.deepEqual(o.labels, {
      seat: 'My seat', dashboard: 'Dashboard', settings: 'Settings', leave: 'To the start screen', cancel: 'Cancel',
      leaveQ: 'Leave this server? Your seat stays, and you can join again.', leaveYes: 'Leave', leaveNo: 'Cancel', menu: 'Menu',
    });
    assert.equal(await p.evaluate(() => window.fake.bar), true, 'the status bar is away over the page of a server');
    await p.evaluate(() => window.fake.closed('leave'));
    assert.equal(await p.evaluate(() => window.fake.bar), false);
    assert.equal(await p.locator('#start').isVisible(), true);
    assert.equal(await p.locator('#joinAgain').innerText(), 'Join again: 192.168.1.5:3000');
    await p.click('#joinAgain');
    await p.waitForFunction(() => window.fake.opened.length === 2);
    assert.equal((await opened(p))[1], 'http://192.168.1.5:3000/play');
    assert.equal(await p.evaluate(() => localStorage.getItem('ff-session')), null, 'joining touches no game of this phone');
  });
});

test('the search starts only at a tap, lists each game once, and one tap joins it', { skip }, async () => {
  await app(async (p) => {
    await p.click('#join');
    assert.equal(await p.evaluate(() => window.fake.searches), undefined, 'nothing is searched by itself');
    await p.click('#find');
    assert.equal(await p.locator('#find').innerText(), 'Stop searching');
    assert.equal(await p.evaluate(() => window.fake.ports.join()), '3000,3001,3002,3003,3004,3005,3006,3007,3008,3009');
    await p.evaluate(() => {
      window.fake.found({ url: 'http://192.168.1.5:3000', name: '<b>table</b>.local' });
      window.fake.found({ url: 'http://192.168.1.5:3000/play', name: 'again' });
      window.fake.found({ url: 'http://192.168.1.9:3001', name: null, phone: true });
      window.fake.found({ url: 'http://192.168.1.7:3000', name: null });
      window.fake.found({ url: 'http://example.org' });
      window.fake.found({ url: 'javascript:alert(1)' });
    });
    assert.deepEqual((await p.locator('#foundList button').allInnerTexts()).map((x) => x.replace(/\s*\n\s*/g, ' | ').trim()),
      ['<b>table</b>.local | 192.168.1.5:3000', 'Game on a phone | 192.168.1.9:3001', '192.168.1.7:3000']);
    await p.evaluate(() => window.fake.searchEnd());
    await p.waitForFunction(() => document.querySelector('#findText').textContent === 'Search the network');
    assert.match(await p.locator('#findStatus').innerText(), /Tap a game/);
    if (process.env.SHOTS) await p.screenshot({ path: path.join(process.env.SHOTS, 'find.png') });
    await p.click('#foundList li:nth-child(2) button');
    await p.locator('#start').waitFor();
    assert.deepEqual(await opened(p), ['http://192.168.1.9:3001/play']);
  });
});

test('the search: stopped by the button, by going back and by joining; every failure has its text', { skip }, async () => {
  await app(async (p) => {
    const stops = () => p.evaluate(() => window.fake.calls.filter((c) => c === 'searchStop').length);
    await p.click('#join');
    await p.click('#find');
    await p.click('#find');
    assert.equal(await stops(), 1);
    assert.equal(await p.locator('#findStatus').isVisible(), false);
    await p.click('#find');
    await back(p);
    assert.equal(await stops(), 2);
    await p.evaluate(() => window.fake.found({ url: 'http://192.168.1.5:3000' }));
    await p.click('#join');
    assert.equal(await p.locator('#foundList li').count(), 0, 'a late answer of an ended search is not shown');
    await p.click('#find');
    await type(p, '192.168.1.5');
    await p.locator('#start').waitFor();
    assert.equal(await stops(), 3);
    await p.evaluate(() => window.fake.closed('leave'));
    await p.click('#join');
    for (const [code, says, settings] of [
      ['PERMISSION', /not allowed to use the local network/, true],
      ['NETWORK', /No local network/, false],
      ['OTHER', /did not work/, false],
      ['', /No game found/, false],
    ]) {
      await p.click('#find');
      await p.evaluate((c) => window.fake.searchEnd(c), code);
      await p.locator('#findError').waitFor();
      assert.match(await p.locator('#findErrorText').innerText(), says, code);
      assert.equal(await p.locator('#findSettings').isVisible(), settings, code);
    }
  });
  await app(async (p) => {
    await p.click('#join');
    await p.click('#find');
    await p.evaluate(() => window.fake.searchEnd());
    await p.locator('#findSettings').click();
    assert.match(await p.locator('#findErrorText').innerText(), /system settings/);
    assert.deepEqual(await p.evaluate(() => window.fake.calls), ['settings']);
  }, { platform: 'ios' });
});

test('an address that is not allowed: the reason is at the field, the text stays, nothing is opened', { skip }, async () => {
  await app(async (p) => {
    await p.click('#join');
    for (const [text, says] of [
      ['', /Type an address first/],
      ['javascript:alert(1)', /does not work/],
      ['<img src=x onerror=alert(1)>', /does not work/],
      ['http://life.example.org', /needs https/],
    ]) {
      await p.fill('#addr', text);
      await p.click('#connGo');
      assert.match(await p.locator('#addrError').innerText(), says, text);
      assert.equal(await p.inputValue('#addr'), text);
      assert.equal(await p.getAttribute('#addr', 'aria-invalid'), 'true');
      assert.equal(await focus(p), 'addr');
    }
    assert.deepEqual(await opened(p), []);
    // The native part checks again, and refuses more: this phone itself.
    await fail(p, 'ADDRESS', 'localhost');
    await p.locator('#addrError').waitFor();
    assert.match(await p.locator('#addrError').innerText(), /does not work/);
    assert.equal(await p.inputValue('#addr'), 'localhost');
    assert.deepEqual(await stored(p), []);
  });
});

test('every error says what happened and offers the way on, in both languages', { skip }, async () => {
  const cases = [
    ['UNREACHABLE', /192\.168\.1\.5:3000 does not answer.*same Wi-Fi/s, /192\.168\.1\.5:3000 antwortet nicht.*WLAN/s, false],
    ['CERT', /certificate/, /Zertifikat/, false],
    ['NOT_FORTYFALL', /not Fortyfall/, /etwas anderes als Fortyfall/, false],
    ['PERMISSION', /not allowed to use the local network/, /darf das lokale Netz nicht nutzen/, true],
    ['ARGS', /did not work/, /nicht geklappt/, false],
  ];
  for (const size of [{ locale: 'en-US' }, { locale: 'de-DE' }, { locale: 'de-DE', width: 844, height: 390 }]) {
    const { locale } = size;
    await app(async (p) => {
      for (const [code, en, de, settings] of cases) {
        await fail(p, code);
        assert.match(await errorText(p), locale === 'de-DE' ? de : en);
        assert.equal(await p.locator('#connSettings').isVisible(), settings, code);
        const sizes = await p.locator('#connError .btn:visible').evaluateAll((l) => l.map((b) => `${b.offsetWidth}x${b.offsetHeight} ${b.className}`));
        assert.equal(new Set(sizes).size, 1, `all answers look the same: ${sizes}`);
        await p.click('#connOther');
        assert.equal(await p.inputValue('#addr'), '192.168.1.5');
      }
      await fail(p, 'PERMISSION');
      await p.click('#connSettings');
      assert.deepEqual(await p.evaluate(() => window.fake.calls), ['settings']);
      await set(p, { answer: 'ok' });
      await p.click('#connAgain');
      await p.locator('#joinAgain').waitFor();
      await p.click('#join');
      await fail(p, 'CERT');
      await p.click('#connLeave');
      assert.equal(await p.locator('#start').isVisible(), true);
      assert.equal(await focus(p), 'join');
    }, size);
  }
});

test('iOS: no answer in the own network also names the permission, an address on the internet does not', { skip }, async () => {
  await app(async (p) => {
    await fail(p, 'UNREACHABLE');
    assert.match(await errorText(p), /access to the local network/);
    assert.equal(await p.locator('#connSettings').isVisible(), true);
    await p.click('#connOther');
    await fail(p, 'UNREACHABLE', 'life.example.org');
    assert.doesNotMatch(await errorText(p), /access to the local network/);
    assert.equal(await p.locator('#connSettings').isVisible(), false);
  }, { platform: 'ios' });
});

test('while connecting: the address is named, Cancel stops it, and a late page is closed again', { skip }, async () => {
  await app(async (p) => {
    await fail(p, 'hold');
    await p.locator('#connBusy').waitFor();
    assert.equal(await p.locator('#connBusyText').innerText(), 'Connecting to 192.168.1.5:3000 …');
    assert.equal(await focus(p), 'connCancel');
    await p.click('#connCancel');
    assert.equal(await p.locator('#connForm').isVisible(), true);
    assert.equal(await p.locator('#addrError').isVisible(), false, 'no error for what the player wanted');
    assert.deepEqual(await stored(p), []);

    // The page comes although it was cancelled: it does not stay.
    await p.evaluate(() => { window.FortyfallNative.server.close = async () => { window.fake.calls.push('late'); window.fake.running = false; }; });
    await type(p, '192.168.1.6');
    await p.waitForFunction(() => window.fake.opened.length === 2);
    assert.equal(await back(p), true, 'the back button cancels too');
    // The next one waits until the native part is done with this one.
    await type(p, '192.168.1.7');
    assert.equal(await p.locator('#connBusyText').innerText(), 'Connecting to 192.168.1.7:3000 …');
    await set(p, { answer: 'ok' });
    await p.evaluate(() => window.fake.settle('ok'));
    await p.locator('#start').waitFor();
    assert.deepEqual((await opened(p)).slice(1), ['http://192.168.1.6:3000/play', 'http://192.168.1.7:3000/play']);
    assert.deepEqual(await p.evaluate(() => window.fake.calls), ['close', 'late', 'late']);
    assert.deepEqual(await stored(p), ['http://192.168.1.7:3000/play']);
  });
});

test('a page that was left open makes room for the next one', { skip }, async () => {
  await app(async (p) => {
    await set(p, { running: true });
    await p.click('#join');
    await type(p, 'nas');
    await p.locator('#start').waitFor();
    assert.deepEqual(await opened(p), ['http://nas:3000/play', 'http://nas:3000/play']);
    assert.deepEqual(await p.evaluate(() => window.fake.calls), ['close']);
  });
});

test('a server that ends: crashed says so and can be tried again, also after the app was loaded again', { skip }, async () => {
  await app(async (p) => {
    await p.click('#join');
    await type(p, 'https://life.example.org');
    await p.locator('#start').waitFor();
    await p.evaluate(() => window.fake.closed('crashed'));
    assert.match(await errorText(p), /life\.example\.org was closed by the system/);
    assert.equal(await p.locator('#start').isVisible(), false);
    await p.click('#connAgain');
    await p.locator('#start').waitFor();
    assert.equal((await opened(p)).length, 2);
    await p.reload();
    await ready(p);
    await p.evaluate(() => window.fake.closed('crashed'));
    assert.match(await errorText(p), /life\.example\.org was closed/);
    await p.click('#connLeave');
    assert.equal(await p.locator('#start').isVisible(), true);
  });
});

test('scan: a good code opens at once with its code, which is not kept', { skip }, async () => {
  await app(async (p) => {
    await p.click('#join');
    await set(p, { scan: { text: 'http://192.168.1.5:3000/play?claim=ab12' } });
    await p.click('#scan');
    await p.locator('#start').waitFor();
    const color = await p.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--color-accent-400').trim());
    assert.match(color, /^#[0-9a-f]{6}$/);
    assert.deepEqual(await p.evaluate(() => window.fake.scanAsked), { help: 'Point the camera at the QR code of the game.', cancel: 'Cancel scan', color });
    assert.deepEqual(await opened(p), ['http://192.168.1.5:3000/play?claim=ab12']);
    const all = await p.evaluate(() => localStorage.getItem('ff-servers'));
    assert.deepEqual(await stored(p), ['http://192.168.1.5:3000/play']);
    assert.doesNotMatch(all, /ab12/);
  });
});

test('scan: cancelled, refused camera, failure and wrong codes stay in the form and say what to do', { skip }, async () => {
  await app(async (p) => {
    await p.click('#join');
    await p.click('#scan');
    assert.equal(await p.locator('#scanError').isVisible(), false, 'cancelled is no error');
    for (const [scan, says, settings] of [
      [{ error: 'CAMERA' }, /may not use the camera/, true],
      [{ error: 'SCAN' }, /scan did not work/, false],
      [{ throws: true }, /scan did not work/, false],
      [{ text: 'WIFI:T:WPA;S:Home;P:secret;;' }, /not a Fortyfall address/, false],
      [{ text: 'javascript:alert(1)' }, /not a Fortyfall address/, false],
      [{ text: '' }, /not a Fortyfall address/, false],
      [{ text: 'http://life.example.org/play' }, /needs https/, false],
    ]) {
      await set(p, { scan });
      await p.click('#scan');
      await p.locator('#scanError').waitFor();
      await p.waitForFunction((s) => new RegExp(s).test(document.querySelector('#scanErrorText').textContent), says.source);
      assert.equal(await p.locator('#scanSettings').isVisible(), settings, JSON.stringify(scan));
      assert.equal(await p.locator('#addr').isVisible(), true);
    }
    assert.deepEqual(await opened(p), []);
    // An address the native part refuses, from a code: nothing is said about the field.
    await set(p, { scan: { text: 'http://localhost:3000/play' }, answer: 'ADDRESS' });
    await p.click('#scan');
    await p.waitForFunction(() => window.fake.opened.length === 1 && !document.querySelector('#connForm').hidden);
    assert.match(await p.locator('#scanError').innerText(), /not a Fortyfall address/);
    assert.equal(await p.locator('#addrError').isVisible(), false);
    // Another page of the web: the native part finds no Fortyfall there.
    await set(p, { scan: { text: 'https://shop.example.org/menu?table=4' }, answer: 'NOT_FORTYFALL' });
    await p.click('#scan');
    assert.match(await errorText(p), /shop\.example\.org, but it is not Fortyfall/);
  });
});

test('the last servers: at most three, the newest first, one tap opens, each can be removed', { skip }, async () => {
  const servers = ['http://192.168.1.5:3000/play', 'http://nas:3000/play', 'https://life.example.org/play'];
  await app(async (p) => {
    assert.equal(await p.locator('#joinAgain').innerText(), 'Join again: 192.168.1.5:3000');
    await p.click('#join');
    assert.deepEqual(await p.locator('#recentList .way-title').allInnerTexts(), ['192.168.1.5:3000', 'nas:3000', 'life.example.org']);
    assert.match(await p.locator('#recentList .way-line').first().innerText(), /^Last used .*20\d\d/);
    await p.locator('.recent-open').nth(2).click();
    await p.locator('#start').waitFor();
    assert.deepEqual(await stored(p), [servers[2], servers[0], servers[1]]);
    await p.click('#join');
    await type(p, '10.0.0.9');
    await p.locator('#start').waitFor();
    assert.deepEqual(await stored(p), ['http://10.0.0.9:3000/play', servers[2], servers[0]]);
    await p.click('#join');
    await p.getByRole('button', { name: 'Remove life.example.org' }).click();
    assert.deepEqual(await stored(p), ['http://10.0.0.9:3000/play', servers[0]]);
    await p.locator('.recent-forget').first().click();
    await p.locator('.recent-forget').first().click();
    assert.equal(await p.locator('#recent').isVisible(), false);
    assert.equal(await focus(p), 'connTitle');
    await p.click('#connBack');
    assert.equal(await p.locator('#joinAgain').isVisible(), false);
  }, { servers });
});

test('the last servers: broken or foreign entries of the storage are left out', { skip }, async () => {
  await app(async (p) => {
    assert.equal(await p.locator('#joinAgain').isVisible(), false);
    await p.click('#join');
    assert.equal(await p.locator('#recent').isVisible(), false);
  }, { init: () => localStorage.setItem('ff-servers', '[null,{"url":"javascript:alert(1)"},{"url":"http://example.org/play"},{"url":5}]') });
});

test('the back button: from an error to the form, from the form to the start screen, there the system closes the app', { skip }, async () => {
  await app(async (p) => {
    await fail(p, 'CERT');
    await errorText(p);
    assert.equal(await back(p), true);
    assert.equal(await p.locator('#connForm').isVisible(), true);
    assert.equal(await back(p), true);
    assert.equal(await p.locator('#start').isVisible(), true);
    assert.equal(await focus(p), 'join');
    assert.equal(await back(p), false);
  });
});

test('without a scanner only the address is offered; in the browser joining is not possible and says so', { skip }, async () => {
  await app(async (p) => {
    await p.evaluate(() => { window.FortyfallNative.scan = null; });
    await p.click('#join');
    assert.equal(await p.locator('#scan').isVisible(), false);
    assert.equal(await p.locator('#addr').isVisible(), true);
  });
  await app(async (p) => {
    assert.equal(await p.locator('#join').isDisabled(), true);
    assert.match(await p.locator('#joinLine').innerText(), /Not available in this version/);
    assert.equal(await p.locator('#joinAgain').isVisible(), false, 'nothing to join again with');
    await p.evaluate(() => { window.FortyfallConnect.show(); window.FortyfallConnect.openLast(); });
    assert.equal(await p.locator('#start').isVisible(), true);
  }, { browserOnly: true, servers: ['http://nas:3000/play'] });
});

test('a saved game: Continue is the one gold button, and joining asks nothing and keeps the game', { skip }, async () => {
  await app(async (p) => {
    const gold = () => p.locator('#start .btn.primary:visible').evaluateAll((l) => l.map((b) => b.id));
    assert.deepEqual(await gold(), ['quickGo']);
    await p.click('#quickGo');
    await p.frameLocator('iframe.page-view:not([inert])').locator('#table .g-life').nth(3).waitFor();
    // The page is not looked at here: back asks to leave, and the game is saved.
    await back(p);
    await p.click('#dlgYes');
    await p.locator('#continue').waitFor();
    assert.equal(await focus(p), 'continue');
    assert.deepEqual(await gold(), ['continue']);
    for (const [width, height, ids] of [
      [360, 640, ['continue', 'quickGo']],
      [390, 844, ['continue', 'quickGo']],
      [844, 390, ['continue']],
    ]) {
      await p.setViewportSize({ width, height });
      assert.deepEqual(await inside(p, ids), [], `on the screen at ${width}x${height}`);
      assert.equal(await p.evaluate(() => document.querySelector('#start').scrollWidth > innerWidth), false);
      const hidden = await p.evaluate(() => ['quickGo', 'device', 'lan', 'join'].filter((id) => {
        const el = document.getElementById(id);
        el.scrollIntoView({ block: 'end' });
        // under the tabs: the bar at the bottom, or at the left edge in a short landscape (then the start screen keeps clear of it)
        const r = el.getBoundingClientRect(); const b = document.getElementById('tabs').getBoundingClientRect();
        return r.bottom > b.top + 1 && r.top < b.bottom - 1 && r.right > b.left + 1 && r.left < b.right - 1;
      }));
      assert.deepEqual(hidden, [], `under the tabs after scrolling at ${width}x${height}`);
      await p.evaluate(() => document.querySelector('#start').scrollTo(0, 0));
    }
    const saved = await p.evaluate(() => localStorage.getItem('ff-session'));
    await p.click('#join');
    assert.equal(await p.locator('#dialog').count(), 0, 'no question');
    await type(p, 'nas');
    await p.locator('#start').waitFor();
    assert.equal(await p.locator('#continue').isVisible(), true);
    assert.equal(await p.evaluate(() => localStorage.getItem('ff-session')), saved);
  }, { locale: 'de-DE', servers: ['https://fortyfall.spieleabend.example.org/play'] });
});

test('the keyboard: the field and its button stay visible, also when it only covers the page', { skip }, async () => {
  const three = ['http://192.168.1.5:3000/play', 'http://nas:3000/play', 'https://life.example.org/play'];
  // The page gets smaller, as on Android.
  for (const [width, height, left] of [[390, 844, 480], [360, 640, 320], [844, 390, 190]]) {
    await app(async (p) => {
      await p.click('#join');
      await p.click('#addr');
      await p.setViewportSize({ width, height: left });
      await p.waitForTimeout(100);
      assert.deepEqual(await inside(p, ['addr', 'connGo']), [], `${width}x${left}`);
      assert.ok(await p.evaluate(() => document.querySelector('#addr').offsetWidth) > 220, `room to type, ${width}x${left}`);
      await p.click('#connGo');
      await p.locator('#addrError').waitFor();
      assert.deepEqual(await inside(p, ['addr', 'connGo']), [], `with an error, ${width}x${left}`);
    }, { width, height, servers: three });
  }
  // The keyboard lies over the page and only the visual viewport knows, as on iOS.
  await app(async (p) => {
    await p.click('#join');
    await p.click('#addr');
    await p.evaluate(() => { window.vv.height = 320; window.vv.dispatchEvent(new Event('resize')); });
    const bottom = () => p.evaluate(() => document.querySelector('#connGo').getBoundingClientRect().bottom);
    assert.ok(await bottom() <= 320, `the button ends at ${await bottom()}`);
    await p.evaluate(() => { window.vv.height = 640; window.vv.dispatchEvent(new Event('resize')); });
    assert.equal(await p.evaluate(() => document.querySelector('#connect').style.height), '');
  }, {
    width: 360,
    height: 640,
    platform: 'ios',
    init: () => {
      window.vv = Object.assign(new EventTarget(), { height: 640, offsetTop: 0, scale: 1 });
      Object.defineProperty(window, 'visualViewport', { value: window.vv });
    },
  });
});

test('every view fits its width, and every button is large enough to touch', { skip }, async () => {
  const long = 'https://fortyfall.a-very-long-name-for-a-server-at-home.example.org/play';
  for (const [width, height, locale] of [[320, 568, 'de-DE'], [320, 568, 'en-US'], [360, 640, 'de-DE'], [390, 844, 'en-US'], [740, 360, 'de-DE'], [844, 390, 'de-DE'], [820, 1180, 'de-DE'], [1024, 768, 'en-US']]) {
    await app(async (p) => {
      const check = async (what) => {
        const bad = await p.evaluate(() => {
          const s = document.querySelector('.start:not([hidden])');
          const small = [...s.querySelectorAll('button, summary, select, input'), ...document.querySelectorAll('#tabs button')].filter((b) => b.getClientRects().length)
            .filter((b) => {
              // An (i) button is small on purpose: its touch area is the ::before that reaches out past it.
              const pb = getComputedStyle(b, '::before');
              const reach = (side) => -(parseFloat(pb[side]) || 0);
              const info = b.classList.contains('info-btn');
              const rect = b.getBoundingClientRect();
              const w = (info ? rect.width : b.offsetWidth) + (info ? reach('left') + reach('right') : 0);
              const h = (info ? rect.height : b.offsetHeight) + (info ? reach('top') + reach('bottom') : 0);
              return (info ? h < 43.5 || w < 43.5 : h < 44 || w < 44) || (!info && b.scrollWidth > b.clientWidth + 1);
            }).map((b) => b.id || b.className);
          return [...(s.scrollWidth > s.clientWidth ? ['scrolls sideways'] : []), ...small];
        });
        assert.deepEqual(bad, [], `${what} at ${width}x${height}`);
      };
      await check('start');
      await p.click('#join');
      await set(p, { scan: { error: 'CAMERA' } });
      await p.click('#scan');
      await p.locator('#scanSettings').waitFor();
      await check('form');
      await fail(p, 'UNREACHABLE', long);
      await errorText(p);
      await check('error');
    }, { width, height, locale, platform: 'ios', servers: [long] });
  }
});
