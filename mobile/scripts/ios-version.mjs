// Writes the version of the root package.json into the Xcode project, and a build number made from it: 1.2.3 is
// 10203, so each version has a higher one. npm runs this with every `npm version`.
import { readFileSync, writeFileSync } from 'node:fs';

const { version } = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
const [major, minor, patch] = version.split('-')[0].split('.').map(Number);
if (minor > 99 || patch > 99) throw new Error(`${version}: the build number has room for 99 minor and patch versions`);
const build = major * 10000 + minor * 100 + patch;
const project = new URL('../ios/App/App.xcodeproj/project.pbxproj', import.meta.url);
writeFileSync(project, readFileSync(project, 'utf8')
  .replace(/MARKETING_VERSION = [^;]*;/g, `MARKETING_VERSION = ${version};`)
  .replace(/CURRENT_PROJECT_VERSION = [^;]*;/g, `CURRENT_PROJECT_VERSION = ${build};`));
