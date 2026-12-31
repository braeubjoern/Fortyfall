// Small stand-ins for parse.js and store.js, for the card loader tests only.
// The tests write a tiny parse.js and store.js that re-export these, in a
// folder passed to makeLoader as `parts`.
'use strict';

const fs = require('fs');

function badFile() {
  return new Error('cards.badFile');
}

// Reads JSON lines, one object per line, and still the old array form with
// one object per line, in any chunking. Mirrors the real parse.js rules.
function lineParser(onItem) {
  let buffer = '';
  let seen = false;
  let closed = false;
  let isArray = false;

  function handle(line) {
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
    let obj;
    try {
      obj = JSON.parse(s);
    } catch (e) {
      throw badFile();
    }
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) throw badFile();
    seen = true;
    onItem(obj);
  }

  return {
    push(text) {
      buffer += text;
      let index;
      while ((index = buffer.indexOf('\n')) !== -1) {
        handle(buffer.slice(0, index));
        buffer = buffer.slice(index + 1);
      }
    },
    end() {
      if (buffer !== '') handle(buffer);
      buffer = '';
      if (!seen || (isArray && !closed)) throw badFile();
    },
  };
}

function text(value) {
  return typeof value === 'string' ? value : '';
}

function faceOf(obj, face) {
  const images = face && face.image_uris && typeof face.image_uris === 'object' ? face.image_uris : {};
  return {
    name: text(face && face.name) || text(obj && obj.name),
    mana: text(face && face.mana_cost),
    type: text(face && face.type_line),
    text: text(face && face.oracle_text),
    power: face && face.power != null ? String(face.power) : '',
    toughness: face && face.toughness != null ? String(face.toughness) : '',
    loyalty: face && face.loyalty != null ? String(face.loyalty) : '',
    defense: face && face.defense != null ? String(face.defense) : '',
    artist: text(face && face.artist),
    image: text(images.normal),
  };
}

function parseCard(obj) {
  if (!obj || typeof obj !== 'object') return null;
  const id = text(obj.oracle_id);
  const name = text(obj.name);
  if (!id || !name) return null;
  const faces = Array.isArray(obj.card_faces) && obj.card_faces.length
    ? obj.card_faces.map((face) => faceOf(obj, face))
    : [faceOf(obj, obj)];
  return {
    id,
    sid: text(obj.id),
    name,
    layout: text(obj.layout),
    setType: text(obj.set_type),
    keywords: Array.isArray(obj.keywords) ? obj.keywords.filter((word) => typeof word === 'string') : [],
    faces,
  };
}

function parseRuling(obj) {
  if (!obj || typeof obj !== 'object') return null;
  const id = text(obj.oracle_id);
  const rulingText = text(obj.comment) || text(obj.oracle_text) || text(obj.text);
  if (!id || !rulingText) return null;
  const date = text(obj.published_at) || text(obj.date);
  if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  return { id, date, source: text(obj.source), text: rulingText };
}

// The stand-in store is one JSON file: { cards, rulings, updated }.
function createWriter(file) {
  const cards = [];
  const rulings = [];
  return {
    addCard(card) {
      cards.push(card);
    },
    addRuling(ruling) {
      rulings.push(ruling);
    },
    finish({ updated } = {}) {
      fs.writeFileSync(file, JSON.stringify({ cards, rulings, updated: text(updated) }));
    },
    abort() {
      try {
        fs.rmSync(file, { force: true });
      } catch (e) { /* already gone */ }
    },
  };
}

function openStore(file) {
  let data;
  try {
    data = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    return null;
  }
  if (!data || !Array.isArray(data.cards) || !Array.isArray(data.rulings)) return null;
  let closed = false;
  return {
    cards: data.cards,
    rulings: data.rulings,
    info() {
      return { cards: data.cards.length, rulings: data.rulings.length, updated: text(data.updated) };
    },
    close() {
      closed = true;
    },
    isClosed: () => closed,
  };
}

function swapIn(tmpFile, file) {
  fs.renameSync(tmpFile, file);
}

const parseModule = { lineParser, parseCard, parseRuling };
const storeModule = { createWriter, openStore, swapIn };

module.exports = { lineParser, parseCard, parseRuling, createWriter, openStore, swapIn, parseModule, storeModule };
