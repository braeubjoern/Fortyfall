'use strict';

// Pure parsing of Scryfall bulk files. No Node APIs here, so a phone
// app can use this file later too.

const MAX_LINE = 1000000;
const MAX_NAME = 200;
const MAX_TEXT = 5000;
const MAX_KEYWORDS = 40;
const IMAGE_PREFIX = 'https://cards.scryfall.io/';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

const BAD_LAYOUTS = new Set([
  'art_series',
  'token',
  'double_faced_token',
  'emblem',
  'vanguard',
  'scheme',
  'augment',
  'host',
]);

const BAD_SET_TYPES = new Set(['memorabilia', 'token', 'minigame']);

function badFile() {
  return new Error('cards.badFile');
}

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isUuid(value) {
  return typeof value === 'string' && UUID_RE.test(value);
}

// Text fields: only strings stay, anything else becomes ''.
function text(value, max) {
  if (typeof value !== 'string') return '';
  return value.slice(0, max);
}

function imageOf(obj) {
  if (!isObject(obj) || !isObject(obj.image_uris)) return '';
  const url = obj.image_uris.normal;
  if (typeof url !== 'string') return '';
  return url.startsWith(IMAGE_PREFIX) ? url : '';
}

function makeFace(face, first, card) {
  const artist = typeof face.artist === 'string' && face.artist !== ''
    ? text(face.artist, MAX_TEXT)
    : text(card.artist, MAX_TEXT);
  let image = '';
  if (typeof face.image_uris !== 'undefined') {
    image = imageOf(face);
  } else if (first) {
    image = imageOf(card);
  }
  return {
    name: text(face.name, MAX_NAME),
    mana: text(face.mana_cost, MAX_TEXT),
    type: text(face.type_line, MAX_TEXT),
    text: text(face.oracle_text, MAX_TEXT),
    power: text(face.power, MAX_TEXT),
    toughness: text(face.toughness, MAX_TEXT),
    loyalty: text(face.loyalty, MAX_TEXT),
    defense: text(face.defense, MAX_TEXT),
    artist,
    image,
  };
}

function facesOf(card) {
  if (Array.isArray(card.card_faces)) {
    const faces = card.card_faces.filter(isObject);
    if (faces.length > 0) {
      return faces.map((face, index) => makeFace(face, index === 0, card));
    }
  }
  return [makeFace(card, true, card)];
}

function keywordsOf(card) {
  if (!Array.isArray(card.keywords)) return [];
  return card.keywords.filter((word) => typeof word === 'string').slice(0, MAX_KEYWORDS);
}

function oracleIdOf(card) {
  if (card.layout === 'reversible_card' && Array.isArray(card.card_faces)) {
    const first = card.card_faces[0];
    if (isObject(first) && typeof first.oracle_id !== 'undefined') {
      return first.oracle_id;
    }
  }
  return card.oracle_id;
}

function parseCard(o) {
  if (!isObject(o)) return null;
  if (o.object !== 'card') return null;
  if (typeof o.layout === 'string' && BAD_LAYOUTS.has(o.layout)) return null;
  if (typeof o.set_type === 'string' && BAD_SET_TYPES.has(o.set_type)) return null;
  if (o.digital === true && !(Array.isArray(o.games) && o.games.includes('paper'))) {
    return null;
  }
  if (!isUuid(o.id)) return null;
  const id = oracleIdOf(o);
  if (!isUuid(id)) return null;

  let faces = facesOf(o);
  if (faces.length > 1 && faces[0].name !== '' && faces.every((face) => face.name === faces[0].name)) {
    faces = [faces[0]];
  }

  const name = faces.length === 1 ? faces[0].name : text(o.name, MAX_NAME);
  if (name.trim() === '') return null;

  return {
    id,
    sid: o.id,
    name,
    layout: text(o.layout, MAX_TEXT),
    setType: text(o.set_type, MAX_TEXT),
    keywords: keywordsOf(o),
    faces,
  };
}

function daysInMonth(year, month) {
  const days = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (month === 2) {
    const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
    return leap ? 29 : 28;
  }
  return days[month - 1];
}

function isValidDate(value) {
  if (typeof value !== 'string') return false;
  const match = DATE_RE.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12) return false;
  return day >= 1 && day <= daysInMonth(year, month);
}

function parseRuling(o) {
  if (!isObject(o)) return null;
  if (o.object !== 'ruling') return null;
  if (!isUuid(o.oracle_id)) return null;
  if (!isValidDate(o.published_at)) return null;
  if (typeof o.source !== 'string' || o.source.trim() === '') return null;
  if (typeof o.comment !== 'string' || o.comment.trim() === '') return null;
  return {
    id: o.oracle_id,
    date: o.published_at,
    source: o.source,
    text: o.comment,
  };
}

function lineParser(onItem) {
  let buffer = '';
  let seen = false;
  let closed = false;
  // An array file is still accepted, but a plain JSON lines file needs no ].
  let isArray = false;

  function handle(line) {
    if (line.length > MAX_LINE) throw badFile();
    let s = line.trim();
    if (s === '') return;
    if (s === '[') {
      isArray = true;
      return;
    }
    if (s === ']') {
      closed = true;
      return;
    }
    if (s === '[]') {
      isArray = true;
      closed = true;
      return;
    }
    if (s.startsWith('[')) {
      isArray = true;
      s = s.slice(1).trim();
    }
    if (s.endsWith(']')) {
      closed = true;
      s = s.slice(0, -1).trim();
    }
    if (s.endsWith(',')) s = s.slice(0, -1).trim();
    if (s === '') return;
    let value;
    try {
      value = JSON.parse(s);
    } catch {
      throw badFile();
    }
    if (!isObject(value)) throw badFile();
    seen = true;
    onItem(value);
  }

  function push(text) {
    if (typeof text !== 'string') return;
    buffer += text;
    let index;
    while ((index = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, index);
      buffer = buffer.slice(index + 1);
      handle(line);
    }
    if (buffer.length > MAX_LINE) throw badFile();
  }

  function end() {
    if (buffer.length > MAX_LINE) throw badFile();
    if (buffer !== '') {
      const line = buffer;
      buffer = '';
      handle(line);
    }
    if (!seen || (isArray && !closed)) throw badFile();
  }

  return { push, end };
}

// ---------- MTGJSON AtomicCards ----------
// The file is one line: {"meta":{...},"data":{"<name>":[face,...],...}}.
// The stream parser below keeps only the array of the name it is in: it
// counts brackets outside strings (with escapes) and hands each finished
// array to the callback. Escape and string state survive chunk borders,
// and text split inside a token is held back until the token is whole.

function mtgjsonParser(onEntry, onMeta) {
  let phase = 'start';
  let topKey = '';
  let dataName = '';
  let keyText = '';
  let keyEscaped = false;
  let seenData = false;
  let seenEntry = false;

  let skipKind = '';
  let skipDepth = 0;
  let skipInString = false;
  let skipEscaped = false;
  let skipText = '';
  let skipTooBig = false;

  let arrayParts = [];
  let arrayDepth = 0;
  let arrayInString = false;
  let arrayEscaped = false;
  let segmentFrom = -1;

  const parser = { push, end, date: '' };

  function isSpace(ch) {
    return ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '\uFEFF';
  }

  function appendSkip(ch) {
    if (topKey !== 'meta' || skipTooBig) return;
    if (skipText.length > 100000) {
      skipTooBig = true;
      skipText = '';
      return;
    }
    skipText += ch;
  }

  function finishSkip() {
    if (topKey === 'meta' && skipKind === 'composite' && !skipTooBig) {
      let value;
      try {
        value = JSON.parse(skipText);
      } catch {
        throw badFile();
      }
      if (isObject(value) && typeof value.date === 'string') parser.date = value.date;
      if (typeof onMeta === 'function') onMeta(value);
    }
    skipKind = '';
    skipDepth = 0;
    skipInString = false;
    skipEscaped = false;
    skipText = '';
    skipTooBig = false;
  }

  function finishArray() {
    let value;
    try {
      value = JSON.parse(arrayParts.join(''));
    } catch {
      throw badFile();
    }
    arrayParts = [];
    if (!Array.isArray(value)) throw badFile();
    seenEntry = true;
    if (typeof onEntry === 'function') onEntry(dataName, value);
  }

  function push(input) {
    if (typeof input !== 'string' || input === '') return;
    if (phase === 'inArray' && segmentFrom === -1) segmentFrom = 0;
    let i = 0;
    while (i < input.length) {
      const ch = input[i];
      if (phase === 'start') {
        if (isSpace(ch)) { i += 1; continue; }
        if (ch === '{') { phase = 'outerKey'; i += 1; continue; }
        throw badFile();
      }
      if (phase === 'outerKey' || phase === 'dataKey') {
        if (isSpace(ch) || ch === ',') { i += 1; continue; }
        if (ch === '}') {
          phase = phase === 'dataKey' ? 'outerComma' : 'done';
          i += 1;
          continue;
        }
        if (ch === '"') {
          keyText = '"';
          keyEscaped = false;
          phase = phase === 'outerKey' ? 'outerString' : 'dataString';
          i += 1;
          continue;
        }
        throw badFile();
      }
      if (phase === 'outerString' || phase === 'dataString') {
        keyText += ch;
        i += 1;
        if (keyEscaped) keyEscaped = false;
        else if (ch === '\\') keyEscaped = true;
        else if (ch === '"') {
          let key;
          try {
            key = JSON.parse(keyText);
          } catch {
            throw badFile();
          }
          if (typeof key !== 'string') throw badFile();
          if (phase === 'outerString') {
            topKey = key;
            phase = 'outerColon';
          } else {
            dataName = key;
            phase = 'dataColon';
          }
          keyText = '';
        }
        continue;
      }
      if (phase === 'outerColon') {
        if (isSpace(ch)) { i += 1; continue; }
        if (ch === ':') {
          skipKind = '';
          skipText = '';
          skipTooBig = false;
          phase = topKey === 'data' ? 'dataObject' : 'skipValue';
          i += 1;
          continue;
        }
        throw badFile();
      }
      if (phase === 'skipValue') {
        if (!skipKind) {
          if (isSpace(ch)) { i += 1; continue; }
          if (ch === '"') {
            skipKind = 'string';
            skipInString = true;
            skipEscaped = false;
            appendSkip(ch);
            i += 1;
            continue;
          }
          if (ch === '{' || ch === '[') {
            skipKind = 'composite';
            skipDepth = 1;
            skipInString = false;
            skipEscaped = false;
            appendSkip(ch);
            i += 1;
            continue;
          }
          skipKind = 'primitive';
        }
        if (skipKind === 'primitive') {
          if (ch === ',' || ch === '}') {
            finishSkip();
            phase = 'outerComma';
            continue; // the delimiter is read again in outerComma
          }
          if (isSpace(ch)) {
            finishSkip();
            phase = 'outerComma';
            i += 1;
            continue;
          }
          appendSkip(ch);
          i += 1;
          continue;
        }
        appendSkip(ch);
        i += 1;
        if (skipInString) {
          if (skipEscaped) skipEscaped = false;
          else if (ch === '\\') skipEscaped = true;
          else if (ch === '"') {
            skipInString = false;
            if (skipKind === 'string') {
              finishSkip();
              phase = 'outerComma';
            }
          }
        } else if (ch === '"') {
          skipInString = true;
        } else if (ch === '{' || ch === '[') {
          skipDepth += 1;
        } else if (ch === '}' || ch === ']') {
          skipDepth -= 1;
          if (skipDepth < 0) throw badFile();
          if (skipDepth === 0) {
            finishSkip();
            phase = 'outerComma';
          }
        }
        continue;
      }
      if (phase === 'outerComma') {
        if (isSpace(ch)) { i += 1; continue; }
        if (ch === ',') { phase = 'outerKey'; i += 1; continue; }
        if (ch === '}') { phase = 'done'; i += 1; continue; }
        throw badFile();
      }
      if (phase === 'dataObject') {
        if (isSpace(ch)) { i += 1; continue; }
        if (ch === '{') {
          seenData = true;
          phase = 'dataKey';
          i += 1;
          continue;
        }
        throw badFile();
      }
      if (phase === 'dataColon') {
        if (isSpace(ch)) { i += 1; continue; }
        if (ch === ':') { phase = 'dataValue'; i += 1; continue; }
        throw badFile();
      }
      if (phase === 'dataValue') {
        if (isSpace(ch)) { i += 1; continue; }
        if (ch === '[') {
          phase = 'inArray';
          arrayParts = [];
          arrayDepth = 1;
          arrayInString = false;
          arrayEscaped = false;
          segmentFrom = i;
          i += 1;
          continue;
        }
        throw badFile();
      }
      if (phase === 'inArray') {
        if (arrayInString) {
          if (arrayEscaped) arrayEscaped = false;
          else if (ch === '\\') arrayEscaped = true;
          else if (ch === '"') arrayInString = false;
          i += 1;
          continue;
        }
        if (ch === '"') { arrayInString = true; i += 1; continue; }
        if (ch === '[' || ch === '{') { arrayDepth += 1; i += 1; continue; }
        if (ch === ']' || ch === '}') {
          arrayDepth -= 1;
          i += 1;
          if (arrayDepth < 0) throw badFile();
          if (arrayDepth === 0) {
            arrayParts.push(input.slice(segmentFrom, i));
            segmentFrom = -1;
            phase = 'dataComma';
            finishArray();
          }
          continue;
        }
        i += 1;
        continue;
      }
      if (phase === 'dataComma') {
        if (isSpace(ch)) { i += 1; continue; }
        if (ch === ',') { phase = 'dataKey'; i += 1; continue; }
        if (ch === '}') { phase = 'outerComma'; i += 1; continue; }
        throw badFile();
      }
      // phase 'done': only white space may follow
      if (isSpace(ch)) { i += 1; continue; }
      throw badFile();
    }
    if (phase === 'inArray' && segmentFrom !== -1) {
      arrayParts.push(input.slice(segmentFrom));
      segmentFrom = -1;
    }
  }

  function end() {
    if (phase !== 'done' || !seenData || !seenEntry) throw badFile();
  }

  return parser;
}

// Numbers and booleans (made-up data uses them) become their text.
function valueText(value, max) {
  if (typeof value === 'string') return value.slice(0, max);
  if (typeof value === 'number' || typeof value === 'boolean') return String(value).slice(0, max);
  return '';
}

function oracleIdOfAtomic(face) {
  const ids = face && face.identifiers;
  if (!isObject(ids)) return '';
  const id = ids.scryfallOracleId;
  return typeof id === 'string' && id.trim() !== '' ? id : '';
}

function germanOf(face) {
  if (!Array.isArray(face.foreignData)) return null;
  const found = face.foreignData.find((entry) => isObject(entry)
    && typeof entry.language === 'string'
    && entry.language.trim().toLowerCase() === 'german');
  if (!found) return null;
  return {
    name: text(found.faceName, MAX_NAME) || text(found.name, MAX_NAME),
    type: text(found.type, MAX_TEXT),
    text: text(found.text, MAX_TEXT),
  };
}

function atomicFaceName(face, index, groupSize) {
  const explicit = text(face.faceName, MAX_NAME);
  if (explicit) return explicit;
  const full = text(face.name, MAX_NAME);
  if (groupSize > 1 && full.includes('//')) {
    const parts = full.split('//').map((part) => part.trim());
    if (parts[index]) return text(parts[index], MAX_NAME);
  }
  return full;
}

function atomicFace(face, index, groupSize) {
  const out = {
    name: atomicFaceName(face, index, groupSize),
    mana: valueText(face.manaCost, MAX_TEXT),
    type: valueText(face.type, MAX_TEXT),
    text: valueText(face.text, MAX_TEXT),
    power: valueText(face.power, MAX_TEXT),
    toughness: valueText(face.toughness, MAX_TEXT),
    loyalty: valueText(face.loyalty, MAX_TEXT),
    defense: valueText(face.defense, MAX_TEXT),
    artist: '',
    image: '',
  };
  const de = germanOf(face);
  if (de) out.de = de;
  return out;
}

function atomicKeywords(entries) {
  const found = [];
  const seen = new Set();
  for (const entry of entries) {
    if (!Array.isArray(entry.keywords)) continue;
    for (const word of entry.keywords) {
      if (typeof word !== 'string' || seen.has(word)) continue;
      seen.add(word);
      found.push(word);
      if (found.length >= MAX_KEYWORDS) return found;
    }
  }
  return found;
}

function atomicCard(keyName, group) {
  const entries = group.entries;
  const faces = entries.map((entry, index) => atomicFace(entry, index, entries.length));
  const name = text(keyName, MAX_NAME)
    || text(entries[0] && entries[0].name, MAX_NAME)
    || (faces[0] ? faces[0].name : '');
  if (name.trim() === '') return null;
  return {
    id: group.id,
    sid: '',
    name,
    layout: valueText(entries[0] && entries[0].layout, MAX_TEXT),
    setType: entries.some((entry) => entry.isFunny === true) ? 'funny' : '',
    keywords: atomicKeywords(entries),
    faces,
  };
}

// One name array of AtomicCards: faces with the same oracle id are the
// faces of one card (in order), another id is another card.
function parseAtomicEntry(keyName, faces) {
  const cards = [];
  const rulings = [];
  if (!Array.isArray(faces)) return { cards, rulings };
  const groups = [];
  const byId = new Map();
  for (const face of faces) {
    if (!isObject(face)) continue;
    const id = oracleIdOfAtomic(face);
    if (!id) continue;
    let group = byId.get(id);
    if (!group) {
      group = { id, entries: [] };
      byId.set(id, group);
      groups.push(group);
    }
    group.entries.push(face);
  }
  const seenRulings = new Set();
  for (const group of groups) {
    const card = atomicCard(keyName, group);
    if (card) cards.push(card);
    for (const entry of group.entries) {
      if (!Array.isArray(entry.rulings)) continue;
      for (const raw of entry.rulings) {
        if (!isObject(raw) || !isValidDate(raw.date)) continue;
        const rulingText = valueText(raw.text, MAX_TEXT);
        if (rulingText.trim() === '') continue;
        const key = `${group.id} ${raw.date} ${rulingText}`;
        if (seenRulings.has(key)) continue;
        seenRulings.add(key);
        rulings.push({ id: group.id, date: raw.date, source: '', text: rulingText });
      }
    }
  }
  return { cards, rulings };
}

function parseAtomicCards(keyName, faces) {
  return parseAtomicEntry(keyName, faces).cards;
}

function mtgjsonRulings(keyName, faces) {
  return parseAtomicEntry(keyName, faces).rulings;
}

module.exports = {
  lineParser,
  parseCard,
  parseRuling,
  mtgjsonParser,
  atomicParser: mtgjsonParser,
  atomicCardsParser: mtgjsonParser,
  makeAtomicParser: mtgjsonParser,
  parseAtomicEntry,
  convertAtomicEntry: parseAtomicEntry,
  convertAtomicCards: parseAtomicEntry,
  parseAtomic: parseAtomicEntry,
  parseMtgjson: parseAtomicEntry,
  parseAtomicCards,
  mtgjsonCards: parseAtomicCards,
  atomicCards: parseAtomicCards,
  mtgjsonRulings,
  atomicRulings: mtgjsonRulings,
};
