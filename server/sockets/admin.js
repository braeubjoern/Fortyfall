// Console events that belong to the server: PIN login and changes, the action log, the QR code for
// a claim. The game events are in core/events/admin.js; hostSettings() is the server's part of
// admin:settings (name, own address, update check, Quickplay).
'use strict';

const { ENV_PIN, MDNS_LOCKED, mdnsName, ownUrl } = require('../config');
const { store } = require('../state');
const { pinMissing, setPin, tryPin } = require('../pin');
const { claimTarget, claimLink } = require('../core/clients');
const { isLocalRequest, pinFromEnvOnly, plainIp, clientAddress, learnProxy, joinUrl } = require('../network');
const { readLogTail } = require('../log');
const { broadcast, publicState } = require('../broadcast');
const waiting = require('../core/waiting');
const { qrSvg } = require('../http');
const mdns = require('../mdns');
const { checkForUpdate } = require('../update');

// Checks the server's part of admin:settings. Returns { error } or { apply }: apply() makes the change
// and runs after the game settings have been checked.
function hostSettings({ mdnsName: name, publicUrl, updateCheck, quickplay }) {
  const newName = name === undefined || name === null ? name : mdnsName(name); // '' = off, null = back to the default (MDNS_NAME)
  if (newName === null && name !== null) return { error: 'err.mdnsInvalid' };
  if (newName && MDNS_LOCKED) return { error: 'err.mdnsLocked' };
  const newUrl = publicUrl === undefined ? undefined : ownUrl(publicUrl); // '' = back to the default (PUBLIC_URL, ALLOWED_HOSTS)
  if (newUrl === null) return { error: 'err.ownUrlInvalid' };
  return {
    apply() {
      const state = store.state;
      if (name !== undefined) {
        const before = mdns.localName();
        if (newName === null) delete state.settings.mdnsName;
        else state.settings.mdnsName = newName;
        if (mdns.localName() !== before) mdns.restartMdns();
      }
      // Own address for QR codes and links.
      if (newUrl) state.settings.publicUrl = newUrl;
      else if (newUrl === '') delete state.settings.publicUrl;
      if (updateCheck !== undefined) {
        state.settings.updateCheck = !!updateCheck;
        checkForUpdate();
      }
      if (quickplay !== undefined) state.settings.quickplay = !!quickplay;
    },
  };
}

module.exports = ({ io, socket, on, ack }) => {
  // ---------- PIN
  const attempt = (pin) => tryPin(clientAddress(socket.handshake), plainIp(socket.handshake.address), pin);
  on('admin:auth', (data, cb) => {
    const pin = data && data.pin;
    socket.data.isAdmin = false;
    if (pin === undefined || pin === null || pin === '') return ack(cb, { ok: false }); // log out
    const { ok, wait } = attempt(pin);
    if (wait) return ack(cb, { ok: false, error: 'err.pinLocked', params: { s: wait } });
    socket.data.isAdmin = ok;
    if (ok) learnProxy(socket.handshake);
    ack(cb, { ok });
    if (ok) socket.emit('state', { ...publicState(), waitingAction: waiting.current() }); // a waiting action may already be there
  });

  // First start: no PIN yet. Only the server machine itself may set it.
  on('admin:setupPin', (data, cb) => {
    if (!pinMissing()) return ack(cb, { error: 'err.pinExists' });
    if (!isLocalRequest(socket.handshake)) return ack(cb, { error: 'err.pinLocal' });
    if (pinFromEnvOnly()) return ack(cb, { error: 'err.pinEnvFirst' });
    const err = setPin(data && data.pin);
    if (err) return ack(cb, err);
    socket.data.isAdmin = true;
    ack(cb, { ok: true });
    broadcast();
  });

  // Change the PIN in the console: needs the current one (counted like a login attempt). Other
  // consoles that are logged in are logged out and have to use the new PIN.
  on('admin:changePin', (data, cb) => {
    if (!socket.data.isAdmin) return ack(cb, { error: 'err.noAdmin' });
    if (ENV_PIN) return ack(cb, { error: 'err.pinEnv' });
    const { ok, wait } = attempt(data && data.current);
    if (wait) return ack(cb, { error: 'err.pinLocked', params: { s: wait } });
    if (!ok) return ack(cb, { error: 'err.pinCurrent' });
    const err = setPin(data && data.pin);
    if (err) return ack(cb, err);
    for (const s of io.of('/').sockets.values()) {
      if (s !== socket && s.data.isAdmin) {
        s.data.isAdmin = false;
        s.emit('admin:revoked');
      }
    }
    ack(cb, { ok: true });
  });

  // "View log" in the console: the end of the action log (admin only; it holds IP addresses).
  on('admin:log', (_data, cb) => {
    if (!socket.data.isAdmin) return ack(cb, { error: 'err.noAdmin' });
    ack(cb, { ok: true, ...readLogTail() });
  });

  // ---------- players
  // Not via adminOn: it answers with data and changes no shared state.
  on('admin:claimCode', async (data, cb) => {
    if (!socket.data.isAdmin) return ack(cb, { error: 'err.noAdmin' });
    const target = claimTarget(data);
    if (!target) return ack(cb, { error: 'err.playerNotFound' });
    ack(cb, await claimLink(target, joinUrl(socket.handshake.headers.host), qrSvg));
  });
};

module.exports.hostSettings = hostSettings;
