// Writes the license notices that the about page (/about) shows and links to:
//   public/licenses.json  components with version, license and link (for the page)
//   public/licenses.txt   Fortyfall's own license, the Fan Content notice and the full license text of every component
// Sources: the dependency packages Fortyfall uses at runtime (runtime-files.mjs; exactly what server,
// desktop app and container ship), the compiled Tailwind CSS, and licenses/*.txt for the desktop
// runtime (Electrobun, Bun) and the Node.js runtime of the Android TV app.
// Run after changing dependencies: npm run licenses (a test checks that the files are up to date).
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runtimeFiles } from './runtime-files.mjs';
import { mobileComponents } from './mobile-licenses.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (...p) => readFileSync(join(root, ...p), 'utf8');
const pkg = JSON.parse(read('package.json'));

function licenseText(dir) {
  const file = readdirSync(dir).find((f) => /^(licen[sc]e|copying|ofl)(\.|$|-)/i.test(f));
  return file ? readFileSync(join(dir, file), 'utf8').trim() : null;
}

function repoUrl(p) {
  const r = typeof p.repository === 'string' ? p.repository : p.repository && p.repository.url;
  const url = p.homepage || r || '';
  return url.replace(/^git\+/, '').replace(/\.git$/, '').replace(/^git:\/\//, 'https://').replace(/^github:/, 'https://github.com/');
}

// Only the packages Fortyfall really uses at runtime (the ones the builds ship, see prune-deps.mjs).
const npm = [];
const packages = [...runtimeFiles(root).packages];
// Fonts that only the phone app's start screen uses are not on the server.
for (const [, name] of read('mobile', 'shell', 'shell.css').matchAll(/url\(\s*["']?\/fonts\/([^/"')]+)/g)) {
  const dir = join(root, 'node_modules', '@fontsource', name);
  if (!packages.some((x) => x.dir === dir)) packages.push({ dir, pj: JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) });
}
for (const { dir, pj: p } of packages) {
  const text = licenseText(dir);
  if (!text) throw new Error(`No license file in ${dir}`);
  npm.push({ name: p.name, version: p.version, license: p.license, url: repoUrl(p), text, group: p.name.startsWith('@fontsource/') ? 'fonts' : 'npm' });
}
npm.sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version));
// The same package version can be installed in several places: list it once.
for (let i = npm.length - 1; i > 0; i--) if (npm[i].name === npm[i - 1].name && npm[i].version === npm[i - 1].version) npm.splice(i, 1);

// Shipped as compiled CSS (public/css), not as a package.
const tw = JSON.parse(read('node_modules/tailwindcss/package.json'));
const tailwind = { name: 'tailwindcss', version: tw.version, license: tw.license, url: 'https://tailwindcss.com', text: licenseText(join(root, 'node_modules/tailwindcss')), group: 'css' };

// Desktop app only (Hutch/Electrobun build), license files kept in licenses/.
const electrobun = /electrobun:\s*\{[^}]*version:\s*"([^"]+)"/.exec(read('desktop/hutch.config.ts'))[1];
const desktop = [
  { name: 'Electrobun', version: electrobun, license: 'MIT', url: 'https://github.com/blackboardsh/electrobun', text: read('licenses/electrobun.txt').trim(), group: 'desktop' },
  { name: 'Bun', version: `(with Electrobun ${electrobun})`, license: 'MIT; includes JavaScriptCore/WebKit (LGPL-2.1) and other libraries', url: 'https://bun.sh/docs/project/licensing', text: read('licenses/bun.txt').trim(), group: 'desktop' },
];

// Android TV app only (server on the TV): Node.js built for Android, version from android-tv/node/node.env.
const nodeVersion = /^NODE_VERSION=(.+)$/m.exec(read('android-tv/node/node.env'))[1].trim();
const android = [
  { name: 'Node.js', version: nodeVersion, license: 'MIT; includes V8, OpenSSL, ICU and other libraries (see text)', url: 'https://nodejs.org', text: read('licenses/nodejs.txt').trim(), group: 'android' },
];

// The phone app: Capacitor, Netty and SwiftNIO (mobile.json) and the Android libraries (android-app.json).
const mobile = mobileComponents(root);
const all = [...npm, tailwind, ...desktop, ...android, ...mobile.app, ...mobile.android];
const json = {
  app: { name: 'Fortyfall', version: pkg.build ? `${pkg.version}pr${pkg.build}` : pkg.version, license: pkg.license, source: repoUrl(pkg).replace(/#readme$/, '') },
  components: all.map(({ text, notice, apache, ...c }) => c),
};

const rule = '='.repeat(78);
let txt = `Fortyfall ${json.app.version}\nLicense notices\n\n${rule}\nFortyfall — ${pkg.license}\nSource code: ${json.app.source}\n${rule}\n\n${read('LICENSE').trim()}\n`;
// The notice that the Fan Content Policy of Wizards of the Coast asks for (word for word, also in public/about.html).
const FAN_CONTENT = 'Fortyfall is unofficial Fan Content permitted under the Fan Content Policy. Not approved/endorsed by Wizards. Portions of the materials used are property of Wizards of the Coast. ©Wizards of the Coast LLC.';
txt += `\n\n${rule}\nWizards of the Coast — Fan Content Policy\nhttps://company.wizards.com/en/legal/fancontentpolicy\n${rule}\n\n${FAN_CONTENT}\n`;
for (const c of all) {
  // Apache-2.0 is printed once, after the components (their notices stay with them).
  const body = c.apache ? ['Licensed under the Apache License, Version 2.0; its text is printed once below.', c.notice] : [c.text, c.notice];
  txt += `\n\n${rule}\n${c.name} ${c.version} — ${c.license}\n${c.url}\n${rule}\n\n${body.filter(Boolean).join('\n\n')}\n`;
}
if (all.some((c) => c.apache)) {
  txt += `\n\n${rule}\nApache License, Version 2.0\n${rule}\n\n${readFileSync(join(root, 'licenses/mobile/Apache-2.0.txt'), 'utf8').trim()}\n`;
}

const files = { 'public/licenses.json': JSON.stringify(json, null, 1) + '\n', 'public/licenses.txt': txt };
if (process.argv.includes('--check')) {
  // Used by the tests: fail if the files don't match the installed dependencies.
  const stale = Object.entries(files).filter(([f, content]) => !existsSync(join(root, f)) || read(f) !== content);
  if (stale.length) {
    console.error(`Out of date: ${stale.map(([f]) => f).join(', ')}. Run: npm run licenses`);
    process.exit(1);
  }
} else {
  for (const [f, content] of Object.entries(files)) writeFileSync(join(root, f), content);
  console.log(`Wrote public/licenses.json and public/licenses.txt (${all.length} components)`);
}
