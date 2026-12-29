// Shared by the browser tests (Playwright, Chromium) of console, dashboard and phones of a real server.
// Needs the browser once: npx playwright install chromium
'use strict';

const { before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, PIN } = require('../helpers');

let chromium, devices;
try {
  ({ chromium, devices } = require('playwright'));
} catch {
  /* not installed: the tests are skipped */
}
const skip = !chromium && 'playwright is not installed (npm install, npx playwright install chromium)';

let browser, errors, contexts;
const srv = {}; // the server of the running test, filled by run()
before(async () => {
  if (skip) return;
  browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
});
after(async () => { if (browser) await browser.close(); });

// Every test gets its own server and browser contexts, so the order of the tests doesn't matter.
// run(fn): setup, fn, then close the pages before the server stops, and check for page errors.
async function run(fn, options) {
  Object.assign(srv, await startServer(options));
  errors = [];
  contexts = [];
  try {
    await fn();
  } finally {
    for (const c of contexts) await c.close();
    await srv.stop();
  }
  assert.deepEqual(errors, [], 'no script errors or CSP violations in the pages');
}

async function page(name, options = {}) {
  const ctx = await browser.newContext(options);
  contexts.push(ctx);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
  p.on('console', (m) => { if (m.type() === 'error' && !/status of 404/.test(m.text())) errors.push(`${name}: ${m.text()}`); });
  return p;
}

const phone = (name) => page(name, { ...devices['iPhone 13'] });

async function console_() {
  const p = await page('console', { viewport: { width: 1300, height: 900 } });
  await p.goto(srv.url + '/admin');
  await p.fill('#pinInput', PIN);
  await p.press('#pinInput', 'Enter');
  await p.waitForSelector('#adminView:not(.hidden)');
  return p;
}

async function join(p, name) {
  await p.goto(srv.url + '/play');
  await p.waitForSelector('#joinScreen:not(.hidden)');
  await p.fill('#nameInput', name);
  await p.click('.swatch:not(.taken) >> nth=0');
  await p.click('#joinBtn');
  await p.waitForSelector('#waitScreen:not(.hidden)');
}

// Opens a tab of the console: game, players, seats, rules or system.
const tab = (gm, name) => gm.click('#tab-' + name);

const start = async (gm) => { await tab(gm, 'game'); await gm.click('[data-act="0"]'); };

// Page position and size of elements from the layout (offset*), so transforms such as the
// :active scale of a pressed button do not count as movement.
const layoutBoxes = (p, selectors) => p.evaluate((qs) => qs.map((q) => {
  let e = document.querySelector(q);
  const box = { w: e.offsetWidth, h: e.offsetHeight, x: 0, y: 0 };
  for (; e; e = e.offsetParent) { box.x += e.offsetLeft; box.y += e.offsetTop; }
  return box;
}), selectors);

module.exports = { srv, skip, devices, run, page, phone, console_, join, tab, start, layoutBoxes };
