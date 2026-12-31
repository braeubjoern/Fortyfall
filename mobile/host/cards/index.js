// The card search extra of the phone host: the same events as on the server,
// and the reads of the server's HTTP routes as socket events with an answer,
// because the phone has no such routes. Loader, store and worker are the
// phone ones; cast, planes and the console events are the server's, shared.
'use strict';

const host = require('../../../server/core/host');
const { store: coreStore } = require('../../../server/core/state');
const { formatById } = require('../../../server/core/gamemodes');
const { makeLoader, SOURCE_IDS } = require('./loader');
const { openStore: phoneOpenStore } = require('./store');
const { makeCast } = require('../../../server/extras/cards/cast');
const { planesOf } = require('../../../server/extras/cards/planes');
const { makeFinder } = require('../../../server/extras/cards/keywords');
const events = require('../../../server/extras/cards/events');
const {
  UUID_RE, SEARCH_MAX, SEARCH_PER_SECOND, SEARCH_WINDOW_MS, publicCard, makeWordSearch,
} = require('../../../server/extras/cards/answers');
const { makeFetchImage } = require('./images');
const { readPointer, deleteDatabase, deletePointer } = require('./db');

// The keyword lists of the pages, loaded only when the caller gives none.
let cachedWords = null;
function loadDefaultWords() {
  if (!cachedWords) {
    try {
      cachedWords = [
        ...require('../../../public/extras/keywords-1.js'),
        ...require('../../../public/extras/keywords-2.js'),
        ...require('../../../public/extras/keywords-3.js'),
        ...require('../../../public/extras/keywords-4.js'),
      ];
    } catch {
      cachedWords = [];
    }
  }
  return cachedWords;
}

const BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
function toBase64(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    out += BASE64[a >> 2];
    out += BASE64[((a & 3) << 4) | (b >> 4)];
    out += i + 1 < bytes.length ? BASE64[((b & 15) << 2) | (c >> 6)] : '=';
    out += i + 2 < bytes.length ? BASE64[c & 63] : '=';
  }
  return out;
}

function makeCards({
  io,
  broadcast = () => {},
  makeWorker,
  openStore = phoneOpenStore,
  fetchImage = makeFetchImage(),
  words,
  source,
  mtgjsonSource,
  hosts,
  maxCompressedBytes,
  maxUnpackedBytes,
  maxListBytes,
} = {}) {
  const wordsEntries = words === undefined ? loadDefaultWords() : words;
  const findWords = makeFinder(wordsEntries);
  const searchWordNames = makeWordSearch(wordsEntries);

  // An unfinished download (cancelled, or the app was closed while it ran)
  // leaves only its new database and the pending pointer. Delete both when
  // the host starts and after a cancel, never the database in use.
  let cleanupChain = Promise.resolve();
  function clearPendingDownload() {
    const idb = typeof indexedDB !== 'undefined' ? indexedDB : null;
    if (!idb) return Promise.resolve(false);
    return (async () => {
      const pointer = await readPointer(idb);
      const pending = pointer.get('pending');
      const currentName = (pointer.get('current') || {}).name || '';
      if (!pending || typeof pending.name !== 'string' || !pending.name || pending.name === currentName) return false;
      await deleteDatabase(idb, pending.name);
      const still = (await readPointer(idb)).get('pending');
      if (still && still.name === pending.name && still.generation === pending.generation) {
        await deletePointer(idb, 'pending');
      }
      return true;
    })();
  }
  function scheduleCleanup() {
    cleanupChain = cleanupChain.then(clearPendingDownload).catch(() => false);
    return cleanupChain;
  }
  scheduleCleanup();

  let loader = null;
  let cast = null;
  let closed = false;

  function broadcastQuietly() {
    try { broadcast(); } catch { /* a host without a state yet sends none */ }
  }

  function onChange(status) {
    if (closed) return; // a throttled status of a closed part must not touch the shared host
    const has = Boolean(loader.store());
    if (has !== host.features.cards) {
      host.features.cards = has;
      if (has) {
        if (!('cast' in host.features)) host.features.cast = null;
      } else if (cast) {
        cast.clear(false);
      }
      broadcastQuietly();
    }
    try {
      events.sendStatus(io, status);
    } catch { /* no io: no status */ }
  }

  loader = makeLoader({
    onChange,
    makeWorker,
    openStore,
    source,
    mtgjsonSource,
    hosts,
    maxCompressedBytes,
    maxUnpackedBytes,
    maxListBytes,
  });

  // Cached for the current store object, and always a list, at once.
  let cacheStore;
  let cacheList = [];
  function planes() {
    let current = null;
    try {
      current = loader.store();
    } catch {
      return [];
    }
    if (current === cacheStore) return cacheList;
    cacheStore = current;
    cacheList = planesOf(current);
    return cacheList;
  }
  host.planes = planes;

  function getSettings() {
    try {
      return (coreStore.state && coreStore.state.settings) || {};
    } catch {
      return {};
    }
  }

  cast = makeCast({
    getStore: () => loader.store(),
    words: wordsEntries,
    features: host.features,
    getSettings,
    getDisplays: () => {
      let n = 0;
      try {
        for (const socket of io.sockets.values()) if (socket.data && socket.data.isDisplay) n += 1;
      } catch { /* no io: no dashboard */ }
      return n;
    },
    getModeGame: () => {
      try {
        const state = coreStore.state;
        const mode = state && state.settings ? formatById(state.settings.format) : null;
        return mode ? mode.game : undefined;
      } catch {
        return undefined;
      }
    },
    broadcast: broadcastQuietly,
  });

  function removeCards() {
    cast.clear();
    return loader.remove();
  }

  // After a cancel the worker is gone, so its unfinished database can go too.
  const eventsLoader = {
    status: () => loader.status(),
    start: (arg) => loader.start(arg),
    cancel: () => {
      loader.cancel();
      scheduleCleanup();
    },
  };

  const wireEvents = events.register(io, {
    loader: eventsLoader,
    removeCards,
    cast,
    sourceIds: SOURCE_IDS,
  });

  host.features.cards = Boolean(loader.store());
  if (host.features.cards && !('cast' in host.features)) host.features.cast = null;

  const commonOn = () => Boolean(getSettings().cardCommonWords);

  function storeSource(current) {
    try {
      if (current && typeof current.info === 'function') {
        const info = current.info();
        if (info && typeof info.source === 'string') return info.source;
      }
    } catch { /* fall through to the status */ }
    try {
      const status = loader.status();
      if (status && typeof status.source === 'string') return status.source;
    } catch { /* no source known */ }
    return '';
  }

  // The current store, or the error the routes would send.
  function currentStore() {
    let current;
    try {
      current = loader.store();
    } catch {
      return { error: 'cards.failed' };
    }
    return current ? { store: current } : { error: 'cards.none' };
  }

  async function pictureSrc(url) {
    let bytes = null;
    try {
      bytes = await fetchImage(url);
    } catch {
      return null;
    }
    if (!bytes) return null;
    return `data:image/jpeg;base64,${toBase64(bytes)}`;
  }

  const seenSockets = new WeakSet();

  function registerReads(socket) {
    if (seenSockets.has(socket)) return;
    seenSockets.add(socket);
    let windowStart = 0;
    let searchCount = 0;

    const reply = (cb, payload) => {
      if (typeof cb === 'function') cb(payload);
    };
    const answerOf = (args) => {
      const cb = typeof args[args.length - 1] === 'function' ? args[args.length - 1] : null;
      let data = {};
      for (const arg of args) {
        if (typeof arg === 'function') continue;
        data = arg;
        break;
      }
      return { data, cb };
    };

    socket.on('cards:search', async (...args) => {
      const { data, cb } = answerOf(args);
      // The same limit as the routes, counted per socket.
      const now = Date.now();
      if (now - windowStart >= SEARCH_WINDOW_MS) {
        windowStart = now;
        searchCount = 0;
      }
      searchCount += 1;
      if (searchCount > SEARCH_PER_SECOND) return reply(cb, { error: 'cards.tooFast' });
      const q = data && typeof data === 'object' ? data.q : undefined;
      if (typeof q !== 'string') return reply(cb, { error: 'cards.badQuery' });
      const found = currentStore();
      if (!found.store) return reply(cb, { error: found.error });
      try {
        if (typeof found.store.search !== 'function') throw new Error('search missing');
        const cards = await found.store.search(q, { limit: SEARCH_MAX });
        if (!Array.isArray(cards)) throw new Error('search result is no list');
        return reply(cb, { cards: cards.slice(0, SEARCH_MAX), words: searchWordNames(q, { common: commonOn() }) });
      } catch {
        return reply(cb, { error: 'cards.failed' });
      }
    });

    socket.on('cards:card', async (...args) => {
      const { data, cb } = answerOf(args);
      const id = data && typeof data === 'object' ? data.id : undefined;
      if (typeof id !== 'string' || !UUID_RE.test(id)) return reply(cb, { error: 'cards.notFound' });
      const found = currentStore();
      if (!found.store) return reply(cb, { error: found.error });
      try {
        if (typeof found.store.card !== 'function') throw new Error('card missing');
        const card = await found.store.card(id);
        if (!card) return reply(cb, { error: 'cards.notFound' });
        if (typeof card !== 'object' || Array.isArray(card)) throw new Error('card is no object');
        const rulings = typeof found.store.rulings === 'function' ? await found.store.rulings(id) : [];
        const wordsFound = findWords(card, { common: commonOn() });
        return reply(cb, {
          card: publicCard(card),
          rulings: Array.isArray(rulings) ? rulings : [],
          source: storeSource(found.store),
          words: Array.isArray(wordsFound) ? wordsFound : [],
        });
      } catch {
        return reply(cb, { error: 'cards.failed' });
      }
    });

    socket.on('cards:image', async (...args) => {
      const { data, cb } = answerOf(args);
      const id = data && typeof data === 'object' ? data.id : undefined;
      const rawFace = data && typeof data === 'object' ? data.face : undefined;
      const face = rawFace === 0 || rawFace === 1 ? String(rawFace) : rawFace;
      if (typeof id !== 'string' || !UUID_RE.test(id) || (face !== '0' && face !== '1')) {
        return reply(cb, { error: 'cards.notFound' });
      }
      const found = currentStore();
      if (!found.store) return reply(cb, { error: found.error });
      let card;
      try {
        if (typeof found.store.card !== 'function') throw new Error('card missing');
        card = await found.store.card(id);
      } catch {
        return reply(cb, { error: 'cards.failed' });
      }
      if (!card || typeof card !== 'object' || Array.isArray(card)) return reply(cb, { error: 'cards.notFound' });
      if (storeSource(found.store) === 'mtgjson') return reply(cb, { error: 'cards.notFound' });
      const faces = Array.isArray(card.faces) ? card.faces : [];
      const picked = faces[Number(face)];
      const url = picked && typeof picked === 'object' ? picked.image : null;
      if (typeof url !== 'string' || !url) return reply(cb, { error: 'cards.notFound' });
      const src = await pictureSrc(url);
      if (!src) return reply(cb, { error: 'cards.failed' });
      return reply(cb, { src });
    });
  }

  function onConnection(socket) {
    if (!socket || typeof socket.on !== 'function') return;
    try { wireEvents(socket); } catch { /* the rest of the host goes on */ }
    try { registerReads(socket); } catch { /* the rest of the host goes on */ }
  }

  function close() {
    if (closed) return;
    closed = true;
    try { cast.clear(false); } catch { /* already gone */ }
    try { loader.close(); } catch { /* already gone */ }
    try { if (host.planes === planes) host.planes = () => []; } catch { /* already gone */ }
    scheduleCleanup();
  }

  return { onConnection, close };
}

module.exports = { makeCards };
