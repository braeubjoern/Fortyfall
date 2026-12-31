// Where the card downloads come from: the built-in addresses below, the
// card-sources.json file in the data folder, and the CARDS_* variables.
// The variables win over the file. Read once when the server starts.
'use strict';

const fs = require('fs');
const path = require('path');

const DEFAULT_SCRYFALL_SOURCE = 'https://api.scryfall.com/bulk-data';
const DEFAULT_MTGJSON_SOURCE = 'https://mtgjson.com/api/v5/AtomicCards.json.gz';
const DEFAULT_SOURCE = DEFAULT_SCRYFALL_SOURCE;
const DEFAULT_HOSTS = ['api.scryfall.com', 'data.scryfall.io', 'mtgjson.com'];
const PICTURE_HOST = 'cards.scryfall.io';
const DEFAULT_PICTURE_HOST = PICTURE_HOST;
const FILE_NAME = 'card-sources.json';
const EMPTY_FILE = { scryfall: '', mtgjson: '', hosts: [] };

// One clear line per wrong value. The value itself is never printed: it can
// hold a login (user:pass@host), and a login must never reach the log.
function warnLine(warn, origin, field, useText) {
  try {
    warn(`Card sources: ignored wrong ${field} in ${origin} (${useText}).`);
  } catch (e) { /* a bad warn must not stop the server */ }
}

function addHost(list, host) {
  if (host && !list.includes(host)) list.push(host);
}

// The host name of a finished address, or null when it has none.
function hostOfAddress(text) {
  try {
    return new URL(text).hostname.toLowerCase() || null;
  } catch (e) {
    return null;
  }
}

// A plain host name, lower case, with no scheme, port or path. The URL
// check catches all of those: with them, the host in the URL is not the
// whole name that was written.
function cleanHost(value) {
  if (typeof value !== 'string') return null;
  const name = value.trim().toLowerCase();
  if (!name) return null;
  let url;
  try {
    url = new URL(`https://${name}`);
  } catch (e) {
    return null;
  }
  if (url.username || url.password || url.port || url.search || url.hash) return null;
  if (url.pathname !== '/') return null;
  if (url.hostname !== name) return null;
  if (!/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*$/.test(name)) return null;
  return url.hostname;
}

// Good host names of a list; each wrong entry gets one warn line. Empty
// entries are skipped: they come from a trailing comma in CARDS_HOSTS.
function cleanHosts(list, origin, warn) {
  const hosts = [];
  for (const entry of list) {
    if (typeof entry === 'string' && !entry.trim()) continue;
    const host = cleanHost(entry);
    if (!host) warnLine(warn, origin, 'hosts', 'that host is skipped');
    else addHost(hosts, host);
  }
  return hosts;
}

// One download address: https with any host, or http on 127.0.0.1 (for a
// local stand-in, as before). No login in the address. An empty value
// means the built-in address; a wrong one warns and falls back to it.
function cleanAddress(value, fallback, origin, field, warn) {
  if (value === undefined) return fallback;
  if (typeof value !== 'string') {
    warnLine(warn, origin, field, 'the built-in address is used');
    return fallback;
  }
  if (!value.trim()) return fallback;
  let url;
  try {
    url = new URL(value.trim());
  } catch (e) {
    warnLine(warn, origin, field, 'the built-in address is used');
    return fallback;
  }
  if (!url.hostname || url.username || url.password) {
    warnLine(warn, origin, field, 'the built-in address is used');
    return fallback;
  }
  const name = url.hostname.toLowerCase();
  if (url.protocol === 'https:') return url.href;
  if (url.protocol === 'http:' && name === '127.0.0.1') return url.href;
  warnLine(warn, origin, field, 'the built-in address is used');
  return fallback;
}

// The value from the environment when it is set and not empty, else the
// value from the file. The environment wins over the file.
function pick(env, name, fileValue, fileOrigin) {
  if (env && typeof env === 'object' && name in env) {
    const value = env[name];
    if (value !== undefined && !(typeof value === 'string' && value.trim() === '')) {
      return { value, origin: name };
    }
  }
  return { value: fileValue, origin: fileOrigin };
}

// The extra hosts: from CARDS_HOSTS when set, else from the file.
function extraHosts(env, fileValues, file, warn) {
  if (env && typeof env === 'object' && 'CARDS_HOSTS' in env) {
    const value = env.CARDS_HOSTS;
    if (value !== undefined && !(typeof value === 'string' && value.trim() === '')) {
      if (typeof value !== 'string') {
        warnLine(warn, 'CARDS_HOSTS', 'hosts', 'the built-in hosts are used');
        return [];
      }
      const parts = value.split(',').map((part) => part.trim()).filter(Boolean);
      if (parts.length) return cleanHosts(parts, 'CARDS_HOSTS', warn);
    }
  }
  const fromFile = fileValues.hosts;
  if (fromFile === undefined) return [];
  if (!Array.isArray(fromFile)) {
    warnLine(warn, file, 'hosts', 'the built-in hosts are used');
    return [];
  }
  return cleanHosts(fromFile, file, warn);
}

// The values of card-sources.json in dir. A missing file is written with
// the empty values (empty means built-in, so a later version can still
// change it); a write failure is ignored. An existing file is never
// written. A broken file warns once and counts as empty.
function readFileValues(dir, warn) {
  if (typeof dir !== 'string' || !dir) return { values: {}, file: FILE_NAME };
  const file = path.join(dir, FILE_NAME);
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (e) {
    if (e && e.code === 'ENOENT') {
      try {
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(file, `${JSON.stringify(EMPTY_FILE, null, 2)}\n`, { mode: 0o600, flag: 'wx' });
      } catch (err) { /* a failure to write is ignored */ }
      return { values: {}, file };
    }
    const code = e && typeof e.code === 'string' && /^[A-Z_]+$/.test(e.code) ? e.code : 'error';
    warnLine(warn, file, 'file', `the file could not be read (${code}), the built-in addresses are used`);
    return { values: {}, file };
  }
  let value;
  try {
    value = JSON.parse(text);
  } catch (e) {
    warnLine(warn, file, 'file', 'the file is not valid JSON, the built-in addresses are used');
    return { values: {}, file };
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    warnLine(warn, file, 'file', 'the file holds no object, the built-in addresses are used');
    return { values: {}, file };
  }
  return { values: value, file };
}

// dir is the data folder (next to state.json). env and warn are the
// process ones by default; tests pass their own.
function readSources({ dir, env = process.env, warn } = {}) {
  const say = typeof warn === 'function' ? warn : (line) => console.warn(line);
  const folder = typeof dir === 'string' && dir ? dir : null;
  const { values, file } = readFileValues(folder, say);
  const envValues = env && typeof env === 'object' ? env : {};

  const scryfallPick = pick(envValues, 'CARDS_SOURCE', values.scryfall, file);
  const source = cleanAddress(scryfallPick.value, DEFAULT_SCRYFALL_SOURCE, scryfallPick.origin, 'scryfall', say);

  const mtgjsonPick = pick(envValues, 'CARDS_MTGJSON_SOURCE', values.mtgjson, file);
  const mtgjsonSource = cleanAddress(mtgjsonPick.value, DEFAULT_MTGJSON_SOURCE, mtgjsonPick.origin, 'mtgjson', say);

  const hosts = [];
  for (const host of DEFAULT_HOSTS) addHost(hosts, host);
  addHost(hosts, PICTURE_HOST);
  addHost(hosts, hostOfAddress(source));
  addHost(hosts, hostOfAddress(mtgjsonSource));
  for (const host of extraHosts(envValues, values, file, say)) addHost(hosts, host);

  return { source, mtgjsonSource, hosts };
}

module.exports = {
  readSources,
  DEFAULT_SCRYFALL_SOURCE,
  DEFAULT_MTGJSON_SOURCE,
  DEFAULT_SOURCE,
  DEFAULT_HOSTS,
  PICTURE_HOST,
  DEFAULT_PICTURE_HOST,
  FILE_NAME,
};
