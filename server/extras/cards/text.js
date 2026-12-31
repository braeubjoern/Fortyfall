// Pure text helpers and the search ranking, shared by the SQLite store
// and the phone store. No Node APIs here, so a phone app can use this
// file too.
'use strict';

const FACE_FIELDS = [
  'name', 'mana', 'type', 'text', 'power',
  'toughness', 'loyalty', 'defense', 'artist', 'image',
];

function textValue(value) {
  return value == null ? '' : String(value);
}

function fieldValue(value) {
  return value == null ? '' : value;
}

// Lowercase, no accents, apostrophes removed, other marks become spaces.
// So "Lim-Dûl" and "lim-dul" both become "lim dul" and
// "Urza's" and "urzas" and "urza’s" all become "urzas".
function normalizeText(value) {
  let text = textValue(value);
  text = text.replace(/[’‘ʼ'′`´]/g, '');
  text = text.normalize('NFD').replace(/\p{M}/gu, '');
  text = text.toLowerCase();
  text = text
    .replace(/æ/g, 'ae')
    .replace(/œ/g, 'oe')
    .replace(/ø/g, 'o')
    .replace(/đ/g, 'd')
    .replace(/ð/g, 'd')
    .replace(/þ/g, 'th')
    .replace(/ł/g, 'l')
    .replace(/ß/g, 'ss');
  return text.replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/\s+/g, ' ');
}

// MTGJSON German texts carry raw marks on a line of their own
// ("//Level_2//"). Such a line disappears completely; "//" inside a line
// ("Fire // Ice") stays. The other lines keep their exact line endings.
const DE_MARK_RE = /^\/\/[\p{L}\p{N}_-]+\/\/$/u;

function cleanDeText(value) {
  const text = textValue(value);
  if (!text.includes('//')) return text;
  const parts = text.split(/(\r\n|\r|\n)/);
  let out = '';
  for (let i = 0; i < parts.length; i += 2) {
    const sep = parts[i + 1] || '';
    if (DE_MARK_RE.test(parts[i])) {
      if (!sep) out = out.replace(/(\r\n|\r|\n)$/, '');
      continue;
    }
    out += parts[i] + sep;
  }
  return out;
}

function cleanedDe(de) {
  if (!de || typeof de !== 'object' || Array.isArray(de) || typeof de.text !== 'string') return de;
  const text = cleanDeText(de.text);
  return text === de.text ? de : { ...de, text };
}

// A card read from a store written before the marks were dropped: the same
// cleaning, on the card itself and on its faces, nothing else touched.
function cleanCardDe(card) {
  if (!card || typeof card !== 'object') return card;
  let out = card;
  const de = cleanedDe(card.de);
  if (de !== card.de) out = { ...out, de };
  if (Array.isArray(card.faces)) {
    let faces = null;
    card.faces.forEach((face, index) => {
      if (!face || typeof face !== 'object') return;
      const faceDe = cleanedDe(face.de);
      if (faceDe === face.de) return;
      if (!faces) faces = [...card.faces];
      faces[index] = { ...face, de: faceDe };
    });
    if (faces) out = { ...out, faces };
  }
  return out;
}

function normalizeDe(de) {
  if (!de || typeof de !== 'object' || Array.isArray(de)) return null;
  return {
    name: textValue(de.name),
    type: textValue(de.type),
    text: cleanDeText(de.text),
  };
}

function normalizeFace(face) {
  const src = face && typeof face === 'object' && !Array.isArray(face) ? face : {};
  const out = {};
  for (const field of FACE_FIELDS) {
    out[field] = fieldValue(src[field]);
  }
  const de = normalizeDe(src.de);
  if (de) out.de = de;
  return out;
}

function normalizeCard(card) {
  const src = card && typeof card === 'object' ? card : {};
  return {
    id: textValue(src.id),
    sid: textValue(src.sid),
    name: textValue(src.name),
    layout: textValue(src.layout),
    setType: textValue(src.setType),
    keywords: Array.isArray(src.keywords) ? src.keywords.map(textValue) : [],
    faces: Array.isArray(src.faces) ? src.faces.map(normalizeFace) : [],
  };
}

function normalizeRuling(ruling) {
  const src = ruling && typeof ruling === 'object' ? ruling : {};
  return {
    id: textValue(src.id),
    date: textValue(src.date),
    source: textValue(src.source),
    text: textValue(src.text),
  };
}

// The German name of a card: the faces' German names joined like the
// English card name ("Fire // Ice" -> "Feuer // Eis").
function germanNameOf(card) {
  const names = (Array.isArray(card.faces) ? card.faces : [])
    .map((face) => (face && face.de && typeof face.de.name === 'string' ? face.de.name : ''));
  return names.filter((name) => name !== '').join(' // ');
}

// "Glueck" (typed without umlauts) must find "Glück" (normalized to
// "gluck"), so the digraphs are folded the same way as a second variant.
function collapseDigraphs(norm) {
  return norm.replace(/ue/g, 'u').replace(/oe/g, 'o').replace(/ae/g, 'a');
}

// Ranking of a name match: 1 exact, 2 prefix, 3 every word starts a name
// word, 0 no name match. The same numbers are used for German names.
function nameGroup(nameNorm, queryNorm, queryWords) {
  if (!nameNorm) return 0;
  if (nameNorm === queryNorm) return 1;
  if (nameNorm.startsWith(queryNorm)) return 2;
  const words = nameNorm.split(' ');
  if (queryWords.every((word) => words.some((nameWord) => nameWord.startsWith(word)))) return 3;
  return 0;
}

function clampLimit(limit) {
  const n = Number(limit);
  if (Number.isNaN(n)) return 20;
  return Math.max(1, Math.min(50, Math.floor(n)));
}

function compareText(a, b) {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

// The ranking of search(): scoring, sorting and the shape of the
// result. `entries` are the candidates, each
// { id, name, nameNorm, deName, deNameNorm, type, fromText }.
// `query` is { qNorm, words, collapsed, collapsedWords } and `limit`
// is the raw limit (clamped here, default 20).
function rankSearch(entries, query, limit) {
  const qNorm = query && typeof query.qNorm === 'string' ? query.qNorm : '';
  const words = query && Array.isArray(query.words) ? query.words : [];
  const collapsed = query && typeof query.collapsed === 'string' ? query.collapsed : qNorm;
  const collapsedWords = query && Array.isArray(query.collapsedWords)
    ? query.collapsedWords
    : (collapsed ? collapsed.split(' ') : []);
  const max = clampLimit(limit);
  const scored = [];
  for (const entry of entries || []) {
    const enGroup = nameGroup(entry.nameNorm || '', qNorm, words);
    let deGroup = 0;
    if (entry.deNameNorm) {
      const plain = nameGroup(entry.deNameNorm, qNorm, words);
      const folded = collapsed !== qNorm
        ? nameGroup(entry.deNameNorm, collapsed, collapsedWords)
        : 0;
      deGroup = plain && folded ? Math.min(plain, folded) : plain || folded;
    }
    let group = 0;
    if (enGroup || deGroup) {
      group = enGroup && deGroup ? Math.min(enGroup, deGroup) : enGroup || deGroup;
    } else if (entry.fromText) {
      group = 4;
    }
    if (!group) continue;
    // A hit found by its German name (better than by the English one)
    // says so in the result list.
    const byGerman = deGroup > 0 && (!enGroup || deGroup < enGroup);
    scored.push({
      ...entry,
      group,
      byGerman,
      sortName: byGerman ? entry.deNameNorm || '' : entry.nameNorm || '',
    });
  }

  scored.sort((a, b) => (
    a.group - b.group
    || compareText(a.sortName || '', b.sortName || '')
    || compareText(a.nameNorm || '', b.nameNorm || '')
    || compareText(textValue(a.name), textValue(b.name))
    || compareText(textValue(a.id), textValue(b.id))
  ));

  return scored.slice(0, max).map((entry) => {
    const out = {
      id: entry.id,
      name: entry.name,
      type: entry.type,
    };
    if (entry.byGerman && entry.deName) out.de = entry.deName;
    return out;
  });
}

module.exports = {
  FACE_FIELDS,
  textValue,
  fieldValue,
  normalizeText,
  cleanDeText,
  cleanCardDe,
  normalizeDe,
  normalizeFace,
  normalizeCard,
  normalizeRuling,
  germanNameOf,
  collapseDigraphs,
  nameGroup,
  clampLimit,
  compareText,
  rankSearch,
};
