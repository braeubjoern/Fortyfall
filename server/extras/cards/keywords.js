'use strict';

// Find keyword ids in a card. No Node APIs here, so a phone
// app can use this file later too.

const WORD_CHAR = /[\p{L}\p{N}_]/u;

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function isText(value) {
  return typeof value === 'string' && value !== '';
}

// Drop text in parentheses (reminder text). Nested pairs count.
function stripReminder(text) {
  let out = '';
  let depth = 0;
  for (const ch of text) {
    if (ch === '(') {
      if (depth === 0) out += ' ';
      depth += 1;
    } else if (ch === ')') {
      if (depth > 0) depth -= 1;
    } else if (depth === 0) {
      out += ch;
    }
  }
  return out;
}

// Full face names, plus the part before the first comma
// for names like "Ajani, Planeswalker". Longest first.
function nameVariants(names) {
  const found = new Set();
  for (const name of names) {
    if (!isText(name)) continue;
    found.add(name);
    const comma = name.indexOf(',');
    if (comma > 0) {
      const short = name.slice(0, comma).trim();
      if (short !== '') found.add(short);
    }
  }
  return [...found].sort((a, b) => b.length - a.length);
}

function makeFinder(entries) {
  const byName = new Map();
  const parts = [];
  const list = Array.isArray(entries) ? entries : [];

  for (const entry of list) {
    if (!entry || typeof entry !== 'object') continue;
    if (!isText(entry.id) || !isText(entry.name)) continue;
    const common = Boolean(entry.common);
    const key = entry.name.toLowerCase();
    if (!byName.has(key)) byName.set(key, { id: entry.id, common });
    const spellings = [entry.name];
    if (Array.isArray(entry.forms)) {
      for (const form of entry.forms) {
        if (isText(form)) spellings.push(form);
      }
    }
    for (const spelling of spellings) {
      parts.push({ text: spelling, id: entry.id, common });
    }
  }

  // Longest first, so the longest name wins at a place.
  // Stable sort keeps entry order for equal lengths.
  parts.sort((a, b) => b.text.length - a.text.length);

  // One spelling can only map to one entry: the first in
  // the sorted list wins.
  const bySpelling = new Map();
  for (const part of parts) {
    const key = part.text.toLowerCase();
    if (!bySpelling.has(key)) bySpelling.set(key, part);
  }

  // One combined pattern for all spellings. A match must
  // not touch a letter or number on either side, so it is
  // a whole word. Common spellings stay in the pattern so
  // a longer common word still blocks a shorter one.
  let pattern = null;
  if (parts.length > 0) {
    const body = parts.map((part) => escapeRegExp(part.text)).join('|');
    pattern = new RegExp(
      `(?<![\\p{L}\\p{N}_])(?:${body})(?![\\p{L}\\p{N}_])`,
      'giu',
    );
  }

  // Drop one name, whole word only. A space keeps the
  // words on both sides apart. A plain scan is used here
  // so no pattern has to be built for every card.
  function removeOne(text, name) {
    const lower = text.toLowerCase();
    const needle = name.toLowerCase();
    let out = '';
    let keepFrom = 0;
    let search = 0;
    let at = lower.indexOf(needle, search);
    while (at !== -1) {
      const before = at > 0 && WORD_CHAR.test(text[at - 1]);
      const afterIndex = at + needle.length;
      const after = afterIndex < text.length && WORD_CHAR.test(text[afterIndex]);
      if (!before && !after) {
        out += text.slice(keepFrom, at) + ' ';
        keepFrom = afterIndex;
        search = afterIndex;
      } else {
        search = at + 1;
      }
      at = lower.indexOf(needle, search);
    }
    return out + text.slice(keepFrom);
  }

  function removeNames(text, variants) {
    for (const name of variants) text = removeOne(text, name);
    return text;
  }

  function find(card, options = {}) {
    if (!card || typeof card !== 'object') return [];
    const common = Boolean(options && options.common);
    const faces = Array.isArray(card.faces) ? card.faces : [];
    const names = [];
    for (const face of faces) {
      if (face && isText(face.name)) names.push(face.name);
    }
    if (names.length === 0 && isText(card.name)) names.push(card.name);
    const variants = nameVariants(names);
    const out = [];
    const seen = new Set();

    function add(id) {
      if (!seen.has(id)) {
        seen.add(id);
        out.push(id);
      }
    }

    if (pattern) {
      for (const face of faces) {
        if (!face || !isText(face.text)) continue;
        const clean = removeNames(stripReminder(face.text), variants);
        pattern.lastIndex = 0;
        let match;
        while ((match = pattern.exec(clean)) !== null) {
          const part = bySpelling.get(match[0].toLowerCase());
          if (part && (!part.common || common)) add(part.id);
        }
      }
    }

    // Only in card.keywords, in their order there.
    // Compare by name, without regard to case.
    if (Array.isArray(card.keywords)) {
      for (const word of card.keywords) {
        if (!isText(word)) continue;
        const entry = byName.get(word.toLowerCase());
        if (entry && (!entry.common || common)) add(entry.id);
      }
    }
    return out;
  }

  return find;
}

module.exports = { makeFinder };
