// Phone card download: starts a worker, keeps the old store usable
// until the worker reports done, then opens the new database. A failed
// try only sets an error in the status; the old store stays.
'use strict';

const ERRORS = ['cards.noNet', 'cards.noSpace', 'cards.badFile', 'cards.failed'];
const SOURCE_IDS = ['scryfall', 'mtgjson', 'both'];
const DEFAULT_SCRYFALL_SOURCE = 'https://api.scryfall.com/bulk-data';
const DEFAULT_MTGJSON_SOURCE = 'https://mtgjson.com/api/v5/AtomicCards.json.gz';
const DEFAULT_HOSTS = ['api.scryfall.com', 'data.scryfall.io', 'mtgjson.com'];
const PICTURE_HOST = 'cards.scryfall.io';
// Every host the card data may come from: the downloads above, and the
// pictures. The worker and the picture fetch share this one list.
const CARD_HOSTS = [...DEFAULT_HOSTS, PICTURE_HOST];

function isKnownKind(value) {
  return SOURCE_IDS.includes(value);
}

function kindOf(arg) {
  if (arg === undefined || arg === null) return 'scryfall';
  if (typeof arg !== 'object' || Array.isArray(arg)) return null;
  if (arg.source === undefined || arg.source === null) return 'scryfall';
  return isKnownKind(arg.source) ? arg.source : null;
}

function addressOf(value, fallback) {
  return typeof value === 'string' && value !== '' && !isKnownKind(value) ? value : fallback;
}

function errorCode(e) {
  if (e && ERRORS.includes(e.code)) return e.code;
  if (e && e.name === 'QuotaExceededError') return 'cards.noSpace';
  const text = String((e && e.message) || e || '');
  if (/ENOSPC|SQLITE_FULL|no space left|disk is full|database or disk is full|quota exceeded/i.test(text)) {
    return 'cards.noSpace';
  }
  for (const code of ERRORS) {
    if (text.includes(code)) return code;
  }
  return 'cards.failed';
}

function limitValue(value) {
  if (value === undefined || value === null || value === '') return undefined;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : undefined;
}

function makeLoader({
  onChange = () => {},
  makeWorker,
  openStore,
  source,
  mtgjsonSource,
  hosts = DEFAULT_HOSTS,
  maxCompressedBytes,
  maxUnpackedBytes,
  maxListBytes,
} = {}) {
  const urls = {
    scryfall: addressOf(source, DEFAULT_SCRYFALL_SOURCE),
    mtgjson: addressOf(mtgjsonSource, DEFAULT_MTGJSON_SOURCE),
  };
  const compressedLimit = limitValue(maxCompressedBytes);
  const unpackedLimit = limitValue(maxUnpackedBytes);
  const listLimit = limitValue(maxListBytes);
  const open = typeof openStore === 'function' ? openStore : () => Promise.resolve(null);
  const removeFn = typeof openStore === 'function' && typeof openStore.remove === 'function' ? openStore.remove : null;

  let store = null;
  let state = 'none';
  let percent = 0;
  let error = '';
  let worker = null;
  let running = false;
  let swapping = false;
  let generation = 0;
  let loadedSource = '';
  let runSource = '';
  let disposed = false;
  let swapped = false;

  function storeSource(current) {
    try {
      const info = current && typeof current.info === 'function' ? current.info() : null;
      if (info && typeof info.source === 'string') return info.source;
      if (info && !('source' in info)) return 'scryfall';
      return '';
    } catch (e) {
      return '';
    }
  }

  async function tryOpen() {
    try {
      return (await open()) || null;
    } catch (e) {
      return null;
    }
  }

  // Initial open is async; until it lands the status stays 'none'.
  // It still loads the old store if start() was called first, but is
  // discarded once a swap has happened.
  Promise.resolve().then(async () => {
    const opened = await tryOpen();
    if (disposed || swapped) {
      if (opened && typeof opened.close === 'function') {
        try { opened.close(); } catch (e) { /* best effort */ }
      }
      return;
    }
    if (opened) {
      store = opened;
      loadedSource = storeSource(opened);
      if (!running && !swapping) state = 'ready';
      emit();
    }
  }).catch(() => {});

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
    if (timer) return;
    timer = setTimeout(() => {
      timer = null;
      emit();
    }, wait);
    if (timer && typeof timer.unref === 'function') timer.unref();
  }

  function stopWorker() {
    if (!worker) return;
    const old = worker;
    worker = null;
    try {
      if (typeof old.postMessage === 'function') {
        try { old.postMessage({ type: 'cancel' }); } catch (e) { /* already gone */ }
      }
    } catch (e) { /* already gone */ }
    try {
      const done = old.terminate();
      if (done && typeof done.then === 'function') done.catch(() => {});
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
    setIdle(ERRORS.includes(code) ? code : errorCode(code));
    emit();
  }

  async function swapIn(gen) {
    const finishedSource = runSource;
    swapped = true;
    swapping = true;
    const old = worker;
    worker = null;
    if (old) {
      try {
        const done = old.terminate();
        if (done && typeof done.then === 'function') await done;
      } catch (e) { /* already gone */ }
    }
    if (gen !== generation) return;
    const oldStore = store;
    store = null;
    if (oldStore && typeof oldStore.close === 'function') {
      try { oldStore.close(); } catch (e) { /* best effort */ }
    }
    const opened = await tryOpen();
    if (gen !== generation) {
      if (opened && typeof opened.close === 'function') {
        try { opened.close(); } catch (e) { /* best effort */ }
      }
      return;
    }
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
    emit();

    let created;
    const payload = {
      ...(kind === 'both'
        ? { scryfallSource: urls.scryfall, mtgjsonSource: urls.mtgjson }
        : { source: urls[kind] }),
      kind,
      hosts: Array.from(hosts || []),
      ...(compressedLimit !== undefined ? { maxCompressedBytes: compressedLimit } : {}),
      ...(unpackedLimit !== undefined ? { maxUnpackedBytes: unpackedLimit } : {}),
      ...(listLimit !== undefined ? { maxListBytes: listLimit } : {}),
    };
    try {
      if (typeof makeWorker !== 'function') throw new Error('cards.failed');
      created = makeWorker(payload);
    } catch (e) {
      fail(errorCode(e), gen);
      return true;
    }
    if (!created || typeof created !== 'object') {
      fail('cards.failed', gen);
      return true;
    }
    worker = created;
    const onMessage = (msg) => {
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
    };
    const onError = (e) => fail(errorCode(e), gen);
    if (typeof created.addEventListener === 'function') {
      created.addEventListener('message', (event) => {
        onMessage(event && typeof event === 'object' && 'data' in event ? event.data : event);
      });
      created.addEventListener('error', onError);
    } else if (typeof created.on === 'function') {
      created.on('message', onMessage);
      created.on('error', onError);
    } else {
      created.onmessage = onMessage;
      created.onerror = onError;
    }
    if (typeof created.postMessage === 'function') {
      try { created.postMessage(payload); } catch (e) { fail(errorCode(e), gen); return true; }
    }
    return true;
  }

  async function remove() {
    cancel();
    if (store && typeof store.close === 'function') {
      try { store.close(); } catch (e) { /* best effort */ }
    }
    store = null;
    loadedSource = '';
    runSource = '';
    setIdle('');
    emit();
    if (removeFn) {
      try { await removeFn(); } catch (e) { /* best effort */ }
    }
  }

  function close() {
    disposed = true;
    cancel();
    if (store && typeof store.close === 'function') {
      try { store.close(); } catch (e) { /* best effort */ }
    }
    store = null;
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
  DEFAULT_HOSTS,
  PICTURE_HOST,
  CARD_HOSTS,
};
