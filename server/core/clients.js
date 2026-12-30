// Who is connected: sockets of players, and one-time codes that move a player to a new device.
'use strict';

const random = require('./random');
const archive = require('./archive');
const { findPlayer } = require('./state');

// socketId -> playerId, to know who is online
const sockets = new Map();
function connectedCount(playerId) {
  let n = 0;
  for (const pid of sockets.values()) if (pid === playerId) n++;
  return n;
}

// One-time codes that let a new device take over an existing player's seat, or a profile.
// code -> { playerId (or PROFILE + the id of a profile), expires }. Only kept in memory; a server restart invalidates them.
const CLAIM_TTL_MS = 10 * 60 * 1000;
const PROFILE = 'profile:';
const claims = new Map();
function createClaim(playerId) {
  for (const [code, c] of claims) if (c.playerId === playerId || c.expires < Date.now()) claims.delete(code);
  const code = random.claimCode();
  claims.set(code, { playerId, expires: Date.now() + CLAIM_TTL_MS });
  return code;
}
// Whom admin:claimCode is about, { id } of a player or { profile } id: the id for claimLink, or null.
function claimTarget(data) {
  const { id, profile } = data || {};
  if (profile !== undefined) return archive.find(profile) && PROFILE + profile;
  return findPlayer(id) ? id : null;
}
// The answer to admin:claimCode: a link with a new code for the target and its QR code. base: the page to join.
async function claimLink(target, base, qrSvg) {
  const code = createClaim(target);
  const url = `${base}?claim=${code}`;
  return { ok: true, url, code, svg: await qrSvg(url), minutes: CLAIM_TTL_MS / 60000 };
}
// Takes a code (it works once; case, spaces and dashes do not count): the player id, or null if it is unknown
// or expired. For a profile it is PROFILE with the profile's id.
function redeemClaim(code) {
  const key = String(code).toUpperCase().replace(/[\s-]/g, '');
  const claim = claims.get(key);
  claims.delete(key);
  return claim && claim.expires > Date.now() ? claim.playerId : null;
}
function dropClaims(playerId) {
  for (const [code, c] of claims) if (c.playerId === playerId) claims.delete(code);
}

module.exports = { PROFILE, sockets, connectedCount, claims, claimTarget, claimLink, redeemClaim, dropClaims };
