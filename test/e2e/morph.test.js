// public/morph.js in Chromium, on a blank page: what VLMorph and VLSet keep and what they change.
'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');

let chromium;
try {
  ({ chromium } = require('playwright'));
} catch {
  /* not installed: the tests are skipped */
}
const skip = !chromium && 'playwright is not installed (npm install, npx playwright install chromium)';

let browser;
before(async () => {
  if (skip) return;
  browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
});
after(async () => { if (browser) await browser.close(); });

async function run(fn) {
  const p = await browser.newPage();
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  try {
    await p.setContent('<div id="box"></div><button id="other">other</button>');
    await p.addScriptTag({ path: path.join(__dirname, '..', '..', 'public', 'morph.js') });
    await p.evaluate(() => {
      window.box = document.getElementById('box');
      window.m = (html) => VLMorph(box, html);
      window.q = (sel) => document.querySelector(sel);
      // A player row as the console has it.
      window.row = (id, life, color = 'red', colors = ['red', 'blue']) => `<div class="row" data-key="${id}">
        <b>${id}</b><input name="life" type="number" value="${life}">
        <select name="color">${colors.map((c) => `<option value="${c}"${c === color ? ' selected' : ''}>${c}</option>`).join('')}</select>
        <button data-d="1">+</button></div>`;
    });
    await fn(p);
  } finally {
    await p.close();
  }
  assert.deepEqual(errors, []);
}

test('VLMorph: a typed value and the focus survive 20 updates, everything around them is updated', { skip }, () => run(async (p) => {
  await p.evaluate(() => m(row('anna', 40) + row('ben', 40)));
  const life = p.locator('[data-key="anna"] input');
  await life.fill('3');
  await p.evaluate(() => { window.field = document.activeElement; });
  for (let i = 1; i <= 20; i++) await p.evaluate((n) => m(row('anna', 40 - n) + row('ben', 40 - n)), i);
  assert.deepEqual(await p.evaluate(() => [document.activeElement === field, field.isConnected, field.value, q('[data-key="ben"] input').value]), [true, true, '3', '20']);
  await p.keyboard.type('5');
  assert.equal(await life.inputValue(), '35', 'the cursor stays at its place');
}));

test('VLMorph: a field that only has the focus shows its old value until the focus leaves it', { skip }, () => run(async (p) => {
  await p.evaluate(() => m(row('anna', 40)));
  const life = p.locator('[data-key="anna"] input');
  await life.focus();
  await p.evaluate(() => m(row('anna', 33)));
  assert.equal(await life.inputValue(), '40');
  await p.locator('#other').focus();
  await p.waitForFunction(() => q('[data-key="anna"] input').value === '33', null, { timeout: 500 });
}));

test('VLMorph: an open picker is not touched in 20 updates, its options change once the focus has left it', { skip }, () => run(async (p) => {
  await p.evaluate(() => {
    m(row('anna', 40) + row('ben', 40));
    const s = q('[data-key="anna"] select');
    s.focus();
    window.seen = 0;
    new MutationObserver((l) => { seen += l.length; }).observe(s, { attributes: true, childList: true, subtree: true, characterData: true });
  });
  await p.keyboard.press('Alt+ArrowDown'); // opens the list where the system has one
  for (let i = 1; i <= 20; i++) await p.evaluate((n) => m(row('anna', 40 - n, 'green', ['blue', 'green']) + row('ben', 40, 'green', ['blue', 'green'])), i);
  const state = (who) => p.evaluate((w) => { const s = q(`[data-key="${w}"] select`); return [[...s.options].map((o) => o.value).join(), s.value]; }, who);
  assert.equal(await p.evaluate(() => seen), 0);
  assert.equal(await p.evaluate(() => document.activeElement === q('[data-key="anna"] select')), true);
  assert.deepEqual(await state('anna'), ['red,blue', 'red']);
  assert.deepEqual(await state('ben'), ['blue,green', 'green'], 'the one without the focus follows at once');
  await p.keyboard.press('Escape');
  await p.evaluate(() => q('#other').focus());
  await p.waitForFunction(() => q('[data-key="anna"] select').value === 'green', null, { timeout: 500 });
  assert.deepEqual(await state('anna'), ['blue,green', 'green']);
}));

test('VLMorph: rows with a key keep their node when they move, and the one with the focus is not moved at all', { skip }, () => run(async (p) => {
  const r = await p.evaluate(() => {
    const ids = () => [...box.children].map((x) => x.dataset.key).join('');
    const out = [];
    m(['a', 'b', 'c', 'd'].map((k) => row(k, 1)).join(''));
    const nodes = Object.fromEntries([...box.children].map((x) => [x.dataset.key, x]));
    q('[data-key="c"] button').focus();
    let moved = 0;
    new MutationObserver((l) => { for (const x of l) for (const n of [...x.removedNodes]) if (n === nodes.c) moved++; }).observe(box, { childList: true });
    for (const order of ['dcba', 'cabd', 'bdxc', 'c', 'acb']) {
      m([...order].map((k) => row(k, 1)).join(''));
      out.push([ids(), document.activeElement === nodes.c.querySelector('button')]);
    }
    return new Promise((done) => setTimeout(() => done({ out, moved, same: q('[data-key="c"]') === nodes.c, again: q('[data-key="a"]') === nodes.a }), 0));
  });
  assert.deepEqual(r.out, [['dcba', true], ['cabd', true], ['bdxc', true], ['c', true], ['acb', true]]);
  assert.equal(r.moved, 0);
  assert.equal(r.same, true);
  assert.equal(r.again, false, 'a row that was gone is made again');
}));

test('VLMorph: attributes, texts and elements without a key follow the html', { skip }, () => run(async (p) => {
  const cases = [
    '<p class="a" title="x">one</p>',
    '<p class="b">two</p>',
    '<h3>new</h3><p class="b">two</p>',
    'text <b>bold</b> <i hidden>i</i>',
    '<!-- c --><ul><li>1</li><li>2</li></ul>',
    '<ul><li>2</li></ul><svg viewBox="0 0 2 2"><path d="M0 0h2"/></svg>',
    '<svg viewBox="0 0 2 2"><path d="M0 0h1"/></svg>',
    '<details open=""><summary>s</summary>x</details>',
    '<details><summary>s</summary>x</details>',
    '',
  ];
  for (const html of cases) {
    const same = await p.evaluate((h) => { m(h); const d = document.createElement('div'); d.innerHTML = h; return [box.innerHTML, d.innerHTML]; }, html);
    assert.equal(same[0], same[1]);
  }
  // The paragraph stays the same node when something comes before it.
  assert.equal(await p.evaluate(() => { m('<p id="p">x</p>'); const o = q('#p'); m('<h3>h</h3><p id="p">y</p>'); return o === q('#p') && o.textContent === 'y'; }), true);
}));

test('VLMorph: data-own is left alone, and what belongs to the user stays', { skip }, () => run(async (p) => {
  const r = await p.evaluate(() => {
    const html = (n) => `<p>${n}</p><span data-own data-turn-timer></span><input name="draft"><select name="free"><option>a</option><option>b</option></select>`;
    m(html(1));
    const own = q('[data-own]');
    own.textContent = '1:23';
    own.className = 'low';
    q('[name=draft]').value = 'Ener';
    q('[name=free]').value = 'b';
    m(html(2));
    return [q('p').textContent, own.isConnected, own.textContent, own.className, q('[name=draft]').value, q('[name=free]').value];
  });
  assert.deepEqual(r, ['2', true, '1:23', 'low', 'Ener', 'b']);
}));

test('VLMorph: a change the server did not take is undone, one it took does not jump back', { skip }, () => run(async (p) => {
  await p.evaluate(() => m(row('anna', 40) + '<input type="checkbox" role="switch" id="sw">'));
  const life = p.locator('[data-key="anna"] input');
  // Taken: the new state comes a moment after the field was left.
  await life.fill('35');
  await p.locator('#other').focus();
  await p.waitForTimeout(100);
  assert.equal(await life.inputValue(), '35', 'waits for the answer');
  await p.evaluate(() => m(row('anna', 35) + '<input type="checkbox" role="switch" id="sw">'));
  // Refused: no new state at all.
  await life.fill('-7');
  await p.locator('#sw').click();
  assert.deepEqual([await life.inputValue(), await p.isChecked('#sw')], ['-7', true]);
  await p.waitForFunction(() => q('[data-key="anna"] input').value === '35' && !q('#sw').checked, null, { timeout: 3000 });
}));

test('VLSet: writes only what differs, and never into the field with the focus', { skip }, () => run(async (p) => {
  await p.evaluate(() => {
    box.innerHTML = '<input id="life" type="number"><input id="auto" type="checkbox"><button id="go">Go</button>';
    VLSet(q('#life'), 'value', 40);
    VLSet(q('#auto'), 'checked', true);
    window.writes = 0;
    new MutationObserver((l) => { writes += l.length; }).observe(box, { attributes: true, childList: true, subtree: true });
    VLSet(q('#go'), 'textContent', 'Go');
    VLSet(q('#go'), 'disabled', false);
  });
  assert.equal(await p.evaluate(() => writes), 0);
  assert.deepEqual([await p.inputValue('#life'), await p.isChecked('#auto')], ['40', true]);
  await p.fill('#life', '2');
  await p.evaluate(() => VLSet(q('#life'), 'value', 30));
  await p.keyboard.type('5');
  assert.equal(await p.inputValue('#life'), '25');
  await p.evaluate(() => { VLSet(q('#go'), 'disabled', true); VLSet(q('#go'), 'textContent', 'Wait'); });
  assert.deepEqual([await p.isDisabled('#go'), await p.textContent('#go')], [true, 'Wait']);
  await p.locator('#other').focus();
  await p.waitForFunction(() => q('#life').value === '30', null, { timeout: 3000 });
}));
