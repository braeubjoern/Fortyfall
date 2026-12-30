// Reads an exported history (archive.dump) back in. The file may come from anybody: everything is checked and rebuilt
// field by field, and nothing is written before the game master has seen what would be new.
'use strict';

const random = require('./random');
const archive = require('./archive');
const { cleanName } = require('./state');
const { AVATAR_IDS, COLOR_IDS, MAX_PLAYERS, MAX_TEAMS } = require('./limits');
const THEMES = require('../../public/themes.js');

const MAX_GAMES = 20000; // a file is a copy of a history, not an endless list
const ID = /^[0-9a-f]{8}$/;
const HOW = new Set(['concede', 'cmd', 'poison', 'life']);

const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);

// ---------------------------------------------------------------- reading

// What the file holds, cleaned. Whatever does not look right is left out, and nothing here throws.
function read(text) {
  let raw;
  try {
    raw = JSON.parse(text);
  } catch (e) {
    return { error: 'err.importFile' };
  }
  if (!isObj(raw) || raw.app !== 'Fortyfall') return { error: 'err.importFile' };
  if (!Number.isInteger(raw.format) || raw.format < 1) return { error: 'err.importFile' };
  if (raw.format > archive.FORMAT) return { error: 'err.importNewer' }; // a newer file: nothing of it may be read wrong
  if (!Array.isArray(raw.players) || !Array.isArray(raw.games) || raw.games.length > MAX_GAMES || raw.players.length > MAX_GAMES) return { error: 'err.importFile' };
  return { profiles: profiles(raw.players), games: games(raw.games) };
}

// One player of a game, without a profile: a name may be typed, the rest comes from the file.
function playerOf(q) {
  if (!isObj(q) || !Number.isInteger(q.place) || q.place < 1 || q.place > MAX_PLAYERS || !Number.isFinite(q.life)) return null;
  const name = cleanName(q.name);
  const avatar = AVATAR_IDS.has(q.avatar) ? q.avatar : null;
  return {
    profile: name && typeof q.profile === 'string' && ID.test(q.profile) ? q.profile : null,
    name,
    avatar: name ? avatar : null, // a player without a name keeps neither the profile nor the avatar
    color: COLOR_IDS.has(q.color) ? q.color : null,
    theme: THEMES.ids.includes(q.theme) ? q.theme : null,
    team: Number.isInteger(q.team) && q.team >= 1 && q.team <= MAX_TEAMS ? q.team : null,
    place: q.place,
    won: q.won === true,
    how: HOW.has(q.how) ? q.how : null,
    life: q.life,
    hit: Number.isFinite(q.hit) && q.hit >= 0 ? q.hit : 0,
  };
}

// The profiles of the file: the ones of the server, cleaned. A second one of the same id is left out.
function profiles(list) {
  const out = [];
  const seen = new Set();
  for (const x of list) {
    if (!isObj(x) || typeof x.id !== 'string' || !ID.test(x.id) || seen.has(x.id)) continue;
    const name = cleanName(x.name);
    if (!name || !AVATAR_IDS.has(x.avatar) || !COLOR_IDS.has(x.color) || !Number.isFinite(x.createdAt) || !Number.isFinite(x.seenAt)) continue;
    seen.add(x.id);
    out.push({
      id: x.id, name, avatar: x.avatar, color: x.color, theme: THEMES.ids.includes(x.theme) ? x.theme : null,
      createdAt: x.createdAt, seenAt: x.seenAt,
    });
  }
  return out;
}

// The games of the file: one whole game or none, so a game never comes in without its players.
function games(list) {
  const out = [];
  const seen = new Set();
  for (const g of list) {
    if (!isObj(g) || typeof g.id !== 'string' || !ID.test(g.id) || seen.has(g.id)) continue;
    if (!Number.isFinite(g.endedAt) || !Number.isFinite(g.ms) || g.ms < 0) continue;
    const f = g.format;
    if (!isObj(f) || typeof f.id !== 'string' || f.id.length > 80 || typeof f.name !== 'string' || f.name.length > 80) continue;
    if (!Array.isArray(g.players) || g.players.length < 1 || g.players.length > MAX_PLAYERS) continue;
    const players = g.players.map(playerOf);
    if (players.some((q) => !q)) continue;
    seen.add(g.id);
    out.push({ id: g.id, endedAt: g.endedAt, ms: g.ms, format: { id: f.id, name: f.name, life: Number.isFinite(f.life) ? f.life : null }, players });
  }
  return out;
}

// ---------------------------------------------------------------- what would change

// How many players and games of the file are new here, and how many this server has already.
function plan(data) {
  let players = 0;
  let games = 0;
  for (const x of data.profiles) if (!archive.find(x.id)) players += 1;
  const here = new Set(archive.data.games.map((g) => g.id));
  for (const g of data.games) if (!here.has(g.id)) games += 1;
  return { players, games, known: data.profiles.length - players + data.games.length - games };
}

// ---------------------------------------------------------------- merging

// Adds what is new. The keys here stay: the file has none, and a key is the secret of a phone.
function merge(data) {
  const { players, games } = plan(data);
  if (archive.data.profiles.length + players > archive.MAX_PROFILES) return 'err.importFull';
  if (archive.data.games.length + games > MAX_GAMES) return 'err.importFull';

  archive.backup();

  const added = [];
  for (const x of data.profiles) {
    const here = archive.find(x.id);
    if (!here) {
      archive.data.profiles.push({ ...x, key: random.uuid() });
    } else if (x.seenAt > here.seenAt) {
      // the newer look of the file wins, the secret never: a phone of that key keeps working
      Object.assign(here, { name: x.name, avatar: x.avatar, color: x.color, theme: x.theme, seenAt: x.seenAt });
    }
    if (here) here.createdAt = Math.min(here.createdAt, x.createdAt);
  }
  const here = new Set(archive.data.games.map((g) => g.id));
  for (const g of data.games) {
    if (here.has(g.id)) continue;
    archive.data.games.push(g);
    added.push(g);
  }
  archive.data.games.sort((a, b) => a.endedAt - b.endedAt);

  // a profile that is not here any more keeps only its name
  const known = new Set(archive.data.profiles.map((x) => x.id));
  for (const g of added) for (const q of g.players) if (q.profile && !known.has(q.profile)) q.profile = null;

  archive.save();
  return null;
}

module.exports = { read, plan, merge };