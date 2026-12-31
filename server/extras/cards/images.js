// Card pictures: a small file cache. Pictures come only from allowed https hosts.
// A file is written to a temporary name first and then renamed into place.
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { PICTURE_HOST } = require('./sources');

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const NAME_RE = new RegExp(`^${UUID}-[01]$`);
const CACHE_RE = new RegExp(`^${UUID}-[01](\\.jpg)?$`);
const MAX_PICTURE = 2 * 1024 * 1024;
const MAX_RUNNING = 4;
const MAX_WAITING = 40;
const TIMEOUT_MS = 15000;
const DEFAULT_MAX_BYTES = 200 * 1024 * 1024;

function makeImages({ dir, hosts = [PICTURE_HOST], maxBytes = DEFAULT_MAX_BYTES, fetchImpl = fetch, userAgent = 'Fortyfall' } = {}) {
  const root = typeof dir === 'string' && dir ? path.resolve(dir) : null;
  const hostSet = new Set((Array.isArray(hosts) ? hosts : [hosts])
    .map((h) => String(h == null ? '' : h).trim().toLowerCase().replace(/\.$/, ''))
    .filter(Boolean));
  const limitBytes = typeof maxBytes === 'number' && Number.isFinite(maxBytes) && maxBytes >= 0
    ? Math.floor(maxBytes) : DEFAULT_MAX_BYTES;
  const doFetch = typeof fetchImpl === 'function' ? fetchImpl : fetch;
  const agent = userAgent == null ? 'Fortyfall' : String(userAgent);

  let running = 0;
  const waiting = [];
  const pending = new Map(); // name -> promise of the one download for this picture
  const usedAt = new Map(); // file name -> last use time (a simple clock, always growing)
  let useClock = 0;
  let tempCount = 0;

  function markUsed(fileName) {
    const now = Date.now();
    useClock = now > useClock ? now : useClock + 1;
    usedAt.set(fileName, useClock);
  }

  function fileFor(name) {
    return path.join(root, `${name}.jpg`);
  }

  // The cached file for a name, or null. The bare name is accepted too.
  async function findCached(name) {
    for (const fileName of [`${name}.jpg`, name]) {
      const file = path.join(root, fileName);
      try {
        const st = await fs.promises.stat(file);
        if (st.isFile() && st.size > 0) return file;
      } catch {
        // not there: try the next name
      }
    }
    return null;
  }

  async function touch(file) {
    markUsed(path.basename(file));
    try {
      const now = new Date();
      await fs.promises.utimes(file, now, now);
    } catch {
      // the file is still usable; only its time could not be refreshed
    }
  }

  // Delete the files used longest ago until the cache is within its limit.
  // The file called out in keepName is never deleted here.
  async function evict(keepName) {
    if (!root) return;
    let names;
    try {
      names = await fs.promises.readdir(root);
    } catch {
      return;
    }
    const files = [];
    for (const fileName of names) {
      if (!CACHE_RE.test(fileName)) continue;
      try {
        const st = await fs.promises.stat(path.join(root, fileName));
        if (st.isFile()) files.push({ name: fileName, size: st.size, mtime: st.mtimeMs });
      } catch {
        // gone already
      }
    }
    let total = files.reduce((sum, f) => sum + f.size, 0);
    if (total <= limitBytes) return;
    const used = (f) => (usedAt.has(f.name) ? usedAt.get(f.name) : f.mtime);
    files.sort((a, b) => used(a) - used(b) || a.mtime - b.mtime || a.name.localeCompare(b.name));
    for (const f of files) {
      if (total <= limitBytes) break;
      if (f.name === keepName || f.name === `${keepName}.jpg`) continue;
      try {
        await fs.promises.unlink(path.join(root, f.name));
        total -= f.size;
        usedAt.delete(f.name);
      } catch {
        // already gone
      }
    }
  }

  // At most MAX_RUNNING downloads at once; the rest wait, at most MAX_WAITING of them.
  function acquire() {
    if (running < MAX_RUNNING && waiting.length === 0) {
      running += 1;
      return Promise.resolve(true);
    }
    if (waiting.length >= MAX_WAITING) return Promise.resolve(false);
    return new Promise((resolve) => waiting.push(resolve));
  }

  function release() {
    running -= 1;
    while (running < MAX_RUNNING && waiting.length > 0) {
      running += 1;
      waiting.shift()(true);
    }
  }

  // Only https addresses on the allowed hosts (and no login in the address).
  function checkedUrl(raw) {
    let url;
    try {
      url = raw instanceof URL ? raw : new URL(String(raw == null ? '' : raw));
    } catch {
      return null;
    }
    if (url.protocol !== 'https:' || url.username || url.password) return null;
    const host = url.hostname.toLowerCase().replace(/\.$/, '');
    return hostSet.has(host) ? url : null;
  }

  function headerOf(response, name) {
    const headers = response && response.headers;
    if (!headers) return null;
    if (typeof headers.get === 'function') {
      for (const key of [name, name.toLowerCase(), 'Content-Type']) {
        try {
          const value = headers.get(key);
          if (value != null) return value;
        } catch {
          // try the next spelling, then the plain-object form
        }
      }
    }
    if (Array.isArray(headers)) {
      for (const pair of headers) {
        if (Array.isArray(pair) && String(pair[0]).toLowerCase() === name) return pair[1];
      }
      return null;
    }
    if (typeof headers === 'object') {
      for (const key of Object.keys(headers)) {
        if (key.toLowerCase() === name) return headers[key];
      }
    }
    return null;
  }

  function isJpegType(response) {
    const value = headerOf(response, 'content-type');
    return typeof value === 'string' && value.split(';')[0].trim().toLowerCase() === 'image/jpeg';
  }

  function chunkBuffer(value) {
    if (Buffer.isBuffer(value)) return value;
    if (ArrayBuffer.isView(value)) return Buffer.from(value.buffer, value.byteOffset, value.byteLength);
    if (value instanceof ArrayBuffer) return Buffer.from(value);
    return Buffer.from(String(value));
  }

  // Read the whole body, but never more than the picture limit.
  async function readLimited(response, signal) {
    const chunks = [];
    let total = 0;
    const push = (value) => {
      const buf = chunkBuffer(value);
      total += buf.length;
      if (total > MAX_PICTURE) throw new Error('picture too large');
      chunks.push(buf);
    };
    if (response.body && typeof response.body.getReader === 'function') {
      const reader = response.body.getReader();
      const stop = () => reader.cancel().catch(() => {});
      if (signal) signal.addEventListener('abort', stop, { once: true });
      try {
        for (;;) {
          if (signal && signal.aborted) throw new Error('aborted');
          const { done, value } = await reader.read();
          if (done) break;
          if (value != null) push(value);
        }
      } finally {
        if (signal) signal.removeEventListener('abort', stop);
      }
    } else if (response.body && typeof response.body[Symbol.asyncIterator] === 'function') {
      for await (const value of response.body) {
        if (signal && signal.aborted) throw new Error('aborted');
        push(value);
      }
    } else if (typeof response.arrayBuffer === 'function') {
      push(await response.arrayBuffer());
    } else if (response.body != null) {
      push(response.body);
    } else {
      throw new Error('no body');
    }
    return Buffer.concat(chunks, total);
  }

  function isJpeg(data) {
    return data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff;
  }

  async function fetchAndStore(rawUrl, url, name) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    let tempFile = null;
    try {
      await fs.promises.mkdir(root, { recursive: true });
      const response = await doFetch(typeof rawUrl === 'string' ? rawUrl : url.href, {
        method: 'GET',
        headers: { 'User-Agent': agent, Accept: 'image/jpeg,*/*;q=0.8' },
        redirect: 'error',
        signal: controller.signal,
      });
      if (!response || controller.signal.aborted || response.ok === false) return null;
      if (typeof response.status === 'number' && (response.status < 200 || response.status >= 300)) return null;
      if (!isJpegType(response)) return null;
      const data = await readLimited(response, controller.signal);
      if (controller.signal.aborted || data.length > MAX_PICTURE || !isJpeg(data)) return null;

      const finalFile = fileFor(name);
      for (let attempt = 0; attempt < 5 && !tempFile; attempt += 1) {
        tempCount += 1;
        const candidate = path.join(root, `.${name}.${process.pid}.${tempCount}.${crypto.randomBytes(4).toString('hex')}.tmp`);
        try {
          await fs.promises.writeFile(candidate, data, { flag: 'wx', mode: 0o644 });
          tempFile = candidate;
        } catch (e) {
          if (!e || e.code !== 'EEXIST') throw e;
        }
      }
      if (!tempFile) return null;
      await fs.promises.rename(tempFile, finalFile);
      tempFile = null;
      markUsed(path.basename(finalFile));
      await evict(name);
      return finalFile;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
      if (tempFile) {
        try { await fs.promises.unlink(tempFile); } catch { /* already gone */ }
      }
    }
  }

  async function download(rawUrl, url, name) {
    const ok = await acquire();
    if (!ok) return null;
    try {
      return await fetchAndStore(rawUrl, url, name);
    } catch {
      return null;
    } finally {
      release();
    }
  }

  async function get(rawUrl, name) {
    try {
      if (!root || typeof name !== 'string' || !NAME_RE.test(name)) return null;
      const cached = await findCached(name);
      if (cached) {
        await touch(cached);
        await evict(name);
        return cached;
      }
      const url = checkedUrl(rawUrl);
      if (!url) return null;
      const existing = pending.get(name);
      if (existing) return existing;
      const task = download(rawUrl, url, name);
      pending.set(name, task);
      const done = () => { if (pending.get(name) === task) pending.delete(name); };
      task.then(done, done);
      return task;
    } catch {
      return null;
    }
  }

  return { get };
}

module.exports = { makeImages };
