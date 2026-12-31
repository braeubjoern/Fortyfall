// The card sources (server/extras/cards/sources.js): the built-in
// addresses, card-sources.json in the data folder and the CARDS_*
// variables. The middle of a test is a temporary folder; warn is
// collected here, so nothing is printed and no network is used.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { readSources, DEFAULT_HOSTS, PICTURE_HOST } = require('../server/extras/cards/sources');
const loadDefaults = require('../server/extras/cards/load');

const BUILTIN_SC = 'https://api.scryfall.com/bulk-data';
const BUILTIN_MT = 'https://mtgjson.com/api/v5/AtomicCards.json.gz';

// A temp folder, optionally with a card-sources.json of the given text.
// ask() reads the sources there and returns the result with its warnings.
function setup(text) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fortyfall-sources-'));
  const file = path.join(dir, 'card-sources.json');
  if (text !== undefined) fs.writeFileSync(file, text);
  return {
    dir,
    file,
    ask(env = {}) {
      const warnings = [];
      const got = readSources({ dir, env, warn: (line) => warnings.push(String(line)) });
      return { ...got, warnings };
    },
  };
}

function setupJson(value) {
  return setup(JSON.stringify(value));
}

test('a missing file is created with the empty values, mode 0o600', () => {
  const { dir, file, ask } = setup();
  const got = ask();
  assert.equal(got.source, BUILTIN_SC);
  assert.equal(got.mtgjsonSource, BUILTIN_MT);
  assert.deepEqual(got.warnings, []);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { scryfall: '', mtgjson: '', hosts: [] });
  if (process.platform !== 'win32') assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  assert.ok(fs.statSync(dir).isDirectory());
});

test('empty values mean the built-in addresses and hosts', () => {
  const got = setupJson({ scryfall: '', mtgjson: '', hosts: [] }).ask();
  assert.equal(got.source, BUILTIN_SC);
  assert.equal(got.mtgjsonSource, BUILTIN_MT);
  for (const host of [...DEFAULT_HOSTS, PICTURE_HOST]) assert.ok(got.hosts.includes(host), host);
  assert.deepEqual(got.warnings, []);
});

test('an own https address is used, and its host is allowed', () => {
  const got = setupJson({
    scryfall: 'https://mirror.example.com/bulk-data',
    mtgjson: 'https://files.example.org/AtomicCards.json.gz',
    hosts: [],
  }).ask();
  assert.equal(got.source, 'https://mirror.example.com/bulk-data');
  assert.equal(got.mtgjsonSource, 'https://files.example.org/AtomicCards.json.gz');
  assert.ok(got.hosts.includes('mirror.example.com'));
  assert.ok(got.hosts.includes('files.example.org'));
  assert.ok(got.hosts.includes(PICTURE_HOST));
  assert.deepEqual(got.warnings, []);
});

test('http on 127.0.0.1 stays allowed, with its host', () => {
  const got = setupJson({ scryfall: 'http://127.0.0.1:3456/bulk-data', mtgjson: '', hosts: [] }).ask();
  assert.equal(got.source, 'http://127.0.0.1:3456/bulk-data');
  assert.ok(got.hosts.includes('127.0.0.1'));
  assert.deepEqual(got.warnings, []);
});

test('extra hosts from the file are allowed', () => {
  const got = setupJson({ scryfall: '', mtgjson: '', hosts: ['files.example.com', 'cdn.example.net'] }).ask();
  assert.ok(got.hosts.includes('files.example.com'));
  assert.ok(got.hosts.includes('cdn.example.net'));
  assert.deepEqual(got.warnings, []);
});

test('the environment wins over the file', () => {
  const { ask } = setupJson({
    scryfall: 'https://file.example.com/bulk-data',
    mtgjson: 'https://file.example.com/mtgjson',
    hosts: ['file-host.example.com'],
  });
  const got = ask({
    CARDS_SOURCE: 'https://env.example.com/bulk-data',
    CARDS_MTGJSON_SOURCE: 'https://env.example.org/mtgjson',
    CARDS_HOSTS: 'env-host.example.net, other.example.com',
  });
  assert.equal(got.source, 'https://env.example.com/bulk-data');
  assert.equal(got.mtgjsonSource, 'https://env.example.org/mtgjson');
  assert.ok(got.hosts.includes('env.example.com'));
  assert.ok(got.hosts.includes('env.example.org'));
  assert.ok(got.hosts.includes('env-host.example.net'));
  assert.ok(got.hosts.includes('other.example.com'));
  assert.ok(!got.hosts.includes('file-host.example.com'));
  assert.deepEqual(got.warnings, []);
});

test('http, other schemes and a login are ignored, with a warning and no leak', () => {
  const http = setupJson({ scryfall: 'http://mirror.example.com/bulk-data', mtgjson: '', hosts: [] }).ask();
  assert.equal(http.source, BUILTIN_SC);
  assert.equal(http.warnings.length, 1);
  assert.match(http.warnings[0], /card-sources\.json/);
  assert.match(http.warnings[0], /scryfall/);

  const ftp = setupJson({ scryfall: '', mtgjson: 'ftp://files.example.org/x.gz', hosts: [] }).ask();
  assert.equal(ftp.mtgjsonSource, BUILTIN_MT);
  assert.equal(ftp.warnings.length, 1);
  assert.match(ftp.warnings[0], /mtgjson/);

  const login = setupJson({
    scryfall: 'https://user:topsecret999@mirror.example.com/bulk-data',
    mtgjson: '',
    hosts: [],
  }).ask();
  assert.equal(login.source, BUILTIN_SC);
  assert.equal(login.warnings.length, 1);
  assert.ok(!login.warnings[0].includes('topsecret999'));
  assert.ok(!login.warnings[0].includes('user:'));

  const envHttp = setupJson({ scryfall: '', mtgjson: '', hosts: [] })
    .ask({ CARDS_SOURCE: 'http://env.example.com/bulk-data' });
  assert.equal(envHttp.source, BUILTIN_SC);
  assert.equal(envHttp.warnings.length, 1);
  assert.match(envHttp.warnings[0], /CARDS_SOURCE/);
  assert.match(envHttp.warnings[0], /scryfall/);
});

test('broken JSON is ignored with one warning, built-ins are used', () => {
  const got = setup('{ this is no JSON').ask();
  assert.equal(got.source, BUILTIN_SC);
  assert.equal(got.mtgjsonSource, BUILTIN_MT);
  assert.equal(got.warnings.length, 1);
  assert.match(got.warnings[0], /card-sources\.json/);
});

test('wrong types are ignored with a warning per field', () => {
  const got = setupJson({ scryfall: 123, mtgjson: { url: 'x' }, hosts: 'files.example.com' }).ask();
  assert.equal(got.source, BUILTIN_SC);
  assert.equal(got.mtgjsonSource, BUILTIN_MT);
  assert.ok(!got.hosts.includes('files.example.com'));
  assert.equal(got.warnings.length, 3);
  assert.ok(got.warnings.some((w) => /scryfall/.test(w)));
  assert.ok(got.warnings.some((w) => /mtgjson/.test(w)));
  assert.ok(got.warnings.some((w) => /hosts/.test(w)));

  const badHost = setupJson({ scryfall: '', mtgjson: '', hosts: ['https://files.example.com/x', 'files.example.com:8080', 42] }).ask();
  assert.equal(badHost.warnings.length, 3);
  assert.ok(badHost.warnings.every((w) => /hosts/.test(w) && /card-sources\.json/.test(w)));
  assert.ok(!badHost.hosts.includes('files.example.com'));
});

test('an existing file is never changed', () => {
  const text = '{"scryfall":"https://mirror.example.com/bulk-data","mtgjson":"","hosts":[]}\n';
  const { file, ask } = setup(text);
  const got = ask();
  assert.equal(got.source, 'https://mirror.example.com/bulk-data');
  assert.equal(fs.readFileSync(file, 'utf8'), text);
});

test('load.js keeps its exports, with the built-in addresses', () => {
  assert.equal(loadDefaults.DEFAULT_SCRYFALL_SOURCE, BUILTIN_SC);
  assert.equal(loadDefaults.DEFAULT_MTGJSON_SOURCE, BUILTIN_MT);
  assert.equal(typeof loadDefaults.makeLoader, 'function');
  assert.deepEqual(loadDefaults.SOURCE_IDS, ['scryfall', 'mtgjson', 'both']);
});
