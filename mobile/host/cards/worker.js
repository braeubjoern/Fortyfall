// Phone card download, in a Web Worker: downloads oracle cards first,
// then rulings, and writes them straight into a NEW IndexedDB database,
// line by line. A whole downloaded file is never kept in memory. The old
// database stays in use until the new one is finished; only then is a
// small pointer database switched to the new name and the old one
// deleted. A cancelled or failed run deletes only the new one.
// Bundled for the browser like trial/worker-src.js; in Node it can be
// required for tests (handleMessage is exported).
'use strict';

const parseModule = require('../../../server/extras/cards/parse.js');
const {
  textValue, normalizeText, normalizeCard, normalizeRuling, germanNameOf,
} = require('../../../server/extras/cards/text.js');
const { rememberGerman, joinGerman } = require('../../../server/extras/cards/join.js');
const { CARD_HOSTS, DEFAULT_SCRYFALL_SOURCE, DEFAULT_MTGJSON_SOURCE } = require('./loader.js');
const {
  openDb, request, txDone, deleteDatabase, readPointer, writePointer, deletePointer, DB_PREFIX,
} = require('./db.js');

const TIMEOUT_MS = 30 * 1000;
const MAX_COMPRESSED_BYTES = 200 * 1024 * 1024;
const MAX_UNPACKED_BYTES = 1024 * 1024 * 1024;
const MAX_LIST_BYTES = 1024 * 1024;
const REDIRECTS = [301, 302, 303, 307, 308];
const ERRORS = ['cards.noNet', 'cards.noSpace', 'cards.badFile', 'cards.failed'];
const VERSION = 2;
const CARD_BATCH = 500;
const INDEX_BATCH = 500;
const RULING_BATCH = 500;

function coded(code) {
  const e = new Error(code);
  e.code = code;
  return e;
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
  if (e && (e.name === 'AbortError' || e.name === 'TimeoutError')) return 'cards.noNet';
  if (/fetch failed|network|timed? ?out|timeout|ECONN|ENOTFOUND|EAI_AGAIN|EPIPE|socket|redirect/i.test(text)) {
    return 'cards.noNet';
  }
  return 'cards.failed';
}

// A limit from the loader (for tests), or the default above.
function limitFrom(fallback, value) {
  if (value === undefined || value === null || value === '') return fallback;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : fallback;
}

function idb() {
  if (typeof indexedDB === 'undefined') throw coded('cards.failed');
  return indexedDB;
}

async function allocateNewName() {
  const pointer = await readPointer(idb());
  const current = pointer.get('current');
  const pending = pointer.get('pending');
  const oldName = current && typeof current.name === 'string' ? current.name : null;
  if (pending && typeof pending.name === 'string' && pending.name !== oldName) {
    // A cancelled or crashed earlier run left only its new database.
    await deleteDatabase(idb(), pending.name);
    await deletePointer(idb(), 'pending');
  }
  const generation = (current && Number.isFinite(Number(current.generation))
    ? Number(current.generation)
    : 0) + 1;
  const newName = DB_PREFIX + generation;
  await writePointer(idb(), { key: 'pending', name: newName, generation });
  return { newName, oldName, generation };
}

async function switchPointer(newName, oldName) {
  const generation = Number(newName.slice(DB_PREFIX.length));
  await writePointer(idb(), {
    key: 'current', name: newName, generation: Number.isFinite(generation) ? generation : 0,
  });
  await deletePointer(idb(), 'pending');
  if (oldName && oldName !== newName) await deleteDatabase(idb(), oldName);
}

async function clearPending(newName) {
  try {
    const pointer = await readPointer(idb());
    const pending = pointer.get('pending');
    if (pending && pending.name === newName) await deletePointer(idb(), 'pending');
  } catch {
    // Best effort: a stale pending record is cleaned up by the next run.
  }
}

// ---- Writer into the new database ----

async function createWriter(newName) {
  const db = await openDb(idb(), newName, 1, (d) => {
    if (!d.objectStoreNames.contains('cards')) d.createObjectStore('cards', { keyPath: 'id' });
    if (!d.objectStoreNames.contains('index')) d.createObjectStore('index', { keyPath: 'id' });
    if (!d.objectStoreNames.contains('rulings')) d.createObjectStore('rulings');
    if (!d.objectStoreNames.contains('meta')) d.createObjectStore('meta', { keyPath: 'k' });
  });
  let closed = false;
  const cardBatch = [];
  const indexBatch = [];
  const rulingBatch = [];
  const pendingReplacements = [];
  const rulingKeysById = new Map();
  let rulingSeq = 0;

  function indexEntryOf(c) {
    const faces = Array.isArray(c.faces) ? c.faces : [];
    const searchName = c.name || (faces[0] ? faces[0].name : '') || '';
    return {
      id: c.id,
      name: searchName,
      nameNorm: normalizeText(searchName),
      deName: germanNameOf(c),
      deNameNorm: normalizeText(germanNameOf(c)),
      textNorm: normalizeText(faces.map((f) => textValue(f.text)).join(' ')),
      type: faces[0] ? textValue(faces[0].type) : '',
    };
  }

  function addCard(card) {
    const c = normalizeCard(card);
    if (!c.id) return;
    cardBatch.push(c);
    indexBatch.push(indexEntryOf(c));
  }

  function replaceCard(card) {
    const c = normalizeCard(card);
    if (!c.id) return;
    if (!pendingReplacements.includes(c.id)) pendingReplacements.push(c.id);
    cardBatch.push(c);
    indexBatch.push(indexEntryOf(c));
  }

  function addRuling(ruling) {
    const r = normalizeRuling(ruling);
    if (!r.id) return;
    rulingSeq += 1;
    const key = `${r.id}\u0000${r.date}\u0000${String(rulingSeq).padStart(10, '0')}`;
    rulingBatch.push({ key, ruling: r });
  }

  async function applyReplacements() {
    if (!pendingReplacements.length) return;
    const ids = new Set(pendingReplacements.splice(0));
    // Rulings buffered before the replacement are the old card's.
    for (let i = rulingBatch.length - 1; i >= 0; i -= 1) {
      if (ids.has(rulingBatch[i].ruling.id)) rulingBatch.splice(i, 1);
    }
    const keys = [];
    for (const id of ids) {
      const found = rulingKeysById.get(id);
      if (found) {
        keys.push(...found);
        rulingKeysById.delete(id);
      }
    }
    if (keys.length) {
      const tx = db.transaction('rulings', 'readwrite');
      const store = tx.objectStore('rulings');
      for (const key of keys) store.delete(key);
      await txDone(tx);
    }
  }

  async function flushCards() {
    while (cardBatch.length >= CARD_BATCH) {
      const batch = cardBatch.splice(0, CARD_BATCH);
      const tx = db.transaction('cards', 'readwrite');
      const store = tx.objectStore('cards');
      for (const card of batch) store.put(card);
      await txDone(tx);
    }
  }

  async function flushIndex() {
    while (indexBatch.length >= INDEX_BATCH) {
      const batch = indexBatch.splice(0, INDEX_BATCH);
      const tx = db.transaction('index', 'readwrite');
      const store = tx.objectStore('index');
      for (const entry of batch) store.put(entry);
      await txDone(tx);
    }
  }

  async function flushRulings() {
    while (rulingBatch.length >= RULING_BATCH) {
      const batch = rulingBatch.splice(0, RULING_BATCH);
      const tx = db.transaction('rulings', 'readwrite');
      const store = tx.objectStore('rulings');
      for (const item of batch) store.put(item.ruling, item.key);
      await txDone(tx);
      for (const item of batch) {
        let list = rulingKeysById.get(item.ruling.id);
        if (!list) {
          list = [];
          rulingKeysById.set(item.ruling.id, list);
        }
        list.push(item.key);
      }
    }
  }

  async function flush() {
    await applyReplacements();
    await flushCards();
    await flushIndex();
    await flushRulings();
  }

  async function flushAllRemaining() {
    await applyReplacements();
    if (cardBatch.length) {
      const batch = cardBatch.splice(0);
      const tx = db.transaction('cards', 'readwrite');
      const store = tx.objectStore('cards');
      for (const card of batch) store.put(card);
      await txDone(tx);
    }
    if (indexBatch.length) {
      const batch = indexBatch.splice(0);
      const tx = db.transaction('index', 'readwrite');
      const store = tx.objectStore('index');
      for (const entry of batch) store.put(entry);
      await txDone(tx);
    }
    if (rulingBatch.length) {
      const batch = rulingBatch.splice(0);
      const tx = db.transaction('rulings', 'readwrite');
      const store = tx.objectStore('rulings');
      for (const item of batch) store.put(item.ruling, item.key);
      await txDone(tx);
      for (const item of batch) {
        let list = rulingKeysById.get(item.ruling.id);
        if (!list) {
          list = [];
          rulingKeysById.set(item.ruling.id, list);
        }
        list.push(item.key);
      }
    }
  }

  async function finish(meta = {}) {
    await flushAllRemaining();
    const countTx = db.transaction(['cards', 'rulings'], 'readonly');
    const cardKeys = await request(countTx.objectStore('cards').getAllKeys());
    const rulingKeys = await request(countTx.objectStore('rulings').getAllKeys());
    const tx = db.transaction('meta', 'readwrite');
    const store = tx.objectStore('meta');
    store.put({ k: 'version', v: String(VERSION) });
    store.put({ k: 'cards', v: String((cardKeys || []).length) });
    store.put({ k: 'rulings', v: String((rulingKeys || []).length) });
    store.put({ k: 'updated', v: textValue(meta && meta.updated) });
    store.put({ k: 'source', v: textValue(meta && meta.source) });
    await txDone(tx);
    closed = true;
    db.close();
    return { cards: (cardKeys || []).length, rulings: (rulingKeys || []).length };
  }

  async function abort() {
    if (!closed) {
      closed = true;
      try { db.close(); } catch { /* already gone */ }
    }
    await deleteDatabase(idb(), newName);
    await clearPending(newName);
  }

  return { addCard, replaceCard, addRuling, flush, finish, abort };
}

// ---- Download ----

let writer = null;
let lastPercent = -1;
let totalCompressed = 0;
let totalUnpacked = 0;
let allowedHosts = CARD_HOSTS;
let maxCompressedBytes = MAX_COMPRESSED_BYTES;
let maxUnpackedBytes = MAX_UNPACKED_BYTES;
let maxListBytes = MAX_LIST_BYTES;

function postMessage(message) {
  try {
    if (typeof self !== 'undefined' && self && typeof self.postMessage === 'function') {
      self.postMessage(message);
    } else if (typeof globalThis !== 'undefined' && typeof globalThis.postMessage === 'function') {
      globalThis.postMessage(message);
    }
  } catch {
    // No channel: tests using handleMessage may not capture messages.
  }
}

function progress(percent, state = 'loading') {
  const value = Math.max(0, Math.min(99, Math.floor(percent) || 0));
  if (state === 'loading' && value <= lastPercent) return;
  lastPercent = value;
  postMessage({ type: 'progress', state, percent: value });
}

function makeProgress(base, span, total) {
  return { base, span, total: total || 0, read: 0 };
}

function phaseProgress(prog) {
  progress(prog.base + (prog.total > 0 ? (prog.read / prog.total) * prog.span : 0));
}

function checkUrl(text) {
  let url;
  try {
    url = new URL(text);
  } catch (e) {
    throw coded('cards.noNet');
  }
  if (url.protocol !== 'https:' || !allowedHosts.includes(url.hostname.toLowerCase())) {
    throw coded('cards.noNet');
  }
  return url;
}

async function fetchChecked(text) {
  let url = checkUrl(text);
  for (let redirects = 0; ; redirects += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    let res;
    try {
      res = await fetch(url, {
        redirect: 'manual',
        headers: { Accept: 'application/json;q=0.9,*/*;q=0.8' },
        signal: controller.signal,
      });
    } catch (e) {
      throw coded('cards.noNet');
    } finally {
      clearTimeout(timer);
    }
    if (REDIRECTS.includes(res.status)) {
      const location = res.headers.get('location');
      if (res.body) {
        try { await res.body.cancel(); } catch (e) { /* already gone */ }
      }
      if (!location || redirects >= 3) throw coded('cards.noNet');
      let next;
      try {
        next = new URL(location, url).toString();
      } catch (e) {
        throw coded('cards.noNet');
      }
      url = checkUrl(next);
      continue;
    }
    if (!res.ok) {
      if (res.body) {
        try { await res.body.cancel(); } catch (e) { /* already gone */ }
      }
      throw coded('cards.noNet');
    }
    return res;
  }
}

function readChunk(reader) {
  let timer = null;
  const timeout = new Promise((unused, reject) => {
    timer = setTimeout(() => reject(coded('cards.noNet')), TIMEOUT_MS);
  });
  return Promise.race([reader.read(), timeout]).finally(() => clearTimeout(timer));
}

async function readText(res) {
  if (!res.body) throw coded('cards.noNet');
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  let bytes = 0;
  try {
    for (;;) {
      const { done, value } = await readChunk(reader);
      if (done) break;
      if (value && value.byteLength) {
        bytes += value.byteLength;
        if (bytes > maxListBytes) throw coded('cards.badFile');
        text += decoder.decode(value, { stream: true });
      }
    }
    text += decoder.decode();
  } catch (e) {
    try { await reader.cancel(); } catch (err) { /* already gone */ }
    throw e;
  } finally {
    try { reader.releaseLock(); } catch (e) { /* already gone */ }
  }
  return text;
}

function startsWithGzip(chunks) {
  let first = -1;
  for (const chunk of chunks) {
    for (let i = 0; i < chunk.length; i += 1) {
      if (first === -1) first = chunk[i];
      else return first === 0x1f && chunk[i] === 0x8b;
    }
  }
  return false;
}

async function streamFile(entry, kind, prog, hooks = {}) {
  const downloadUrl = entry.jsonl_download_uri || entry.downloadUrl || entry.url || entry.download_uri;
  const res = await fetchChecked(downloadUrl);
  if (!res.body) throw coded('cards.noNet');
  const phase = prog || makeProgress(0, 100, 0);
  if (!phase.total) {
    try {
      const length = Number(res.headers && typeof res.headers.get === 'function'
        ? res.headers.get('content-length')
        : NaN);
      if (Number.isFinite(length) && length > 0) phase.total = length;
    } catch (e) { /* progress then stays at the phase base */ }
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let lines = 0;
  let accepted = 0;
  let atEnd = false;
  let metaDate = '';
  let parser;
  if (kind === 'mtgjson') {
    parser = parseModule.mtgjsonParser((name, faces) => {
      lines += 1;
      const converted = parseModule.parseAtomicEntry(name, faces) || {};
      const cards = Array.isArray(converted.cards) ? converted.cards : [];
      for (const card of cards) {
        accepted += 1;
        if (typeof hooks.onMtgCard === 'function') hooks.onMtgCard(card);
        else writer.addCard(card);
      }
      const rulings = Array.isArray(converted.rulings) ? converted.rulings : [];
      for (const ruling of rulings) writer.addRuling(ruling);
    }, (meta) => {
      if (meta && typeof meta.date === 'string') metaDate = meta.date;
    });
  } else {
    parser = parseModule.lineParser((obj) => {
      lines += 1;
      if (kind === 'cards') {
        const card = parseModule.parseCard(obj);
        if (card) {
          accepted += 1;
          if (typeof hooks.onScryCard === 'function') hooks.onScryCard(card);
          else writer.addCard(card);
        }
      } else {
        const ruling = parseModule.parseRuling(obj);
        if (ruling) writer.addRuling(ruling);
      }
    });
  }

  function countCompressed(bytes) {
    totalCompressed += bytes;
    phase.read += bytes;
    phaseProgress(phase);
    if (totalCompressed > maxCompressedBytes) throw coded('cards.badFile');
  }

  async function readNet() {
    const { done, value } = await readChunk(reader);
    if (done) {
      atEnd = true;
      return { done: true, value: undefined };
    }
    if (value && value.byteLength) countCompressed(value.byteLength);
    return { done: false, value };
  }

  // Read the first bytes, to see whether the file is gzipped or plain.
  const prelude = [];
  let preludeBytes = 0;
  while (preludeBytes < 2 && !atEnd) {
    const { done, value } = await readNet();
    if (done) break;
    if (!value || !value.byteLength) continue;
    prelude.push(value);
    preludeBytes += value.byteLength;
  }
  const isGzip = startsWithGzip(prelude);

  let preludeIndex = 0;
  const replay = new ReadableStream({
    async pull(controller) {
      if (preludeIndex < prelude.length) {
        controller.enqueue(prelude[preludeIndex]);
        preludeIndex += 1;
        return;
      }
      if (atEnd) {
        controller.close();
        return;
      }
      const { done, value } = await readNet();
      if (done) controller.close();
      else if (value && value.byteLength) controller.enqueue(value);
    },
    async cancel() {
      try { await reader.cancel(); } catch (e) { /* already gone */ }
    },
  });

  let stream = replay;
  if (isGzip) stream = stream.pipeThrough(new DecompressionStream('gzip'));
  const textReader = stream.getReader();
  try {
    for (;;) {
      const { done, value } = await textReader.read();
      if (done) break;
      if (value && value.byteLength) {
        totalUnpacked += value.byteLength;
        if (totalUnpacked > maxUnpackedBytes) throw coded('cards.badFile');
        const text = decoder.decode(value, { stream: true });
        if (text) {
          parser.push(text);
          // Wait for each batch transaction before reading on.
          await writer.flush();
        }
      }
    }
    const tail = decoder.decode();
    if (tail) parser.push(tail);
    parser.end();
    await writer.flush();
  } catch (e) {
    try { await textReader.cancel(); } catch (err) { /* already gone */ }
    if (isGzip && !(e && ERRORS.includes(e.code))) throw coded('cards.badFile');
    throw e;
  } finally {
    try { textReader.releaseLock(); } catch (e) { /* already gone */ }
  }
  return { lines, accepted, date: metaDate || (parser && typeof parser.date === 'string' ? parser.date : '') };
}

function findEntry(data, type) {
  return data.find((entry) => entry && typeof entry === 'object' && entry.type === type);
}

function sizeOf(entry) {
  const size = Number(entry.compressed_size);
  return Number.isFinite(size) && size > 0 ? size : 0;
}

async function fetchBulk(url) {
  const metaText = await readText(await fetchChecked(url));
  let meta;
  try {
    meta = JSON.parse(metaText);
  } catch (e) {
    throw coded('cards.badFile');
  }
  const entries = meta && Array.isArray(meta.data) ? meta.data : null;
  if (!entries) throw coded('cards.badFile');
  const oracle = findEntry(entries, 'oracle_cards');
  const rulings = findEntry(entries, 'rulings');
  if (!oracle || !rulings || !oracle.jsonl_download_uri || !rulings.jsonl_download_uri) {
    throw coded('cards.badFile');
  }
  return { oracle, rulings };
}

async function finishRun(updated, metaSource, newName, oldName) {
  progress(99, 'setup');
  await writer.finish({ updated, source: metaSource });
  writer = null;
  await switchPointer(newName, oldName);
  postMessage({ type: 'done' });
}

async function runMtgjson(mtgjsonSource, newName, oldName) {
  progress(0);
  const result = await streamFile({ url: mtgjsonSource }, 'mtgjson', makeProgress(0, 100, 0));
  if (!result || result.accepted === 0) throw coded('cards.badFile');
  await finishRun(typeof result.date === 'string' ? result.date : '', 'mtgjson', newName, oldName);
}

async function runScryfall(scryfallSource, newName, oldName) {
  const { oracle, rulings } = await fetchBulk(scryfallSource);
  progress(0);
  const prog = makeProgress(0, 100, sizeOf(oracle) + sizeOf(rulings));
  const cards = await streamFile(oracle, 'cards', prog);
  if (cards.accepted === 0 || cards.accepted * 2 < cards.lines) throw coded('cards.badFile');
  await streamFile(rulings, 'rulings', prog);
  await finishRun(typeof oracle.updated_at === 'string' ? oracle.updated_at : '', 'scryfall', newName, oldName);
}

async function runBoth(scryfallSource, mtgjsonSource, newName, oldName) {
  // MTGJSON first, keeping only the German faces in memory. Its cards
  // are written now; a Scryfall card with the same id replaces it
  // (with the German faces joined in), so nothing is written twice.
  const germanById = new Map();
  const seenScryfall = new Set();
  progress(0);
  const mtg = await streamFile({ url: mtgjsonSource }, 'mtgjson', makeProgress(0, 50, 0), {
    onMtgCard(card) {
      rememberGerman(germanById, card);
      writer.addCard(card);
    },
  });
  if (!mtg || mtg.accepted === 0) throw coded('cards.badFile');

  const { oracle, rulings } = await fetchBulk(scryfallSource);
  progress(50);
  const prog = makeProgress(50, 50, sizeOf(oracle) + sizeOf(rulings));
  const cards = await streamFile(oracle, 'cards', prog, {
    onScryCard(card) {
      if (seenScryfall.has(card.id)) return;
      seenScryfall.add(card.id);
      joinGerman(card, germanById);
      if (germanById.has(card.id)) {
        writer.replaceCard(card);
      } else {
        writer.addCard(card);
      }
    },
  });
  if (cards.accepted === 0 || cards.accepted * 2 < cards.lines) throw coded('cards.badFile');
  await streamFile(rulings, 'rulings', prog);
  await finishRun(
    typeof oracle.updated_at === 'string' && oracle.updated_at
      ? oracle.updated_at
      : (typeof mtg.date === 'string' ? mtg.date : ''),
    'both', newName, oldName,
  );
}

async function run(msg) {
  const kind = msg && (msg.kind === 'mtgjson' || msg.kind === 'both')
    ? msg.kind
    : 'scryfall';
  const scryfallSource = (msg && msg.scryfallSource)
    || ((msg && msg.source && kind !== 'mtgjson') ? msg.source : DEFAULT_SCRYFALL_SOURCE);
  const mtgjsonSource = (msg && msg.mtgjsonSource)
    || ((msg && msg.source && kind === 'mtgjson') ? msg.source : DEFAULT_MTGJSON_SOURCE);
  allowedHosts = (msg && Array.isArray(msg.hosts) && msg.hosts.length)
    ? msg.hosts.map((h) => String(h).toLowerCase())
    : CARD_HOSTS;
  maxCompressedBytes = limitFrom(MAX_COMPRESSED_BYTES, msg && msg.maxCompressedBytes);
  maxUnpackedBytes = limitFrom(MAX_UNPACKED_BYTES, msg && msg.maxUnpackedBytes);
  maxListBytes = limitFrom(MAX_LIST_BYTES, msg && msg.maxListBytes);
  totalCompressed = 0;
  totalUnpacked = 0;
  lastPercent = -1;
  const { newName, oldName } = await allocateNewName();
  writer = await createWriter(newName);
  try {
    if (kind === 'mtgjson') {
      await runMtgjson(mtgjsonSource, newName, oldName);
      return;
    }
    if (kind === 'both') {
      await runBoth(scryfallSource, mtgjsonSource, newName, oldName);
      return;
    }
    await runScryfall(scryfallSource, newName, oldName);
  } catch (e) {
    if (writer) {
      try { await writer.abort(); } catch (err) { /* aborting is best effort */ }
      writer = null;
    }
    throw e;
  }
}

async function handleMessage(event) {
  const msg = event && typeof event === 'object' && 'data' in event ? event.data : event;
  if (msg && msg.type === 'cancel') return;
  try {
    await run(msg);
  } catch (e) {
    postMessage({ type: 'error', error: errorCode(e) });
  }
}

if (typeof self !== 'undefined' && self && typeof self.addEventListener === 'function') {
  self.addEventListener('message', (event) => { void handleMessage(event); });
} else if (typeof self !== 'undefined' && self) {
  self.onmessage = (event) => { void handleMessage(event); };
} else if (typeof globalThis !== 'undefined') {
  globalThis.onmessage = (event) => { void handleMessage(event); };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { handleMessage, run, errorCode, coded };
}
