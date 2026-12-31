// The phone app's documentation and the texts for SideStore and AltStore: length limits, no trademark in the name
// or subtitle, the same privacy sections in both languages, links that exist, and the numbers of the user guide
// that must agree with the code. Only files of the repository are read.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

const ALTSTORE = 'mobile/scripts/altstore.md';
const PRIVACY = { en: 'docs/privacy.en.md', de: 'docs/privacy.de.md' };
const DOCS = ['docs/mobile.md', 'docs/development.md', 'README.md', 'mobile/README.md', ALTSTORE, ...Object.values(PRIVACY)];

// Longest text per section, in code points.
const LIMITS = { Name: 30, Subtitle: 30, 'Short description': 80, Description: 1200, 'What is new': 1200 };

// The "## " sections of a markdown text: heading -> trimmed body, in file order.
function sections(text) {
  const out = new Map();
  let cur = null;
  for (const line of text.split('\n')) {
    const h = /^## (.+)$/.exec(line);
    if (h) {
      cur = h[1].trim();
      out.set(cur, []);
    } else if (cur !== null) {
      out.get(cur).push(line);
    }
  }
  for (const [k, lines] of out) out.set(k, lines.join('\n').trim());
  return out;
}

const len = (s) => [...s].length;

// GitHub's anchor for a heading.
function slug(heading) {
  return heading.trim().toLowerCase().replace(/[^\p{L}\p{N} _-]/gu, '').replace(/ /g, '-');
}

test('AltStore texts: every section is there, within its limit, and names no year', () => {
  const s = sections(read(ALTSTORE));
  assert.deepEqual([...s.keys()], Object.keys(LIMITS));
  for (const [k, max] of Object.entries(LIMITS)) {
    assert.ok(s.get(k), `${k} is empty`);
    assert.ok(len(s.get(k)) <= max, `${k}: ${len(s.get(k))} > ${max}`);
  }
  for (const f of [ALTSTORE, ...Object.values(PRIVACY)]) assert.doesNotMatch(read(f), /\b20\d{2}\b/, `${f} names a year`);
});

test('AltStore texts: no trademark in name and subtitle, unofficial and AI-generated in the description', () => {
  const s = sections(read(ALTSTORE));
  for (const k of ['Name', 'Subtitle']) assert.doesNotMatch(s.get(k), /\bmagic\b|gathering|wizards|\bmtg\b/i, `${k} names a trademark`);
  for (const re of [/unofficial/i, /not affiliated/i, /AI-generated/]) assert.match(s.get('Description'), re);
});

test('privacy texts: both languages have the same number of sections, all filled', () => {
  const en = sections(read(PRIVACY.en));
  const de = sections(read(PRIVACY.de));
  assert.equal(en.size, de.size);
  assert.ok(en.size >= 4);
  for (const [k, v] of [...en, ...de]) assert.ok(v.length > 0, `empty section ${k}`);
});

test('the docs: relative links point to files that exist, anchors to headings', () => {
  for (const f of DOCS) {
    const text = read(f);
    for (const m of text.matchAll(/\]\(([^)\s]+)\)/g)) {
      const link = m[1];
      if (/^(https?:|mailto:)/.test(link)) continue;
      const [target, anchor] = link.split('#');
      const file = target ? path.join(path.dirname(f), target) : f;
      assert.ok(fs.existsSync(path.join(ROOT, file)), `${f}: link ${link} does not exist`);
      if (anchor && file.endsWith('.md')) {
        const headings = read(file).split('\n').filter((l) => /^#{1,6} /.test(l)).map((l) => slug(l.replace(/^#+ /, '')));
        assert.ok(headings.includes(anchor), `${f}: anchor #${anchor} is not a heading of ${file}`);
      }
    }
  }
});

test('the user guide: ports, player limits and screen size agree with the code', () => {
  const shell = read('mobile/shell/shell.js');
  const ports = /const PORTS = \[([^\]]+)\]/.exec(shell)[1].split(',').map((n) => Number(n.trim()));
  assert.equal(ports[0], 3000);
  assert.equal(ports.length, 10);
  assert.equal(ports[ports.length - 1], 3009);

  const limits = read('server/core/limits.js');
  const maxPlayers = Number(/MAX_PLAYERS = (\d+)/.exec(limits)[1]);

  const shared = read('public/shared.js');
  const maxSeats = Number(/const MAX_SEATS = (\d+)/.exec(shared)[1]);
  const threshold = Number(/Math\.min\(w, h\) >= (\d+)/.exec(shared)[1]);
  const phone = Number(/Math\.min\(w, h\) >= \d+ \? MAX_SEATS : (\d+)/.exec(shared)[1]);

  const guide = read('docs/mobile.md');
  assert.match(guide, new RegExp(`ports? 3000 to 3009|ports? ${ports[0]} to ${ports[ports.length - 1]}`));
  assert.match(guide, new RegExp(`\\b${phone} players on a phone\\b`));
  assert.match(guide, new RegExp(`\\b${maxSeats} on a screen whose shorter side is ${threshold} px`));
  assert.match(guide, new RegExp(`\\bup to ${maxPlayers} players\\b`));
  assert.equal(maxSeats, maxPlayers, 'the large screen should show every player the game allows');
});

test('the user guide: platform versions and the facts it states', async () => {
  const guide = read('docs/mobile.md');
  assert.match(guide, /Android 8/);
  assert.match(guide, /WebView 111/);
  assert.match(guide, /iOS 16\.4/);
  assert.match(guide, /Android 17/);
  assert.match(guide, /hotspot/i);
  assert.match(guide, /test version/i);
  assert.match(guide, /-android\.apk/);
  assert.doesNotMatch(guide, /altstore|sidestore|\.ipa/i);
  assert.doesNotMatch(guide, /app store|google play|play store/i, 'the guide promises no store');
  assert.doesNotMatch(guide, /192\.168\./);
});

test('development guide: the mobile section names the folders, commands and tests that exist', () => {
  const dev = read('docs/development.md');
  const section = /^## Mobile app\b[\s\S]*?(?=^## |(?![\s\S]))/m.exec(dev);
  assert.ok(section, 'docs/development.md has no "## Mobile app" section');
  // The folder tree of the section is nested, so each name is checked as it is written there.
  for (const f of ['mobile/shell', 'mobile/host', 'mobile/client', 'mobile/conformance', 'mobile/dev', 'mobile/scripts', 'mobile/PROTOCOL.md']) {
    const name = path.basename(f) + (fs.statSync(path.join(ROOT, f)).isDirectory() ? '/' : '');
    assert.ok(section[0].includes(name), `section lacks ${name}`);
    assert.ok(fs.existsSync(path.join(ROOT, f)), `${f} does not exist`);
  }
  // Commands in the text and at the start of a line in the code blocks.
  const commands = [...section[0].matchAll(/(?:`|^)node (?!--)([^`\s]+)/gm)].map((m) => m[1]);
  assert.ok(commands.length >= 4, `only ${commands.length} commands found`);
  for (const c of commands) assert.ok(fs.existsSync(path.join(ROOT, c)), `command names ${c}, which does not exist`);
  for (const t of ['test/mobile-conformance.test.js', 'test/mobile-build.test.js', 'test/mobile-bridge.test.js', 'test/mobile-host.test.js', 'test/mobile-client.test.js']) {
    assert.ok(section[0].includes(t), `section lacks ${t}`);
    assert.ok(fs.existsSync(path.join(ROOT, t)), `${t} does not exist`);
  }
});

test('the app sends nothing outside the local network: no external address in its code', () => {
  const files = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
      const rel = path.join(dir, e.name);
      // public/extras/ is not in the phone app; it fetches only this server's own paths, so leave it out here.
      if (e.isDirectory() && rel === path.join('public', 'extras')) continue;
      if (e.isDirectory()) walk(rel);
      else if (rel.endsWith('.js') || rel.endsWith('.mjs')) files.push(rel);
    }
  };
  walk('server/core');
  walk('mobile/host');
  walk('mobile/shell');
  walk('mobile/client');
  walk('public');
  // The only exception, openly named: the card data. Only these files may
  // name these hosts, and only the worker and the picture fetch may fetch
  // them. Nothing is fetched until the game master starts the download.
  const cardHosts = {
    [path.join('mobile', 'host', 'cards', 'loader.js')]: ['api.scryfall.com', 'data.scryfall.io', 'mtgjson.com', 'cards.scryfall.io'],
    [path.join('mobile', 'host', 'cards', 'worker.js')]: ['api.scryfall.com', 'data.scryfall.io', 'mtgjson.com', 'cards.scryfall.io'],
    [path.join('mobile', 'host', 'cards', 'images.js')]: ['cards.scryfall.io'],
  };
  const cardFetchFiles = new Set([
    path.join('mobile', 'host', 'cards', 'worker.js'),
    path.join('mobile', 'host', 'cards', 'images.js'),
  ]);
  for (const f of [...Object.keys(cardHosts), ...cardFetchFiles]) assert.ok(files.includes(f), `${f} is named but not walked`);
  for (const f of files) {
    const code = read(f).replace(/\/\*[\s\S]*?\*\//g, '').split('\n').map((l) => l.replace(/^\s*\/\/.*$/, '')).join('\n');
    // A scheme alone builds the address of this phone's own network; a host name would be a server elsewhere.
    // game.example.net is the example in a settings text.
    // The SVG namespace in the avatars is a name, not an address that is fetched.
    // The two card source addresses in public/i18n.js (I18N.cardSources) are
    // links a person taps on the card sheet and in the console; nothing is
    // fetched from them. They are allowed exactly in that one file (both
    // pages load it) and nowhere else.
    let text = code.replaceAll('https://game.example.net', '').replaceAll('http://www.w3.org', '');
    if (f === path.join('public', 'i18n.js')) {
      text = text.replaceAll('https://scryfall.com', '').replaceAll('https://mtgjson.com', '');
    }
    const allowedHosts = cardHosts[f] || [];
    for (const m of text.matchAll(/https?:\/\/([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+)/g)) {
      assert.ok(allowedHosts.includes(m[1].toLowerCase()), `${f} has the external address ${m[0]}`);
    }
    // The pages load their own files again: a path of this server, the service worker's request, common.js's list of them.
    let own = code.replace(/\bfetch\((?:'\/[^/']|e\.request\b|u, \{ cache: 'reload' \})/g, '');
    if (cardFetchFiles.has(f)) own = own.replace(/\bfetch\(/g, '');
    assert.doesNotMatch(own, /\bfetch\(|XMLHttpRequest|sendBeacon/, `${f} makes a request`);
  }
});
