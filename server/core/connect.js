// One connection without Socket.IO: the handlers of the game get everything about the host through ctx
// (io, socket, on, broadcast, logEvent, hostSettings). A host passes its own io and socket objects with
// the same few methods (see server/sockets/index.js).
'use strict';

const { store, findPlayer } = require('./state');
const game = require('./game');
const { sockets, dropClaims } = require('./clients');

const CORE = [require('./events/player'), require('./events/admin'), require('./events/table'), require('./events/archive')];

function connect({ io, socket, on, broadcast, logEvent = () => {}, hostSettings = () => ({ apply() {} }), handlers = [] }) {
  const ack = (cb, payload) => typeof cb === 'function' && cb(payload);
  // Console actions: only after the PIN login, and nothing but the restore decision while a
  // saved session waits. The handler returns an error key or nothing; everybody gets the new state.
  const adminOn = (event, handler) => {
    on(event, (data, cb) => {
      if (!socket.data.isAdmin) return ack(cb, { error: 'err.noAdmin' });
      if (store.pendingRestore && event !== 'admin:restore') return ack(cb, { error: 'err.restoreFirst' });
      const err = handler(data || {});
      ack(cb, err ? { error: err } : { ok: true });
      broadcast();
    });
  };
  // Removes a player from the game; their devices are told and go back to the join screen.
  function removePlayer(id) {
    dropClaims(id);
    game.removePlayer(id);
    for (const [sid, pid] of sockets) {
      if (pid === id) {
        sockets.delete(sid);
        io.to(sid).emit('kicked');
      }
    }
  }
  const ctx = {
    io, socket, on, broadcast, logEvent, hostSettings, ack, adminOn, removePlayer,
    currentPlayer: () => findPlayer(sockets.get(socket.id)),
  };
  for (const h of [...CORE, ...handlers]) h(ctx);

  on('disconnect', () => {
    if (sockets.delete(socket.id) || socket.data.isDisplay) broadcast();
  });
}

module.exports = { connect };
