// Card search over HTTP: search, one card with its rulings, and the card pictures.
// getStatus is accepted for the caller; these routes need only the store and the pictures.
'use strict';

const path = require('path');
const { makeFinder } = require('./keywords');
const { store: coreStore } = require('../../core/state');
const {
  UUID_RE, SEARCH_MAX, SEARCH_PER_SECOND, SEARCH_WINDOW_MS, SEARCH_IPS_MAX,
  normalizeWord, makeWordSearch, searchWords, publicCard,
} = require('./answers');

// The keyword lists of the pages, required once and then kept.
let cachedWords = null;
function loadWordEntries() {
  if (!cachedWords) {
    cachedWords = [
      ...require('../../../public/extras/keywords-1.js'),
      ...require('../../../public/extras/keywords-2.js'),
      ...require('../../../public/extras/keywords-3.js'),
      ...require('../../../public/extras/keywords-4.js'),
    ];
  }
  return cachedWords;
}

function fail(res, status, error) {
  res.set('Cache-Control', 'no-store');
  res.status(status).json({ error });
}

function register(app, { getStore, getStatus, images, words, getSettings } = {}) {
  // The keyword finder and the word search are built once here, not per request.
  const entries = Array.isArray(words) ? words : loadWordEntries();
  const findWords = makeFinder(entries);
  const searchWordNames = makeWordSearch(entries);

  // Whether common words (create, cast, ...) are shown: from the setting of this moment.
  function commonOn() {
    try {
      if (typeof getSettings === 'function') {
        const current = getSettings();
        return Boolean(current && current.cardCommonWords);
      }
    } catch (e) { /* fall through to the game settings */ }
    return Boolean(coreStore.state && coreStore.state.settings && coreStore.state.settings.cardCommonWords);
  }
  // Per-address counts for the search limit. Old windows are swept away on use,
  // so this map stays small.
  const hits = new Map(); // address -> { start, count }
  let sweptAt = 0;

  function sweep(now) {
    for (const [key, entry] of hits) {
      if (now - entry.start >= SEARCH_WINDOW_MS) hits.delete(key);
    }
    sweptAt = now;
  }

  function searchAllowed(req) {
    const now = Date.now();
    if (now - sweptAt >= SEARCH_WINDOW_MS || hits.size > 1000) sweep(now);
    const key = String(req.ip || (req.socket && req.socket.remoteAddress) || 'unknown');
    let entry = hits.get(key);
    if (!entry || now - entry.start >= SEARCH_WINDOW_MS) {
      if (!entry && hits.size >= SEARCH_IPS_MAX) {
        sweep(now);
        if (hits.size >= SEARCH_IPS_MAX) hits.delete(hits.keys().next().value);
      }
      entry = { start: now, count: 0 };
      hits.set(key, entry);
    }
    entry.count += 1;
    return {
      allowed: entry.count <= SEARCH_PER_SECOND,
      retry: Math.max(1, Math.ceil((entry.start + SEARCH_WINDOW_MS - now) / 1000)),
    };
  }

  // The store of this moment, or null. On an error the answer is already sent (undefined).
  function currentStore(res) {
    let store;
    try {
      store = typeof getStore === 'function' ? getStore() : null;
    } catch {
      fail(res, 500, 'cards.failed');
      return undefined;
    }
    if (!store) {
      fail(res, 404, 'cards.none');
      return null;
    }
    return store;
  }

  // The source of the loaded data, from the store (or the loader status).
  // MTGJSON cards have no pictures and must never ask the internet.
  function storeSource(store) {
    try {
      if (store && typeof store.info === 'function') {
        const info = store.info();
        if (info && typeof info.source === 'string') return info.source;
      }
    } catch { /* fall through to the status */ }
    try {
      if (typeof getStatus === 'function') {
        const status = getStatus();
        if (status && typeof status.source === 'string') return status.source;
      }
    } catch { /* no source known */ }
    return '';
  }

  app.get('/api/cards/search', async (req, res) => {
    const limit = searchAllowed(req);
    if (!limit.allowed) {
      res.set('Retry-After', String(limit.retry));
      return fail(res, 429, 'cards.tooFast');
    }
    const q = req.query ? req.query.q : undefined;
    if (typeof q !== 'string') return fail(res, 400, 'cards.badQuery');
    const store = currentStore(res);
    if (!store) return;
    try {
      if (typeof store.search !== 'function') throw new Error('search missing');
      const cards = await store.search(q, { limit: SEARCH_MAX });
      if (!Array.isArray(cards)) throw new Error('search result is no list');
      res.set('Cache-Control', 'no-store');
      res.status(200).json({ cards: cards.slice(0, SEARCH_MAX), words: searchWordNames(q, { common: commonOn() }) });
    } catch {
      fail(res, 500, 'cards.failed');
    }
  });

  app.get('/api/cards/card/:id', async (req, res) => {
    const id = req.params.id || '';
    if (!UUID_RE.test(id)) return fail(res, 404, 'cards.notFound');
    const store = currentStore(res);
    if (!store) return;
    try {
      if (typeof store.card !== 'function') throw new Error('card missing');
      const card = await store.card(id);
      if (!card) return fail(res, 404, 'cards.notFound');
      if (typeof card !== 'object' || Array.isArray(card)) throw new Error('card is no object');
      const rulings = typeof store.rulings === 'function' ? await store.rulings(id) : [];
      const words = findWords(card, { common: commonOn() });
      res.set('Cache-Control', 'no-store');
      res.status(200).json({ card: publicCard(card), rulings: Array.isArray(rulings) ? rulings : [], source: storeSource(store), words: Array.isArray(words) ? words : [] });
    } catch {
      fail(res, 500, 'cards.failed');
    }
  });

  app.get('/api/cards/image/:id/:face', async (req, res) => {
    const id = req.params.id || '';
    const face = req.params.face || '';
    if (!UUID_RE.test(id) || (face !== '0' && face !== '1')) return fail(res, 404, 'cards.notFound');
    const store = currentStore(res);
    if (!store) return;
    let card;
    try {
      if (typeof store.card !== 'function') throw new Error('card missing');
      card = await store.card(id);
    } catch {
      return fail(res, 500, 'cards.failed');
    }
    if (!card || typeof card !== 'object' || Array.isArray(card)) return fail(res, 404, 'cards.notFound');
    if (storeSource(store) === 'mtgjson') return fail(res, 404, 'cards.notFound');
    const faces = Array.isArray(card.faces) ? card.faces : [];
    const picked = faces[Number(face)];
    const url = picked && typeof picked === 'object' ? picked.image : null;
    if (typeof url !== 'string' || !url) return fail(res, 404, 'cards.notFound');

    let file;
    try {
      if (!images || typeof images.get !== 'function') throw new Error('images missing');
      file = await images.get(url, `${id}-${face}`);
    } catch {
      return fail(res, 502, 'cards.failed');
    }
    if (typeof file !== 'string' || !file) return fail(res, 502, 'cards.failed');

    res.set({
      'Content-Type': 'image/jpeg',
      'Cache-Control': 'private, max-age=604800',
      'X-Content-Type-Options': 'nosniff',
    });
    res.sendFile(path.resolve(file), (err) => {
      if (err && !res.headersSent) fail(res, 502, 'cards.failed');
    });
  });

  // A parameter that is not even readable text is no card address either.
  app.use('/api/cards', (err, _req, res, next) => {
    if (res.headersSent) return next(err);
    return fail(res, 404, 'cards.notFound');
  });
}

module.exports = { register, loadWordEntries, makeWordSearch, searchWords, normalizeWord };
