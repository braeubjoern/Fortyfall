'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { lineParser, parseCard, parseRuling } = require('../server/extras/cards/parse');

const ID = '123e4567-e89b-42d3-a456-426614174000';
const SID = '123e4567-e89b-42d3-a456-426614174001';
const SID2 = '123e4567-e89b-42d3-a456-426614174002';
const IMG = 'https://cards.scryfall.io/large/a/b/test.jpg';
const IMG2 = 'https://cards.scryfall.io/large/a/b/test2.jpg';

function baseCard(overrides) {
  return Object.assign({
    object: 'card',
    id: SID,
    oracle_id: ID,
    name: 'Test Bolt',
    layout: 'normal',
    set_type: 'core',
    keywords: ['Flying'],
    digital: false,
    games: ['paper'],
    mana_cost: '{R}',
    type_line: 'Instant',
    oracle_text: 'Test Bolt deals 2 damage.',
    power: '',
    toughness: '',
    artist: 'Test Artist',
    image_uris: { normal: IMG },
  }, overrides);
}

function collect(text, size) {
  const items = [];
  const parser = lineParser((item) => items.push(item));
  for (let i = 0; i < text.length; i += size) {
    parser.push(text.slice(i, i + size));
  }
  parser.end();
  return items;
}

test('parseCard keeps a normal card', () => {
  const card = parseCard(baseCard());
  assert.deepEqual(card, {
    id: ID,
    sid: SID,
    name: 'Test Bolt',
    layout: 'normal',
    setType: 'core',
    keywords: ['Flying'],
    faces: [{
      name: 'Test Bolt',
      mana: '{R}',
      type: 'Instant',
      text: 'Test Bolt deals 2 damage.',
      power: '',
      toughness: '',
      loyalty: '',
      defense: '',
      artist: 'Test Artist',
      image: IMG,
    }],
  });
});

test('parseCard keeps a double-faced card with two images', () => {
  const card = parseCard(baseCard({
    name: 'Front // Back',
    layout: 'transform',
    card_faces: [
      {
        name: 'Front',
        mana_cost: '{1}',
        type_line: 'Creature — Test',
        oracle_text: 'Front text.',
        power: '2',
        toughness: '2',
        artist: 'Front Artist',
        image_uris: { normal: IMG },
      },
      {
        name: 'Back',
        mana_cost: '{2}',
        type_line: 'Creature — Test',
        oracle_text: 'Back text.',
        power: '3',
        toughness: '3',
        artist: 'Back Artist',
        image_uris: { normal: IMG2 },
      },
    ],
  }));
  assert.equal(card.name, 'Front // Back');
  assert.equal(card.faces.length, 2);
  assert.equal(card.faces[0].image, IMG);
  assert.equal(card.faces[1].image, IMG2);
  assert.equal(card.faces[0].artist, 'Front Artist');
  assert.equal(card.faces[1].artist, 'Back Artist');
  assert.equal(card.faces[1].power, '3');
});

test('parseCard gives a split card the card image only on the first face', () => {
  const card = parseCard(baseCard({
    name: 'Left // Right',
    layout: 'split',
    card_faces: [
      { name: 'Left', mana_cost: '{1}', type_line: 'Instant', oracle_text: 'Left text.' },
      { name: 'Right', mana_cost: '{2}', type_line: 'Instant', oracle_text: 'Right text.' },
    ],
  }));
  assert.equal(card.faces.length, 2);
  assert.equal(card.faces[0].image, IMG);
  assert.equal(card.faces[1].image, '');
  assert.equal(card.faces[0].artist, 'Test Artist');
  assert.equal(card.faces[1].artist, 'Test Artist');
});

test('parseCard uses the first face oracle_id for a reversible card', () => {
  const card = parseCard(baseCard({
    name: 'Test Card // Test Card',
    layout: 'reversible_card',
    oracle_id: undefined,
    card_faces: [
      { name: 'Test Card', oracle_id: ID, mana_cost: '{1}', type_line: 'Instant', oracle_text: 'One.' },
      { name: 'Test Card', mana_cost: '{1}', type_line: 'Instant', oracle_text: 'Two.' },
    ],
  }));
  assert.equal(card.id, ID);
  assert.equal(card.name, 'Test Card');
  assert.equal(card.faces.length, 1);
  assert.equal(card.faces[0].text, 'One.');
});

test('parseCard keeps planes and phenomena', () => {
  const plane = parseCard(baseCard({
    name: 'Test Plane',
    layout: 'planar',
    type_line: 'Plane — Test',
    oracle_text: 'Plane text.',
  }));
  assert.equal(plane.layout, 'planar');
  assert.equal(plane.faces[0].type, 'Plane — Test');
  const phenomenon = parseCard(baseCard({ name: 'Test Phenomenon', layout: 'phenomenon' }));
  assert.equal(phenomenon.layout, 'phenomenon');
});

test('parseCard filters out unwanted cards', () => {
  for (const layout of ['art_series', 'token', 'double_faced_token', 'emblem', 'vanguard', 'scheme', 'augment', 'host']) {
    assert.equal(parseCard(baseCard({ layout })), null, layout);
  }
  for (const setType of ['memorabilia', 'token', 'minigame']) {
    assert.equal(parseCard(baseCard({ set_type: setType })), null, setType);
  }
  assert.equal(parseCard(baseCard({ object: 'ruling' })), null);
  assert.equal(parseCard(baseCard({ digital: true, games: ['online'] })), null);
  assert.equal(parseCard(baseCard({ digital: true, games: [] })), null);
  assert.equal(parseCard(baseCard({ digital: true, games: undefined })), null);
  assert.equal(parseCard(baseCard({ digital: true, games: ['paper', 'online'] })).name, 'Test Bolt');
  assert.equal(parseCard(baseCard({ name: '' })), null);
  assert.equal(parseCard(baseCard({ name: 42 })), null);
  assert.equal(parseCard(baseCard({ id: 'not-a-uuid' })), null);
  assert.equal(parseCard(baseCard({ oracle_id: 'not-a-uuid' })), null);
  assert.equal(parseCard(baseCard({ id: 42 })), null);
  assert.equal(parseCard(null), null);
  assert.equal(parseCard('card'), null);
});

test('parseCard turns wrong types into empty strings', () => {
  const card = parseCard(baseCard({
    layout: 42,
    set_type: null,
    keywords: ['Flying', 42, null, 'Hexproof', {}],
    card_faces: [{
      name: 'Wrong Types',
      mana_cost: 1,
      type_line: {},
      oracle_text: [],
      power: true,
      toughness: null,
      loyalty: {},
      defense: [],
      artist: 42,
      image_uris: 'nope',
    }],
  }));
  assert.equal(card.layout, '');
  assert.equal(card.setType, '');
  assert.deepEqual(card.keywords, ['Flying', 'Hexproof']);
  assert.deepEqual(card.faces, [{
    name: 'Wrong Types',
    mana: '',
    type: '',
    text: '',
    power: '',
    toughness: '',
    loyalty: '',
    defense: '',
    artist: 'Test Artist',
    image: '',
  }]);
});

test('parseCard drops foreign and non-https image hosts', () => {
  const card = parseCard(baseCard({
    name: 'Left // Right',
    layout: 'split',
    card_faces: [
      { name: 'Left', image_uris: { normal: 'https://example.com/card.jpg' } },
      { name: 'Right', image_uris: { normal: 'http://cards.scryfall.io/large/x.jpg' } },
    ],
  }));
  assert.equal(card.faces[0].image, '');
  assert.equal(card.faces[1].image, '');
  const cardImage = parseCard(baseCard({
    image_uris: { normal: 'https://example.com/card.jpg' },
  }));
  assert.equal(cardImage.faces[0].image, '');
});

test('parseCard limits name, text and keywords', () => {
  const card = parseCard(baseCard({
    name: 'N'.repeat(250),
    oracle_text: 'T'.repeat(6000),
    keywords: Array.from({ length: 50 }, (_, i) => `K${i}`),
  }));
  assert.equal(card.name.length, 200);
  assert.equal(card.faces[0].text.length, 5000);
  assert.equal(card.keywords.length, 40);
});

test('parseRuling keeps a good ruling', () => {
  const ruling = parseRuling({
    object: 'ruling',
    oracle_id: ID,
    source: 'Gatherer',
    published_at: '2024-02-29',
    comment: 'Test ruling.',
  });
  assert.deepEqual(ruling, {
    id: ID,
    date: '2024-02-29',
    source: 'Gatherer',
    text: 'Test ruling.',
  });
});

test('parseRuling rejects bad rulings', () => {
  const good = {
    object: 'ruling',
    oracle_id: ID,
    source: 'Gatherer',
    published_at: '2024-01-15',
    comment: 'Test ruling.',
  };
  assert.equal(parseRuling({ ...good, object: 'card' }), null);
  assert.equal(parseRuling({ ...good, oracle_id: 'nope' }), null);
  assert.equal(parseRuling({ ...good, published_at: '2023-02-29' }), null);
  assert.equal(parseRuling({ ...good, published_at: '2024-13-01' }), null);
  assert.equal(parseRuling({ ...good, published_at: '15/01/2024' }), null);
  assert.equal(parseRuling({ ...good, published_at: '2024-1-15' }), null);
  assert.equal(parseRuling({ ...good, published_at: 20240115 }), null);
  assert.equal(parseRuling({ ...good, source: '' }), null);
  assert.equal(parseRuling({ ...good, source: 42 }), null);
  assert.equal(parseRuling({ ...good, comment: '' }), null);
  assert.equal(parseRuling({ ...good, comment: null }), null);
  assert.equal(parseRuling(null), null);
});

test('lineParser handles pieces of 1 and 7 characters', () => {
  const text = '[\n'
    + '{"object":"card","id":1},\n'
    + '{"object":"card","id":2}\n'
    + ']\n';
  for (const size of [1, 7]) {
    assert.deepEqual(collect(text, size), [
      { object: 'card', id: 1 },
      { object: 'card', id: 2 },
    ]);
  }
});

test('lineParser reads JSON lines with no closing bracket', () => {
  const text = '{"object":"card","id":1}\n\n{"object":"card","id":2}';
  assert.deepEqual(collect(text, 3), [
    { object: 'card', id: 1 },
    { object: 'card', id: 2 },
  ]);
  assert.deepEqual(collect(`${text}\n`, 1000), [
    { object: 'card', id: 1 },
    { object: 'card', id: 2 },
  ]);
});

test('lineParser throws on nothing at all', () => {
  assert.throws(() => collect('', 1), { message: 'cards.badFile' });
  assert.throws(() => collect('\n \n', 2), { message: 'cards.badFile' });
});

test('lineParser handles brackets on the same line as an object', () => {
  const text = '[{"object":"card","id":1},\n{"object":"card","id":2}]\n';
  assert.deepEqual(collect(text, 1000), [
    { object: 'card', id: 1 },
    { object: 'card', id: 2 },
  ]);
  const single = '[{"object":"card","id":1}]\n';
  assert.deepEqual(collect(single, 3), [{ object: 'card', id: 1 }]);
});

test('lineParser throws on a cut-off file', () => {
  const parser = lineParser(() => {});
  parser.push('[\n{"object":"card","id":1}\n');
  assert.throws(() => parser.end(), { message: 'cards.badFile' });
  const parser2 = lineParser(() => {});
  parser2.push('[\n{"object":"card","id":1}');
  assert.throws(() => parser2.end(), { message: 'cards.badFile' });
});

test('lineParser throws on broken JSON', () => {
  assert.throws(() => {
    const parser = lineParser(() => {});
    parser.push('[\n{not json}\n]\n');
    parser.end();
  }, { message: 'cards.badFile' });
});

test('lineParser throws on an empty array', () => {
  assert.throws(() => collect('[]\n', 2), { message: 'cards.badFile' });
  assert.throws(() => collect('[\n]\n', 2), { message: 'cards.badFile' });
});

test('lineParser throws on a line over 1000000 characters', () => {
  assert.throws(() => {
    const parser = lineParser(() => {});
    parser.push('{' + 'x'.repeat(1000001) + '}\n');
    parser.end();
  }, { message: 'cards.badFile' });
});
