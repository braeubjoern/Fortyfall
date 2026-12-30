// Game modes come from JSON files in gamemodes/ (or GAMEMODES_DIR); invalid files are skipped.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { startServer, admin, call, nextState, joinPlayers } = require('./helpers');
const VL = require('../public/common.js');

test('the bundled game modes are offered in their order, custom last', async () => {
  const srv = await startServer();
  try {
    const gm = await admin(srv);
    const st = await nextState(gm, (s) => Array.isArray(s.formats));
    assert.deepEqual(st.formats.map((f) => f.id), ['commander', 'paupercmd', 'brawl', 'brawlmulti', 'duelcmd', 'oathbreaker', 'life20', 'thg', 'thgcmd', 'lorcana', 'riftbound', 'riftbound2v2', 'fab', 'fabblitz', 'swu', 'custom']);
    const thg = st.formats.find((f) => f.id === 'thg');
    assert.equal(thg.life, 30);
    assert.equal(thg.shared, true);
  } finally {
    await srv.stop();
  }
});

test('GAMEMODES_DIR: own modes, invalid files are skipped with a warning', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fortyfall-modes-'));
  const write = (f, v) => fs.writeFileSync(path.join(dir, f), typeof v === 'string' ? v : JSON.stringify(v));
  write('archenemy.json', { name: 'Archenemy', life: 40, order: 2 });
  write('planechase.json', { name: 'Planechase', life: 20, order: 1 });
  write('teams.json', { name: 'Teams', life: 50, sharedLife: true });
  write('broken.json', '{ "name": ');
  write('nolife.json', { name: 'No life' });
  write('Bad Name.json', { name: 'Bad', life: 20 });
  write('custom.json', { name: 'Not allowed', life: 20 });
  write('notes.txt', 'ignored');
  const srv = await startServer({ env: { GAMEMODES_DIR: dir } });
  try {
    const gm = await admin(srv);
    const st = await nextState(gm, (s) => Array.isArray(s.formats));
    assert.deepEqual(st.formats.map((f) => f.id), ['planechase', 'archenemy', 'teams', 'custom']);
    for (const f of ['broken.json', 'nolife.json', 'Bad Name.json', 'custom.json']) assert.match(srv.log(), new RegExp(`${f} skipped`));
    // A mode from the folder sets life and shared life like the bundled ones.
    await call(gm, 'admin:settings', { format: 'teams' });
    const s2 = await nextState(gm, (s) => s.settings.format === 'teams');
    assert.equal(s2.settings.startingLife, 50);
    assert.equal(s2.settings.sharedLife, true);
    assert.equal((await call(gm, 'admin:settings', { format: 'commander' })).error, 'err.formatUnknown');
  } finally {
    await srv.stop();
  }
});

test('a missing game modes folder leaves only the custom life total', async () => {
  const srv = await startServer({ env: { GAMEMODES_DIR: path.join(os.tmpdir(), 'fortyfall-no-such-folder') } });
  try {
    const gm = await admin(srv);
    const st = await nextState(gm, (s) => Array.isArray(s.formats));
    assert.deepEqual(st.formats.map((f) => f.id), ['custom']);
    assert.match(srv.log(), /Game modes: cannot read/);
  } finally {
    await srv.stop();
  }
});

test('rules of a mode file: invalid goal, steps and parts are skipped', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fortyfall-modes-'));
  const write = (f, v) => fs.writeFileSync(path.join(dir, f), JSON.stringify(v));
  write('goal.json', { name: 'Goal', life: 0, goal: 20, steps: [null, null], parts: { dice: false } });
  write('nogoal.json', { name: 'No goal', life: 0 });
  write('badgoal.json', { name: 'Bad goal', life: 10, goal: 0 });
  write('badsteps.json', { name: 'Bad steps', life: 10, steps: [1, 100] });
  write('badpart.json', { name: 'Bad part', life: 10, parts: { magic: false } });
  write('own-1.json', { name: 'Own id', life: 10 });
  const srv = await startServer({ env: { GAMEMODES_DIR: dir } });
  try {
    const gm = await admin(srv);
    const st = await nextState(gm, (s) => Array.isArray(s.formats));
    assert.deepEqual(st.formats.map((f) => f.id), ['goal', 'custom']);
    const f = st.formats[0];
    assert.deepEqual([f.life, f.goal, 'own' in f], [0, 20, false]);
    await call(gm, 'admin:settings', { format: 'goal' });
    const set = (await nextState(gm, (s) => s.settings.format === 'goal')).settings;
    assert.deepEqual([set.steps, set.parts.dice, set.parts.cmd], [[1, null], false, true]);
    for (const x of ['nogoal', 'badgoal', 'badsteps', 'badpart', 'own-1']) assert.match(srv.log(), new RegExp(`${x}.json skipped`));
  } finally {
    await srv.stop();
  }
});

test('the bundled modes of other games: goal, no Magic parts', async () => {
  const srv = await startServer();
  try {
    const gm = await admin(srv);
    const st = await nextState(gm, (s) => Array.isArray(s.formats));
    const by = (id) => st.formats.find((f) => f.id === id);
    assert.deepEqual([by('lorcana').life, by('lorcana').goal, by('riftbound').goal, by('riftbound2v2').goal, by('riftbound2v2').shared], [0, 20, 8, 11, true]);
    assert.deepEqual([by('fab').life, by('fabblitz').life, by('swu').life], [40, 20, 30]);
    for (const id of ['lorcana', 'riftbound', 'riftbound2v2', 'fab', 'fabblitz', 'swu']) {
      await call(gm, 'admin:settings', { format: id });
      const { parts } = (await nextState(gm, (x) => x.settings.format === id)).settings;
      for (const part of ['cmd', 'tax', 'poison', 'monarch', 'initiative', 'blessing', 'attack', 'drain']) assert.equal(parts[part], false, `${id} ${part}`);
    }
    // Choosing a mode copies all its rules; changing one by hand makes it custom.
    await call(gm, 'admin:settings', { format: 'lorcana' });
    let s = (await nextState(gm, (x) => x.settings.format === 'lorcana')).settings;
    assert.deepEqual([s.startingLife, s.goal, s.steps, s.parts.cmd, s.parts.attack], [0, 20, [1, null], false, false]);
    await call(gm, 'admin:settings', { goal: 15 });
    s = (await nextState(gm, (x) => x.settings.goal === 15)).settings;
    assert.equal(s.format, 'custom');
    assert.equal((await call(gm, 'admin:settings', { goal: 0 })).error, 'err.goalInvalid');
    assert.equal((await call(gm, 'admin:settings', { steps: [1, 500] })).error, 'err.stepsInvalid');
    assert.equal((await call(gm, 'admin:settings', { parts: { magic: true } })).error, 'err.partsInvalid');
    assert.equal((await call(gm, 'admin:settings', { goal: null })).error, 'err.goalNeeded', 'life 0 needs a goal');
    assert.equal((await call(gm, 'admin:settings', { goal: null, startingLife: 40 })).ok, true);
    // A mode and a switch in one message: the other parts come from the mode, not from the settings before.
    await call(gm, 'admin:settings', { parts: { dice: false } });
    await call(gm, 'admin:settings', { format: 'commander', parts: { attack: false } });
    const now = await nextState(gm, (st) => st.settings.format === 'custom' && st.settings.parts.cmd);
    assert.deepEqual([now.settings.parts.dice, now.settings.parts.cmd], [true, true]);
  } finally {
    await srv.stop();
  }
});

test('own modes: save, update, delete, kept over a restart, validated', async () => {
  const s1 = await startServer();
  const gm = await admin(s1);
  await call(gm, 'admin:settings', { startingLife: 25, goal: 7, steps: [2, 10], parts: { dice: false } });
  assert.equal((await call(gm, 'admin:modeSave', { name: '' })).error, 'err.modeName');
  assert.equal((await call(gm, 'admin:modeSave', { name: 'commander (edh)' })).error, 'err.modeName', 'also not a bundled name');
  assert.deepEqual(await call(gm, 'admin:modeSave', { name: 'House rules' }), { ok: true });
  assert.equal((await call(gm, 'admin:modeSave', { name: 'House Rules' })).error, 'err.modeName', 'unique');
  let st = await nextState(gm, (s) => s.formats.some((f) => f.own));
  assert.deepEqual(st.formats.map((f) => f.id).slice(-2), ['own-1', 'custom']);
  const own = st.formats.find((f) => f.id === 'own-1');
  assert.deepEqual([own.name, own.life, own.goal, own.own], ['House rules', 25, 7, true]);
  assert.deepEqual([st.settings.steps, st.settings.parts.dice], [[2, 10], false]);
  assert.equal(st.settings.format, 'own-1', 'saving selects it');
  await call(gm, 'admin:settings', { goal: 9 });
  assert.equal((await nextState(gm, (s) => s.settings.goal === 9)).settings.format, 'custom');
  assert.deepEqual(await call(gm, 'admin:modeUpdate', { id: 'own-1' }), { ok: true });
  assert.equal((await call(gm, 'admin:modeUpdate', { id: 'commander' })).error, 'err.formatUnknown', 'bundled modes stay');
  st = await nextState(gm, (s) => s.formats.some((f) => f.id === 'own-1' && f.goal === 9));
  await call(gm, 'admin:resetAll'); // a new session keeps them
  s1.stop && await new Promise((r) => setTimeout(r, 400));
  assert.ok((await nextState(gm, () => true)).formats.some((f) => f.id === 'own-1'));
  assert.deepEqual(await call(gm, 'admin:modeDelete', { id: 'own-1' }), { ok: true });
  assert.equal((await nextState(gm, (s) => !s.formats.some((f) => f.own))).settings.format, 'custom');
  for (let i = 1; i <= 20; i++) assert.deepEqual(await call(gm, 'admin:modeSave', { name: `M${i}` }), { ok: true });
  assert.equal((await call(gm, 'admin:modeSave', { name: 'One more' })).error, 'err.modeMax');
  await s1.stop();
});

test('match length is no rule of a mode that does not name it', async () => {
  const srv = await startServer();
  try {
    const gm = await admin(srv);
    await call(gm, 'admin:settings', { format: 'duelcmd' });
    await nextState(gm, (x) => x.settings.format === 'duelcmd');
    // Best of 3 and a match time: the mode stays, the rules of the mode are the same.
    assert.deepEqual(await call(gm, 'admin:settings', { opts: { bestOf: 3 } }), { ok: true });
    assert.equal((await nextState(gm, (x) => x.settings.opts.bestOf === 3)).settings.format, 'duelcmd');
    assert.deepEqual(await call(gm, 'admin:settings', { opts: { bestOf: 3, matchTime: 30 } }), { ok: true });
    assert.equal((await nextState(gm, (x) => x.settings.opts.matchTime === 30)).settings.format, 'duelcmd');
    // A rule of the mode changed by hand makes it custom, Best of 3 or not.
    await call(gm, 'admin:settings', { parts: { cmd: true } });
    assert.equal((await nextState(gm, (x) => x.settings.parts.cmd === true)).settings.format, 'custom');
  } finally {
    await srv.stop();
  }
});

test('limits and the rules of the Magic modes', async () => {
  const srv = await startServer();
  try {
    const gm = await admin(srv);
    const [a, b] = await joinPlayers(srv, 2);
    const set = (data) => call(gm, 'admin:settings', data);
    const rules = async (format) => { await set({ format }); const { settings: s } = await nextState(gm, (st) => st.settings.format === format); return [s.startingLife, s.parts.cmd, s.parts.tax, s.cmdLethal]; };
    assert.deepEqual(await rules('brawl'), [25, false, true, 21]);
    assert.deepEqual(await rules('brawlmulti'), [30, false, true, 21]);
    assert.deepEqual(await rules('duelcmd'), [20, false, true, 21]);
    assert.deepEqual(await rules('life20'), [20, false, false, 21]);
    assert.deepEqual(await rules('paupercmd'), [30, true, true, 16]);

    assert.equal((await set({ goal: 10000 })).error, 'err.goalInvalid');
    assert.equal((await set({ steps: [1, 100] })).error, 'err.stepsInvalid');
    assert.equal((await set({ cmdLethal: 0 })).error, 'err.cmdLethalInvalid');
    assert.equal((await set({ steps: [0, 99], startingLife: 9950 })).ok, true, 'life button 1 is off');
    assert.deepEqual((await nextState(gm, (st) => st.settings.startingLife === 9950)).settings.steps, [null, 99]);
    await call(gm, 'admin:start');
    const life = (st) => st.players.find((p) => p.id === a.id).life;
    await call(a.socket, 'player:life', { delta: 99 });
    assert.equal(life(await nextState(gm, (st) => life(st) !== 9950)), 9999, 'no higher');
    await call(a.socket, 'player:undo');
    await nextState(gm, (st) => life(st) === 9950); // only what was added comes off again
    // Pauper Commander's limit still counts.
    await call(gm, 'admin:cmd', { id: a.id, fromId: b.id, delta: 15 });
    assert.equal(VL.winner(await nextState(gm, (st) => VL.cmdValue(st.players[0], b.id) === 15)), null);
    await call(gm, 'admin:cmd', { id: a.id, fromId: b.id, delta: 1 });
    await nextState(gm, (st) => VL.winner(st));
  } finally {
    await srv.stop();
  }
});

test('pause on attack: the switch takes the combat pause away and ends a running one', async () => {
  const srv = await startServer();
  try {
    const gm = await admin(srv);
    await joinPlayers(srv, 2);
    await call(gm, 'admin:settings', { turnTimer: 60 });
    await call(gm, 'admin:start');
    await call(gm, 'admin:table', { action: 'autofill' });
    await call(gm, 'admin:turn', { action: 'fixOrder' });
    await nextState(gm, (st) => st.turn.status === 'confirm');
    await call(gm, 'admin:turn', { action: 'skipConfirm' });
    await nextState(gm, (st) => st.turn.status === 'running');
    assert.equal((await call(gm, 'admin:turn', { action: 'combat' })).ok, true);
    await nextState(gm, (st) => st.turn.combatAt > 0);
    await call(gm, 'admin:settings', { combatPause: false });
    await nextState(gm, (st) => !st.turn.combatAt);
    assert.equal((await call(gm, 'admin:turn', { action: 'combat' })).error, 'err.noTimer');
  } finally {
    await srv.stop();
  }
});
