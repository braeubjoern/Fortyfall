// Play again on the dashboard of the TV that runs the server itself (Android TV app). There is no PIN on the remote, so it
// only works for the TV itself, and only once a game is won.
'use strict';

const VL = require('../../public/rules');
const { store } = require('../state');
const game = require('../core/game');
const { TV_SERVER } = require('../config');
const { isLocalRequest } = require('../network');

module.exports = ({ on, ack, broadcast, socket }) => {
  on('tv:again', (data, cb) => {
    if (!TV_SERVER || !isLocalRequest(socket.handshake)) return ack(cb, { error: 'err.noAdmin' });
    const { state, pendingRestore } = store;
    if (pendingRestore || state.phase !== 'running' || !VL.winner(state)) return ack(cb, { error: 'err.notRunning' });
    const err = game.startGame();
    ack(cb, err ? { error: err } : { ok: true });
    if (!err) broadcast();
  });
};
