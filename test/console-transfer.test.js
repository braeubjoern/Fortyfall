// The transfer fold of the console tab System (public/console-transfer.js), run in node:vm with small browser fakes.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'public', 'console-transfer.js'), 'utf8');
const flush = () => new Promise((resolve) => setImmediate(resolve));
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Builds the fold with fakes; `ans` answers the server calls and can be changed by the test.
function setup() {
  const els = {};
  const makeEl = (id) => ({
    id, html: '', handlers: {},
    addEventListener(type, fn) { this.handlers[type] = fn; },
  });
  const ans = {
    open: { ok: true, pin: '123456', ms: 300000 }, close: { ok: true },
    find: { ok: true, servers: [] }, prepare: { ok: true, players: 1, games: 2, known: 0 }, transfer: { ok: true },
  };
  const socketOn = {};
  const sandbox = {
    window: {},
    VLMorph: (el, html) => { el.html = html; },
    VL: { esc },
    I18N: { lang: 'en' },
  };
  vm.createContext(sandbox);
  vm.runInContext(SRC, sandbox, { filename: 'console-transfer.js' });
  const state = { phase: 'lobby', app: false, kind: 'server' };
  const sent = [];
  const answer = (event) => ({
    'admin:transferOpen': ans.open, 'admin:transferClose': ans.close, 'admin:transferFind': ans.find,
    'admin:transferPrepare': ans.prepare, 'admin:transferRun': ans.transfer,
  }[event]);
  const ctx = {
    $: (id) => (els[id] ||= makeEl(id)),
    t: (key, params) => (params ? `${key} ${JSON.stringify(params)}` : key),
    state,
    socket: { on: (ev, fn) => { socketOn[ev] = fn; } },
    send: async (event, data, question) => { sent.push(JSON.parse(JSON.stringify({ event, data, question }))); return answer(event); },
  };
  const view = makeEl('transferView');
  els.transferView = view;
  const fields = { hisAddr: { value: '', focus() { this.focused = true; } }, hisPin: { value: '', focus() { this.focused = true; } } };
  view.querySelector = (sel) => fields[sel.slice(1)] || null;
  const fold = sandbox.window.VLTransfer(ctx);
  const click = (dataset) => view.handlers.click({ target: { closest: () => ({ dataset }) } });
  const input = (id, value) => { fields[id].value = value; view.handlers.input({ target: { id, value } }); };
  const asked = (event) => sent.filter((c) => c.event === event);
  return { fold, view, state, ans, sent, socketOn, click, input, fields, asked };
}

test('no fold content in the app', async () => {
  const { fold, view, state } = setup();
  state.app = true;
  fold.render(state);
  await flush();
  assert.equal(view.html, '');
});

test('share: the PIN shows in two groups of three, stop hides it; the end of the transfer hides it too', async () => {
  const { fold, view, state, asked, click, socketOn } = setup();
  fold.render(state);
  assert.match(view.html, /data-act="share"/);
  assert.doesNotMatch(view.html, /his-pin/);
  click({ act: 'share' });
  await flush();
  assert.equal(asked('admin:transferOpen').length, 1);
  assert.match(view.html, /<output class="his-pin" aria-label="123456">123 456<\/output>/);
  assert.match(view.html, /his\.pinHint/);
  assert.match(view.html, /data-act="shareEnd"/);

  click({ act: 'shareEnd' });
  await flush();
  assert.equal(asked('admin:transferClose').length, 1);
  assert.doesNotMatch(view.html, /his-pin/);

  click({ act: 'share' });
  await flush();
  socketOn['transfer:end']({ how: 'expired' });
  assert.doesNotMatch(view.html, /his-pin/, 'the end hides the PIN');
  assert.match(view.html, /data-key="moved"[^>]*>his\.endExpired</);
});

test('transfer:end received shows its text and does not load the history', async () => {
  const { fold, view, state, asked, socketOn, sent } = setup();
  fold.render(state);
  socketOn['transfer:end']({ how: 'received' });
  await flush();
  assert.match(view.html, /data-key="moved"[^>]*>his\.endReceived</);
  assert.equal(asked('admin:history').length, 0);
  assert.equal(sent.length, 0);
});

test('search only on desktop; a server name with HTML is escaped; a phone is a row; no kind means the word for server', async () => {
  const { fold, view, state, ans, asked, click } = setup();
  fold.render(state);
  assert.doesNotMatch(view.html, /data-act="find"/, 'not drawn outside the desktop');

  state.kind = 'desktop';
  ans.find = { ok: true, servers: [
    { url: 'http://10.0.0.5:3000', name: '<img src=x onerror=alert(1)>', kind: 'docker', version: '1' },
    { url: 'http://10.0.0.6:3000', name: 'Phone of Ann', kind: 'phone', version: '1' },
    { url: 'http://10.0.0.7:3000', name: 'Old server', kind: null, version: '0' },
  ] };
  fold.render(state);
  click({ act: 'find' });
  await flush();
  assert.equal(asked('admin:transferFind').length, 1);
  assert.match(view.html, /data-server="http:\/\/10\.0\.0\.5:3000"/);
  assert.match(view.html, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.doesNotMatch(view.html, /<img src=x/);
  assert.doesNotMatch(view.html, /data-server="http:\/\/10\.0\.0\.6:3000"/, 'the phone is no button');
  assert.match(view.html, /his-phone/);
  assert.match(view.html, /his\.phoneFile/);
  assert.match(view.html, /data-server="http:\/\/10\.0\.0\.7:3000"[\s\S]*?his\.kind\.server/, 'a server without kind shows the word for server');

  click({ server: 'http://10.0.0.5:3000' });
  assert.match(view.html, /id="hisAddr" class="input" type="text" inputmode="url" autocomplete="off" value="http:\/\/10\.0\.0\.5:3000"/);
});

test('search without a server: the text says so; the status goes to the moved line', async () => {
  const { fold, view, state, click } = setup();
  state.kind = 'desktop';
  fold.render(state);
  click({ act: 'find' });
  await flush();
  assert.match(view.html, /his\.noServers/);
  assert.doesNotMatch(view.html, /his-list/);
  assert.match(view.html, /data-key="moved"/);
});

test('get: prepare, question, run; the PIN field is cleared; the history is not loaded', async () => {
  const { fold, view, state, sent, click, input, fields, asked } = setup();
  state.kind = 'desktop';
  fold.render(state);
  click({ act: 'pull' });
  assert.equal(fields.hisAddr.focused, true, 'without address the address field gets the focus');
  input('hisAddr', 'http://10.0.0.5:3000');
  click({ act: 'pull' });
  assert.equal(fields.hisPin.focused, true, 'without PIN the PIN field gets the focus');
  input('hisPin', '12 34-56');
  click({ act: 'pull' });
  await flush();
  const prep = sent.find((c) => c.event === 'admin:transferPrepare');
  assert.deepEqual(prep.data, { url: 'http://10.0.0.5:3000', pin: '123456', dir: 'get' });
  const run = sent.find((c) => c.event === 'admin:transferRun');
  assert.equal(run.question.text, 'his.importQ {"players":1,"games":2,"known":0}');
  assert.equal(asked('admin:history').length, 0);
  assert.match(view.html, /his\.imported/);
  assert.match(view.html, /value=""/, 'the PIN is cleared');
});

test('send: asks with his.sendQ; nothing new asks nothing', async () => {
  const { fold, view, state, sent, click, ans, input } = setup();
  state.kind = 'desktop';
  fold.render(state);
  input('hisAddr', 'http://10.0.0.5:3000');
  input('hisPin', '123456');
  click({ act: 'push' });
  await flush();
  const run = sent.find((c) => c.event === 'admin:transferRun');
  assert.equal(sent.find((c) => c.event === 'admin:transferPrepare').data.dir, 'send');
  assert.equal(run.question.text, 'his.sendQ {"players":1,"games":2,"known":0}');
  assert.match(view.html, /his\.sent/);

  ans.prepare = { ok: true, players: 0, games: 0, known: 3 };
  input('hisPin', '123456');
  click({ act: 'pull' });
  await flush();
  assert.equal(sent.filter((c) => c.event === 'admin:transferRun').length, 1, 'no run when nothing is new');
  assert.match(view.html, /his\.importNone/);
});
