// Update hint: asks GitHub for the latest release at the start and then once a day. A newer version is
// shown in the console; nothing is downloaded or installed. Off with UPDATE_CHECK=0 or in the console.
'use strict';

const { VERSION, SHOWN_VERSION, IN_CONTAINER, UPDATE_CHECK, UPDATE_URL, RELEASES_URL } = require('./config');
const { store } = require('./state');

const DAY = 24 * 60 * 60 * 1000;
const RETRY = 60 * 60 * 1000; // no answer (e.g. the network is not up yet after booting)
let latest = null; // '1.2.3', the newest release seen
let nextAt = 0; // no request before that, however often the setting is switched
let timer = null;
let broadcast = () => {};
const onChange = (fn) => { broadcast = fn; };

const numbers = (v) => (/^v?(\d{1,6})\.(\d{1,6})\.(\d{1,6})$/.exec(String(v)) || []).slice(1).map(Number);
function newer(a, b) {
  const x = numbers(a), y = numbers(b);
  if (!x.length || !y.length) return false;
  const i = x.findIndex((n, k) => n !== y[k]);
  return i >= 0 && x[i] > y[i];
}

const enabled = () => UPDATE_CHECK && store.state.settings.updateCheck !== false;

// For the console: the newer version and where to get it, or null.
function status() {
  if (!enabled() || !newer(latest, VERSION)) return null;
  return { version: latest, url: `${RELEASES_URL}/tag/v${latest}`, container: IN_CONTAINER };
}

async function ask() {
  const res = await fetch(UPDATE_URL, {
    headers: { accept: 'application/vnd.github+json', 'user-agent': 'Fortyfall' }, // GitHub refuses requests without a user agent
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) throw new Error(`status ${res.status}`);
  const n = numbers((await res.json()).tag_name);
  if (!n.length) throw new Error('no version in the answer');
  return n.join('.');
}

// Started with the server and when the setting changes.
async function checkForUpdate() {
  clearTimeout(timer);
  if (!enabled()) return;
  if (Date.now() >= nextAt) {
    nextAt = Date.now() + RETRY;
    try {
      const found = await ask();
      nextAt = Date.now() + DAY;
      if (found !== latest) {
        latest = found;
        if (status()) {
          console.log(`Fortyfall ${latest} is available (this is ${SHOWN_VERSION}): ${status().url}`);
          broadcast();
        }
      }
    } catch { /* offline or GitHub not reachable: try again later */ }
  }
  clearTimeout(timer);
  timer = setTimeout(checkForUpdate, Math.max(1000, nextAt - Date.now()));
  timer.unref();
}

module.exports = { newer, status, checkForUpdate, onChange };
