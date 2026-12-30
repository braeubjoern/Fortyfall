// The known players of the join form (public/known.js), run in node:vm with small fakes of the browser.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'public', 'known.js'), 'utf8');

// One fake page: elements by id, a Map as localStorage, and a socket that answers from `profiles` (key -> profile or null).
// The answers wait in a queue until flush() runs them.
function setup(profiles, stored = {}) {
  const store = new Map(Object.entries(stored));
  const els = {};
  const picks = [];
  const sent = [];
  const queue = [];
  let redraws = 0;
  const el = () => {
    const cls = new Set();
    return {
      classList: {
        set: (n, on) => (on ? cls.add(n) : cls.delete(n)),
        toggle: (n, on) => {
          const v = on === undefined ? !cls.has(n) : !!on;
          if (v) cls.add(n); else cls.delete(n);
          return v;
        },
        contains: (n) => cls.has(n),
      },
      dataset: {},
      textContent: '',
      innerHTML: '',
      checked: false,
      contains: () => false,
      querySelector: () => ({ focus() {} }),
    };
  };
  const document = { activeElement: null, getElementById: (id) => (els[id] ||= el()) };
  const localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
  };
  const socket = {
    emit(ev, data, cb) {
      sent.push({ ev, data });
      queue.push(() => cb(ev === 'player:profiles'
        ? { profiles: data.keys.map((k) => profiles[k] ?? null) }
        : { ok: true }));
    },
  };
  const flush = () => { while (queue.length) queue.shift()(); };
  const ctx = vm.createContext({
    document,
    localStorage,
    I18N: { t: (k) => k, err: () => '' },
    VL: { esc: (s) => String(s), buzz() {}, avatarPic: () => '', scoreText: () => '' },
    vlConfirm: async () => true,
  });
  const known = vm.runInContext(`${SRC}\n;VLKnown`, ctx)({
    socket,
    state: () => null,
    pick: (x) => picks.push(x),
    redraw: () => { redraws++; },
  });
  const click = (key) => els.knownList.onclick({ target: { closest: () => ({ dataset: { known: key } }) } });
  return {
    known, els, picks, sent, store, flush, click,
    get redraws() { return redraws; },
  };
}

test('no keys: nothing is asked, the box stays hidden, a guest is remembered', () => {
  const e = setup({});
  e.known.load();
  assert.equal(e.sent.length, 0);
  e.known.prepare(null);
  e.known.render(null);
  assert.equal(e.els.knownBox.classList.contains('hidden'), true);
  assert.deepEqual({ ...e.known.joinData() }, { remember: true });
});

test('known keys: the first free profile is picked once, joinData has its key', () => {
  const e = setup(
    { k1: { name: 'Ann', playing: true }, k2: { name: 'Bo' }, k3: { name: 'Cy' } },
    { 'vl-profiles': JSON.stringify(['k1', 'k2', 'k3']) },
  );
  e.known.load();
  e.flush();
  e.known.prepare(null);
  assert.equal(e.picks.length, 1);
  assert.equal(e.picks[0].key, 'k2');
  assert.deepEqual({ ...e.known.joinData() }, { remember: true, key: 'k2' });
  e.known.prepare(null);
  assert.equal(e.picks.length, 1, 'a second prepare does not pick again');
});

test('touched before the answer: prepare does not pick', () => {
  const e = setup({ k1: { name: 'Ann' } }, { 'vl-profiles': '["k1"]' });
  e.known.load();
  e.known.touched();
  e.flush();
  e.known.prepare(null);
  assert.equal(e.picks.length, 0);
});

test('a key the server answers with null stays in localStorage', () => {
  const e = setup({ k2: { name: 'Bo' } }, { 'vl-profiles': '["gone","k2"]' });
  e.known.load();
  e.flush();
  e.known.prepare(null);
  assert.deepEqual(JSON.parse(e.store.get('vl-profiles')), ['gone', 'k2']);
  assert.equal(e.picks[0].key, 'k2');
});

test('remember switched off: guest, nothing offered, the choice is stored', () => {
  const e = setup({ k1: { name: 'Ann' } }, { 'vl-profiles': '["k1"]' });
  e.known.load();
  e.flush();
  e.els.remember.onchange({ target: { checked: false } });
  assert.deepEqual({ ...e.known.joinData() }, {});
  assert.equal(e.store.get('vl-remember'), '0');
  e.known.prepare(null);
  e.known.render(null);
  assert.equal(e.els.knownBox.classList.contains('hidden'), true);
  assert.equal(e.picks.length, 0);
  assert.equal(e.redraws, 1);
});

test('"somebody else" picks nobody and sends no key', () => {
  const e = setup({ k1: { name: 'Ann' } }, { 'vl-profiles': '["k1"]' });
  e.known.load();
  e.flush();
  e.known.prepare(null);
  assert.equal(e.picks.at(-1).key, 'k1');
  e.click('');
  assert.equal(e.picks.at(-1), null);
  assert.deepEqual({ ...e.known.joinData() }, { remember: true });
});

test('add: the key goes first, no duplicates, at most eight keys', () => {
  const e = setup({}, { 'vl-profiles': '["a","b"]' });
  e.known.add('b');
  assert.deepEqual(JSON.parse(e.store.get('vl-profiles')), ['b', 'a']);
  for (const k of ['c', 'd', 'e', 'f', 'g', 'h', 'i', 'j']) e.known.add(k);
  assert.deepEqual(JSON.parse(e.store.get('vl-profiles')), ['j', 'i', 'h', 'g', 'f', 'e', 'd', 'c']);
});

test('forget: asked on the server, removed from localStorage, nobody picked', async () => {
  const e = setup({ k1: { name: 'Ann' }, k2: { name: 'Bo' } }, { 'vl-profiles': '["k1","k2"]' });
  e.known.load();
  e.flush();
  e.known.prepare(null);
  assert.equal(e.picks.at(-1).key, 'k1');
  await e.els.knownForget.onclick();
  e.flush();
  assert.equal(e.sent.at(-1).ev, 'player:profileForget');
  assert.equal(e.sent.at(-1).data.key, 'k1');
  assert.deepEqual(JSON.parse(e.store.get('vl-profiles')), ['k2']);
  assert.equal(e.picks.at(-1), null);
});
