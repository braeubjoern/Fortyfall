// The look stepper in the join form: stepping (wrap-around included), texts, markup and styles.
// What needs a browser (places, focus, taps during the fade) is in test/e2e/player-looks.test.js.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const THEMES = require('../public/themes.js');
const I18N = require('../public/i18n.js');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const html = read('public/play.html');
const js = read('public/play.js');
const css = read('styles/play.css');

test('look stepper: steps in VLThemes.ids order and wraps at both ends', () => {
  const ids = THEMES.ids;
  assert.ok(ids.length > 1);
  ids.forEach((id, i) => {
    assert.equal(THEMES.step(id, 1), ids[(i + 1) % ids.length], `${id} next`);
    assert.equal(THEMES.step(id, -1), ids[(i + ids.length - 1) % ids.length], `${id} previous`);
    assert.equal(THEMES.step(id), ids[(i + 1) % ids.length], `${id} default step`);
    assert.equal(THEMES.step(id, ids.length), id, `${id} a full round`);
  });
  assert.equal(THEMES.step(ids[0], -1), ids[ids.length - 1], 'before the first comes the last');
  assert.equal(THEMES.step(ids[ids.length - 1], 1), ids[0], 'after the last comes the first');
  assert.equal(THEMES.step('unknown'), ids[0], 'an unknown look starts at the first');
});

test('look stepper: a fifth look works without a change here', () => {
  const extra = { id: 'extra', color: '#000000', players: THEMES.LIST[0].players };
  THEMES.LIST.push(extra);
  try {
    assert.equal(THEMES.step(THEMES.ids[THEMES.ids.length - 1], 1), 'extra', 'the last real look steps to the fifth');
    assert.equal(THEMES.step('extra', 1), THEMES.ids[0], 'after the fifth comes the first');
    assert.equal(THEMES.step(THEMES.ids[0], -1), 'extra', 'before the first comes the fifth');
  } finally {
    THEMES.LIST.pop();
  }
  assert.equal(THEMES.LIST.length, THEMES.ids.length, 'the list is restored');
});

test('look stepper: the button texts in English and German use the word of join.look', () => {
  try {
    I18N.setLang('en');
    assert.equal(I18N.t('join.look'), 'Look');
    assert.equal(I18N.t('join.lookPrev'), 'Previous look');
    assert.equal(I18N.t('join.lookNext'), 'Next look');
    I18N.setLang('de');
    assert.equal(I18N.t('join.look'), 'Design');
    assert.equal(I18N.t('join.lookPrev'), 'Vorheriges Design');
    assert.equal(I18N.t('join.lookNext'), 'Nächstes Design');
  } finally {
    I18N.setLang('en');
  }
});

test('look stepper: one line in the join form, real buttons, the name between them', () => {
  const field = html.match(/<div id="lookField"[\s\S]*?<\/div>\s*<div id="rememberBox"/);
  assert.ok(field, 'the look field is still there');
  const s = field[0];
  assert.match(s, /id="lookLabel" data-i18n="join\.look"/);
  assert.match(s, /id="lookRow" class="look-stepper" role="group" aria-labelledby="lookLabel"/);
  // Back, name, next - in this order, in one line.
  const prev = s.indexOf('id="lookPrev"'), name = s.indexOf('id="lookName"'), next = s.indexOf('id="lookNext"');
  assert.ok(prev >= 0 && prev < name && name < next, 'previous, name, next');
  for (const [button, aria, key] of [['lookPrev', 'Previous look', 'join.lookPrev'], ['lookNext', 'Next look', 'join.lookNext']]) {
    const tag = s.match(new RegExp(`<button id="${button}"[^>]*>`))[0];
    assert.match(tag, /type="button" class="btn"/, button);
    assert.ok(tag.includes(`aria-label="${aria}"`), button);
    assert.ok(tag.includes(`data-i18n-aria="${key}"`), button);
    assert.ok(!tag.includes('data-theme'), `${button} carries no data-theme`);
    assert.ok(!/\bclass="[^"]*\blook\b/.test(tag), `${button} has no look class`);
  }
  // The chevron every look has, turned left and right in the styles.
  assert.equal(s.split('ico ico-chevron').length - 1, 2, 'both buttons have the chevron');
  assert.ok(css.includes('#lookPrev .ico { transform: rotate(90deg); }'), 'previous points left');
  assert.ok(css.includes('#lookNext .ico { transform: rotate(-90deg); }'), 'next points right');
  for (const id of THEMES.ids) assert.ok(fs.existsSync(path.join(ROOT, `styles/icons/${id}/chevron.svg`)), `${id} has a chevron`);
  // Only the name stands between the buttons, and it alone is announced.
  assert.match(s, /<span id="lookName" class="look-now-name" aria-live="polite">/);
  assert.deepEqual([...s.matchAll(/id="(lookPrev|lookName|lookNext)"/g)].map((m) => m[1]), ['lookPrev', 'lookName', 'lookNext']);
});

test('look stepper: fixed columns and height, buttons at least 48px, no old look row', () => {
  assert.ok(!css.includes('.look-row'), 'the old .look-row is gone');
  assert.ok(css.includes('.look-stepper { @apply grid items-center gap-2; grid-template-columns: 3rem minmax(0, 1fr) 3rem; min-height: 3rem; }'));
  assert.ok(css.includes('.look-stepper .btn { @apply size-12 shrink-0 p-0; }'), '48 x 48 px (size-12)');
  assert.ok(css.includes('.look-now-name { @apply min-w-0 text-center font-heading text-[1.1rem] font-bold leading-tight text-accent-100; overflow-wrap: anywhere; }'), 'the name alone, centred, with no room under it');
  // The built stylesheet of the page has it too.
  const built = read('public/css/play.css');
  assert.ok(built.includes('.look-stepper'), 'built play.css');
  assert.ok(!built.includes('.look-row'), 'built play.css has no look row');
});

test('look stepper: order comes from VLThemes.ids, a tap steps at once', () => {
  // No buttons per look and nothing that carries a look of its own any more.
  assert.ok(!js.includes('class="btn look"'), 'no look buttons are drawn');
  assert.ok(!js.includes('$(\'lookRow\').innerHTML'), 'the stepper is not rebuilt');
  assert.ok(js.includes("const at = Math.max(0, VLThemes.ids.indexOf(stepperLook()));"));
  assert.ok(js.includes("$('lookName').textContent = t('look.' + VLThemes.ids[at]);"));
  assert.ok(js.includes('selectedLook = VLThemes.step(stepperLook(), dir);'), 'a tap steps in VLThemes.ids');
  // Fast taps: the step is from the chosen look, set before the fade runs.
  assert.ok(js.includes('return VLThemes.ids.includes(selectedLook) ? selectedLook : VLThemes.current;'), 'steps from the chosen look, not the fading one');
  assert.ok(js.includes("drawFading(() => {"), 'with the cross-fade that is there');
  // The saving of the own look is unchanged.
  assert.ok(js.includes("const lookData = () => (state.settings.playerThemes && selectedLook ? { theme: selectedLook } : {});"));
});

test('look stepper: arrow keys inside the stepper, focus stays', () => {
  assert.ok(js.includes('$(\'lookPrev\').onclick = () => stepLook(-1);'));
  assert.ok(js.includes('$(\'lookNext\').onclick = () => stepLook(1);'));
  assert.ok(js.includes("$('lookRow').onkeydown = (e) => {"));
  assert.ok(js.includes("e.key !== 'ArrowLeft' && e.key !== 'ArrowRight'"));
  assert.ok(js.includes('stepLook(e.key === \'ArrowLeft\' ? -1 : 1);'));
  // The buttons are not rebuilt, so the focus stays; after the fade it is only taken
  // back when it is nowhere, never from another button.
  assert.ok(js.includes('if (!active || active === document.body || active === focused) focused.focus();'));
});
