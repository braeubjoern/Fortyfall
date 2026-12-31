// Console events for the card search: status, start, cancel and remove, and showing a
// card or word on the dashboard. Only a logged-in console may use the console events.
// The status goes only to consoles. A player shows and hides with the player events.
// The log function and the source list come from the caller, so the phone host
// (no log file, its own loader) and the server share these handlers.
'use strict';

const { sockets } = require('../../core/clients');
const { findPlayer } = require('../../core/state');

// Socket.IO has io.of('/').sockets, the phone hub io.sockets: both are Maps.
function socketsOf(io) {
  try {
    if (io && typeof io.of === 'function') return io.of('/').sockets.values();
  } catch (e) { /* fall through to io.sockets */ }
  try {
    if (io && io.sockets) return io.sockets.values();
  } catch (e) { /* no sockets then */ }
  return [];
}

function sendStatus(io, status) {
  for (const socket of socketsOf(io)) {
    if (socket.data && socket.data.isAdmin) socket.emit('cards:status', status);
  }
}

function register(io, { loader, removeCards, cast, logAction, sourceIds } = {}) {
  const logFn = typeof logAction === 'function' ? logAction : () => {};
  const knownSources = Array.isArray(sourceIds) ? sourceIds : ['scryfall', 'mtgjson', 'both'];
  const seen = new WeakSet();

  function answer(cb, payload) {
    if (typeof cb === 'function') cb(payload);
  }

  function wire(socket) {
    if (seen.has(socket)) return;
    seen.add(socket);
    const on = (event, action, withLog) => {
      socket.on(event, (...args) => {
        const cb = typeof args[args.length - 1] === 'function' ? args[args.length - 1] : null;
        let data = {};
        for (const arg of args) {
          if (typeof arg === 'function') continue;
          data = arg;
          break;
        }
        try {
          if (!socket.data.isAdmin) {
            answer(cb, { error: 'err.noAdmin' });
            return;
          }
          const result = action(data);
          if (result && typeof result === 'object' && typeof result.error === 'string') {
            answer(cb, result);
            return;
          }
          const status = loader.status();
          if (withLog) {
            try {
              logFn(socket, event, '');
            } catch (e) { /* a failed log line must not turn ok into an error */ }
          }
          answer(cb, { ok: true, status });
        } catch (e) {
          try {
            answer(cb, { error: 'err.invalid' });
          } catch (err) { /* no answer is possible then */ }
        }
      });
    };
    on('admin:cardsStatus', () => {}, false);
    on('admin:cardsStart', (data) => {
      // Only an object with the field `source` starts a download.
      if (!data || typeof data !== 'object' || Array.isArray(data)) {
        return { error: 'err.notPossible' };
      }
      const raw = data.source;
      if (raw !== undefined && raw !== null && !knownSources.includes(raw)) {
        return { error: 'err.notPossible' };
      }
      loader.start({ source: raw == null ? 'scryfall' : raw });
    }, true);
    on('admin:cardsCancel', () => { loader.cancel(); }, true);
    on('admin:cardsRemove', () => {
      try {
        removeCards();
      } finally {
        if (cast && typeof cast.clear === 'function') cast.clear();
      }
    }, true);

    // Showing and hiding: who() is the person, or null when this socket may not.
    async function cardEvent(event, args, who, showing) {
      const cb = typeof args[args.length - 1] === 'function' ? args[args.length - 1] : null;
      let data = {};
      for (const arg of args) {
        if (typeof arg === 'function') continue;
        data = arg;
        break;
      }
      try {
        const person = who();
        if (!person) {
          answer(cb, { error: event.startsWith('admin:') ? 'err.noAdmin' : 'err.notPossible' });
          return;
        }
        if (!cast || typeof cast.show !== 'function' || typeof cast.hide !== 'function') {
          answer(cb, { error: 'err.notPossible' });
          return;
        }
        const result = showing ? await cast.show(data, person) : cast.hide(person);
        if (result && typeof result.error === 'string') {
          answer(cb, { error: result.error });
          return;
        }
        try {
          logFn(socket, event, '');
        } catch (e) { /* a failed log line must not turn ok into an error */ }
        answer(cb, { ok: true });
      } catch (e) {
        try {
          answer(cb, { error: 'err.invalid' });
        } catch (err) { /* no answer is possible then */ }
      }
    }
    const gameMaster = () => (socket.data.isAdmin ? { gm: true, by: '', byId: null, key: 'gm' } : null);
    // Like the other player events: the socket says which player it serves at the
    // moment, so several players on one device (the shared table) each show as themselves.
    const player = () => {
      let p = null;
      try { p = findPlayer(sockets.get(socket.id)); } catch (e) { /* no session */ }
      return p ? { gm: false, by: p.name, byId: p.id, key: p.id } : null;
    };
    socket.on('admin:cardShow', (...args) => cardEvent('admin:cardShow', args, gameMaster, true));
    socket.on('admin:cardHide', (...args) => cardEvent('admin:cardHide', args, gameMaster, false));
    socket.on('player:cardShow', (...args) => cardEvent('player:cardShow', args, player, true));
    socket.on('player:cardHide', (...args) => cardEvent('player:cardHide', args, player, false));
  }

  if (io && typeof io.on === 'function') {
    io.on('connection', wire);
    // This extra starts after createIo: sockets that are already there get the handlers too.
    for (const socket of socketsOf(io)) wire(socket);
  }
  // A host without io.on (the phone hub) calls the returned wire(socket) itself.
  return wire;
}

module.exports = register;
module.exports.register = register;
module.exports.sendStatus = sendStatus;
