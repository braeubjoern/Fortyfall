// Phone card store, reading the IndexedDB database the worker wrote.
// openStore() is async: it reads the pointer database for the current
// database name, then reads info and planes into memory at open.
// info() and planes() answer at once from that memory; search, card and
// rulings return promises. The search index is read into memory on the
// first search and dropped after 5 minutes without one.
'use strict';

const {
  textValue, normalizeText, cleanCardDe, collapseDigraphs, rankSearch,
} = require('../../../server/extras/cards/text.js');
const {
  openDb, request, deleteDatabase, readPointer, deletePointer, POINTER_DB, DB_PREFIX,
} = require('./db.js');

const VERSION = 2;
const SEARCH_CACHE_MS = 5 * 60 * 1000;

function parseCount(value) {
  const n = Number.parseInt(textValue(value), 10);
  return Number.isFinite(n) ? n : 0;
}

function pickIdb() {
  if (typeof indexedDB !== 'undefined') return indexedDB;
  if (typeof globalThis !== 'undefined' && globalThis.indexedDB) return globalThis.indexedDB;
  return null;
}

async function openStore() {
  const idb = pickIdb();
  if (!idb) return null;
  let db = null;
  try {
    const current = (await readPointer(idb)).get('current');
    if (!current || typeof current.name !== 'string' || !current.name) return null;

    db = await openDb(idb, current.name);
    const names = db.objectStoreNames;
    if (!names.contains('cards') || !names.contains('index')
      || !names.contains('rulings') || !names.contains('meta')) {
      db.close();
      db = null;
      return null;
    }

    let metaRows;
    {
      const tx = db.transaction('meta', 'readonly');
      metaRows = await request(tx.objectStore('meta').getAll());
    }
    const meta = new Map();
    for (const row of metaRows || []) {
      if (row && typeof row.k === 'string') meta.set(row.k, row.v);
    }
    if (meta.get('version') !== String(VERSION)) {
      db.close();
      db = null;
      return null;
    }

    let cardCount = meta.has('cards') ? parseCount(meta.get('cards')) : null;
    let rulingCount = meta.has('rulings') ? parseCount(meta.get('rulings')) : null;
    let allCards = [];
    {
      const tx = db.transaction('cards', 'readonly');
      allCards = await request(tx.objectStore('cards').getAll());
    }
    if (cardCount === null) cardCount = (allCards || []).length;
    if (rulingCount === null) {
      const tx = db.transaction('rulings', 'readonly');
      rulingCount = (await request(tx.objectStore('rulings').getAllKeys())).length;
    }

    const infoData = {
      cards: cardCount,
      rulings: rulingCount,
      updated: textValue(meta.get('updated')),
      source: textValue(meta.get('source')),
    };

    // Planes are read once, at open, so planes() answers at once.
    const planeRows = [];
    for (const card of allCards || []) {
      if (!card || typeof card !== 'object') continue;
      if (card.layout !== 'planar' || card.setType === 'funny') continue;
      const faces = Array.isArray(card.faces) ? card.faces : [];
      planeRows.push({
        id: textValue(card.id),
        name: textValue(card.name),
        type: faces[0] ? textValue(faces[0].type) : '',
      });
    }
    planeRows.sort((a, b) => (
      a.name < b.name ? -1 : a.name > b.name ? 1
        : a.id < b.id ? -1 : a.id > b.id ? 1 : 0
    ));

    let closed = false;
    let indexCache = null;
    let indexPromise = null;
    let cacheTimer = null;

    function dropCache() {
      indexCache = null;
      indexPromise = null;
      if (cacheTimer) {
        clearTimeout(cacheTimer);
        cacheTimer = null;
      }
    }

    function touchCacheTimer() {
      if (cacheTimer) clearTimeout(cacheTimer);
      cacheTimer = setTimeout(() => {
        cacheTimer = null;
        indexCache = null;
        indexPromise = null;
      }, SEARCH_CACHE_MS);
      if (cacheTimer && typeof cacheTimer.unref === 'function') cacheTimer.unref();
    }

    async function loadIndex() {
      if (indexCache) return indexCache;
      if (indexPromise) return indexPromise;
      indexPromise = (async () => {
        const tx = db.transaction('index', 'readonly');
        const rows = await request(tx.objectStore('index').getAll());
        indexCache = Array.isArray(rows) ? rows : [];
        return indexCache;
      })();
      try {
        return await indexPromise;
      } catch (e) {
        indexPromise = null;
        throw e;
      }
    }

    function info() {
      return { ...infoData };
    }

    function planes() {
      if (closed) return [];
      return planeRows.map((row) => ({ ...row }));
    }

    async function card(id) {
      if (closed || id == null) return null;
      try {
        const tx = db.transaction('cards', 'readonly');
        const row = await request(tx.objectStore('cards').get(String(id)));
        return row === undefined ? null : cleanCardDe(row);
      } catch {
        return null;
      }
    }

    async function rulings(id) {
      if (closed || id == null) return [];
      try {
        const tx = db.transaction('rulings', 'readonly');
        const store = tx.objectStore('rulings');
        const keys = await request(store.getAllKeys());
        const rows = await request(store.getAll());
        const wanted = String(id);
        const out = [];
        for (let i = 0; i < (rows || []).length; i += 1) {
          const row = rows[i];
          if (row && String(row.id) === wanted) {
            out.push({
              row: {
                id: textValue(row.id),
                date: textValue(row.date),
                source: textValue(row.source),
                text: textValue(row.text),
              },
              key: keys && keys[i] !== undefined ? String(keys[i]) : '',
              order: i,
            });
          }
        }
        out.sort((a, b) => (
          a.row.date < b.row.date ? -1 : a.row.date > b.row.date ? 1
            : a.key < b.key ? -1 : a.key > b.key ? 1 : a.order - b.order
        ));
        return out.map((item) => item.row);
      } catch {
        return [];
      }
    }

    async function search(text, options = {}) {
      if (closed) return [];
      const trimmed = textValue(text).trim();
      if (trimmed.length < 2) return [];
      const qNorm = normalizeText(trimmed.slice(0, 100));
      if (!qNorm) return [];
      const words = qNorm.split(' ');
      const uniqueWords = [...new Set(words)];
      const limit = options && options.limit !== undefined ? options.limit : 20;
      const collapsed = collapseDigraphs(qNorm);
      const collapsedWords = collapsed ? collapsed.split(' ') : [];
      const deQueries = [...new Set([qNorm, collapsed].filter(Boolean))];

      let index;
      try {
        index = await loadIndex();
      } catch {
        return [];
      }
      touchCacheTimer();

      // Pre-check with plain includes: a word is a prefix of some token
      // exactly when ' ' + word occurs in ' ' + text (tokens are single
      // spaces apart after normalizeText). This never splits the text,
      // and only candidates reach rankSearch.
      const entries = [];
      for (const entry of index || []) {
        if (!entry || typeof entry !== 'object') continue;
        const nameNorm = textValue(entry.nameNorm);
        const deNameNorm = textValue(entry.deNameNorm);
        const textNorm = textValue(entry.textNorm);
        const nameHit = !!nameNorm && uniqueWords.every(
          (w) => (' ' + nameNorm).includes(' ' + w),
        );
        let deHit = false;
        if (deNameNorm) {
          for (const query of deQueries) {
            if ([...new Set(query.split(' '))].every(
              (w) => (' ' + deNameNorm).includes(' ' + w),
            )) {
              deHit = true;
              break;
            }
          }
        }
        const textHit = !!textNorm && uniqueWords.every(
          (w) => (' ' + textNorm).includes(' ' + w),
        );
        if (!nameHit && !deHit && !textHit) continue;
        entries.push({
          id: entry.id,
          name: entry.name,
          nameNorm,
          deName: entry.deName || '',
          deNameNorm,
          type: entry.type,
          fromText: textHit,
        });
      }
      return rankSearch(entries, { qNorm, words, collapsed, collapsedWords }, limit);
    }

    function close() {
      if (closed) return;
      closed = true;
      dropCache();
      try { db.close(); } catch { /* ignore */ }
      db = null;
    }

    return { info, search, card, rulings, planes, close };
  } catch {
    try { if (db) db.close(); } catch { /* ignore */ }
    return null;
  }
}

async function removeStore() {
  const idb = pickIdb();
  if (!idb) return false;
  try {
    const pointer = await readPointer(idb);
    let removed = false;
    for (const key of ['current', 'pending']) {
      const record = pointer.get(key);
      if (record && typeof record.name === 'string' && record.name) {
        await deleteDatabase(idb, record.name);
        removed = true;
      }
      await deletePointer(idb, key);
    }
    return removed;
  } catch {
    return false;
  }
}

openStore.remove = removeStore;

module.exports = {
  VERSION, POINTER_DB, DB_PREFIX, SEARCH_CACHE_MS,
  openStore, removeStore,
};
