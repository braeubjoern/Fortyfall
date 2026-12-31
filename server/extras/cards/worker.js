// Runs in a worker thread: downloads oracle cards first, then rulings, and
// writes them straight into the work file, line by line. A whole downloaded
// file is never kept in memory. The main thread swaps the file in only
// after finish() worked here.
'use strict';

const path = require('path');
const zlib = require('zlib');
const { Readable, Writable } = require('stream');
const { pipeline } = require('stream/promises');
const { parentPort, workerData } = require('worker_threads');
const { DEFAULT_MTGJSON_SOURCE, DEFAULT_SCRYFALL_SOURCE } = require('./sources');
const { rememberGerman, joinGerman } = require('./join');

const TIMEOUT_MS = 30 * 1000;
const MAX_COMPRESSED_BYTES = 200 * 1024 * 1024;
const MAX_UNPACKED_BYTES = 1024 * 1024 * 1024;
const MAX_LIST_BYTES = 1024 * 1024;
const REDIRECTS = [301, 302, 303, 307, 308];
const ERRORS = ['cards.noNet', 'cards.noSpace', 'cards.badFile', 'cards.failed'];

function coded(code) {
  const e = new Error(code);
  e.code = code;
  return e;
}

function errorCode(e) {
  if (e && ERRORS.includes(e.code)) return e.code;
  const text = String((e && e.message) || e || '');
  if (/ENOSPC|SQLITE_FULL|no space left|disk is full|database or disk is full/i.test(text)) return 'cards.noSpace';
  for (const code of ERRORS) {
    if (text.includes(code)) return code;
  }
  if (e && (e.name === 'AbortError' || e.name === 'TimeoutError')) return 'cards.noNet';
  if (/fetch failed|network|timed? ?out|timeout|ECONN|ENOTFOUND|EAI_AGAIN|EPIPE|socket|redirect/i.test(text)) return 'cards.noNet';
  return 'cards.failed';
}

// A limit from the loader (for tests), or the default above.
function limitFrom(fallback, ...values) {
  for (const value of values) {
    if (value === undefined || value === null || value === '') continue;
    const n = Number(value);
    if (Number.isFinite(n) && n >= 0) return Math.floor(n);
  }
  return fallback;
}

const { tmpFile, parts, userAgent = 'Fortyfall' } = workerData || {};
// 'both' gets one address per source; a single kind one address.
const kind = workerData && (workerData.kind === 'mtgjson' || workerData.kind === 'both')
  ? workerData.kind
  : 'scryfall';
const scryfallSource = (workerData && workerData.scryfallSource)
  || ((workerData && workerData.source && kind !== 'mtgjson')
    ? workerData.source
    : DEFAULT_SCRYFALL_SOURCE);
const mtgjsonSource = (workerData && workerData.mtgjsonSource)
  || ((workerData && workerData.source && kind === 'mtgjson')
    ? workerData.source
    : DEFAULT_MTGJSON_SOURCE);
const source = kind === 'mtgjson' ? mtgjsonSource : scryfallSource;
const hosts = ((workerData && workerData.hosts) || []).map((h) => String(h).toLowerCase());
const limitValues = (workerData && workerData.limits) || {};
const maxCompressedBytes = limitFrom(
  MAX_COMPRESSED_BYTES,
  workerData && workerData.maxCompressedBytes,
  limitValues.compressed,
  limitValues.maxCompressedBytes,
);
const maxUnpackedBytes = limitFrom(
  MAX_UNPACKED_BYTES,
  workerData && workerData.maxUnpackedBytes,
  limitValues.unpacked,
  limitValues.maxUnpackedBytes,
);
const maxListBytes = limitFrom(
  MAX_LIST_BYTES,
  workerData && workerData.maxListBytes,
  limitValues.list,
  limitValues.maxListBytes,
);

let parseModule = null;
let storeModule = null;
let writer = null;
let lastPercent = -1;
// Byte counts over the whole run: both downloads count together.
let totalCompressed = 0;
let totalUnpacked = 0;

function progress(percent, state = 'loading') {
  const value = Math.max(0, Math.min(99, Math.floor(percent) || 0));
  if (state === 'loading' && value <= lastPercent) return;
  lastPercent = value;
  if (parentPort) parentPort.postMessage({ type: 'progress', state, percent: value });
}

// One download phase: base..base+span percent. `total` is the known
// compressed size (0 until the header says), `read` counts it up.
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
  const host = url.hostname.toLowerCase();
  const plainOk = url.protocol === 'http:' && host === '127.0.0.1';
  const allowed = hosts.includes(host) || hosts.includes(url.host.toLowerCase());
  if (!allowed || (url.protocol !== 'https:' && !plainOk)) throw coded('cards.noNet');
  return url;
}

async function fetchChecked(text) {
  let url = checkUrl(text);
  for (let redirects = 0;; redirects += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    let res;
    try {
      res = await fetch(url, {
        redirect: 'manual',
        headers: {
          'User-Agent': userAgent,
          Accept: 'application/json;q=0.9,*/*;q=0.8',
        },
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
        try {
          await res.body.cancel();
        } catch (e) { /* already gone */ }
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
        try {
          await res.body.cancel();
        } catch (e) { /* already gone */ }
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
    try {
      await reader.cancel();
    } catch (err) { /* already gone */ }
    throw e;
  } finally {
    try {
      reader.releaseLock();
    } catch (e) { /* already gone */ }
  }
  return text;
}

// True when the first two bytes of the chunks are the gzip mark 1f 8b.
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

// A damaged or cut-off gzip stream is a bad file, not a plain failure.
function badFileFrom(e) {
  if (e && ERRORS.includes(e.code)) return e;
  const text = String((e && e.message) || e || '');
  if (text.includes('cards.badFile')) return coded('cards.badFile');
  if ((e && typeof e.code === 'string' && e.code.startsWith('Z_'))
    || /unexpected end of file|incorrect header|invalid.*(?:gzip|zlib)|gunzip/i.test(text)) {
    return coded('cards.badFile');
  }
  return e;
}

// The MTGJSON reader/converter: from the parts folder when it has one
// (a stand-in may not), else the real parse.js next to this worker.
let realParseModule = null;

function realParse() {
  if (!realParseModule) realParseModule = require(path.join(__dirname, 'parse.js'));
  return realParseModule;
}

function makeAtomicParser(onEntry, onMeta) {
  if (parseModule && typeof parseModule.mtgjsonParser === 'function') {
    return parseModule.mtgjsonParser(onEntry, onMeta);
  }
  return realParse().mtgjsonParser(onEntry, onMeta);
}

function convertAtomic(name, faces) {
  if (parseModule && typeof parseModule.parseAtomicEntry === 'function') {
    return parseModule.parseAtomicEntry(name, faces);
  }
  return realParse().parseAtomicEntry(name, faces);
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
    parser = makeAtomicParser((name, faces) => {
      lines += 1;
      const converted = convertAtomic(name, faces) || {};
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

  // Percent counts the compressed bytes read, checked against the limit
  // over the whole run (both downloads together for 'both').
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

  async function cancelReader() {
    try {
      await reader.cancel();
    } catch (e) { /* already gone */ }
  }

  function releaseReader() {
    try {
      reader.releaseLock();
    } catch (e) { /* already gone */ }
  }

  // Read the first bytes, to see whether the file is gzipped or plain.
  const prelude = [];
  let preludeBytes = 0;
  try {
    while (preludeBytes < 2 && !atEnd) {
      const { done, value } = await readNet();
      if (done) break;
      if (!value || !value.byteLength) continue;
      const chunk = Buffer.from(value);
      prelude.push(chunk);
      preludeBytes += chunk.length;
    }
  } catch (e) {
    await cancelReader();
    releaseReader();
    throw e;
  }

  // The network chunks, after the prelude. pipeline() pulls from this
  // generator only as fast as the next step takes bytes (back-pressure).
  async function* source() {
    try {
      for (const chunk of prelude) yield chunk;
      while (!atEnd) {
        const { done, value } = await readNet();
        if (done) break;
        if (value && value.byteLength) yield Buffer.from(value);
      }
    } finally {
      if (!atEnd) await cancelReader();
      releaseReader();
    }
  }

  // The unpacked bytes, counted against their limit, fed to the parser.
  // The decoder keeps a multi-byte character split over chunks whole.
  const sink = new Writable({
    write(chunk, encoding, callback) {
      try {
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        totalUnpacked += buf.length;
        if (totalUnpacked > maxUnpackedBytes) {
          callback(coded('cards.badFile'));
          return;
        }
        const text = decoder.decode(buf, { stream: true });
        if (text) parser.push(text);
        callback();
      } catch (e) {
        callback(e);
      }
    },
    final(callback) {
      try {
        const tail = decoder.decode();
        if (tail) parser.push(tail);
        parser.end();
        callback();
      } catch (e) {
        callback(e);
      }
    },
  });

  try {
    const readable = Readable.from(source(), { objectMode: false });
    if (startsWithGzip(prelude)) await pipeline(readable, zlib.createGunzip(), sink);
    else await pipeline(readable, sink);
  } catch (e) {
    throw badFileFrom(e);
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

async function finishRun(updated, metaSource) {
  progress(99, 'setup');
  await writer.finish({ updated, source: metaSource });
  writer = null;
  if (parentPort) parentPort.postMessage({ type: 'done' });
}

async function runMtgjson() {
  progress(0);
  const result = await streamFile({ url: mtgjsonSource }, 'mtgjson', makeProgress(0, 100, 0));
  if (!result || result.accepted === 0) throw coded('cards.badFile');
  await finishRun(typeof result.date === 'string' ? result.date : '', 'mtgjson');
}

async function runScryfall() {
  const { oracle, rulings } = await fetchBulk(scryfallSource);
  progress(0);
  const prog = makeProgress(0, 100, sizeOf(oracle) + sizeOf(rulings));
  const cards = await streamFile(oracle, 'cards', prog);
  if (cards.accepted === 0 || cards.accepted * 2 < cards.lines) throw coded('cards.badFile');
  await streamFile(rulings, 'rulings', prog);
  await finishRun(typeof oracle.updated_at === 'string' ? oracle.updated_at : '', 'scryfall');
}

async function runBoth() {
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
    'both',
  );
}

async function run() {
  parseModule = require(path.join(parts, 'parse.js'));
  storeModule = require(path.join(parts, 'store.js'));
  totalCompressed = 0;
  totalUnpacked = 0;
  lastPercent = -1;
  writer = storeModule.createWriter(tmpFile);

  if (kind === 'mtgjson') {
    await runMtgjson();
    return;
  }
  if (kind === 'both') {
    await runBoth();
    return;
  }
  await runScryfall();
}

run().catch(async (e) => {
  if (writer) {
    try {
      await writer.abort();
    } catch (err) { /* aborting is best effort */ }
    writer = null;
  }
  if (parentPort) parentPort.postMessage({ type: 'error', error: errorCode(e) });
});
