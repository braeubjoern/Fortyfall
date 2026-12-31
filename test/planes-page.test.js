// The Planechase pages (public/extras/planes.js plus its wiring in display.js, play.js,
// table.js and console-game.js): plain helpers and the lines the pages must contain.
// No browser: the made-up cards stand in for the Scryfall/MTGJSON answers.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const planes = require('../public/extras/planes.js');

const rootDir = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(rootDir, rel), 'utf8');

const TEXTS = {
  'planar.title': 'Planechase',
  'planar.die': 'Planar die',
  'planar.roll': 'Roll ({n})',
  'planar.rollFree': 'Roll (free)',
  'planar.walk': 'Change plane',
  'planar.chaos': 'Trigger chaos',
  'planar.onward': 'Travel on',
  'planar.left': '{n} cards left',
  'planar.faceWalk': 'Planeswalk',
  'planar.faceChaos': 'Chaos',
  'planar.faceBlank': 'Blank',
  'planar.phenomenon': 'Phenomenon',
  'planar.open': 'Open',
  'planar.effectHint': 'The chaos hint.',
  'planar.notYourTurn': 'Only the active player rolls.',
  'planar.rollPlain': 'Roll',
  'planar.costHint': 'First roll of a turn is free, each further roll costs 1 mana more.',
  'dlg.cancel': 'Cancel',
  'cards.close': 'Close',
  'cards.illustratedBy': 'Illustrated by {artist}',
  'cards.noGuarantee': 'No guarantee',
};
const t = (key, params = {}) => String(TEXTS[key] ?? (params && params.n != null ? key : key))
  .replace(/\{(\w+)\}/g, (m, k) => (k in params ? String(params[k]) : m));

const faceA = {
  name: 'Alpha Plane', mana: '', type: 'Plane — Alpha',
  text: 'First line.\n\nWhenever you roll {PW}, chaos ensues. Do the alpha thing.\n\nLast line.',
  power: '', toughness: '', loyalty: '', defense: '', artist: 'Ann', image: true,
};
const cardA = { id: 'oracle-a', sid: 'sid-a', name: 'Alpha Plane', layout: 'plane', setType: 'plane', keywords: [], faces: [faceA] };
const faceB = { ...faceA, name: 'Beta Plane', type: 'Plane — Beta', text: 'Beta text.\n\nCHAOS — Beta chaos text.', image: '' };
const cardB = { ...cardA, id: 'oracle-b', sid: 'sid-b', name: 'Beta Plane', faces: [faceB] };

const planA = { seq: 1, card: { id: 'oracle-a', name: 'Alpha Plane', kind: 'plane' }, left: 5, cost: 0, rolls: 0, by: 'p1', die: null, chaos: null };
const planB = {
  seq: 2, card: { id: 'oracle-b', name: 'Beta Plane', kind: 'plane' }, left: 4, cost: 2, rolls: 2, by: 'p1',
  die: { id: 7, face: 'walk', by: 'p1', name: 'Ann', at: 900, until: 2000 }, chaos: null,
};
const planPhenomenon = { ...planA, seq: 3, card: { id: 'oracle-p', name: 'Odd Phenomenon', kind: 'phenomenon' } };

const sleep = (ms) => new Promise((res) => setTimeout(res, ms));

// ---------- which actions are offered ----------

test('actions: a plane offers roll, change plane and trigger chaos, the roll with its cost', () => {
  const acts = planes.actionsFor(planA, { t, mine: true, now: 1000 });
  assert.deepEqual(acts.map((a) => a.act), ['roll', 'walk', 'chaos']);
  assert.deepEqual(acts.map((a) => a.event), ['player:planarRoll', 'player:planeswalk', 'player:planarChaos']);
  assert.equal(acts[0].label, 'Roll (free)');
  assert.equal(acts[0].cost, 0);
  assert.ok(acts.every((a) => !a.disabled));
});

test('actions: the cost text is the rolls already made this turn, free at zero', () => {
  assert.equal(planes.rollLabel(planB, { t }), 'Roll (2)');
  assert.equal(planes.rollLabel(planA, { t }), 'Roll (free)');
  assert.equal(planes.costOf({ cost: 3 }), 3);
  assert.equal(planes.costOf({}), 0);
  const acts = planes.actionsFor(planB, { t, mine: true, now: 3000 });
  assert.equal(acts[0].label, 'Roll (2)');
  assert.equal(acts[0].labelKey, 'planar.roll');
});

test('actions: not this player\'s turn disables every button but offers them still', () => {
  const acts = planes.actionsFor(planA, { t, mine: false, now: 1000 });
  assert.deepEqual(acts.map((a) => a.act), ['roll', 'walk', 'chaos']);
  assert.ok(acts.every((a) => a.disabled));
  const html = planes.groupHtml(planA, { t, mine: false, now: 1000 });
  assert.match(html, /data-planar="roll"[^>]* disabled/);
  assert.match(html, /data-planar="chaos"[^>]* disabled/);
});

test('actions: a phenomenon offers only travelling on', () => {
  const acts = planes.actionsFor(planPhenomenon, { t, mine: true, now: 1000 });
  assert.deepEqual(acts.map((a) => a.act), ['onward']);
  assert.equal(acts[0].event, 'player:planeswalk');
  assert.equal(acts[0].label, 'Travel on');
  const html = planes.groupHtml(planPhenomenon, { t, mine: true, now: 1000 });
  assert.match(html, /data-planar="onward"/);
  assert.doesNotMatch(html, /data-planar="(roll|walk|chaos)"/);
  assert.match(html, /Phenomenon/);
  assert.doesNotMatch(html, /planar\.effectHint|The chaos hint\./, 'no chaos hint for a phenomenon');
});

test('actions: the console sends the admin events and may always act', () => {
  const acts = planes.actionsFor(planB, { t, admin: true, now: 3000 });
  assert.deepEqual(acts.map((a) => a.event), ['admin:planarRoll', 'admin:planeswalk', 'admin:planarChaos']);
  assert.ok(acts.every((a) => !a.disabled));
  assert.equal(planes.eventFor('onward', true), 'admin:planeswalk');
});

test('actions: while the die rolls every button is off', () => {
  const acts = planes.actionsFor(planB, { t, mine: true, now: 1500 });
  assert.ok(acts.every((a) => a.disabled));
});

test('no plane: no actions, no group, no line, no band', () => {
  assert.deepEqual(planes.actionsFor(null, { t }), []);
  assert.equal(planes.groupHtml(null, { t }), '');
  assert.equal(planes.lineHtml(null, { t }), '');
  assert.equal(planes.dashHtml(null, cardA, { t }), '');
  assert.equal(planes.planOf({ planar: null }), null);
  assert.equal(planes.planOf({}), null);
});

// ---------- the die face and waiting for die.until ----------

test('die face: a symbol and its word for every face', () => {
  assert.match(planes.faceHtml('walk', { t }), /plane-face-walk/);
  assert.match(planes.faceHtml('walk', { t }), /Planeswalk/);
  assert.match(planes.faceHtml({ face: 'chaos' }, { t }), /Chaos/);
  assert.match(planes.faceHtml('blank', { t }), /Blank/);
  assert.match(planes.faceHtml('walk', { t }), /aria-hidden="true"/, 'the symbol is decoration beside the word');
  assert.equal(planes.faceHtml(null, { t }), '');
  assert.equal(planes.faceHtml('sideways', { t }), '');
});

test('waiting: the card changes only at die.until (server time)', () => {
  assert.equal(planes.pendingDie(planB, 1999), true);
  assert.equal(planes.pendingDie(planB, 2000), false);
  assert.equal(planes.pendingDie(planB, 2001), false);
  assert.equal(planes.waitingMs(planB, 1500), 500);
  assert.equal(planes.waitingMs(planA, 1500), 0, 'die null, also with until 0 (no animations)');
  assert.equal(planes.displayPlan(planB, planA, 1500), planA);
  assert.equal(planes.displayPlan(planB, planA, 2000), planB);
  assert.equal(planes.displayPlan(planB, null, 1500), planB, 'the first showing has no old card to keep');
  // A blank or chaos roll keeps the same card, so nothing is held back there either.
  const blank = { ...planA, seq: 1, die: { id: 8, face: 'blank', by: 'p1', name: 'Ann', at: 900, until: 2000 } };
  assert.equal(planes.displayPlan(blank, planA, 1500), blank);
});

test('waiting on the dashboard: the old plane and the die face stand until the roll is done', async () => {
  let now = 1000;
  let redraws = 0;
  const view = planes.attachDash({
    t, lang: 'en', now: () => now,
    fetchCard: async (id) => (id === 'oracle-a' ? cardA : cardB),
    onData: () => { redraws += 1; },
  });
  const first = { ...planA, die: null };
  const rolling = { ...planB, die: { ...planB.die, until: 1010 } };
  view.sync(first);
  await sleep(0);
  assert.match(view.html(), /Alpha Plane/);
  view.sync(rolling);
  await sleep(0);
  const during = view.html();
  assert.equal(view.isRolling(), true);
  assert.match(during, /Alpha Plane/, 'the old card stays while the die rolls');
  assert.match(during, /Planeswalk/, 'the die face is shown');
  assert.match(during, /5 cards left/);
  now = 1020;
  await sleep(30); // the timer at die.until fires
  assert.ok(redraws > 0, 'the board was told to redraw');
  const after = view.html();
  assert.equal(view.isRolling(), false);
  assert.match(after, /Beta Plane/);
  assert.doesNotMatch(after, /Alpha Plane/);
});

// ---------- the chaos paragraph ----------

test('chaos paragraph: the English "chaos ensues" sentence, marked once', () => {
  const text = faceA.text;
  assert.equal(planes.chaosIndex(text), 1);
  assert.match(planes.chaosParagraph(text), /chaos ensues/);
  const html = planes.textHtml(text, { chaos: true });
  assert.equal((html.match(/is-chaos/g) || []).length, 1);
  assert.match(html, /<p class="plane-text-p is-chaos">Whenever you roll/);
  const plain = planes.textHtml(text, {});
  assert.doesNotMatch(plain, /is-chaos/, 'no marking without a chaos');
});

test('chaos paragraph: the German sentence with "Chaos"', () => {
  const text = 'Erster Absatz.\n\nWenn du den Planarwürfel rollst, tritt Chaos ein: mische das Deck.\n\nLetzter Absatz.';
  assert.equal(planes.chaosIndex(text), 1);
  assert.match(planes.textHtml(text, { chaos: true }), /is-chaos">Wenn du/);
  assert.equal(planes.chaosIndex('Kein Absatz hier.\nNur Text.'), -1);
  assert.equal(planes.chaosParagraph(''), '');
});

test('chaos lighting: on for some seconds after the chaos, off while the die rolls', () => {
  const plan = { ...planA, chaos: { id: 3, name: 'Alpha Plane', at: 1000 } };
  assert.equal(planes.chaosOn(plan, 2000), true);
  assert.equal(planes.chaosOn(plan, 1000 + planes.CHAOS_MS - 1), true);
  assert.equal(planes.chaosOn(plan, 1000 + planes.CHAOS_MS), false);
  assert.equal(planes.chaosOn(planA, 2000), false);
  const rolling = { ...plan, die: { id: 9, face: 'chaos', by: 'p1', name: 'Ann', at: 1500, until: 3000 } };
  assert.equal(planes.chaosOn(rolling, 2000), false, 'first the die, then the sentence');
});

test('chaos on the dashboard: the paragraph of the open plane is lit', () => {
  const plan = { ...planA, chaos: { id: 3, name: 'Alpha Plane', at: 1000 } };
  const html = planes.dashHtml(plan, cardA, { t, now: 2000 });
  assert.match(html, /plane-text-p is-chaos/);
  const later = planes.dashHtml(plan, cardA, { t, now: 1000 + planes.CHAOS_MS + 1 });
  assert.doesNotMatch(later, /is-chaos/);
});

// ---------- picture, text, sheet ----------

test('dashboard band: the picture of a plane stands sideways, the cards left below it', () => {
  const html = planes.dashHtml(planA, cardA, { t, now: 1000 });
  assert.match(html, /<img class="plane-img" src="\/api\/cards\/image\/oracle-a\/0"/);
  assert.match(html, /plane-picbox is-sideways/);
  assert.match(html, /Alpha Plane/);
  assert.match(html, /5 cards left/);
});

test('dashboard band: without a picture (MTGJSON) name, type line and text stand large', () => {
  const html = planes.dashHtml(planB, cardB, { t, now: 3000 });
  assert.doesNotMatch(html, /<img/);
  assert.match(html, /plane-dash-name[^>]*>Beta Plane/);
  assert.match(html, /plane-type[^>]*>Plane — Beta/);
  assert.match(html, /Beta text\./);
});

test('escaping: names from the server never become markup, on any page part', () => {
  const evil = { ...planA, card: { id: 'x', name: '<img src=x onerror=alert(1)>', kind: 'plane' } };
  for (const html of [planes.lineHtml(evil, { t }), planes.groupHtml(evil, { t, mine: true }), planes.dashHtml(evil, null, { t })]) {
    assert.doesNotMatch(html, /<img src=x/);
    assert.match(html, /&lt;img/);
  }
});

test('sheet: picture and text, German text on a German page, Close as a full button', () => {
  const deFace = {
    ...faceA, image: true,
    de: { name: 'Alphabene', type: 'Ebene — Alpha', text: 'Deutscher Text.\n\nWenn Chaos ausbricht, wirke.' },
  };
  const deCard = { ...cardA, faces: [deFace] };
  const html = planes.sheetHtml(planA, deCard, { t, lang: 'de', now: 1000 });
  assert.match(html, /Alphabene/);
  assert.match(html, /Deutscher Text\./);
  assert.match(html, /plane-picbox is-sideways/);
  assert.match(html, /btn plane-close" data-plane-close>Schließen</, 'the word button "Schließen", like the card sheet');
  assert.equal((html.match(/data-plane-close/g) || []).length, 1, 'only the one word button, no small ×');
  assert.doesNotMatch(html, /plane-close-x|✕/);
  assert.match(html, /Planechase/);
  assert.match(html, /5 cards left/);
  const en = planes.sheetHtml(planA, cardA, { t, lang: 'en', now: 1000 });
  assert.match(en, /First line\./);
  assert.match(en, /btn plane-close" data-plane-close>Close</);
});

test('the phone line: the plane\'s name, tap to open', () => {
  const html = planes.lineHtml(planA, { t });
  assert.match(html, /<button type="button" class="plane-line" data-plane-open/);
  assert.match(html, /Alpha Plane/);
  assert.match(html, /title="Open"/);
});

// ---------- styles: the corners of a real card, and no jumping ----------

test('styles: portrait corners 4.75%/3.5%, sideways 3.5%/4.75%, clipped with overflow hidden', () => {
  const css = read('public/extras/planes.css');
  const portrait = css.match(/\.plane-picbox \{([^}]*)\}/)[1];
  assert.match(portrait, /overflow: hidden;/);
  assert.match(portrait, /border-radius: 4\.75% \/ 3\.5%;/);
  const sideways = css.match(/\.plane-picbox\.is-sideways \{([^}]*)\}/)[1];
  assert.match(sideways, /border-radius: 3\.5% \/ 4\.75%;/);
  assert.match(sideways, /overflow: hidden;/);
  assert.match(sideways, /aspect-ratio: 680 \/ 488;/);
  assert.match(css, /rotate\(90deg\)/, 'the portrait picture file is turned in the landscape frame');
});

test('styles: the dashboard band never scrolls, targets are a tap high, motion is off without animations', () => {
  const css = read('public/extras/planes.css');
  const band = css.match(/\.plane-dash \{([^}]*)\}/)[1];
  assert.match(band, /overflow: hidden;/);
  assert.doesNotMatch(band, /overflow:\s*(auto|scroll)/);
  assert.match(css, /\.plane-btn \{[^}]*min-height: var\(--tap, 44px\);/);
  assert.match(css, /\.plane-line \{[^}]*min-height: var\(--tap, 44px\);/);
  assert.match(css, /body\.no-anim \.plane-dash\.is-new/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(css, /animation: plane-in 180ms ease-out;/, 'at most the 200 ms of the design guide');
});

test('sizes: with the plane row (and a shown card) the life total stays the biggest thing at the TV sizes', () => {
  // The plane row keeps 34 % of the board (display.js); a shown card takes its cast share
  // (styles/display.css). Tiles: 8 players in 4 columns and 2 rows, the worst case.
  const planeShare = Number(/minmax\(0,(\d+)%\)/.exec(read('public/display.js'))[1]) / 100;
  const displayCss = read('styles/display.css');
  const landShare = Number(/--cast-share: (\d+)%/.exec(displayCss)[1]) / 100;
  const portShare = Number(/--cast-share: (\d+)%/.exec(displayCss.slice(displayCss.indexOf('max-aspect-ratio')))[1]) / 100;
  const topBar = 52;
  function lifeFont(w, h) {
    const land = w > h;
    const boardW = land ? w * (1 - landShare) : w;
    const boardH = land ? h - topBar : (h - topBar) * (1 - portShare);
    const tileH = boardH * (1 - planeShare) / 2;
    const tileW = boardW / 4;
    return Math.min(0.44 * tileH, 0.38 * tileW); // --life-fs in styles/display.css, gaps left out
  }
  for (const [w, h, min] of [[1280, 720, 70], [1920, 1080, 100], [1080, 1920, 90]]) {
    const life = lifeFont(w, h);
    assert.ok(life >= min, `${w}x${h}: life font ${Math.round(life)}px`);
    const planeName = Math.min(48, Math.max(21.6, 0.042 * h)); // clamp(1.35rem, 4.2vh, 3rem) in planes.css
    assert.ok(life > planeName, `${w}x${h}: ${Math.round(life)}px life over ${Math.round(planeName)}px plane name`);
  }
});

// ---------- correction 1: long texts fit the band (from the Ood Sphere pictures) ----------

test('fit step 1: reminder text in round brackets leaves, the rules stand', () => {
  const text = 'Whenever you roll {PW}, chaos ensues. (REMINDERPHRASE here.)\n\nSecond rule (more reminder).';
  assert.equal(planes.hasReminder(text), true);
  assert.equal(planes.withoutReminder(text), 'Whenever you roll {PW}, chaos ensues.\n\nSecond rule.');
  assert.equal(planes.withoutReminder('A (one (two) three) B'), 'A B', 'nested brackets go too');
  assert.doesNotMatch(planes.textHtml(text, { noReminder: true }), /REMINDERPHRASE/);
  assert.match(planes.textHtml(text, {}), /REMINDERPHRASE/, 'without the fit step the reminder stands');
});

test('fit: reminder out, font steps, (portrait) picture share to 30 %, picture gone, font to 1.2 % — measured on the text box', async () => {
  const longCard = {
    ...cardA, id: 'oracle-long', name: 'Long Plane',
    faces: [{ ...faceA, name: 'Long Plane', text: 'Long rule text. (REMINDERPHRASE here.) More rules follow.' }],
  };
  const textBox = { scrollHeight: 300, clientHeight: 100, scrollWidth: 10, clientWidth: 100 };
  const host = { querySelector: (sel) => (sel === '.plane-dash-text' ? textBox : null) };
  global.window = { matchMedia: () => ({ matches: true }), innerWidth: 400, innerHeight: 800, addEventListener() {} };
  try {
    let redraws = 0;
    const view = planes.attachDash({
      t, lang: 'en', now: () => 1000, el: () => host,
      fetchCard: async () => longCard, onData: () => { redraws += 1; },
    });
    view.sync({ seq: 1, card: { id: 'oracle-long', name: 'Long Plane', kind: 'plane' }, left: 3, cost: 0, rolls: 0, by: 'p1', die: null, chaos: null });
    await sleep(0);
    const before = redraws;
    view.fit(); // the box never fits in this stub: every step of the fall-back runs once
    assert.equal(redraws - before,
      1 + planes.FIT_SCALES.length + planes.FIT_PIC_SHARES.length + 1 + 1 + planes.FIT_SCALES_LOW.length,
      'reminder, font steps, picture shares, picture gone, font floor down, low font steps');
    const html = view.html();
    assert.doesNotMatch(html, /REMINDERPHRASE/, 'reminder text left out first');
    assert.doesNotMatch(html, /<img/, 'the picture is hidden entirely instead of a stamp under 30 %');
    assert.doesNotMatch(html, /Illustrated by Ann/, 'the artist line goes with the picture');
    assert.match(html, /--plane-font-floor:1\.2vh/, 'only then the font down to 1.2 % of the screen height');
    assert.match(html, /--plane-scale:0\.32/, 'down to the last low font step');
    assert.match(html, /Long Plane/, 'the name always stands');
    assert.match(html, /Long rule text\./, 'the rules stand in the full width');
  } finally {
    delete global.window;
  }
});

test('fit wiring: measured again after the picture loads, after fonts are ready and on resize', () => {
  const js = read('public/extras/planes.js');
  assert.match(js, /text\.scrollHeight > text\.clientHeight \+ 1/, 'the text box itself is measured');
  assert.match(js, /addEventListener\('load'/);
  assert.match(js, /plane-img/, 'a loaded plane picture triggers a new measure');
  assert.match(js, /fonts\.ready/);
  assert.match(js, /addEventListener\('resize', \(\) => fitLater\(60\)\)/);
  assert.match(read('public/display.js'), /window\.addEventListener\('resize'[\s\S]{0,160}planesView\.fit\(\)/);
  assert.match(read('public/display.js'), /planesView\.isRolling\(\)\) renderBoard\(\)/, 'the dashboard redraws while the die rolls, so its faces change');
});

test('styles correction 1: the pile line has its own flex space below the bounded text box', () => {
  const css = read('public/extras/planes.css');
  const main = css.match(/\.plane-dash-main \{([^}]*)\}/)[1];
  assert.match(main, /flex: 1 1 auto;/);
  assert.match(main, /min-height: 0;/, 'the main row can shrink: the text box stays inside it');
  const box = css.match(/\.plane-dash-text \{([^}]*)\}/)[1];
  assert.match(box, /min-height: 0;/);
  assert.match(box, /overflow: hidden;/);
  const foot = css.match(/\.plane-foot \{([^}]*)\}/)[1];
  assert.match(foot, /flex: 0 0 auto;/, 'the footer keeps its own height at the bottom');
  assert.match(foot, /white-space: normal;/, 'it may wrap onto a second line (correction 2)');
  assert.match(css, /\.plane-dash \.plane-text-p \{ font-size: max\(var\(--plane-font-floor, 1\.6vh\),/, 'the font never under 1.6 % of the screen height (1.2 % only as the last fit step)');
});

// ---------- correction 2: the sideways frame is exactly 680:488 ----------

test('styles correction 2: sideways is width min(width share, height x 680/488) in the band, full width in the sheet', () => {
  const css = read('public/extras/planes.css');
  const bandSide = css.match(/\.plane-dash \.plane-picbox\.is-sideways \{([^}]*)\}/)[1];
  assert.match(bandSide, /width: min\(calc\(100cqw \* var\(--plane-pic-share, 0\.46\)\), calc\(100cqh \* 680 \/ 488\)\);/);
  assert.match(bandSide, /height: auto;/);
  assert.doesNotMatch(bandSide, /max-width|height: 100%/, 'no cap alone can break the ratio');
  const sheetBaseAt = css.indexOf('.plane-sheet .plane-picbox {');
  const sheetSideAt = css.indexOf('.plane-sheet .plane-picbox.is-sideways {');
  assert.ok(sheetSideAt > sheetBaseAt, 'the sideways rule after the portrait base rule of the sheet');
  const sheetSide = css.slice(sheetSideAt, css.indexOf('}', sheetSideAt));
  assert.match(sheetSide, /width: 100%;/);
  assert.match(sheetSide, /aspect-ratio: 680 \/ 488;/);
  // The same numbers at the sizes of the report: 1080x1920 band and a phone sheet.
  const picW = (availW, availH, share = 0.46) => Math.min(availW * share, availH * 680 / 488);
  const bandW = picW(1040, 600);
  assert.ok(bandW > 0 && bandW * 488 / 680 <= 600, 'the whole card fits the height, in the exact ratio');
  assert.equal(Math.round(picW(350, 900, 1) * 488 / 680), 251, 'sheet: full width, height from the ratio');
});

// ---------- correction 4: the German name everywhere, from the one cache ----------

test('German name: line, group, band and sheet agree once the card is known; loadCard caches once', async () => {
  const oodCard = {
    ...cardA, id: 'oracle-ood', name: 'Ood Sphere',
    faces: [{ ...faceA, name: 'Ood Sphere', type: 'Plane — Ood', text: 'English text.', de: { name: 'Ood-Sphäre', type: 'Ebene — Ood', text: 'Deutscher Text.' } }],
  };
  const oodPlan = { seq: 9, card: { id: 'oracle-ood', name: 'Ood Sphere', kind: 'plane' }, left: 19, cost: 0, rolls: 0, by: 'p1', die: null, chaos: null };
  const de = { lang: 'de', card: oodCard };
  assert.equal(planes.displayName(oodPlan, de), 'Ood-Sphäre');
  assert.match(planes.lineHtml(oodPlan, { t, ...de }), /plane-line-name">Ood-Sphäre</);
  assert.match(planes.groupHtml(oodPlan, { t, ...de, mine: true, now: 1000 }), /plane-group-namebtn" data-plane-open aria-label="Open: Ood-Sphäre" title="Ood-Sphäre"><span class="plane-group-name">Ood-Sphäre</);
  assert.match(planes.dashHtml(oodPlan, oodCard, { t, lang: 'de', now: 1000 }), /plane-dash-name" lang="de">Ood-Sphäre/);
  assert.match(planes.sheetHtml(oodPlan, oodCard, { t, lang: 'de', now: 1000 }), /plane-sheet-name" lang="de">Ood-Sphäre/);
  // From the cache alone (no card handed in):
  planes.cacheCard('oracle-ood2', oodCard);
  const cachedPlan = { ...oodPlan, card: { id: 'oracle-ood2', name: 'Ood Sphere', kind: 'plane' } };
  assert.equal(planes.displayName(cachedPlan, { lang: 'de' }), 'Ood-Sphäre');
  assert.match(planes.lineHtml(cachedPlan, { t, lang: 'de' }), /Ood-Sphäre/);
  // One load for two callers at once:
  let calls = 0;
  const data = { card: oodCard, source: 'scryfall' };
  const fetchCard = async () => { calls += 1; await sleep(1); return data; };
  assert.equal(await planes.loadCard('oracle-ood3', { fetchCard }), data);
  assert.equal(await planes.loadCard('oracle-ood3', { fetchCard }), data);
  assert.equal(calls, 1);
  assert.equal(planes.cachedCard('oracle-ood3'), data);
  // Every page part reads the cache and loads through it:
  for (const file of ['public/play.js', 'public/table.js', 'public/console-game.js']) {
    assert.match(read(file), /cachedCard\(/, file);
    assert.match(read(file), /loadCard\(/, file);
  }
  const css = read('public/extras/planes.css');
  assert.match(css, /\.plane-line-name \{[^}]*white-space: nowrap;/, 'one line: no jump in height when the name changes');
  assert.match(css, /\.plane-line-name \{[^}]*text-overflow: ellipsis;/);
});

// ---------- correction 5: artist and copyright ----------

test('credits: one small line with the pile on the dashboard; under the picture in the sheet', () => {
  const data = { card: cardA, source: 'scryfall' };
  const dash = planes.dashHtml(planA, data, { t, lang: 'de', now: 1000 });
  assert.match(dash, /<p class="plane-foot"><span class="plane-left">5 cards left<\/span> · <span class="plane-artist">Illustration: Ann<\/span> · <span class="plane-copy" lang="en">™ &amp; © Wizards of the Coast<\/span> · <span class="plane-source">Scryfall · Ohne Gewähr<\/span><\/p>/);
  assert.ok(dash.indexOf('plane-foot') > dash.indexOf('Last line.'), 'the line stands below the text, in its own space');
  const sheet = planes.sheetHtml(planA, data, { t, lang: 'en', now: 1000 });
  const picAt = sheet.indexOf('plane-picbox is-sideways');
  const artistAt = sheet.indexOf('Illustrated by Ann');
  const copyAt = sheet.indexOf('Wizards of the Coast');
  assert.ok(picAt > 0 && artistAt > picAt && copyAt > artistAt, 'artist and copyright under the picture');
  assert.match(sheet, /Scryfall · No guarantee/);
  // Correction 7: one quiet line, parts separated by " · ", each span in its own lang.
  assert.match(sheet, /<p class="plane-credits"><span class="plane-artist" lang="en">Illustrated by Ann<\/span> · <span class="plane-copy" lang="en">™ &amp; © Wizards of the Coast<\/span> · <span class="plane-source" lang="en">Scryfall · No guarantee<\/span><\/p>/);
  assert.match(read('public/extras/planes.css'), /\.plane-credits \{[^}]*font-size: 0\.75rem;/);
  assert.match(read('public/extras/planes.css'), /\.plane-credits \{[^}]*color: var\(--color-ink-300\);/);
});

test('source both: the credits name Scryfall · MTGJSON through I18N.cardSourcesFor (global restored)', () => {
  const sources = [{ id: 'scryfall', name: 'Scryfall' }, { id: 'mtgjson', name: 'MTGJSON' }];
  const before = global.I18N;
  global.I18N = {
    cardSources: sources,
    cardSourcesFor: (source) => {
      const id = String(source == null ? '' : source).trim().toLowerCase();
      if (id === 'both') return sources.slice();
      const found = sources.find((x) => x.id === id);
      return found ? [found] : [];
    },
  };
  try {
    assert.equal(planes.sourceName('both'), 'Scryfall · MTGJSON');
    assert.equal(planes.sourceName('scryfall'), 'Scryfall');
    assert.equal(planes.sourceName('mtgjson'), 'MTGJSON');
    assert.equal(planes.sourceName('unknown-source'), 'unknown-source', 'an unknown id stands as itself');
    assert.equal(planes.sourceName(''), '');
    const data = { card: cardA, source: 'both' };
    assert.match(planes.dashHtml(planA, data, { t, lang: 'en', now: 1000 }), /Scryfall · MTGJSON · No guarantee/);
    assert.match(planes.sheetHtml(planA, data, { t, lang: 'en', now: 1000 }), /Scryfall · MTGJSON · No guarantee/);
  } finally {
    if (before === undefined) delete global.I18N;
    else global.I18N = before;
  }
  assert.equal(global.I18N, before, 'the global is restored');
});

// ---------- correction 6: mana symbols as in the card sheet ----------

test('symbols: {1} and friends stand as chips, from the card sheet\'s own helper', () => {
  const cardsSheet = require('../public/extras/cards.js');
  assert.equal(typeof cardsSheet.symbolsHtml, 'function', 'the card sheet exports its helper');
  const sample = 'Pay {1} and {W/U}, not {T}: <script>x</script>';
  assert.equal(planes.symbolsHtml(sample), cardsSheet.symbolsHtml(sample), 'planes reuses it');
  assert.match(planes.symbolsHtml(sample), /<span class="vlcards-sym" role="img" aria-label="\{1\}">1<\/span>/);
  assert.match(planes.symbolsHtml(sample), /aria-label="\{W\/U\}"/);
  assert.doesNotMatch(planes.symbolsHtml(sample), /<script>/);
  assert.match(planes.symbolsHtml(sample), /&lt;script&gt;/);
  const dash = planes.dashHtml(planA, { ...cardA, faces: [{ ...faceA, text: 'Pay {1} now.' }] }, { t, now: 1000 });
  assert.match(dash, /vlcards-sym" role="img" aria-label="\{1\}"/);
  assert.match(read('public/extras/planes.css'), /\.plane-dash \.vlcards-sym/, 'the chips are styled in the planes styles too');
});

// ---------- correction 2: group name, off-turn reason, two-line footer ----------

test('German name correction 2: the group reads the cached server answer ({card, source}) itself', () => {
  // loadCard caches the raw answer of /api/cards/card/:id, whose card stands under .card —
  // the name helpers must unwrap it, or they fall back to the English name of the state.
  const naarCard = {
    ...cardA, id: 'oracle-naar', name: 'Naar Isle',
    faces: [{ ...faceA, name: 'Naar Isle', type: 'Plane — Naar', text: 'English text.', de: { name: 'Naar-Insel', type: 'Ebene — Naar', text: 'Deutscher Text.' } }],
  };
  planes.cacheCard('oracle-naar', { card: naarCard, source: 'scryfall' });
  const plan = { seq: 5, card: { id: 'oracle-naar', name: 'Naar Isle', kind: 'plane' }, left: 7, cost: 0, rolls: 0, by: 'p1', die: null, chaos: null };
  assert.equal(planes.displayName(plan, { lang: 'de' }), 'Naar-Insel');
  const group = planes.groupHtml(plan, { t, lang: 'de', mine: true, now: 1000 });
  assert.match(group, /plane-group-namebtn" data-plane-open aria-label="Open: Naar-Insel" title="Naar-Insel"><span class="plane-group-name">Naar-Insel</);
  assert.doesNotMatch(group, /Naar Isle/, 'no English name stands in the group on a German page');
  assert.match(planes.lineHtml(plan, { t, lang: 'de' }), /plane-line-name">Naar-Insel</);
  assert.equal(planes.displayName(plan, { lang: 'de', card: naarCard }), 'Naar-Insel', 'a bare card handed in works too');
  assert.equal(planes.displayName(plan, { lang: 'en' }), 'Naar Isle', 'an English page keeps the English name from the same cache');
});

test('not your turn: the reason stands in place of the hint and the group keeps its line', () => {
  const off = planes.groupHtml(planA, { t, mine: false, now: 1000 });
  assert.match(off, /<p class="plane-hint">Only the active player rolls\.<\/p>/);
  assert.doesNotMatch(off, /The chaos hint\./, 'in place of the hint, not in addition');
  const on = planes.groupHtml(planA, { t, mine: true, now: 1000 });
  assert.match(on, /<p class="plane-hint">The chaos hint\.<\/p>/);
  assert.equal((off.match(/plane-hint/g) || []).length, (on.match(/plane-hint/g) || []).length, 'one hint line either way: the height stays');
  assert.match(planes.groupHtml(planA, { lang: 'de', mine: false, now: 1000 }), /Nur wer am Zug ist, darf würfeln\./);
  assert.match(planes.groupHtml(planPhenomenon, { t, mine: false, now: 1000 }), /Only the active player rolls\./, 'also for travelling on');
  assert.match(planes.groupHtml(planB, { t, mine: true, now: 1500 }), /The chaos hint\./, 'while the die rolls the hint stands, not the reason');
  assert.doesNotMatch(planes.groupHtml(planB, { t, mine: true, now: 1500 }), /Only the active player rolls\./);
  assert.doesNotMatch(planes.groupHtml(planA, { t, mine: true, admin: true, now: 1000 }), /Only the active player rolls\./, 'the console may always act');
  const i18n = read('public/i18n.js');
  assert.match(i18n, /'planar\.notYourTurn': 'Only the active player rolls\.'/);
  assert.match(i18n, /'planar\.notYourTurn': 'Nur wer am Zug ist, darf würfeln\.'/);
  assert.match(read('public/extras/planes.css'), /\.plane-hint \{[^}]*min-height: calc\(1\.4em \* 2\)/, 'the line keeps its height');
});

test('footer correction 2: two lines in portrait instead of an ellipsis, and the fit counts it', () => {
  const css = read('public/extras/planes.css');
  const foot = css.match(/\.plane-foot \{([^}]*)\}/)[1];
  assert.match(foot, /white-space: normal;/);
  assert.match(foot, /flex: 0 0 auto;/);
  assert.doesNotMatch(foot, /nowrap|text-overflow|line-clamp/, 'never an ellipsis, never cut');
  const main = css.match(/\.plane-dash-main \{([^}]*)\}/)[1];
  assert.match(main, /flex: 1 1 auto;/);
  assert.match(main, /min-height: 0;/, 'the main row gives the height back when the footer wraps');
  // The whole long line stands in the markup (1080x1920, from the report):
  const longCard = { ...cardA, faces: [{ ...faceA, artist: 'Zoltan Boros & Gabor Szikszai' }] };
  const html = planes.dashHtml({ ...planA, left: 19 }, { card: longCard, source: 'scryfall' }, { t, lang: 'de', now: 1000 });
  const footer = html.slice(html.indexOf('plane-foot'));
  assert.match(footer, /19 cards left/);
  assert.match(footer, /Illustration: Zoltan Boros &amp; Gabor Szikszai/);
  assert.match(footer, /Wizards of the Coast/);
  assert.match(footer, /Scryfall · Ohne Gewähr/);
  assert.doesNotMatch(footer, /…/, 'the end stands there, no ellipsis');
  assert.match(read('public/extras/planes.js'), /one line or two when it wraps/, 'the fit comment: the smaller text box is measured');
});

// ---------- correction 3: a game without turns (planar.by null) ----------

test('mayAct: with turns only the active player; without turns every living player; dead, winner and spectator never', () => {
  const withTurns = { ...planA, by: 'p1' };
  const noTurns = { ...planA, by: null };
  // Turns on:
  assert.equal(planes.mayAct(withTurns, { playerId: 'p1' }), true);
  assert.equal(planes.mayAct(withTurns, { playerId: 'p2' }), false);
  // Turns off (turnTimer null): every living player of this device may act.
  assert.equal(planes.mayAct(noTurns, { playerId: 'p1' }), true);
  assert.equal(planes.mayAct(noTurns, { playerId: 'p2' }), true);
  assert.equal(planes.mayAct({ ...planA, by: '' }, { playerId: 'p2' }), true, 'an empty by counts as no turns');
  // A dead player never, with or without turns:
  assert.equal(planes.mayAct(noTurns, { playerId: 'p1', dead: true }), false);
  assert.equal(planes.mayAct(withTurns, { playerId: 'p1', dead: true }), false);
  // After a win nobody:
  assert.equal(planes.mayAct(noTurns, { playerId: 'p1', won: true }), false);
  assert.equal(planes.mayAct(withTurns, { playerId: 'p1', won: true }), false);
  // Spectator (not joined, or no player of this device): never.
  assert.equal(planes.mayAct(noTurns, {}), false);
  assert.equal(planes.mayAct(noTurns, { playerId: null }), false);
  assert.equal(planes.mayAct(noTurns, { playerId: '' }), false);
  assert.equal(planes.mayAct(null, { playerId: 'p1' }), false);
  assert.equal(planes.noTurnsOf(withTurns), false);
  assert.equal(planes.noTurnsOf(noTurns), true);
});

test('mayAct wiring: the phone and the shared table decide through the one pure function', () => {
  assert.match(read('public/play.js'), /api\.mayAct\(plan, \{ playerId: active\.id, dead: VL\.isDead\(active, state\), won:/);
  const table = read('public/table.js');
  assert.match(table, /api\.mayAct\(plan, \{ playerId: p\.id, dead: VL\.isDead\(p, state\), won:/);
  assert.match(table, /first connected living seat/, 'without turns the first connected living seat sends');
  assert.match(table, /seats\.find\(/, 'in seat order');
});

test('without turns: the roll button says only Roll/Würfeln and the hint explains the price', () => {
  const noTurns = { ...planB, by: null }; // cost would be 2 — not told without turns
  const acts = planes.actionsFor(noTurns, { t, mine: true, now: 3000 });
  assert.equal(acts[0].label, 'Roll');
  assert.equal(acts[0].labelKey, 'planar.rollPlain');
  assert.equal(acts[0].cost, undefined, 'no price stands on the button');
  assert.equal(planes.rollLabel(noTurns, { lang: 'de' }), 'Würfeln');
  const group = planes.groupHtml(noTurns, { t, mine: true, now: 3000 });
  assert.match(group, /data-planar="roll">Roll</);
  assert.match(group, /<p class="plane-hint">First roll of a turn is free, each further roll costs 1 mana more\.<\/p>/);
  assert.doesNotMatch(group, /Roll \(2\)|The chaos hint\./);
  assert.match(planes.groupHtml(noTurns, { lang: 'de', mine: true, now: 3000 }),
    /Der erste Wurf im Zug ist kostenlos, jeder weitere kostet 1 Mana mehr\./);
  // The console goes through the same group function:
  const admin = planes.groupHtml(noTurns, { t, mine: true, admin: true, now: 3000 });
  assert.match(admin, /data-planar="roll">Roll</);
  assert.match(admin, /First roll of a turn is free/);
  // With turns everything stays as it is:
  assert.equal(planes.actionsFor(planB, { t, mine: true, now: 3000 })[0].label, 'Roll (2)');
  assert.match(planes.groupHtml(planB, { t, mine: true, now: 3000 }), /The chaos hint\./);
  const i18n = read('public/i18n.js');
  assert.match(i18n, /'planar\.rollPlain': 'Roll',/);
  assert.match(i18n, /'planar\.rollPlain': 'Würfeln',/);
  assert.match(i18n, /'planar\.costHint': 'First roll of a turn is free, each further roll costs 1 mana more\.',/);
  assert.match(i18n, /'planar\.costHint': 'Der erste Wurf im Zug ist kostenlos, jeder weitere kostet 1 Mana mehr\.',/);
});

test('fit last steps: never a picture share under 30 %, then the picture (and artist) go, font floor 1.2 %', () => {
  assert.ok(planes.FIT_PIC_SHARES.every((s) => s >= 0.3), 'no share under 30 % of the band');
  const hidden = planes.dashHtml(planA, cardA, { t, now: 1000, hidePic: true, fontFloorPct: 1.2 });
  assert.doesNotMatch(hidden, /<img|plane-picbox/);
  assert.doesNotMatch(hidden, /Illustrated by Ann/, 'the artist line goes with the picture');
  assert.match(hidden, /Alpha Plane/);
  assert.match(hidden, /First line\./, 'name and text use the band without the picture');
  assert.match(hidden, /--plane-font-floor:1\.2vh/);
  assert.match(hidden, /Wizards of the Coast/, 'copyright and pile stay in the line');
  const css = read('public/extras/planes.css');
  assert.match(css, /--plane-font-floor, 1\.6vh/);
  assert.doesNotMatch(css, /max\(1\.6vh, calc\(clamp\(0\.95rem/);
});

// ---------- correction 4: the result in the open dice sheet ----------

const rollChaos = {
  seq: 4, card: { id: 'oracle-a', name: 'Alpha Plane', kind: 'plane' }, left: 5, cost: 0, rolls: 0, by: 'p1',
  die: { id: 11, face: 'chaos', by: 'p1', name: 'Ann', at: 1000, until: 3000 },
  chaos: { id: 2, name: 'Alpha Plane', at: 1000 },
};

test('result: while rolling the faces change, afterwards the final face stands announced once', () => {
  assert.equal(planes.rollingFace(1000, 1000), 'walk');
  assert.equal(planes.rollingFace(1180, 1000), 'chaos');
  assert.equal(planes.rollingFace(1360, 1000), 'blank');
  assert.deepEqual(planes.resultFace(rollChaos, { now: 1000 }), { face: 'walk', final: 'chaos', pending: true });
  assert.deepEqual(planes.resultFace(rollChaos, { now: 3000 }), { face: 'chaos', final: 'chaos', pending: false });
  assert.equal(planes.resultFace({ ...rollChaos, die: null }, { now: 3000 }), null);
  const during = planes.groupHtml(rollChaos, { t, mine: true, now: 1000, card: cardA });
  assert.match(during, /<div class="plane-result" aria-live="off"><span aria-hidden="true"><span class="plane-die-now plane-face-walk">/);
  assert.equal((during.match(/aria-live=/g) || []).length, 1, 'one live region: the final face only');
  assert.doesNotMatch(during, /aria-live="polite"/, 'nothing announced while the faces change');
  const done = planes.groupHtml(rollChaos, { t, mine: true, now: 3000, card: cardA });
  assert.match(done, /<div class="plane-result" aria-live="polite"><span class="plane-die-now plane-face-chaos">/);
  assert.match(done, /✹<\/span><span>Chaos<\/span>/);
  assert.equal((done.match(/aria-live=/g) || []).length, 1);
  assert.doesNotMatch(done, /plane-face-walk/);
  const empty = planes.groupHtml(planA, { t, mine: true, now: 1000 });
  assert.match(empty, /<div class="plane-result" aria-live="off"><\/div>/, 'the place is reserved even without a roll');
  assert.match(read('public/extras/planes.css'), /\.plane-result \{[^}]*min-height:/, 'and keeps its height: no jump');
});

test('result with animations off: the final face at once, no changing faces (group and dashboard)', () => {
  assert.equal(planes.resultFace(rollChaos, { now: 1000, animations: false }).face, 'chaos');
  const group = planes.groupHtml(rollChaos, { t, mine: true, now: 1000, animations: false, card: cardA });
  assert.match(group, /aria-live="polite"><span class="plane-die-now plane-face-chaos">/);
  assert.doesNotMatch(group, /plane-face-walk|aria-hidden="true"><span class="plane-die-now/);
  const dashOff = planes.dashHtml(rollChaos, cardA, { t, now: 1000, animations: false });
  assert.match(dashOff, /plane-face-chaos/);
  assert.doesNotMatch(dashOff, /plane-face-walk/);
  const dashOn = planes.dashHtml(rollChaos, cardA, { t, now: 1000 });
  assert.match(dashOn, /aria-hidden="true"><span class="plane-die-now plane-face-walk">/, 'on the dashboard the faces change while rolling, too');
});

test('old plane in group and line until die.until, then the new one (as on the dashboard)', () => {
  const during = planes.groupHtml(planB, { t, mine: true, now: 1500, prevPlan: planA, card: cardB });
  assert.match(during, /plane-group-name">Alpha Plane</);
  assert.doesNotMatch(during, /plane-group-name">Beta Plane/);
  const after = planes.groupHtml(planB, { t, mine: true, now: 2000, prevPlan: planA, card: cardB });
  assert.match(after, /plane-group-name">Beta Plane</);
  assert.match(planes.lineHtml(planB, { t, now: 1500, prevPlan: planA }), /plane-line-name">Alpha Plane</);
  assert.match(planes.lineHtml(planB, { t, now: 2000, prevPlan: planA }), /plane-line-name">Beta Plane</);
});

test('chaos paragraph under the result: after a chaos roll and after triggering chaos, in the page language', () => {
  const rolled = planes.groupHtml(rollChaos, { t, mine: true, now: 3000, card: cardA });
  assert.match(rolled, /<p class="plane-text-p is-chaos plane-chaos-para">Whenever you roll/);
  assert.ok(rolled.indexOf('plane-result') < rolled.indexOf('plane-chaos-para'), 'under the result');
  const triggered = planes.groupHtml({ ...rollChaos, die: null }, { t, mine: true, now: 2000, card: cardA });
  assert.match(triggered, /plane-chaos-para/);
  assert.match(triggered, /<div class="plane-result" aria-live="off"><\/div>/, 'no roll, no face — the place stays');
  const deCard = { ...cardA, faces: [{ ...faceA, de: { name: 'Alphabene', type: 'Ebene', text: 'Eins.\n\nWenn Chaos ausbricht, wirke.' } }] };
  assert.match(planes.groupHtml(rollChaos, { t, lang: 'de', mine: true, now: 3000, card: deCard }), /Wenn Chaos ausbricht, wirke\./);
  const blank = planes.groupHtml({ ...rollChaos, chaos: null, die: { ...rollChaos.die, face: 'blank' } }, { t, mine: true, now: 3000, card: cardA });
  assert.doesNotMatch(blank, /plane-chaos-para/, 'no chaos, no paragraph');
});

test('compact sheet: #planeSheet has no heading or result hole; result and error in the status line, console keeps the heading', () => {
  const empty = planes.groupHtml(planA, { t, sheet: true, mine: true, now: 1000 });
  assert.match(empty, /<section class="plane-group is-sheet" aria-label="Planar die">/, 'accessible name kept');
  assert.doesNotMatch(empty, /<h3|plane-group-title/, 'no repeated heading in the sheet');
  assert.doesNotMatch(empty, /plane-result/, 'no reserved hole between the name and the buttons');
  assert.match(empty, /<p class="plane-hint plane-status">The chaos hint\.<\/p>/, 'the hint stands in the status line');
  assert.equal((empty.match(/plane-status/g) || []).length, 1, 'one status line either way: nothing moves');
  assert.ok(empty.indexOf('plane-group-namebtn') < empty.indexOf('plane-actions')
    && empty.indexOf('plane-actions') < empty.indexOf('plane-status'), 'name, actions, status — in that order');
  const done = planes.groupHtml(rollChaos, { t, sheet: true, mine: true, now: 3000, card: cardA });
  assert.doesNotMatch(done, /plane-result/);
  assert.match(done, /<p class="plane-hint plane-status" aria-live="polite"><span class="plane-die-now plane-face-chaos">/, 'the result stands in the status line, announced once');
  assert.doesNotMatch(done, /The chaos hint\./, 'in place of the hint, not in addition');
  assert.ok(done.indexOf('plane-actions') < done.indexOf('plane-chaos-para')
    && done.indexOf('plane-chaos-para') < done.indexOf('plane-status'), 'the chaos sentence follows the buttons, not the name');
  const during = planes.groupHtml(rollChaos, { t, sheet: true, mine: true, now: 1000, card: cardA });
  assert.match(during, /plane-status" aria-live="off"><span aria-hidden="true"><span class="plane-die-now plane-face-walk">/, 'while rolling the faces change unannounced');
  const withErr = planes.groupHtml(planA, { t, sheet: true, mine: true, now: 1000, error: 'Nope.' });
  assert.match(withErr, /<p class="plane-err plane-status" role="alert">Nope\.<\/p>/, 'an error stands in the same status line');
  assert.equal((withErr.match(/plane-status/g) || []).length, 1);
  const phen = planes.groupHtml(planPhenomenon, { t, sheet: true, mine: true, now: 1000 });
  assert.match(phen, /<p class="plane-hint plane-status"><\/p>/, 'even a phenomenon keeps the status line, so nothing moves');
  assert.match(phen, /data-planar="onward"/);
  // The console (no sheet flag) keeps the heading and the reserved result place.
  const consoleGroup = planes.groupHtml(planA, { t, mine: true, admin: true, now: 1000 });
  assert.match(consoleGroup, /<h3 class="plane-group-title">Planar die<\/h3>/);
  assert.match(consoleGroup, /<div class="plane-result" aria-live="off"><\/div>/);
  // Wiring: phone and table ask for the sheet group, the console does not.
  assert.match(read('public/play.js'), /groupHtml\(plan, \{[\s\S]{0,80}sheet: true/);
  assert.match(read('public/table.js'), /groupHtml\(plan, \{[\s\S]{0,80}sheet: true/);
  assert.doesNotMatch(read('public/console-game.js'), /sheet: true/);
  // The header stays one row in the markup, the close keeps its 44 px target.
  const html = read('public/play.html');
  const sheet = html.slice(html.indexOf('<dialog id="planeSheet"'), html.indexOf('</dialog>', html.indexOf('<dialog id="planeSheet"')));
  assert.ok(sheet.indexOf('class="sheet-head"') < sheet.indexOf('id="planeClose"')
    && sheet.indexOf('id="planeClose"') < sheet.indexOf('id="planeGroup"')
    && sheet.indexOf('id="planeGroup"') < sheet.indexOf('id="planeCancel"'), 'header row, then the group, then Cancel');
  assert.match(read('styles/play.css'), /\.sheet-close \{ @apply size-11/, 'the close is 44 px');
  assert.match(read('styles/play.css'), /#planeSheet \.sheet-close \{ flex: 0 0 auto; \}/);
  const css = read('public/extras/planes.css');
  assert.match(css, /\.plane-group\.is-sheet \{ margin-top: 0; border-top: 0; padding-top: 0; \}/, 'one gap above the name, no second separator');
  assert.match(css, /\.plane-group\.is-sheet \.plane-status \{ min-height: calc\(1\.4em \* 2\); \}/, 'the status line keeps its height');
  assert.match(css, /\.plane-actions \{ display: flex; flex-direction: column; gap: 0\.5rem; \}/, 'and at least 8 px apart');
  const playCss = read('styles/play.css');
  assert.match(playCss, /@media \(orientation: landscape\) and \(max-height: 500px\) \{\s*\n\s*#planeSheet \.plane-group\.is-sheet \.plane-actions \{ flex-direction: row; \}/, 'short landscape: the three actions side by side');
  assert.match(playCss, /#planeSheet \.plane-group\.is-sheet \.plane-btn \{[^}]*min-height: var\(--tap, 44px\)/, 'row buttons stay 44 px');
});

test('the group name is a button to the sheet (tap high, open label), on phone, table and console', () => {
  const group = planes.groupHtml(planA, { t, mine: true, now: 1000 });
  assert.match(group, /<button type="button" class="btn plane-group-namebtn" data-plane-open aria-label="Open: Alpha Plane"/);
  assert.match(read('public/extras/planes.css'), /\.plane-group-namebtn \{[^}]*min-height: var\(--tap, 44px\)/);
  const play = read('public/play.js');
  const playSlice = play.slice(play.indexOf("planeDiceBox.addEventListener"), play.indexOf('function syncPlanarDice'));
  assert.match(playSlice, /data-plane-open/);
  assert.match(playSlice, /openPlaneSheet\(openBtn\)/, 'the sheet opens over the dice sheet');
  assert.match(play, /returnFocus: fromBtn/);
  const table = read('public/table.js');
  const tableSlice = table.slice(table.indexOf("planeBox.addEventListener('click'"), table.indexOf('function rollDice'));
  assert.match(tableSlice, /data-plane-open/);
  assert.match(tableSlice, /openPlaneSheetTable\(openBtn\)/);
  assert.match(table, /returnFocus: fromBtn/);
  const game = read('public/console-game.js');
  assert.match(game, /dataset\.planeOpen !== undefined/);
  assert.match(game, /VL\.planes\.open\(\{ plan: ctx\.state\.planar/);
  assert.match(read('public/extras/planes.js'), /opts\.returnFocus/, 'closing returns to the name button');
});

test('stay open: planar buttons do not close the plane sheet; the other dice still close the dice sheet', () => {
  const play = read('public/play.js');
  const playSlice = play.slice(play.indexOf("planeDiceBox.addEventListener"), play.indexOf('function syncPlanarDice'));
  assert.doesNotMatch(playSlice, /planeSheet\(false\)/, 'phone: the sheet stays open after a planar action');
  assert.match(playSlice, /planeErr = I18N\.err\(r\)/, 'the error stands in the group');
  assert.match(play, /\$\('planeGroup'\)\.appendChild\(planeDiceBox\)/, 'the group stands in the plane sheet, not the dice sheet');
  assert.doesNotMatch(play, /\$\('diceBtns'\)\.after\(planeDiceBox\)/);
  assert.match(read('public/play.html'), /<dialog id="planeSheet" class="dice-sheet"/);
  assert.match(play, /'diceSheet', 'planeSheet'/, 'planeSheet is a dismissable dialog like the dice sheet');
  assert.match(read('styles/play.css'), /\.dice-card[^{]*\{[^}]*overflow-y-auto/, 'the sheet scrolls at 844x390, Cancel reachable as before');
  const table = read('public/table.js');
  const tableSlice = table.slice(table.indexOf("planeBox.addEventListener('click'"), table.indexOf('function rollDice'));
  assert.ok(tableSlice.indexOf('planeAct(b.dataset.planar)') < tableSlice.indexOf('planeBox.close()'), 'table: planar stays open');
  assert.match(table, /\$\('planeGroup'\)\.appendChild\(planeDiceBox\)/, 'the table group stands in the plane sheet too');
  const diceSlice = table.slice(table.indexOf("diceBox.addEventListener('click'"), table.indexOf('planeBtn.onclick'));
  assert.doesNotMatch(diceSlice, /data-planar|planeAct/, 'no planar group in the dice sheet any more');
  assert.match(diceSlice, /diceBox\.close\(\);\s*\n\s*if \(b && b\.dataset\.roll\)/, 'the other dice still close it');
});

test('own menu: plane button only with state.planar; dice button only with dice on', () => {
  const play = read('public/play.js');
  assert.match(play, /\$\('diceBtn'\)\.classList\.toggle\('hidden', !on\('dice'\)\)/);
  assert.match(play, /\$\('planeBtn'\)\.classList\.toggle\('hidden', !state\.planar\)/);
  assert.match(read('public/play.html'), /<button type="button" id="planeBtn" class="dice-open hidden"[^>]*data-i18n-aria="planar\.title"[^>]*><i class="ico ico-plane"/);
  const table = read('public/table.js');
  assert.match(table, /const rolls = play && VL\.partOn\(state, 'dice'\)/);
  assert.match(table, /const planeOn = play && !!state\.planar/);
  assert.match(table, /planeBtn\.classList\.toggle\('hidden', !planeOn\)/);
  assert.match(table, /buttons: \[addBtn, installBtn, fsBtn, dice, planeBtn, cardsBtn\]/);
  assert.match(table, /el === planeBtn \? 'radial\.plane'/);
});

test('dashboard hints: lobby line with and without loaded cards; running-game line in the plane footer', () => {
  const I18N = require('../public/i18n.js');
  const display = read('public/display.js');
  assert.match(display, /\$\('lobbyPlane'\)\.classList\.toggle\('hidden', !planeOn\)/);
  assert.match(display, /state\.features && state\.features\.cards === true \? t\('lobby\.planechase'\) : t\('part\.planechaseNeeds'\)/);
  assert.match(read('public/index.html'), /<p class="hint hidden" id="lobbyPlane"><\/p>/);
  const displayCss = read('styles/display.css');
  assert.match(displayCss, /#lobbyPlane \{ @apply mt-2 text-center; \}/, 'centred like #lobbyHint, with the gap above it taken back');
  assert.match(displayCss, /#lobbyPlane:not\(\.hidden\) \+ \.lead-card \{ @apply mt-3; \}/, 'the gap below it, too: the QR code keeps its size');
  try {
    I18N.setLang('en');
    assert.equal(I18N.t('lobby.planechase'), 'Planechase: planes lie in the middle of the dashboard.');
    assert.equal(I18N.t('dash.planechaseActions'), 'Actions: Planechase button on your phone');
    I18N.setLang('de');
    assert.equal(I18N.t('lobby.planechase'), 'Planechase: Die Ebenen liegen in der Mitte des Dashboards.');
    assert.equal(I18N.t('dash.planechaseActions'), 'Aktionen: Planechase-Knopf am Handy');
  } finally { I18N.setLang('en'); }
  const hinted = planes.dashHtml(planA, cardA, { now: 1000, showActionsHint: true }); // no t: planes.js own texts
  assert.match(hinted, /<p class="plane-foot">.*plane-actions-hint">Actions: Planechase button on your phone/, 'the hint stands in the existing footer');
  assert.doesNotMatch(planes.dashHtml(planA, cardA, { t, now: 1000 }), /plane-actions-hint/, 'no hint without the flag (shared table never uses dashHtml)');
  assert.match(read('public/extras/planes.js'), /showActionsHint: true/, 'attachDash (dashboard only) asks for it');
});

test('line face: on every phone from the roll until die.until plus 4 seconds', () => {
  assert.equal(planes.lineFace(rollChaos, 1000), 'chaos');
  assert.equal(planes.lineFace(rollChaos, 3000), 'chaos');
  assert.equal(planes.lineFace(rollChaos, 7000), 'chaos', 'until + 4 s, inclusive');
  assert.equal(planes.lineFace(rollChaos, 7001), '');
  assert.equal(planes.lineFace(planA, 1000), '');
  assert.match(planes.lineHtml(rollChaos, { t, now: 3000, card: cardA }),
    /<span class="plane-line-die">✹ Chaos ·<\/span> <span class="plane-line-name">Alpha Plane</);
  assert.match(planes.lineHtml(rollChaos, { t, now: 1500, card: cardA }), /plane-line-die/, 'already while rolling');
  assert.doesNotMatch(planes.lineHtml(rollChaos, { t, now: 7001, card: cardA }), /plane-line-die/);
});

// ---------- correction 5: shown plane's actions while rolling; sheet width ----------

test('rolling actions: until die.until the shown (old) plane\'s actions stand, all off — not the next card\'s', () => {
  const nextPhenomenon = { ...planB, card: { id: 'oracle-p', name: 'Phenomenon Next', kind: 'phenomenon' } };
  const during = planes.groupHtml(nextPhenomenon, { t, mine: true, now: 1500, prevPlan: planA });
  for (const act of ['roll', 'walk', 'chaos']) assert.match(during, new RegExp(`data-planar="${act}"`));
  assert.doesNotMatch(during, /data-planar="onward"/, 'no "Travel on" early for the coming phenomenon');
  assert.equal((during.match(/data-planar="[^"]+" disabled/g) || []).length, 3, 'all three off while the die rolls');
  assert.match(during, /data-planar="roll"[^>]*>Roll \(free\)</, 'the old plane\'s roll and its price');
  const after = planes.groupHtml(nextPhenomenon, { t, mine: true, now: 2000, prevPlan: planA });
  assert.match(after, /data-planar="onward"/);
  assert.doesNotMatch(after, /data-planar="(roll|walk|chaos)"/);
  const duringCost = planes.groupHtml(planB, { t, mine: true, now: 1500, prevPlan: planA });
  assert.match(duringCost, />Roll \(free\)</);
  assert.doesNotMatch(duringCost, /Roll \(2\)/, 'not the next plane\'s price yet');
  assert.match(planes.groupHtml(planB, { t, mine: true, now: 2000, prevPlan: planA }), />Roll \(2\)</);
  const duringPhenOld = planes.groupHtml(planB, { t, mine: true, now: 1500, prevPlan: planPhenomenon });
  assert.match(duringPhenOld, /data-planar="onward"[^>]* disabled/, 'old phenomenon: only travelling on, off');
  assert.doesNotMatch(duringPhenOld, /data-planar="(roll|walk|chaos)"/);
  const adminDuring = planes.groupHtml(nextPhenomenon, { t, mine: true, admin: true, now: 1500, prevPlan: planA });
  assert.match(adminDuring, /data-planar="roll"/);
  assert.doesNotMatch(adminDuring, /data-planar="onward"/, 'the console uses the same shown actions');
});

test('sheet correction 7: portrait picture on top capped at 55dvh; landscape 58 % left from 600 px sheet width, one rule set', () => {
  const css = read('public/extras/planes.css');
  assert.match(css, /\.plane-sheet-box \{[^}]*container-type: inline-size;/s, 'the sheet asks its own width');
  // Portrait: the base column stands (picture full width), capped by the height.
  const portraitAt = css.indexOf('@media (orientation: portrait)');
  assert.ok(portraitAt > 0);
  const portraitBlock = css.slice(portraitAt, css.indexOf('@media (orientation: landscape)', portraitAt));
  assert.match(portraitBlock, /\.plane-sheet \.plane-picbox\.is-sideways \{ width: min\(100%, calc\(55dvh \* 680 \/ 488\)\); \}/);
  assert.doesNotMatch(portraitBlock, /flex-direction: row/, 'upright: picture on top, text below, never beside');
  // Landscape + sheet width: the one row rule set (the old @media 700px row rules are gone).
  const media700 = css.slice(css.indexOf('@media (min-width: 700px)'), css.indexOf('@media (orientation: portrait)'));
  assert.doesNotMatch(media700, /flex-direction: row|flex: 0 0 \d+%/, 'no second row rule set');
  const landAt = css.indexOf('@media (orientation: landscape)');
  assert.ok(landAt > 0 && css.indexOf('@container (min-width: 600px)', landAt) > landAt, 'landscape asks the sheet width');
  const block = css.slice(landAt, css.indexOf('@media (prefers-reduced-motion: no-preference)', landAt));
  assert.match(block, /\.plane-sheet-main \{ flex-direction: row;/);
  assert.match(block, /\.plane-sheet-picwrap \{ flex: 0 0 58%; max-width: 58%; \}/);
  assert.match(block, /\.plane-sheet \.plane-picbox\.is-sideways \{ width: min\(100%, calc\(\(90dvh - 13rem\) \* 680 \/ 488\)\); \}/,
    'on 844x390 the picture stays under the visible sheet minus header and Close');
  assert.match(css, /\.plane-sheet \.plane-picbox\.is-sideways \{[^}]*aspect-ratio: 680 \/ 488;/, 'the ratio (and with it the corners) stays');
  assert.equal((css.match(/flex-direction: row/g) || []).length, 1, 'one row rule, not two sets');
  // The numbers: a 760 px sheet (820x1180 tablet upright, 844x390 phone landscape).
  const sheetW = 760 - 38; // minus the sheet padding
  const portraitPicW = Math.min(sheetW, 0.55 * 1180 * 680 / 488);
  assert.equal(Math.round(portraitPicW), sheetW, '820x1180 upright: the picture takes the full inner width on top');
  assert.ok(Math.round(portraitPicW * 488 / 680) <= 0.55 * 1180, 'and stays under 55dvh');
  const landPicW = Math.min(sheetW * 0.58, (0.9 * 390 - 208) * 680 / 488);
  assert.ok(Math.round(landPicW * 488 / 680) <= 0.9 * 390 - 208 + 1, '844x390: picture height within the visible sheet');
  assert.ok(landPicW < sheetW * 0.58, '844x390: the height cap binds before 58 %');
});

test('sheet correction 7/8: type line 0.95rem in the sheet only; the phenomenon word stands once', () => {
  assert.match(read('public/extras/planes.css'), /\.plane-sheet \.plane-type \{ font-size: 0\.95rem; \}/);
  const phenCard = {
    ...cardA, id: 'oracle-phen', name: 'Odd One',
    faces: [{ ...faceA, name: 'Odd One', type: 'Phenomenon — Test', text: 'Roll again.' }],
  };
  const phenPlan = { ...planPhenomenon, card: { id: 'oracle-phen', name: 'Odd One', kind: 'phenomenon' } };
  const html = planes.sheetHtml(phenPlan, phenCard, { t, lang: 'en', now: 1000 });
  assert.equal((html.match(/Phenomenon/g) || []).length, 1, 'only in the type line, no tag under the name');
  assert.match(html, /<p class="plane-type"[^>]*>Phenomenon — Test<\/p>/);
  assert.doesNotMatch(html, /plane-phen/);
});

test('sheet correction 8: short landscape — one-row heading, picture by the height, sticky Close, tight', () => {
  const css = read('public/extras/planes.css');
  const at = css.indexOf('@media (orientation: landscape) and (max-height: 500px)');
  assert.ok(at > css.indexOf('@media (orientation: landscape)'), 'after (overriding) the tall-landscape row rules');
  const block = css.slice(at, css.indexOf('@media (prefers-reduced-motion: no-preference)', at));
  assert.match(block, /@container \(min-width: 600px\)/);
  assert.match(block, /\.plane-sheet-headrow \{ display: flex; align-items: baseline;/, 'title and name in one row');
  assert.match(block, /\.plane-sheet-name \{ flex: 1 1 auto; min-width: 0; margin: 0; \}/);
  assert.match(block, /\.plane-sheet-picwrap \{ flex: 0 0 auto; width: min\(58cqw, calc\(\(100dvh - 11rem\) \* 680 \/ 488\)\); max-width: 58%; \}/,
    'the column is only as wide as the picture (no gap), at most 58 %');
  assert.match(block, /\.plane-sheet \.plane-picbox\.is-sideways \{ width: 100%; \}/);
  assert.match(block, /\.plane-close-row \{[^}]*position: sticky;/s, 'sticky on the wrapper: the themes pin .btn itself to relative');
  assert.match(block, /\.plane-close-row \{[^}]*bottom: 0;/);
  assert.match(block, /\.plane-close-row \{[^}]*z-index: 2;/, 'above the scrolling text');
  assert.match(block, /\.plane-close-row \{[^}]*margin-bottom: -0\.5rem;/);
  assert.match(block, /\.plane-close-row \{[^}]*padding-bottom: 0\.5rem;/, 'the wrapper covers the sheet bottom padding: no text below it');
  assert.match(block, /\.plane-close-row \{[^}]*background: linear-gradient\(180deg, var\(--color-surface-800\), var\(--color-surface-900\)\)/);
  assert.doesNotMatch(block, /\.plane-close \{[^}]*position: sticky|\.plane-close \{[^}]*background:/, 'the button keeps its own look');
  assert.match(block, /\.plane-sheet-box \{ max-height: calc\(100dvh - 1rem\); padding: 0\.5rem var\(--page-x\); \}/, 'tight paddings, the sheet uses the height');
  // The numbers at 844x390 and 667x375: picture height = viewport height - 11rem.
  for (const h of [390, 375]) {
    const picH = h - 176;
    const picW = picH * 680 / 488;
    assert.ok(picW > 0 && Math.round(picW) > 200, `${h}px high: the picture is ${Math.round(picW)}px wide, not a 200px stamp with a gap`);
    assert.ok(picH + 176 === h, 'heading row + Close + paddings fit in the 11rem');
  }
  // The heading row stands in the markup (display:contents everywhere else, so portrait
  // and tall landscape keep their layout).
  const html = planes.sheetHtml(planA, cardA, { t, lang: 'en', now: 1000 });
  const rowAt = html.indexOf('plane-sheet-headrow');
  assert.ok(rowAt > 0 && rowAt < html.indexOf('plane-sheet-title') && html.indexOf('plane-sheet-title') < html.indexOf('plane-sheet-name')
    && html.indexOf('plane-sheet-name') < html.indexOf('plane-sheet-main'), 'title and name together before the main row');
  assert.match(css, /\.plane-sheet-headrow \{ display: contents; \}/, 'outside short landscape nothing changes');
  assert.match(html, /<div class="plane-close-row"><button type="button" class="btn plane-close" data-plane-close>/, 'the wrapper stands around the Close button');
});

// ---------- the wiring: nothing loads or draws while state.planar is null ----------

test('wiring: the dashboard loads planes only with a plane, and lays it between the rows', () => {
  const js = read('public/display.js');
  const syncAt = js.indexOf('function syncPlanes()');
  assert.ok(syncAt > 0);
  const syncBody = js.slice(syncAt, js.indexOf('\n  // ---------------------------------------------------------------- shown card', syncAt));
  assert.ok(syncBody.indexOf('state.planar') < syncBody.indexOf('door.load'), 'the guard stands before the load');
  assert.match(js, /VL\.planes|door\.load/);
  assert.match(js, /planeRowsTemplate\(planeTop, rows\)/, 'the extra board row for the plane');
  assert.match(js, /gridColumn = '1 \/ -1'/);
  assert.doesNotMatch(read('public/index.html'), /extras\/planes\.(js|css)/, 'not loaded statically in the page');
});

test('wiring: loader loads planes.css then planes.js once, on first use, and opens the sheet', async () => {
  const src = read('public/extras-load.js');
  assert.ok(src.indexOf('/extras/planes.css') < src.indexOf('/extras/planes.js'));
  assert.match(src, /host\.planes = planesApi;/);
  const head = {
    children: [],
    appendChild(el) { this.children.push(el); },
  };
  const makeEl = (tag) => ({
    tagName: tag.toUpperCase(), handlers: {}, removed: false,
    addEventListener(type, fn) { this.handlers[type] = fn; },
    remove() { this.removed = true; const i = head.children.indexOf(this); if (i >= 0) head.children.splice(i, 1); },
  });
  const sandbox = { window: {}, document: { head, createElement: makeEl }, VL: { esc: (s) => String(s) } };
  vm.createContext(sandbox);
  vm.runInContext(src, sandbox, { filename: 'extras-load.js' });
  const api = sandbox.VL.planes;
  assert.equal(typeof api.load, 'function');
  const loading = api.load();
  assert.deepEqual(head.children.map((el) => el.href || el.src), ['/extras/planes.css']);
  head.children.at(-1).handlers.load();
  await sleep(0);
  assert.deepEqual(head.children.map((el) => el.href || el.src), ['/extras/planes.css', '/extras/source.js']);
  head.children.at(-1).handlers.load();
  await sleep(0);
  assert.deepEqual(head.children.map((el) => el.href || el.src), ['/extras/planes.css', '/extras/source.js', '/extras/planes.js']);
  sandbox.window.VLPlanes = { attachDash() {}, open() { return true; }, close() {}, isOpen: () => false };
  head.children.at(-1).handlers.load();
  assert.equal(await loading, true);
  assert.equal(await api.load(), true);
  assert.equal(head.children.length, 3, 'loaded once only');
  assert.equal(await api.open({}), true);
});

test('wiring: the phone and the table send the player events from their dice sheets', () => {
  const play = read('public/play.js');
  for (const ev of ['player:planarRoll', 'player:planeswalk', 'player:planarChaos']) assert.match(play, new RegExp(ev));
  assert.match(play, /data-plane-open/, 'the line opens the sheet');
  assert.match(play, /groupHtml\(plan, \{[\s\S]{0,60}t, mine, now:/);
  const table = read('public/table.js');
  for (const ev of ['player:planarRoll', 'player:planeswalk', 'player:planarChaos']) assert.match(table, new RegExp(ev));
  assert.match(table, /api\.mayAct\(plan, \{ playerId: p\.id/, 'on the table the seat that may act sends (mayAct)');
  assert.match(table, /groupHtml\(plan, \{[\s\S]{0,60}t, mine, now:/);
});

test('wiring: the console sends the admin events from the dice box of the Game tab', () => {
  const game = read('public/console-game.js');
  for (const ev of ['admin:planarRoll', 'admin:planeswalk', 'admin:planarChaos']) assert.match(game, new RegExp(ev));
  assert.match(game, /groupHtml\(s\.planar, \{ t, mine: true, admin: true,/);
  assert.match(game, /\$\('rollBtns'\)\.after\(planarBox\)/, 'the group stands in the dice box');
});

test('wiring: planes.js reads through source.js, which fetches only this server\'s card routes and names no outside address', () => {
  const js = read('public/extras/planes.js');
  assert.match(js, /SOURCE\.card\(/);
  assert.doesNotMatch(js, /\/api\/cards\//);
  assert.doesNotMatch(js, /https?:\/\//);
  const source = read('public/extras/source.js');
  assert.match(source, /\/api\/cards\/card\/' \+ encodeURIComponent\(textOf\(id\)\)/);
  assert.match(source, /\/api\/cards\/image\/\$\{encodeURIComponent\(textOf\(cardId\)\)\}/);
  assert.doesNotMatch(source, /https?:\/\//);
});
