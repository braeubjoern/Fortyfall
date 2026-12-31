// The Cards button of the phone (public/play.html, public/play.js) and of the shared table
// (public/table.js): where it is, when it shows, and when its sheet closes. Plain Node checks
// of the files, like the other tests of public pages; the sheet itself is in cards-sheet.test.js.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const html = read('public/play.html');
const play = read('public/play.js');
const table = read('public/table.js');
const css = read('styles/play.css');
const motionCss = read('styles/motion.css');
const radial = read('public/radial.js');

// The part of text from start to end (both must be there).
function between(text, start, end) {
  const a = text.indexOf(start);
  const b = a < 0 ? -1 : text.indexOf(end, a + start.length);
  assert.ok(a >= 0 && b > a, `${start} … ${end}`);
  return text.slice(a, b);
}

test('phone: the Cards button is in the head, beside the dice button, with the same look', () => {
  const head = between(html, '<div class="g-head">', '</div>');
  assert.match(head, /<button type="button" id="cardsBtn" class="dice-open hidden" data-i18n-aria="cards\.title" data-i18n-title="cards\.title" aria-label="Cards" title="Cards"><i class="ico ico-cards" aria-hidden="true"><\/i><\/button>/);
  // Name first (it shrinks), then Cards, then the dice button at the right edge: the dice stays put.
  assert.ok(head.indexOf('id="gName"') < head.indexOf('id="cardsBtn"'));
  assert.ok(head.indexOf('id="cardsBtn"') < head.indexOf('id="diceBtn"'));
  // The same class as the dice button: 44 px, and it does not shrink.
  assert.match(css, /\.dice-open \{[^}]*size-11[^}]*shrink-0/);
  // The name can shrink and ends with … (min-w-0 and truncate), so nothing overlaps at 360 px.
  assert.match(css, /\.g-name \{[^}]*min-w-0 flex-1/);
  assert.match(css, /\.g-name-text \{[^}]*truncate/);
  // The loader of the sheet is loaded after common.js, on this page only through its script tag.
  const common = html.indexOf('<script src="/common.js"></script>');
  const load = html.indexOf('<script src="/extras-load.js"></script>');
  assert.ok(common >= 0 && load > common && load < html.indexOf('<script src="/dialog.js"></script>'));
});

test('texts: Cards in English and Karten in German, and the short words of the circle', () => {
  const I18N = require('../public/i18n.js');
  const words = ['radial.actions', 'radial.menu', 'radial.add', 'radial.install', 'radial.fullscreen', 'radial.dice', 'radial.cards'];
  try {
    assert.equal(I18N.t('cards.title'), 'Cards');
    assert.deepEqual(words.map((k) => I18N.t(k)), ['Actions', 'Menu', 'Add player', 'Install', 'Full screen', 'Dice', 'Cards']);
    I18N.setLang('de');
    assert.equal(I18N.t('cards.title'), 'Karten');
    assert.deepEqual(words.map((k) => I18N.t(k)), ['Aktionen', 'Menü', 'Spieler dazu', 'Installieren', 'Vollbild', 'Würfel', 'Karten']);
  } finally {
    I18N.setLang('en');
  }
});

test('phone: only with loaded cards, a tap opens the sheet, false shows the offline note', () => {
  assert.match(play, /const cardsOn = \(\) => !![\s\S]*?state\.features\.cards === true/);
  assert.match(play, /\$\('cardsBtn'\)\.classList\.toggle\('hidden', !cardsOn\(\)\)/);
  assert.match(play, /syncCards\(\);/);
  assert.ok(play.indexOf('seat.sync(p);') < play.indexOf('syncCards();'), 'after seat.sync, so blkAttack is fresh');
  const tap = between(play, "$('cardsBtn').onclick", '\n  };\n');
  assert.match(tap, /VL\.cards\.open/);
  assert.match(tap, /await VL\.cards\.open\(\{ action: cardAction \}\)/);
  assert.match(tap, /t\('play\.offline'\)/, 'the short message for a lost connection');
  assert.match(tap, /\$\('undoErr'\)\.textContent/);
  // While the sheet is open nothing of the game stops: no inert, no stop of the wake lock or timers.
  assert.doesNotMatch(tap, /inert|VLKeepAwake|clearInterval|socket\.disconnect/);
  // Offline the head stays usable, but both buttons are off.
  assert.match(between(play, 'function keepGame(on)', '\n  }\n\n  // Takes over'), /\$\('cardsBtn'\)\.disabled = on;/);
});

test('phone: the sheet closes on a decision, at the end of the game, and without cards', () => {
  const sync = between(play, 'function syncCards()', '\n  }\n  $(\'cardsBtn\')');
  assert.match(sync, /VL\.winner\(state\)/, 'the game is won');
  assert.match(sync, /seat\.blkAttack/, 'an attack has to be answered');
  assert.match(sync, /tn\.status === 'confirm'/, 'the seating order has to be confirmed');
  assert.match(sync, /questionOpen\(\)/, 'a question of the page (vl-dialog)');
  assert.match(sync, /!cardsOn\(\)/, 'the cards are deleted');
  assert.equal((sync.match(/closeCards\(\)/g) || []).length, 1, 'only in that one if: life changes keep it open');
  assert.match(play, /const closeCards = \(\) => \{ if \(VL\.cards && VL\.cards\.close\) VL\.cards\.close\(\); \};/);
  // Leaving the game screen (game over to the lobby, a notice, a lost connection) closes all dialogs.
  assert.match(between(play, 'function closeDialogs()', '\n  }\n  // The sheet'), /closeCards\(\);/);
});

test('table: the Cards entry is in the bar beside the dice, not in a panel', () => {
  const bar = between(table, 'bar.innerHTML', 'document.body.appendChild(bar);');
  assert.match(bar, /class="bar-dice hidden"[^>]*data-i18n-aria="dice\.title"/);
  assert.match(bar, /class="bar-cards hidden"[^>]*data-i18n-aria="cards\.title" aria-label="\$\{esc\(t\('cards\.title'\)\)\}" aria-haspopup="dialog">\$\{VL\.icon\('cards'\)\}/);
  assert.doesNotMatch(bar, /data-bar="(dice|cards)"/, 'both buttons are found by their class, as before');
  assert.ok(bar.indexOf('bar-dice') < bar.indexOf('bar-cards'), 'beside the dice');
  // Not in the single fields of the players: neither in the skeleton nor in the "More" sheet of a seat.
  assert.doesNotMatch(between(table, 'const skeleton', 'function render(s)'), /bar-cards|VL\.icon\('cards'\)/);
  assert.doesNotMatch(between(table, 'function cmdSheet', 'bar in the middle'), /bar-cards|VL\.icon\('cards'\)/);
  // Cards is not a bar-btn: the lobby buttons are not actions in a running game, dice and cards are.
  assert.match(css, /\.table-bar > :is\([^)]*\.bar-cards\)/);
  // One button in the middle now: the room for two or three side by side is gone.
  assert.doesNotMatch(css, /has-two|has-three|--bar-more|only-menu/);
  assert.doesNotMatch(table, /has-two|has-three|only-menu/);
});

test('table: the plane button has the same face as dice and cards in every theme', () => {
  const theme = read('styles/theme.css');
  const woodcut = read('styles/themes/woodcut.css');
  const lists = (src) => [...src.matchAll(/:is\(([^)]*)\)/g)].map((m) => m[1]);
  for (const [name, src] of [['theme', theme], ['play', css], ['woodcut', woodcut]]) {
    const relevant = lists(src).filter((l) => l.includes('.bar-dice') || l.includes('.bar-cards'));
    assert.ok(relevant.length > 0, `${name}: selector lists for dice/cards found`);
    for (const l of relevant) assert.ok(l.includes('.bar-plane'), `${name}: .bar-plane beside dice/cards in :is(${l})`);
  }
  assert.match(css, /\.table-bar > :is\([^)]*\.bar-dice[^)]*\.bar-plane[^)]*\.bar-cards\)/, 'play: plane, dice and cards share face, border and 44 px target');
  assert.match(woodcut, /\.table-bar > :is\([^)]*\.bar-dice[^)]*\.bar-plane[^)]*\.bar-cards\)/, 'woodcut: plane, dice and cards share the face');
});

test('table: only with loaded cards, a tap opens the sheet, false shows the offline note', () => {
  assert.match(table, /state\.features && state\.features\.cards === true/);
  assert.match(table, /cardsBtn\.classList\.toggle\('hidden', !cardsOn\)/);
  assert.match(table, /const dice = bar\.querySelector\('\.bar-dice'\)/, 'the dice is not taken for the cards button');
  assert.match(table, /const cardsBtn = bar\.querySelector\('\.bar-cards'\)/);
  const tap = between(table, 'cardsBtn.onclick', '\n  };\n');
  assert.match(tap, /await VL\.cards\.open\(\{ action: cardAction \}\)/);
  assert.match(tap, /sayCards\(t\('play\.offline'\)\)/);
  assert.match(between(table, 'function sayCards', 'cardsBtn.onclick'), /\[data-f="undoErr"\]/);
});

test('table: the sheet closes on a decision, at the end of the game, and without cards', () => {
  const decide = between(table, 'const mustDecide', '\n  });\n  function sayCards');
  assert.match(decide, /s\.ask/, 'a question in a panel');
  assert.match(decide, /s\.blkAttack/, 'an attack has to be answered');
  assert.match(decide, /tn\.status === 'confirm'/, 'the seating order has to be confirmed');
  assert.match(decide, /\.vl-dialog\[open\]/, 'a question of the page');
  const bar = between(table, 'function renderBar()', '\n  }\n  // A rotated tablet');
  assert.match(bar, /if \(!cardsOn \|\| \(state && VL\.winner\(state\)\) \|\| mustDecide\(\)\) closeCards\(\);/);
  assert.match(bar, /radialActs/, 'the circle gets the actions of the bar');
  assert.match(bar, /radial\.sync\(radialActs\)/);
  assert.match(bar, /phaseChanged/, 'the circle closes when the phase changes');
  assert.ok(bar.includes("querySelector('dialog[open]')"), 'and when a dialog opens');
  assert.match(bar, /seat-ov:not/, 'and when a sheet opens in a seat');
  assert.match(bar, /radial\.close\(\)/, 'the circle closes with the sheet');
  assert.doesNotMatch(bar, /has-two|has-three/);
  assert.match(bar, /radialActs\.length > 0/, 'the bar stays for the cards button');
});

test('table: one round button with the actions in a circle (radial.js, loaded before table.js)', () => {
  const load = html.indexOf('<script src="/radial.js"></script>');
  assert.ok(load > html.indexOf('<script src="/common.js"></script>') && load < html.indexOf('<script src="/table.js"></script>'), 'radial.js before table.js');
  assert.match(table, /VLRadial\.attach\(bar, \{\s*\n\s*buttons: \[addBtn, installBtn, fsBtn, dice, planeBtn, cardsBtn\],/);
  assert.match(table, /word: \(el\) => \(el\.hasAttribute\('data-app-menu'\) \? 'radial\.menu'/, 'the short words of the circle');
  assert.match(table, /'radial\.add'.*'radial\.install'.*'radial\.fullscreen'.*'radial\.dice'.*'radial\.plane'.*'radial\.cards'/s);
  assert.match(table, /radial\.close\(\); \$\('startError'\)/, 'Start closes the circle and opens its dialog');
  const acts = between(table, 'const radialActs', 'radial.sync(radialActs);');
  assert.match(acts, /lobbyPhase \? addBtn/, 'the lobby buttons only in the lobby');
  assert.match(acts, /dice, planeBtn, cardsBtn/, 'dice, plane and cards in the game');
  // The centre button: the menu icon, the word Actions/Aktionen as its label, a menu that opens.
  assert.match(radial, /centre\.setAttribute\('aria-haspopup', 'menu'\)/);
  assert.match(radial, /centre\.setAttribute\('aria-expanded', 'false'\)/);
  assert.match(radial, /i18n\.t\('radial\.actions'\)/, 'the centre button says Actions, not a second Menu');
  assert.match(radial, /host\.querySelector\('\.bar-start'\)/, 'the centre button beside Start');
  // Each item is a round button with its word below or beside it, at least 0.85rem, upright.
  assert.match(css, /\.radial-open \.radial-on \.radial-word \{[^}]*font-size: 0\.85rem/);
  assert.match(css, /\[data-radial-side="below"\] \.radial-word/);
  assert.match(css, /\[data-radial-side="right"\] \.radial-word/);
  assert.match(css, /\.radial-backdrop \{[^}]*inset-0/);
  assert.match(motionCss, /\.radial-on \{ transition: opacity 160ms ease-out, transform 160ms ease-out; \}/);
  assert.match(motionCss, /\.radial-backdrop \{ transition: opacity 160ms ease-out; \}/);
});

test('phone: show and hide on the dashboard with the player events, off without a dashboard', () => {
  assert.match(play, /const castNow = \(\) => \(cardsOn\(\) && state\.features\.cast\) \|\| null;/);
  assert.match(play, /c\.byId === me\(\)\.id/, 'a player may hide only their own showing');
  assert.match(play, /'player:cardHide' : 'player:cardShow'/);
  assert.match(play, /hide \? \{\} : \{ kind: it\.kind, id: it\.id \}/);
  assert.match(play, /state\.displays === 0/, 'disabled without a dashboard');
  assert.match(play, /t\('cards\.noDashLine'\)/, 'with the short line why');
  assert.match(play, /errorText: I18N\.err\(r\)/, 'server errors as a line in the sheet, not an alert');
  assert.match(play, /VL\.cards\.update\(state\)/, 'the sheet is told every state');
  assert.match(play, /t\(castShown\(castItem\(x\)\) \? 'cards\.hideDash' : 'cards\.showDash'\)/);
});

test('phone: the cast line at the lower edge, only for the own showing, with a 44 px Hide button', () => {
  const line = between(html, 'id="castLine"', '</div>');
  assert.ok(html.indexOf('id="gameLeave"') < html.indexOf('id="castLine"'), 'at the lower edge of the game');
  assert.match(line, /id="castText"/);
  assert.match(line, /id="castHide" class="btn"/);
  assert.match(play, /\$\('castLine'\)\.classList\.toggle\('is-on', may\)/);
  assert.match(play, /t\('cards\.onDash', \{ name: c\.name \}\)/);
  assert.match(play, /\$\('castHide'\)\.onclick[\s\S]*?'player:cardHide', \{\}/);
  assert.match(css, /\.cast-line \{[\s\S]*?position: sticky|@apply sticky bottom-0/);
  assert.match(css, /\.cast-line \{[\s\S]*?min-height: var\(--tap\)/);
  assert.match(css, /\.cast-line \{[\s\S]*?160ms/);
  assert.match(css, /body\.no-anim \.cast-line \{ transition: none; \}/);
  assert.ok(css.includes('@media (prefers-reduced-motion: reduce) { .cast-line { transition: none; } }'));
});

test('table: the sheet acts with the seat that opened it, else the first player of the device', () => {
  assert.match(table, /function castSeat\(\)/);
  assert.match(table, /castOpener && me\(castOpener\)/, 'the seat that opened the sheet');
  assert.match(table, /seats\.find\(\(x\) => me\(x\) && x\.socket\.connected\)/, 'else the first player of the device');
  assert.match(table, /castOpener = openerSeat\(\);/);
  assert.match(table, /lastSeat = s;/, 'the panel last used here is remembered');
  assert.match(table, /s\.socket\.emit\(hide \? 'player:cardHide' : 'player:cardShow'/);
  assert.match(table, /VL\.cards\.update\(state\)/);
});

test('table: the dashboard line sits in the head of the showing player only, and reserves nothing without a shown card', () => {
  const game = between(table, "game: () => `<div class=\"s-head\">", 'function render(s)');
  assert.match(game, /class="s-cast hidden" data-f="cast"/, 'hidden in the skeleton: without a shown card the seat is as before');
  assert.match(game, /data-act="cast-hide"/);
  assert.ok(game.indexOf('data-f="name"') < game.indexOf('data-f="cast"'), 'after the name');
  assert.ok(game.indexOf('data-f="cast"') < game.indexOf('data-f="dice"'), 'before the note, in the free space of the head row');
  assert.ok(!game.includes('s-cast') || game.indexOf('s-cast') < game.indexOf('s-acts'), 'not at the outer edge of the panel any more');
  assert.match(table, /c\.byId === p\.id/, 'only their own showing');
  assert.match(table, /el\.classList\.toggle\('hidden', !may\)/, 'display none without it: no strip is kept');
  assert.match(table, /case 'cast-hide': so\.emit\('player:cardHide', \{\}/);
  const castAt = css.indexOf('.s-cast {');
  assert.ok(castAt >= 0);
  const castCss = css.slice(castAt, css.indexOf('.s-status.g-win.me'));
  assert.match(castCss, /max-w-\[55%\]/, 'it takes only part of the head row');
  assert.doesNotMatch(castCss.split('}')[0], /min-height: var\(--tap\)/, 'the line itself reserves no tap height');
  assert.match(castCss, /\.s-cast-text \{ @apply min-w-0 flex-1 truncate/, 'cut with an ellipsis');
  assert.match(castCss, /\.s-cast-hide \{ @apply shrink-0 px-2; min-height: var\(--tap\)/, 'Hide beside it, 44 px high');
  assert.match(castCss, /animation: s-cast-in 160ms ease-out/, 'fades in 160 ms');
  assert.match(castCss, /@media \(prefers-reduced-motion: no-preference\)/, 'and stands still with reduced motion');
});

test('texts for the dashboard: show, hide, the line and the errors, in English and German', () => {
  const I18N = require('../public/i18n.js');
  try {
    assert.equal(I18N.t('cards.showDash'), 'Show on dashboard');
    assert.equal(I18N.t('cards.hideDash'), 'Hide');
    assert.equal(I18N.t('cards.onDash', { name: 'Ann' }), 'Ann is on the dashboard');
    assert.equal(I18N.err({ error: 'cards.noDash' }), 'No dashboard connected.');
    assert.equal(I18N.err({ error: 'cards.tooFast' }), 'Too fast – wait a moment.');
    assert.equal(I18N.err({ error: 'cards.notFound' }), 'Card or word not found.');
    I18N.setLang('de');
    assert.equal(I18N.t('cards.showDash'), 'Am Dashboard zeigen');
    assert.equal(I18N.t('cards.hideDash'), 'Ausblenden');
    assert.equal(I18N.t('cards.onDash', { name: 'Ann' }), 'Ann ist auf dem Dashboard');
    assert.equal(I18N.err({ error: 'cards.noDash' }), 'Kein Dashboard verbunden.');
    assert.equal(I18N.err({ error: 'cards.notFound' }), 'Karte oder Wort nicht gefunden.');
  } finally {
    I18N.setLang('en');
  }
});

test('icon: a simple card in every look, built into the css', () => {
  const looks = require('../public/themes.js').ids;
  const icons = read('styles/icons.css');
  assert.equal(icons.split('--ico-cards: url("data:image/svg+xml,').length - 1, looks.length, 'one token per look');
  assert.ok(icons.includes('.ico-cards { --i: var(--ico-cards); }'));
  for (const look of looks) {
    const svg = read(`styles/icons/${look}/cards.svg`);
    assert.ok(Buffer.byteLength(svg) < 1536, look);
    assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 24 24"/, look);
    assert.doesNotMatch(svg.replace('http://www.w3.org/2000/svg', ''), /<script|<style|<image|<use|\bon\w+=|href|https?:|data:/i, look);
    assert.deepEqual([...new Set(svg.match(/#[0-9a-f]{3,8}\b/gi))].filter((c) => c !== '#000'), [], look);
  }
});
