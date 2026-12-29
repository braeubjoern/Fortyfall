// The phone app's components for the about page (scripts/licenses.mjs): what Capacitor, Netty and SwiftNIO
// ship. Versions are read from the files where they stand (mobile/package-lock.json, Gradle and SwiftPM files);
// the Android libraries that only Gradle resolves are in licenses/android-app.json. A version that
// does not match its file throws, so the license files cannot drift from the build.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const read = (root, f) => readFileSync(join(root, f), 'utf8');

function versionOf(root, { file, npm, swift, regex, of, is }) {
  const text = read(root, file);
  if (npm) {
    const v = JSON.parse(text).packages?.[`node_modules/${npm}`]?.version;
    if (!v) throw new Error(`${npm} is not in ${file}`);
    // A library that the package pins: look at its Package.swift again when the package changes.
    if (is && v !== of) throw new Error(`${npm} is ${v}, licenses/mobile.json was checked with ${of}`);
    return is || v;
  }
  if (swift) {
    const pin = JSON.parse(text).pins.find((p) => p.identity === swift);
    if (!pin) throw new Error(`${swift} is not in ${file}`);
    return pin.state.version;
  }
  const m = new RegExp(regex).exec(text);
  if (!m) throw new Error(`${regex} not found in ${file}`);
  return m[1];
}

// { app: [components of mobile.json], android: [components of android-app.json] }, all with group "mobile".
export function mobileComponents(root) {
  const manifest = JSON.parse(read(root, 'licenses/mobile.json'));
  const android = JSON.parse(read(root, 'licenses/android-app.json'));
  const component = (c) => ({
    name: c.name,
    version: versionOf(root, c.version),
    license: c.license,
    url: c.url,
    group: 'mobile',
    apache: !!c.apache,
    text: c.text ? read(root, c.text).trim() : null,
    notice: c.notice ? read(root, c.notice).trim() : null,
  });
  return {
    app: manifest.components.map(component),
    android: android.components.map((c) => ({ ...c, group: 'mobile', apache: c.license === 'Apache-2.0', text: c.text ? read(root, c.text).trim() : null, notice: null })),
  };
}
