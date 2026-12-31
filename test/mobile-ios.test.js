// The phone app on iOS (mobile/ios, Capacitor with Swift Package Manager): the ids and versions that must
// agree, the project without a signing identity, the permission text in both languages, the plugin's methods
// and events against shell.js, the icon and the privacy manifest. The Swift code is built on a Mac, not here
// (see mobile/README.md).
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const MOBILE = path.join(ROOT, 'mobile');
const IOS = path.join(MOBILE, 'ios');
const APP = path.join(IOS, 'App');
const MAIN = path.join(APP, 'App');
const APP_ID = 'io.github.braeubjoern.fortyfall';

const readText = (file) => fs.readFileSync(file, 'utf8');
const rootVersion = JSON.parse(readText(path.join(ROOT, 'package.json'))).version;
const pbxproj = () => readText(path.join(APP, 'App.xcodeproj', 'project.pbxproj'));
const infoPlist = () => readText(path.join(MAIN, 'Info.plist'));

// The value of a key in a plist written by hand: the text of the next <string> or <true/> or <false/>.
function plistString(text, key) {
  const m = text.match(new RegExp(`<key>${key}</key>\\s*<string>([^<]*)</string>`));
  return m ? m[1] : null;
}

// The strings of the array of a key.
function plistArray(text, key) {
  const m = text.match(new RegExp(`<key>${key}</key>\\s*<array>([\\s\\S]*?)</array>`));
  return m ? [...m[1].matchAll(/<string>([^<]*)<\/string>/g)].map((s) => s[1]) : null;
}

// Every value of a build setting in the project, e.g. buildSetting('MARKETING_VERSION').
function buildSetting(name) {
  return [...pbxproj().matchAll(new RegExp(`\\b${name} = ("[^"]*"|[^;\\s]+);`, 'g'))].map((m) => m[1].replace(/^"|"$/g, ''));
}

// Width, height, bit depth and colour type of a PNG, from its IHDR chunk.
function pngHeader(file) {
  const b = fs.readFileSync(file);
  assert.equal(b.subarray(1, 4).toString('latin1'), 'PNG', `${file} is a PNG`);
  return { width: b.readUInt32BE(16), height: b.readUInt32BE(20), depth: b[24], colorType: b[25] };
}

// ---------- ids, versions, the project

test('ids: the app id, the name and the bundle id of the project', () => {
  const cfg = JSON.parse(readText(path.join(MOBILE, 'capacitor.config.json')));
  assert.equal(cfg.appId, APP_ID);
  assert.equal(cfg.appName, 'Fortyfall');
  assert.equal(cfg.webDir, 'www');
  const ids = buildSetting('PRODUCT_BUNDLE_IDENTIFIER');
  assert.ok(ids.length >= 2, 'the app target and its tests have a bundle id');
  for (const id of ids) assert.equal(id, APP_ID);
});

test('deployment target 16.4 on every target, for iPhone and iPad', () => {
  const targets = buildSetting('IPHONEOS_DEPLOYMENT_TARGET');
  assert.ok(targets.length >= 2);
  for (const t of targets) assert.equal(t, '16.4');
  for (const family of buildSetting('TARGETED_DEVICE_FAMILY')) assert.equal(family, '1,2');
});

test('versions: the name is the root package version, the build number is a build setting', () => {
  for (const v of buildSetting('MARKETING_VERSION')) assert.equal(v, rootVersion);
  for (const n of buildSetting('CURRENT_PROJECT_VERSION')) assert.match(n, /^[1-9]\d*$/);
  const info = infoPlist();
  assert.equal(plistString(info, 'CFBundleShortVersionString'), '$(MARKETING_VERSION)');
  assert.equal(plistString(info, 'CFBundleVersion'), '$(CURRENT_PROJECT_VERSION)');
  const { version } = JSON.parse(readText(path.join(ROOT, 'package.json'))).scripts;
  assert.match(version, /^node mobile\/scripts\/ios-version\.mjs\b/, 'npm version raises it');
});

test('the Capacitor packages are pinned exactly, iOS included, and there is no CocoaPods', () => {
  const pkg = JSON.parse(readText(path.join(MOBILE, 'package.json')));
  const deps = { ...pkg.dependencies, ...pkg.devDependencies };
  assert.equal(deps['@capacitor/ios'], '9.2.1');
  assert.equal(deps['@capacitor/core'], '9.2.1');
  assert.equal(deps['@capacitor/cli'], '9.2.1');
  const lock = JSON.parse(readText(path.join(MOBILE, 'package-lock.json')));
  assert.equal(lock.packages['node_modules/@capacitor/ios'].version, '9.2.1');
  assert.ok(!fs.existsSync(path.join(APP, 'Podfile')), 'no Podfile: the packages come through Swift Package Manager');
  assert.ok(fs.existsSync(path.join(APP, 'CapApp-SPM', 'Package.swift')), 'Capacitor plugins come through CapApp-SPM');
  assert.doesNotMatch(pbxproj(), /Pods/, 'the project does not use CocoaPods');
});

test('the project has no team and no signing identity', () => {
  for (const v of buildSetting('DEVELOPMENT_TEAM')) assert.equal(v, '');
  for (const v of buildSetting('CODE_SIGN_IDENTITY')) assert.equal(v, '');
  for (const v of buildSetting('PROVISIONING_PROFILE_SPECIFIER')) assert.equal(v, '');
  assert.doesNotMatch(pbxproj(), /DevelopmentTeam\s*=/, 'no team in the target attributes');
});

test('the orientations are all four, on iPhone and on iPad', () => {
  const all = ['UIInterfaceOrientationPortrait', 'UIInterfaceOrientationPortraitUpsideDown',
    'UIInterfaceOrientationLandscapeLeft', 'UIInterfaceOrientationLandscapeRight'];
  assert.deepEqual([...plistArray(infoPlist(), 'UISupportedInterfaceOrientations')].sort(), [...all].sort());
  assert.deepEqual([...plistArray(infoPlist(), 'UISupportedInterfaceOrientations~ipad')].sort(), [...all].sort());
});

// ---------- permission, status bar, safe areas

test('local network: the permission text is in the app and in English and German, and there is no Bonjour', () => {
  const info = infoPlist();
  const en = plistString(info, 'NSLocalNetworkUsageDescription');
  assert.ok(en && en.length > 40, 'the English text is in Info.plist');
  assert.match(info, /<key>NSBonjourServices<\/key>\s*<array>\s*<string>_fortyfall\._tcp<\/string>\s*<\/array>/, 'the search asks for this service only');
  const strings = (lang) => readText(path.join(MAIN, `${lang}.lproj`, 'InfoPlist.strings'));
  const enStrings = strings('en').match(/"NSLocalNetworkUsageDescription"\s*=\s*"([^"]+)";/);
  const deStrings = strings('de').match(/"NSLocalNetworkUsageDescription"\s*=\s*"([^"]+)";/);
  assert.ok(enStrings && deStrings, 'both languages have the text');
  assert.notEqual(deStrings[1], enStrings[1], 'the German text is translated');
  assert.match(deStrings[1], /Netzwerk|WLAN|Gerät/, 'the German text is German');
  const pbx = pbxproj();
  assert.match(pbx, /knownRegions = \([^)]*\bde\b/, 'German is a region of the project');
});

test('status bar: light text on the dark background, the same as the Android app', () => {
  assert.equal(plistString(infoPlist(), 'UIStatusBarStyle'), 'UIStatusBarStyleLightContent');
  const cfg = JSON.parse(readText(path.join(MOBILE, 'capacitor.config.json')));
  assert.equal(cfg.plugins.SystemBars.style, 'DARK');
  assert.equal(cfg.ios.backgroundColor, '#0d1019', 'surface-950 of the default look');
  // Hidden in a game: SwiftUI asks the app's own view, UIKit the page of a server.
  assert.match(infoPlist(), /<key>UIViewControllerBasedStatusBarAppearance<\/key>\s*<true\/>/);
  assert.match(readText(path.join(MAIN, 'App.swift')), /\.statusBarHidden\(statusBar\.hidden\)/);
  assert.match(readText(path.join(MAIN, 'ServerViewPlugin.swift')), /prefersStatusBarHidden: Bool \{ StatusBar\.shared\.hidden \}/);
});

test('safe areas: no content insets from Capacitor, the page asks for viewport-fit=cover, the scroll does not bounce', () => {
  const cfg = JSON.parse(readText(path.join(MOBILE, 'capacitor.config.json')));
  assert.equal(cfg.ios.contentInset, 'never');
  assert.match(readText(path.join(MOBILE, 'shell', 'index.html')), /viewport-fit=cover/);
  // The bounce is Capacitor's: CAPBridgeViewController sets scrollView.bounces = false (node_modules/@capacitor/ios).
});

test("the page of a server fills the screen down to the bottom edge, the page keeps clear of the home indicator itself", () => {
  const swift = readText(path.join(MAIN, 'ServerViewPlugin.swift'));
  assert.match(swift, /stack\.bottomAnchor\.constraint\(equalTo: view\.bottomAnchor\)/);
  assert.doesNotMatch(swift, /stack\.bottomAnchor\.constraint\(equalTo: view\.safeAreaLayoutGuide/);
});

// ---------- the plugin and shell.js

const SWIFT = path.join(MAIN, 'LanHostPlugin.swift');
const shellJs = () => readText(path.join(MOBILE, 'shell', 'shell.js'));

test('the plugin is LanHost, with the methods shell.js calls', () => {
  const swift = readText(SWIFT);
  assert.match(swift, /public let jsName = "LanHost"/);
  const methods = new Set([...swift.matchAll(/CAPPluginMethod\(name: "(\w+)"/g)].map((m) => m[1]));
  const funcs = new Set([...swift.matchAll(/@objc(?: public)? func (\w+)\(_ call: CAPPluginCall\)/g)].map((m) => m[1]));
  // addListener is the Capacitor proxy's own method for the events below, not one of the plugin's.
  const used = new Set([...shellJs().matchAll(/\blan\.(\w+)\(/g)].map((m) => m[1]).filter((m) => m !== 'addListener'));
  assert.deepEqual([...methods].sort(), ['close', 'keepAwake', 'openSettings', 'send', 'start', 'stop'].sort());
  assert.deepEqual([...funcs].sort(), [...methods].sort(), 'each method is an @objc function of the same name');
  for (const m of used) assert.ok(methods.has(m), `shell.js calls lan.${m}, the plugin has it`);
});

test('the plugin sends the events shell.js listens to, and only those', () => {
  const swift = readText(SWIFT);
  const sent = new Set([...swift.matchAll(/notifyListeners\(\s*"(\w+)"/g)].map((m) => m[1]));
  const listened = new Set([...shellJs().matchAll(/\blan\.addListener\('(\w+)'/g)].map((m) => m[1]));
  assert.deepEqual([...sent].sort(), ['close', 'message', 'open', 'stopped']);
  assert.deepEqual([...listened].sort(), [...sent].sort());
});

test('the plugin gives the codes NETWORK and PORT, needs no permission to host, and stopped says why the lan stopped', () => {
  const swift = readText(SWIFT);
  for (const code of ['NETWORK', 'PORT']) assert.match(swift, new RegExp(`"${code}"`));
  // An outgoing connection would need the local network permission; accepting connections does not (TN3179).
  assert.doesNotMatch(swift, /NWConnection|import Network/, 'hosting opens no connection of its own');
  assert.match(swift, /reason: "system"/, 'leaving the foreground is reported as "system"');
});

test('the plugin leaves the foreground cleanly and keeps the screen awake with the idle timer', () => {
  const swift = readText(SWIFT);
  assert.match(swift, /UIApplication\.didEnterBackgroundNotification/);
  assert.match(swift, /beginBackgroundTask/);
  assert.match(swift, /endBackgroundTask/);
  assert.match(swift, /isIdleTimerDisabled/);
});

test('the bridge view controller registers the plugin and answers the app pages through its router', () => {
  // Capacitor 9's template has no storyboard: SwiftUI's CapacitorView makes the bridge controller.
  const view = readText(path.join(MAIN, 'CapacitorView.swift'));
  assert.match(view, /FortyfallViewController\(\)/);
  assert.doesNotMatch(view, /CAPBridgeViewController\(\)/);
  const vc = readText(path.join(MAIN, 'FortyfallViewController.swift'));
  assert.match(vc, /class FortyfallViewController: CAPBridgeViewController/);
  assert.match(vc, /override func capacitorDidLoad\(\)/);
  assert.match(vc, /registerPluginInstance\(LanHostPlugin\(\)\)/);
  assert.match(vc, /override func router\(\) -> Router/);
  assert.ok(!fs.existsSync(path.join(MAIN, 'Base.lproj', 'Main.storyboard')), 'no main storyboard');
  const router = readText(path.join(MAIN, 'FortyfallRouter.swift'));
  assert.match(router, /routes\.json/);
  assert.match(router, /"app"/);
});

test('the lan package is a local package of the app; swift-nio comes through it, no other remote package', () => {
  const pbx = pbxproj();
  assert.match(pbx, /relativePath = \.\.\/\.\.\/lanserver-ios;/);
  assert.match(pbx, /productName = LanServer;/);
  assert.equal((pbx.match(/XCRemoteSwiftPackageReference/g) || []).length, 0, 'swift-nio comes through lanserver-ios');
  assert.ok(fs.existsSync(path.join(MOBILE, 'lanserver-ios', 'Package.swift')));
});

// ---------- connecting to a server: AppUi, ServerView, ServerRules

const swiftFile = (name) => readText(path.join(MAIN, name));
const pluginMethods = (swift) => [...swift.matchAll(/CAPPluginMethod\(name: "(\w+)"/g)].map((m) => m[1]).sort();
const pluginFuncs = (swift) => [...swift.matchAll(/@objc func (\w+)\(_ call: CAPPluginCall\)/g)].map((m) => m[1]).sort();

test('every Swift file of the app is in the project once: build file, file reference, group and sources', () => {
  const pbx = pbxproj();
  for (const name of fs.readdirSync(MAIN).filter((f) => f.endsWith('.swift'))) {
    const ref = pbx.match(new RegExp(`^\\t\\t([0-9A-F]{24}) /\\* ${name} \\*/ = \\{isa = PBXFileReference;`, 'm'));
    const build = pbx.match(new RegExp(`^\\t\\t([0-9A-F]{24}) /\\* ${name} in Sources \\*/ = \\{isa = PBXBuildFile; fileRef = ([0-9A-F]{24}) `, 'm'));
    assert.ok(ref && build, `${name} has a file reference and a build file`);
    assert.equal(build[2], ref[1]);
    assert.equal(pbx.split(`\t\t\t\t${ref[1]} /* ${name} */,`).length, 2, `${name} is in the group`);
    assert.equal(pbx.split(`\t\t\t\t${build[1]} /* ${name} in Sources */,`).length, 2, `${name} is compiled`);
  }
  const ids = [...pbx.matchAll(/^\t\t([0-9A-F]{24}) (?:\/\*.*?\*\/ )?= \{/gm)].map((m) => m[1]);
  assert.equal(new Set(ids).size, ids.length, 'the ids are unique');
});

test('AppUi and ServerView have the methods, codes and event of the plan, and are registered', () => {
  const ui = swiftFile('AppUiPlugin.swift');
  assert.match(ui, /public let jsName = "AppUi"/);
  assert.deepEqual(pluginMethods(ui), ['haptic', 'scan', 'share', 'statusBar']);
  assert.deepEqual(pluginFuncs(ui), pluginMethods(ui));
  const codes = ui + swiftFile('NativeSheets.swift');
  for (const code of ['ARGS', 'BUSY', 'UNAVAILABLE', 'CAMERA', 'SCAN']) assert.ok(codes.includes(`"${code}"`), code);
  assert.doesNotMatch(codes, /style: \.destructive/, 'Leave looks like the other entries');

  const server = swiftFile('ServerViewPlugin.swift');
  assert.match(server, /public let jsName = "ServerView"/);
  assert.deepEqual(pluginMethods(server), ['close', 'open']);
  assert.deepEqual(pluginFuncs(server), pluginMethods(server));
  for (const code of ['ADDRESS', 'UNREACHABLE', 'CERT', 'NOT_FORTYFALL', 'CANCELLED', 'BUSY', 'ARGS']) assert.ok(server.includes(`"${code}"`), code);
  assert.deepEqual([...server.matchAll(/notifyListeners\(\s*"(\w+)"/g)].map((m) => m[1]), ['closed']);

  const vc = swiftFile('FortyfallViewController.swift');
  for (const name of ['LanHostPlugin', 'AppUiPlugin', 'ServerViewPlugin', 'ServerSearchPlugin']) assert.ok(vc.includes(`registerPluginInstance(${name}())`), name);
});

test('ServerSearch has the methods, codes and event of native.js, and asks for the announced service', () => {
  const search = swiftFile('ServerSearchPlugin.swift');
  assert.match(search, /public let jsName = "ServerSearch"/);
  assert.deepEqual(pluginMethods(search), ['start', 'stop']);
  assert.deepEqual(pluginFuncs(search), pluginMethods(search));
  for (const code of ['ARGS', 'PERMISSION', 'NETWORK']) assert.ok(search.includes(`"${code}"`), code);
  assert.deepEqual([...search.matchAll(/notifyListeners\(\s*"(\w+)"/g)].map((m) => m[1]), ['found']);
  assert.match(search, /"_fortyfall\._tcp"/);
});

test('the view of a server gets no way into the app and refuses what a page may not use', () => {
  const swift = swiftFile('ServerViewPlugin.swift');
  assert.doesNotMatch(swift, /WKScriptMessageHandler|addUserScript|WKUserScript|callAsyncJavaScript/);
  assert.equal((swift.match(/evaluateJavaScript\(/g) || []).length, 3, 'the page\'s menu, the page\'s menu button, and the place of the camera');
  assert.match(swift, /evaluateJavaScript\("window\.VLThemes && VLThemes\.setCut && VLThemes\.setCut\(\\\(value\)\)"\)/);
  assert.match(swift, /isInspectable = false/);
  assert.doesNotMatch(swift, /useCredential|URLCredential\(/, 'no certificate is accepted by hand');
  assert.doesNotMatch(swift, /\.download\b/);
  assert.equal((swift.match(/decisionHandler\(\.deny\)/g) || []).length, 3, 'camera and microphone, motion, location');
  assert.match(swift, /applicationNameForUserAgent = "Mobile\/15E148 FortyfallApp\/1"/);
});

test('ServerRules needs only Foundation, and its Swift test reads the shared addresses', () => {
  assert.deepEqual(swiftFile('ServerRules.swift').match(/^import .*$/gm), ['import Foundation']);
  assert.ok(readText(path.join(IOS, 'ServerRulesTests', 'ServerRulesTests.swift')).includes('conformance/addresses.json'));
});

test('camera: the reason is in the app and in English and German', () => {
  const en = plistString(infoPlist(), 'NSCameraUsageDescription');
  assert.ok(en);
  assert.ok(readText(path.join(MAIN, 'en.lproj', 'InfoPlist.strings')).includes(`"NSCameraUsageDescription" = "${en}";`));
  assert.match(readText(path.join(MAIN, 'de.lproj', 'InfoPlist.strings')), /"NSCameraUsageDescription" = "Den QR-Code [^"]+";/);
  // A page of a server could ask for these: without a reason in Info.plist the system refuses them.
  assert.doesNotMatch(infoPlist(), /NSMicrophoneUsageDescription|NSLocation|NSPhotoLibrary/);
});

test('http is only allowed in the own network', () => {
  const info = infoPlist();
  assert.match(info, /<key>NSAllowsLocalNetworking<\/key>\s*<true\/>/);
  assert.doesNotMatch(info, /NSAllowsArbitraryLoads/);
  const domains = [...info.matchAll(/<key>([^<]+)<\/key>\s*<dict>\s*<key>NSExceptionAllowsInsecureHTTPLoads<\/key>\s*<true\/>\s*<\/dict>/g)].map((m) => m[1]);
  assert.deepEqual(domains, ['10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16', '169.254.0.0/16', '100.64.0.0/10', 'fc00::/7', 'fe80::/10']);
});

// ---------- icon, launch screen, privacy

test('the app icon is 1024 px, square, and has no alpha channel', () => {
  const set = path.join(MAIN, 'Assets.xcassets', 'AppIcon.appiconset');
  const contents = JSON.parse(readText(path.join(set, 'Contents.json')));
  const icon = contents.images.find((i) => i.size === '1024x1024');
  assert.ok(icon, 'a 1024x1024 entry');
  const header = pngHeader(path.join(set, icon.filename));
  assert.equal(header.width, 1024);
  assert.equal(header.height, 1024);
  assert.ok(header.colorType === 0 || header.colorType === 2, 'colour type RGB or grey, no alpha');
});

test('the launch screen uses the surface colour of the app and the splash image', () => {
  const storyboard = readText(path.join(MAIN, 'Base.lproj', 'LaunchScreen.storyboard'));
  // #0d1019 in the 0..1 values of a storyboard colour
  assert.match(storyboard, /red="0\.05098039\d*" green="0\.06274509\d*" blue="0\.09803921\d*"/);
  assert.match(storyboard, /image name="Splash"/);
  assert.ok(fs.existsSync(path.join(MAIN, 'Assets.xcassets', 'Splash.imageset')));
});

test('the privacy manifest: no tracking, no collected data, and the reasons of the APIs the code uses', () => {
  const text = readText(path.join(MAIN, 'PrivacyInfo.xcprivacy'));
  assert.match(text, /<key>NSPrivacyTracking<\/key>\s*<false\/>/);
  assert.match(text, /<key>NSPrivacyCollectedDataTypes<\/key>\s*<array\/>/);
  assert.match(text, /<key>NSPrivacyAccessedAPITypes<\/key>\s*<array\/?>/);
});

// ---------- the native part and the build

test('storage is the same as on Android: the native part of the build is native.capacitor.js', () => {
  const cfg = JSON.parse(readText(path.join(MOBILE, 'capacitor.config.json')));
  assert.equal(cfg.webDir, 'www');
  assert.match(readText(path.join(MOBILE, 'scripts', 'build.mjs')), /native\.capacitor\.js/);
});

test('the generated folders of the Capacitor build are not in git', () => {
  const ignore = readText(path.join(ROOT, '.gitignore'));
  assert.match(ignore, /mobile\/ios\/App\/App\/public\//);
  assert.match(ignore, /mobile\/ios\/App\/App\/capacitor\.config\.json/);
  assert.match(ignore, /mobile\/ios\/App\/CapApp-SPM\/\.build\//);
  assert.match(ignore, /mobile\/ios\/App\/CapApp-SPM\/symlinks\//);
  assert.match(ignore, /xcuserdata/);
});
