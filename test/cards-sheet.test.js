// The card search sheet (public/extras/): its texts, the HTML of the list and of a card, and
// the order of the requests. All data is made up; the "server" is a stand-in passed in.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const texts = require('../public/extras/texts.js');
const cards = require('../public/extras/cards.js');

const en = { lang: 'en' };
const de = { lang: 'de' };

function deferred() {
  let resolve, reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// --- texts

test('both languages have the same keys, with the texts of the sheet', () => {
  assert.deepEqual(Object.keys(texts.de).sort(), Object.keys(texts.en).sort());
  assert.deepEqual(texts.en, {
    'cards.title': 'Cards',
    'cards.searchLabel': 'Card or keyword',
    'cards.empty': 'Type a card name or a keyword.',
    'cards.none': 'Nothing found for “{text}”. Card names are in English.',
    'cards.noConnection': 'No connection to the server.',
    'cards.tryAgain': 'Try again',
    'cards.back': 'Back',
    'cards.close': 'Close',
    'cards.rulings': 'Rulings ({n})',
    'cards.illustratedBy': 'Illustrated by {artist}',
    'cards.noPicture': 'No picture without internet',
    'cards.searching': 'Searching …',
    'cards.englishText': 'English text',
    'cards.germanText': 'German text',
    'cards.noGuarantee': 'No guarantee',
    'cards.keywords': 'Keywords',
    'cards.showOnDashboard': 'Show on dashboard',
    'cards.hide': 'Hide',
    'cards.noDashboard': 'No dashboard connected.',
    'cards.onDashboard': '{name} is on the dashboard',
  });
  assert.deepEqual(texts.de, {
    'cards.title': 'Karten',
    'cards.searchLabel': 'Karte oder Schlüsselwort',
    'cards.empty': 'Gib einen Kartennamen oder ein Schlüsselwort ein.',
    'cards.none': 'Nichts gefunden zu „{text}“. Kartennamen sind auf Englisch.',
    'cards.noConnection': 'Keine Verbindung zum Server.',
    'cards.tryAgain': 'Erneut versuchen',
    'cards.back': 'Zurück',
    'cards.close': 'Schließen',
    'cards.rulings': 'Rulings ({n})',
    'cards.illustratedBy': 'Illustration: {artist}',
    'cards.noPicture': 'Kein Bild ohne Internet',
    'cards.searching': 'Suche läuft …',
    'cards.englishText': 'Englischer Text',
    'cards.germanText': 'Deutscher Text',
    'cards.noGuarantee': 'Ohne Gewähr',
    'cards.keywords': 'Schlüsselwörter',
    'cards.showOnDashboard': 'Am Dashboard zeigen',
    'cards.hide': 'Ausblenden',
    'cards.noDashboard': 'Kein Dashboard verbunden.',
    'cards.onDashboard': '{name} ist auf dem Dashboard',
  });
});

test('t fills the placeholders and follows the language', () => {
  assert.equal(texts.t('cards.title'), 'Cards');
  assert.equal(texts.tFor('de', 'cards.rulings', { n: 3 }), 'Rulings (3)');
  assert.equal(texts.tFor('en', 'cards.illustratedBy', { artist: 'Ann' }), 'Illustrated by Ann');
  assert.equal(texts.tFor('de', 'cards.none', { text: 'xyz' }), 'Nichts gefunden zu „xyz“. Kartennamen sind auf Englisch.');
  assert.equal(texts.tFor('en', 'cards.unknown'), 'cards.unknown');
});

// --- the list and its states

test('the results are buttons with name and type, everything escaped', () => {
  const html = cards.resultsHtml([
    { id: 'a"<1>', name: '<script>alert("x")</script>', type: "Creature & 'quotes'" },
    { id: 'b', name: 'Plain', type: '' },
  ], en);
  assert.ok(html.includes('<button type="button" class="vlcards-result" data-card-id="a&quot;&lt;1&gt;">'));
  assert.ok(!html.includes('<script>'));
  assert.ok(html.includes('&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;'));
  assert.ok(html.includes('Creature &amp; &#39;quotes&#39;'));
  assert.ok(html.includes('lang="en"'));
  assert.ok(!html.includes('undefined'));
  assert.equal(cards.resultsHtml([], en), '');
  assert.equal(cards.resultsHtml(null, en), '');
});

test('the states: empty, searching, nothing found and no connection', () => {
  assert.ok(cards.emptyHtml(en).includes('Type a card name or a keyword.'));
  assert.ok(cards.emptyHtml(de).includes('Gib einen Kartennamen oder ein Schlüsselwort ein.'));
  assert.ok(cards.searchingHtml(en).includes('role="status"'));
  assert.ok(cards.searchingHtml(de).includes('Suche läuft …'));
  const none = cards.noneHtml('<b>xyz</b>', en);
  assert.ok(none.includes('Nothing found for “&lt;b&gt;xyz&lt;/b&gt;”. Card names are in English.'));
  assert.ok(!none.includes('<b>xyz'));
  const err = cards.errorHtml(en);
  assert.ok(err.includes('No connection to the server.'));
  assert.ok(err.includes('data-action="retry" data-retry="search"'));
  assert.ok(err.includes('>Try again</button>'));
  assert.ok(cards.errorHtml({ ...de, back: true, retry: 'card' }).includes('data-retry="card"'));
});

// --- one card

test('a creature: picture, mana, type, text with breaks, power/toughness, artist, rulings', () => {
  const card = {
    id: 'id/1', name: 'Example <Dragon>',
    faces: [{
      name: 'Example <Dragon>', mana: '{3}{R}', type: 'Creature — Dragon',
      text: 'Flying\nIt deals <1> damage & more.',
      power: '3', toughness: '3', loyalty: '', defense: '', artist: 'Ann "A" <art>', image: true,
    }],
  };
  const html = cards.cardHtml(card, [
    { date: '2024-01-02', text: 'Ruling <one>.' },
    { date: '2024-02-03', text: 'Ruling two.' },
  ], en);
  assert.ok(html.includes('data-action="back">← Back</button>'));
  assert.ok(html.includes('<div class="vlcards-detail-main" lang="en">'));
  assert.ok(html.includes('<h2 class="vlcards-name" lang="en">Example &lt;Dragon&gt;</h2>'));
  assert.ok(html.includes('src="/api/cards/image/id%2F1/0"'));
  assert.ok(html.includes('alt="Example &lt;Dragon&gt;"'));
  assert.ok(html.includes('class="vlcards-nopic" hidden>No picture without internet</p>'));
  assert.ok(html.includes('<p class="vlcards-mana"><span class="vlcards-sym" role="img" aria-label="{3}">3</span><span class="vlcards-sym" role="img" aria-label="{R}">R</span></p>'));
  assert.ok(!html.includes('<p class="vlcards-mana">{3}{R}</p>'));
  assert.ok(html.includes('<p class="vlcards-type">Creature — Dragon</p>'));
  assert.ok(html.includes('Flying<br>\nIt deals &lt;1&gt; damage &amp; more.'));
  assert.ok(html.includes('<p class="vlcards-stat">3/3</p>'));
  assert.ok(html.includes('<p class="vlcards-artist">Illustrated by Ann &quot;A&quot; &lt;art&gt;</p>'));
  assert.ok(html.includes('™ &amp; © Wizards of the Coast'));
  assert.ok(!html.includes('Example <Dragon>'));
  // rulings: closed, with number and dates, texts escaped
  assert.ok(html.includes('<details class="vlcards-rulings"><summary>Rulings (2)</summary>'));
  assert.ok(!/<details[^>]*\sopen/.test(html));
  assert.ok(html.includes('<time datetime="2024-01-02">2024-01-02</time> Ruling &lt;one&gt;.'));
});

test('symbols in the mana and in the text are chips; HTML in the text stays text', () => {
  const card = {
    id: 'sym', name: 'Symbol Card',
    faces: [{
      name: 'Symbol Card', mana: '{2}{U}', type: 'Instant',
      text: 'Tap {T} for {W/U} or {CHAOS}. <script>alert(1)</script> <b>bold</b> {<i>x</i>}',
      power: '', toughness: '', loyalty: '', defense: '', artist: '', image: false,
    }],
  };
  const html = cards.cardHtml(card, [{ date: '2024-01-01', text: 'Pay {T} <now>.' }], en);
  assert.ok(html.includes('class="vlcards-sym" role="img" aria-label="{2}">2</span>'));
  assert.ok(html.includes('class="vlcards-sym" role="img" aria-label="{U}">U</span>'));
  assert.ok(html.includes('class="vlcards-sym" role="img" aria-label="{T}">T</span>'));
  assert.ok(html.includes('class="vlcards-sym" role="img" aria-label="{W/U}">W/U</span>'));
  assert.ok(html.includes('class="vlcards-sym" role="img" aria-label="{CHAOS}">CHAOS</span>'));
  assert.ok(!html.includes('{2}{U}'));
  assert.ok(!html.includes('<script>'));
  assert.ok(!html.includes('<b>bold</b>'));
  assert.ok(!html.includes('<i>x</i>'));
  assert.ok(!html.includes('<now>'));
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(html.includes('&lt;b&gt;bold&lt;/b&gt;'));
  const css = fs.readFileSync(path.join(__dirname, '..', 'public/extras/cards.css'), 'utf8');
  const at = css.indexOf('.vlcards-sym {');
  const block = css.slice(at, css.indexOf('}', at));
  assert.ok(block.includes('border-radius: 999px'));
  assert.ok(block.includes('background: var(--color-surface-700)'));
  assert.ok(block.includes('color: var(--color-ink-100)'));
});

test('a planeswalker and a battle show loyalty and defense instead of power/toughness', () => {
  const walker = { id: 'w', name: 'Walker', faces: [{ name: 'Walker', mana: '{2}{U}', type: 'Legendary Planeswalker', text: '+1: Draw.', power: '', toughness: '', loyalty: '4', defense: '', artist: '', image: false }] };
  const htmlW = cards.cardHtml(walker, [], en);
  assert.ok(htmlW.includes('<p class="vlcards-stat">4</p>'));
  assert.ok(!htmlW.includes('vlcards-picbox'), 'image false: no picture area at all');
  assert.ok(!htmlW.includes('No picture without internet'));
  assert.ok(!htmlW.includes('<img'));
  assert.ok(!htmlW.includes('Illustrated by'));
  assert.ok(!htmlW.includes('<details'));

  const battle = { id: 'b', name: 'Battle', faces: [{ name: 'Battle', mana: '', type: 'Battle — Siege', text: 'When Battle enters, explore.', power: '', toughness: '', loyalty: '', defense: '5', artist: 'Bo', image: true }] };
  const htmlB = cards.cardHtml(battle, undefined, de);
  assert.ok(htmlB.includes('<p class="vlcards-stat">5</p>'));
  assert.ok(htmlB.includes('Illustration: Bo'));
  assert.ok(!htmlB.includes('undefined'));
});

test('a second face stands below the first, each with its own picture and text', () => {
  const card = {
    id: 'two', name: 'Front // Back',
    faces: [
      { name: 'Front', mana: '{1}{G}', type: 'Creature', text: 'Front text.', power: '2', toughness: '2', loyalty: '', defense: '', artist: 'A', image: true },
      { name: 'Back', mana: '{W}', type: 'Instant', text: 'Back text.', power: '', toughness: '', loyalty: '', defense: '', artist: 'B', image: false },
    ],
  };
  const html = cards.cardHtml(card, [], en);
  assert.ok(html.includes('<h3 class="vlcards-face-name">Front</h3>'));
  assert.ok(html.includes('<h3 class="vlcards-face-name">Back</h3>'));
  assert.ok(html.indexOf('Front text.') < html.indexOf('Back text.'));
  assert.ok(html.includes('/api/cards/image/two/0'));
  assert.ok(!html.includes('/api/cards/image/two/1'));
  // the second face has image false: no picture area and no "no picture" line for it
  assert.equal(html.split('<div class="vlcards-picbox').length - 1, 1);
  assert.ok(!html.includes('vlcards-picbox is-nopic'));
  assert.ok(!html.includes('<p class="vlcards-nopic">No picture without internet'));
  assert.ok(html.includes('<section class="vlcards-face"><div class="vlcards-face-text">'));
});

test('a plane or phenomenon gets the sideways picture; other types do not', () => {
  for (const type of ['Plane — Example', 'Phenomenon']) {
    const card = { id: 'p', name: 'P', faces: [{ name: 'P', mana: '', type, text: '', power: '', toughness: '', loyalty: '', defense: '', artist: '', image: true }] };
    assert.ok(cards.cardHtml(card, [], en).includes('vlcards-picbox is-sideways'), type);
    assert.equal(cards.isSideways(type), true);
  }
  const normal = { id: 'p', name: 'P', faces: [{ name: 'P', mana: '', type: 'Creature', text: '', power: '1', toughness: '1', loyalty: '', defense: '', artist: '', image: true }] };
  assert.ok(!cards.cardHtml(normal, [], en).includes('is-sideways'));
  assert.equal(cards.isSideways('Planeswalker'), false);
});

test('missing values show nothing extra and never the word undefined', () => {
  assert.equal(cards.cardHtml({}, [], en).includes('undefined'), false);
  const html = cards.cardHtml({ id: '', name: '', faces: [{}] }, null, en);
  assert.ok(!html.includes('undefined'));
  assert.ok(!html.includes('<img'));
  assert.ok(!html.includes('vlcards-stat'));
  assert.ok(!html.includes('vlcards-artist'));
  assert.ok(!html.includes('vlcards-mana'));
  assert.ok(!html.includes('<details'));
  assert.ok(!html.includes('vlcards-picbox'));
  assert.ok(!html.includes('No picture without internet'));
  assert.equal(cards.statLine({}), '');
  assert.equal(cards.statLine({ power: '0', toughness: '0' }), '0/0');
  assert.equal(cards.statLine({ power: '', toughness: '', loyalty: '3', defense: '5' }), '3');
  assert.equal(cards.imageUrl('', 0), '');
  assert.equal(cards.imageUrl('a b', 1), '/api/cards/image/a%20b/1');
});

// --- German texts, the second source, and cards without a picture

const germanCard = {
  id: 'g1', name: 'Example Dragon',
  faces: [{
    name: 'Example Dragon', mana: '{3}{R}', type: 'Creature — Dragon',
    text: 'Flying\nIt deals 1 damage.',
    de: {
      name: 'Beispiel-Drache', type: 'Kreatur — Drache',
      text: 'Flug\n{R}: Er fügt 1 Schadenspunkt zu.',
    },
    power: '3', toughness: '3', loyalty: '', defense: '', artist: 'Ann', image: '',
  }],
};

test('in German a face with de text shows name, type and text in German, English name small below the title', () => {
  const html = cards.cardHtml(germanCard, [], de);
  assert.ok(html.includes('<h2 class="vlcards-name" lang="de">Beispiel-Drache</h2>'));
  assert.ok(html.includes('<p class="vlcards-name-en" lang="en">Example Dragon</p>'));
  assert.ok(html.indexOf('Beispiel-Drache') < html.indexOf('vlcards-name-en'));
  assert.ok(html.indexOf('vlcards-name-en') < html.indexOf('Kreatur — Drache'));
  assert.ok(html.includes('<p class="vlcards-type" lang="de">Kreatur — Drache</p>'));
  assert.ok(html.includes('<p class="vlcards-text" lang="de">Flug<br>\n'));
  assert.ok(html.includes('class="vlcards-sym" role="img" aria-label="{R}">R</span>'));
  assert.ok(!html.includes('Creature — Dragon'));
  assert.ok(!html.includes('It deals 1 damage.'));
  assert.ok(html.includes('data-action="toggle-lang">Englischer Text</button>'));
  assert.ok(html.includes('class="vlcards-langbtn" data-action="toggle-lang"'));
});

test('the toggle state shows the card in English and offers the German text back', () => {
  const html = cards.cardHtml(germanCard, [], { ...de, english: true });
  assert.ok(html.includes('<h2 class="vlcards-name" lang="en">Example Dragon</h2>'));
  assert.ok(html.includes('<p class="vlcards-type">Creature — Dragon</p>'));
  assert.ok(html.includes('It deals 1 damage.'));
  assert.ok(!html.includes('Beispiel-Drache'));
  assert.ok(!html.includes('Kreatur — Drache'));
  assert.ok(html.includes('data-action="toggle-lang">Deutscher Text</button>'));
});

test('in English the sheet stays as it is: no de texts and no toggle', () => {
  const html = cards.cardHtml(germanCard, [], en);
  assert.ok(html.includes('<h2 class="vlcards-name" lang="en">Example Dragon</h2>'));
  assert.ok(html.includes('It deals 1 damage.'));
  assert.ok(!html.includes('Beispiel-Drache'));
  assert.ok(!html.includes('Flug'));
  assert.ok(!html.includes('toggle-lang'));
  assert.ok(!html.includes('vlcards-name-en'));
});

test('a face without German text (or with empty German text) shows the English one in German', () => {
  const card = {
    id: 'mix', name: 'Front // Back',
    faces: [
      { ...germanCard.faces[0], name: 'Front' },
      {
        name: 'Back', mana: '{W}', type: 'Instant', text: 'Back text.',
        de: { name: 'Rückseite', type: 'Spontanzauber', text: '' },
        power: '', toughness: '', loyalty: '', defense: '', artist: '', image: false,
      },
    ],
  };
  const html = cards.cardHtml(card, [], de);
  assert.ok(html.includes('Beispiel-Drache'));
  assert.ok(html.includes('<span class="vlcards-sym"'));
  assert.ok(html.includes('<h3 class="vlcards-face-name">Back</h3>'));
  assert.ok(!html.includes('<h3 class="vlcards-face-name" lang="de">Rückseite</h3>'));
  assert.ok(html.includes('Back text.'));
  assert.ok(!html.includes('Spontanzauber'));
  const face = cards.faceHtml(germanCard, germanCard.faces[0], 0, de);
  assert.ok(face.includes('lang="de">Flug'));
  assert.ok(cards.faceHtml(germanCard, germanCard.faces[0], 0, en).includes('It deals 1 damage.'));
});

test('in German the result list shows the German name first and the English one below it', () => {
  // The one format the store really sends for a German hit: de is a string.
  const html = cards.resultsHtml([
    { id: 'g1', name: 'Example Dragon', type: 'Creature — Dragon', de: 'Beispiel-Drache' },
    { id: 'g2', name: 'Plain', type: 'Instant', de: 'Klar' },
    { id: 'g3', name: 'No German', type: 'Land' },
  ], de);
  assert.ok(html.includes('<span class="vlcards-result-name" lang="de">Beispiel-Drache</span><span class="vlcards-result-name-en" lang="en">Example Dragon</span>'));
  assert.ok(html.indexOf('Beispiel-Drache') < html.indexOf('Example Dragon'));
  assert.ok(html.includes('<span class="vlcards-result-name" lang="de">Klar</span><span class="vlcards-result-name-en" lang="en">Plain</span>'));
  assert.ok(html.includes('<span class="vlcards-result-name" lang="en">No German</span>'));
  const enHtml = cards.resultsHtml([
    { id: 'g1', name: 'Example Dragon', type: 'Creature — Dragon', de: 'Beispiel-Drache' },
  ], en);
  assert.ok(enHtml.includes('<span class="vlcards-result-name" lang="en">Example Dragon</span>'));
  assert.ok(!enHtml.includes('Beispiel-Drache'));
  assert.ok(!enHtml.includes('vlcards-result-name-en'));
});

test("a card without a picture (image '' or false) shows no picture area, no line and no request", () => {
  const html = cards.cardHtml(germanCard, [], de);
  assert.ok(!html.includes('vlcards-picbox'));
  assert.ok(!html.includes('<img'));
  assert.ok(!html.includes('/api/cards/image/'));
  assert.ok(!html.includes('No picture'));
  assert.ok(!html.includes('Kein Bild'));
  assert.ok(html.includes('Flug'));
  // image false is what the server sends for a face without a picture
  // address (publicCard): the same, no area and no small line; the text
  // stands in the face without a picture box before it.
  const noDownload = cards.cardHtml(
    { id: 'x', name: 'X', faces: [{ name: 'X', type: 'Creature', text: 'Text.', image: false }] }, [], en,
  );
  assert.ok(!noDownload.includes('vlcards-picbox'));
  assert.ok(!noDownload.includes('No picture'));
  assert.ok(!noDownload.includes('<img'));
  assert.ok(noDownload.includes('<section class="vlcards-face"><div class="vlcards-face-text">'));
  // image true keeps its box; the line is in it hidden and only shows when
  // loading that picture fails (the DOM code unhides it on error).
  const withPicture = cards.cardHtml(
    { id: 'x', name: 'X', faces: [{ name: 'X', image: true }] }, [], en,
  );
  assert.ok(withPicture.includes('<p class="vlcards-nopic" hidden>No picture without internet</p>'));
});

test('the source of the data is named below the card, as a link with the short notice', () => {
  const enHtml = cards.cardHtml(germanCard, [], { ...en, source: 'scryfall' });
  assert.ok(enHtml.includes('<a href="https://scryfall.com" target="_blank" rel="noopener noreferrer">Scryfall</a> · No guarantee'));
  assert.ok(enHtml.includes('™ &amp; © Wizards of the Coast'));
  assert.ok(enHtml.indexOf('vlcards-copyright') < enHtml.indexOf('https://scryfall.com'));

  const deHtml = cards.cardHtml({ ...germanCard, source: 'mtgjson' }, [], de);
  assert.ok(deHtml.includes('<a href="https://mtgjson.com" target="_blank" rel="noopener noreferrer">MTGJSON</a> · Ohne Gewähr'));

  // Both sources: each name its own link, in the form used today.
  const bothEn = cards.cardHtml(germanCard, [], { ...en, source: 'both' });
  assert.ok(bothEn.includes('<a href="https://scryfall.com" target="_blank" rel="noopener noreferrer">Scryfall</a> · <a href="https://mtgjson.com" target="_blank" rel="noopener noreferrer">MTGJSON</a> · No guarantee'));
  assert.ok(!bothEn.includes('>both<'), 'never the bare word both on the page');
  const bothDe = cards.cardHtml({ ...germanCard, source: 'both' }, [], de);
  assert.ok(bothDe.includes('<a href="https://scryfall.com" target="_blank" rel="noopener noreferrer">Scryfall</a> · <a href="https://mtgjson.com" target="_blank" rel="noopener noreferrer">MTGJSON</a> · Ohne Gewähr'));
  assert.ok(!bothDe.includes('>both<'));

  // missing or unknown source: as today, only the copyright line
  for (const html of [
    cards.cardHtml(germanCard, [], en),
    cards.cardHtml({ ...germanCard, source: 'elsewhere' }, [], de),
    cards.cardHtml(germanCard, [], { ...de, source: '' }),
  ]) {
    assert.ok(!html.includes('<a href='));
    assert.ok(!html.includes('No guarantee'));
    assert.ok(!html.includes('Ohne Gewähr'));
    assert.ok(html.includes('™ &amp; © Wizards of the Coast'));
  }
});

test('with both sources the English text switch is unchanged: German text in German, the English picture stays', () => {
  const bothCard = { ...germanCard, source: 'both', faces: [{ ...germanCard.faces[0], image: true }] };
  const deHtml = cards.cardHtml(bothCard, [], de);
  assert.ok(deHtml.includes('src="/api/cards/image/g1/0"'), 'the picture from Scryfall is there');
  assert.ok(deHtml.includes('<p class="vlcards-text" lang="de">Flug<br>\n'), 'the German text from MTGJSON stands');
  assert.ok(!deHtml.includes('It deals 1 damage.'));
  assert.ok(deHtml.includes('data-action="toggle-lang">Englischer Text</button>'));
  assert.ok(deHtml.includes('<a href="https://scryfall.com"'), 'and both names are linked below the card');
  const enHtml = cards.cardHtml(bothCard, [], { ...de, english: true });
  assert.ok(enHtml.includes('It deals 1 damage.'), 'the switch still shows the English text');
  assert.ok(!enHtml.includes('Flug'));
  assert.ok(enHtml.includes('data-action="toggle-lang">Deutscher Text</button>'));
});

test('the toggle and the small lines keep their sizes in the CSS', () => {
  const css = fs.readFileSync(path.join(__dirname, '..', 'public/extras/cards.css'), 'utf8');
  const btnAt = css.indexOf('.vlcards-langbtn {');
  assert.ok(btnAt >= 0);
  const btn = css.slice(btnAt, css.indexOf('}', btnAt));
  assert.ok(btn.includes('min-height: var(--tap)'));
  assert.ok(btn.includes('min-width: 10rem'));
  const nameAt = css.indexOf('.vlcards-name-en {');
  assert.ok(nameAt >= 0);
  const name = css.slice(nameAt, css.indexOf('}', nameAt));
  assert.ok(name.includes('font-size: 0.85rem'));
  assert.ok(name.includes('color: var(--color-ink-300)'));
  assert.ok(name.includes('min-height: 1.15rem'));
  const srcAt = css.indexOf('.vlcards-source a {');
  assert.ok(srcAt >= 0);
  assert.ok(css.slice(srcAt, css.indexOf('}', srcAt)).includes('color: inherit'));
  const enAt = css.indexOf('.vlcards-result-name-en {');
  assert.ok(enAt >= 0);
  assert.ok(css.slice(enAt, css.indexOf('}', enAt)).includes('font-size: 0.85rem'));
});

// --- keywords on the card, in the search and on their own page

const WORDS = [
  { id: 'flying', name: 'Flying', de: 'Fliegend', text: { en: 'Only flying or reach can block it.', de: 'Nur Fliegend oder Reichweite kann sie blocken.' } },
  { id: 'haste', name: 'Haste', de: 'Eile', text: { en: 'It may attack right away.', de: 'Sie darf sofort angreifen.' } },
  { id: 'plain', name: 'Plain', text: { en: 'Plain text.', de: 'Klartext.' } },
];

test('on a card: keyword buttons below the text, the explanation in the page language, unknown ids skipped', () => {
  const card = { id: 'k1', name: 'Word Card', faces: [{ name: 'Word Card', type: 'Creature', text: 'Flying haste.', image: false }] };
  const enHtml = cards.cardHtml(card, [], { ...en, words: ['flying', 'haste', 'nope', 'flying'], entries: WORDS });
  assert.ok(enHtml.indexOf('Flying haste.') < enHtml.indexOf('vlcards-keywords'), 'below the card text');
  assert.ok(enHtml.includes('<h3 class="vlcards-keywords-title">Keywords</h3>'));
  assert.ok(enHtml.includes('data-word-toggle="flying" aria-expanded="false"'));
  assert.ok(enHtml.includes('>Only flying or reach can block it.</p>'));
  assert.ok(!enHtml.includes('nope'), 'an unknown id is skipped');
  assert.equal(enHtml.split('data-word-toggle="flying"').length - 1, 1, 'no repeats');
  assert.ok(enHtml.includes('class="vlcards-word-text" id="vlcards-word-flying" aria-hidden="true"'));

  const deHtml = cards.cardHtml(card, [], { ...de, words: ['flying', 'plain'], entries: WORDS });
  assert.ok(deHtml.includes('<h3 class="vlcards-keywords-title">Schlüsselwörter</h3>'));
  assert.ok(deHtml.includes('lang="de">Fliegend</span><span class="vlcards-word-name-en" lang="en">Flying</span>'), 'German name first, English small');
  assert.ok(deHtml.includes('lang="de">Nur Fliegend oder Reichweite kann sie blocken.</p>'));
  // Without words (or without their texts) there is no keyword section.
  assert.ok(!cards.cardHtml(card, [], en).includes('vlcards-keywords'));
  assert.ok(!cards.cardHtml(card, [], { ...en, words: ['flying'], entries: [] }).includes('vlcards-keywords'));
});

test('the keyword buttons are 44 px and their explanation opens in 160 ms, still without motion when animations are off', () => {
  const css = fs.readFileSync(path.join(__dirname, '..', 'public/extras/cards.css'), 'utf8');
  const btnAt = css.indexOf('.vlcards-word-btn {');
  assert.ok(btnAt >= 0);
  assert.ok(css.slice(btnAt, css.indexOf('}', btnAt)).includes('min-height: var(--tap)'));
  const textAt = css.indexOf('.vlcards-word-text {');
  const text = css.slice(textAt, css.indexOf('}', textAt));
  assert.ok(text.includes('grid-template-rows: 0fr'));
  assert.ok(text.includes('160ms'));
  assert.ok(css.includes('.vlcards-word-text.is-open'));
  assert.ok(css.includes('body.no-anim .vlcards-word-text { transition: none; }'));
  assert.ok(css.includes('@media (prefers-reduced-motion: reduce)'));
  const reduced = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'));
  assert.ok(reduced.includes('.vlcards-word-text { transition: none; }'));
});

test('in the search: the keyword group stands above the cards, at most 10, names in the page language', () => {
  const html = cards.resultsHtml([{ id: 'c1', name: 'Card One', type: 'Creature' }], { ...de, words: ['haste', 'flying', 'nope'], entries: WORDS });
  assert.ok(html.indexOf('Schlüsselwörter') < html.indexOf('Card One'), 'the group is above the cards');
  assert.ok(html.includes('data-word-id="haste"'));
  assert.ok(html.includes('lang="de">Eile</span><span class="vlcards-word-name-en" lang="en">Haste</span>'));
  assert.ok(!html.includes('data-word-id="nope"'));
  const many = Array.from({ length: 12 }, (_, i) => ({ id: `w${i}`, name: `Word${i}`, text: { en: 'x' } }));
  const group = cards.searchWordsHtml(many.map((w) => w.id), { ...en, entries: many });
  assert.equal(group.split('data-word-id=').length - 1, 10, 'at most 10 words');
  // Words without cards still show the group; nothing at all shows nothing.
  assert.ok(cards.resultsHtml([], { ...en, words: ['flying'], entries: WORDS }).includes('data-word-id="flying"'));
  assert.equal(cards.resultsHtml([], { ...en, words: [], entries: WORDS }), '');
});

test('one keyword: Back, name with the English one small in German, and its explanation', () => {
  const htmlDe = cards.wordHtml(WORDS[0], de);
  assert.ok(htmlDe.includes('data-action="back">← Zurück</button>'));
  assert.ok(htmlDe.includes('<h2 class="vlcards-name" lang="de">Fliegend</h2>'));
  assert.ok(htmlDe.includes('<p class="vlcards-name-en" lang="en">Flying</p>'));
  assert.ok(htmlDe.includes('<p class="vlcards-word-body" lang="de">Nur Fliegend oder Reichweite kann sie blocken.</p>'));
  const htmlEn = cards.wordHtml(WORDS[0], en);
  assert.ok(htmlEn.includes('data-action="back">← Back</button>'));
  assert.ok(htmlEn.includes('<h2 class="vlcards-name" lang="en">Flying</h2>'));
  assert.ok(!htmlEn.includes('vlcards-name-en'));
  assert.ok(htmlEn.includes('Only flying or reach can block it.'));
  assert.ok(!cards.wordHtml({ id: 'x', name: '<b>x</b>', text: { en: '<script>1</script>' } }, en).includes('<script>'));
});

test('the real keyword files are there in Node, and an unknown id finds nothing', () => {
  const flying = cards.findKeyword('flying');
  assert.ok(flying && flying.name === 'Flying' && flying.text && flying.text.en);
  assert.equal(cards.findKeyword('no-such-word'), null);
  assert.deepEqual(cards.normWords({ words: ['a', ' a ', '', 7, 'a', 'b'] }), ['a', 'b']);
  assert.equal(cards.normWords({ words: Array.from({ length: 12 }, (_, i) => `w${i}`) }).length, 10);
});

test('VLCards.update is there and harmless without a document', () => {
  assert.equal(typeof cards.update, 'function');
  cards.update(null);
  cards.update({ displays: 0 });
});

// --- the order of the requests

test('an older search is aborted and never overwrites a newer one', async () => {
  const latest = cards.createLatestRun();
  const seen = [];
  const load = (text) => (signal) => {
    const d = deferred();
    seen.push({ text, signal, resolve: d.resolve, reject: d.reject });
    return d.promise;
  };
  const old = cards.loadLatest(latest, load('aa'));
  const fresh = cards.loadLatest(latest, load('bb'));
  assert.equal(seen[0].signal.aborted, true);
  assert.equal(seen[1].signal.aborted, false);
  seen[1].resolve('new');
  assert.equal(await fresh, 'new');
  seen[0].resolve('old');
  assert.equal(await old, null);
});

test('a stale error is dropped; the error of the current run is thrown', async () => {
  const latest = cards.createLatestRun();
  const seen = [];
  const load = () => (signal) => { const d = deferred(); seen.push({ signal, ...d }); return d.promise; };
  const first = cards.loadLatest(latest, load());
  const second = cards.loadLatest(latest, load());
  seen[0].reject(new Error('old'));
  assert.equal(await first, null);
  seen[1].reject(new Error('no connection'));
  await assert.rejects(second, /no connection/);
  const third = cards.loadLatest(latest, load());
  latest.abort();
  seen[2].resolve('late');
  assert.equal(await third, null);
});

test('debounce waits for the last call and cancel drops it', async () => {
  const calls = [];
  const fn = cards.debounce((x) => calls.push(x), 10);
  fn('a');
  fn('b');
  fn('c');
  await wait(30);
  assert.deepEqual(calls, ['c']);
  fn('d');
  fn.cancel();
  await wait(30);
  assert.deepEqual(calls, ['c']);
});

// --- the loader of the sheet

test('defaultLoad asks the two routes with encoded values and the signal', async () => {
  const seen = [];
  const oldFetch = global.fetch;
  global.fetch = async (url, opts) => {
    seen.push([url, opts && opts.signal]);
    return { ok: true, status: 200, json: async () => (url.includes('/search?') ? { cards: [{ id: '1' }] } : { card: { id: 'x/y' }, rulings: [] }) };
  };
  try {
    assert.deepEqual(await cards.defaultLoad.search('a & b/?', 'sig'), { cards: [{ id: '1' }] });
    assert.deepEqual(await cards.defaultLoad.card('x/y', 'sig2'), { card: { id: 'x/y' }, rulings: [] });
  } finally {
    global.fetch = oldFetch;
  }
  assert.deepEqual(seen, [
    ['/api/cards/search?q=a%20%26%20b%2F%3F', 'sig'],
    ['/api/cards/card/x%2Fy', 'sig2'],
  ]);
});

// --- the sheet itself, without a browser

test('VLCards is there and closed without a document', () => {
  assert.equal(typeof cards.open, 'function');
  assert.equal(typeof cards.close, 'function');
  assert.equal(typeof cards.isOpen, 'function');
  assert.equal(cards.isOpen(), false);
  assert.equal(cards.open(), false);
  cards.close(); // does nothing, and does not throw
});

test('Close, Back, Try again and the action use btn; the results do not', () => {
  const err = cards.errorHtml({ ...en, back: true, retry: 'card' });
  assert.ok(err.includes('class="btn vlcards-back"'));
  assert.ok(err.includes('class="btn vlcards-retry"'));
  const html = cards.cardHtml({ id: 'x', name: 'X', faces: [{ name: 'X', image: false }] }, [], en);
  assert.ok(html.includes('class="btn vlcards-back"'));
  const res = cards.resultsHtml([{ id: '1', name: 'A', type: 'Creature' }], en);
  assert.ok(res.includes('class="vlcards-result"'));
  assert.ok(!res.includes('class="btn'));
  const js = fs.readFileSync(path.join(__dirname, '..', 'public/extras/cards.js'), 'utf8');
  assert.ok(js.includes("'btn vlcards-close'"));
  assert.ok(js.includes("'btn primary vlcards-action'"));
  const css = fs.readFileSync(path.join(__dirname, '..', 'public/extras/cards.css'), 'utf8');
  for (const sel of ['.vlcards-close {', '.vlcards-retry, .vlcards-back {', '.vlcards-action {']) {
    const at = css.indexOf(sel);
    assert.ok(at >= 0, sel);
    const block = css.slice(at, css.indexOf('}', at));
    assert.ok(!/\b(background|border|color|font-family|font-size|font-weight|cursor)\s*:/.test(block), `${sel}: ${block}`);
  }
});

test('the double exports and the texts key are gone', () => {
  assert.equal('detailHtml' in cards, false);
  assert.equal('listHtml' in cards, false);
  assert.equal('createSequencer' in cards, false);
  assert.equal('runLatest' in cards, false);
  assert.equal(typeof cards.cardHtml, 'function');
  assert.equal(typeof cards.resultsHtml, 'function');
  assert.equal(typeof cards.createLatestRun, 'function');
  assert.equal(typeof cards.loadLatest, 'function');
  assert.equal('keys' in texts, false);
});

test('low screens have one head row; Back and name share a row; the picture fits the middle', () => {
  const css = fs.readFileSync(path.join(__dirname, '..', 'public/extras/cards.css'), 'utf8');
  const mainAt = css.indexOf('.vlcards-main {');
  assert.ok(css.slice(mainAt, css.indexOf('}', mainAt)).includes('container-type: size'));
  const lowAt = css.indexOf('@media (max-height: 500px)');
  assert.ok(lowAt > 0);
  const low = css.slice(lowAt, css.indexOf('/* movement', lowAt));
  assert.ok(low.includes('.vlcards-head { display: flex;'));
  assert.ok(low.includes('.vlcards-titlerow { display: contents; }'));
  assert.ok(low.includes('.vlcards-field { order: 2;'));
  assert.ok(low.includes('.vlcards-close { order: 3; }'));
  assert.ok(low.includes('clip-path: inset(50%)'));
  assert.ok(low.includes('padding: 0.4rem'));
  const wideAt = css.indexOf('@media (min-width: 700px)');
  const wide = css.slice(wideAt, lowAt);
  assert.ok(wide.includes('calc((100cqh - 8rem) * 488 / 680)'));
  assert.ok(wide.includes('calc((100cqh - 8rem) * 680 / 488)'));
  assert.ok(low.includes('calc((100cqh - 7rem) * 488 / 680)'));
  assert.ok(low.includes('calc((100cqh - 7rem) * 680 / 488)'));
  assert.ok(!css.includes('width: 320px'));
  assert.ok(css.includes('aspect-ratio: 488 / 680'));
  assert.ok(css.includes('aspect-ratio: 680 / 488'));
  const html = cards.cardHtml({ id: 'x', name: 'Example Dragon', faces: [{ name: 'Example Dragon', image: true }] }, [], en);
  const rowAt = html.indexOf('vlcards-toprow');
  assert.ok(rowAt >= 0);
  assert.ok(rowAt < html.indexOf('data-action="back"'));
  assert.ok(html.indexOf('data-action="back"') < html.indexOf('vlcards-name'));
  assert.ok(html.indexOf('vlcards-name') < html.indexOf('vlcards-picbox'));
});

test('the CSS has no colours of its own, turns planes, and animates at most 200 ms', () => {
  const css = fs.readFileSync(path.join(__dirname, '..', 'public/extras/cards.css'), 'utf8');
  assert.ok(!/#[0-9a-fA-F]{3,8}\b/.test(css), 'no hex colour');
  assert.ok(css.includes('aspect-ratio: 488 / 680'));
  assert.ok(css.includes('@media (min-width: 700px)'));
  assert.ok(css.includes('rotate(90deg)'));
  assert.ok(css.includes('body.no-anim'));
  assert.ok(css.includes('prefers-reduced-motion'));
  assert.ok(css.includes('min-height: var(--tap)'));
  const times = [...css.matchAll(/(\d+)ms/g)].map((m) => Number(m[1]));
  assert.ok(times.length && times.every((n) => n <= 200), `animation times: ${times}`);
});
