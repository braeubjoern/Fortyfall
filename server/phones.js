// Phone reachability: remembers when a phone last opened the join page. It proves that phones
// can reach this server, so the help for connecting can show it.
'use strict';

const { isLocalRequest } = require('./network');

let seenAt = 0; // when a phone last opened the join page (0 = never)

// A phone handshake: the play page on a touch screen, and not from the server machine itself.
// A Socket.IO handshake has address and headers, which isLocalRequest takes.
function isPhone(handshake) {
  return Boolean(
    handshake.auth && handshake.auth.page === 'play' && handshake.auth.touch === true &&
    !isLocalRequest(handshake)
  );
}

// Remembers the arrival: true when no phone came yet or the last one was more than a minute ago
// (the state with phoneSeen is then refreshed for the help), false for phones more often.
function arrived(handshake, now = Date.now()) {
  if (!isPhone(handshake)) return false;
  const before = seenAt;
  seenAt = now;
  return before === 0 || now - before > 60000;
}

function lastSeen() {
  return seenAt;
}

module.exports = { arrived, lastSeen };