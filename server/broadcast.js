// What clients see: publicState() is the state without secrets (tokens), sent to every client after
// each change by broadcast(), which also saves it.
'use strict';

const { ENV_PIN, MDNS_DEFAULT, MDNS_LOCKED, TV_SERVER, KIND, OWN_URL_DEFAULT, UPDATE_CHECK } = require('./config');
const { store, scheduleSave } = require('./state');
require('./archive'); // reads the known players and the history
const { pinMissing } = require('./pin');
const mdns = require('./mdns');
const update = require('./update');
const { ownAddress } = require('./network');
const { gameView, settle } = require('./core/view');
const phones = require('./phones');

let io = null; // the Socket.IO server, set by attach()
const attach = (server) => { io = server; };

function displayCount() {
  let n = 0;
  for (const s of io.of('/').sockets.values()) if (s.data.isDisplay) n++;
  return n;
}

function publicState() {
  const local = mdns.status();
  return {
    ...gameView(displayCount()),
    localHost: local.host, // e.g. 'fortyfall.local' once claimed (consoles reload the addresses then)
    localName: mdns.localName(), // configured name ('' = off), shown in the console's settings
    localDefault: MDNS_DEFAULT, // from MDNS_NAME (filled in when the name is turned on)
    localLocked: MDNS_LOCKED, // turned off for a container: the console cannot turn it on
    quickplay: !!store.state.settings.quickplay, // the join page offers it (only on a server, not in the phone app)
    tvServer: TV_SERVER, // runs in the Android TV app: no own https address
    kind: KIND, // what kind of machine runs the server: 'tv', 'docker', 'desktop' or 'server'
    ownAddress: ownAddress(), // e.g. 'https://game.example.net' for QR codes and links, '' = the network address
    ownAddressDefault: OWN_URL_DEFAULT, // from the environment (shown as the field's placeholder)
    localError: local.error, // the name could not be published
    update: update.status(), // a newer release: { version, url, container }, else null
    updateFromEnv: !UPDATE_CHECK, // turned off by UPDATE_CHECK: cannot be turned on in the console
    pinSetup: pinMissing(),
    pinFromEnv: !!ENV_PIN, // set by ADMIN_PIN: cannot be changed in the console
    phoneSeen: phones.lastSeen(), // when a phone last opened the join page (0 = never): the help for connecting shows it
  };
}

function broadcast() {
  settle();
  io.emit('state', publicState());
  if (!store.pendingRestore) scheduleSave(); // keep the saved session on disk until the decision
}
mdns.onChange(broadcast);
update.onChange(broadcast);

module.exports = { attach, publicState, broadcast };
