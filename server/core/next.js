// The countdown to the next game after a won one: anybody who joined can start it, anybody can stop it,
// and when it runs out the next game starts by itself. Kept in state.next.
'use strict';

const VL = require('../../public/rules.js');
const { store } = require('./state');

const WAIT_MS = 10000;

const next = { now: () => Date.now(), waitMs: WAIT_MS }; // tests replace them

// A player starts the countdown. Two taps are one countdown, so a second begin keeps the first one.
next.begin = (p, broadcast) => {
  if (!store.state.settings.nextGame) return 'err.nextOff';
  if (store.state.phase !== 'running' || !VL.winner(store.state)) return 'err.notPossible';
  if (store.state.next) return null;
  const mine = store.state.next = { by: p.id, at: next.now() + next.waitMs };
  const timer = setTimeout(() => {
    if (store.state.next !== mine) return; // stopped, or another countdown began
    store.state.next = null;
    if (VL.winner(store.state)) require('./game').startGame();
    broadcast();
  }, next.waitMs);
  if (typeof timer.unref === 'function') timer.unref(); // the phone app has no Node.js
  return null;
};

next.stop = () => { store.state.next = null; };

next.prune = () => {
  if (store.state.next && (!store.state.settings.nextGame || store.state.phase !== 'running' || !VL.winner(store.state))) store.state.next = null;
}; // the win was taken back

module.exports = next;