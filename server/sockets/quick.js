// Quickplay from the join page (server/core/quick.js). No PIN is needed, so it only works while nobody has joined, and the
// console can turn it off. The phone app has it on its start screen instead (admin:quick in mobile/host/app.js).
'use strict';

const { store } = require('../state');
const { quickGame } = require('../core/quick');

module.exports = ({ on, ack, broadcast }) => {
  on('player:quick', (data, cb) => {
    const off = !store.pendingRestore && !store.state.settings.quickplay;
    // 'current' is for the phone app's start screen only: the join page starts with the defaults of a mode.
    const r = off ? { error: 'err.quickOff' } : data && data.format === 'current' ? { error: 'err.formatUnknown' } : quickGame(data);
    ack(cb, r);
    if (r.ok) broadcast();
  });
};
