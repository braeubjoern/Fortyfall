// The phone app's license notices and build workflows. The workflows cannot run here: only their
// structure is checked.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

// ---------- licenses of the phone app

test('licenses: versions of the phone app components are the ones in their files', async () => {
  const { mobileComponents } = await import('../scripts/mobile-licenses.mjs');
  const { app, android } = mobileComponents(ROOT);
  const version = (list, name) => list.find((c) => c.name === name).version;
  assert.equal(version(app, '@capacitor/core'), '9.2.1');
  assert.equal(version(app, '@capacitor/android'), '9.2.1');
  assert.equal(version(app, '@capacitor/app'), '9.0.3');
  assert.equal(version(app, '@capacitor/filesystem'), '9.0.0');
  assert.equal(version(app, 'SwiftNIO (swift-nio)'), '2.106.1');
  assert.equal(version(app, 'swift-atomics'), '1.3.1');
  assert.equal(version(app, 'swift-collections'), '1.7.8');
  assert.equal(version(app, 'Netty (io.netty modules)'), '4.1.142.Final');
  // The AndroidX versions the Gradle build sets itself (mobile/android/variables.gradle) are the resolved ones.
  const vars = read('mobile/android/variables.gradle');
  const direct = {
    'androidx.appcompat:appcompat': 'androidxAppCompatVersion',
    'androidx.coordinatorlayout:coordinatorlayout': 'androidxCoordinatorLayoutVersion',
    'androidx.core:core-splashscreen': 'coreSplashScreenVersion',
    'androidx.webkit:webkit': 'androidxWebkitVersion',
    'androidx.window:window': 'androidxWindowVersion',
    'androidx.core:core': 'androidxCoreVersion',
    'androidx.activity:activity': 'androidxActivityVersion',
    'androidx.fragment:fragment': 'androidxFragmentVersion',
  };
  for (const [name, key] of Object.entries(direct)) {
    const want = new RegExp(`${key}\\s*=\\s*'([^']+)'`).exec(vars)[1];
    assert.equal(version(android, name), want, `${name} is ${want} in variables.gradle`);
  }
  assert.ok(android.length > 60);
});

test('licenses: every component has a license and a text, Apache-2.0 texts exist once', async () => {
  const { mobileComponents } = await import('../scripts/mobile-licenses.mjs');
  const { app, android } = mobileComponents(ROOT);
  for (const c of [...app, ...android]) {
    assert.ok(c.license, `${c.name} has a license`);
    assert.match(c.version, /^[0-9][0-9A-Za-z.+-]*$/, `${c.name} has a version`);
    assert.ok(c.url && /^https?:\/\//.test(c.url), `${c.name} has a link`);
    if (!c.apache) assert.ok(c.text, `${c.name} has its license text`);
  }
  const txt = read('public/licenses.txt');
  assert.equal(txt.split('\nApache License, Version 2.0\n').length - 1, 1, 'the Apache-2.0 text of the phone app is printed once');
  assert.ok(txt.includes('@capacitor/filesystem 9.0.0'));
});

test('licenses: the about page has a group for the phone app, in English and German', () => {
  const about = read('public/about.js');
  assert.match(about, /\['mobile', 'about\.groupMobile'\]/);
  const i18n = read('public/i18n.js');
  assert.equal(i18n.split("'about.groupMobile'").length - 1, 2, 'one text per language');
  const data = JSON.parse(read('public/licenses.json'));
  assert.ok(data.components.some((c) => c.group === 'mobile' && c.name === '@capacitor/app'));
});

// ---------- build workflows

const WF = path.join('.github', 'workflows');
const NEW = ['mobile-android.yml', 'mobile-ios.yml'];
const OLD = fs.readdirSync(path.join(ROOT, WF)).filter((f) => !NEW.includes(f));
const text = (f) => read(path.join(WF, f));

// Lines of a block scalar (run: |) or a one-line run, as [text, line number].
function runBlocks(src) {
  const lines = src.split('\n');
  const out = [];
  lines.forEach((line, i) => {
    const m = /^(\s*)(?:- )?run:\s*(.*)$/.exec(line);
    if (!m) return;
    const indent = m[1].length;
    if (m[2] && !m[2].startsWith('|')) { out.push([m[2], i + 1]); return; }
    for (let j = i + 1; j < lines.length && (lines[j].trim() === '' || lines[j].search(/\S/) > indent); j++) {
      out.push([lines[j], j + 1]);
    }
  });
  return out;
}

const usesOf = (src) => [...src.matchAll(/uses:\s*([^\s@]+)@(\S+)/g)].map((m) => [m[1], m[2]]);

for (const f of NEW) {
  test(`${f}: manual and reusable, read-only token, timeouts, pinned actions as the others`, () => {
    const src = text(f);
    assert.match(src, /^name: .+/m);
    assert.match(src, /^on:\n(?:.*\n)*?  workflow_dispatch:/m);
    assert.match(src, /^  workflow_call:/m);
    assert.match(src, /^permissions:\n  contents: read\n/m);
    assert.doesNotMatch(src, /contents: write|packages: write|id-token: write/);
    assert.match(src, /timeout-minutes: \d+/);
    assert.match(src, /set -euo pipefail/);
    const known = new Map();
    for (const o of OLD) for (const [a, v] of usesOf(text(o))) known.set(a, v);
    for (const [a, v] of usesOf(src)) assert.equal(known.get(a), v, `${a} is pinned as in the other workflows`);
  });

  test(`${f}: secrets only in env, never in a command line or a log`, () => {
    const src = text(f);
    for (const line of src.split('\n')) {
      if (!line.includes('secrets.')) continue;
      assert.match(line, /^\s+[A-Z0-9_]+: \$\{\{ secrets\.[A-Z0-9_]+ \}\}$/, `secret only as an env value: ${line.trim()}`);
    }
    for (const [cmd, ln] of runBlocks(src)) {
      assert.doesNotMatch(cmd, /\$\{\{/, `no expression in a run line (line ${ln})`);
    }
  });

  test(`${f}: no local addresses or names`, () => {
    assert.doesNotMatch(text(f), /192\.168\.|\.local\b|\b10\.\d+\.\d+\.\d+/i);
  });

  test(`${f}: the files its steps name exist`, () => {
    const src = text(f);
    const missing = [];
    for (const [cmd, ln] of runBlocks(src)) {
      for (const m of cmd.matchAll(/(?:^|[\s"'(=])((?:mobile|scripts|licenses|test)\/[\w./-]+)/g)) {
        const p = m[1].replace(/[./]+$/, '');
        if (/\$|\*|\/build\/|outputs|\.build\//.test(p)) continue;
        if (p.startsWith('mobile/ios')) {
          assert.match(src, /mobile\/ios/, 'mobile/ios is explained in a comment');
          continue;
        }
        if (!fs.existsSync(path.join(ROOT, p))) missing.push(`${p} (line ${ln})`);
      }
    }
    assert.deepEqual(missing, []);
  });
}

test('mobile-android.yml: builds, tests, runs the conformance suite and signs or falls back to the test key', () => {
  const src = text('mobile-android.yml');
  for (const step of [
    'node mobile/scripts/build.mjs --native capacitor',
    'npx cap sync android',
    'lintRelease',
    'testDebugUnitTest',
    'mobile/lanserver-android',
    'mobile/conformance/bridge.mjs',
    'assembleRelease',
    'bundleRelease',
  ]) assert.ok(src.includes(step), `step: ${step}`);
  for (const secret of ['VIBELIFE_KEYSTORE_BASE64', 'VIBELIFE_KEYSTORE_PASSWORD', 'VIBELIFE_KEY_ALIAS']) {
    assert.ok(src.includes(`secrets.${secret}`), `uses ${secret}`);
  }
  assert.match(src, /RUNNER_TEMP/);
  assert.match(src, /if: always\(\)/, 'the keystore is removed also after a failure');
  assert.match(src, /-test/, 'the artifact name says when the test key is used');
  assert.match(src, /ubuntu-24\.04/);
  assert.match(src, /node-version: 24/);
  assert.match(src, /java-version: 21/);
  assert.match(src, /versionCode=/);
  assert.doesNotMatch(src, /run\.mjs --url/, 'the LAN part is checked through the bridge');
});

test('mobile-ios.yml: macOS, Swift tests, conformance, simulator build without signing, screenshot', () => {
  const src = text('mobile-ios.yml');
  assert.match(src, /runs-on: xcode-27/);
  for (const step of ['swift test', 'lanserver-cli', 'mobile/conformance/bridge.mjs', 'CODE_SIGNING_ALLOWED=NO', 'iphonesimulator']) {
    assert.ok(src.includes(step), `step: ${step}`);
  }
  assert.match(src, /iOS 27|iPhoneSimulator27|27/, 'selects the Xcode with the iOS 27 SDK');
  assert.match(src, /signing|Signing/, 'says what the App Store signing still needs');
  assert.doesNotMatch(src, /FORTYFALL_LAN_URL|simctl|screenshot/, 'the app in the simulator is not checked here');
});

test('desktop.yml: the release also has the phone app, signed with the same key as the Android TV app', () => {
  const src = text('desktop.yml');
  for (const job of ['phone-android', 'phone-ios']) {
    assert.match(src, new RegExp(`^  ${job}:$`, 'm'), `job: ${job}`);
  }
  assert.match(src, /^  release:\n[\s\S]*?needs: \[[^\]]*phone-android[^\]]*phone-ios[^\]]*\]/m, 'the release needs both phone jobs');
  for (const line of src.split('\n')) {
    if (!line.includes('secrets.')) continue;
    assert.match(line, /^\s+[A-Z0-9_]+: \$\{\{ secrets\.[A-Z0-9_]+ \}\}$/, `secret only as an env value: ${line.trim()}`);
  }
  for (const step of ['mobile/scripts/ios-ipa.sh', 'mobile/scripts/altstore.mjs']) {
    assert.ok(src.includes(step), `step: ${step}`);
  }
  assert.match(src, /cd mobile\/android[^\n]*assembleRelease/, 'assembleRelease for mobile/android');
  const phoneIos = /^  phone-ios:\n([\s\S]*?)(?=^  release:)/m.exec(src)[1];
  assert.match(phoneIos, /^    runs-on: xcode-27$/m, 'the job phone-ios runs on xcode-27');
});

test('CHANGELOG: the phone app has an entry for users, marked as test version', () => {
  const log = read('CHANGELOG.md');
  const section = /\n## 0\.5\.0\n([\s\S]*?)(?=\n## )/.exec(log)[1];
  assert.match(section, /phone app/i);
  assert.match(section, /Android/);
  assert.match(section, /iPhone/);
  assert.match(section, /test version/i);
  assert.match(section, /no server/i);
});
