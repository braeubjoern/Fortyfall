// The server answers and the card sheet pinned together: a small real store
// (createWriter/openStore) goes through the routes (register) and the JSON
// answers go into cardHtml/resultsHtml, so the two sides cannot drift apart
// (publicCard's image true/false, the route's source, the store's de string).
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createWriter, openStore } = require('../server/extras/cards/store');
const { register } = require('../server/extras/cards/routes');
const cards = require('../public/extras/cards.js');

const ID = '11111111-1111-4111-8111-111111111111';

// A small real store: one card, one ruling, a German name and text. The face
// picture is the store shape: '' (no picture) or a picture address.
function makeStore(t, { source, image }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fortyfall-sheet-route-'));
  const file = path.join(dir, 'cards.sqlite');
  const writer = createWriter(file);
  writer.addCard({
    id: ID, sid: 'print-1', name: 'Lucky Cat', layout: 'normal', setType: 'core', keywords: ['Kitten'],
    faces: [{
      name: 'Lucky Cat', mana: '{1}{U}', type: 'Creature — Cat', text: 'Meow.',
      power: '2', toughness: '2', loyalty: '', defense: '', artist: 'Ann', image,
      de: { name: 'Glückskatze', type: 'Kreatur — Katze', text: 'Miau.' },
    }],
  });
  writer.addRuling({ id: ID, date: '2024-01-01', source: 'official', text: 'Meow counts.' });
  writer.finish({ updated: '2026-01-02', source });
  const store = openStore(file);
  assert.ok(store, 'the small store opens');
  t.after(() => {
    store.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return store;
}

// The routes on a stand-in app: the handlers are called directly with a
// stand-in answer, so no server and no internet are needed.
function routeHandlers(store) {
  const handlers = new Map();
  const app = {
    get(route, fn) { handlers.set(route, fn); },
    use() { /* the error handler is not needed here */ },
  };
  register(app, { getStore: () => store, getStatus: () => ({}), images: { get: async () => null } });
  return handlers;
}

async function callRoute(handlers, route, req) {
  const res = {
    code: null,
    body: null,
    set() { return this; },
    status(code) { this.code = code; return this; },
    json(body) { this.body = body; return this; },
  };
  await handlers.get(route)(req, res);
  return res;
}

test('card route (MTGJSON): source and image false; the sheet shows no picture area and the source line', async (t) => {
  const handlers = routeHandlers(makeStore(t, { source: 'mtgjson', image: '' }));
  const res = await callRoute(handlers, '/api/cards/card/:id', { params: { id: ID } });
  assert.equal(res.code, 200);
  // the real answer shape: source beside card and rulings, image as true/false
  assert.equal(res.body.source, 'mtgjson');
  assert.equal(res.body.card.faces[0].image, false);
  assert.deepEqual(res.body.rulings, [{ id: ID, date: '2024-01-01', source: 'official', text: 'Meow counts.' }]);

  const html = cards.cardHtml(res.body.card, res.body.rulings, { lang: 'en', source: res.body.source });
  assert.ok(!html.includes('vlcards-picbox'), 'no picture area for a card without a picture');
  assert.ok(!html.includes('<img'));
  assert.ok(!html.includes('/api/cards/image/'));
  assert.ok(!html.includes('No picture without internet'));
  assert.ok(html.includes('<section class="vlcards-face"><div class="vlcards-face-text">'), 'the text stands in the face on its own');
  assert.ok(html.includes('Meow.'));
  assert.ok(html.includes('<a href="https://mtgjson.com" target="_blank" rel="noopener noreferrer">MTGJSON</a> · No guarantee'));
  assert.ok(html.indexOf('vlcards-copyright') < html.indexOf('https://mtgjson.com'), 'the source line stands below the card');

  const deHtml = cards.cardHtml(res.body.card, res.body.rulings, { lang: 'de', source: res.body.source });
  assert.ok(!deHtml.includes('Kein Bild'));
  assert.ok(deHtml.includes('Miau.'));
  assert.ok(deHtml.includes('MTGJSON</a> · Ohne Gewähr'));
});

test('card route (Scryfall): source and image true; the sheet shows the picture with its hidden line and the source line', async (t) => {
  const handlers = routeHandlers(makeStore(t, { source: 'scryfall', image: 'https://images.example/cat.jpg' }));
  const res = await callRoute(handlers, '/api/cards/card/:id', { params: { id: ID } });
  assert.equal(res.code, 200);
  assert.equal(res.body.source, 'scryfall');
  assert.equal(res.body.card.faces[0].image, true);
  assert.ok(!JSON.stringify(res.body).includes('images.example'), 'the picture address stays on the server');

  const html = cards.cardHtml(res.body.card, res.body.rulings, { lang: 'en', source: res.body.source });
  assert.ok(html.includes(`src="/api/cards/image/${ID}/0"`));
  // the small line is in the box hidden; it only shows when loading fails
  assert.ok(html.includes('<p class="vlcards-nopic" hidden>No picture without internet</p>'));
  assert.ok(!html.includes('vlcards-picbox is-nopic'));
  assert.ok(html.includes('<a href="https://scryfall.com" target="_blank" rel="noopener noreferrer">Scryfall</a> · No guarantee'));
});

test('search route: a hit found by its German name carries de as a string; the list shows it first, English below', async (t) => {
  const handlers = routeHandlers(makeStore(t, { source: 'mtgjson', image: '' }));
  const res = await callRoute(handlers, '/api/cards/search', { query: { q: 'Glueck' }, ip: '127.0.0.1' });
  assert.equal(res.code, 200);
  // the real store shape for a German hit (store.search): de is the German name string
  assert.deepEqual(res.body.cards, [
    { id: ID, name: 'Lucky Cat', type: 'Creature — Cat', de: 'Glückskatze' },
  ]);

  const deHtml = cards.resultsHtml(res.body.cards, { lang: 'de' });
  assert.ok(deHtml.includes(
    '<span class="vlcards-result-name" lang="de">Glückskatze</span>'
    + '<span class="vlcards-result-name-en" lang="en">Lucky Cat</span>',
  ), 'German name first, English name below it as its own line');
  assert.ok(deHtml.indexOf('Glückskatze') < deHtml.indexOf('Lucky Cat'));

  const enHtml = cards.resultsHtml(res.body.cards, { lang: 'en' });
  assert.ok(enHtml.includes('<span class="vlcards-result-name" lang="en">Lucky Cat</span>'));
  assert.ok(!enHtml.includes('Glückskatze'));
  assert.ok(!enHtml.includes('vlcards-result-name-en'));
});
