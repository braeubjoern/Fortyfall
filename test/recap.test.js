// The recap of a finished game and the figures of the running one.
'use strict';

const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const { call, nextState, admin, joinPlayers, COLORS, AVATARS } = require('./helpers');
const { startCore } = require('./core-host');

let srv;
before(() => { srv = startCore(); });

// Fresh lobby with the default settings before each test that needs one.
async function reset(gm) {
  await call(gm, 'admin:resetAll');
  await call(gm, 'admin:toLobby');
  await call(gm, 'admin:settings', { format: 'commander', cmdAffectsLife: true, startMode: 'auto', turnTimer: null, parts: { attack: false } });
}

// The recap in process, with its own clock and state.
function recapGame(names, settings = {}) {
  process.env.STATE_FILE ||= require('path').join(require('fs').mkdtempSync(require('path').join(require('os').tmpdir(), 'fortyfall-recap-')), 'state.json');
  const { store, newPlayer, newSession } = require('../server/state');
  const game = require('../server/core/game');
  const recap = require('../server/core/recap');
  const recent = require('../server/core/recent');
  const old = { state: store.state, recap: recap.now, recent: recent.now };
  let now = 1000000;
  recap.now = recent.now = () => now;
  store.state = newSession(store.state);
  Object.assign(store.state.settings, { sharedLife: false, cmdAffectsLife: true, parts: { attack: true }, startingLife: 40, ...settings });
  store.state.players = names.map((name, i) => newPlayer({ name, color: COLORS[i], avatar: AVATARS.ids[i], life: 40 }));
  game.startGame();
  const step = (ms, fn) => { now += ms; if (fn) fn(); game.pruneAttacks(); recap.track(); };
  const restore = () => { store.state = old.state; recap.now = old.recap; recent.now = old.recent; };
  return { store, game, recap, recent, step, restore, players: store.state.players };
}

test('recap: course of the game, who went out how, biggest hit; only once the game is won', () => {
  const g = recapGame(['A', 'B', 'C', 'D']);
  try {
    const [a, b, c, d] = g.players;
    g.step(60000, () => g.game.addLife(b, -5, b.id));
    g.step(1000, () => g.game.addLife(b, -1, b.id)); // same tap series: one point, one hit
    assert.equal(g.recap.summary(), null, 'nothing while the game runs');
    g.step(60000, () => { assert.equal(g.game.attack(a.id, b.id, 34, 0, 1), null); g.game.answerAttack(g.store.state.attacks[0].id, 0, 0, b.id); });
    g.step(60000, () => g.game.changeCmd(c, a.id, 21, 1, c.id));
    g.step(60000, () => g.game.concede(d, true));
    const r = g.recap.summary();
    assert.equal(r.ms, 241000);
    assert.deepEqual(r.points.map((x) => [x.t, x.life[b.id], x.life[c.id]]), [[0, 40, 40], [60000, 34, 40], [121000, 0, 40], [181000, 0, 19]]);
    assert.deepEqual(r.outs, [
      { pid: b.id, how: 'life', by: a.id, t: 121000 },
      { pid: c.id, how: 'cmd', by: a.id, t: 181000 },
      { pid: d.id, how: 'concede', by: null, t: 241000 },
    ]);
    assert.deepEqual(r.hit, { pid: b.id, by: a.id, n: 34 });
    // Taking the last step back reopens the game; the next end counts.
    g.step(60000, () => g.game.concede(d, false));
    assert.equal(g.recap.summary(), null);
    g.step(60000, () => g.game.concede(d, true));
    assert.equal(g.recap.summary().ms, 361000);
    g.game.startGame();
    assert.equal(g.recap.summary(), null, 'a new game starts over');
    assert.equal(g.store.state.history.points.length, 1);
  } finally { g.restore(); }
});

test('recap: undone changes and corrections by the game master are no hits; time the server was off does not count', () => {
  const g = recapGame(['A', 'B']);
  try {
    const [a, b] = g.players;
    g.step(5000, () => g.game.drain(a, 30, 'none'));
    g.step(1000, () => assert.equal(g.recent.undo(a.id), true));
    g.step(5000, () => g.game.addLife(b, -20, 'gm'));
    g.step(5000, () => g.game.drain(a, 2, 'none'));
    g.step(3600000, () => g.recap.resume(1016000)); // saved 16 s into the game, back an hour later
    g.step(4000, () => g.game.addLife(b, -18, 'gm'));
    const r = g.recap.summary();
    assert.deepEqual(r.hit, { pid: b.id, by: a.id, n: 2 });
    assert.equal(r.ms, 20000);
    assert.deepEqual(r.outs.map((o) => [o.how, o.by]), [['life', null]]);
  } finally { g.restore(); }
});

test('stats of the running game: last damage, last life gain and biggest hit', () => {
  const g = recapGame(['A', 'B', 'C']);
  try {
    const [a, b, c] = g.players;
    Object.assign(b, { id: 'b13f9605' }); Object.assign(c, { id: '61382374' }); // digits only: the order must not change
    const none = { damage: null, heal: null, hit: null };
    const facts = () => { const { damage, heal, hit } = g.recap.stats(); return { damage, heal, hit }; };
    assert.deepEqual(facts(), none, 'nothing happened yet');
    g.step(5000, () => { g.game.addLife(b, -9, 'gm'); g.game.addLife(b, 9, 'gm'); });
    assert.deepEqual(facts(), none, 'corrections by the game master do not count');
    g.step(5000, () => { g.game.attack(a.id, b.id, 7, 0, 1); g.game.answerAttack(g.store.state.attacks[0].id, 0, 0, b.id); });
    g.step(5000, () => g.game.drain(a, 2, 'sum'));
    let f = facts();
    assert.deepEqual([f.damage.pids, f.damage.by, f.damage.n], [[b.id, c.id], a.id, 2], 'one drain is one entry');
    assert.deepEqual([f.heal.pids, f.heal.n], [[a.id], 4]);
    assert.deepEqual(f.hit, { pids: [b.id], by: a.id, n: 7 });
    g.step(5000, () => g.game.addLife(c, 3, c.id));
    f = facts();
    assert.deepEqual([f.heal.pids, f.heal.n], [[c.id], 3]);
    g.store.state.phase = 'lobby';
    assert.equal(g.recap.stats(), null);
  } finally { g.restore(); }
});

test('recap: a shared team life falls together; the pages get a limited number of points', () => {
  const g = recapGame(['A', 'B', 'C', 'D'], { sharedLife: true });
  try {
    const [a, b, c, d] = g.players;
    a.team = b.team = 1; c.team = d.team = 2;
    for (let i = 0; i < 400; i++) g.step(4000, () => g.game.addLife(a, i % 2 ? 1 : -1, a.id));
    g.step(4000, () => g.game.drain(a, 40, 'none'));
    const r = g.recap.summary();
    assert.ok(r.points.length <= 151);
    assert.equal(r.points[r.points.length - 1].life[c.id] <= 0, true, 'the last point is kept');
    assert.deepEqual(r.outs.map((o) => [o.pid, o.how, o.by]), [[c.id, 'life', a.id], [d.id, 'life', a.id]]);
  } finally { g.restore(); }
});

test('recap: sent to the pages after the win and gone with the next game', async () => {
  const gm = await admin(srv);
  await reset(gm);
  const [a, b] = await joinPlayers(srv, 2);
  await call(gm, 'admin:start');
  assert.equal((await nextState(gm, (st) => st.phase === 'running')).recap, null);
  await call(b.socket, 'player:concede', { on: true });
  const st = await nextState(gm, (s) => s.recap);
  assert.deepEqual(st.recap.outs.map((o) => [o.pid, o.how]), [[b.id, 'concede']]);
  assert.equal(st.history, undefined);
  assert.equal(st.recap.points[0].life[a.id], 40);
  await call(gm, 'admin:restart');
  await nextState(gm, (s) => s.phase === 'running' && s.recap === null);
});

test('recap of a points game: points instead of life, in English and German', () => {
  const VLRecap = require('../public/recap.js');
  const I18N = require('../public/i18n.js');
  const g = recapGame(['A', 'B'], { startingLife: 0, goal: 20 });
  try {
    const [a, b] = g.players;
    g.step(60000, () => g.game.addLife(a, 5, a.id));
    g.step(60000, () => g.game.concede(b, true));
    g.store.state.recap = g.recap.summary();
    g.store.state.palette = require('../public/themes.js').palette(g.store.state.settings.theme); // as the view sends it
    const en = VLRecap.html(g.store.state);
    assert.match(en, /Points over the game/);
    assert.match(en, /<small>5 points<\/small>/);
    assert.doesNotMatch(en, /Life over the game|life left/);
    I18N.setLang('de');
    try {
      const de = VLRecap.html(g.store.state);
      assert.match(de, /Punkteverlauf/);
      assert.equal(I18N.t('rec.points', { n: 1 }), '1 Punkt');
    } finally { I18N.setLang('en'); }
  } finally { g.restore(); }
});
