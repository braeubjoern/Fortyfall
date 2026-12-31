// What the host (the server or the app) fills before the core is used: the server version, the
// game modes (see gamemodes.js) and features (what the extras offer, for example { cards: true }).
// Read at call time, so the host may set them after loading.
'use strict';

const CUSTOM = { id: 'custom', name: 'Custom life total', life: null };

module.exports = {
  version: '',
  formats: [CUSTOM],
  features: {},
  // What the core asks for the planar deck; filled by the card search.
  planes: () => [],
};
