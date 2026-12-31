// The pure parts of the card answers, shared by the HTTP routes and the
// phone host (whose sockets answer instead of HTTP). No Node.js here, so
// the phone app can bundle this file.
'use strict';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SEARCH_MAX = 20;
const SEARCH_PER_SECOND = 20;
const SEARCH_WINDOW_MS = 1000;
const SEARCH_IPS_MAX = 10000;
const WORDS_MAX = 10;

function isUuid(value) {
  return typeof value === 'string' && UUID_RE.test(value);
}

// Lowercase, no accents, apostrophes removed, other marks become spaces. The same
// folding as in the store, so "Glück" and "gluck" both become "gluck".
function normalizeWord(value) {
  let text = value == null ? '' : String(value);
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

// "Glueck" (typed without umlauts) must find "Glück" (normalized to "gluck"), so the
// digraphs are folded the same way as a second variant.
function collapseDigraphs(norm) {
  return norm.replace(/ue/g, 'u').replace(/oe/g, 'o').replace(/ae/g, 'a');
}

// Ranking of a name match: 1 exact, 2 prefix, 3 every word starts a name word,
// 4 the query stands in the name, 0 no match.
function wordGroup(nameNorm, queryNorm, queryWords) {
  if (!nameNorm || !queryNorm) return 0;
  if (nameNorm === queryNorm) return 1;
  if (nameNorm.startsWith(queryNorm)) return 2;
  const words = nameNorm.split(' ');
  if (queryWords.every((word) => words.some((nameWord) => nameWord.startsWith(word)))) return 3;
  if (nameNorm.includes(queryNorm)) return 4;
  return 0;
}

// A word search over the names in English and German (with their forms), built once.
// Prefix hits come first. Common words are found only with common: true.
function makeWordSearch(entries) {
  const prepared = [];
  for (const entry of Array.isArray(entries) ? entries : []) {
    if (!entry || typeof entry.id !== 'string' || entry.id === '' || typeof entry.name !== 'string' || entry.name === '') continue;
    const spellings = [entry.name];
    if (typeof entry.de === 'string' && entry.de !== '') spellings.push(entry.de);
    if (Array.isArray(entry.forms)) for (const form of entry.forms) if (typeof form === 'string' && form !== '') spellings.push(form);
    if (Array.isArray(entry.deForms)) for (const form of entry.deForms) if (typeof form === 'string' && form !== '') spellings.push(form);
    const names = spellings
      .map((spelling) => {
        const norm = normalizeWord(spelling);
        return { norm, folded: collapseDigraphs(norm) };
      })
      .filter((spelling) => spelling.norm !== '');
    if (names.length > 0) prepared.push({ id: entry.id, common: Boolean(entry.common), names, sortName: normalizeWord(entry.name) });
  }

  return function searchWords(query, options = {}) {
    const common = options === true || Boolean(options && options.common);
    const qNorm = normalizeWord(query);
    if (!qNorm) return [];
    const qWords = qNorm.split(' ');
    const qFolded = collapseDigraphs(qNorm);
    const results = [];
    for (const entry of prepared) {
      if (entry.common && !common) continue;
      let best = 0;
      for (const spelling of entry.names) {
        const groups = [
          wordGroup(spelling.norm, qNorm, qWords),
          wordGroup(spelling.folded, qFolded, qFolded ? qFolded.split(' ') : []),
        ];
        for (const group of groups) {
          if (group && (!best || group < best)) best = group;
        }
        if (best === 1) break;
      }
      if (best) results.push({ id: entry.id, group: best, sortName: entry.sortName });
    }
    results.sort((a, b) => (
      a.group - b.group
      || (a.sortName < b.sortName ? -1 : a.sortName > b.sortName ? 1 : 0)
      || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
    ));
    return results.slice(0, WORDS_MAX).map((entry) => entry.id);
  };
}

function searchWords(entries, query, options) {
  return makeWordSearch(entries)(query, options);
}

// The card as the outside sees it: a face carries image: true/false, never the picture address.
function publicCard(card) {
  const faces = Array.isArray(card.faces) ? card.faces : [];
  return {
    ...card,
    faces: faces.map((face) => {
      const copy = face && typeof face === 'object' ? { ...face } : {};
      copy.image = face && typeof face.image === 'string' ? face.image.length > 0 : Boolean(face && face.image);
      return copy;
    }),
  };
}

module.exports = {
  UUID_RE,
  isUuid,
  SEARCH_MAX,
  SEARCH_PER_SECOND,
  SEARCH_WINDOW_MS,
  SEARCH_IPS_MAX,
  WORDS_MAX,
  normalizeWord,
  collapseDigraphs,
  wordGroup,
  makeWordSearch,
  searchWords,
  publicCard,
};
