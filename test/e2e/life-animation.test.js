// F010: the life number flashes/moves on a life change (.g-life.down/.up) — with the setting
// "Animations" off and with prefers-reduced-motion it must not move (own phone in all four looks, and
// the seats of the shared table), while it still does with animations on.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { admin, call } = require('../helpers');
const { srv, skip, run, phone, join } = require('./browser-kit');

const lifeInfo = (p, sel = '#gLife') => p.evaluate((s) => {
  const el = document.querySelector(s);
  return { cls: el.className, name: getComputedStyle(el).animationName, text: el.textContent.trim() };
}, sel);

test('life number: with Animations off it does not move, in every look', { skip }, () => run(async () => {
  const gm = await admin(srv);
  await call(gm, 'admin:settings', { animations: false });
  const p = await phone('anna', { reducedMotion: 'no-preference' });
  await join(p, 'Anna');
  const q = await phone('ben', { reducedMotion: 'no-preference' });
  await join(q, 'Ben');
  await call(gm, 'admin:start');
  await p.waitForSelector('#gameScreen:not(.hidden)');
  for (const theme of ['woodcut', 'fantasy', 'collective', 'underwater']) {
    await call(gm, 'admin:settings', { theme, animations: false });
    await p.waitForSelector(`html[data-theme="${theme}"]`);
    const before = parseInt((await lifeInfo(p)).text, 10);
    await p.click('.lbtn[data-d="-1"]');
    await p.waitForFunction((n) => parseInt(document.querySelector('#gLife').textContent, 10) === n, before - 1);
    const info = await lifeInfo(p);
    assert.match(info.cls, /\bdown\b/, `${theme}: the flash class is set`);
    assert.equal(info.name, 'none', `${theme}: no animation with Animations off`);
  }
}));

test('life number: with reduced motion it does not move, with animations on it does', { skip }, () => run(async () => {
  const gm = await admin(srv);
  await call(gm, 'admin:settings', { animations: true, theme: 'fantasy' });
  const reduced = await phone('reduced', { reducedMotion: 'reduce' });
  await join(reduced, 'Anna');
  const normal = await phone('normal', { reducedMotion: 'no-preference' });
  await join(normal, 'Ben');
  await call(gm, 'admin:start');
  await reduced.waitForSelector('#gameScreen:not(.hidden)');
  await normal.waitForSelector('#gameScreen:not(.hidden)');
  await reduced.click('.lbtn[data-d="-1"]');
  await reduced.waitForFunction(() => document.querySelector('#gLife').textContent.trim() === '39');
  const off = await lifeInfo(reduced);
  assert.match(off.cls, /\bdown\b/);
  assert.equal(off.name, 'none', 'no animation with prefers-reduced-motion');
  await normal.click('.lbtn[data-d="-1"]');
  await normal.waitForFunction(() => document.querySelector('#gLife').textContent.trim() === '39');
  const on = await lifeInfo(normal);
  assert.equal(on.name, 'down', 'the flash is still there with animations on');
}));

test('life number: in the seats of the shared table it does not move with Animations off', { skip }, () => run(async () => {
  const gm = await admin(srv);
  await call(gm, 'admin:settings', { animations: false, theme: 'fantasy' });
  const p = await phone('table', { reducedMotion: 'no-preference' });
  await p.goto(srv.url + '/play');
  await p.waitForSelector('#quickBox:not(.hidden)');
  await p.click('#quickBox summary');
  await p.click('#quickCount .btn:text-is("2")');
  await p.click('#quickGo');
  await p.locator('#table .seat .g-life').first().waitFor({ state: 'visible' });
  await p.waitForFunction(() => document.body.classList.contains('no-anim'));
  await p.locator('#table .lbtn[data-d="-1"]').first().click();
  await p.locator('#table .g-life:text-is("39")').first().waitFor();
  const info = await p.evaluate(() => {
    const el = [...document.querySelectorAll('#table .g-life')].find((x) => x.textContent.trim() === '39');
    return { cls: el.className, name: getComputedStyle(el).animationName };
  });
  assert.match(info.cls, /\bdown\b/, 'the seat got the flash class');
  assert.equal(info.name, 'none', 'but it does not move');
}));
