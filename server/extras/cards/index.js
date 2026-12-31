// The card search extra: loader, pictures and routes on the server.
// features.cards tells the pages whether cards can be searched: true with a
// store, false without one. It stays undefined when this extra cannot start.
'use strict';

const fs = require('fs');
const path = require('path');
const { STATE_FILE, VERSION } = require('../../config');
const host = require('../../core/host');
const { broadcast } = require('../../broadcast');
const { store } = require('../../core/state');
const { formatById } = require('../../core/gamemodes');
const { makeLoader, SOURCE_IDS } = require('./load');
const { logAction } = require('../../log');
const { planesOf } = require('./planes');
const { makeImages } = require('./images');
const { readSources } = require('./sources');
const routes = require('./routes');
const events = require('./events');
const { makeCast } = require('./cast');

// The name the downloads and pictures ask with: the app and its plain version.
const USER_AGENT = `Fortyfall/${VERSION}`;

function removeImages(dir) {
  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } catch (e) { /* gone is gone */ }
}

function start({ app, io } = {}) {
  // No node:sqlite, no card search: this throw is caught by extras/index.js.
  require('node:sqlite');
  const dataDir = path.dirname(STATE_FILE);
  const dir = path.join(dataDir, 'cards');
  const imagesDir = path.join(dir, 'images');
  // The download addresses: card-sources.json in the data folder, CARDS_* wins.
  const { source, mtgjsonSource, hosts } = readSources({ dir: dataDir });

  let loader = null;
  let cast = null;
  const onChange = (status) => {
    const has = Boolean(loader && loader.store());
    if (has !== host.features.cards) {
      host.features.cards = has;
      if (has) {
        if (!('cast' in host.features)) host.features.cast = null;
      } else if (cast) {
        cast.clear(false); // the broadcast below sends the empty cast with the new feature
      }
      try {
        broadcast();
      } catch (e) { /* a host without attached io sends no state */ }
    }
    events.sendStatus(io, status);
  };

  loader = makeLoader({ dir, source, mtgjsonSource, hosts, onChange, userAgent: USER_AGENT });

  // Cache the list for the current store object: asking again does not
  // query again, a new store (after loading or removing) is asked afresh.
  let cacheStore;
  let cacheList = [];
  host.planes = () => {
    let current;
    try {
      current = loader.store();
    } catch {
      return [];
    }
    if (current === cacheStore) return cacheList;
    cacheStore = current;
    cacheList = planesOf(current);
    return cacheList;
  };

  const images = makeImages({ dir: imagesDir, hosts, userAgent: USER_AGENT });

  // Showing a card or word on the dashboard: the settings and the number of
  // dashboards come from the game of this moment.
  const words = routes.loadWordEntries();
  cast = makeCast({
    getStore: () => loader.store(),
    words,
    features: host.features,
    getSettings: () => (store.state && store.state.settings) || {},
    getDisplays: () => {
      let n = 0;
      try {
        for (const socket of io.of('/').sockets.values()) if (socket.data && socket.data.isDisplay) n += 1;
      } catch (e) { /* no io: no dashboard */ }
      return n;
    },
    getModeGame: () => {
      try {
        const mode = formatById(store.state.settings.format);
        return mode ? mode.game : undefined;
      } catch (e) {
        return undefined;
      }
    },
    broadcast: () => broadcast(),
  });

  const removeCards = () => {
    cast.clear(); // a shown card or word ends with the cards
    try {
      loader.remove();
    } finally {
      removeImages(imagesDir);
    }
  };

  routes.register(app, {
    getStore: () => loader.store(),
    getStatus: () => loader.status(),
    images,
    words,
    getSettings: () => (store.state && store.state.settings) || {},
  });
  events.register(io, { loader, removeCards, cast, logAction, sourceIds: SOURCE_IDS });

  host.features.cards = Boolean(loader.store());
  if (host.features.cards) host.features.cast = null;
  // server.js has no hook for extras on SIGTERM, so the exit event closes the loader.
  process.once('exit', () => {
    try {
      loader.close();
    } catch (e) { /* closing is best effort */ }
  });
}

module.exports.start = start;
