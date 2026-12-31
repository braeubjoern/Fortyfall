// Optional parts (the extras, first the card search): started by server.js only when this folder
// is there. The core must never require anything from here, so the server also starts without it.
'use strict';

const cards = require('./cards/index.js');

const EXTRAS = [{ name: 'cards', start: cards.start }];

function start(ctx, extras = EXTRAS) {
  for (const { name, start: startExtra } of extras) {
    try {
      startExtra(ctx);
    } catch (e) {
      const message = e && e.message ? e.message : e;
      console.warn(`Extra ${name} not started: ${message}`);
    }
  }
}

module.exports = { start };
