// Writes altstore.json, the source that AltStore Classic reads (https://faq.altstore.io/developers/make-a-source).
// Texts come from altstore.md in this folder, versions and permissions from the Xcode project, so nothing is typed twice.
// The file belongs into the GitHub release next to the .ipa: its address, SOURCE below, always leads to the newest release.
//   node mobile/scripts/altstore.mjs <ipa> [out file, default altstore.json beside the ipa]
import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const REPO = 'braeubjoern/Fortyfall';
export const SOURCE = `https://github.com/${REPO}/releases/latest/download/altstore.json`;
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (file) => readFileSync(join(root, file), 'utf8');

export function source({ ipa, size, date }) {
  const { version } = JSON.parse(read('package.json'));
  if (ipa !== `Fortyfall-${version}-ios.ipa`) throw new Error(`${ipa} is not the app of version ${version}`);
  const project = read('mobile/ios/App/App.xcodeproj/project.pbxproj');
  const setting = (name) => project.match(new RegExp(`\\b${name} = ([^;]+);`))[1];
  const store = read('mobile/scripts/altstore.md');
  const text = (heading) => {
    const m = store.match(new RegExp(`^## ${heading}\\n+([\\s\\S]*?)\\s*(?=^## |$(?![\\s\\S]))`, 'm'));
    if (!m) throw new Error(`mobile/scripts/altstore.md has no "${heading}"`);
    return m[1];
  };
  // AltStore refuses an app that asks for more than its source names.
  const privacy = Object.fromEntries([...read('mobile/ios/App/App/Info.plist')
    .matchAll(/<key>(\w+UsageDescription)<\/key>\s*<string>([^<]*)<\/string>/g)].map((m) => [m[1], m[2]]));
  // Pictures come from the tag of the release, so they fit the version.
  const raw = `https://raw.githubusercontent.com/${REPO}/v${version}`;
  const icon = `${raw}/mobile/ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-1024.png`;
  const shot = (name) => ({ imageURL: `${raw}/docs/img/${name}.webp`, width: 840, height: 1636 });

  return {
    name: text('Name'),
    subtitle: text('Subtitle'),
    description: text('Short description'),
    iconURL: icon,
    website: `https://github.com/${REPO}`,
    tintColor: '#b92d22',
    apps: [{
      name: text('Name'),
      bundleIdentifier: setting('PRODUCT_BUNDLE_IDENTIFIER'),
      developerName: REPO.split('/')[0],
      subtitle: text('Subtitle'),
      localizedDescription: text('Description'),
      iconURL: icon,
      tintColor: '#b92d22',
      category: 'utilities',
      screenshots: ['app-start', 'app-table'].map(shot),
      versions: [{
        version,
        buildVersion: setting('CURRENT_PROJECT_VERSION'),
        date,
        localizedDescription: text('What is new'),
        downloadURL: `https://github.com/${REPO}/releases/download/v${version}/${ipa}`,
        size,
        minOSVersion: setting('IPHONEOS_DEPLOYMENT_TARGET'),
      }],
      appPermissions: { entitlements: [], privacy },
    }],
    news: [],
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [ipa, out] = process.argv.slice(2);
  if (!ipa) throw new Error('usage: node mobile/scripts/altstore.mjs <ipa> [out file]');
  const file = out || join(dirname(ipa), 'altstore.json');
  const json = source({ ipa: basename(ipa), size: statSync(ipa).size, date: new Date().toISOString().slice(0, 10) });
  writeFileSync(file, `${JSON.stringify(json, null, 2)}\n`);
  console.log(`${file}, for ${SOURCE}`);
}
