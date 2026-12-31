// The pictures of the avatars (public/avatars.js, public/avatar-styles.js, public/avatars/<set>.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const PUBLIC = path.join(__dirname, '..', 'public');
const SETS = ['woodcut', 'fantasy', 'collective', 'underwater'];
// A fresh copy without its cache, with these sets.
function load(sets = SETS) {
  const files = ['avatars.js', 'avatar-styles.js', ...sets.map((s) => `avatars/${s}.js`)].map((f) => path.join(PUBLIC, f));
  for (const f of [...files, ...SETS.map((s) => path.join(PUBLIC, `avatars/${s}.js`))]) delete require.cache[require.resolve(f)];
  return files.map((f) => require(f))[0];
}

// A small check for well-formed SVG: balanced tags, quoted attributes, finite numbers.
function checkSvg(svg, name) {
  const open = [];
  const rest = svg.replace(/<(\/?)([a-zA-Z]+)((?: [a-zA-Z\d:-]+="[^"<]*")*)(\/?)>/g, (m, close, tag, at, self) => {
    if (close) assert.equal(open.pop(), tag, `${name}: </${tag}>`);
    else if (!self) open.push(tag);
    const names = [...at.matchAll(/ ([a-zA-Z\d:-]+)="/g)].map((x) => x[1]);
    assert.equal(new Set(names).size, names.length, `${name}: an attribute twice in ${m.slice(0, 80)}`);
    for (const [, d] of at.matchAll(/ d="([^"]*)"/g)) assert.match(d, /^M[-MLQCZHVASTmlqczhvast\d., ]+$/, `${name}: path`);
    return '';
  });
  assert.equal(rest, '', `${name}: text outside of tags`);
  assert.deepEqual(open, [], `${name}: open tags`);
  assert.equal(svg.match(/NaN|undefined|null|Infinity|\de[-+]\d/), null, name);
}

test('avatars: all 400 are valid SVG, healthy and battered, without anything the CSP or a second avatar could break', () => {
  const AV = load();
  assert.deepEqual(fs.readdirSync(path.join(PUBLIC, 'avatars')).sort(), SETS.map((s) => `${s}.js`).sort());
  const seen = new Set();
  for (const set of SETS) {
    for (const id of AV.sets[set]) {
      for (const hurt of [false, true]) {
        const svg = AV.svg(id, { hurt });
        checkSvg(svg, `${set} ${id}`);
        assert.match(svg, /^<svg [^>]*viewBox="0 0 100 100"/);
        assert.doesNotMatch(svg, /data-avatar-pic|href|style=|<style|<script| on[a-z]+=/, `${set} ${id}`);
        // Only the painted set uses gradients. Their ids are the same in every picture.
        if (set !== 'fantasy') assert.doesNotMatch(svg, / id=|url\(|<filter|<mask/, `${set} ${id}`);
        assert.ok(svg.length < 40000, `${set} ${id}: ${svg.length} characters`);
        seen.add(svg);
      }
    }
  }
  assert.equal(seen.size, 800, 'every picture is its own');
});

test('avatars: the same avatar always gives the same picture, whatever was drawn before', () => {
  const one = load(), two = load();
  assert.notEqual(one, two);
  const all = one.ids.map((id) => one.svg(id, { hurt: true }) + one.svg(id));
  two.ids.map((id, i) => [id, i]).reverse().forEach(([id, i]) => assert.equal(two.svg(id, { hurt: true }) + two.svg(id), all[i], id));
});

test('avatars: a set that is not loaded and an unknown id break nothing', () => {
  const AV = load(['woodcut']);
  assert.match(AV.svg('hare-pocketwatch'), /<path/);
  const wait = AV.svg('shark-cello', { hurt: true });
  checkSvg(wait, 'not loaded');
  assert.match(wait, / data-avatar-pic="shark-cello:hurt"/);
  for (const id of ['no-such', '"><b>', '__proto__', undefined]) {
    checkSvg(AV.svg(id), String(id));
    assert.doesNotMatch(AV.svg(id), /data-avatar-pic/);
  }
});

test('avatars: the picture keeps the style of its set, whatever look the page has', () => {
  const AV = load();
  delete require.cache[require.resolve('../public/common.js')];
  const VL = require('../public/common.js');
  try {
    for (const look of SETS) {
      globalThis.VLThemes = { current: look };
      for (const set of SETS) assert.equal(VL.avatarPic(AV.sets[set][0], true), AV.svg(AV.sets[set][0], { hurt: true }));
    }
  } finally { delete globalThis.VLThemes; }
});

test('avatars: the pages load the styles and draw avatars only with VL.avatarPic, the server and the core do without it', () => {
  const root = path.join(__dirname, '..');
  const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
  for (const page of ['public/index.html', 'public/play.html']) assert.match(read(page), /<script src="\/avatars\.js"><\/script>\n<script src="\/avatar-styles\.js"><\/script>/, page);
  for (const f of fs.readdirSync(path.join(root, 'public')).filter((x) => x.endsWith('.js') && !/^(avatars|avatar-styles|common)\.js$/.test(x))) {
    assert.doesNotMatch(read('public/' + f), /VLAvatars\.svg|VL_AVATARS\.svg/, `${f}: use VL.avatarPic`);
  }
  for (const dir of ['server', 'server/core', 'mobile/shell']) {
    for (const f of fs.readdirSync(path.join(root, dir)).filter((x) => /\.(js|mjs|html)$/.test(x))) assert.doesNotMatch(read(`${dir}/${f}`), /avatar-styles|avatars\/[a-z]+\.js/, `${dir}/${f}`);
  }
  // The packages take public/ as a whole: the container, and the server inside the desktop and the TV app.
  assert.match(read('Dockerfile'), /^COPY public \.\/public$/m);
  assert.match(read('scripts/stage-files.mjs'), /cpSync\(join\(root, 'public'\), join\(out, 'public'\), \{ recursive: true, filter: keep \}\)/);
  assert.match(read('scripts/stage-server.mjs'), /copyServerFiles\(/);
});
