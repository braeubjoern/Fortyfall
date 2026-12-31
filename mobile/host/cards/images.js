// Card pictures for the phone: bytes in memory, never a file. Only https
// on the picture host, at most 2 MB, only image answers, 20 seconds and at
// most four downloads at once. A redirect fails: the browser would answer
// it opaquely, so the address could no longer be checked. An equal request
// that is still running is shared, and the last 40 pictures stay here.
'use strict';

const { PICTURE_HOST } = require('./loader');

const MAX_PICTURE_BYTES = 2 * 1024 * 1024;
const MAX_RUNNING = 4;
const CACHE_MAX = 40;
const TIMEOUT_MS = 20 * 1000;

function checkedUrl(raw) {
  let url;
  try {
    url = raw instanceof URL ? raw : new URL(String(raw == null ? '' : raw));
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.username || url.password) return null;
  return url.hostname.toLowerCase().replace(/\.$/, '') === PICTURE_HOST ? url : null;
}

// Read a body, but never more than the picture limit.
async function readLimited(response, signal) {
  const chunks = [];
  let total = 0;
  const push = (value) => {
    const bytes = ArrayBuffer.isView(value)
      ? new Uint8Array(value.buffer, value.byteOffset, value.byteLength)
      : (value instanceof ArrayBuffer ? new Uint8Array(value) : null);
    if (!bytes || !bytes.byteLength) return true;
    total += bytes.byteLength;
    if (total > MAX_PICTURE_BYTES) return false;
    chunks.push(new Uint8Array(bytes));
    return true;
  };
  try {
    if (response.body && typeof response.body.getReader === 'function') {
      const reader = response.body.getReader();
      try {
        for (;;) {
          if (signal && signal.aborted) return null;
          const { done, value } = await reader.read();
          if (done) break;
          if (!push(value)) {
            try { await reader.cancel(); } catch { /* already gone */ }
            return null;
          }
        }
      } catch {
        return null;
      } finally {
        try { reader.releaseLock(); } catch { /* already gone */ }
      }
    } else if (typeof response.arrayBuffer === 'function') {
      if (!push(await response.arrayBuffer())) return null;
    } else {
      return null;
    }
  } catch {
    return null;
  }
  if (signal && signal.aborted) return null;
  const out = new Uint8Array(total);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.byteLength;
  }
  return out;
}

// fetch is the browser's own, or a test's stand-in for it.
function makeFetchImage(fetchImpl) {
  const doFetch = fetchImpl || ((url, options) => fetch(url, options));
  const cache = new Map(); // address -> bytes, oldest first
  const pending = new Map(); // address -> promise of the running download
  const waiting = [];
  let running = 0;

  function acquire() {
    if (running < MAX_RUNNING && waiting.length === 0) {
      running += 1;
      return Promise.resolve();
    }
    return new Promise((resolve) => waiting.push(resolve));
  }

  function release() {
    running -= 1;
    while (running < MAX_RUNNING && waiting.length > 0) {
      running += 1;
      waiting.shift()();
    }
  }

  async function download(url) {
    await acquire();
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const signal = controller ? controller.signal : null;
    const timer = setTimeout(() => {
      try { if (controller) controller.abort(); } catch { /* already gone */ }
    }, TIMEOUT_MS);
    if (timer && typeof timer.unref === 'function') timer.unref();
    try {
      let response;
      try {
        response = await doFetch(url.href, {
          method: 'GET',
          headers: { Accept: 'image/jpeg,image/*;q=0.8,*/*;q=0.1' },
          redirect: 'error',
          ...(signal ? { signal } : {}),
        });
      } catch {
        return null;
      }
      if (!response || (signal && signal.aborted)) return null;
      // The final address, in case a fetch followed a redirect on its own.
      if (typeof response.url === 'string' && response.url) {
        let final = null;
        try { final = new URL(response.url); } catch { /* no absolute final address */ }
        if (final && !checkedUrl(final)) return null;
      }
      const status = typeof response.status === 'number' ? response.status : (response.ok === false ? 0 : 200);
      if (response.ok === false || status < 200 || status >= 300) return null;
      const type = response.headers && typeof response.headers.get === 'function'
        ? response.headers.get('content-type')
        : null;
      if (typeof type !== 'string' || !type.split(';')[0].trim().toLowerCase().startsWith('image/')) return null;
      return await readLimited(response, signal);
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
      release();
    }
  }

  async function fetchImage(url) {
    const checked = checkedUrl(url);
    if (!checked) return null;
    const key = checked.href;
    if (cache.has(key)) {
      const bytes = cache.get(key);
      cache.delete(key);
      cache.set(key, bytes);
      return bytes;
    }
    const existing = pending.get(key);
    if (existing) return existing;
    const task = (async () => {
      try {
        const bytes = await download(checked);
        if (bytes) {
          cache.delete(key);
          cache.set(key, bytes);
          while (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
        }
        return bytes;
      } catch {
        return null;
      }
    })();
    pending.set(key, task);
    const done = () => { if (pending.get(key) === task) pending.delete(key); };
    task.then(done, done);
    return task;
  }

  return fetchImage;
}

module.exports = { makeFetchImage };
