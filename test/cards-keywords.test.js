'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { makeFinder } = require('../server/extras/cards/keywords');

const ENTRIES = [
  { id: 'flying', name: 'Flying', common: false },
  { id: 'double-strike', name: 'Double strike', common: false },
  { id: 'strike', name: 'Strike', common: false },
  { id: 'hexproof', name: 'Hexproof', common: false },
  { id: 'first-strike', name: 'first-strike', common: false },
  { id: 'token', name: 'Token', common: false },
  { id: 'bolt', name: 'Bolt', common: false },
  { id: 'fire', name: 'Fire', common: false },
  { id: 'ajani', name: 'Ajani', common: false },
  { id: 'planeswalker', name: 'Planeswalker', common: false },
  { id: 'plus-one', name: '+1/+1', common: false },
  { id: 'lords', name: "Lord's", common: false },
  { id: 'dr', name: 'Dr.', common: false },
  { id: 'one-one', name: '1/1', common: false },
  { id: 'destroy', name: 'Destroy', common: true, forms: ['destroys', 'destroyed'] },
  { id: 'cast', name: 'Cast', common: true, forms: ['casts', 'casting'] },
  { id: 'create', name: 'Create', common: true, forms: ['creates', 'created'] },
  { id: 'create-token', name: 'Create a token', common: true },
];

function card(overrides) {
  return Object.assign({
    id: 'id-1',
    sid: 'sid-1',
    name: 'Test Card',
    layout: 'normal',
    setType: 'core',
    keywords: [],
    faces: [{ name: 'Test Card', text: '' }],
  }, overrides);
}

function withText(text, overrides) {
  return card(Object.assign({ faces: [{ name: 'Test Card', text }] }, overrides));
}

const find = makeFinder(ENTRIES);

test('finds a keyword in face text without regard to case', () => {
  assert.deepEqual(find(withText('FLYING creature.')), ['flying']);
  assert.deepEqual(find(withText('HexProof.')), ['hexproof']);
  assert.deepEqual(find(withText('Nothing here.')), []);
});

test('finds a keyword in every face', () => {
  const c = card({
    name: 'Front // Back',
    faces: [
      { name: 'Front', text: 'Flying.' },
      { name: 'Back', text: 'Hexproof.' },
    ],
  });
  assert.deepEqual(find(c), ['flying', 'hexproof']);
});

test('whole words only', () => {
  assert.deepEqual(find(withText('Castle in the air.'), { common: true }), []);
  assert.deepEqual(find(withText('Cast a spell.'), { common: true }), ['cast']);
  assert.deepEqual(find(withText('Strikes back.'), {}), []);
  assert.deepEqual(find(withText('Strike, then go.'), {}), ['strike']);
  assert.deepEqual(find(withText('11/1 and 1/12.'), {}), []);
  assert.deepEqual(find(withText('A 1/1 creature.'), {}), ['one-one']);
});

test('hyphens and spaces inside a name match as written', () => {
  const only = makeFinder([
    { id: 'first-strike', name: 'first-strike', common: false },
    { id: 'double-strike', name: 'Double strike', common: false },
  ]);
  assert.deepEqual(only(withText('first-strike')), ['first-strike']);
  assert.deepEqual(only(withText('first strike')), []);
  assert.deepEqual(only(withText('Double strike')), ['double-strike']);
  assert.deepEqual(only(withText('Double-strike')), []);
  // With a Strike entry, the word alone still counts.
  assert.deepEqual(find(withText('first strike')), ['strike']);
  assert.deepEqual(find(withText('Double-strike')), ['strike']);
});

test('the longest name wins at a place', () => {
  assert.deepEqual(find(withText('Double strike.')), ['double-strike']);
  assert.deepEqual(find(withText('Strike and Double strike.')), ['strike', 'double-strike']);
  assert.deepEqual(find(withText('Double strike and Strike.')), ['double-strike', 'strike']);
});

test('text in parentheses is reminder text and is ignored', () => {
  assert.deepEqual(find(withText('Flying (Hexproof is here).')), ['flying']);
  assert.deepEqual(find(withText('(Flying) Hexproof.')), ['hexproof']);
  assert.deepEqual(find(withText('Flying (reminder (nested Hexproof)) Hexproof.')), ['flying', 'hexproof']);
  assert.deepEqual(find(withText('Flying (unclosed Hexproof')), ['flying']);
});

test('common words only with common true', () => {
  assert.deepEqual(find(withText('Destroy it.')), []);
  assert.deepEqual(find(withText('Destroy it.'), { common: true }), ['destroy']);
  assert.deepEqual(find(withText('It destroys and is destroyed.'), { common: true }), ['destroy']);
  assert.deepEqual(find(withText('It destroys and is destroyed.')), []);
  assert.deepEqual(find(withText('Casting a spell.'), { common: true }), ['cast']);
  assert.deepEqual(find(withText('Casting a spell.')), []);
  assert.deepEqual(find(withText('Created a thing.'), { common: true }), ['create']);
});

test('common words in card.keywords only with common true', () => {
  const c = withText('', { keywords: ['Destroy'] });
  assert.deepEqual(find(c), []);
  assert.deepEqual(find(c, { common: true }), ['destroy']);
});

test('a longer common word blocks a shorter one even when common is off', () => {
  assert.deepEqual(find(withText('Create a token.')), []);
  assert.deepEqual(find(withText('Create a token.'), { common: true }), ['create-token']);
  assert.deepEqual(find(withText('Create a token. Token again.')), ['token']);
  assert.deepEqual(find(withText('Destroy a thing. Token.')), ['token']);
});

test('the card name in its text does not count', () => {
  const bolt = card({
    faces: [{ name: 'Test Bolt', text: 'Test Bolt deals 2 damage.' }],
  });
  assert.deepEqual(find(bolt), []);
  const other = card({
    faces: [{ name: 'Other Card', text: 'Test Bolt deals 2 damage.' }],
  });
  assert.deepEqual(find(other), ['bolt']);
  const again = card({
    faces: [{ name: 'Test Bolt', text: 'Test Bolt deals 2 damage. Bolt again.' }],
  });
  assert.deepEqual(find(again), ['bolt']);
});

test('for legendary names the part before the first comma does not count', () => {
  const c = card({
    faces: [{ name: 'Ajani, Planeswalker', text: 'Ajani, Planeswalker. Ajani gets +1/+1.' }],
  });
  assert.deepEqual(find(c), ['plus-one']);
  const other = card({
    faces: [{ name: 'Other Card', text: 'Ajani, Planeswalker. Ajani gets +1/+1.' }],
  });
  assert.deepEqual(find(other), ['ajani', 'planeswalker', 'plus-one']);
});

test('removing a name does not change other words', () => {
  const c = card({
    faces: [{ name: 'Hex', text: 'Hexproof.' }],
  });
  assert.deepEqual(find(c), ['hexproof']);
  const fire = card({
    faces: [{ name: 'Fire', text: 'Fire deals damage. Fireball.' }],
  });
  assert.deepEqual(find(fire), []);
});

test('order is first place in the text, then keywords only', () => {
  const c = withText('Hexproof, then Flying. Flying again.', {
    keywords: ['Flying', 'Double strike', 'Hexproof', 'first-strike'],
  });
  assert.deepEqual(find(c), ['hexproof', 'flying', 'double-strike', 'first-strike']);
  assert.deepEqual(find(withText('Flying Flying.')), ['flying']);
});

test('card.keywords compare by name without regard to case', () => {
  const c = withText('', { keywords: ['DOUBLE STRIKE', 'flying', 'Unknown', 'Flying'] });
  assert.deepEqual(find(c), ['double-strike', 'flying']);
});

test('names with special characters do not break the pattern', () => {
  assert.deepEqual(find(withText('Gets +1/+1.')), ['plus-one']);
  assert.deepEqual(find(withText("A Lord's creature.")), ['lords']);
  assert.deepEqual(find(withText('Dr. Test.')), ['dr']);
  assert.deepEqual(find(withText('Flying. Gets +1/+1.')), ['flying', 'plus-one']);
});

test('missing or wrong fields give no results', () => {
  assert.deepEqual(find(null), []);
  assert.deepEqual(find({}), []);
  assert.deepEqual(find({ faces: 'nope', keywords: 'nope' }), []);
  assert.deepEqual(find({ faces: [{ name: 'Test Card', text: 42 }], keywords: [42, null] }), []);
  assert.deepEqual(makeFinder([])(withText('Flying.')), []);
  assert.deepEqual(makeFinder('nope')(withText('Flying.')), []);
});

test('keywords.js uses no Node API', () => {
  const file = path.join(__dirname, '..', 'server', 'extras', 'cards', 'keywords.js');
  const text = fs.readFileSync(file, 'utf8');
  assert.ok(!/require\s*\(/.test(text));
  assert.ok(!/\bprocess\b/.test(text));
  assert.ok(!/\bBuffer\b/.test(text));
  assert.ok(!/\b__dirname\b/.test(text));
});

test('300 entries on 5000 cards give right results', () => {
  const entries = ENTRIES.slice();
  for (let i = 0; entries.length < 300; i += 1) {
    entries.push({ id: `kw-${i}`, name: `Word${i}`, common: false });
  }
  assert.equal(entries.length, 300);
  const bigFind = makeFinder(entries);
  for (let i = 0; i < 5000; i += 1) {
    const c = card({
      keywords: i % 10 === 0 ? ['Flying'] : [],
      faces: [{
        name: `Card ${i}`,
        text: i % 5 === 0 ? 'Flying and Double strike.'
          : i % 5 === 1 ? 'Destroy it.'
          : i % 5 === 2 ? `Word${i % 282} appears.`
          : i % 5 === 3 ? 'Nothing here (Flying).'
          : 'Hexproof.',
      }],
    });
    const want = i % 5 === 0 ? ['flying', 'double-strike']
      : i % 5 === 1 ? []
      : i % 5 === 2 ? [`kw-${i % 282}`]
      : i % 5 === 3 ? []
      : ['hexproof'];
    assert.deepEqual(bigFind(c), want, `card ${i}`);
    if (i % 5 === 1) assert.deepEqual(bigFind(c, { common: true }), ['destroy'], `card ${i} common`);
  }
});
