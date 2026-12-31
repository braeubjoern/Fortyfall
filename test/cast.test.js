// The cast panel of the dashboard (public/extras/cast.js, cast.css): the HTML of a shown card
// and keyword, the words beside a card, "Shown by …", and the late answer of an earlier card.
// Plain Node with made-up data, like test/cards-sheet.test.js; the board sizes are computed
// from the shares in styles/display.css (30 % beside, 34 % below).
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const cast = require('../public/extras/cast.js');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const en = { lang: 'en' };
const de = { lang: 'de' };

const WORDS = [
  { id: 'flying', name: 'Flying', de: 'Fliegend', text: { en: 'Only flying can be blocked by flying.', de: 'Nur Fliegendes kann fliegend blocken.' } },
  { id: 'epic', name: 'Epic', de: 'Episch', text: { en: 'No more spells from you this game.', de: 'Nie wieder einen Zauberspruch von dir.' } },
  { id: 'assist', name: 'Assist', text: { en: 'Another player may pay.', de: 'Ein anderer Spieler darf zahlen.' } },
  { id: 'warp', name: 'Warp', de: 'Warp', text: { en: 'Play it from hand, then exile.', de: 'Von der Hand wirken, dann ins Exil.' } },
  { id: 'ward', name: 'Ward', de: 'Abwehr', text: { en: 'Counter it unless they pay.', de: 'Kontert es, wenn sie nicht zahlen.' } },
];
const withWords = { entries: WORDS };

const CARD = {
  id: 'id/1',
  name: 'Example <Dragon>',
  faces: [{
    name: 'Example <Dragon>', type: 'Creature — Dragon', text: 'Flying\nIt deals <1> damage.',
    artist: 'Ann "A" <art>', image: true,
  }],
};

function deferred() {
  let resolve, reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

// A stand-in panel element for attach() in plain Node.
function fakeEl(custom = {}) {
  const classes = new Set(['hidden']);
  const el = {
    innerHTML: '',
    scrollHeight: 0,
    clientHeight: 100,
    style: {
      props: {},
      setProperty(k, v) { this.props[k] = v; },
    },
    classList: {
      add: (...cs) => cs.forEach((c) => classes.add(c)),
      remove: (...cs) => cs.forEach((c) => classes.delete(c)),
      toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)),
      contains: (c) => classes.has(c),
    },
    addEventListener() {},
    querySelector: custom.querySelector || (() => null),
    querySelectorAll: custom.querySelectorAll || (() => []),
    get offsetWidth() { return 100; },
  };
  return el;
}

// A stand-in panel whose faces overflow by their scrollHeight: base * --cast-scale against
// a clientHeight of 400. The word sections are stubs counted from the rendered HTML.
function fakeFitEl(bases) {
  let el = null;
  let wordStubs = [];
  let builtFor = null;
  const faces = bases.map((base) => ({
    clientHeight: 400,
    get scrollHeight() { return Math.round(base * Number(el.style.props['--cast-scale'] || 1)); },
  }));
  el = fakeEl({
    querySelector: () => ({ scrollHeight: 0, clientHeight: 400 }),
    querySelectorAll(sel) {
      if (sel === '.cast-face') return faces;
      if (sel === '.cast-word') {
        if (builtFor !== el.innerHTML) {
          builtFor = el.innerHTML;
          const count = (el.innerHTML.match(/class="cast-word"/g) || []).length;
          wordStubs = Array.from({ length: count }, () => ({
            remove() { wordStubs.splice(wordStubs.indexOf(this), 1); },
          }));
        }
        return [...wordStubs];
      }
      return [];
    },
  });
  return { el, faces, words: () => wordStubs };
}

// --- byline and names

test('shown by: player name, game master for the empty name, in both languages', () => {
  const gm = { seq: 1, kind: 'word', id: 'flying', name: 'Flying', by: '', byId: null };
  const ann = { ...gm, by: 'Ann <b>', byId: 'p1' };
  assert.equal(cast.shownByHtml(ann, en), '<p class="cast-by">Shown by Ann &lt;b&gt;</p>');
  assert.equal(cast.shownByHtml(ann, de), '<p class="cast-by">Gezeigt von Ann &lt;b&gt;</p>');
  assert.equal(cast.shownByHtml(gm, en), '<p class="cast-by">Game master</p>');
  assert.equal(cast.shownByHtml(gm, de), '<p class="cast-by">Spielleiter</p>');
  assert.ok(!cast.shownByHtml(ann, en).includes('<b>'));
});

test('language: opts.lang, then the state, then a t function', () => {
  const cast0 = { seq: 1, kind: 'word', id: 'x', name: 'X', by: '', byId: null };
  assert.ok(cast.shownByHtml(cast0, { state: { settings: { language: 'de' } } }).includes('Spielleiter'));
  assert.ok(cast.shownByHtml(cast0, 'de').includes('Spielleiter'));
  assert.equal(cast.langOf({ lang: 'de-DE' }), 'de');
  assert.equal(cast.langOf({}), 'en');
});

// --- keywords

test('a keyword: name and explanation in the language, the English name when German is missing', () => {
  assert.ok(cast.wordHtml(WORDS[0], en).includes('<h3 class="cast-word-name" lang="en">Flying</h3>'));
  assert.ok(cast.wordHtml(WORDS[0], en).includes('Only flying can be blocked by flying.'));
  const htmlDe = cast.wordHtml(WORDS[0], de);
  assert.ok(htmlDe.includes('<h3 class="cast-word-name" lang="de">Fliegend</h3>'));
  assert.ok(htmlDe.includes('Nur Fliegendes kann fliegend blocken.'));
  // Assist has no German name: the English name stands, the German text below it.
  const assist = cast.wordHtml(WORDS[2], de);
  assert.ok(assist.includes('<h3 class="cast-word-name" lang="en">Assist</h3>'));
  assert.ok(assist.includes('Ein anderer Spieler darf zahlen.'));
  assert.ok(!cast.wordHtml(null, en));
});

test('at most four keywords of a card, each once, unknown ones left out', () => {
  const html = cast.wordsHtml(['flying', 'unknown', 'epic', 'flying', 'assist', 'warp', 'ward'], { ...withWords, ...en });
  assert.equal((html.match(/cast-word-name/g) || []).length, 4);
  assert.ok(html.indexOf('Flying') < html.indexOf('Epic'));
  assert.ok(html.indexOf('Epic') < html.indexOf('Assist'));
  assert.ok(!html.includes('Ward'), 'the fifth stands not');
  assert.equal(cast.wordsHtml(['unknown'], withWords), '');
  assert.equal(cast.wordsHtml(null, withWords), '');
  assert.deepEqual(cast.knownWords(['flying', 'epic'], withWords).map((e) => e.id), ['flying', 'epic']);
});

test('the keyword texts of the four files are found by id (like the server finds them)', () => {
  const flying = cast.entryById('flying');
  assert.equal(flying.name, 'Flying');
  assert.equal(flying.de, 'Fliegend');
  assert.equal(cast.wordName(flying, de), 'Fliegend');
  assert.equal(cast.entryById('no-such-word'), null);
});

// --- the card

test('a card with a picture: the picture address like the sheet, both faces, artist and source as plain text', () => {
  const two = {
    card: {
      id: 'abc', name: 'Front // Back',
      faces: [
        { name: 'Front', type: 'Creature', text: 'One.', artist: 'Ann', image: true },
        { name: 'Back', type: 'Land', text: 'Two.', artist: 'Bob <b>', image: true },
      ],
    },
    source: 'scryfall',
    words: ['flying'],
  };
  const html = cast.cardHtml(two, { ...withWords, ...en });
  assert.ok(html.includes('src="/api/cards/image/abc/0"'));
  assert.ok(html.includes('src="/api/cards/image/abc/1"'), 'both faces show');
  assert.ok(html.includes('alt="Front"'));
  assert.ok(html.includes('Illustrated by Ann'));
  assert.ok(html.includes('Illustrated by Bob &lt;b&gt;'));
  assert.ok(html.includes('<p class="cast-copy" lang="en">™ &amp; © Wizards of the Coast</p>')
    || html.includes('™ &amp; © Wizards of the Coast'));
  assert.ok(html.includes('<p class="cast-source">Scryfall · No guarantee</p>'));
  assert.ok(!html.includes('<a '), 'no link to tap on a TV');
  assert.ok(html.includes('cast-faces-two'));
  assert.ok(html.indexOf('/api/cards/image/abc/0') < html.indexOf('cast-words'));
  const htmlDe = cast.cardHtml(two, { ...withWords, ...de });
  assert.ok(htmlDe.includes('Illustration: Ann'));
  assert.ok(htmlDe.includes('Scryfall · Ohne Gewähr'));
});

test('the picture address is built like in the card sheet and a direct address stands', () => {
  assert.equal(cast.imageUrl('id/1', 0), '/api/cards/image/id%2F1/0');
  assert.equal(cast.faceImageSrc({ id: 'x' }, { image: true }, 1), '/api/cards/image/x/1');
  assert.equal(cast.faceImageSrc({ id: 'x' }, { image: 'https://img.example/a.jpg' }, 0), 'https://img.example/a.jpg');
  assert.equal(cast.faceImageSrc({ id: 'x' }, { image: false }, 0), '');
  assert.ok(cast.faceHtml({ id: 'x', name: 'Plane Card' }, { name: 'Plane Card', type: 'Plane — Example', image: true }, 0, en)
    .includes('cast-picbox is-sideways'));
});

test('no picture (image false): name, type and text instead, in German when the face has German text', () => {
  const card = {
    id: 'id1', name: 'Lucky Cat',
    faces: [{
      name: 'Lucky Cat', type: 'Creature — Cat', text: 'Meow. <purr>',
      artist: 'Ann', image: false,
      de: { name: 'Glückskatze', type: 'Kreatur — Katze', text: 'Miau.' },
    }],
  };
  const html = cast.cardHtml({ card, source: 'mtgjson', words: [] }, { ...withWords, ...en });
  assert.ok(!html.includes('<img'));
  assert.ok(!html.includes('/api/cards/image/'));
  assert.ok(html.includes('<h3 class="cast-facename">Lucky Cat</h3>'));
  assert.ok(html.includes('<p class="cast-type">Creature — Cat</p>'));
  assert.ok(html.includes('Meow. &lt;purr&gt;'));
  assert.ok(html.includes('MTGJSON · No guarantee'));
  const htmlDe = cast.cardHtml({ card, source: 'mtgjson', words: [] }, { ...withWords, ...de });
  assert.ok(htmlDe.includes('<h3 class="cast-facename" lang="de">Glückskatze</h3>'));
  assert.ok(htmlDe.includes('<p class="cast-type" lang="de">Kreatur — Katze</p>'));
  assert.ok(htmlDe.includes('<p class="cast-text" lang="de">Miau.</p>'));
  // The German texts on the card itself (one face) count too, like in the sheet.
  const onCard = { ...card, faces: [{ ...card.faces[0], de: null }], de: { name: 'Glückskatze', type: 'Kreatur — Katze', text: 'Miau.' } };
  assert.ok(cast.cardHtml({ card: onCard, words: [] }, de).includes('Miau.'));
});

test('a picture that exists carries the face text hidden, for the failed load', () => {
  const html = cast.faceHtml(CARD, CARD.faces[0], 0, en);
  assert.ok(html.includes('src="/api/cards/image/id%2F1/0"'));
  assert.ok(html.includes('<div class="cast-facetext" hidden>'));
  assert.ok(html.includes('Example &lt;Dragon&gt;'));
  assert.ok(html.includes('It deals &lt;1&gt; damage.'));
});

test('source: known ids by name, both joined with the middle dot, an unknown source as itself escaped, none stands nothing', () => {
  assert.equal(cast.sourceName('scryfall'), 'Scryfall');
  assert.equal(cast.sourceName('mtgjson'), 'MTGJSON');
  assert.equal(cast.sourceName('both'), 'Scryfall · MTGJSON');
  assert.equal(cast.sourceName(' Both '), 'Scryfall · MTGJSON');
  assert.equal(cast.sourceName('Scryfall'), 'Scryfall');
  const html = cast.cardHtml({ card: CARD, source: 'evil <b>src</b>', words: [] }, en);
  assert.ok(html.includes('evil &lt;b&gt;src&lt;/b&gt; · No guarantee'));
  assert.ok(!html.includes('<b>src</b>'));
  assert.ok(!cast.cardHtml({ card: CARD, words: [] }, en).includes('cast-source'));
});

test('source both: the panel line in the form used today, plain text, in both languages; the German text still comes with the card', () => {
  const card = {
    id: 'both1', name: 'Example Dragon',
    faces: [{
      name: 'Example Dragon', type: 'Creature — Dragon', text: 'It deals 1 damage.',
      artist: 'Ann', image: false,
      de: { name: 'Beispiel-Drache', type: 'Kreatur — Drache', text: 'Es fügt 1 Schaden zu.' },
    }],
  };
  const html = cast.cardHtml({ card, source: 'both', words: [] }, { ...withWords, ...en });
  assert.ok(html.includes('<p class="cast-source">Scryfall · MTGJSON · No guarantee</p>'));
  assert.ok(!html.includes('<a '), 'no link to tap on a TV');
  assert.ok(!html.includes('>both<'), 'never the bare word both on the panel');
  assert.ok(html.includes('It deals 1 damage.'), 'in English the English text stands');
  const htmlDe = cast.cardHtml({ card, source: 'both', words: [] }, { ...withWords, ...de });
  assert.ok(htmlDe.includes('<p class="cast-source">Scryfall · MTGJSON · Ohne Gewähr</p>'));
  assert.ok(htmlDe.includes('<p class="cast-text" lang="de">Es fügt 1 Schaden zu.</p>'), 'in German the German text from MTGJSON stands, the picture stays English');
  assert.ok(!htmlDe.includes('It deals 1 damage.'));
});

test('everything escaped: card, face, artist, words and the byline', () => {
  const html = cast.panelHtml({ seq: 3, kind: 'card', id: 'x', name: 'N', by: '<script>', byId: 'p' },
    { card: { ...CARD, name: '<script>alert(1)</script>' }, source: 'scryfall', words: ['flying'] }, { ...withWords, ...en });
  assert.ok(!html.includes('<script>'));
  assert.ok(html.includes('&lt;script&gt;'));
});

// --- the panel

test('a shown keyword: the name large with its explanation, in both languages', () => {
  const html = cast.panelHtml({ seq: 1, kind: 'word', id: 'flying', name: 'Flying', by: 'Ann', byId: 'p1' }, null, { ...withWords, ...en });
  assert.ok(html.includes('<h2 class="cast-big" lang="en">Flying</h2>'));
  assert.ok(html.includes('Only flying can be blocked by flying.'));
  assert.ok(html.includes('Shown by Ann'));
  const htmlDe = cast.panelHtml({ seq: 1, kind: 'word', id: 'flying', name: 'Flying', by: '', byId: null }, null, { ...withWords, ...de });
  assert.ok(htmlDe.includes('<h2 class="cast-big" lang="de">Fliegend</h2>'));
  assert.ok(htmlDe.includes('Spielleiter'));
  // The real entry behind the id of the server, without made-up entries:
  assert.ok(cast.panelHtml({ seq: 1, kind: 'word', id: 'flying', name: 'Flying', by: '', byId: null }, null, en)
    .includes('Only creatures with flying or reach can block it.'));
});

test('an unknown keyword and a card that is not loaded show only the name', () => {
  const word = cast.panelHtml({ seq: 1, kind: 'word', id: 'nope', name: 'Nope <b>', by: 'Ann', byId: 'p' }, null, withWords);
  assert.ok(word.includes('<p class="cast-big">Nope &lt;b&gt;</p>'));
  assert.ok(!word.includes('cast-wordcast'));
  const loading = cast.panelHtml({ seq: 2, kind: 'card', id: 'x', name: 'Big Dragon', by: '', byId: null }, null, en);
  assert.ok(loading.includes('<p class="cast-big">Big Dragon</p>'));
  assert.ok(!loading.includes('cast-card'));
  assert.ok(loading.includes('Game master'));
});

test('the same showing is the same seq with the same kind and id', () => {
  const a = { seq: 2, kind: 'card', id: 'x' };
  assert.ok(cast.isSameCast(a, { ...a }));
  assert.ok(!cast.isSameCast(a, { ...a, seq: 3 }));
  assert.ok(!cast.isSameCast(a, { ...a, id: 'y' }));
});

// --- attach: the late answer

test('attach: a late answer of an earlier card never replaces a newer one (compare seq)', async () => {
  const el = fakeEl();
  const loads = new Map();
  const view = cast.attach({
    el,
    lang: () => 'en',
    animations: () => false,
    fetchCard: (id) => {
      const d = deferred();
      loads.set(id, d);
      return d.promise;
    },
  });
  const first = { seq: 1, kind: 'card', id: 'old', name: 'Old Card', by: 'Ann', byId: 'p1' };
  const second = { seq: 2, kind: 'card', id: 'new', name: 'New Card', by: '', byId: null };
  view.sync(first);
  assert.ok(el.innerHTML.includes('Old Card'), 'the name stands while loading');
  view.sync(second);
  assert.ok(el.innerHTML.includes('New Card'));
  loads.get('new').resolve({ card: { id: 'new', name: 'New Card', faces: [{ name: 'New Card', type: 'Creature', text: 'Fresh.', image: false }] }, source: 'scryfall', words: [] });
  await loads.get('new').promise;
  assert.ok(el.innerHTML.includes('Fresh.'));
  loads.get('old').resolve({ card: { id: 'old', name: 'Old Card', faces: [{ name: 'Old Card', type: 'Creature', text: 'Stale.', image: false }] }, source: 'scryfall', words: [] });
  await loads.get('old').promise;
  assert.ok(el.innerHTML.includes('Fresh.'), 'the newer card stands');
  assert.ok(!el.innerHTML.includes('Stale.'));
  assert.equal(view.seq, 2);
  // The same showing again loads nothing new.
  view.sync(second);
  assert.equal(loads.size, 2);
  // Going away hides the panel.
  view.sync(null);
  assert.ok(el.classList.contains('hidden'));
  assert.equal(view.isOpen(), false);
});

test('attach: a failed card load shows only its name', async () => {
  const el = fakeEl();
  const view = cast.attach({
    el,
    lang: () => 'de',
    animations: () => false,
    fetchCard: async () => { throw new Error('down'); },
  });
  view.sync({ seq: 1, kind: 'card', id: 'x', name: 'Big Dragon', by: '', byId: null });
  await new Promise((r) => setTimeout(r, 10));
  assert.ok(el.innerHTML.includes('Big Dragon'));
  assert.ok(el.innerHTML.includes('Spielleiter'));
  assert.ok(!el.innerHTML.includes('cast-card'));
});

test('attach: a word stands at once, without a load; onLayout fires only on come and go', async () => {
  const el = fakeEl();
  const layouts = [];
  let loads = 0;
  const view = cast.attach({
    el,
    entries: WORDS,
    lang: () => 'en',
    animations: () => false,
    fetchCard: async () => { loads += 1; return {}; },
    onLayout: (open) => layouts.push(open),
  });
  view.sync({ seq: 1, kind: 'word', id: 'flying', name: 'Flying', by: 'Ann', byId: 'p' });
  assert.ok(el.innerHTML.includes('Only flying'));
  assert.equal(loads, 0);
  // A new card while the panel stands: the board does not move (no layout call).
  view.sync({ seq: 2, kind: 'card', id: 'x', name: 'Next', by: 'Ann', byId: 'p' });
  assert.deepEqual(layouts, [true]);
  view.sync(null);
  assert.deepEqual(layouts, [true, false]);
  view.sync(null);
  assert.deepEqual(layouts, [true, false], 'hiding twice calls nothing');
});

// --- attach: fitting two faces shown as text (portrait)

test('attach fit: two faces as text — the overflowing face is seen, words go, then the sizes step down until nothing is cut', async () => {
  const twoText = {
    id: 'two', name: 'Front // Back',
    faces: [
      { name: 'Front', type: 'Creature', text: 'Short front text.', artist: 'Ann', image: false },
      { name: 'Back', type: 'Land', text: 'A much longer back text that needs the whole height of its face in the panel below the board.', artist: 'Bob', image: false },
    ],
  };
  // The first face fits (300 of 400), the second stands 800 tall at scale 1: only the
  // per-face check in the fit loop sees it.
  const { el, faces, words } = fakeFitEl([300, 800]);
  const view = cast.attach({
    el,
    entries: WORDS,
    lang: () => 'en',
    animations: () => false,
    fetchCard: async () => ({ card: twoText, source: 'scryfall', words: ['flying', 'epic'] }),
  });
  view.sync({ seq: 5, kind: 'card', id: 'two', name: 'Front // Back', by: '', byId: null });
  await new Promise((r) => setTimeout(r, 80)); // the load and the fit after it
  assert.equal(words().length, 0, 'the keywords of the card went first');
  assert.equal(el.style.props['--cast-scale'], '0.45', 'then the sizes stepped down to the last step');
  assert.ok(faces.every((f) => f.scrollHeight <= f.clientHeight + 1), 'no face stands taller than its place');
  assert.ok(el.innerHTML.includes('A much longer back text'), 'the text itself was not cut away');
  assert.ok(el.innerHTML.includes('Short front text.'));
});

test('attach fit: content that fits at once keeps its words and its size', async () => {
  const { el, words } = fakeFitEl([300, 320]);
  const view = cast.attach({
    el,
    entries: WORDS,
    lang: () => 'en',
    animations: () => false,
    fetchCard: async () => ({
      card: { id: 'c', name: 'Calm Card', faces: [{ name: 'Calm Card', type: 'Creature', text: 'Quiet.', image: false }] },
      source: 'scryfall', words: ['flying'],
    }),
  });
  view.sync({ seq: 1, kind: 'card', id: 'c', name: 'Calm Card', by: 'Ann', byId: 'p' });
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(words().length, 1, 'the keyword stands');
  assert.equal(el.style.props['--cast-scale'], '1');
});

// --- portrait pictures and the landscape order

test('portrait (wide panel): the pictures use the height, two faces together at most 60 % of the width', () => {
  const css = read('public/extras/cast.css');
  const wide = css.slice(css.indexOf('@container (min-aspect-ratio: 1/1)'));
  assert.match(wide, /\.cast-faceswrap \{ flex: 0 0 42%;[^}]*overflow: hidden;/);
  assert.match(wide, /\.cast-faceswrap-two \{ flex-basis: 60%; \}/);
  assert.match(wide, /\.cast-faces \{ flex: 1 1 auto; min-height: 0; \}/);
  assert.match(wide, /\.cast-face \{ min-height: 0; overflow: hidden; \}/);
  assert.match(wide, /\.cast-picbox \{ width: min\(100%, calc\(66cqh \* 488 \/ 680\)\); \}/);
  assert.match(wide, /\.cast-faces-two \.cast-picbox \{ width: min\(100%, calc\(66cqh \* 488 \/ 680\)\); \}/);
  // 1080x1920: the panel below is 1080x634, its card area about 550 px high
  // (padding 2x14, the byline and the gap about 56); the small lines under a picture
  // (artist, copyright, source and the gaps) take about 113 px.
  const panelW = 1080, panelH = 634, cardH = 550, cardW = panelW - 28;
  const picH = 0.66 * panelH, heightW = (picH * 488) / 680;
  // One face gets 42 % of the width; the picture is the smaller of that face and the height.
  const oneFaceW = 0.42 * cardW, picW = Math.min(oneFaceW, heightW);
  assert.ok(oneFaceW >= 440, 'one face gets 42 % of the panel width');
  assert.ok(picW >= 295 && picW <= 305, `one picture is about ${Math.round(picW)} px wide (about 300x418), not 200`);
  assert.ok(picH + 113 <= cardH, 'picture plus the small lines under it fit the height');
  const twoW = 0.6 * cardW, eachFace = (twoW - 11) / 2;
  assert.ok(Math.min(eachFace, picW) >= 295, 'each of the two faces is as wide');
  assert.ok(2 * Math.min(eachFace, picW) + 11 <= 0.6 * panelW, 'both together stay in 60 % of the width');
  // The words stand beside the faces in the rest of the width.
  assert.ok(cardW - twoW >= 400, 'the words keep at least 400 px beside two faces');
  // The picture card carries the two-face class on the wrap, the one-face card does not.
  const two = cast.cardHtml({ card: { id: 'a', name: 'A // B', faces: [{ name: 'A', image: true, artist: 'Ann' }, { name: 'B', image: true, artist: 'Bob' }] }, words: [] }, en);
  assert.ok(two.includes('cast-faceswrap cast-faceswrap-two'));
  const one = cast.cardHtml({ card: CARD, words: [] }, en);
  assert.ok(!one.includes('cast-faceswrap-two'));
});

test('the picture corners are the corners of a real card (63x88 mm, about 3 mm radius)', () => {
  const castCss = read('public/extras/cast.css');
  const cardsCss = read('public/extras/cards.css');
  // 4.75 % of the width and 3.5 % of the height; sideways the two values swap.
  assert.match(castCss, /\.cast-picbox \{[^}]*overflow: hidden;[^}]*border-radius: 4\.75% \/ 3\.5%;/);
  assert.match(castCss, /\.cast-picbox\.is-sideways \{[^}]*border-radius: 3\.5% \/ 4\.75%;/);
  assert.match(cardsCss, /\.vlcards-picbox \{[^}]*overflow: hidden;[^}]*border-radius: 4\.75% \/ 3\.5%;/);
  assert.match(cardsCss, /\.vlcards-picbox\.is-sideways \{[^}]*border-radius: 3\.5% \/ 4\.75%;/);
  // No picture (text only) keeps the panel radius, in every variant.
  assert.match(cardsCss, /\.vlcards-picbox\.is-nopic \{[^}]*border-radius: var\(--radius-rune\);/);
});

test('the order stands in landscape for a card with and without a picture: card, small lines, words', () => {
  const withPic = cast.cardHtml({ card: { ...CARD }, source: 'scryfall', words: ['flying'] }, { ...withWords, ...en });
  const noPic = cast.cardHtml({ card: { ...CARD, faces: [{ ...CARD.faces[0], image: false }] }, source: 'scryfall', words: ['flying'] }, { ...withWords, ...en });
  for (const html of [withPic, noPic]) {
    assert.ok(html.indexOf('cast-faceswrap') < html.indexOf('cast-words'), 'the card before the words');
    assert.ok(html.indexOf('cast-artist') < html.indexOf('cast-copy'), 'the artist before copyright and source');
    assert.ok(html.indexOf('cast-copy') < html.indexOf('cast-words'), 'the small lines before the words');
  }
  assert.ok(withPic.indexOf('cast-picbox') < withPic.indexOf('cast-artist'), 'picture, then artist');
  assert.ok(noPic.indexOf('cast-facetext') < noPic.indexOf('cast-artist'), 'text, then artist');
  // The tall (landscape) picture sizes are unchanged by the wide-panel rules.
  const css = read('public/extras/cast.css');
  const tall = css.slice(0, css.indexOf('@container (min-aspect-ratio'));
  assert.match(tall, /width: min\(58cqw, calc\(42cqh \* 488 \/ 680\)\)/);
  assert.match(tall, /\.cast-faces-two \.cast-picbox \{[^}]*calc\(30cqh \* 488 \/ 680\)/);
  // Two faces keep their order as pictures and as texts.
  const twoFaces = (image) => ({
    card: { id: 't', name: 'A // B', faces: [{ name: 'Afront', text: 'First.', image }, { name: 'Bback', text: 'Second.', image }] },
    words: [],
  });
  for (const html of [cast.cardHtml(twoFaces(true), en), cast.cardHtml(twoFaces(false), en)]) {
    assert.ok(html.indexOf('Afront') < html.indexOf('Bback'));
  }
});

// --- the wiring in the dashboard

test('dashboard: the container stands in main after the board, and cast.js is not loaded statically', () => {
  const html = read('public/index.html');
  const main = html.slice(html.indexOf('<main>'), html.indexOf('</main>'));
  assert.ok(main.indexOf('id="board"') < main.indexOf('id="cast"'));
  assert.match(main, /<aside id="cast" class="cast-dash hidden" aria-live="polite"><\/aside>/);
  assert.ok(!html.includes('<script src="/extras/cast.js">'), 'loaded on the first showing only');
  assert.ok(!html.includes('cast.css'), 'the stylesheet loads with the panel, not in the page head');
  // The overlays that stand above the board (and the panel) come after main in the page.
  assert.ok(html.indexOf('id="winner"') > html.indexOf('id="cast"'));
  assert.ok(html.indexOf('id="rollOv"') > html.indexOf('id="cast"'));
});

test('dashboard: display.js loads cast.css and keywords-1..4 before cast.js, only on the dashboard with cards', () => {
  const js = read('public/display.js');
  const cssAt = js.indexOf("'/extras/cast.css'");
  const kw1 = js.indexOf("'/extras/keywords-1.js'");
  const kw4 = js.indexOf("'/extras/keywords-4.js'");
  const castAt = js.indexOf("'/extras/cast.js'");
  assert.ok(cssAt > 0 && kw1 > cssAt && kw4 > kw1 && castAt > kw4, 'css, then the words, then cast.js');
  assert.match(js, /state\.features\.cards === true/, 'only with the card search there');
  assert.match(js, /MODE !== 'admin'/, 'never in the console');
  assert.match(js, /state\.features\.cast/, 'from state.features.cast');
  assert.match(js, /onLayout: castLayout/, 'the board is laid out again by the panel');
  assert.match(js, /renderBoard\(\)/, 'renderBoard lays the board out at its new size');
  assert.doesNotMatch(js, /require\s*\([^)]*extras/);
  assert.doesNotMatch(read('public/extras/cast.js'), /require\s*\([^)]*['"]\.\.\/extras/);
});

test('styles: beside in landscape, below in portrait, moving only with 200 ms and off with no-anim', () => {
  const css = read('styles/display.css');
  assert.match(css, /--cast-share: 30%/);
  assert.match(css, /--cast-share: 34%/);
  assert.match(css, /@media \(max-aspect-ratio: 1\/1\) \{\s*main\.has-cast \{ @apply flex-col;/);
  assert.match(css, /\.cast-dash\.cast-open \{ flex-basis: var\(--cast-share\); \}/);
  assert.match(css, /body\.dash-off #cast/);
  const motion = read('styles/motion.css');
  assert.match(motion, /& \.cast-dash \{ transition: flex-basis 200ms ease-out; \}/);
  assert.match(motion, /& \.cast-dash\.cast-open \{ animation: cast-in 200ms ease-out; \}/);
  assert.match(motion, /@media \(prefers-reduced-motion: no-preference\)/);
  const castCss = read('public/extras/cast.css');
  assert.match(castCss, /\.cast-dash \{[^}]*overflow: hidden;/, 'no scrolling in the panel');
  assert.doesNotMatch(castCss, /overflow:\s*(auto|scroll)/);
  assert.match(castCss, /@container \(min-aspect-ratio: 1\/1\)/, 'the words stand beside the card in a wide panel');
});

test('board sizes: with the panel beside or below, the life font stays readable at the four sizes', () => {
  // The shares from styles/display.css; the top bar is about 52 px at these sizes.
  const css = read('styles/display.css');
  const landShare = Number(/--cast-share: (\d+)%/.exec(css)[1]) / 100;
  const portShare = Number(/--cast-share: (\d+)%/.exec(css.slice(css.indexOf('max-aspect-ratio')))[1]) / 100;
  const topBar = 52;
  function lifeFont(w, h, share, players) {
    const land = w > h;
    const boardW = land ? w * (1 - share) : w;
    const boardH = land ? h - topBar : (h - topBar) * (1 - share);
    const pad = (1.2 * Math.min(w, h)) / 100;
    const cols = players <= 1 ? 1 : players <= 4 ? 2 : players <= 6 ? 3 : 4;
    const rows = Math.ceil(players / cols);
    const tw = (boardW - 2 * pad - (cols - 1) * pad) / cols;
    const th = (boardH - 2 * pad - (rows - 1) * pad) / rows;
    return Math.min(0.44 * th, 0.38 * tw); // --life-fs in styles/display.css
  }
  for (const n of [2, 3, 4, 5, 6, 7, 8]) {
    assert.ok(lifeFont(1280, 720, landShare, n) >= 70, `1280x720 with ${n} players`);
    assert.ok(lifeFont(1920, 1080, landShare, n) >= 100, `1920x1080 with ${n} players`);
    assert.ok(lifeFont(1080, 1920, portShare, n) >= 90, `1080x1920 with ${n} players`);
  }
  // And the panel keeps room for the card and its words: 30 % of 1280 and 34 % of (1920-52).
  assert.ok(1280 * landShare >= 380);
  assert.ok((1920 - topBar) * portShare >= 600);
});
