// Browser tests of the console's tab Seats: by keyboard alone, by touch, and what fits.
'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, admin, call, joinPlayers, waitFor, PIN, launch } = require('../helpers');
const { tab } = require('./browser-kit');

let chromium;
try { ({ chromium } = require('playwright')); } catch { /* not installed: the tests are skipped */ }
const skip = !chromium && 'playwright is not installed (npm install, npx playwright install chromium)';

let browser;
before(async () => { if (!skip) browser = await launch(chromium); });
after(async () => { if (browser) await browser.close(); });

// fn({ srv, on, open }): on = a second console as a socket, open(options) = a page with /admin.
async function run(fn) {
  const srv = await startServer();
  const errors = [];
  const contexts = [];
  const open = async (options = {}, path = '/admin') => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, ...options });
    contexts.push(ctx);
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errors.push(e.message));
    p.on('console', (m) => { if (m.type() === 'error' && !/status of 404|ERR_CONNECTION_REFUSED/.test(m.text())) errors.push(m.text()); });
    await p.goto(srv.url + path);
    return p;
  };
  try {
    await fn({ srv, on: await admin(srv), open });
  } finally {
    for (const c of contexts) await c.close();
    await srv.stop();
  }
  assert.deepEqual(errors, [], 'no script errors or CSP violations');
}
async function login(p) {
  await p.fill('#pinInput', PIN);
  await p.press('#pinInput', 'Enter');
  await p.waitForSelector('#adminView:not(.hidden)');
  return p;
}
// The server drops more than 20 messages per second of one page, a script is quicker than a hand.
const pace = () => new Promise((r) => setTimeout(r, 60));
const seatOf = (on, pid) => on.last.table.seats.findIndex((x) => x.pid === pid);
const focusedSeat = (p) => p.evaluate(() => document.activeElement.dataset.seat);

test('console seats: seat, swap, remove and move with the keyboard only', { skip }, () => run(async ({ srv, on, open }) => {
  const [a, b] = await joinPlayers(srv, 3);
  const p = await login(await open());
  await tab(p, 'seats');
  // To seat 0 with Enter
  await p.focus(`[data-free="${a.id}"]`);
  await p.keyboard.press('Enter');
  await p.waitForFunction((id) => document.querySelector(`[data-free="${id}"]`).getAttribute('aria-pressed') === 'true', a.id);
  assert.match(await p.textContent('#tblHint'), /P1 picked/);
  await p.focus('[data-seat="0"]');
  await p.keyboard.press('Enter');
  await waitFor(() => seatOf(on, a.id) === 0);
  await pace();
  // To seat 1 with Space
  await p.focus(`[data-free="${b.id}"]`);
  await p.keyboard.press('Space');
  await p.focus('[data-seat="1"]');
  await p.keyboard.press('Space');
  await waitFor(() => seatOf(on, b.id) === 1);
  await p.waitForFunction(() => document.querySelector('[data-seat="1"]').getAttribute('aria-label').endsWith('P2'));
  // Swap: pick one, then the other. The focus stays on the seat.
  await p.keyboard.press('Enter');
  await p.waitForSelector('[data-seat="1"][aria-pressed="true"]');
  await p.focus('[data-seat="0"]');
  await p.keyboard.press('Enter');
  await waitFor(() => seatOf(on, a.id) === 1 && seatOf(on, b.id) === 0);
  assert.equal(await focusedSeat(p), '0');
  await p.waitForFunction(() => document.querySelector('[data-seat="0"]').getAttribute('aria-label').endsWith('P2'));
  // Escape drops the pick, also on the button that goes away with it.
  await p.keyboard.press('Enter');
  await p.waitForSelector('#tblUnseat');
  await p.focus('#tblUnseat');
  await p.keyboard.press('Escape');
  assert.equal(await p.locator('.seat[aria-pressed="true"], #tblUnseat').count(), 0);
  assert.equal(await focusedSeat(p), '0');
  // From the seat again
  await p.keyboard.press('Enter');
  await p.focus('#tblUnseat');
  await p.keyboard.press('Enter');
  await waitFor(() => seatOf(on, b.id) === -1);
  assert.equal(await focusedSeat(p), '0');
  // Moving: 2 % a key, one message after the last one, and the panel does not scroll.
  assert.equal(await p.getAttribute('[data-seat="1"]', 'aria-describedby'), 'seatKeys');
  await p.focus('[data-seat="1"]');
  const was = { ...on.last.table.seats[1] };
  let states = 0;
  on.on('state', () => { states++; });
  const top = await p.$eval('#tabSeats', (e) => e.scrollTop);
  const place = () => p.$eval('[data-seat="1"]', (e) => e.getBoundingClientRect().y);
  const y0 = await place();
  for (const key of ['ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowLeft']) await p.keyboard.press(key);
  assert.ok(await place() > y0 + 5, 'shown at once'); // along its side of the table
  assert.equal(on.last.table.seats[1].y, was.y, 'not sent yet');
  await waitFor(() => on.last.table.seats[1].y !== was.y);
  const now = on.last.table.seats[1];
  assert.ok(Math.abs(now.x - (was.x - 0.02)) < 0.002 && Math.abs(now.y - (was.y + 0.06)) < 0.002, JSON.stringify([was, now]));
  assert.equal(states, 1);
  assert.equal(await p.$eval('#tabSeats', (e) => e.scrollTop), top);
  assert.equal(await focusedSeat(p), '1');
  assert.equal(await p.locator('.seat[aria-pressed="true"]').count(), 0, 'moving does not pick');
}));

test('console seats: dragging with a finger moves the seat, not the page', { skip }, () => run(async ({ srv, on, open }) => {
  await joinPlayers(srv, 4);
  await call(on, 'admin:table', { action: 'autofill' });
  const p = await login(await open({ viewport: { width: 390, height: 500 }, hasTouch: true, isMobile: true }));
  await tab(p, 'seats');
  await p.waitForSelector('.seat.taken');
  const r = await p.locator('[data-seat="0"]').boundingBox();
  const touch = await p.context().newCDPSession(p);
  const at = (type, x, y) => touch.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  const [x, y] = [r.x + r.width / 2, r.y + r.height / 2];
  const was = { ...on.last.table.seats[0] };
  await at('touchStart', x, y);
  for (let i = 1; i <= 6; i++) await at('touchMove', x + i * 8, y + i * 10);
  await at('touchEnd');
  await waitFor(() => on.last.table.seats[0].y > was.y + 0.05);
  assert.equal(await p.$eval('#tabSeats', (e) => e.scrollTop), 0);
  assert.equal(await p.locator('.seat[aria-pressed="true"]').count(), 0);
  // Beside the seats the page scrolls as usual.
  assert.equal(await p.$eval('.tbl', (e) => getComputedStyle(e).touchAction), 'auto');
}));

test('console seats: a free player is dragged onto a seat with the finger, beside a seat nothing happens', { skip }, () => run(async ({ srv, on, open }) => {
  const [a, b] = await joinPlayers(srv, 2);
  const p = await login(await open({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }));
  await tab(p, 'seats');
  await p.waitForSelector(`[data-free="${a.id}"]`);
  const touch = await p.context().newCDPSession(p);
  const at = (type, x, y) => touch.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  const center = async (sel) => { const r = await p.locator(sel).boundingBox(); return [r.x + r.width / 2, r.y + r.height / 2]; };
  const [cx, cy] = await center(`[data-free="${a.id}"]`);
  const [sx, sy] = await center('[data-seat="0"]');
  await at('touchStart', cx, cy);
  for (let i = 1; i <= 8; i++) await at('touchMove', cx + (sx - cx) * i / 8, cy + (sy - cy) * i / 8);
  await p.waitForSelector('.seat.drop');
  assert.equal(await p.$eval('.seat.drop', (e) => e.dataset.seat), '0');
  await at('touchEnd');
  await waitFor(() => seatOf(on, a.id) === 0);
  assert.equal(await p.locator('#tabSeats .seat.drop, #tabSeats .free-chip.dragging, #tabSeats [aria-pressed="true"]').count(), 0);
  const [bx, by] = await center(`[data-free="${b.id}"]`);
  await at('touchStart', bx, by);
  await at('touchMove', bx, by - 15);
  await at('touchEnd');
  await pace();
  assert.equal(seatOf(on, b.id), -1);
  const chipB = p.locator(`[data-free="${b.id}"]`);
  assert.ok(await chipB.isVisible());
  assert.equal(await chipB.evaluate((e) => e.style.transform), '');
}));

test('console seats: seats are big enough and do not cover each other, the first control fits below the table', { skip }, () => run(async ({ srv, on, open }) => {
  await joinPlayers(srv, 8);
  const p = await login(await open());
  await tab(p, 'seats');
  for (const [width, height] of [[390, 844], [360, 640], [844, 390], [820, 1180], [1024, 700], [1440, 900], [1920, 1080]]) {
    await p.setViewportSize({ width, height });
    for (const shape of ['round', 'rect', 'square']) {
      await call(on, 'admin:table', { shape });
      await p.waitForSelector(`.tbl.shape-${shape}`);
      const m = await p.evaluate(() => {
        const r = [...document.querySelectorAll('.seat')].map((e) => e.getBoundingClientRect());
        const t = document.querySelector('.tbl').getBoundingClientRect();
        const hits = [];
        r.forEach((a, i) => r.forEach((b, j) => {
          const w = Math.min(a.right, b.right) - Math.max(a.left, b.left), h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
          if (i < j && w > 1 && h > 1) hits.push(`${i + 1}/${j + 1} ${Math.round(w)}x${Math.round(h)}`);
        }));
        const first = document.querySelector('#tblFree button').getBoundingClientRect();
        return { small: r.filter((x) => x.width < 44 || x.height < 44).length, out: r.filter((x) => x.left < t.left || x.right > t.right || x.top < t.top || x.bottom > t.bottom).length, hits,
          first: first.bottom <= document.querySelector('#tabSeats').getBoundingClientRect().bottom };
      });
      assert.deepEqual([m.small, m.out, m.hits], [0, 0, []], `${shape} ${width}x${height}`);
      assert.ok(m.first, `${shape} ${width}x${height}: the free players show without scrolling`);
    }
  }
}));

test('console seats: with shared life the team is named on the seat and in the free list', { skip }, () => run(async ({ srv, on, open }) => {
  const [a, b, c] = await joinPlayers(srv, 3);
  await call(on, 'admin:team', { id: a.id, team: 1 });
  await call(on, 'admin:team', { id: b.id, team: 1 });
  await call(on, 'admin:settings', { sharedLife: true });
  const p = await login(await open());
  await tab(p, 'seats');
  await p.waitForSelector(`[data-free="${a.id}"] small`);
  assert.equal(await p.textContent(`[data-free="${a.id}"] small`), 'Team 1');
  assert.equal(await p.$(`[data-free="${c.id}"] small`), null, 'no team, no mark');
  await p.focus(`[data-free="${a.id}"]`);
  await p.keyboard.press('Enter');
  await p.focus('[data-seat="0"]');
  await p.keyboard.press('Enter');
  await waitFor(() => seatOf(on, a.id) === 0);
  await p.waitForSelector('[data-seat="0"] .seat-team');
  assert.equal(await p.textContent('[data-seat="0"] .seat-team'), 'Team 1');
}));

test('console seats: "free" is readable in both looks', { skip }, () => run(async ({ srv, on, open }) => {
  await joinPlayers(srv, 2);
  const p = await login(await open());
  await tab(p, 'seats');
  for (const theme of ['woodcut', 'fantasy', 'collective']) {
    await call(on, 'admin:settings', { theme });
    await p.waitForSelector(`html[data-theme="${theme}"]`);
    await p.waitForTimeout(300);
    const ratio = await p.$eval('.seat.empty', (e) => {
      const c = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
      const rgb = (color) => { c.fillStyle = color; c.fillRect(0, 0, 1, 1); return [...c.getImageData(0, 0, 1, 1).data].slice(0, 3); };
      const lum = (v) => v.map((x) => x / 255).map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)).reduce((s, x, i) => s + x * [0.2126, 0.7152, 0.0722][i], 0);
      const css = getComputedStyle(document.documentElement);
      const [text, back] = [lum(rgb(getComputedStyle(e).color)), lum(rgb(css.getPropertyValue('--color-surface-800')))];
      return (Math.max(text, back) + 0.05) / (Math.min(text, back) + 0.05);
    });
    assert.ok(ratio >= 4.5, `${theme}: ${ratio}`);
  }
}));

test('console seats: the seats stand beside the table, not on it', { skip }, () => run(async ({ srv, on, open }) => {
  await joinPlayers(srv, 6);
  const p = await login(await open());
  await tab(p, 'seats');
  for (const viewport of [{ width: 390, height: 844 }, { width: 1300, height: 800 }]) {
    await p.setViewportSize(viewport);
    for (const shape of ['square', 'round', 'rect']) {
      await call(on, 'admin:table', { shape });
      await call(on, 'admin:table', { action: 'autofill' });
      await p.waitForSelector(`.tbl.shape-${shape}`);
      await p.waitForFunction(() => document.querySelectorAll('.seat.taken').length === 6);
      // Boxes of the seats at the sides against the box of the table; at a round one the corners are free.
      const onIt = await p.evaluate(() => {
        const top = document.querySelector('.tbl-top').getBoundingClientRect();
        return [...document.querySelectorAll('.tbl .seat')].map((e) => e.getBoundingClientRect())
          .filter((r) => r.right > top.left + 1 && r.left < top.right - 1 && r.bottom > top.top + 1 && r.top < top.bottom - 1).length;
      });
      assert.equal(onIt, 0, `${shape} at ${viewport.width} px`);
    }
  }
}));
