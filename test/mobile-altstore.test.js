// The AltStore source (mobile/scripts/altstore.mjs) against the Xcode project and the files it links to.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const ROOT = path.join(__dirname, '..');
const { version } = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const load = () => import(pathToFileURL(path.join(ROOT, 'mobile', 'scripts', 'altstore.mjs')).href);
const ipa = `Fortyfall-${version}-ios.ipa`;

test('AltStore: ids, version and build number are those of the app', async () => {
  const { source } = await load();
  const [app] = source({ ipa, size: 1234, date: '2027-01-02' }).apps;
  assert.equal(app.bundleIdentifier, 'io.github.braeubjoern.fortyfall');
  const [v] = app.versions;
  const [major, minor, patch] = version.split('-')[0].split('.').map(Number);
  assert.equal(v.version, version);
  assert.equal(v.buildVersion, String(major * 10000 + minor * 100 + patch));
  assert.equal(v.minOSVersion, '16.4');
  assert.equal(v.size, 1234);
  assert.equal(v.date, '2027-01-02');
  assert.equal(v.downloadURL, `https://github.com/braeubjoern/Fortyfall/releases/download/v${version}/${ipa}`);
});

test('AltStore: the source names exactly the permissions of the app, and there are no entitlements', async () => {
  const { source } = await load();
  const { privacy, entitlements } = source({ ipa, size: 1, date: '2027-01-02' }).apps[0].appPermissions;
  assert.deepEqual(Object.keys(privacy).sort(), ['NSCameraUsageDescription', 'NSLocalNetworkUsageDescription']);
  for (const reason of Object.values(privacy)) assert.ok(reason.length > 20);
  assert.deepEqual(entitlements, []);
  assert.doesNotMatch(fs.readFileSync(path.join(ROOT, 'mobile/ios/App/App.xcodeproj/project.pbxproj'), 'utf8'), /CODE_SIGN_ENTITLEMENTS/);
});

test('AltStore: every text is filled, and the linked pictures are in the repository', async () => {
  const { source } = await load();
  const json = source({ ipa, size: 1, date: '2027-01-02' });
  const [app] = json.apps;
  for (const text of [json.name, json.subtitle, json.description, app.localizedDescription, app.versions[0].localizedDescription]) {
    assert.ok(text && !text.includes('##'), text);
  }
  assert.match(app.localizedDescription, /AI-generated\.$/, 'the whole description');
  const raw = `https://raw.githubusercontent.com/braeubjoern/Fortyfall/v${version}/`;
  for (const url of [json.iconURL, app.iconURL, ...app.screenshots.map((s) => s.imageURL)]) {
    assert.ok(url.startsWith(raw), url);
    assert.ok(fs.existsSync(path.join(ROOT, url.slice(raw.length))), url);
  }
});

test('AltStore: an app of another version is refused', async () => {
  const { source } = await load();
  assert.throws(() => source({ ipa: 'Fortyfall-0.0.1-ios.ipa', size: 1, date: '2027-01-02' }), /not the app of version/);
});
