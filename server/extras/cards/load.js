// Downloads the card files in a worker and swaps them in when done. The old
// data stays usable until the new file is finished. A failed try only sets
// an error in the status, it never ends the server.
'use strict';

const fs = require('fs');
const path = require('path');
const { Worker } = require('worker_threads');
const { DEFAULT_HOSTS, DEFAULT_MTGJSON_SOURCE, DEFAULT_SCRYFALL_SOURCE } = require('./sources');

const ERRORS = ['cards.noNet', 'cards.noSpace', 'cards.badFile', 'cards.failed'];
const SOURCE_IDS = ['scryfall', 'mtgjson', 'both'];

function isKnownKind(value) {
  return SOURCE_IDS.includes(value);
}

// The kind of a start argument { source }: missing means 'scryfall',
// anything else that is no known kind is unknown (null).
function kindOf(arg) {
  if (arg === undefined || arg === null) return 'scryfall';
  if (typeof arg !== 'object' || Array.isArray(arg)) return null;
  if (arg.source === undefined || arg.source === null) return 'scryfall';
  return isKnownKind(arg.source) ? arg.source : null;
}

// One address for one kind; a plain kind name is no address.
function addressOf(value, fallback) {
  return typeof value === 'string' && value !== '' && !isKnownKind(value) ? value : fallback;
}

function errorCode(e) {
  if (e && ERRORS.includes(e.code)) return e.code;
  const text = String((e && e.message) || e || '');
  if (/ENOSPC|SQLITE_FULL|no space left|disk is full|database or disk is full/i.test(text)) return 'cards.noSpace';
  for (const code of ERRORS) {
    if (text.includes(code)) return code;
  }
  return 'cards.failed';
}

// The first usable limit of a few spellings, or undefined for the default.
function firstLimit(...values) {
  for (const value of values) {
    if (value === undefined || value === null || value === '') continue;
    const n = Number(value);
    if (Number.isFinite(n) && n >= 0) return Math.floor(n);
  }
  return undefined;
}

function removeFile(file) {
  for (const name of [file, `${file}-wal`, `${file}-shm`, `${file}-journal`]) {
    try {
      fs.rmSync(name, { force: true });
    } catch (e) { /* gone is gone */ }
  }
}

function makeLoader({
  dir,
  source,
  mtgjsonSource,
  hosts = DEFAULT_HOSTS,
  onChange = () => {},
  parts = __dirname,
  userAgent = 'Fortyfall',
  limits,
  maxCompressedBytes,
  maxUnpackedBytes,
  maxListBytes,
} = {}) {
  // `source` is the Scryfall address, `mtgjsonSource` the MTGJSON one.
  const urls = {
    scryfall: addressOf(source, DEFAULT_SCRYFALL_SOURCE),
    mtgjson: addressOf(mtgjsonSource, DEFAULT_MTGJSON_SOURCE),
  };
  const limitValues = limits && typeof limits === 'object' ? limits : {};
  const compressedLimit = firstLimit(
    maxCompressedBytes,
    limitValues.compressed,
    limitValues.maxCompressedBytes,
    limitValues.compressedBytes,
  );
  const unpackedLimit = firstLimit(
    maxUnpackedBytes,
    limitValues.unpacked,
    limitValues.maxUnpackedBytes,
    limitValues.unpackedBytes,
  );
  const listLimit = firstLimit(
    maxListBytes,
    limitValues.list,
    limitValues.maxListBytes,
    limitValues.bulkList,
  );
  const dataFile = path.join(dir, 'cards.sqlite');
  const tmpFile = path.join(dir, 'cards.new.sqlite');
  const partsDir = path.resolve(parts);

  let storeModule = null;
  try {
    storeModule = require(path.join(partsDir, 'store.js'));
  } catch (e) {
    storeModule = null;
  }

  function tryOpen(file) {
    if (!storeModule || typeof storeModule.openStore !== 'function') return null;
    try {
      return storeModule.openStore(file) || null;
    } catch (e) {
      return null;
    }
  }

  try {
    fs.mkdirSync(dir, { recursive: true });
  } catch (e) { /* the worker will fail without a folder */ }
  removeFile(tmpFile); // a leftover work file from an old try

  function storeSource(current) {
    try {
      const info = current && typeof current.info === 'function' ? current.info() : null;
      if (info && typeof info.source === 'string') return info.source;
      // A store from before the source field only ever held Scryfall cards.
      if (info && !('source' in info)) return 'scryfall';
      return '';
    } catch (e) {
      return '';
    }
  }

  let store = tryOpen(dataFile);
  let state = store ? 'ready' : 'none';
  let percent = 0;
  let error = '';
  let worker = null;
  let running = false;
  let swapping = false;
  let generation = 0;
  let loadedSource = store ? storeSource(store) : '';
  let runSource = '';

  function status() {
    let cards = 0;
    let updated = '';
    let infoSource = '';
    if (store) {
      try {
        const info = store.info() || {};
        cards = Number(info.cards) || 0;
        updated = typeof info.updated === 'string' ? info.updated : '';
        infoSource = typeof info.source === 'string' ? info.source : '';
      } catch (e) { /* keep the zeros */ }
    }
    return {
      state,
      percent: state === 'loading' || state === 'setup' ? percent : 0,
      cards,
      updated,
      error,
      source: running || swapping ? runSource : (store ? loadedSource || infoSource : ''),
    };
  }

  // At most 4 calls a second, but the last change is always sent (a little later).
  let lastSent = '';
  let lastAt = 0;
  let timer = null;
  function emit() {
    const now = status();
    const key = JSON.stringify(now);
    if (key === lastSent && !timer) return;
    const wait = 250 - (Date.now() - lastAt);
    if (wait <= 0) {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      lastSent = key;
      lastAt = Date.now();
      try {
        onChange(now);
      } catch (e) { /* a bad listener must not stop the loader */ }
      return;
    }
    if (timer) return; // the timer sends the newest status when it fires
    timer = setTimeout(() => {
      timer = null;
      emit();
    }, wait);
  }

  function stopWorker() {
    if (!worker) return;
    const old = worker;
    const gen = generation;
    worker = null;
    try {
      const done = old.terminate();
      if (done && typeof done.then === 'function') {
        done.then(() => { if (gen === generation) removeFile(tmpFile); }).catch(() => {});
      }
    } catch (e) { /* already gone */ }
  }

  function setIdle(nextError) {
    percent = 0;
    error = nextError;
    state = store ? 'ready' : 'none';
  }

  function fail(code, gen) {
    if (gen !== generation) return;
    generation += 1;
    running = false;
    swapping = false;
    runSource = '';
    if (!store) loadedSource = '';
    stopWorker();
    removeFile(tmpFile);
    setIdle(ERRORS.includes(code) ? code : errorCode(code));
    emit();
  }

  async function swapIn(gen) {
    const finishedSource = runSource;
    swapping = true;
    const old = worker;
    worker = null;
    if (old) {
      try {
        await old.terminate();
      } catch (e) { /* already gone */ }
    }
    if (gen !== generation) return; // the cancel that changed it cleaned up
    const oldStore = store;
    store = null;
    if (oldStore) {
      try {
        oldStore.close();
      } catch (e) { /* closing is best effort */ }
    }
    try {
      if (!storeModule || typeof storeModule.swapIn !== 'function') throw new Error('cards.failed');
      storeModule.swapIn(tmpFile, dataFile);
    } catch (e) {
      store = tryOpen(dataFile);
      running = false;
      swapping = false;
      runSource = '';
      if (!store) loadedSource = '';
      setIdle(errorCode(e));
      removeFile(tmpFile);
      emit();
      return;
    }
    const opened = tryOpen(dataFile);
    running = false;
    swapping = false;
    runSource = '';
    percent = 0;
    if (!opened) {
      store = null;
      loadedSource = '';
      state = 'none';
      error = 'cards.failed';
    } else {
      store = opened;
      loadedSource = finishedSource || storeSource(opened);
      state = 'ready';
      error = '';
    }
    emit();
  }

  function cancel() {
    generation += 1;
    running = false;
    swapping = false;
    runSource = '';
    if (!store) loadedSource = '';
    stopWorker();
    removeFile(tmpFile);
    setIdle('');
    emit();
  }

  function start(arg) {
    if (running) return false;
    const kind = kindOf(arg);
    if (!kind) return false;
    generation += 1;
    const gen = generation;
    running = true;
    swapping = false;
    runSource = kind;
    error = '';
    percent = 0;
    state = 'loading';
    removeFile(tmpFile);
    emit();

    let created;
    try {
      created = new Worker(path.join(__dirname, 'worker.js'), {
        workerData: {
          // 'both' gets one address per source; a single kind one address.
          ...(kind === 'both'
            ? { scryfallSource: urls.scryfall, mtgjsonSource: urls.mtgjson }
            : { source: urls[kind] }),
          kind,
          hosts: Array.from(hosts || []),
          tmpFile,
          parts: partsDir,
          userAgent,
          ...(compressedLimit !== undefined ? { maxCompressedBytes: compressedLimit } : {}),
          ...(unpackedLimit !== undefined ? { maxUnpackedBytes: unpackedLimit } : {}),
          ...(listLimit !== undefined ? { maxListBytes: listLimit } : {}),
        },
      });
    } catch (e) {
      fail(errorCode(e), gen);
      return true;
    }
    worker = created;
    created.on('message', (msg) => {
      if (gen !== generation || !running || !msg || typeof msg !== 'object') return;
      if (msg.type === 'progress') {
        if (msg.state === 'setup') state = 'setup';
        else if (state !== 'setup') state = 'loading';
        const value = Number(msg.percent);
        if (Number.isFinite(value)) {
          percent = Math.max(0, Math.min(state === 'setup' ? 100 : 99, Math.floor(value)));
        }
        emit();
      } else if (msg.type === 'done') {
        swapIn(gen).catch(() => fail('cards.failed', gen));
      } else if (msg.type === 'error') {
        fail(msg.error || 'cards.failed', gen);
      }
    });
    created.on('error', (e) => fail(errorCode(e), gen));
    created.on('exit', () => {
      if (gen === generation && running && !swapping) fail('cards.failed', gen);
    });
    return true;
  }

  function remove() {
    cancel();
    if (store) {
      try {
        store.close();
      } catch (e) { /* closing is best effort */ }
      store = null;
    }
    loadedSource = '';
    runSource = '';
    removeFile(dataFile);
    setIdle('');
    emit();
  }

  function close() {
    cancel();
    if (store) {
      try {
        store.close();
      } catch (e) { /* closing is best effort */ }
      store = null;
    }
    loadedSource = '';
    runSource = '';
    setIdle('');
    emit();
  }

  return { status, start, cancel, remove, store: () => store, close };
}

module.exports = {
  makeLoader,
  SOURCE_IDS,
  DEFAULT_SCRYFALL_SOURCE,
  DEFAULT_MTGJSON_SOURCE,
};
