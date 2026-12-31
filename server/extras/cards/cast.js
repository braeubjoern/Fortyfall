// One shown card or word on the dashboard at a time, in memory only (never saved).
// show() puts it in host.features.cast and sends the new state; hide() and the timer
// take it away. A new showing replaces the old one. The time comes from the settings
// at the moment of showing. A person may show again only every 3 seconds, and only
// when a dashboard is connected.
'use strict';

const host = require('../../core/host');
const { store, CARD_SHOW_SECS } = require('../../core/state');

const RATE_MS = 3000;
const DEFAULT_SEC = 120;

function makeCast({
  getStore = () => null,
  words = [],
  features: givenFeatures,
  getSettings = () => (store.state && store.state.settings) || {},
  getDisplays = () => 0,
  getModeGame = () => undefined,
  broadcast = () => {},
  now = Date.now,
  setTimer = (fn, ms) => setTimeout(fn, ms),
  clearTimer = (timer) => clearTimeout(timer),
} = {}) {
  const features = givenFeatures && typeof givenFeatures === 'object' ? givenFeatures : host.features;
  const wordsById = new Map();
  for (const entry of Array.isArray(words) ? words : []) {
    if (!entry || typeof entry.id !== 'string' || entry.id === '' || typeof entry.name !== 'string' || entry.name === '') continue;
    if (!wordsById.has(entry.id)) wordsById.set(entry.id, entry);
  }
  const lastShow = new Map(); // person key -> time of the last showing (memory only)
  let seq = 0;
  let timer = null;

  function sendState() {
    try { broadcast(); } catch (e) { /* a host without io sends no state */ }
  }

  function currentSettings() {
    try {
      return getSettings() || {};
    } catch (e) {
      return {};
    }
  }

  function dashboardCount() {
    try {
      return Math.max(0, Number(getDisplays()) || 0);
    } catch (e) {
      return 0;
    }
  }

  // The mode is a game of the group "other games": then no card is shown.
  function modeBlocked() {
    try {
      return getModeGame() === 'other';
    } catch (e) {
      return false;
    }
  }

  // Who shows: a player object, { by, byId, gm, key }, or nothing (the game master).
  function personOf(person) {
    if (!person || typeof person !== 'object') return { by: '', byId: null, gm: true, key: 'gm' };
    if (person.gm === true || person.isAdmin === true) {
      return { by: '', byId: null, gm: true, key: typeof person.key === 'string' && person.key ? person.key : 'gm' };
    }
    const byId = typeof person.byId === 'string' ? person.byId : (typeof person.id === 'string' ? person.id : null);
    const by = typeof person.by === 'string' ? person.by : (typeof person.name === 'string' ? person.name : '');
    const key = typeof person.key === 'string' && person.key ? person.key : (byId || by || 'gm');
    return { by, byId, gm: false, key };
  }

  function cancelTimer() {
    if (timer !== null) {
      try { clearTimer(timer); } catch (e) { /* already gone */ }
      timer = null;
    }
  }

  function clear(broadcastIt = true) {
    cancelTimer();
    const had = Boolean(features.cast);
    features.cast = null;
    if (had && broadcastIt) sendState();
    return { ok: true };
  }

  function pruneRates(at) {
    for (const [key, last] of lastShow) {
      if (at - last >= RATE_MS) lastShow.delete(key);
    }
  }

  // The English name of the card or word, or null when it does not exist (or may not show).
  async function shownName(kind, id, settingsNow) {
    if (kind === 'word') {
      const entry = wordsById.get(id);
      if (!entry) return null;
      if (entry.common && !settingsNow.cardCommonWords) return null;
      return entry.name;
    }
    let cardStore = null;
    try { cardStore = getStore(); } catch (e) { return null; }
    if (!cardStore || typeof cardStore.card !== 'function') return null;
    const card = await cardStore.card(id);
    if (!card || typeof card !== 'object' || Array.isArray(card)) return null;
    if (typeof card.name === 'string' && card.name !== '') return card.name;
    const faces = Array.isArray(card.faces) ? card.faces : [];
    const face = faces.find((f) => f && typeof f.name === 'string' && f.name !== '');
    return face ? face.name : id;
  }

  async function show(input, personArg) {
    const { kind, id } = input && typeof input === 'object' ? input : {};
    const person = personOf(personArg);
    if ((kind !== 'card' && kind !== 'word') || typeof id !== 'string' || id === '') return { error: 'err.notPossible' };
    if (modeBlocked()) return { error: 'err.notPossible' };
    if ('cards' in features && features.cards !== true) return { error: 'cards.notFound' };
    const settingsNow = currentSettings();
    let name;
    try {
      name = await shownName(kind, id, settingsNow);
    } catch (e) {
      return { error: 'err.notPossible' };
    }
    if (name === null) return { error: 'cards.notFound' };
    if (dashboardCount() < 1) return { error: 'cards.noDash' };
    const at = now();
    pruneRates(at);
    const last = lastShow.get(person.key);
    if (last !== undefined && at - last < RATE_MS) return { error: 'cards.tooFast' };

    cancelTimer();
    seq += 1;
    const mySeq = seq;
    const sec = CARD_SHOW_SECS.includes(settingsNow.cardShowSec) ? settingsNow.cardShowSec : DEFAULT_SEC;
    const shown = {
      seq: mySeq,
      kind,
      id,
      name,
      by: person.by,
      byId: person.byId,
      until: sec === 0 ? 0 : at + sec * 1000,
    };
    features.cast = shown;
    lastShow.set(person.key, at);
    if (sec > 0) {
      let handle = null;
      handle = setTimer(() => {
        if (timer === handle) timer = null;
        // A showing that was replaced, hidden or ended by a new session stays ended.
        if (features.cast && features.cast.seq === mySeq) {
          features.cast = null;
          sendState();
        }
      }, sec * 1000);
      timer = handle;
      if (handle && typeof handle.unref === 'function') handle.unref();
    }
    sendState();
    return { ok: true, cast: { ...shown } };
  }

  // A player may hide only their own showing; the game master may always hide.
  function hide(personArg) {
    const shown = features.cast;
    if (!shown) return { ok: true };
    const person = personOf(personArg);
    if (!person.gm && !(person.byId && shown.byId === person.byId)) return { error: 'err.notPossible' };
    return clear(true);
  }

  function current() {
    return features.cast ? { ...features.cast } : null;
  }

  return { show, hide, clear, current };
}

module.exports = { makeCast, RATE_MS };
