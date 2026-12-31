// Pure helpers shared by server and pages (public/common.js, public/i18n.js, public/avatars.js).
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const VL = require('../public/common.js');
const I18N = require('../public/i18n.js');
const AVATARS = require('../public/avatars.js');
require('../public/avatar-styles.js');
for (const set of Object.keys(AVATARS.sets)) require(`../public/avatars/${set}.js`);

const player = (id, life, cmd = {}, team = null) => ({ id, name: id, life, cmd, team });

test('isDead: 0 life or 21 commander damage from one commander', () => {
  assert.equal(VL.isDead(player('a', 1)), false);
  assert.equal(VL.isDead(player('a', 0)), true);
  assert.equal(VL.isDead(player('a', -3)), true);
  assert.equal(VL.isDead(player('a', 40, { b: [20, 0], c: [20, 0] })), false);
  assert.equal(VL.isDead(player('a', 40, { b: [21, 0] })), true);
  assert.equal(VL.isDead(player('a', 40, { b: [0, 21] })), true, 'second commander counts on its own');
});

test('isDead: 10 poison eliminates, 9 does not', () => {
  assert.equal(VL.isDead({ ...player('a', 40), poison: 9 }), false);
  assert.equal(VL.isDead({ ...player('a', 40), poison: 10 }), true);
  assert.equal(VL.isDead(player('a', 40)), false, 'players from before poison existed');
});

test('isDead: Two-Headed Giant counts the team poison, 15 eliminates the team', () => {
  const st = (pa, pb) => ({ settings: { sharedLife: true }, players: [{ ...player('a', 30, {}, 1), poison: pa }, { ...player('b', 30, {}, 1), poison: pb }] });
  let s = st(8, 7);
  assert.equal(VL.isDead(s.players[0], s), true);
  assert.equal(VL.isDead(s.players[1], s), true);
  s = st(7, 7);
  assert.equal(VL.isDead(s.players[0], s), false);
  s = st(10, 0);
  assert.equal(VL.isDead(s.players[0], s), false, 'in a team the 10 of one player is not enough');
});

test('winner: the other player wins when one has 10 poison', () => {
  const st = { phase: 'running', players: [{ ...player('a', 40), poison: 10 }, player('b', 3)] };
  assert.equal(VL.winner(st).players[0].id, 'b');
});

test('countersHtml: poison, tax per commander, escaped own counters', () => {
  global.I18N = I18N;
  const p = { ...player('a', 40), poison: 10, tax: [4, 2], partner: true, counters: [{ id: 'c1', name: '<b>x', value: 3 }] };
  const html = VL.countersHtml({ settings: {}, players: [p] }, p);
  assert.match(html, /data-k="poison"/);
  assert.match(html, /ctr-row[^"]*lethal/, 'poison at 10 is marked');
  assert.equal((html.match(/data-k="tax"[^>]*data-d="2"/g) || []).length, 2, 'one tax row per commander');
  assert.match(html, /&lt;b&gt;x/);
  assert.doesNotMatch(html, /<b>x/);
  assert.match(html, /class="ctr-del"[^>]*data-id="c1"/);
  const one = VL.countersHtml({ settings: {}, players: [p] }, { ...p, partner: false });
  assert.equal((one.match(/data-k="tax"[^>]*data-d="2"/g) || []).length, 1);
});

test('countersHtml: in Two-Headed Giant the team poison is shown', () => {
  global.I18N = I18N;
  const a = { ...player('a', 30, {}, 1), poison: 6, tax: [0, 0], counters: [] };
  const b = { ...player('b', 30, {}, 1), poison: 9, tax: [0, 0], counters: [] };
  const html = VL.countersHtml({ settings: { sharedLife: true }, players: [a, b] }, a);
  assert.match(html, /15\/15/, 'team total against the limit');
});

test('changeLabel: life, commander damage with name, poison, tax, counter, GM mark, escaped names', () => {
  global.I18N = I18N;
  const a = { ...player('a', 40), counters: [{ id: 'c1', name: '<i>Energy', value: 2 }] };
  const st = { settings: {}, players: [a, player('b', 40)].map((p, i) => (i ? { ...p, name: 'B<en' } : p)) };
  const e = (o) => ({ id: 'x', pid: 'a', by: 'a', at: 0, ...o });
  assert.equal(VL.changeLabel(st, e({ kind: 'life', delta: -5 })), '\u22125');
  assert.equal(VL.changeLabel(st, e({ kind: 'life', delta: 3 })), '+3');
  assert.equal(VL.changeLabel(st, e({ kind: 'cmd', delta: 3, from: 'b', slot: 1 })), '+3 \u2694 B&lt;en');
  assert.equal(VL.changeLabel(st, e({ kind: 'cmd', delta: -1, from: 'b', slot: 2 })), '\u22121 \u2694 B&lt;en\u00b2');
  assert.equal(VL.changeLabel(st, e({ kind: 'poison', delta: 1 })), '+1 \u2620');
  assert.equal(VL.changeLabel(st, e({ kind: 'tax', delta: 2, slot: 1 })), '+2 ' + I18N.t('ctr.taxShort', { v: '' }).trim());
  assert.equal(VL.changeLabel(st, e({ kind: 'ctr', delta: 1, ctrId: 'c1' })), '+1 &lt;i&gt;Energy');
  assert.equal(VL.changeLabel(st, e({ kind: 'life', delta: -2, by: 'gm' })), '\u22122 \u00b7 ' + I18N.t('chg.gm'));
});

test('changeParts: lead, name and GM mark apart, names escaped', () => {
  global.I18N = I18N;
  const st = { settings: {}, players: [player('a', 40), { ...player('b', 40), name: 'B<en' }] };
  const e = (o) => ({ id: 'x', pid: 'a', by: 'a', at: 0, ...o });
  const gm = ' \u00b7 ' + I18N.t('chg.gm');
  assert.deepEqual(VL.changeParts(st, e({ kind: 'life', delta: -5 })), { lead: '\u22125', name: '', gm: '' });
  assert.deepEqual(VL.changeParts(st, e({ kind: 'cmd', delta: 3, from: 'b', slot: 2, by: 'gm' })), { lead: '+3 \u2694', name: 'B&lt;en\u00b2', gm });
  assert.deepEqual(VL.changeParts(st, e({ kind: 'poison', delta: 1 })), { lead: '+1 \u2620', name: '', gm: '' });
});

test('lastChanges: newest first, own changes only, at most 5', () => {
  const st = { settings: {}, players: [player('a', 12), player('b', 40)], recent: [] };
  for (let i = 1; i <= 7; i++) st.recent.push({ id: 'l' + i, pid: 'a', kind: 'life', delta: -i, by: 'a', at: i });
  st.recent.push({ id: 'o', pid: 'b', kind: 'life', delta: -9, by: 'b', at: 8 });
  const out = VL.lastChanges(st, 'a');
  assert.equal(out.length, 5);
  assert.deepEqual(out.map((x) => x.e.id), ['l7', 'l6', 'l5', 'l4', 'l3']);
  assert.deepEqual(VL.lastChanges(st, 'nobody'), []);
});

test('lastChanges: life total after each change, counted back from the current life', () => {
  const st = { settings: {}, players: [player('a', 36)], recent: [] };
  st.recent = [
    { id: 'l', pid: 'a', kind: 'life', delta: -5, by: 'a', at: 1 }, // 40 -> 35
    { id: 'c', pid: 'a', kind: 'cmd', delta: 4, lost: 2, from: 'b', slot: 1, life: true, by: 'b', at: 2 }, // 35 -> 33
    { id: 'p', pid: 'a', kind: 'poison', delta: 1, by: 'a', at: 3 },
    { id: 'u', pid: 'a', kind: 'life', delta: 3, by: 'a', at: 4 }, // 33 -> 36
  ];
  const out = VL.lastChanges(st, 'a');
  assert.deepEqual(out.map((x) => x.e.id), ['u', 'p', 'c', 'l']);
  assert.deepEqual(out.map((x) => x.life), [36, null, 33, 35]);
  const shared = { settings: { sharedLife: true }, players: st.players, recent: st.recent };
  assert.deepEqual(VL.lastChanges(shared, 'a').map((x) => x.life), [null, null, null, null]);
});

test('rollText: dice and coin each have their own wording, in both languages', () => {
  global.I18N = I18N;
  const st = { players: [{ id: 'a', name: 'A<na' }] };
  try {
    assert.equal(VL.rollText(st, { kind: 'd20', result: 7, by: 'a' }).line, 'A&lt;na rolled: 7');
    assert.equal(VL.rollText(st, { kind: 'coin', result: 'heads', by: 'a' }).line, 'A&lt;na flipped a coin: Heads');
    assert.equal(VL.rollText(st, { kind: 'd6', result: 2, by: 'gone', name: 'B<en' }).line, 'B&lt;en rolled: 2', 'a player who left keeps the name');
    I18N.setLang('de');
    assert.equal(VL.rollText(st, { kind: 'd6', result: 4, by: 'a' }).line, 'A&lt;na würfelt: 4');
    assert.equal(VL.rollText(st, { kind: 'coin', result: 'tails', by: 'a' }).byHtml, 'A&lt;na wirft eine Münze');
  } finally {
    I18N.setLang('en');
  }
});

test('rollLineHtml: spins first, then shows the result for 5 s, at once without animations', () => {
  global.I18N = I18N;
  const roll = { kind: 'd20', result: 7, by: 'a', at: 10000 };
  const st = { players: [{ id: 'a', name: 'Anna' }], settings: {}, roll };
  const text = (html) => html.replace(/<[^>]*>/g, '');
  const line = (r, now, state = st) => VL.rollLineHtml(state, r, now);
  for (const [r, result, picture] of [[roll, '7', 'die die-d20'], [{ ...roll, kind: 'd6', result: 4 }, '4', 'die die-d6'], [{ ...roll, kind: 'coin', result: 'tails' }, 'Tails', 'coin coin-is-tails']]) {
    const by = r.kind === 'coin' ? 'Anna flipped a coin: ' : 'Anna rolled: ';
    const spin = line(r, 10000 + VL.ROLL_SPIN_MS - 1);
    assert.ok(spin.startsWith(`${by}<span class="${picture} mini spin" aria-hidden="true">`), spin.slice(0, 120));
    assert.equal(text(spin), by, 'the result is not told before it has landed');
    assert.equal(line(r, 10000), spin, 'the same HTML while it turns, so the animation is not restarted');
    assert.equal(text(line(r, 10000 + VL.ROLL_SPIN_MS)), by + result);
    assert.doesNotMatch(line(r, 10000 + VL.ROLL_SPIN_MS), /spin/);
    assert.equal(text(line(r, 10000 + VL.ROLL_SPIN_MS + 4999)), by + result);
    assert.equal(line(r, 10000 + VL.ROLL_SPIN_MS + 5000), '');
    assert.equal(text(line(r, 10000, { ...st, settings: { animations: false } })), by + result);
  }
  assert.equal(line(null, 10000), '');
});

test('dieFaces: 6 and 20 faces, opposite ones add up to 7 and 21, and the result is turned to the front', () => {
  for (const [kind, n] of [['d6', 6], ['d20', 20]]) {
    const faces = VL.dieFaces(kind);
    assert.equal(faces.length, n);
    assert.equal(new Set(faces.map((f) => f.center.map((c) => c.toFixed(3)).join())).size, n, 'every face once');
    faces.forEach((f, i) => {
      faces[n - 1 - i].center.forEach((c, x) => assert.ok(Math.abs(c + f.center[x]) < 1e-9, `${kind}: ${i + 1} is opposite ${n - i}`));
      const nums = /class="die-body" style="transform:matrix3d\(([^)]*)\)/.exec(VL.dieHtml(kind, i + 1))[1].split(',').map(Number);
      const turned = [0, 1, 2].map((row) => [0, 1, 2].reduce((s, col) => s + nums[col * 4 + row] * f.axes[2][col], 0));
      assert.ok(Math.abs(turned[2] - 1) < 1e-3, `${kind}: ${i + 1} faces the viewer`);
    });
  }
});

test('cmdValue reads first and second commander', () => {
  const p = player('a', 40, { b: [3, 5] });
  assert.equal(VL.cmdValue(p, 'b'), 3);
  assert.equal(VL.cmdValue(p, 'b', 2), 5);
  assert.equal(VL.cmdValue(p, 'c'), 0);
});

test('winner: last side standing, teams count as one side', () => {
  const st = { phase: 'running', players: [player('a', 10), player('b', 0), player('c', 5)] };
  assert.equal(VL.winner(st), null);
  st.players[2].life = 0;
  assert.equal(VL.winner(st).players[0].id, 'a');
  const teams = { phase: 'running', players: [player('a', 10, {}, 1), player('b', 0, {}, 1), player('c', 0)] };
  assert.equal(VL.winner(teams).team, 1);
  assert.equal(VL.winner({ ...st, phase: 'lobby' }), null);
});

test('esc escapes HTML', () => {
  assert.equal(VL.esc(`<img src=x onerror="a('b')">&`), '&lt;img src=x onerror=&quot;a(&#39;b&#39;)&quot;&gt;&amp;');
});

test('textOn picks a readable text colour', () => {
  assert.equal(VL.textOn('#ffffff'), '#111');
  assert.equal(VL.textOn('#000000'), '#fff');
});

test('tableLayout: at a square table nobody sits at a corner, and two sit opposite', () => {
  const sides = (n) => VL.tableLayout('square', n).map(({ x, y }) => {
    const at = [y === 0.08 && 'top', x === 0.92 && 'right', y === 0.92 && 'bottom', x === 0.08 && 'left'].filter(Boolean);
    assert.equal(at.length, 1);
    const along = at[0] === 'top' || at[0] === 'bottom' ? x : y;
    assert.ok(along > 0.3 && along < 0.7, `${n} seats: ${along} is near a corner`);
    return at[0];
  });
  assert.deepEqual(sides(1), ['top']);
  assert.deepEqual(sides(2), ['top', 'bottom']);
  assert.deepEqual(sides(3), ['top', 'right', 'left']);
  assert.deepEqual(sides(4), ['top', 'right', 'bottom', 'left']);
  assert.deepEqual(sides(5), ['top', 'top', 'right', 'bottom', 'left']);
  assert.deepEqual(sides(6), ['top', 'top', 'right', 'bottom', 'bottom', 'left']);
  assert.deepEqual(sides(7).filter((x) => x === 'left').length, 1);
  assert.equal(sides(8).length, 8);
});

test('tableLayout: n seats inside the table, for every shape', () => {
  for (const shape of ['round', 'rect', 'square']) {
    for (let n = 1; n <= 8; n++) {
      const seats = VL.tableLayout(shape, n);
      assert.equal(seats.length, n, `${shape} ${n}`);
      for (const s of seats) assert.ok(s.x >= 0 && s.x <= 1 && s.y >= 0 && s.y <= 1, `${shape} ${n} ${JSON.stringify(s)}`);
    }
  }
});

test('orderFrom starts with the given player and keeps the seat order', () => {
  const table = { seats: VL.tableLayout('round', 4).map((s, i) => ({ ...s, pid: 'p' + i })) };
  const all = VL.orderFrom({ table }, 'p0');
  assert.equal(all.length, 4);
  const from2 = VL.orderFrom({ table }, all[2]);
  assert.deepEqual(from2, [...all.slice(2), ...all.slice(0, 2)]);
});

test('fmtTime formats minutes, overtime with +', () => {
  assert.equal(VL.fmtTime(65000), '1:05');
  assert.equal(VL.fmtTime(-5000), '+0:05', 'overtime');
});

test('translations: English and German have the same keys and placeholders', () => {
  const src = fs.readFileSync(path.join(__dirname, '../public/i18n.js'), 'utf8');
  const keys = (lang) => {
    const out = new Map();
    const re = /^\s*'([^']+)':\s*(['"`])((?:\\.|(?!\2).)*)\2/gm;
    const block = src.slice(src.indexOf(`const ${lang} = {`), src.indexOf('};', src.indexOf(`const ${lang} = {`)));
    for (const m of block.matchAll(re)) out.set(m[1], [...m[3].matchAll(/\{(\w+)\}/g)].map((x) => x[1]).sort().join());
    return out;
  };
  const en = keys('en'), de = keys('de');
  assert.ok(en.size > 100, 'parsed English keys');
  assert.deepEqual([...en.keys()].filter((k) => !de.has(k)), [], 'missing in German');
  assert.deepEqual([...de.keys()].filter((k) => !en.has(k)), [], 'missing in English');
  for (const [k, ph] of en) assert.equal(de.get(k), ph, `placeholders of ${k}`);
  assert.deepEqual(I18N.ids, ['en', 'de']);
});

test('translations: a key with a .one form is used for 1 only', () => {
  assert.equal(I18N.t('act.start', { n: 1 }), 'Start game (1 player)');
  assert.equal(I18N.t('act.start', { n: 2 }), 'Start game (2 players)');
  assert.equal(I18N.t('con.running', { n: 1 }), 'Game in progress · 1 player');
  assert.equal(I18N.t('con.running', { n: 3 }), 'Game in progress · 3 players');
});

test('every translation key used in the pages exists', () => {
  const pub = path.join(__dirname, '../public');
  const used = new Set();
  for (const f of fs.readdirSync(pub).filter((f) => /\.(html|js)$/.test(f) && f !== 'i18n.js')) {
    const s = fs.readFileSync(path.join(pub, f), 'utf8');
    for (const m of s.matchAll(/data-i18n(?:-html|-placeholder|-title|-aria)?="([^"]+)"/g)) used.add(m[1]);
    for (const m of s.matchAll(/\bt\('([a-zA-Z]+\.[a-zA-Z0-9.]+)'/g)) used.add(m[1]);
  }
  const missing = [...used].filter((k) => I18N.t(k) === k);
  assert.deepEqual(missing, []);
});

test('avatars: 100 for each look, each one a name in English and German', () => {
  assert.deepEqual(Object.keys(AVATARS.sets), require('../public/themes.js').ids);
  for (const [set, ids] of Object.entries(AVATARS.sets)) {
    assert.equal(ids.length, 100, set);
    for (const part of [0, 1]) assert.equal(new Set(ids.map((id) => id.split('-')[part])).size, 100, `${set}: no creature and no thing twice`);
  }
  assert.equal(new Set(AVATARS.ids).size, 400);
  for (const lang of ['en', 'de']) {
    const names = AVATARS.ids.map((id) => AVATARS.name(id, lang));
    assert.equal(new Set(names.map((n) => n.toLowerCase())).size, 400, `${lang} names are unique`);
    for (const [i, n] of names.entries()) {
      assert.ok(Array.from(n).length <= 28, n);
      assert.equal(AVATARS.byName(n.toUpperCase()), AVATARS.ids[i], `${n} leads back to its avatar`);
    }
  }
  assert.equal(AVATARS.name('shark-cello', 'en'), 'Cello Shark');
  assert.equal(AVATARS.name('shark-cello', 'de'), 'Hai mit Cello');
  assert.equal(AVATARS.name('shark-letter', 'de'), '', 'only the drawn combinations exist');
  assert.equal(AVATARS.byName('Somebody'), null);
});

test('hurt avatar below 30 % of the starting life, only while the game runs', () => {
  const st = (phase, life, startingLife = 40) => ({ phase, settings: { startingLife } , players: [] , p: { life, avatar: 'cow-halberd' } });
  assert.equal(VL.isHurt(st('running', 12).p, st('running', 12)), false, '30 % exactly is not below');
  assert.equal(VL.isHurt(st('running', 11).p, st('running', 11)), true);
  assert.equal(VL.isHurt(st('running', 0).p, st('running', 0)), true);
  assert.equal(VL.isHurt(st('running', 5, 20).p, st('running', 5, 20)), true);
  assert.equal(VL.isHurt(st('running', 6, 20).p, st('running', 6, 20)), false);
  assert.equal(VL.isHurt(st('lobby', 5).p, st('lobby', 5)), false, 'not in the lobby');
  const s = st('running', 3);
  assert.equal(VL.avatarSvg(s, s.p), AVATARS.svg('cow-halberd', { hurt: true }));
  s.p.life = 30;
  assert.equal(VL.avatarSvg(s, s.p), AVATARS.svg('cow-halberd'));
});

test('low life: hurt, still in the game, no goal', () => {
  const pl = (life) => ({ life, poison: 0, out: false, counters: [], cmd: {} });
  const st = (phase, startingLife = 40, extra = {}) => ({ phase, settings: { startingLife, parts: {}, ...extra }, players: [] });
  assert.equal(VL.lowLife(pl(12), st('running')), false, '30 % exactly is not low');
  assert.equal(VL.lowLife(pl(11), st('running')), true);
  assert.equal(VL.lowLife(pl(0), st('running')), false, 'at 0 the player is out');
  const poisoned = { phase: 'running', settings: { startingLife: 40, parts: { poison: true } }, players: [] };
  assert.equal(VL.lowLife({ ...pl(11), poison: 10 }, poisoned), false, 'dead by poison is not low');
  assert.equal(VL.lowLife(pl(11), st('lobby')), false, 'not in the lobby');
  assert.equal(VL.lowLife(pl(11), st('running', 40, { goal: 20 })), false, 'with a goal the points count up');
});

test('random pick: the name and its avatar belong together, taken ones are left out', () => {
  const takenAv = AVATARS.ids.slice(0, 190);
  for (let i = 0; i < 50; i++) {
    const { name, avatar } = VL.randomPick('de', [], takenAv);
    assert.equal(AVATARS.name(avatar, 'de'), name);
    assert.ok(!takenAv.includes(avatar));
  }
  const choice = VL.randomAvatars(16, ['shark-cello']);
  assert.equal(new Set(choice).size, 16);
  assert.ok(!choice.includes('shark-cello'));
  // With a look: from its set only, from the others when nothing of it is left.
  for (const [look, set] of Object.entries(AVATARS.sets)) {
    assert.ok(VL.randomAvatars(16, [], look).every((id) => set.includes(id)), look);
    assert.ok(set.includes(VL.randomPick('en', [], [], 28, look).avatar), look);
    assert.equal(VL.randomAvatars(1, set, look).length, 1);
  }
});

test('license notices are up to date with the installed dependencies', () => {
  const { execFileSync } = require('child_process');
  execFileSync(process.execPath, [path.join(__dirname, '../scripts/licenses.mjs'), '--check'], { stdio: 'pipe' });
  const data = require('../public/licenses.json');
  const { version, build } = require('../package.json');
  assert.equal(data.app.version, build ? `${version}pr${build}` : version);
  assert.ok(fs.readFileSync(path.join(__dirname, '../public/licenses.txt'), 'utf8').startsWith(`Fortyfall ${data.app.version}\n`));
  for (const dep of Object.keys(require('../package.json').dependencies)) {
    assert.ok(data.components.some((c) => c.name === dep), `${dep} listed`);
  }
  assert.ok(data.components.every((c) => c.license), 'every component has a license');
});

test('the Fan Content notice of Wizards is word for word on the about page and in the license texts', () => {
  const notice = 'Fortyfall is unofficial Fan Content permitted under the Fan Content Policy. Not approved/endorsed by Wizards. Portions of the materials used are property of Wizards of the Coast. ©Wizards of the Coast LLC.';
  const read = (f) => fs.readFileSync(path.join(__dirname, '../public', f), 'utf8');
  assert.ok(read('about.html').replace(/<[^>]+>/g, '').includes(notice));
  assert.ok(read('licenses.txt').includes(notice));
});

test('random default names: names of avatars, fit the limit, avoid taken names', () => {
  for (const lang of ['en', 'de']) {
    for (let i = 0; i < 300; i++) {
      const n = VL.randomName(lang);
      assert.ok(Array.from(n).length <= 28, n);
      assert.ok(AVATARS.list.some((a) => a[lang] === n), n);
    }
  }
  const taken = [];
  for (let i = 0; i < 8; i++) taken.push(VL.randomName('en', taken));
  assert.equal(new Set(taken.map((n) => n.toLowerCase())).size, 8);
  const other = VL.randomName('xx');
  assert.ok(AVATARS.list.some((a) => a.en === other), 'unknown language falls back to English');
});

test('direct attack: opponents, form limits, block maths, texts', () => {
  global.I18N = I18N;
  I18N.setLang('en');
  const pl = (id, team = null, partner = false) => ({ id, name: id === 'b' ? '<b>Ben</b>' : id, life: 40, cmd: {}, team, partner, color: 'red' });
  const st = (players, settings = {}) => ({ players, palette: [{ id: 'red', hex: '#c00' }], settings: { sharedLife: false, cmdAffectsLife: true, ...settings }, attacks: [] });
  const a = pl('a', 1), b = pl('b', 1), c = pl('c', 2), d = pl('d');

  // Opponents: everybody else; in Two-Headed Giant not the team mate.
  assert.deepEqual(VL.attackTargets(st([a, b, c, d]), a).map((o) => o.id), ['b', 'c', 'd']);
  assert.deepEqual(VL.attackTargets(st([a, b, c, d], { sharedLife: true }), a).map((o) => o.id), ['c', 'd']);
  assert.deepEqual(VL.attackTargets(st([a, b, c, d], { sharedLife: true }), d).map((o) => o.id), ['a', 'b', 'c']);

  // Form: the only opponent is preselected, values stay in range, slot 2 needs two commanders.
  const two = st([a, c]);
  assert.deepEqual(VL.attackForm(two, a, {}), { to: 'c', dmg: 1, cmd: 0, slot: 1, err: '' });
  assert.equal(VL.attackForm(st([a, b, c]), a, {}).to, null, 'no preselection with several opponents');
  assert.equal(VL.attackForm(st([a, b, c], { sharedLife: true }), a, { to: 'b' }).to, 'c', 'a team mate is not kept');
  assert.deepEqual(VL.attackForm(two, a, { to: 'c', dmg: 120, cmd: 200, slot: 2 }), { to: 'c', dmg: 99, cmd: 99, slot: 1, err: '' });
  assert.deepEqual(VL.attackForm(two, a, { to: 'c', dmg: 0, cmd: -1 }), { to: 'c', dmg: 1, cmd: 0, slot: 1, err: '' });
  assert.equal(VL.attackForm(two, { ...a, partner: true }, { slot: 2, cmd: 1 }).slot, 2);
  assert.equal(VL.attackForm(two, { ...a, partner: true }, { slot: 2, cmd: 0 }).slot, 1, 'slot 2 needs a commander part');
  // Eliminated players cannot be attacked.
  assert.deepEqual(VL.attackTargets(st([a, { ...b, life: 0 }, c]), a).map((o) => o.id), ['c']);
  assert.deepEqual(VL.attackTargets(st([a, b, { ...c, poison: 10 }]), a).map((o) => o.id), ['b']);

  // Block: limits and what the confirm costs, with and without "commander damage subtracts life".
  const at = { id: 'x', from: 'a', to: 'b', dmg: 7, cmd: 3, slot: 1 };
  assert.deepEqual(VL.blockForm(at, { block: 9, blockCmd: 9 }), { block: 4, blockCmd: 3, err: '' });
  assert.deepEqual(VL.blockForm(at, { block: -1 }), { block: 0, blockCmd: 0, err: '' });
  assert.deepEqual(VL.blockLoss(st([a, b]), at, { block: 1, blockCmd: 1 }), { life: 5, cmd: 2 });
  assert.deepEqual(VL.blockLoss(st([a, b], { cmdAffectsLife: false }), at, { block: 1, blockCmd: 1 }), { life: 3, cmd: 2 });
  assert.deepEqual(VL.blockLoss(st([a, b]), at, { block: 4, blockCmd: 3 }), { life: 0, cmd: 0 });

  // Texts: the confirm button, the line, names escaped.
  const s = st([a, b]);
  const html = VL.blockDialogHtml(s, at, { block: 1, blockCmd: 1 });
  assert.match(html, /Confirm: −5 life \+2 commander damage/);
  assert.match(html, />a attacks you: 7 damage, 3 of it commander damage\.</);
  assert.match(VL.blockDialogHtml(s, { ...at, from: 'b', to: 'a' }, {}), />&lt;b&gt;Ben&lt;\/b&gt; attacks you/, 'the attacker name is escaped');
  assert.match(VL.blockDialogHtml(s, at, { block: 4, blockCmd: 3 }), />Confirm: no damage</, 'everything blocked');
  assert.doesNotMatch(VL.blockDialogHtml(s, at, {}), /data-blk-act="undo"/, 'no undo by default');
  assert.match(VL.blockDialogHtml(s, at, {}, 'data-act="blk"', { undo: true }), /<button[^>]*data-act="blk"[^>]*data-blk-act="undo">Undo</, 'undo on request');
  assert.equal(VL.attackGone(s, { error: 'err.notPossible' }, 'zzz'), true, 'attack no longer open');
  assert.equal(VL.attackGone({ ...s, attacks: [at] }, { error: 'err.notPossible' }, at.id), false, 'still open: report it');
  assert.equal(VL.attackGone(s, { error: 'err.noAdmin' }, 'zzz'), false, 'other errors are reported');
  assert.match(VL.blockDialogHtml(st([a, b], { cmdAffectsLife: false }), at, { block: 4, blockCmd: 1 }), />Confirm: \+2 commander damage</);
  assert.match(VL.blockDialogHtml(s, at, { block: 0, blockCmd: 3 }), />Confirm: −4 life</, 'no commander part at 0');
  assert.doesNotMatch(VL.blockDialogHtml(s, { ...at, cmd: 0 }, {}), /data-blk="blockCmd"/);
  assert.doesNotMatch(VL.blockDialogHtml(s, { ...at, cmd: 7 }, {}), /data-blk="block"/);
  assert.deepEqual(VL.attackResult(st([{ ...a, life: 40 }, { ...b, life: 20, cmd: { a: [2, 0] } }]), at), ['<b>Ben</b>: 20 → 13 life', 'Commander damage from a: 2 → 5']);
  assert.deepEqual(VL.attackResult(st([a, { ...b, cmd: {} }], { cmdAffectsLife: false }), { ...at, dmg: 3 }), ['Commander damage from a: 0 → 3'], 'no life line when no life is lost');
  assert.equal(VL.attackLine(s, at), 'a → &lt;b&gt;Ben&lt;/b&gt;: 7 (3 commander)');
  assert.equal(VL.attackLine(s, { ...at, cmd: 0 }, 'to'), VL.icon('attack') + '&lt;b&gt;Ben&lt;/b&gt;: 7');
  assert.equal(VL.attackLine(s, { ...at, slot: 2 }, 'from'), 'a: 7 (3 from commander 2)');
  assert.doesNotMatch(VL.attackSheetHtml(s, a, {}), /<b>Ben/, 'the opponent chip is escaped');
  assert.match(VL.attackSheetHtml(st([a, b, c]), a, {}), /data-atk-act="send" disabled/, 'Attack waits for an opponent');
  assert.doesNotMatch(VL.attackSheetHtml(s, { ...a, partner: true }, { cmd: 0 }), /data-atk-slot/);
  assert.match(VL.attackSheetHtml(s, { ...a, partner: true }, { dmg: 3, cmd: 1 }), /data-atk-slot="2"/);
});

test('recap: duration, marker positions, places and escaped names', () => {
  const R = require('../public/recap.js');
  I18N.setLang('en');
  assert.equal(R.duration(20000), '1 min');
  assert.equal(R.duration(59 * 60000), '59 min');
  assert.equal(R.duration(125 * 60000), '2:05 h');
  const ys = R.spread([{ x: 50, y: 0 }, { x: 50, y: 0 }, { x: 52, y: 0 }, { x: 90, y: 0 }], 6, 13).map((m) => m.y);
  assert.deepEqual(ys, [0, 13, 26, 0], 'markers on the same spot move apart, inside the chart');
  const player = (id, name) => ({ id, name, color: 'red', team: 0 });
  const state = {
    settings: { sharedLife: false }, palette: [], players: [player('a', '<b>A'), player('b', 'B')],
    recap: { ms: 60000, points: [{ t: 0, life: { a: 40, b: 40 } }, { t: 30000, life: { a: 40, b: 0 } }], outs: [{ pid: 'b', by: 'a', how: 'cmd', t: 30000 }], hit: { pid: 'b', by: 'a', n: 40 } },
  };
  const html = R.html(state);
  assert.doesNotMatch(html, /<b><b>A/);
  assert.match(html, /by &lt;b&gt;A · commander/);
  assert.equal((html.match(/class="rec-line/g) || []).length, 2);
  assert.equal(R.html({ ...state, recap: null }), '');
  // Two go out together: they share a place, the next one down follows.
  const four = { ...state, phase: 'running', players: ['a', 'b', 'c', 'd'].map((id) => ({ ...player(id, id), life: id === 'a' ? 9 : 0, cmd: {}, poison: 0 })),
    recap: { ...state.recap, outs: [{ pid: 'd', t: 1 }, { pid: 'b', t: 5 }, { pid: 'c', t: 5 }] } };
  assert.deepEqual(R.places(four).map((x) => [x.p.id, x.place]), [['a', 1], ['b', 2], ['c', 2], ['d', 3]]);
});

test('shared device: 8 seats on a large screen, 4 on a phone', () => {
  const vm = require('vm');
  // Loads public/shared.js as the page does, with a window and localStorage of its own.
  const load = (width, height, stored) => {
    const store = new Map(stored ? [['vl-seats', JSON.stringify(stored)]] : []);
    const ctx = {
      URLSearchParams, location: { search: '' }, innerWidth: width, innerHeight: height,
      localStorage: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) },
    };
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(fs.readFileSync(path.join(__dirname, '../public/shared.js'), 'utf8'), ctx);
    return { S: ctx.VLShared, ctx, store };
  };
  const { S } = load(390, 844);
  assert.equal(S.maxSeats(390, 844), 4);
  assert.equal(S.maxSeats(844, 390), 4);
  assert.equal(S.maxSeats(599, 1000), 4, 'shorter side below 600 is a phone');
  assert.equal(S.maxSeats(600, 960), 8);
  assert.equal(S.maxSeats(1366, 1024), 8);
  assert.equal(S.max, undefined, 'the single constant is gone');

  const eight = ['1', '2', '3', '4', '5', '6', '7', '8'];
  const phone = load(390, 844, eight);
  assert.equal(phone.S.seats().length, 8, 'a stored seat is never cut to 4 by a small window');
  assert.equal(phone.S.canAdd(), false);
  assert.equal(phone.S.add(), null);
  assert.equal(phone.store.get('vl-seats'), JSON.stringify(eight), 'the stored list is unchanged');

  const big = load(1024, 768);
  const ids = [];
  for (let i = 0; i < 10; i++) { const id = big.S.add(); if (id) ids.push(id); }
  assert.equal(ids.length, 7, 'one seat is there already, so 7 more fit');
  assert.equal(big.S.seats().length, 8);
  assert.equal(big.S.add(), null, 'the ninth seat is refused');
  big.ctx.innerWidth = 390;
  big.ctx.innerHeight = 844;
  assert.equal(big.S.canAdd(), false, 'a smaller window refuses a seat, the 8 stay');
  assert.equal(big.S.seats().length, 8);
});

test('displayVersion: the build number is added only when the package has one', () => {
  const { displayVersion } = require('../server/config.js');
  assert.equal(displayVersion('0.5.0'), '0.5.0');
  assert.equal(displayVersion('0.5.0', undefined), '0.5.0');
  assert.equal(displayVersion('0.5.0', 72), '0.5.0pr72');
});

test('filesHash: the same content hashes the same, a changed or renamed file changes it', () => {
  const { filesHash } = require('../server/config.js');
  const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'fortyfall-files-'));
  fs.mkdirSync(path.join(dir, 'sub'));
  fs.writeFileSync(path.join(dir, 'a.css'), 'body { color: red; }');
  fs.writeFileSync(path.join(dir, 'sub', 'b.js'), 'x = 1;');
  const first = filesHash(dir);
  assert.equal(filesHash(dir), first, 'the same files hash the same');
  fs.writeFileSync(path.join(dir, 'a.css'), 'body { color: blue; }');
  const changed = filesHash(dir);
  assert.notEqual(changed, first, 'a changed file changes the hash');
  fs.writeFileSync(path.join(dir, 'sub', 'c.js'), 'x = 1;');
  fs.unlinkSync(path.join(dir, 'sub', 'b.js'));
  assert.notEqual(filesHash(dir), changed, 'a renamed file changes the hash');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('attack steppers: ±1 and the larger steps, outer ones first; a tap stays in range', () => {
  global.I18N = I18N;
  const html = VL.attackStepHtml('Damage', 'atk', 'dmg', 3, 1, 99, '', [1, 5]);
  const d = [...html.matchAll(/data-d="(-?\d+)"/g)].map((m) => m[1]);
  assert.deepEqual(d, ['-5', '-1', '1', '5']);
  assert.equal(VL.stepTo(3, { d: -5, min: 1, max: 99 }), 1);
  assert.equal(VL.stepTo(97, { d: 5, min: 1, max: 99 }), 99);
  assert.equal(VL.stepTo(2, { d: 1, min: 0, max: 0 }), 0, 'upper bound wins over a plus step');
  assert.equal([...VL.attackStepHtml('Commander', 'atk', 'cmd', 0, 0, 3, '', [1, 5]).matchAll(/data-d="(-?\d+)"/g)].length, 4, 'a step larger than the range still has its button');
});

test('attack out row: waits for the defender by name, the attacker sends "Send attack"', () => {
  global.I18N = I18N;
  const state = { players: [player('anna', 40), player('ben', 40)], attacks: [{ id: 'x', from: 'anna', to: 'ben', dmg: 3, cmd: 0, cancel: false }] };
  const html = VL.attackOutHtml(state, state.players[0]);
  assert.match(html, /ben: 3</);
  assert.match(html, /Waiting for ben to confirm\./);
  assert.equal(I18N.t('atk.send'), 'Send attack');
});

test('tickTimers: overtime keeps the number and says "Time is up" beside it', () => {
  global.I18N = I18N;
  const el = { textContent: '', classList: { toggle() {} } };
  global.document = { querySelectorAll: (sel) => (sel === '[data-turn-timer]' ? [el] : []) };
  try {
    const state = { phase: 'running', settings: { turnTimer: 60 }, turn: { status: 'running', startedAt: Date.now() - 69500 }, players: [] };
    VL.tickTimers(state, 0);
    assert.match(el.textContent, /^\+0:10 Time is up$/);
    state.turn.startedAt = Date.now() - 10500;
    VL.tickTimers(state, 0);
    assert.equal(el.textContent, '0:50');
  } finally {
    delete global.document;
  }
});

test('shortName: one word stays, a longer name is cut to its first word, a clash keeps the full name', () => {
  const state = { players: [{ id: 'a', name: 'Anna Maria' }, { id: 'b', name: 'Dani' }] };
  assert.equal(VL.shortName(state, state.players[0]), 'Anna…');
  assert.equal(VL.shortName(state, state.players[1]), 'Dani');
  const maxes = { players: [{ id: 'a', name: 'Max A' }, { id: 'b', name: 'Max B' }] };
  assert.equal(VL.shortName(maxes, maxes.players[0]), 'Max A');
  assert.equal(VL.shortName(maxes, maxes.players[1]), 'Max B');
});

test('limits: the pages and the network parts of the phones use the numbers of the server', () => {
  const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
  const expr = (src, name) => src.match(new RegExp(`${name} = ([^;]+);`))[1].trim();
  const times = (s) => s.split('*').reduce((a, b) => a * Number(b.trim()), 1);
  assert.equal(expr(read('server/core/events/archive.js'), 'MAX_IMPORT'), expr(read('public/console-history.js'), 'MAX_IMPORT'));
  const bytes = times(expr(read('server/core/limits.js'), 'MAX_MESSAGE_BYTES'));
  assert.equal(Number(read('mobile/lanserver-android/src/main/kotlin/io/github/braeubjoern/fortyfall/lan/LanNet.kt').match(/val MAX_MESSAGE = (\d+)/)[1]), bytes);
  assert.equal(Number(read('mobile/lanserver-ios/Sources/LanServer/WebSocketHandler.swift').match(/maxMessageBytes = (\d+)/)[1]), bytes);
});
