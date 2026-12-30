// Settings from the environment (see docs/setup.md) and the fixed limits of the game.
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { MAX_PLAYERS, MAX_TEAMS, MAX_NAME, COLORS, COLOR_IDS, AVATAR_IDS, TABLE_SHAPES } = require('./core/limits');

const ROOT = path.join(__dirname, '..');

const PORT = Number(process.env.PORT) || 3000;
// A PIN from the environment wins; otherwise the game master sets one on first start (stored hashed in PIN_FILE).
const ENV_PIN = process.env.ADMIN_PIN ? String(process.env.ADMIN_PIN) : null;
const MIN_PIN = 4;
const PUBLIC_URL = process.env.PUBLIC_URL || '';
// An own address such as https://game.example.net (from the console or ALLOWED_HOSTS), without a scheme
// https is meant. Returns 'scheme://host[:port]', '' for none, or null when the value is no address.
function ownUrl(v) {
  const s = String(v ?? '').trim().toLowerCase().replace(/\/+$/, '');
  if (!s) return '';
  const full = /^[a-z][a-z0-9+.-]*:\/\//.test(s) ? s : `https://${s}`;
  if (full.length > 260 || !/^https?:\/\/[^\s/?#@\\]*[^\s/?#@\\:]$/.test(full)) return null; // no path, query or login
  try {
    const u = new URL(full);
    return /^([a-z0-9]([a-z0-9_-]*[a-z0-9])?)(\.[a-z0-9]([a-z0-9_-]*[a-z0-9])?)*$/.test(u.hostname) ? u.origin : null;
  } catch {
    return null;
  }
}
// Names that only exist in a local network: IP addresses, names without a dot (localhost, router DNS)
// and names with a local ending.
const LOCAL_SUFFIXES = ['.local', '.lan', '.home', '.home.arpa', '.internal', '.localdomain', '.fritz.box'];
const localName = (host) => host.startsWith('[') || /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || !host.includes('.')
  || LOCAL_SUFFIXES.some((s) => host.endsWith(s));
// Extra names the server may be reached by (besides IP addresses, localhost, names without a dot
// and the local network endings, see hostAllowed): "game.example.net,.myhome" (".x" = any name ending in .x).
// The first own domain (or entry with http:// or https://) is also the address in QR codes and links;
// without a scheme https is meant.
const hostEntries = String(process.env.ALLOWED_HOSTS || '').split(',').map((h) => h.trim().toLowerCase()).filter(Boolean);
const hostNames = hostEntries.filter((h) => !h.startsWith('.') && ownUrl(h));
const hostOf = (h) => new URL(ownUrl(h)).hostname;
const ALLOWED_HOSTS = [...hostEntries.filter((h) => h.startsWith('.')), ...hostNames.map(hostOf)];
const hostUrl = hostNames.find((h) => h.includes('://') || !localName(hostOf(h)));
// The own address without a setting in the console ('' = none: the network address is used).
const OWN_URL_DEFAULT = PUBLIC_URL.replace(/\/+$/, '') || ownUrl(hostUrl);
// Reverse proxies whose X-Forwarded-For is believed: addresses or networks, "192.168.1.10,172.30.0.0/16".
const TRUSTED_PROXIES = String(process.env.TRUSTED_PROXIES || '').split(',').map((s) => s.trim()).filter(Boolean);
// Set by the Dockerfile: the container's own network address is useless for phones.
// keeps the old name: VIBELIFE_* variables are used by existing setups
const IN_CONTAINER = /^(1|true|yes)$/i.test(process.env.VIBELIFE_CONTAINER || '');
const STATE_FILE = process.env.STATE_FILE || path.join(ROOT, 'data', 'state.json');
const PIN_FILE = process.env.PIN_FILE || path.join(path.dirname(STATE_FILE), 'admin.json');
// The known players and the games played (see archive.js).
const ARCHIVE_FILE = path.join(path.dirname(STATE_FILE), 'archive.json');
// The reverse proxy recognised at a console login (see network.js).
const PROXY_FILE = path.join(path.dirname(PIN_FILE), 'proxy.json');
// Action log: every event of every client, printed and written to LOG_DIR (rotated).
const LOG_DIR = process.env.LOG_DIR || path.join(path.dirname(STATE_FILE), 'logs');
const LOG_MAX_BYTES = Number(process.env.LOG_MAX_BYTES) || 5 * 1024 * 1024; // per file (override for tests)
const LOG_FILES = 10; // fortyfall.log + fortyfall.1.log … fortyfall.9.log
// Local name in the network (mDNS/Bonjour): http://<name>.local. MDNS_NAME is the default, a name
// set in the console wins. Off in a container unless set (it only works there with host networking).
// Returns the name, '' for off, or null when the value is not a valid name.
function mdnsName(v) {
  const s = String(v ?? '').trim().toLowerCase().replace(/\.local\.?$/, '');
  if (/^(|0|false|no|off)$/.test(s)) return '';
  return /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(s) ? s : null;
}
const MDNS_DEFAULT = mdnsName(process.env.MDNS_NAME ?? (IN_CONTAINER ? '' : 'fortyfall')) || '';
// Turned off for a container: the console cannot turn it on, it would not work without host networking.
const MDNS_LOCKED = IN_CONTAINER && !MDNS_DEFAULT;
// Started by the Android TV app (ServerService.java): no own https address.
const TV_SERVER = process.env.FORTYFALL_TV === '1';
// What kind of machine runs the server (shown in /healthz and the state): TV app, container, desktop app or plain server.
const KIND = TV_SERVER ? 'tv' : IN_CONTAINER ? 'docker' : process.env.FORTYFALL_DESKTOP === '1' ? 'desktop' : 'server';
// Open the console in the default browser on start (OPEN_BROWSER=0 turns it off).
const OPEN_BROWSER = !/^(0|false|no|off)$/i.test(process.env.OPEN_BROWSER || '');
// Look for a newer release at the start and once a day (update.js; UPDATE_CHECK=0 turns it off).
const UPDATE_CHECK = !/^(0|false|no|off)$/i.test(process.env.UPDATE_CHECK || '');
const RELEASES_URL = 'https://github.com/braeubjoern/Fortyfall/releases';
const UPDATE_URL = process.env.UPDATE_URL || 'https://api.github.com/repos/braeubjoern/Fortyfall/releases/latest'; // override for tests
// Game modes: one JSON file each (see gamemodes.js).
const GAMEMODES_DIR = process.env.GAMEMODES_DIR || path.join(ROOT, 'gamemodes');

// Version of this server (package.json).
const VERSION = require('../package.json').version;
// The build number of a pull request ("build" in package.json, set by the lead): shown wherever the
// app shows its version, and pages reload when it changes. Tags, image names and "version" of /healthz stay plain.
function displayVersion(version, build) {
  return build ? `${version}pr${build}` : version;
}
const SHOWN_VERSION = displayVersion(VERSION, require('../package.json').build);

// First 8 hex characters of a sha256 over every relative path and file content of a directory, walked in
// sorted order. Open pages reload when it changes, so an update with the same version and build still
// reaches them.
function filesHash(dir) {
  const hash = crypto.createHash('sha256');
  const walk = (d, rel) => {
    for (const name of fs.readdirSync(d).sort()) {
      const full = path.join(d, name);
      const r = rel ? `${rel}/${name}` : name;
      if (fs.statSync(full).isDirectory()) walk(full, r);
      else hash.update(r).update(fs.readFileSync(full));
    }
  };
  walk(dir, '');
  return hash.digest('hex').slice(0, 8);
}
// Version, build and a hash of the page files: pages reload also when only the files changed. A public
// folder that cannot be read leaves the plain SHOWN_VERSION.
const FILES_VERSION = (() => {
  try { return `${SHOWN_VERSION}-${filesHash(path.join(ROOT, 'public'))}`; } catch { return SHOWN_VERSION; }
})();


module.exports = {
  ROOT, PORT, ENV_PIN, MIN_PIN, ownUrl, OWN_URL_DEFAULT, ALLOWED_HOSTS, TRUSTED_PROXIES, localName, IN_CONTAINER, STATE_FILE, ARCHIVE_FILE, PIN_FILE, PROXY_FILE,
  LOG_DIR, LOG_MAX_BYTES, LOG_FILES, mdnsName, MDNS_DEFAULT, MDNS_LOCKED, TV_SERVER, KIND, OPEN_BROWSER, UPDATE_CHECK, UPDATE_URL, RELEASES_URL, GAMEMODES_DIR, VERSION, SHOWN_VERSION, FILES_VERSION, displayVersion, filesHash,
  MAX_PLAYERS, MAX_TEAMS, MAX_NAME, COLORS, COLOR_IDS, AVATAR_IDS, TABLE_SHAPES,
};
