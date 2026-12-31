// The real server over Socket.IO, like the phones and the console: joining, logins, own looks, saving and restoring.
// The rules of the game are tested without a network in game.test.js, attack.test.js and recap.test.js.
'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, call, nextState, admin, joinPlayers, COLORS, AVATARS, PIN } = require('./helpers');

let srv;
before(async () => { srv = await startServer(); });
after(() => srv.stop());

// Fresh lobby with the default settings before each test that needs one.
async function reset(gm) {
  await call(gm, 'admin:resetAll');
  await call(gm, 'admin:toLobby');
  await call(gm, 'admin:settings', { format: 'commander', cmdAffectsLife: true, startMode: 'auto', turnTimer: null, parts: { attack: false } });
}
const playerIn = (st, id) => st.players.find((p) => p.id === id);

test('join: validates name, colour and avatar; colours and avatars are unique', async () => {
  const gm = await admin(srv);
  await reset(gm);
  const s = await srv.connect();
  assert.deepEqual(await call(s, 'player:join', { name: '  ', color: 'red', avatar: AVATARS.ids[0] }), { error: 'err.name' });
  assert.deepEqual(await call(s, 'player:join', { name: 'A', color: 'nope', avatar: AVATARS.ids[0] }), { error: 'err.color' });
  assert.deepEqual(await call(s, 'player:join', { name: 'A', color: 'red', avatar: 'nope' }), { error: 'err.avatar' });
  const long = 'x'.repeat(40);
  const r = await call(s, 'player:join', { name: long, color: 'red', avatar: AVATARS.ids[0] });
  assert.ok(r.ok && r.token);
  const st = await nextState(gm, (st) => st.players.length === 1);
  assert.equal(st.players[0].name.length, 28, 'name is cut to 28 characters');
  assert.equal(st.players[0].life, 40);
  assert.equal(st.players[0].token, undefined, 'tokens are never broadcast');

  const t = await srv.connect();
  assert.deepEqual(await call(t, 'player:join', { name: 'B', color: 'red', avatar: AVATARS.ids[1] }), { error: 'err.colorTaken' });
  assert.deepEqual(await call(t, 'player:join', { name: 'B', color: 'blue', avatar: AVATARS.ids[0] }), { error: 'err.avatarTaken' });

  assert.deepEqual(await call(s, 'player:update', { name: 'Anna', color: 'blue' }), { ok: true });
  assert.equal((await nextState(gm, (st) => st.players[0].name === 'Anna')).players[0].color, 'blue');
  assert.deepEqual(await call(s, 'player:leave'), { ok: true });
  await nextState(gm, (st) => st.players.length === 0);
});

test('quickplay: without the PIN, only into an empty lobby, and only while it is switched on', async () => {
  const gm = await admin(srv);
  await reset(gm);
  await call(gm, 'admin:settings', { theme: 'collective', turnTimer: 60, startingLife: 33, startMode: 'manual' });
  const s = await srv.connect();
  const quick = (data) => call(s, 'player:quick', data);
  assert.deepEqual(await quick({ format: 'custom', count: 4 }), { error: 'err.formatUnknown' });
  assert.deepEqual(await quick(null), { error: 'err.formatUnknown' });
  for (const count of [1, 9, '4', 2.5, undefined]) assert.deepEqual(await quick({ format: 'brawl', count }), { error: 'err.notPossible' }, String(count));
  for (const count of [2, 5]) assert.deepEqual(await quick({ format: 'thg', count }), { error: 'err.notPossible' }, `teams of two: ${count}`);

  await call(gm, 'admin:settings', { quickplay: false });
  assert.equal((await nextState(gm, (st) => !st.quickplay)).settings.turnTimer, 60, 'a refused quick game changed nothing');
  assert.deepEqual(await quick({ format: 'brawl', count: 2 }), { error: 'err.quickOff' });
  await call(gm, 'admin:settings', { quickplay: true });

  const [one] = await joinPlayers(srv, 1);
  assert.deepEqual(await quick({ format: 'brawl', count: 2 }), { error: 'err.quickBusy' });
  await call(gm, 'admin:kick', { id: one.id });

  const r = await quick({ format: 'thg', count: 8 });
  assert.ok(r.ok);
  assert.equal(new Set(r.tokens).size, 8);
  const st = await nextState(gm, (st) => st.phase === 'running');
  assert.deepEqual(st.players.map((p) => p.team), [1, 1, 2, 2, 3, 3, 4, 4]);
  for (const k of ['name', 'avatar', 'color']) assert.equal(new Set(st.players.map((p) => p[k])).size, 8, `${k}: all different`);
  assert.ok(st.players.every((p) => p.life === 30));
  assert.equal(st.startRoll.open.length, 8, 'everybody rolls for the start');
  assert.equal(st.table.seats.length, 8);
  assert.equal(st.settings.turnTimer, null);
  assert.equal(st.settings.parts.attack, true);
  assert.equal(st.settings.theme, 'collective', 'the look stays');
  assert.equal(JSON.stringify(st).includes(r.tokens[0]), false, 'tokens go only to the device that asked');
  assert.deepEqual(await quick({ format: 'brawl', count: 2 }), { error: 'err.quickBusy' }, 'not into a running game');
  assert.ok((await call(s, 'player:hello', { token: r.tokens[7] })).ok);
  await call(gm, 'admin:settings', { theme: 'woodcut' });
});

test('the table view starts its own game: only with the logins of everybody who joined, with the defaults of the mode', async () => {
  const gm = await admin(srv);
  await reset(gm);
  await call(gm, 'admin:settings', { turnTimer: 60, startingLife: 33, startMode: 'manual' });
  const [a, b, c] = await joinPlayers(srv, 3);
  const tokens = [a, b, c].map((p) => p.token);
  const start = (data, s = a.socket) => call(s, 'player:startTable', data);
  assert.ok(tokens.every(Boolean));
  assert.deepEqual(await start({ format: 'brawl', tokens: tokens.slice(0, 2) }), { error: 'err.tableOthers' });
  assert.deepEqual(await start({ format: 'brawl', tokens: 'x' }), { error: 'err.tableOthers' });
  assert.deepEqual(await start(null), { error: 'err.tableOthers' });
  assert.deepEqual(await start({ format: 'brawl', tokens }, await srv.connect()), { error: 'err.tableOthers' }, 'not signed in');
  assert.deepEqual(await start({ format: 'custom', tokens }), { error: 'err.formatUnknown' });
  assert.deepEqual(await start({ format: 'thg', tokens }), { error: 'err.notPossible' }, 'teams of two');
  await call(gm, 'admin:settings', { quickplay: false });
  assert.deepEqual(await start({ format: 'brawl', tokens }), { error: 'err.quickOff' });
  await call(gm, 'admin:settings', { quickplay: true });
  const before = await nextState(gm, (st) => st.quickplay);
  assert.equal(before.phase, 'lobby');
  assert.equal(before.settings.turnTimer, 60, 'a refused start changed nothing');
  assert.deepEqual(await start({ format: 'commander', tokens }), { ok: true });
  const st = await nextState(gm, (x) => x.phase === 'running');
  assert.deepEqual(st.players.map((p) => [p.name, p.color, p.life]), before.players.map((p) => [p.name, p.color, 40]));
  assert.equal(st.settings.turnTimer, null);
  assert.equal(st.startRoll.open.length, tokens.length, 'everybody rolls for the start');
  assert.deepEqual(await start({ format: 'commander', tokens }), { error: 'err.running' });
});

test('the table view starts Two-Headed Giant as it is set: players without a team play in pairs', async () => {
  const gm = await admin(srv);
  await reset(gm);
  await call(gm, 'admin:settings', { format: 'thg', startMode: 'auto' });
  const ps = await joinPlayers(srv, 4);
  assert.deepEqual(await call(ps[0].socket, 'player:startTable', { format: 'current', tokens: ps.map((p) => p.token) }), { ok: true });
  const st = await nextState(gm, (x) => x.phase === 'running');
  assert.deepEqual(st.players.map((p) => p.team), [1, 1, 2, 2]);
  await call(gm, 'admin:toLobby');
  await call(gm, 'admin:settings', { format: 'commander' });
});

test('the next game and the end without the game master: only after a win, and only for a device with all seats', async () => {
  const gm = await admin(srv);
  await reset(gm);
  const [a, b] = await joinPlayers(srv, 2);
  const tokens = [a.token, b.token];
  const again = (data, s = a.socket) => call(s, 'player:again', data);
  const win = async () => {
    const { players } = await nextState(gm, (x) => x.phase === 'running' && x.players.every((p) => p.life > 0));
    await call(gm, 'admin:life', { id: players[1].id, value: '0' });
  };
  assert.deepEqual(await again({ tokens }), { error: 'err.notPossible' }, 'in the lobby');
  await call(gm, 'admin:settings', { format: 'brawl' });
  await call(a.socket, 'player:startTable', { format: 'current', tokens });
  assert.equal((await nextState(gm, (x) => x.phase === 'running')).settings.format, 'brawl', 'the rules of the console stay');
  assert.deepEqual(await again({ tokens }), { error: 'err.notPossible' }, 'nobody has won');
  await win();
  assert.deepEqual(await again({ tokens: [a.token] }), { error: 'err.tableOthers' });
  assert.deepEqual(await again(null), { error: 'err.tableOthers' });
  assert.deepEqual(await again({ tokens }, await srv.connect()), { error: 'err.tableOthers' }, 'not signed in');
  assert.deepEqual(await again({ tokens }), { ok: true });
  await win();
  assert.deepEqual(await again({ tokens: [a.token], quit: true }), { error: 'err.tableOthers' });
  assert.deepEqual(await again({ tokens, quit: true }), { ok: true });
  assert.equal((await nextState(gm, (x) => x.phase === 'lobby')).players.length, 0);
});

test('ending a running game: only for a device with all seats, the seats stay in the lobby', async () => {
  const gm = await admin(srv);
  await reset(gm);
  const [a, b] = await joinPlayers(srv, 2);
  const tokens = [a.token, b.token];
  const stop = (data, s = a.socket) => call(s, 'player:again', { stop: true, ...data });
  assert.deepEqual(await stop({ tokens }), { error: 'err.notPossible' }, 'in the lobby');
  await call(a.socket, 'player:startTable', { format: 'current', tokens });
  await nextState(gm, (x) => x.phase === 'running');
  assert.deepEqual(await stop({ tokens: [a.token] }), { error: 'err.tableOthers' });
  assert.deepEqual(await stop(null), { error: 'err.tableOthers' });
  assert.deepEqual(await stop({ tokens }, await srv.connect()), { error: 'err.tableOthers' }, 'not signed in');
  assert.deepEqual(await call(a.socket, 'player:again', { quit: true, tokens }), { error: 'err.notPossible' }, 'quit while running without a winner');
  assert.deepEqual(await stop({ tokens }), { ok: true });
  const st = await nextState(gm, (x) => x.phase === 'lobby');
  assert.equal(st.players.length, 2, 'the seats stay');
  assert.deepEqual(await stop({ tokens }), { error: 'err.notPossible' }, 'the game is over');
  // From this lobby the round can be ended for good: everybody on the device is signed out.
  assert.deepEqual(await call(a.socket, 'player:again', { quit: true, tokens: [a.token] }), { error: 'err.tableOthers' }, 'not with all logins');
  assert.deepEqual(await call(a.socket, 'player:again', { quit: true, tokens }), { ok: true });
  assert.equal((await nextState(gm, (x) => x.phase === 'lobby' && x.players.length === 0)).players.length, 0, 'everybody signed out');
});

test('leaving a running game: the others go on, the last one ends it', async () => {
  const gm = await admin(srv);
  await reset(gm);
  const players = await joinPlayers(srv, 2);
  await call(gm, 'admin:start');
  assert.deepEqual(await call(players[0].socket, 'player:leave'), { ok: true });
  assert.equal((await nextState(gm, (x) => x.players.length === 1)).phase, 'running');
  assert.deepEqual(await call(players[1].socket, 'player:leave'), { ok: true });
  assert.equal((await nextState(gm, (x) => x.players.length === 0)).phase, 'lobby');
});

test('at most 8 players; a late join waits for the next game', async () => {
  const gm = await admin(srv);
  await reset(gm);
  await joinPlayers(srv, 8);
  const ninth = await srv.connect();
  const r = await call(ninth, 'player:join', { name: 'P9', color: COLORS[8], avatar: AVATARS.ids[8] });
  assert.equal(r.error, 'err.maxPlayers');
  await call(gm, 'admin:kick', { id: (await nextState(gm, (st) => st.players.length === 8)).players[7].id });
  assert.deepEqual(await call(gm, 'admin:start'), { ok: true });
  // The game runs: P9 joins anyway and waits for the next one.
  const late = await call(ninth, 'player:join', { name: 'P9', color: COLORS[8], avatar: AVATARS.ids[8] });
  assert.equal(late.error, undefined);
  assert.equal(late.waiting, true);
});

test('reconnect with the token; online flag follows the connection', async () => {
  const gm = await admin(srv);
  await reset(gm);
  const [a] = await joinPlayers(srv, 1);
  a.socket.close();
  await nextState(gm, (st) => playerIn(st, a.id) && !playerIn(st, a.id).connected);
  const again = await srv.connect();
  assert.deepEqual(await call(again, 'player:hello', { token: a.token }), { ok: true, id: a.id });
  await nextState(gm, (st) => playerIn(st, a.id).connected);
  assert.deepEqual(await call(again, 'player:hello', { token: 'wrong' }), { ok: false });
});

test('claim QR: new device takes the seat once, old device is logged out', async () => {
  const gm = await admin(srv);
  await reset(gm);
  const [a] = await joinPlayers(srv, 2);
  await call(gm, 'admin:start');
  const outsider = await srv.connect();
  assert.equal((await call(outsider, 'admin:claimCode', { id: a.id })).error, 'err.noAdmin');
  const r = await call(gm, 'admin:claimCode', { id: a.id });
  assert.ok(r.ok && r.svg.startsWith('<svg'));
  const code = new URL(r.url).searchParams.get('claim');
  const replaced = new Promise((res) => a.socket.once('replaced', res));
  const phone = await srv.connect();
  const c = await call(phone, 'player:claim', { code });
  assert.equal(c.id, a.id);
  assert.notEqual(c.token, a.token);
  await replaced;
  assert.deepEqual(await call(await srv.connect(), 'player:hello', { token: a.token }), { ok: false }, 'old token invalid');
  assert.equal((await call(await srv.connect(), 'player:claim', { code })).error, 'err.claimInvalid', 'single use');
  assert.deepEqual(await call(phone, 'player:life', { delta: -1 }), { ok: true });
});

test('claim codes: 8 readable characters, typed in any case with spaces or dashes; too many wrong tries a minute stop', async () => {
  const gm = await admin(srv);
  await reset(gm);
  const [a, b] = await joinPlayers(srv, 2);
  await call(gm, 'admin:start');
  const r = await call(gm, 'admin:claimCode', { id: a.id });
  assert.match(r.code, /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$/);
  assert.equal(new URL(r.url).searchParams.get('claim'), r.code);
  const typed = ` ${r.code.slice(0, 4).toLowerCase()}-${r.code.slice(4).toLowerCase()} `;
  assert.equal((await call(await srv.connect(), 'player:claim', { code: typed })).id, a.id);
  // Wrong codes within a minute (60 at most, the earlier test may have counted some): then the next try,
  // even a right one, has to wait.
  const r2 = await call(gm, 'admin:claimCode', { id: b.id });
  let error = 'err.claimInvalid', tries = 0;
  while (error === 'err.claimInvalid' && tries < 80) error = (await call(await srv.connect(), 'player:claim', { code: `WRONG${tries++}` })).error;
  assert.equal(error, 'err.tooFast');
  assert.ok(tries > 40 && tries <= 61, `${tries} tries`);
  assert.equal((await call(await srv.connect(), 'player:claim', { code: r2.code })).error, 'err.tooFast');
});

test('game master: edit, set life, kick, back to lobby, reset all', async () => {
  const gm = await admin(srv);
  await reset(gm);
  const [a, b, c] = await joinPlayers(srv, 3);
  assert.deepEqual(await call(gm, 'admin:edit', { id: a.id, name: 'Anna', color: 'lime' }), { ok: true });
  assert.equal((await call(gm, 'admin:edit', { id: a.id, color: COLORS[1] })).error, 'err.colorTaken');
  await call(gm, 'admin:start');
  await call(gm, 'admin:life', { id: a.id, value: 12 });
  await call(gm, 'admin:life', { id: b.id, delta: -7 });
  let st = await nextState(gm, (st) => playerIn(st, a.id).life === 12 && playerIn(st, b.id).life === 33);
  assert.equal(playerIn(st, a.id).name, 'Anna');
  assert.equal(playerIn(st, b.id).life, 33);
  assert.equal((await call(gm, 'admin:life', { id: a.id, value: 'x' })).error, 'err.valueInvalid');

  const kicked = new Promise((res) => c.socket.once('kicked', res));
  await call(gm, 'admin:kick', { id: c.id });
  await kicked;
  await call(gm, 'admin:toLobby');
  st = await nextState(gm, (st) => st.phase === 'lobby');
  assert.deepEqual(st.players.map((p) => p.life), [40, 40]);

  const out = new Promise((res) => a.socket.once('kicked', res));
  await call(gm, 'admin:resetAll');
  await out;
  assert.equal((await nextState(gm, (st) => st.players.length === 0)).players.length, 0);
});

test('settings: formats set the life total, a different total makes it custom', async () => {
  const gm = await admin(srv);
  await reset(gm);
  await call(gm, 'admin:settings', { format: 'life20' });
  let st = await nextState(gm, (st) => st.settings.format === 'life20');
  assert.equal(st.settings.startingLife, 20);
  await call(gm, 'admin:settings', { startingLife: 33 });
  st = await nextState(gm, (st) => st.settings.startingLife === 33);
  assert.equal(st.settings.format, 'custom');
  assert.equal((await call(gm, 'admin:settings', { format: 'standard' })).error, 'err.formatUnknown');
  assert.equal((await call(gm, 'admin:settings', { startingLife: 'abc' })).error, 'err.lifeInvalid');
  assert.equal((await call(gm, 'admin:settings', { language: 'xx' })).error, 'err.languageUnknown');
  assert.equal((await call(gm, 'admin:settings', { language: 'de', theme: 'xx' })).error, 'err.themeUnknown');
  st = gm.last.settings;
  assert.equal((await call(gm, 'admin:settings', { startingLife: 25, turnTimer: 60, language: 'de', publicUrl: 'a b' })).error, 'err.ownUrlInvalid');
  assert.equal((await call(gm, 'admin:settings', { language: 'de', format: 'commander', startingLife: 'abc' })).error, 'err.lifeInvalid');
  await call(gm, 'admin:settings', { startMode: 'manual' }); // brings a new state
  const after = await nextState(gm, (x) => x.settings.startMode === 'manual');
  assert.deepEqual({ ...after.settings, startMode: st.startMode }, st, 'a refused message changes nothing');
  await call(gm, 'admin:settings', { startMode: st.startMode });
  assert.deepEqual(await call(gm, 'admin:settings', { language: 'de' }), { ok: true });
  await call(gm, 'admin:settings', { language: 'en' });
});

test('state: players go out with all their fields except the login token', async () => {
  const gm = await admin(srv);
  await reset(gm);
  const [a] = await joinPlayers(srv, 1);
  const st = await nextState(gm, (st) => st.players.length === 1);
  assert.deepEqual(Object.keys(playerIn(st, a.id)).sort(),
    ['avatar', 'blessing', 'cmd', 'color', 'conceded', 'connected', 'counters', 'energy', 'experience', 'id', 'life', 'name', 'out', 'partner', 'poison', 'tax', 'team', 'theme']);
});

test('players choose their own look, until the game master switches it off', async () => {
  const gm = await admin(srv);
  await reset(gm);
  await call(gm, 'admin:settings', { theme: 'woodcut', playerThemes: true });
  const s = await srv.connect();
  const join = { name: 'Ada', color: 'red', avatar: AVATARS.ids[0] };
  for (const theme of ['unknown', 5, {}]) assert.deepEqual(await call(s, 'player:join', { ...join, theme }), { error: 'err.themeUnknown' });
  const { id } = await call(s, 'player:join', { ...join, theme: 'fantasy' });
  const themeIs = (theme) => nextState(gm, (st) => st.players.length === 1 && playerIn(st, id).theme === theme);
  await themeIs('fantasy');
  assert.deepEqual(await call(s, 'player:update', { name: 'Eve', theme: 'unknown' }), { error: 'err.themeUnknown' });
  assert.equal(playerIn(gm.last, id).name, 'Ada', 'a refused change changed nothing');
  await call(gm, 'admin:settings', { playerThemes: false });
  assert.equal((await themeIs(null)).settings.playerThemes, false);
  await call(gm, 'admin:settings', { playerThemes: true });
  await themeIs('fantasy');
  await call(s, 'player:update', { theme: 'woodcut' }); // the look of the game: follows its setting again
  await themeIs(null);
});

test('restart: the saved session can be continued', async () => {
  const s1 = await startServer();
  const gm = await admin(s1);
  const [a] = await joinPlayers(s1, 2);
  await call(gm, 'admin:start');
  await call(a.socket, 'player:life', { delta: -5 });
  await nextState(gm, (st) => playerIn(st, a.id).life === 35);
  await s1.stop();

  const s2 = await startServer({ dir: s1.dir });
  try {
    const gm2 = await admin(s2);
    assert.deepEqual(gm2.last.restore.players, ['P1', 'P2']);
    const phone = await s2.connect();
    assert.deepEqual(await call(phone, 'player:hello', { token: a.token }), { ok: false, pending: true });
    assert.deepEqual(await call(gm2, 'admin:restore', { restore: true }), { ok: true });
    const st = await nextState(gm2, (st) => !st.restore && st.players.length === 2);
    assert.equal(st.phase, 'running');
    assert.equal(playerIn(st, a.id).life, 35);
    assert.deepEqual(await call(phone, 'player:hello', { token: a.token }), { ok: true, id: a.id });
  } finally {
    await s2.stop();
  }
});

test('update: a saved session with another structure is not restored, settings are kept', async () => {
  const s1 = await startServer();
  const gm = await admin(s1);
  await call(gm, 'admin:settings', { format: 'brawl' });
  await joinPlayers(s1, 2);
  await call(gm, 'admin:start');
  await s1.stop();
  const file = require('path').join(s1.dir, 'state.json');
  const saved = JSON.parse(require('fs').readFileSync(file, 'utf8'));
  assert.equal(saved.version, require('../package.json').version, 'the state records its version');
  saved.version = '0.0.1';
  saved.schema = 0;
  delete saved.settings.parts.attack; // a setting the old version did not have
  saved.settings.theme = 'gone'; // a theme that no longer exists
  require('fs').writeFileSync(file, JSON.stringify(saved));

  const s2 = await startServer({ dir: s1.dir });
  try {
    const gm2 = await admin(s2);
    const st = gm2.last;
    assert.equal(st.restore, null, 'no restore offered');
    assert.equal(st.players.length, 0);
    assert.equal(st.phase, 'lobby');
    assert.equal(st.settings.format, 'brawl', 'settings kept');
    assert.equal(st.settings.parts.attack, true, 'a setting the old version did not have gets its default');
    assert.equal(st.settings.theme, 'woodcut', 'an unknown theme falls back');
    assert.equal(st.version, require('../package.json').version);
    assert.match(s2.log(), /from version 0\.0\.1.*starting a new session/);
  } finally {
    await s2.stop();
  }
});

test('update: a running game goes on under a new version when its structure is the same', async () => {
  const s1 = await startServer();
  const [a] = await joinPlayers(s1, 2);
  await call(await admin(s1), 'admin:start');
  await call(a.socket, 'player:life', { delta: -5 });
  await s1.stop();
  const file = require('path').join(s1.dir, 'state.json');
  const saved = JSON.parse(require('fs').readFileSync(file, 'utf8'));
  require('fs').writeFileSync(file, JSON.stringify({ ...saved, version: '0.0.1' }));
  const s2 = await startServer({ dir: s1.dir });
  try {
    const gm = await admin(s2);
    assert.equal(gm.last.restore.players.length, 2, 'offered');
    await call(gm, 'admin:restore', { restore: true });
    const st = await nextState(gm, (st) => !st.restore && st.players.length === 2);
    assert.equal(playerIn(st, a.id).life, 35);
    const phone = await s2.connect();
    assert.equal((await call(phone, 'player:hello', { token: a.token })).ok, true, 'the login is still valid');
  } finally {
    await s2.stop();
  }
});

test('restore: open attacks are saved and restored', async () => {
  const s1 = await startServer();
  const gm = await admin(s1);
  const [a, b] = await joinPlayers(s1, 2);
  await call(gm, 'admin:settings', { parts: { attack: true } });
  await call(gm, 'admin:start');
  await call(a.socket, 'player:attack', { to: b.id, dmg: 3, cmd: 0, slot: 1 });
  await nextState(gm, (st) => st.attacks.length === 1);
  await s1.stop();
  const file = require('path').join(s1.dir, 'state.json');
  const saved = JSON.parse(require('fs').readFileSync(file, 'utf8'));
  assert.equal(saved.attacks.length, 1, 'open attacks are saved');
  const s2 = await startServer({ dir: s1.dir });
  try {
    const gm2 = await admin(s2);
    await call(gm2, 'admin:restore', { restore: true });
    const st = await nextState(gm2, (st) => !st.restore && st.players.length === 2);
    assert.equal(st.attacks.length, 1, 'restored with the open attack');
  } finally { await s2.stop(); }

});

test('look: every page brings the look of the server, and a saved look stays after an update', async () => {
  const s1 = await startServer();
  const look = async (s, url) => (await fetch(s.url + url)).headers.get('set-cookie');
  assert.match(await look(s1, '/play'), /^vl-theme=woodcut;/, 'the default of a new server');
  assert.equal(await look(s1, '/css/play.css'), null, 'only pages');
  await call(await admin(s1), 'admin:settings', { theme: 'fantasy' });
  await s1.stop();
  const file = require('path').join(s1.dir, 'state.json');
  const saved = JSON.parse(require('fs').readFileSync(file, 'utf8'));
  saved.version = '0.0.1';
  require('fs').writeFileSync(file, JSON.stringify(saved));
  const s2 = await startServer({ dir: s1.dir });
  try {
    for (const url of ['/', '/play', '/dash', '/admin', '/about']) assert.match(await look(s2, url), /^vl-theme=fantasy;/, url);
    assert.equal((await admin(s2)).last.settings.theme, 'fantasy');
  } finally {
    await s2.stop();
  }
});

test('rules: Quickplay and the direct start apply the whole mode', async () => {
  const gm = await admin(srv);
  await reset(gm);
  const s = await srv.connect();
  assert.equal((await call(s, 'player:quick', { format: 'riftbound2v2', count: 4 })).ok, true);
  const st = await nextState(gm, (x) => x.phase === 'running' && x.settings.format === 'riftbound2v2');
  assert.deepEqual([st.settings.goal, st.settings.steps, st.settings.parts.cmd, st.settings.parts.attack, st.settings.sharedLife], [11, [1, null], false, false, true]);
  assert.ok(st.players.every((p) => p.life === 0 && p.team));
  await call(gm, 'admin:toLobby');
  const [p] = await joinPlayers(srv, 0);
  assert.equal(p, undefined);
});

test('names: a name another player has gets " 2", " 3" on join, rename and edit; the own name stays', async () => {
  const gm = await admin(srv);
  await reset(gm);
  const join = async (name, i) => {
    const s = await srv.connect();
    assert.ok((await call(s, 'player:join', { name, color: COLORS[i], avatar: AVATARS.ids[i] })).ok);
    return s;
  };
  const players = (n) => nextState(gm, (st) => st.players.length === n).then((st) => st.players);
  const a = await join('Ann', 0);
  const b = await join('ann', 1);
  const c = await join('Ann', 2);
  assert.deepEqual((await players(3)).map((p) => p.name), ['Ann', 'ann 2', 'Ann 3'], 'join: the case is ignored');
  await join('y'.repeat(28), 3);
  await join('y'.repeat(28), 4);
  assert.equal((await players(5))[4].name, 'y'.repeat(26) + ' 2', 'the base is cut so the length holds');
  assert.deepEqual(await call(a, 'player:update', { name: 'Ann' }), { ok: true });
  assert.equal((await players(5))[0].name, 'Ann', 'an unchanged own name stays');
  assert.deepEqual(await call(c, 'player:update', { name: 'ann' }), { ok: true });
  assert.equal((await nextState(gm, (st) => st.players[2].name === 'ann 3')).players[2].name, 'ann 3');
  const id = (await players(5))[2].id;
  await call(gm, 'admin:edit', { id, name: 'Ann' });
  assert.equal((await nextState(gm, (st) => st.players[2].name === 'Ann 3')).players[2].name, 'Ann 3', 'the game master: the own name is not counted');
  assert.deepEqual(await call(b, 'player:update', { name: 'Bea' }), { ok: true });
});

test('update: a refused colour changes no name', async () => {
  const gm = await admin(srv);
  await reset(gm);
  const [a, b] = await joinPlayers(srv, 2);
  assert.deepEqual(await call(a.socket, 'player:update', { name: 'Zed', color: COLORS[1] }), { error: 'err.colorTaken' });
  assert.deepEqual(await call(a.socket, 'player:update', { avatar: AVATARS.ids[2] }), { ok: true });
  const st = await nextState(gm, (st) => playerIn(st, a.id).avatar === AVATARS.ids[2]);
  assert.equal(playerIn(st, a.id).name, 'P1', 'the name is unchanged');
  assert.equal(playerIn(st, a.id).color, COLORS[0]);
  assert.equal(playerIn(st, b.id).name, 'P2');
});

test('kick: the last player of a running game goes back to the lobby', async () => {
  const gm = await admin(srv);
  await reset(gm);
  const [a] = await joinPlayers(srv, 1);
  await call(gm, 'admin:start');
  await nextState(gm, (st) => st.phase === 'running');
  assert.deepEqual(await call(gm, 'admin:kick', { id: a.id }), { ok: true });
  assert.equal((await nextState(gm, (st) => st.phase === 'lobby')).players.length, 0);
});

test('settings: a rule that puts every player out in a running game is refused', async () => {
  const gm = await admin(srv);
  await reset(gm);
  const [a, b] = await joinPlayers(srv, 2);
  await call(gm, 'admin:settings', { parts: { cmd: true }, cmdLethal: 21 });
  await call(gm, 'admin:start');
  await nextState(gm, (st) => st.phase === 'running');
  await call(gm, 'admin:cmd', { id: a.id, fromId: b.id, delta: 12, slot: 1 });
  await call(gm, 'admin:cmd', { id: b.id, fromId: a.id, delta: 12, slot: 1 });
  await nextState(gm, (st) => (playerIn(st, a.id).cmd[b.id] || [])[0] === 12 && (playerIn(st, b.id).cmd[a.id] || [])[0] === 12);
  assert.deepEqual(await call(gm, 'admin:settings', { cmdLethal: 10 }), { error: 'err.nobodyLeft' });
  assert.equal((await nextState(gm, (st) => st.settings.cmdLethal === 21)).settings.cmdLethal, 21, 'the refused rule changed nothing');
  await call(gm, 'admin:cmd', { id: b.id, fromId: a.id, delta: -12, slot: 1 });
  await nextState(gm, (st) => !(playerIn(st, b.id).cmd[a.id] || [])[0]);
  assert.ok(!(await call(gm, 'admin:settings', { cmdLethal: 10 })).error, 'one player still in: the rule is allowed');
  assert.equal((await nextState(gm, (st) => st.settings.cmdLethal === 10)).settings.cmdLethal, 10);
  await call(gm, 'admin:settings', { cmdLethal: 21 });
  await nextState(gm, (st) => st.settings.cmdLethal === 21);
});
