// The History tab of the console (public/console-history.js), run in node:vm with small browser fakes.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'public', 'console-history.js'), 'utf8');
const flush = () => new Promise((resolve) => setImmediate(resolve));
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function game(id) {
  return {
    id, endedAt: Date.UTC(2026, 11, 29), format: { name: 'Commander' }, ms: 3600000,
    players: [
      { place: 1, name: 'Ann', avatar: 'av1', team: null, won: true, how: 'life' },
      { place: 2, name: null, avatar: null, team: null, won: false, how: 'concede' },
      { place: 3, name: '<img src=x onerror=alert(1)>', avatar: null, team: null, won: false, how: null },
    ],
  };
}

// Builds the tab with fakes; `ans` answers the server calls and can be changed by the test.
function setup(history = { ok: true, players: [], games: [], total: 0 }) {
  const els = {};
  const makeEl = (id) => ({
    id, html: '', handlers: {}, contains: () => false, focus() {},
    addEventListener(type, fn) { this.handlers[type] = fn; },
  });
  const clicks = [];
  const copied = [];
  const claims = [];
  const sent = [];
  const ans = {
    history, gameDelete: { ok: true }, export: { ok: true, data: { exportedAt: '2026-12-30T10:00:00.000Z', games: [] } },
    part: { ok: true }, check: { ok: true, players: 2, games: 3, known: 1 }, run: { ok: true },
  };
  const answer = (event) => ({
    'admin:history': ans.history, 'admin:gameDelete': ans.gameDelete, 'admin:historyExport': ans.export,
    'admin:importPart': ans.part, 'admin:importCheck': ans.check, 'admin:importRun': ans.run,
  }[event]);
  const sandbox = {
    window: {},
    document: {
      activeElement: null,
      createElement: () => ({ click() { clicks.push(this); } }),
    },
    VLMorph: (el, html) => { el.html = html; },
    VL: {
      esc, avatarPic: () => '<svg></svg>', scoreText: () => 'score',
      formatName: (f) => f.name, winner: () => null,
    },
    VLRecap: { duration: (ms) => `${ms} ms` },
    I18N: { lang: 'en' },
    Blob: class { constructor(parts, opts) { this.parts = parts; this.opts = opts; } },
    URL: { createObjectURL: (b) => b, revokeObjectURL() {} },
    // The import pauses (60 ms) run at once; other timers (the export's revoke, 60 s) are never run, which is harmless.
    setTimeout: (fn, ms) => { if (ms === 60) queueMicrotask(fn); return 0; },
    navigator: { clipboard: { writeText: async (text) => { copied.push(text); } } },
  };
  vm.createContext(sandbox);
  vm.runInContext(SRC, sandbox, { filename: 'console-history.js' });
  const state = { phase: 'lobby', players: [], app: false };
  const openTabs = [];
  const ctx = {
    openTab: (name, opts) => openTabs.push([name, opts]),
    $: (id) => (els[id] ||= makeEl(id)),
    t: (key, params) => (params ? `${key} ${JSON.stringify(params)}` : key),
    state,
    showClaim: (id, profile) => claims.push([id, profile]),
    // JSON copy: objects made in the vm context have another prototype than the test's own literals.
    send: async (event, data, question) => { sent.push(JSON.parse(JSON.stringify({ event, data, question }))); return answer(event); },
  };
  const make = sandbox.window.VLConsoleTabs.history(ctx);
  const root = els.historyView;
  const click = (dataset) => root.handlers.click({ target: { closest: () => ({ dataset }) } });
  const asked = () => sent.filter((c) => c.event === 'admin:history');
  const fileInput = { clicks: 0, click() { this.clicks++; } };
  const paste = { value: '', focused: 0, focus() { this.focused++; } };
  root.querySelector = (sel) => (sel === '[data-file]' ? fileInput : sel === '#hisPaste' ? paste : null);
  // A file chosen in the file input: the change handler gets it as the target.
  const choose = (text, size = text.length) => {
    const target = { matches: () => true, files: [{ size, text: async () => text }], value: 'x' };
    root.handlers.change({ target });
    return target;
  };
  return { make, root, state, ans, sent, clicks, copied, claims, click, asked, fileInput, paste, choose, openTabs };
}

test('no players and no games: both hints, no export button', async () => {
  const { make, root, state } = setup();
  make.render(state);
  await flush();
  assert.match(root.html, /his\.noPlayers/);
  assert.match(root.html, /his\.noGames/);
  assert.doesNotMatch(root.html, /data-act="export"/);
});

test('player statistics: 33 % with 1 win of 3, no NaN without games, opened row with its buttons', async () => {
  const players = [
    { id: 'p1', name: 'Ann', avatar: 'av1', games: 3, wins: 1, place: 1.5, hit: 7 },
    { id: 'p2', name: 'Bob', avatar: null, games: 0, wins: 0, place: null, hit: null },
  ];
  const { make, root, state, click } = setup({ ok: true, players, games: [], total: 0 });
  make.render(state);
  await flush();
  assert.match(root.html, /33 %/);
  assert.doesNotMatch(root.html, /NaN/);
  assert.equal(root.html.match(/ %/g).length, 1, 'only Ann has a percentage');
  assert.doesNotMatch(root.html, /data-claim="p2"/, 'Bob is not opened');

  click({ row: 'p1' });
  assert.match(root.html, /class="his-stats"/);
  assert.match(root.html, /<dd>3<\/dd>/);
  assert.match(root.html, /<dd>33 %<\/dd>/);
  assert.match(root.html, /data-claim="p1"/);
  assert.match(root.html, /data-del-player="p1"/);
});

test('opened game shows the places, a deleted player as his.gone, and escapes names', async () => {
  const { make, root, state, click } = setup({ ok: true, players: [], games: [game('g1')], total: 1 });
  make.render(state);
  await flush();
  click({ row: 'g1' });
  assert.match(root.html, /<span class="his-place">1<\/span>/);
  assert.match(root.html, /<span class="his-place">2<\/span>/);
  assert.match(root.html, /<b>his\.gone<\/b>/);
  assert.match(root.html, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.doesNotMatch(root.html, /<img src=x/);
});

test('render with the same state asks the server once; a change of phase asks again', async () => {
  const { make, state, asked } = setup();
  make.render(state);
  await flush();
  make.render(state);
  await flush();
  assert.equal(asked().length, 1);
  state.phase = 'running';
  make.render(state);
  await flush();
  assert.equal(asked().length, 2);
});

test('"Show more" asks for 40 games', async () => {
  const { make, state, click, asked } = setup({ ok: true, players: [], games: [game('g1')], total: 50 });
  make.render(state);
  await flush();
  click({ act: 'more' });
  await flush();
  assert.equal(asked().length, 2);
  assert.deepEqual(asked()[1].data, { games: 40 });
});

test('deleting a game asks first and loads again only after yes', async () => {
  const { make, root, state, ans, sent, click, asked } = setup({ ok: true, players: [], games: [game('g1')], total: 1 });
  make.render(state);
  await flush();
  click({ delGame: 'g1' });
  await flush();
  const del = sent.find((c) => c.event === 'admin:gameDelete');
  assert.deepEqual(del.data, { id: 'g1' });
  assert.equal(del.question.text, 'his.deleteGameQ');
  assert.equal(asked().length, 2, 'loads again after yes');

  ans.gameDelete = undefined; // "no" in the question
  click({ delGame: 'g1' });
  await flush();
  assert.equal(sent.filter((c) => c.event === 'admin:gameDelete').length, 2);
  assert.equal(asked().length, 2, 'no load after no');
  assert.match(root.html, /his-list/);
});

test('export without the app: download fortyfall-history-2026-12-30.json', async () => {
  const { make, state, clicks, click, ans } = setup();
  make.render(state);
  await flush();
  click({ act: 'export' });
  await flush();
  assert.equal(clicks.length, 1);
  assert.equal(clicks[0].download, 'fortyfall-history-2026-12-30.json');
  assert.equal(clicks[0].href.parts[0], JSON.stringify(ans.export.data, null, 2));
});

test('export in the app: the text goes to the clipboard and his.copied is shown', async () => {
  const { make, root, state, clicks, copied, click, ans } = setup();
  state.app = true;
  make.render(state);
  await flush();
  click({ act: 'export' });
  await flush();
  assert.equal(clicks.length, 0, 'no download');
  assert.deepEqual(copied, [JSON.stringify(ans.export.data, null, 2)]);
  assert.match(root.html, /his\.copied/);
});

test('the import button is there without data; the paste button only in the app', async () => {
  const { make, root, state, fileInput, click } = setup();
  make.render(state);
  await flush();
  assert.match(root.html, /data-act="import"/);
  assert.doesNotMatch(root.html, /data-act="paste"/);
  click({ act: 'import' });
  assert.equal(fileInput.clicks, 1, 'the import button opens the file input');
  state.app = true;
  make.render(state);
  await flush();
  assert.match(root.html, /data-act="paste"/);
});

test('choosing a file: parts in order, none cut in an emoji, then check and run', async () => {
  const { make, root, state, sent, choose, asked } = setup();
  make.render(state);
  await flush();
  // The emoji is two UTF-16 units: 15999 (high surrogate) and 16000 (low) straddle the first part's border.
  const text = 'a'.repeat(15999) + '😀' + 'b'.repeat(23999);
  assert.equal(text.length, 40000);
  const target = choose(text);
  await flush();
  const parts = sent.filter((c) => c.event === 'admin:importPart');
  assert.deepEqual(parts.map((c) => c.data.n), [0, 1, 2]);
  for (const c of parts) {
    assert.ok(c.data.text.length <= 16000, 'at most 16000 characters');
    const last = c.data.text.charCodeAt(c.data.text.length - 1);
    assert.ok(last < 0xD800 || last > 0xDBFF, 'no part ends with half an emoji');
  }
  assert.equal(parts[0].data.text.length, 15999, 'the first part is one shorter');
  assert.equal(parts.map((c) => c.data.text).join(''), text);
  assert.deepEqual(sent.map((c) => c.event), [
    'admin:history', 'admin:importPart', 'admin:importPart', 'admin:importPart',
    'admin:importCheck', 'admin:importRun', 'admin:history',
  ]);
  const run = sent.find((c) => c.event === 'admin:importRun');
  assert.equal(run.question.text, 'his.importQ {"players":2,"games":3,"known":1}');
  assert.equal(run.question.danger, false);
  assert.match(root.html, /his\.imported/);
  assert.equal(asked().length, 2, 'the history is loaded again');
  assert.equal(target.value, '', 'the same file can be chosen again');
});

test('nothing new: no run, his.importNone is shown', async () => {
  const { make, root, state, ans, sent, choose, asked } = setup();
  ans.check = { ok: true, players: 0, games: 0, known: 4 };
  make.render(state);
  await flush();
  choose('{}');
  await flush();
  assert.equal(sent.filter((c) => c.event === 'admin:importRun').length, 0);
  assert.match(root.html, /his\.importNone/);
  assert.equal(asked().length, 1, 'no load');
});

test('a refused part: no check and no run', async () => {
  const { make, state, ans, sent, choose } = setup();
  ans.part = { error: 'err.importBig' };
  make.render(state);
  await flush();
  choose('{}');
  await flush();
  assert.equal(sent.filter((c) => c.event === 'admin:importCheck').length, 0);
  assert.equal(sent.filter((c) => c.event === 'admin:importRun').length, 0);
});

test('a refused check: no run', async () => {
  const { make, state, ans, sent, choose } = setup();
  ans.check = { error: 'err.importFile' };
  make.render(state);
  await flush();
  choose('{}');
  await flush();
  assert.equal(sent.filter((c) => c.event === 'admin:importRun').length, 0);
});

test('in the app: paste shows the field, pasteOk imports its value, pasteCancel closes it', async () => {
  const { make, root, state, paste, click, sent } = setup();
  state.app = true;
  make.render(state);
  await flush();
  click({ act: 'paste' });
  assert.match(root.html, /id="hisPaste"/);
  assert.equal(paste.focused, 1, 'the field gets the focus');
  click({ act: 'pasteCancel' });
  assert.doesNotMatch(root.html, /id="hisPaste"/);
  assert.equal(sent.filter((c) => c.event.startsWith('admin:import')).length, 0, 'nothing sent on cancel');

  click({ act: 'paste' });
  paste.value = '{"games":[]}';
  click({ act: 'pasteOk' });
  await flush();
  const parts = sent.filter((c) => c.event === 'admin:importPart');
  assert.equal(parts.length, 1);
  assert.equal(parts[0].data.text, '{"games":[]}');
  assert.equal(sent.filter((c) => c.event === 'admin:importRun').length, 1);
  assert.doesNotMatch(root.html, /id="hisPaste"/);
  assert.match(root.html, /his\.imported/);
});

test('a file over 24 MB is neither read nor sent: err.importBig', async () => {
  const { make, root, state, sent } = setup();
  make.render(state);
  await flush();
  let read = 0;
  const target = { matches: () => true, value: 'x', files: [{ size: 24 * 1024 * 1024 + 1, text: async () => { read++; return ''; } }] };
  root.handlers.change({ target });
  await flush();
  assert.equal(read, 0, 'not read');
  assert.equal(sent.filter((c) => c.event.startsWith('admin:import')).length, 0, 'not sent');
  assert.match(root.html, /err\.importBig/);
  assert.equal(target.value, '');
});

test('History links to the transfer fold in the tab System; no link in the app', async () => {
  const { make, root, state, click, openTabs } = setup({ ok: true, players: [], games: [], total: 0 });
  make.render(state);
  await flush();
  assert.match(root.html, /data-key="toTransfer"/);
  assert.match(root.html, /data-act="toTransfer"/);
  click({ act: 'toTransfer' });
  // JSON copy: objects made in the vm context have another prototype than the test's own literals.
  assert.deepEqual(JSON.parse(JSON.stringify(openTabs)), [['system', { focus: 'transfer' }]]);

  state.app = true;
  make.render(state);
  await flush();
  assert.doesNotMatch(root.html, /data-key="toTransfer"/);
});
