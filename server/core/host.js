// What the host (the server or the app) fills before the core is used: the server version and the
// game modes (see gamemodes.js). Read at call time, so the host may set them after loading.
'use strict';

const CUSTOM = { id: 'custom', name: 'Custom life total', life: null };

module.exports = { version: '', formats: [CUSTOM] };
