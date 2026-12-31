// The game host of the phone app: the parts of the server (server/state.js, server/broadcast.js,
// server/sockets/) that the app needs, without Node.js, Socket.IO, PIN, mDNS or a log file. The game
// itself is server/core/, the same code as on the server.
'use strict';

const host = require('../../server/core/host');
const { buildFormats } = require('../../server/core/gamemodes');
const core = require('../../server/core/state');
const archive = require('../../server/core/archive');
const { gameView, settle } = require('../../server/core/view');
const { connect } = require('../../server/core/connect');
const { claimTarget, claimLink } = require('../../server/core/clients');
const { quickGame } = require('../../server/core/quick');
const waiting = require('../../server/core/waiting');
const I18N = require('../../public/i18n.js');

// Changes are saved at most this often; the write always takes the newest state.
const SAVE_DELAY_MS = 500;

function createHostApp({ hub, storage, version, shownVersion = version, modes, joinUrl, qrSvg, language, dashOn = () => false, saveDelay = SAVE_DELAY_MS, cards }) {
  const { io } = hub;
  const { store } = core;

  // What the pages see: the game view plus the fields the server fills from its environment.
  function displayCount() {
    let n = 0;
    for (const s of io.sockets.values()) if (s.data.isDisplay) n++;
    return n;
  }

  function view() {
    return {
      ...gameView(displayCount()),
      app: true,
      localHost: null,
      localName: '',
      localDefault: '',
      ownAddress: '',
      ownAddressDefault: '',
      localError: null,
      update: null,
      updateFromEnv: true,
      pinSetup: false,
      pinFromEnv: true,
      dash: !!dashOn(),
    };
  }

  // One write at a time. A failed write is not repeated on its own: the next change (also one made
  // during the write) tries again, and the game goes on meanwhile.
  let dirty = false; // the newest state is not written yet
  let timer = null;
  let writing = null; // the write on its way
  let saveError = null; // the error of the last failed write, until one succeeds

  // Resolves to true when another write is due.
  async function write() {
    dirty = false;
    const text = JSON.stringify({ savedAt: Date.now(), state: store.state, archive: archive.data });
    try {
      await storage.write(text);
      saveError = null;
      return dirty;
    } catch (e) {
      const changed = dirty;
      dirty = true;
      saveError = e;
      console.warn('The game could not be saved:', e && e.message);
      return changed;
    }
  }

  function startWrite() {
    writing = write().then((again) => {
      writing = null;
      if (again) scheduleSave();
    });
    return writing;
  }

  function scheduleSave() {
    dirty = true;
    // A timer or a write on its way picks up the newest state when it runs.
    if (timer || writing) return;
    timer = setTimeout(() => {
      timer = null;
      if (!writing && dirty && !store.pendingRestore) startWrite();
    }, saveDelay);
  }

  // Writes the newest state now. A failed write stays dirty for the next change, but flush
  // reports it: the caller must not treat a game that is not saved as saved.
  async function flush() {
    clearTimeout(timer);
    timer = null;
    while (writing) await writing;
    if (dirty && !store.pendingRestore) await startWrite();
    if (dirty && !store.pendingRestore && saveError) throw saveError;
  }

  function broadcast() {
    settle();
    // One state for everybody, but consoles also get the waiting action (waiting.js)
    // in theirs. The hub has no namespaces, so the state goes out per socket here.
    const state = view();
    for (const s of io.sockets.values()) s.emit('state', s.data.isAdmin ? { ...state, waitingAction: waiting.current() } : state);
    // While a saved session waits for the decision, it stays on disk as it is.
    if (!store.pendingRestore) scheduleSave();
  }

  // Console events that the server keeps in server/sockets/admin.js. The app has no PIN: the phone
  // that runs the host is the admin, and no other phone can become one.
  function hostAdmin({ socket, on, ack }) {
    on('admin:auth', (data, cb) => {
      socket.data.isAdmin = false;
      if (!socket.local) return ack(cb, { ok: false });
      const pin = data && data.pin;
      socket.data.isAdmin = pin !== undefined && pin !== null && pin !== '';
      ack(cb, { ok: socket.data.isAdmin });
      if (socket.data.isAdmin) socket.emit('state', { ...view(), waitingAction: waiting.current() }); // a waiting action may already be there
    });

    // The PIN is set by the server only; the app answers as the server does with a fixed PIN.
    const pinEvent = (event) => on(event, (_data, cb) => {
      ack(cb, socket.local && socket.data.isAdmin ? { error: 'err.pinEnv' } : { error: 'err.noAdmin' });
    });
    pinEvent('admin:setupPin');
    pinEvent('admin:changePin');

    // The app keeps no log file: the answer is empty, with the fields the server's log tail has.
    on('admin:log', (_data, cb) => {
      if (!socket.data.isAdmin) return ack(cb, { error: 'err.noAdmin' });
      ack(cb, { ok: true, text: '', file: '', cut: false });
    });

    // Quickplay on the start screen of the app: into the empty lobby of a fresh game.
    on('admin:quick', (data, cb) => {
      if (!socket.data.isAdmin) return ack(cb, { error: 'err.noAdmin' });
      const r = quickGame(data);
      ack(cb, r);
      if (r.ok) broadcast();
    });

    on('admin:claimCode', async (data, cb) => {
      if (!socket.data.isAdmin) return ack(cb, { error: 'err.noAdmin' });
      const target = claimTarget(data);
      if (!target) return ack(cb, { error: 'err.playerNotFound' });
      const base = joinUrl();
      if (!base) return ack(cb, { error: 'err.notPossible' });
      ack(cb, await claimLink(target, base, qrSvg));
    });
  }

  // The card part is optional: cards({ io, broadcast }) returns { onConnection, close }.
  // A failure there must never stop the game, so every call into it is caught.
  let cardsPart = null;
  let cardsTried = false;
  function startCardsPart() {
    if (cardsTried) return cardsPart;
    cardsTried = true;
    if (typeof cards !== 'function') return null;
    try {
      const part = cards({ io, broadcast });
      if (part && typeof part.onConnection === 'function') cardsPart = part;
    } catch (e) {
      console.warn('Cards could not be started:', e && e.message);
      cardsPart = null;
    }
    return cardsPart;
  }
  startCardsPart();

  function onConnection(socket) {
    socket.emit('state', view());
    connect({
      io,
      socket,
      on: (event, fn) => socket.on(event, fn),
      broadcast,
      // Host settings (name, address, update check) belong to the server; the app has none.
      hostSettings: () => ({ apply() {} }),
      handlers: [hostAdmin],
    });
    const part = cardsPart || startCardsPart();
    if (part) {
      try {
        part.onConnection(socket);
      } catch (e) {
        console.warn('Cards could not handle a connection:', e && e.message);
      }
    }
  }

  // The archive is in the saved text too and does not depend on the game: it stays when the game is of another version.
  function readArchive(text) {
    let saved = null;
    try { saved = JSON.parse(text); } catch { /* damaged: readSaved starts anew as well */ }
    archive.load(saved && saved.archive);
    archive.save = scheduleSave;
  }

  // The saved text is { savedAt, state, archive }. Anything broken or of the wrong shape starts a fresh
  // session: a damaged file must not stop the app.
  function readSaved(text) {
    let saved;
    try {
      saved = JSON.parse(text);
    } catch {
      return null;
    }
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return null;
    const s = saved.state;
    if (!s || typeof s !== 'object' || Array.isArray(s) || !Array.isArray(s.players) || !Number.isFinite(saved.savedAt)) return null;
    try {
      return { state: core.completeState(s), savedAt: saved.savedAt };
    } catch {
      return null;
    }
  }

  // A failing read is not a fresh start: it stops start(), so a saved game is never overwritten
  // by an empty session.
  async function start() {
    host.version = version;
    host.shownVersion = shownVersion;
    host.formats = buildFormats(modes, (text) => console.warn(text));
    const text = await storage.read();
    readArchive(text);
    const saved = readSaved(text);
    store.state = core.initialState(saved);
    // The phone's language is the game's only for a new game: a saved one keeps its own, always.
    if (!saved && language && I18N.ids.includes(language)) store.state.settings.language = language;
    startCardsPart();
    hub.onConnection(onConnection);
  }

  async function close() {
    if (cardsPart && typeof cardsPart.close === 'function') {
      try {
        await cardsPart.close();
      } catch (e) {
        console.warn('Cards could not be closed:', e && e.message);
      }
    }
  }

  // The dashboard's link for other devices: only while the setting is on.
  async function joinInfo() {
    const url = joinUrl() || '';
    const dashUrl = url && dashOn() ? new URL('/dash', url).href : '';
    return { url, svg: url ? await qrSvg(url) : '', dashUrl, localUrl: null };
  }

  return { start, flush, joinInfo, io, refresh: broadcast, close };
}

module.exports = { createHostApp };
