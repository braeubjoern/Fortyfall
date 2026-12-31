// What stays after a game: the players this server knows (profiles) and the games that were won. A profile is no
// account: the phone keeps a random key, and the server the name, avatar and colour that go with it. The host sets
// archive.data and archive.save (server/archive.js: a file; mobile/host/app.js: the saved text of the phone app).
'use strict';

const random = require('./random');
const VL = require('../../public/rules.js');
const recap = require('./recap');
const { store, cleanName } = require('./state');
const { formatById } = require('./gamemodes');
const { AVATAR_IDS, COLOR_IDS } = require('./limits');

const MAX_PROFILES = 500; // then the ones without a game go, the one not seen for the longest time first
const SHOWN_GAMES = 20;
const FORMAT = 1; // of the exported file, raised when an older version could not read it

// profiles: [{ id, key (secret, only the phone has it too), name, avatar, color, theme, createdAt, seenAt }]
// games, oldest first: [{ id, endedAt, ms, format: { id, name, life }, players: [{ profile: id or null, name, avatar, color,
//   theme, team, place, won, how: how they went out or null, life, hit: the most life one hit of theirs cost }] }]
// The name, avatar and profile of a deleted player are null.
const empty = () => ({ profiles: [], games: [] });
const archive = { data: empty(), save: () => {}, now: () => Date.now() };

const find = (id) => archive.data.profiles.find((x) => x.id === id) || null;
const byKey = (key) => (typeof key === 'string' && key && archive.data.profiles.find((x) => x.key === key)) || null;
const playing = (id) => [...store.state.players, ...store.state.waiting].some((p) => p.profile === id);

// Data read from a file: whatever does not look right is left out.
archive.load = (raw) => {
  const list = (x) => (Array.isArray(x) ? x.filter((y) => y && typeof y === 'object' && typeof y.id === 'string') : []);
  const data = raw && typeof raw === 'object' ? raw : {};
  archive.data = {
    profiles: list(data.profiles).filter((x) => typeof x.key === 'string' && cleanName(x.name) && AVATAR_IDS.has(x.avatar) && COLOR_IDS.has(x.color)),
    games: list(data.games).filter((g) => Array.isArray(g.players) && Number.isFinite(g.endedAt) && Number.isFinite(g.ms)),
  };
};

archive.find = find;
archive.byKey = byKey;
archive.playing = playing;
archive.FORMAT = FORMAT;
archive.MAX_PROFILES = MAX_PROFILES;
archive.backup = () => {}; // the host may keep a copy before an import

// ---------------------------------------------------------------- profiles

// The player who joined is remembered: with the profile of the key, or a new one. Returns the profile. name: as typed,
// without the number a second player of that name gets.
archive.remember = (p, key, name) => {
  let x = byKey(key);
  if (!x) {
    const { profiles } = archive.data;
    x = { id: random.uuid().slice(0, 8), key: random.uuid(), createdAt: archive.now() };
    profiles.push(x);
    if (profiles.length > MAX_PROFILES) {
      const used = new Set(archive.data.games.flatMap((g) => g.players.map((q) => q.profile)));
      const [old] = profiles.filter((y) => y !== x && !used.has(y.id) && !playing(y.id)).sort((a, b) => a.seenAt - b.seenAt);
      if (old) profiles.splice(profiles.indexOf(old), 1);
    }
  }
  p.profile = x.id;
  archive.update(p, name);
  return x;
};

// A remembered player changed name, avatar, colour or look.
archive.update = (p, name) => {
  const x = p.profile && find(p.profile);
  if (!x) return;
  Object.assign(x, { name: name || x.name, avatar: p.avatar, color: p.color, theme: p.theme, seenAt: archive.now() });
  archive.save();
};

// A new phone takes the profile over: the key of the old one no longer works.
archive.rekey = (x) => {
  x.key = random.uuid();
  archive.save();
  return x.key;
};

// Deletes a profile. The games stay, without the name.
archive.forget = (id) => {
  const { profiles, games } = archive.data;
  const at = profiles.findIndex((x) => x.id === id);
  if (at < 0) return false;
  profiles.splice(at, 1);
  for (const q of games.flatMap((g) => g.players)) if (q.profile === id) Object.assign(q, { profile: null, name: null, avatar: null });
  for (const p of store.state.players) if (p.profile === id) p.profile = null;
  archive.save();
  return true;
};

// Games, wins, average place and biggest hit of every profile: a Map by id.
function stats() {
  const all = new Map(archive.data.profiles.map((x) => [x.id, { games: 0, wins: 0, places: 0, hit: 0 }]));
  for (const q of archive.data.games.flatMap((g) => g.players)) {
    const s = all.get(q.profile);
    if (!s) continue;
    s.games += 1;
    if (q.won) s.wins += 1;
    s.places += q.place;
    s.hit = Math.max(s.hit, q.hit || 0);
  }
  return all;
}
const shown = (x, s) => ({
  id: x.id, name: x.name, avatar: x.avatar, color: x.color, theme: x.theme, seenAt: x.seenAt,
  games: s.games, wins: s.wins, place: s.games ? s.places / s.games : null, hit: s.hit,
});

// For a phone: the profiles of its keys, null for one that is not known (any more).
archive.mine = (keys) => {
  const all = stats();
  return keys.map((key) => {
    const x = byKey(key);
    return x && { ...shown(x, all.get(x.id)), playing: playing(x.id) };
  });
};

// ---------------------------------------------------------------- games

function record() {
  const { state } = store;
  const { ms, outs } = recap.summary();
  const hits = recap.hits();
  const { format, ownModes, startingLife } = state.settings;
  const mode = formatById(format, ownModes);
  return {
    id: random.uuid().slice(0, 8),
    endedAt: state.history.endedAt,
    ms,
    format: { id: format, name: mode ? mode.name : format, life: startingLife },
    players: VL.places(state, outs).map(({ p, won, out, place }) => ({
      profile: p.profile, name: p.name, avatar: p.avatar, color: p.color, theme: p.theme, team: p.team,
      place, won, how: out ? out.how : null, life: p.life, hit: hits[p.id] || 0,
    })),
  };
}

// Runs before every broadcast, after recap.track(): a game that is won is recorded once. When an undo reopens it, its
// record goes again. A player who leaves after the end reopens nothing.
archive.track = () => {
  const { state } = store;
  const h = state.history;
  if (!h) return;
  if (h.endedAt && !h.game) {
    const g = record();
    h.game = g.id;
    archive.data.games.push(g);
    archive.save();
  } else if (!h.endedAt && h.game) {
    const at = archive.data.games.findIndex((g) => g.id === h.game);
    if (at < 0 || state.players.length < archive.data.games[at].players.length) return;
    archive.data.games.splice(at, 1);
    h.game = null;
    archive.save();
  }
};

// Deletes one game, or all of them without an id.
archive.drop = (id) => {
  const { games } = archive.data;
  const left = id === undefined ? [] : games.filter((g) => g.id !== id);
  if (left.length === games.length) return false;
  archive.data.games = left;
  archive.save();
  return true;
};

// For the console: every player with statistics, most wins first, and the latest games, newest first.
archive.view = (limit) => {
  const { profiles, games } = archive.data;
  const n = Number.isInteger(limit) && limit > 0 ? limit : SHOWN_GAMES;
  const all = stats();
  return {
    players: profiles.map((x) => shown(x, all.get(x.id))).sort((a, b) => b.wins - a.wins || b.games - a.games || b.seenAt - a.seenAt),
    games: games.slice(-n).reverse(),
    total: games.length,
  };
};

// Everything for a file, without the keys.
archive.dump = () => ({
  app: 'Fortyfall',
  format: FORMAT,
  exportedAt: new Date(archive.now()).toISOString(),
  players: archive.view().players.map((x) => ({ ...x, createdAt: find(x.id).createdAt })),
  games: archive.data.games,
});

module.exports = archive;
