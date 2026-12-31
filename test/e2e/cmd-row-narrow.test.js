// F004: the commander damage rows at 200 % zoom (195 px wide): the opponent's name goes on its own line
// above the buttons, readable and at least 44 px, nothing wider than the screen; at 360 px the row is
// exactly as before.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { srv, skip, run, phone, console_, join, start } = require('./browser-kit');

const boxes = (p, rowSel) => p.evaluate((sel) => {
  const row = document.querySelector(sel);
  const rect = (el) => { const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height }; };
  const name = row.querySelector('.cmd-name');
  const who = row.querySelector('.cmd-who');
  const buttons = [...row.querySelectorAll('.cbtn')].map(rect);
  return {
    row: rect(row), panel: rect(document.querySelector('#cmdPanel')), who: rect(who), name: rect(name), buttons,
    font: parseFloat(getComputedStyle(name).fontSize), scrollW: row.scrollWidth, clientW: row.clientWidth,
  };
}, rowSel);

const sameLine = (a, b) => a.top < b.bottom && a.bottom > b.top;

test('commander rows: narrow the name is on its own line, at 360 px it is beside the buttons as before', { skip }, () => run(async () => {
  const gm = await console_();
  const anna = await phone('anna');
  await join(anna, 'Anna');
  const ben = await phone('ben');
  await join(ben, 'Ben');
  await ben.check('#waitScreen .partner-toggle'); // two commanders: Anna's row for Ben is a partner row
  const chris = await phone('chris');
  await join(chris, 'Christopher');
  await start(gm);
  await anna.waitForSelector('#gameScreen:not(.hidden)');
  await anna.waitForSelector('.cmd-row:not(.partner)');

  // 360 px and more: exactly as today — name beside the buttons, buttons 3 rem wide.
  await anna.setViewportSize({ width: 360, height: 800 });
  const wide = await boxes(anna, '.cmd-row:not(.partner)');
  assert.ok(sameLine(wide.name, wide.buttons[0]), 'name and buttons on one line at 360 px');
  assert.deepEqual(wide.buttons.map((b) => Math.round(b.width)), [48, 48]);

  // 195 px (200 % zoom): the name on its own line above the buttons, nothing wider than the screen.
  await anna.setViewportSize({ width: 195, height: 800 });
  const narrow = await boxes(anna, '.cmd-row:not(.partner)');
  assert.ok(narrow.who.bottom <= narrow.buttons[0].top + 1, 'the name is above the buttons');
  assert.ok(narrow.name.width >= 60, `the name stays readable (${Math.round(narrow.name.width)} px)`);
  assert.ok(narrow.font >= 15, `the name is not shrunk (${narrow.font} px)`);
  for (const b of narrow.buttons) assert.ok(b.width >= 44 && b.height >= 44, `a button of ${Math.round(b.width)}x${Math.round(b.height)}`);
  assert.ok(narrow.row.right <= 195 && narrow.panel.right <= 195, 'nothing wider than the screen');
  assert.ok(narrow.scrollW <= narrow.clientW + 1, 'the row does not scroll sideways');

  // The partner row (two counters) stacks the same way and fits, too.
  const partner = await boxes(anna, '.cmd-row.partner');
  assert.ok(partner.who.bottom <= partner.buttons[0].top + 1, 'the partner name is above its counters');
  assert.ok(partner.row.right <= 195 && partner.scrollW <= partner.clientW + 1, 'the partner row fits');
  for (const b of partner.buttons) assert.ok(b.height >= 44, 'partner buttons keep their height');
}));
