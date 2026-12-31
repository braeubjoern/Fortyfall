// The Magic cards in the console and the loader of the card search
// (public/console-cards.js, public/extras-load.js): the HTML of the states in plain Node,
// the section drawn with small browser fakes, and the loading of the sheet files.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const I18N = require('../public/i18n.js');
const Cards = require('../public/console-cards.js');
const CARDS_SRC = fs.readFileSync(path.join(__dirname, '..', 'public', 'console-cards.js'), 'utf8');
const GAME_SRC = fs.readFileSync(path.join(__dirname, '..', 'public', 'console-game.js'), 'utf8');
const LOADER_SRC = fs.readFileSync(path.join(__dirname, '..', 'public', 'extras-load.js'), 'utf8');
const INDEX = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
const flush = () => new Promise((resolve) => setImmediate(resolve));
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// The section HTML in one language, at a fixed "now" so the age of the cards is exact.
// extra holds more sectionHtml options, e.g. { source } for the source ticked here.
function section(status, lang = 'en', now = Date.UTC(2026, 0, 10), extra = {}) {
  I18N.setLang(lang);
  return Cards.sectionHtml(status, { t: I18N.t, locale: lang === 'de' ? 'de-DE' : 'en-GB', now, ...extra });
}

const READY = { state: 'ready', percent: 0, cards: 12345, updated: '2026-01-02', error: '', source: 'scryfall' };

test.after(() => I18N.setLang('en'));

test('none: the intro, the choice of the source (Both first and ticked by default), the download button, and the fixed skeleton without a bar', () => {
  const html = section({ state: 'none', percent: 0, cards: 0, updated: '', error: '' });
  assert.match(html, /Look up cards during the game\./);
  assert.match(html, /name="cardsSource" value="both"[^>]* checked/);
  assert.match(html, /name="cardsSource" value="scryfall"/);
  assert.match(html, /name="cardsSource" value="mtgjson"/);
  assert.doesNotMatch(html, /value="scryfall"[^>]* checked/);
  assert.doesNotMatch(html, /value="mtgjson"[^>]* checked/);
  assert.ok(html.indexOf('value="both"') < html.indexOf('value="scryfall"'), 'Both is the first choice');
  assert.ok(html.indexOf('value="scryfall"') < html.indexOf('value="mtgjson"'));
  assert.match(html, /Both – pictures, German and English texts \(about 84 MB\)/);
  assert.match(html, /Scryfall – pictures, English \(about 31 MB\)/);
  assert.match(html, /MTGJSON – German and English texts, no pictures \(about 53 MB\)/);
  assert.doesNotMatch(html, />both</, 'never the bare word both on the page');
  assert.match(html, /data-cards-act="start"[^>]*>Download cards<\/button>/);
  assert.doesNotMatch(html, /role="progressbar"/);
  assert.doesNotMatch(html, /data-cards-act="(cancel|remove)"/);
  assert.match(html, /<div class="con-cards-progress" data-key="progress"><\/div>/, 'the empty progress slot keeps its height');
  assert.match(html, /<div class="con-cards-source-line" data-key="sourceLine"><\/div>/, 'no source line before anything is loaded');
  assert.doesNotMatch(html, /con-cards-from/);
});

test('loading: the bar with its values, the percent text and Cancel; setup: its text and Cancel, no bar', () => {
  const loading = section({ state: 'loading', percent: 45, cards: 0, updated: '', error: '', source: 'scryfall' });
  assert.match(loading, /role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="45"/);
  assert.match(loading, /class="con-cards-fill" style="width:45%"/);
  assert.match(loading, /Downloading cards … 45%/);
  assert.match(loading, /data-cards-act="cancel"[^>]*>Cancel<\/button>/);
  assert.doesNotMatch(loading, /data-cards-act="(start|remove)"/);
  // the beating heart beside the linked source, and the choice is locked while loading
  assert.match(loading, /<svg class="con-cards-heart beating" data-key="heart"[^>]*aria-hidden="true"/);
  assert.match(loading, /Card data from.*<a class="con-cards-source-link" href="https:\/\/scryfall\.com" target="_blank" rel="noopener noreferrer">Scryfall<\/a>/);
  assert.match(loading, /value="scryfall"[^>]* checked[^>]* disabled/);
  assert.match(loading, /value="mtgjson"[^>]* disabled/);
  assert.doesNotMatch(loading, /value="mtgjson"[^>]* checked/);

  const setup = section({ state: 'setup', percent: 100, cards: 0, updated: '', error: '', source: 'mtgjson' });
  assert.match(setup, /Setting up …/);
  assert.match(setup, /data-cards-act="cancel"[^>]*>Cancel<\/button>/);
  assert.doesNotMatch(setup, /role="progressbar"/);
  assert.match(setup, /<div class="con-cards-progress" data-key="progress"><\/div>/);
  assert.match(setup, /<svg class="con-cards-heart beating" data-key="heart"/, 'the heart also beats while setting up');
  assert.match(setup, /href="https:\/\/mtgjson\.com"[^>]*>MTGJSON<\/a>/);
  assert.match(setup, /value="mtgjson"[^>]* checked[^>]* disabled/);
});

test('loading and ready from Both: Both ticked and locked while loading, one heart, each name its own link, in both languages', () => {
  const bothLinkEn = /Card data from <\/span><a class="con-cards-source-link" href="https:\/\/scryfall\.com" target="_blank" rel="noopener noreferrer">Scryfall<\/a><span> and <\/span><a class="con-cards-source-link" href="https:\/\/mtgjson\.com" target="_blank" rel="noopener noreferrer">MTGJSON<\/a>/;
  const loading = section({ state: 'loading', percent: 20, cards: 0, updated: '', error: '', source: 'both' });
  assert.match(loading, /value="both"[^>]* checked[^>]* disabled/);
  assert.match(loading, /value="scryfall"[^>]* disabled/);
  assert.match(loading, /value="mtgjson"[^>]* disabled/);
  assert.equal(loading.split('con-cards-heart').length - 1, 1, 'one heart');
  assert.match(loading, /<svg class="con-cards-heart beating" data-key="heart"/);
  assert.match(loading, bothLinkEn);
  assert.doesNotMatch(loading, />both</);

  const readyBoth = { ...READY, source: 'both' };
  const en = section(readyBoth);
  assert.match(en, /value="both"[^>]* checked/, 'with cards loaded the loaded source stays the choice');
  assert.doesNotMatch(en, /value="scryfall"[^>]* checked/);
  assert.match(en, bothLinkEn);
  assert.equal(en.split('con-cards-heart').length - 1, 1, 'one heart also when ready');

  const de = section(readyBoth, 'de');
  assert.match(de, /Beide – Bilder, deutsche und englische Texte \(etwa 84 MB\)/);
  assert.match(de, /Kartendaten von <\/span><a class="con-cards-source-link" href="https:\/\/scryfall\.com" target="_blank" rel="noopener noreferrer">Scryfall<\/a><span> und <\/span><a class="con-cards-source-link" href="https:\/\/mtgjson\.com" target="_blank" rel="noopener noreferrer">MTGJSON<\/a>/);
  assert.doesNotMatch(de, />both</);
});

test('ready: count and date in the language of the page, Update and Delete (not red)', () => {
  const en = section(READY);
  assert.match(en, /Ready\. 12,345 cards, updated 02\/01\/2026\./);
  assert.match(en, /data-cards-act="start"[^>]*>Update<\/button>/);
  assert.match(en, /data-cards-act="remove"[^>]*>Delete<\/button>/);
  assert.doesNotMatch(en, /danger/);
  // the loaded source is shown and ticked, and the line of the source stays without beating
  assert.match(en, /value="scryfall"[^>]* checked/);
  assert.match(en, /<svg class="con-cards-heart" data-key="heart"/);
  assert.doesNotMatch(en, /con-cards-heart beating/);
  assert.match(en, /Card data from.*<a class="con-cards-source-link" href="https:\/\/scryfall\.com" target="_blank" rel="noopener noreferrer">Scryfall<\/a>/);

  const de = section(READY, 'de');
  assert.match(de, /Bereit\. 12\.345 Karten, Stand 2\.1\.2026\./);
  assert.match(de, />Aktualisieren<\/button>/);
  assert.match(de, />Löschen<\/button>/);
});

test('ready from MTGJSON: the German line with its link, MTGJSON ticked; another tick changes the next download, not the line', () => {
  const loaded = { ...READY, source: 'mtgjson' };
  const de = section(loaded, 'de');
  assert.match(de, /Kartendaten von.*<a class="con-cards-source-link" href="https:\/\/mtgjson\.com" target="_blank" rel="noopener noreferrer">MTGJSON<\/a>/);
  assert.match(de, /value="mtgjson"[^>]* checked/);
  assert.match(de, /MTGJSON – deutsche und englische Texte, keine Bilder \(etwa 53 MB\)/);
  assert.match(de, /Scryfall – Bilder, Englisch \(etwa 31 MB\)/);
  assert.doesNotMatch(de, /href="https:\/\/scryfall\.com"/);

  const switched = section(loaded, 'en', undefined, { source: 'scryfall' });
  assert.match(switched, /value="scryfall"[^>]* checked/, 'in the ready state the source can be changed');
  assert.doesNotMatch(switched, /value="mtgjson"[^>]* checked/);
  assert.match(switched, /Card data from.*href="https:\/\/mtgjson\.com"/, 'the line still shows the loaded source');
});

test('none with MTGJSON ticked, and an unknown source of the status reads as Scryfall', () => {
  const picked = section({ state: 'none', percent: 0, cards: 0, updated: '', error: '' }, 'en', undefined, { source: 'mtgjson' });
  assert.match(picked, /value="mtgjson"[^>]* checked/);
  const pickedBoth = section({ state: 'none', percent: 0, cards: 0, updated: '', error: '' }, 'de', undefined, { source: 'both' });
  assert.match(pickedBoth, /value="both"[^>]* checked/);
  const unknown = section({ state: 'ready', percent: 0, cards: 10, updated: '2026-01-02', error: '', source: 'bogus' });
  assert.match(unknown, /value="scryfall"[^>]* checked/);
  const unknownNone = section({ state: 'none', percent: 0, cards: 0, updated: '', error: '', source: 'bogus' });
  assert.match(unknownNone, /value="both"[^>]* checked/, 'without loaded cards an unknown source falls back to Both');
  const noSource = section({ state: 'ready', percent: 0, cards: 10, updated: '2026-01-02', error: '' });
  assert.match(noSource, /href="https:\/\/scryfall\.com"/, 'an old server without a source only knows Scryfall');
});

test('the shared helper in i18n.js: one source for scryfall and mtgjson, both of them for both, none for the rest', () => {
  assert.deepEqual(I18N.cardSources.map((x) => x.id), ['scryfall', 'mtgjson'], 'cardSources keeps its two entries');
  assert.deepEqual(I18N.cardSourcesFor('scryfall'), [I18N.cardSources[0]]);
  assert.deepEqual(I18N.cardSourcesFor('mtgjson'), [I18N.cardSources[1]]);
  assert.deepEqual(I18N.cardSourcesFor('both'), I18N.cardSources);
  assert.deepEqual(I18N.cardSourcesFor('Both'), I18N.cardSources);
  assert.deepEqual(I18N.cardSourcesFor(' bogus '), []);
  assert.deepEqual(I18N.cardSourcesFor(''), []);
  assert.deepEqual(I18N.cardSourcesFor(null), []);
  assert.deepEqual(I18N.cardSourcesFor(undefined), []);
});

test('the heart does not restart with the percent: its markup is the same while loading', () => {
  const at = (percent) => section({ state: 'loading', percent, cards: 0, updated: '', error: '', source: 'mtgjson' });
  const heart = (html) => html.match(/<svg class="con-cards-heart[^>]*>.*?<\/svg>/)[0];
  assert.equal(heart(at(46)), heart(at(45)));
  assert.match(heart(at(45)), /con-cards-heart beating/);
  assert.match(heart(at(45)), /data-key="heart"/, 'keyed, so VLMorph keeps the element');
});

test('the notice about external data is visible in every state, in both languages, under the line of the source', () => {
  const states = [
    { state: 'none', percent: 0, cards: 0, updated: '', error: '' },
    { state: 'loading', percent: 45, cards: 0, updated: '', error: '', source: 'scryfall' },
    { state: 'setup', percent: 0, cards: 0, updated: '', error: '', source: 'mtgjson' },
    READY,
    { ...READY, source: 'mtgjson' },
    { state: 'none', percent: 0, cards: 0, updated: '', error: 'cards.failed' },
  ];
  for (const s of states) {
    assert.match(section(s), /External data: no guarantee that it is correct, complete or available\./, s.state);
    assert.match(section(s, 'de'), /Externe Daten: ohne Gewähr für Richtigkeit, Vollständigkeit und Verfügbarkeit\./, s.state);
  }
  const ready = section(READY);
  assert.ok(ready.indexOf('data-key="sourceLine"') < ready.indexOf('data-key="notice"'), 'the notice stands under the line of the source');
  assert.ok(ready.indexOf('data-key="notice"') < ready.indexOf('data-key="actions"'), 'and over the buttons');
});

test('old cards: nothing at 90 days, from 91 days the months line (whole 30-day months)', () => {
  const at90 = section({ ...READY, updated: '2026-01-01' }, 'en', Date.UTC(2026, 3, 1));
  assert.doesNotMatch(at90, /months old/);
  const at91 = section({ ...READY, updated: '2026-01-01' }, 'en', Date.UTC(2026, 3, 2));
  assert.match(at91, /These cards are 3 months old\. Update to get new sets\./);
  const later = section({ ...READY, updated: '2026-01-01' }, 'en', Date.UTC(2026, 4, 2));
  assert.match(later, /These cards are 4 months old\. Update to get new sets\./);
  const de = section({ ...READY, updated: '2026-01-01' }, 'de', Date.UTC(2026, 3, 2));
  assert.match(de, /Diese Karten sind 3 Monate alt\. Aktualisiere für neue Sets\./);
  assert.equal(Cards.monthsOld('2026-01-01', Date.UTC(2026, 3, 1)), 0);
  assert.equal(Cards.monthsOld('2026-01-01', Date.UTC(2026, 3, 2)), 3);
});

test('while updating (and after a failed update): the progress or error and the old number stay', () => {
  const loading = section({ state: 'loading', percent: 10, cards: 12345, updated: '2026-01-02', error: '' });
  assert.match(loading, /Downloading cards … 10%/);
  assert.match(loading, /Ready\. 12,345 cards, updated 02\/01\/2026\./);
  assert.match(loading, /data-cards-act="cancel"/);

  const failed = section({ ...READY, error: 'cards.noNet' });
  assert.match(failed, /Download stopped\. No connection to the internet\. Check it and try again\./);
  assert.match(failed, /Ready\. 12,345 cards, updated 02\/01\/2026\./);
  assert.match(failed, /data-cards-act="start"[^>]*>Try again<\/button>/);
  assert.match(failed, /data-cards-act="remove"[^>]*>Delete<\/button>/);
  assert.doesNotMatch(failed, /data-cards-act="start"[^>]*>Update<\/button>/);
});

test('errors: the text by cause and Try again, in both languages; unknown causes read as failed', () => {
  const en = {
    'cards.noNet': 'Download stopped. No connection to the internet. Check it and try again.',
    'cards.noSpace': 'Not enough space. Free up 200 MB and try again.',
    'cards.badFile': 'Download failed. The files could not be read. Try again later.',
    'cards.failed': 'Download failed. The files could not be read. Try again later.',
    'cards.unknown': 'Download failed. The files could not be read. Try again later.',
  };
  for (const [error, text] of Object.entries(en)) {
    const html = section({ state: 'none', percent: 0, cards: 0, updated: '', error });
    assert.match(html, new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), error);
    assert.match(html, /data-cards-act="start"[^>]*>Try again<\/button>/, error);
    assert.doesNotMatch(html, /role="progressbar"/, error);
  }
  const de = section({ state: 'none', percent: 0, cards: 0, updated: '', error: 'cards.noNet' }, 'de');
  assert.match(de, /Laden abgebrochen\. Keine Verbindung zum Internet\. Prüfe sie und versuche es erneut\./);
  assert.match(de, />Erneut versuchen<\/button>/);
  assert.match(section({ state: 'none', percent: 0, cards: 0, updated: '', error: 'cards.noSpace' }, 'de'),
    /Zu wenig Speicherplatz\. Mach 200 MB frei und versuche es erneut\./);
  assert.match(section({ state: 'none', percent: 0, cards: 0, updated: '', error: 'cards.badFile' }, 'de'),
    /Laden fehlgeschlagen\. Die Dateien waren nicht lesbar\. Versuche es später erneut\./);
});

test('every state has the same skeleton in the same order, so the buttons keep their place', () => {
  const states = [
    { state: 'none', percent: 0, cards: 0, updated: '', error: '' },
    { state: 'loading', percent: 45, cards: 0, updated: '', error: '' },
    { state: 'setup', percent: 0, cards: 0, updated: '', error: '' },
    READY,
    { state: 'none', percent: 0, cards: 0, updated: '', error: 'cards.failed' },
  ];
  for (const s of states) {
    const html = section(s);
    const lines = html.indexOf('data-key="lines"');
    const choice = html.indexOf('data-key="choice"');
    const sourceLine = html.indexOf('data-key="sourceLine"');
    const notice = html.indexOf('data-key="notice"');
    const progress = html.indexOf('data-key="progress"');
    const actions = html.indexOf('data-key="actions"');
    assert.ok(lines >= 0 && choice > lines && sourceLine > choice && notice > sourceLine && progress > notice && actions > progress, s.state + (s.error || ''));
    assert.match(html, /class="con-pair con-cards-actions"/);
  }
});

test('the button beside the dice buttons: Cards in both cases, search when loaded, go to System when not, nothing without the feature', () => {
  I18N.setLang('en');
  assert.equal(Cards.gameHtml(undefined, { t: I18N.t }), '');
  const yes = Cards.gameHtml(true, { t: I18N.t });
  assert.match(yes, /<button type="button" class="dice-btn"[^>]*data-cards-act="search"[^>]*>Cards<\/button>/);
  assert.doesNotMatch(yes, /No cards yet|con-cards-game-actions|<div/);
  const no = Cards.gameHtml(false, { t: I18N.t });
  const hint = 'No cards yet. Download them under System → Magic cards.';
  assert.match(no, new RegExp(`<button type="button" class="dice-btn"[^>]*data-cards-act="goto"[^>]*title="${hint.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"[^>]*aria-label="${hint.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"[^>]*>Cards<\\/button>`));
  assert.doesNotMatch(no, /<p[ >]/, 'the hint is the title of the button, no paragraph of its own');
  assert.doesNotMatch(no, /Go to System|con-cards-game-actions|<div/);

  I18N.setLang('de');
  assert.match(Cards.gameHtml(true, { t: I18N.t }), /class="dice-btn"[^>]*>Karten<\/button>/);
  const deNo = Cards.gameHtml(false, { t: I18N.t });
  assert.match(deNo, /title="Noch keine Karten\. Lade sie unter System → Magic-Karten\."/);
  assert.match(deNo, />Karten<\/button>/, 'the label stays Karten, also without loaded cards');
  assert.doesNotMatch(deNo, />Zu System</);
});

test('the dashboard line: nothing without a cast, name and Hide with one, in both languages', () => {
  const state = { features: { cards: true, cast: { kind: 'card', id: 'x', name: 'Example <Dragon>', by: '', byId: null, until: 0 } } };
  I18N.setLang('en');
  const enHtml = Cards.castHtml(state, { t: I18N.t });
  assert.match(enHtml, /<span>Example &lt;Dragon&gt; is on the dashboard<\/span>/);
  assert.match(enHtml, /data-cards-act="cast-hide"[^>]*>Hide<\/button>/);
  assert.doesNotMatch(enHtml, /style=/, 'no inline styles on the line; the layout is its class');
  const gameCss = fs.readFileSync(path.join(__dirname, '..', 'styles', 'console', 'game.css'), 'utf8');
  const castAt = gameCss.indexOf('.con-cards-cast {');
  assert.ok(castAt >= 0, 'the class stands with the rules of the tab Game');
  const castCss = gameCss.slice(castAt, gameCss.indexOf('body.no-anim .con-cards-cast'));
  assert.match(castCss, /@apply flex items-center/, 'flex layout in the class, not set from the script');
  assert.match(castCss, /gap: 0\.75rem/);
  assert.match(castCss, /min-height: var\(--tap\)/, 'the line itself is a tap high');
  assert.match(castCss, /\.con-cards-cast > span \{ @apply min-w-0 flex-1/, 'text left, grows');
  assert.match(castCss, /\.con-cards-cast \.btn \{ @apply shrink-0; min-height: var\(--tap\)/, 'button right, 44 px high');
  assert.match(castCss, /\.con-cards-cast\.is-off \{ display: none; \}/, 'without loaded cards the line takes no space');
  assert.doesNotMatch(CARDS_SRC.slice(CARDS_SRC.indexOf('function castInnerHtml'), CARDS_SRC.indexOf('function morphInto')), /style/, 'no inline style in the line HTML');
  I18N.setLang('de');
  assert.match(Cards.castHtml(state, { t: I18N.t }), /Example &lt;Dragon&gt; ist auf dem Dashboard/);
  assert.match(Cards.castHtml(state, { t: I18N.t }), />Ausblenden<\/button>/);
  // No cast, no cards or no feature: no line.
  assert.equal(Cards.castHtml({ features: { cards: true, cast: null } }, { t: I18N.t }), '');
  assert.equal(Cards.castHtml({ features: { cards: false, cast: state.features.cast } }, { t: I18N.t }), '');
  assert.equal(Cards.castHtml(null, { t: I18N.t }), '');
  assert.equal(Cards.castHtml({ features: { cards: true, cast: { name: '' } } }, { t: I18N.t }), '');
});

test('texts, the (i) and the question of deleting, in English and German', () => {
  I18N.setLang('en');
  assert.equal(I18N.t('cards.section'), 'Magic cards');
  assert.equal(I18N.t('cards.title'), 'Cards');
  assert.match(I18N.t('cards.info'), /^Card texts, rulings and pictures come from Scryfall, texts \(English and German\) from MTGJSON\./);
  assert.equal(I18N.t('cards.deleteQ'), 'Delete all cards? You can download them again.');
  assert.equal(I18N.t('cards.source'), 'Source');
  assert.equal(I18N.t('cards.sourceScryfall'), 'Scryfall – pictures, English (about 31 MB)');
  assert.equal(I18N.t('cards.sourceMtgjson'), 'MTGJSON – German and English texts, no pictures (about 53 MB)');
  assert.equal(I18N.t('cards.sourceBoth'), 'Both – pictures, German and English texts (about 84 MB)');
  assert.equal(I18N.t('cards.from'), 'Card data from {source}');
  assert.equal(I18N.t('cards.fromBoth'), 'Card data from {first} and {second}');
  assert.equal(I18N.t('cards.external'), 'External data: no guarantee that it is correct, complete or available.');
  assert.match(section({ state: 'none', percent: 0, cards: 0, updated: '', error: '' }, 'en'),
    /Look up cards during the game\./);
  I18N.setLang('de');
  assert.equal(I18N.t('cards.section'), 'Magic-Karten');
  assert.equal(I18N.t('cards.title'), 'Karten');
  assert.match(I18N.t('cards.info'), /^Kartentexte, Rulings und Bilder kommen von Scryfall, Texte \(Englisch und Deutsch\) von MTGJSON\./);
  assert.equal(I18N.t('cards.deleteQ'), 'Alle Karten löschen? Du kannst sie wieder laden.');
  assert.equal(I18N.t('cards.source'), 'Quelle');
  assert.equal(I18N.t('cards.sourceBoth'), 'Beide – Bilder, deutsche und englische Texte (etwa 84 MB)');
  assert.equal(I18N.t('cards.from'), 'Kartendaten von {source}');
  assert.equal(I18N.t('cards.fromBoth'), 'Kartendaten von {first} und {second}');
  assert.equal(I18N.t('cards.external'), 'Externe Daten: ohne Gewähr für Richtigkeit, Vollständigkeit und Verfügbarkeit.');
  assert.match(section({ state: 'none', percent: 0, cards: 0, updated: '', error: '' }, 'de'),
    /Karten während der Partie nachschlagen\./);
  assert.match(section({ state: 'loading', percent: 45, cards: 0, updated: '', error: '' }, 'de'),
    /Karten werden geladen … 45 %/);
  assert.match(section({ state: 'setup', percent: 0, cards: 0, updated: '', error: '' }, 'de'), /Wird eingerichtet …/);
});

test('i18n: no key is defined twice in one language', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'public', 'i18n.js'), 'utf8');
  for (const lang of ['en', 'de']) {
    const start = src.indexOf(`const ${lang} = {`);
    const block = src.slice(start, src.indexOf('\n  };', start));
    const seen = new Set();
    const dup = [];
    for (const m of block.matchAll(/(?:^|[,{]\s*)'([^']+)':/gm)) {
      if (seen.has(m[1])) dup.push(m[1]);
      seen.add(m[1]);
    }
    assert.ok(seen.size > 100, `${lang}: keys were read`);
    assert.deepEqual(dup, [], lang);
  }
});

test('normalizeStatus keeps the status in shape and clamps it', () => {
  assert.deepEqual(Cards.normalizeStatus({ state: 'ready', percent: 150, cards: 12.9, updated: '2026-01-02', error: 7 }),
    { state: 'ready', percent: 100, cards: 12, updated: '2026-01-02', error: '', source: '' });
  assert.deepEqual(Cards.normalizeStatus(null), { state: 'none', percent: 0, cards: 0, updated: '', error: '', source: '' });
  assert.equal(Cards.normalizeStatus({ state: 'ready', source: 'mtgjson' }).source, 'mtgjson');
  assert.equal(Cards.normalizeStatus({ state: 'ready', source: 'both' }).source, 'both');
  assert.equal(Cards.normalizeStatus({ state: 'ready', source: 'bogus' }).source, '');
  assert.equal(Cards.errorKey('cards.noSpace'), 'cards.noSpace');
  assert.equal(Cards.errorKey('nope'), 'cards.failed');
});

test('the heart beats in motion.css only, off with no-anim and reduced motion; the styles of the section', () => {
  const motion = fs.readFileSync(path.join(__dirname, '..', 'styles', 'motion.css'), 'utf8');
  assert.match(motion, /@keyframes heart-beat/);
  assert.match(motion, /@media \(prefers-reduced-motion: no-preference\)/);
  assert.match(motion, /body:not\(\.no-anim\)/);
  assert.match(motion, /\.con-cards-heart\.beating \{ animation: heart-beat 1\.2s ease-in-out infinite; \}/);
  const css = fs.readFileSync(path.join(__dirname, '..', 'styles', 'console', 'cards.css'), 'utf8');
  assert.match(css, /\.con-cards-heart \{[^}]*color: var\(--color-accent-300\)/, 'the heart takes the colour of the look');
  assert.match(css, /\.con-cards-source-link \{[^}]*min-height: var\(--tap\)/, 'the link is a 44 px touch target');
  assert.match(css, /\.con-cards-source-link:focus-visible \{[^}]*outline:/, 'and has a visible focus');
  assert.match(css, /\.con-cards-source-opt \{[^}]*min-height: var\(--tap\)/, 'the radio cards too');
  assert.match(css, /\.con-cards-source-opt input \{[^}]*min-height: var\(--tap\)/, 'the radio itself too: the settings test measures the input, not only its label');
  assert.match(css, /\.con-cards-source-opt:has\(input:checked\)/, 'the ticked card is marked');
  assert.doesNotMatch(css, /@keyframes|animation:/, 'the motion lives in motion.css, not here');
});

test('docs: usage names all three choices with their sizes, setup names the hosts of Both, the notice and the MIT line; the changelog and the README credits too', () => {
  const usage = fs.readFileSync(path.join(__dirname, '..', 'docs', 'usage.md'), 'utf8');
  assert.match(usage, /\*\*Both\*\* \(pictures, German and English texts, about 84 MB to download\)/);
  assert.match(usage, /Scryfall.*about 31 MB/);
  assert.match(usage, /MTGJSON.*about 53 MB/);
  assert.match(usage, /German and English texts, no pictures/);
  assert.match(usage, /pictures and English texts come from Scryfall and German names and texts from MTGJSON/);
  assert.match(usage, /External data: no guarantee that it is correct, complete or available\./);
  assert.ok(usage.includes('Copyright © 2018 – Present, Zach Halpern'), 'the MIT line of MTGJSON');
  const setup = fs.readFileSync(path.join(__dirname, '..', 'docs', 'setup.md'), 'utf8');
  assert.match(setup, /`mtgjson\.com` is contacted only when the game master chooses MTGJSON or \*\*Both\*\*/);
  assert.match(setup, /With \*\*Both\*\*, the server downloads from Scryfall and MTGJSON and joins them by card\./);
  const readme = fs.readFileSync(path.join(__dirname, '..', 'README.md'), 'utf8');
  assert.match(readme, /Card data from Scryfall and MTGJSON: pictures and English texts from Scryfall, German names and texts from MTGJSON\./);
  const log = fs.readFileSync(path.join(__dirname, '..', 'CHANGELOG.md'), 'utf8');
  const unreleased = log.slice(log.indexOf('## 0.6.5'), log.indexOf('## 0.6.1'));
  assert.match(unreleased, /MTGJSON/);
  assert.match(unreleased, /\*\*Both\*\* downloads from Scryfall and MTGJSON and joins them by card: pictures and English texts from Scryfall, German names and texts from MTGJSON \(about 84 MB to download, about 100 MB on disk\)\./);
  assert.equal((unreleased.match(/Card search \(optional\)/g) || []).length, 1, 'the card search line was extended, no new line');
});

// ---------- the section drawn in the console (fake elements, socket and send) ----------

function setupCards(stateExtra = {}) {
  I18N.setLang('en');
  const els = {};
  const makeEl = (id) => {
    const classes = new Set(id === 'cardsBox' ? ['hidden'] : []);
    return {
      id, html: '', handlers: {}, focused: 0, scrolled: 0,
      classList: {
        toggle(cls, force) { if (force) classes.add(cls); else classes.delete(cls); },
        contains(cls) { return classes.has(cls); },
      },
      addEventListener(type, fn) { this.handlers[type] = fn; },
      scrollIntoView() { this.scrolled++; },
      focus() { this.focused++; },
    };
  };
  const sandbox = {
    window: {},
    VLMorph: (el, html) => { el.html = html; },
    VL: { esc },
    I18N,
  };
  vm.createContext(sandbox);
  vm.runInContext(CARDS_SRC, sandbox, { filename: 'console-cards.js' });

  const sent = [];
  const socketOn = {};
  const ans = {
    'admin:cardsStatus': { ok: true, status: { state: 'none', percent: 0, cards: 0, updated: '', error: '', source: '' } },
    'admin:cardsStart': { ok: true, status: { state: 'setup', percent: 0, cards: 0, updated: '', error: '', source: 'scryfall' } },
    'admin:cardsCancel': { ok: true, status: { state: 'none', percent: 0, cards: 0, updated: '', error: '', source: '' } },
    'admin:cardsRemove': { ok: true, status: { state: 'none', percent: 0, cards: 0, updated: '', error: '', source: '' } },
  };
  const state = { features: { cards: false }, ...stateExtra };
  const ctx = {
    $: (id) => (els[id] ||= makeEl(id)),
    t: (key, params) => I18N.t(key, params),
    state,
    socket: { on: (ev, fn) => { socketOn[ev] = fn; } },
    send: async (event, data, question) => {
      sent.push(JSON.parse(JSON.stringify({ event, data, question })));
      return ans[event];
    },
  };
  const view = sandbox.window.VLConsoleCards(ctx);
  const click = (cardsAct) => els.cardsView.handlers.click({
    target: { closest: () => ({ dataset: { cardsAct } }) },
  });
  const asked = (event) => sent.filter((c) => c.event === event);
  return { view, els, state, ans, sent, socketOn, click, asked };
}

test('the section is hidden without the feature and asks nothing', async () => {
  const { view, els, state, sent } = setupCards();
  state.features = {};
  view.render(state);
  await flush();
  assert.equal(els.cardsBox.classList.contains('hidden'), true);
  assert.equal(els.cardsView.html, '');
  assert.equal(sent.length, 0);
});

test('shown with the feature: the status is asked once, follows pushes, and the buttons send their events', async () => {
  const { view, els, state, ans, socketOn, click, asked } = setupCards();
  view.render(state);
  assert.equal(els.cardsBox.classList.contains('hidden'), false);
  assert.match(els.cardsView.html, /Look up cards during the game\./, 'the default until the answer comes');
  assert.match(els.cardsView.html, /value="both"[^>]* checked/, 'Both is ticked until the answer comes');
  await flush();
  assert.equal(asked('admin:cardsStatus').length, 1);
  assert.deepEqual(asked('admin:cardsStatus')[0].data, {});

  ans['admin:cardsStatus'] = { ok: true, status: { ...READY } };
  view.render(state);
  await flush();
  assert.equal(asked('admin:cardsStatus').length, 1, 'not asked again on the next render');
  socketOn['cards:status']({ ...READY, state: 'loading', percent: 45 });
  assert.match(els.cardsView.html, /role="progressbar"[^>]*aria-valuenow="45"/);
  assert.match(els.cardsView.html, /12,345 cards/);

  click('start');
  await flush();
  assert.deepEqual(asked('admin:cardsStart')[0].data, { source: 'scryfall' }, 'without a pick the download loads the source of the status');
  assert.match(els.cardsView.html, /Setting up …/);

  click('cancel');
  await flush();
  assert.equal(asked('admin:cardsCancel').length, 1);
  assert.match(els.cardsView.html, /Look up cards during the game\./);

  click('remove');
  await flush();
  const remove = asked('admin:cardsRemove')[0];
  assert.deepEqual(remove.data, {});
  assert.equal(remove.question.text, 'Delete all cards? You can download them again.');
  assert.equal(remove.question.ok, 'Delete');
  assert.equal(remove.question.danger, false, 'the confirm button is not red');

  socketOn.disconnect();
  view.render(state);
  await flush();
  assert.equal(asked('admin:cardsStatus').length, 2, 'after a reconnect the status is asked again');
});

test('the ticked source is sent with the download, and stays ticked after a redraw; in the ready state Update loads the loaded source again', async () => {
  const { view, els, state, ans, click, asked } = setupCards();
  view.render(state);
  await flush();
  els.cardsView.handlers.change({
    target: { value: 'mtgjson', name: 'cardsSource', type: 'radio', dataset: { cardsSource: 'mtgjson' } },
  });
  view.render(state);
  assert.match(els.cardsView.html, /value="mtgjson"[^>]* checked/, 'the pick is ticked after the redraw');
  ans['admin:cardsStart'] = { ok: true, status: { state: 'loading', percent: 0, cards: 0, updated: '', error: '', source: 'mtgjson' } };
  click('start');
  await flush();
  assert.deepEqual(asked('admin:cardsStart')[0].data, { source: 'mtgjson' });
  assert.match(els.cardsView.html, /href="https:\/\/mtgjson\.com"/);
  assert.match(els.cardsView.html, /value="mtgjson"[^>]* checked[^>]* disabled/, 'while loading the loading source is ticked and locked');

  const ready = setupCards();
  ready.view.render(ready.state);
  await flush();
  ready.socketOn['cards:status']({ ...READY, source: 'mtgjson' });
  assert.match(ready.els.cardsView.html, /value="mtgjson"[^>]* checked/, 'the loaded source is ticked');
  ready.click('start');
  await flush();
  assert.deepEqual(ready.asked('admin:cardsStart')[0].data, { source: 'mtgjson' }, 'Update loads the same source again');
});

test('Both: without a pick and without loaded cards the download loads both, with loaded both cards Update loads both again, and a pick of Both makes Update load both', async () => {
  // Nothing loaded, nothing picked: the default is Both.
  const fresh = setupCards();
  fresh.view.render(fresh.state);
  await flush();
  fresh.click('start');
  await flush();
  assert.deepEqual(fresh.asked('admin:cardsStart')[0].data, { source: 'both' });

  // Loaded from Both, nothing picked: Update loads Both again.
  const loaded = setupCards();
  loaded.view.render(loaded.state);
  await flush();
  loaded.socketOn['cards:status']({ ...READY, source: 'both' });
  assert.match(loaded.els.cardsView.html, /value="both"[^>]* checked/);
  loaded.click('start');
  await flush();
  assert.deepEqual(loaded.asked('admin:cardsStart')[0].data, { source: 'both' }, 'Update loads both again');

  // Loaded from Scryfall, Both ticked here: Update loads the chosen source.
  const switched = setupCards();
  switched.view.render(switched.state);
  await flush();
  switched.socketOn['cards:status']({ ...READY, source: 'scryfall' });
  switched.els.cardsView.handlers.change({
    target: { value: 'both', name: 'cardsSource', type: 'radio', dataset: { cardsSource: 'both' } },
  });
  switched.view.render(switched.state);
  assert.match(switched.els.cardsView.html, /value="both"[^>]* checked/, 'the pick of Both is ticked');
  switched.ans['admin:cardsStart'] = { ok: true, status: { state: 'loading', percent: 0, cards: 0, updated: '', error: '', source: 'both' } };
  switched.click('start');
  await flush();
  assert.deepEqual(switched.asked('admin:cardsStart')[0].data, { source: 'both' }, 'Update loads the chosen source');
  assert.match(switched.els.cardsView.html, /value="both"[^>]* checked[^>]* disabled/, 'while loading Both is ticked and locked');
});

test('in the phone app the sizes are the phone’s (80 MB for Both) and the download says to keep the app open; on a server nothing changes', () => {
  const appNone = section({ state: 'none', percent: 0, cards: 0, updated: '', error: '' }, 'en', Date.UTC(2026, 0, 10), { app: true });
  assert.match(appNone, /Both – pictures, German and English texts \(about 80 MB\)/);
  assert.match(appNone, /Scryfall – pictures, English \(about 31 MB\)/);
  assert.match(appNone, /MTGJSON – German and English texts, no pictures \(about 53 MB\)/);
  assert.doesNotMatch(appNone, /84 MB/);
  const appDe = section({ state: 'none', percent: 0, cards: 0, updated: '', error: '' }, 'de', Date.UTC(2026, 0, 10), { app: true });
  assert.match(appDe, /Beide – Bilder, deutsche und englische Texte \(etwa 80 MB\)/);
  const appLoading = section({ state: 'loading', percent: 45, cards: 0, updated: '', error: '', source: 'both' }, 'en', Date.UTC(2026, 0, 10), { app: true });
  assert.match(appLoading, /Keep the app open while it downloads\./);
  const appDeLoading = section({ state: 'loading', percent: 45, cards: 0, updated: '', error: '', source: 'both' }, 'de', Date.UTC(2026, 0, 10), { app: true });
  assert.match(appDeLoading, /Lass die App offen, solange es lädt\./);
  assert.equal(I18N.t('cards.sourceBothApp'), 'Beide – Bilder, deutsche und englische Texte (etwa 80 MB)');
  I18N.setLang('en');
  assert.equal(I18N.t('cards.sourceBothApp'), 'Both – pictures, German and English texts (about 80 MB)');
  assert.equal(I18N.t('cards.keepOpenApp'), 'Keep the app open while it downloads.');

  const serverNone = section({ state: 'none', percent: 0, cards: 0, updated: '', error: '' });
  assert.match(serverNone, /about 84 MB/);
  const serverLoading = section({ state: 'loading', percent: 45, cards: 0, updated: '', error: '', source: 'both' });
  assert.doesNotMatch(serverLoading, /Keep the app open/);
});

test('only in the app: a download (and an update) asks first, naming source, size, internet and Wi-Fi', async () => {
  const app = setupCards({ app: true });
  app.view.render(app.state);
  await flush();
  app.click('start');
  await flush();
  const start = app.asked('admin:cardsStart')[0];
  assert.deepEqual(start.data, { source: 'both' });
  assert.ok(start.question, 'the app asks before the download');
  assert.match(start.question.text, /Scryfall · MTGJSON/);
  assert.match(start.question.text, /80 MB/);
  assert.match(start.question.text, /internet/);
  assert.match(start.question.text, /Wi-Fi/);
  assert.equal(start.question.ok, 'Download cards');
  assert.equal(start.question.danger, false);

  // Another ticked source: its name and its size.
  app.els.cardsView.handlers.change({
    target: { value: 'mtgjson', name: 'cardsSource', type: 'radio', dataset: { cardsSource: 'mtgjson' } },
  });
  app.click('start');
  await flush();
  const mtg = app.asked('admin:cardsStart').at(-1);
  assert.deepEqual(mtg.data, { source: 'mtgjson' });
  assert.match(mtg.question.text, /Download MTGJSON \(about 53 MB\)/);

  const server = setupCards();
  server.view.render(server.state);
  await flush();
  server.click('start');
  await flush();
  assert.equal(server.asked('admin:cardsStart')[0].question, undefined, 'on a server the download starts at once');
});

test("focus('cards') scrolls to the section and puts the focus there; other ids do nothing", () => {
  const { view, els, state } = setupCards();
  assert.equal(view.focus('cards'), true);
  assert.equal(els.cardsBox.scrolled, 1);
  assert.equal(els.cardsBox.focused, 1);
  assert.equal(view.focus('transfer'), false);
  state.features = {};
  assert.equal(view.focus('cards'), false, 'without the feature there is nothing to focus');
});

test('console: VLConsoleCards offers the action for the button in the tab Game; show and hide send admin events, errors come back as text', async () => {
  I18N.setLang('en');
  const els = {};
  const makeEl = (id) => {
    const classes = new Set(id === 'cardsBox' ? ['hidden'] : []);
    return {
      id, html: '', handlers: {},
      classList: { toggle(c, f) { if (f) classes.add(c); else classes.delete(c); }, contains: (c) => classes.has(c) },
      addEventListener(type, fn) { this.handlers[type] = fn; },
      scrollIntoView() {}, focus() {},
    };
  };
  const opened = [];
  const vlCards = { open: (opts) => { opened.push(opts); return true; }, close() {}, isOpen: () => false, update() {} };
  const sandbox = { window: {}, VLMorph: (el, html) => { el.html = html; }, VL: { esc, cards: vlCards }, I18N };
  vm.createContext(sandbox);
  vm.runInContext(CARDS_SRC, sandbox, { filename: 'console-cards.js' });
  const sent = [];
  const socketOn = {};
  let answer = { ok: true };
  const ctx = {
    $: (id) => (els[id] ||= makeEl(id)),
    t: (key, params) => I18N.t(key, params),
    state: { features: { cards: true }, displays: 1 },
    socket: {
      on: (ev, fn) => { socketOn[ev] = fn; },
      emit: (ev, data, cb) => { sent.push([ev, data]); cb(answer); },
    },
    send: async (ev, data) => { sent.push([ev, data]); return answer; },
  };
  const originalOpen = vlCards.open;
  const view = sandbox.window.VLConsoleCards(ctx);
  // The factory replaces nothing from outside: the door keeps its own open.
  assert.equal(sandbox.VL.cards.open, originalOpen, 'VL.cards.open is not replaced');
  assert.doesNotMatch(CARDS_SRC, /wrapCardsOpen|api\.open =/);
  // The button in the tab Game (console-game.js) passes { action, onState } itself.
  const gameSrc = fs.readFileSync(path.join(__dirname, '..', 'public', 'console-game.js'), 'utf8');
  assert.match(gameSrc, /VL\.cards\.open\(\{ action: window\.VLConsoleCards\.sheetAction\?\.\(\), onState: window\.VLConsoleCards\.onState \}\)/);
  assert.equal(sandbox.window.VLConsoleCards.sheetAction, view.sheetAction);
  assert.equal(typeof sandbox.window.VLConsoleCards.onState, 'function');
  assert.equal(sandbox.VL.cards.open({ action: sandbox.window.VLConsoleCards.sheetAction(), onState: sandbox.window.VLConsoleCards.onState }), true);
  const act = opened[0].action;
  assert.ok(act && typeof opened[0].onState === 'function');
  assert.equal(act.label({ id: 'c1', name: 'Card' }), 'Show on dashboard');
  assert.equal(act.disabled(), false);
  await act.run({ id: 'c1', name: 'Card' });
  assert.deepEqual(JSON.parse(JSON.stringify(sent.at(-1))), ['admin:cardShow', { kind: 'card', id: 'c1' }]);
  await act.run({ kind: 'word', id: 'flying', name: 'Flying' });
  assert.deepEqual(JSON.parse(JSON.stringify(sent.at(-1))), ['admin:cardShow', { kind: 'word', id: 'flying' }]);
  // Shown by the game master: Hide, and hiding sends the empty hide event.
  socketOn.state({ features: { cards: true, cast: { kind: 'card', id: 'c1', name: 'Card', by: '', byId: null, until: 0 } }, displays: 1 });
  assert.equal(act.label({ id: 'c1', name: 'Card' }), 'Hide');
  await act.run({ id: 'c1', name: 'Card' });
  assert.deepEqual(JSON.parse(JSON.stringify(sent.at(-1))), ['admin:cardHide', {}]);
  // Without a dashboard: off, with the short line why.
  socketOn.state({ features: { cards: true, cast: null }, displays: 0 });
  assert.equal(act.disabled(), true);
  assert.equal(act.hint({ id: 'c1' }), 'No dashboard connected.');
  // A refused show comes back as text for the line in the sheet.
  answer = { error: 'cards.noDash' };
  assert.equal((await act.run({ id: 'c1', name: 'Card' })).errorText, 'No dashboard connected.');
});

// ---------- the loader of the card search (extras-load.js) ----------

function setupLoader() {
  const head = {
    children: [],
    appendChild(el) { this.children.push(el); },
  };
  const makeEl = (tag) => ({
    tagName: tag.toUpperCase(), handlers: {}, removed: false,
    addEventListener(type, fn) { this.handlers[type] = fn; },
    remove() {
      this.removed = true;
      const i = head.children.indexOf(this);
      if (i >= 0) head.children.splice(i, 1);
    },
  });
  const sandbox = {
    window: {},
    document: { head, createElement: makeEl },
    VL: { esc },
  };
  vm.createContext(sandbox);
  vm.runInContext(LOADER_SRC, sandbox, { filename: 'extras-load.js' });
  const fire = (el, type) => el.handlers[type]();
  // the elements in the head for one file (the css by href, the scripts by src)
  const byUrl = (url) => head.children.filter((el) => el.href === url || el.src === url);
  // drive one whole load through: css, texts, the four keyword files, the sheet;
  // before the sheet the fake API is put on the window. failUrl fails that one file.
  const drive = async (sheetApi, failUrl = null) => {
    const one = async (url) => {
      const el = byUrl(url).at(-1);
      if (!el) return;
      fire(el, url === failUrl ? 'error' : 'load');
      await flush();
    };
    await one('/extras/cards.css');
    await one('/extras/source.js');
    await one('/extras/texts.js');
    for (const n of [1, 2, 3, 4]) await one(`/extras/keywords-${n}.js`);
    if (sheetApi) sandbox.window.VLCards = sheetApi;
    await one('/extras/cards.js');
  };
  return { sandbox, head, byUrl, fire, drive, cards: sandbox.VL.cards };
}

test('loader: loads css, texts, the four keyword files and the sheet once in order, then opens it; a second open loads nothing', async () => {
  const { sandbox, head, byUrl, drive, cards } = setupLoader();
  const opened = [];
  const openedPromise = cards.open({ from: 'test' });
  assert.deepEqual(head.children.map((el) => el.href || el.src), ['/extras/cards.css']);
  await drive({ open: (opts) => { opened.push(opts); return true; }, close() {}, isOpen: () => true });
  assert.equal(await openedPromise, true);
  assert.deepEqual(Object.keys(opened[0]), ['from']);
  assert.equal(opened[0].from, 'test');
  assert.deepEqual(head.children.map((el) => el.href || el.src), [
    '/extras/cards.css', '/extras/source.js', '/extras/texts.js',
    '/extras/keywords-1.js', '/extras/keywords-2.js', '/extras/keywords-3.js', '/extras/keywords-4.js',
    '/extras/cards.js',
  ]);
  assert.equal(head.children.length, 8);

  assert.equal(await cards.open(), true);
  assert.equal(head.children.length, 8, 'no file is loaded twice');
  assert.equal(byUrl('/extras/cards.js').length, 1);
  assert.equal(sandbox.window.VLCards.open !== undefined, true);
});

test('loader: two opens while loading share the one load', async () => {
  const { head, byUrl, drive, cards } = setupLoader();
  let calls = 0;
  const p1 = cards.open();
  const p2 = cards.open();
  assert.equal(head.children.length, 1, 'only the css is on its way');
  await drive({ open: () => { calls++; return true; }, close() {}, isOpen: () => false });
  assert.deepEqual(await Promise.all([p1, p2]), [true, true]);
  assert.equal(calls, 2, 'each open call opens the sheet');
  assert.equal(byUrl('/extras/texts.js').length, 1);
  assert.equal(byUrl('/extras/cards.js').length, 1);
});

test('loader: a failed file makes open false, goes again, and the next open tries that file again', async () => {
  const { head, byUrl, fire, drive, cards } = setupLoader();
  const failed = cards.open();
  fire(byUrl('/extras/cards.css').at(-1), 'load');
  await flush();
  fire(byUrl('/extras/source.js').at(-1), 'load');
  await flush();
  const texts1 = byUrl('/extras/texts.js').at(-1);
  fire(texts1, 'error');
  assert.equal(await failed, false);
  assert.equal(texts1.removed, true, 'the failed script is taken out');
  assert.equal(byUrl('/extras/texts.js').length, 0);
  assert.equal(byUrl('/extras/cards.css').length, 1, 'what loaded stays loaded');

  const retried = cards.open();
  await flush();
  assert.equal(byUrl('/extras/texts.js').length, 1, 'the texts are loaded again');
  assert.notEqual(byUrl('/extras/texts.js').at(-1), texts1);
  await drive({ open: () => true, close() {}, isOpen: () => false });
  assert.equal(await retried, true);
  assert.equal(head.children.length, 8);
});

test('loader: one keyword file failing still opens the sheet, only its words are missing', async () => {
  const { byUrl, drive, cards } = setupLoader();
  const opened = cards.open();
  await drive({ open: () => true, close() {}, isOpen: () => false }, '/extras/keywords-2.js');
  assert.equal(await opened, true, 'the sheet opens without keywords-2');
  assert.equal(byUrl('/extras/keywords-2.js').length, 0, 'the failed file is taken out');
  assert.equal(byUrl('/extras/cards.js').length, 1);
});

test('loader: update follows the sheet and survives its absence', async () => {
  const { drive, cards } = setupLoader();
  cards.update({ displays: 1 }); // no sheet: nothing breaks
  const seen = [];
  const p = cards.open();
  await drive({ open: () => true, close() {}, isOpen: () => false, update: (s) => seen.push(s) });
  assert.equal(await p, true);
  cards.update({ displays: 2 });
  assert.deepEqual(seen, [{ displays: 2 }]);
});

test('loader: a failing stylesheet stops the load and can be tried again', async () => {
  const { byUrl, fire, drive, cards } = setupLoader();
  const failed = cards.open();
  const css1 = byUrl('/extras/cards.css').at(-1);
  fire(css1, 'error');
  assert.equal(await failed, false);
  assert.equal(css1.removed, true);
  assert.equal(byUrl('/extras/texts.js').length, 0, 'no script without the styles');

  const retried = cards.open();
  assert.equal(byUrl('/extras/cards.css').length, 1, 'the css is loaded again');
  await drive({ open: () => true, close() {}, isOpen: () => false });
  assert.equal(await retried, true);
});

test('loader: scripts without the sheet are no success and are loaded again on the next try', async () => {
  const { byUrl, drive, cards } = setupLoader();
  const failed = cards.open();
  await drive(null); // the scripts load, but no VLCards appears
  assert.equal(await failed, false);
  assert.equal(byUrl('/extras/cards.js').length, 0, 'the useless scripts are taken out');

  const retried = cards.open();
  await flush();
  assert.equal(byUrl('/extras/cards.css').length, 1, 'the css stays');
  await drive({ open: () => true, close() {}, isOpen: () => false });
  assert.equal(await retried, true);
});

test('loader: close and isOpen follow the sheet and survive its absence', async () => {
  const { sandbox, drive, cards } = setupLoader();
  assert.equal(cards.isOpen(), false);
  cards.close(); // no sheet: nothing breaks
  let closed = 0;
  let openNow = false;
  const p = cards.open();
  await drive({ open: () => { openNow = true; return true; }, close: () => { closed++; openNow = false; }, isOpen: () => openNow });
  assert.equal(await p, true);
  assert.equal(cards.isOpen(), true);
  cards.close();
  assert.equal(closed, 1);
  assert.equal(cards.isOpen(), false);
  assert.equal(sandbox.window.VL.cards, cards);
});

test('public/extras/*.js names no http(s) address; the two source links stand once in i18n.js', () => {
  // The sheet fetches only paths of this server. The two source addresses are
  // links a person taps (on the card and in the console); nothing is fetched
  // from them. They stand once, with their names, in public/i18n.js
  // (I18N.cardSources), which both pages load - so they are allowed exactly
  // there and in no copy in the sheet or the console.
  const dir = path.join(__dirname, '..', 'public', 'extras');
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.js'));
  assert.ok(files.length > 0, 'the scripts of the sheet were read');
  for (const f of files) assert.doesNotMatch(fs.readFileSync(path.join(dir, f), 'utf8'), /https?:\/\//, f);
  assert.doesNotMatch(CARDS_SRC, /https:\/\/scryfall\.com|https:\/\/mtgjson\.com/, 'no second copy in the console');
  const shared = fs.readFileSync(path.join(__dirname, '..', 'public', 'i18n.js'), 'utf8');
  for (const address of ['https://scryfall.com', 'https://mtgjson.com']) {
    assert.equal(shared.split(address).length - 1, 1, `${address} stands once in i18n.js`);
  }
});

// ---------- the wiring in the page ----------

test('index.html: the loader after common.js, the cards section above the transfer, the cards button in the dice row', () => {
  assert.ok(INDEX.indexOf('/extras-load.js') > INDEX.indexOf('/common.js'), 'extras-load after common.js');
  assert.ok(INDEX.indexOf('/console-cards.js') < INDEX.indexOf('/console-game.js'), 'console-cards before console-game');
  assert.ok(INDEX.indexOf('/console-cards.js') < INDEX.indexOf('/console-settings.js'), 'console-cards before console-settings');

  const boxAt = INDEX.indexOf('id="cardsBox"');
  const transferAt = INDEX.indexOf('id="transferBox"');
  assert.ok(boxAt > 0 && boxAt < transferAt, 'the cards section stands directly above the transfer section');
  const box = INDEX.slice(Math.max(0, boxAt - 200), transferAt);
  assert.match(box, /class="con-sec con-card con-cards hidden"/, 'no longer server-only: the section is in the phone app, too');
  assert.doesNotMatch(box, /id="cardsBox"[^>]*server-only/, 'the cards section shows in the app as on a server');
  assert.match(box, /data-i18n="cards\.section"/);
  assert.match(box, /data-info="cards\.info"/, 'the (i) of the section');

  const rollAt = INDEX.indexOf('id="rollBtns"');
  const rerollAt = INDEX.indexOf('id="gameReroll"');
  const againAt = INDEX.indexOf('id="againBox"');
  assert.ok(rollAt > 0 && rollAt < rerollAt && rerollAt < againAt, 'the dice row stands in the dice card');
  assert.doesNotMatch(INDEX, /cardsGameView|cardsGameBox/, 'no row of its own for the cards button in the tab Game');
  assert.doesNotMatch(INDEX, /cards\.heading/);
  // The cards button is filled into the dice row by console-game.js, as a fourth equal button.
  assert.match(GAME_SRC, /VLConsoleCards\.gameHtml\(cardsFeature/);
  assert.match(GAME_SRC, /has-cards/);
  assert.doesNotMatch(GAME_SRC, /cardsGameView/);
  const cardsCss = fs.readFileSync(path.join(__dirname, '..', 'styles', 'console', 'cards.css'), 'utf8');
  assert.doesNotMatch(cardsCss, /con-cards-game-actions/, 'the style of the old row is gone');
  const gameCss = fs.readFileSync(path.join(__dirname, '..', 'styles', 'console', 'game.css'), 'utf8');
  assert.match(gameCss, /\.dice-row\.has-cards \{[^}]*repeat\(4, minmax\(0, 1fr\)\)/, 'four columns in one row');
  assert.match(gameCss, /\.dice-btn \{[^}]*min-height: 3rem/, 'every button at least 44 px high');
});
