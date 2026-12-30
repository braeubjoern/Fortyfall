// Browser tests of the console's tabs Rules and System: layout, and what the phone app leaves out.
// That every setting is sent and shown is tested in console.test.js.
'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, admin, call, joinPlayers, waitFor, PIN, launch } = require('../helpers');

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
const tab = (p, name) => p.click('#tab-' + name);

test('console settings: short enough for a phone, a list in the middle of a wide screen', { skip }, () => run(async ({ srv, on, open }) => {
  await joinPlayers(srv, 2);
  await call(on, 'admin:settings', { language: 'de', mdnsName: '', sharedLife: true });
  const p = await login(await open());
  for (const theme of ['woodcut', 'fantasy', 'collective']) {
    await call(on, 'admin:settings', { theme });
    await p.waitForSelector(`html[data-theme="${theme}"]`);
    for (const [width, height] of [[390, 844], [360, 640], [844, 390], [820, 1180], [1440, 900], [1920, 1080]]) {
      await p.setViewportSize({ width, height });
      for (const [name, id] of [['rules', '#tabRules'], ['system', '#tabSystem']]) {
        await tab(p, name);
        const m = await p.$eval(id, (e) => {
          const inner = e.querySelector('.con-inner').getBoundingClientRect(), r = e.getBoundingClientRect();
          const small = [...e.querySelectorAll('select, input:not([type=checkbox]), .btn, summary, .con-switch label')].filter((x) => x.checkVisibility() && x.getBoundingClientRect().height < 44).length;
          return { long: e.scrollHeight / e.clientHeight, left: inner.left - r.left, right: r.right - inner.right, small, wide: inner.width };
        });
        const at = `${theme} ${name} ${width}x${height}`;
        const most = (height < 400 ? 4 : height < 700 ? 3.5 : 3) * (name === 'rules' ? 1.35 : 1); // the ruleset has more switches
        assert.ok(m.long <= most, `${at}: ${m.long} screens long`);
        assert.equal(m.small, 0, `${at}: controls under 44 px`);
        assert.ok(Math.abs(m.left - m.right) < 18, `${at}: in the middle, ${m.left} and ${m.right}`);
        if (width >= 1440 && name === 'rules') assert.ok(m.left > 150, `${at}: text and switch are not a screen apart`);
      }
      const size = await p.$$eval('#resetAllBtn, #logoutBtn', (l) => l.map((e) => [e.offsetWidth, e.offsetHeight]));
      assert.deepEqual(size[0], size[1], 'reset and log out are equal');
    }
  }
}));

test('console settings: the phone app shows no parts of the server', { skip }, () => run(async ({ open }) => {
  const p = await login(await open());
  await tab(p, 'system');
  const seen = () => p.$$eval('#setQuick, #setMdnsOn, #setOwnUrl, #setUpdate, #logView, #logoutBtn, #pinEnvHint', (l) => l.filter((e) => e.checkVisibility()).length);
  assert.equal(await seen(), 7);
  await p.evaluate(() => document.body.classList.add('in-app'));
  assert.equal(await seen(), 0);
  for (const id of ['#setLanguage', '#setTheme', '#setAnim', '#resetAllBtn', '#conVersion']) assert.equal(await p.isVisible(id), true, id);
}));

test('console settings: a typed value is not lost while something else changes, the log opens', { skip }, () => run(async ({ on, open }) => {
  const p = await login(await open());
  await tab(p, 'rules');
  await p.focus('#setLife');
  await p.fill('#setLife', '27');
  await call(on, 'admin:settings', { cmdAffectsLife: false });
  await p.waitForFunction(() => !document.querySelector('#setCmdLife').checked);
  assert.equal(await p.inputValue('#setLife'), '27');
  await p.press('#setLife', 'Enter');
  await p.waitForTimeout(100);
  assert.equal(on.last.settings.startingLife, 27);
  await tab(p, 'system');
  await p.click('#logView summary');
  await p.waitForFunction(() => document.querySelector('#logText').textContent.length > 0);
  assert.equal(await p.textContent('#logRefresh'), 'Refresh');
}));

test('about: the page has the look the link came with, and saves nothing', { skip }, () => run(async ({ srv, open }) => {
  const p = await open({}, '/about?from=/play&look=underwater');
  await p.waitForSelector('#groups table, #groups h3');
  assert.equal(await p.getAttribute('html', 'data-theme'), 'underwater');
  assert.equal(await p.evaluate(() => localStorage.getItem('vl-theme')), null, 'nothing saved');
}));

test('rules: goal, life buttons, a part off, own modes survive a reload', { skip }, () => run(async ({ on, open }) => {
  const p = await login(await open());
  await tab(p, 'rules');
  await p.fill('#setGoal', '20'); await p.press('#setGoal', 'Enter');
  await p.fill('#setStep1', '2'); await p.fill('#setStep2', ''); await p.press('#setStep2', 'Enter');
  await p.uncheck('[data-part=poison]');
  await p.waitForFunction(() => window.VL && document.querySelector('[data-part=poison]') && !document.querySelector('[data-part=poison]').checked);
  await waitFor(() => on.last.settings.parts.poison === false && on.last.settings.goal === 20);
  assert.deepEqual(on.last.settings.steps, [2, null]);
  assert.equal(await p.isVisible('#modeUpdate'), false);
  // a changed rule makes the format custom: the line under the mode says which mode it came from
  assert.equal(on.last.settings.format, 'custom');
  assert.match(await p.textContent('#modeChanged'), /^(Changed from|Geändert gegenüber) .+\.$/);
  await p.fill('#modeName', 'My rules'); await p.click('#modeSave');
  await p.waitForSelector('#modeDelete:not(.hidden)');
  assert.ok(on.last.formats.some((f) => f.own && f.name === 'My rules' && f.goal === 20));
  await p.reload(); await p.waitForSelector('#adminView:not(.hidden)'); await tab(p, 'rules');
  await p.waitForSelector('#modeDelete:not(.hidden)');
  assert.equal(await p.inputValue('#setGoal'), '20');
  assert.equal(await p.isChecked('[data-part=poison]'), false);
  await p.fill('#setGoal', '15'); await p.press('#setGoal', 'Enter');
  await p.click('#modeUpdate');
  await waitFor(() => on.last.formats.find((f) => f.own).goal === 15);
  await p.click('#modeDelete');
  await p.click('.vl-dialog [data-answer=yes]');
  await p.waitForSelector('#modeDelete.hidden', { state: 'attached' });
  assert.equal(on.last.formats.some((f) => f.own), false);
}));

test('rules: "Save own mode" jumps to the name, the saved line stays until the next typing', { skip }, () => run(async ({ open }) => {
  const p = await login(await open());
  await tab(p, 'rules');
  await p.click('#modeToName');
  assert.equal(await p.evaluate(() => document.activeElement.id), 'modeName');
  await p.fill('#modeName', 'Blitz');
  await p.click('#modeSave');
  await p.waitForFunction(() => document.querySelector('#modeSaved').textContent !== '');
  assert.equal(await p.textContent('#modeSaved'), 'Mode “Blitz” saved.');
  assert.equal(await p.inputValue('#modeName'), '');
  await p.type('#modeName', 'x');
  await p.waitForFunction(() => document.querySelector('#modeSaved').textContent === '');
}));
