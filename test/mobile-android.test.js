// The phone app on Android (mobile/android, Capacitor): the ids and versions that must agree, the one
// permission, the backup rules, and the native part for storage, which runs as a plain script here with
// a fake Capacitor. The Gradle build and the emulator checks run elsewhere (see mobile/README.md).
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const MOBILE = path.join(ROOT, 'mobile');
const ANDROID = path.join(MOBILE, 'android');
const APP = path.join(ANDROID, 'app');
const MAIN = path.join(APP, 'src', 'main');
const MAIN_KOTLIN = path.join(MAIN, 'kotlin', 'io', 'github', 'braeubjoern', 'fortyfall');
const APP_ID = 'io.github.braeubjoern.fortyfall';
const NOT_FOUND = 'OS-PLUG-FILE-0008';

const readText = (file) => fs.readFileSync(file, 'utf8');

// ---------- ids and versions

test('ids and versions agree in capacitor.config.json and Gradle', () => {
  const cfg = JSON.parse(readText(path.join(MOBILE, 'capacitor.config.json')));
  assert.equal(cfg.appId, APP_ID);
  assert.equal(cfg.appName, 'Fortyfall');
  assert.equal(cfg.webDir, 'www');
  assert.equal(cfg.android.minWebViewVersion, 111);

  const gradle = readText(path.join(APP, 'build.gradle'));
  const ext = readText(path.join(ANDROID, 'variables.gradle'));
  assert.match(gradle, new RegExp(`namespace\\s*=?\\s*["']${APP_ID.replace(/\./g, '\\.')}["']`));
  assert.match(gradle, new RegExp(`applicationId\\s*["']${APP_ID.replace(/\./g, '\\.')}["']`));
  assert.match(ext, /minSdkVersion\s*=\s*26\b/);
  assert.match(ext, /compileSdkVersion\s*=\s*37\b/);
  assert.match(ext, /targetSdkVersion\s*=\s*37\b/);
  // The version name is the server's, read from the root package.json; the code comes from a property.
  assert.match(gradle, /parse\(file\('\.\.\/\.\.\/\.\.\/package\.json'\)\)/);
  assert.match(gradle, /versionName\s+serverVersion\b/);
  // The version name gets the build number of package.json as pr number.
  assert.match(gradle, /\.build\b/);
  assert.match(gradle, /gradleProperty\(\s*["']versionCode["']\s*\)/);
});

// The app's version is the server's, in the root package.json only: mobile/package.json is private, no version.
test('mobile/package.json has no version, so there is only one to keep', () => {
  const pkg = JSON.parse(readText(path.join(MOBILE, 'package.json')));
  assert.equal(pkg.version, undefined);
});

test('the Capacitor packages are pinned exactly, and only in mobile/package.json', () => {
  const pkg = JSON.parse(readText(path.join(MOBILE, 'package.json')));
  const deps = { ...pkg.dependencies, ...pkg.devDependencies };
  assert.equal(deps['@capacitor/android'], '9.2.1');
  assert.equal(deps['@capacitor/filesystem'], '9.0.0');
  assert.equal(deps['@capacitor/app'], '9.0.3');
  assert.ok(deps['@capacitor/core'] && deps['@capacitor/cli'], 'core and cli are listed');
  for (const [name, version] of Object.entries(deps)) {
    if (name.startsWith('@capacitor/')) assert.match(version, /^\d+\.\d+\.\d+$/, `${name} is pinned`);
  }
  const root = JSON.parse(readText(path.join(ROOT, 'package.json')));
  assert.ok(!Object.keys({ ...root.dependencies, ...root.devDependencies }).some((n) => n.startsWith('@capacitor/')));
});

// ---------- manifest, backup, permissions

test('the manifest asks for the internet, the local network, vibration and the camera only, no backup', () => {
  // The local network is asked for at run time on Android 17 and later (LanHostPlugin); VIBRATE is for the shell,
  // CAMERA for the QR code scanner.
  const manifest = readText(path.join(MAIN, 'AndroidManifest.xml'));
  const permissions = [...manifest.matchAll(/<uses-permission\s+android:name="([^"]+)"(?! tools:node="remove")/g)].map((m) => m[1]);
  assert.deepEqual(permissions, ['android.permission.INTERNET', 'android.permission.ACCESS_LOCAL_NETWORK', 'android.permission.VIBRATE', 'android.permission.CAMERA']);
  assert.match(manifest, /<uses-feature android:name="android\.hardware\.camera" android:required="false"/, 'no camera needed to install');
  assert.match(manifest, /android:allowBackup="false"/);
  assert.match(manifest, /android:dataExtractionRules="@xml\/[a-z_]+"/);
  assert.doesNotMatch(manifest, /usesCleartextTraffic="true"/);
  assert.doesNotMatch(manifest, /android:debuggable="true"/);
});

test('http is allowed by the network config, with a word on where its limit is, and only system certificates count', () => {
  assert.match(readText(path.join(MAIN, 'AndroidManifest.xml')), /android:networkSecurityConfig="@xml\/network_security_config"/);
  const config = readText(path.join(MAIN, 'res', 'xml', 'network_security_config.xml'));
  assert.match(config, /<base-config cleartextTrafficPermitted="true">/);
  assert.match(config, /<!--[\s\S]*ServerRules[\s\S]*-->/);
  assert.deepEqual([...config.matchAll(/<certificates src="([^"]+)"/g)].map((m) => m[1]), ['system']);
});

test('the backup rules exclude everything, for the cloud and for device transfer', () => {
  const m = readText(path.join(MAIN, 'AndroidManifest.xml')).match(/android:dataExtractionRules="@xml\/([a-z_]+)"/);
  const rules = readText(path.join(MAIN, 'res', 'xml', `${m[1]}.xml`));
  for (const section of ['cloud-backup', 'device-transfer']) {
    const body = rules.match(new RegExp(`<${section}>([\\s\\S]*?)</${section}>`));
    assert.ok(body, `${section} is there`);
    for (const domain of ['root', 'file', 'database', 'sharedpref', 'external']) {
      assert.match(body[1], new RegExp(`<exclude\\s+domain="${domain}"`), `${section} excludes ${domain}`);
    }
    assert.doesNotMatch(body[1], /<include/, `${section} includes nothing`);
  }
});

test('the routes are served as their own pages: html5mode is off, or every route is the start page', () => {
  // With html5mode on, Capacitor answers every path without a dot with index.html, so /play would show the shell.
  const cfg = JSON.parse(readText(path.join(MOBILE, 'capacitor.config.json')));
  assert.equal(cfg.server.html5mode, false);
  // Capacitor asks the RouteProcessor only for paths with an extension: the app's pages are served by its client.
  assert.match(readText(path.join(MAIN_KOTLIN, 'MainActivity.kt')), /setWebViewClient\(/);
});

test('the page is laid out between the bars: the app pads it, Capacitor does not', () => {
  // Capacitor's native mode skips the padding when the page asks for viewport-fit=cover, and the shell
  // reads no env() insets: so the padding is the app's, with the bars and the keyboard.
  const cfg = JSON.parse(readText(path.join(MOBILE, 'capacitor.config.json')));
  assert.equal(cfg.plugins.SystemBars.insetsHandling, 'disable');
  assert.equal(cfg.plugins.SystemBars.style, 'DARK');
  const activity = readText(path.join(MAIN_KOTLIN, 'MainActivity.kt'));
  assert.match(activity, /setOnApplyWindowInsetsListener/);
  assert.match(activity, /systemBars\(\)/);
  assert.match(activity, /ime\(\)/);
  // The page gets no insets of its own, so its env(safe-area-inset-*) adds nothing to the padding above.
  assert.match(activity, /setInsets\(\s*WindowInsetsCompat\.Type\.systemBars\(\)\s*,\s*Insets\.NONE\s*\)/);
  assert.match(activity, /setInsets\(\s*WindowInsetsCompat\.Type\.displayCutout\(\)\s*,\s*Insets\.NONE\s*\)/);
  assert.match(activity, /setInsets\(\s*WindowInsetsCompat\.Type\.ime\(\)\s*,\s*Insets\.NONE\s*\)/);
});

test('no WebView at all: the activity stops before it uses the bridge, and Capacitor shows its own page', () => {
  const activity = readText(path.join(MAIN_KOTLIN, 'MainActivity.kt'));
  assert.match(activity, /super\.onCreate\(savedInstanceState\)\s*\n(\s*\/\/[^\n]*\n)*\s*if \(bridge == null\) return/);
  assert.ok(activity.indexOf('bridge == null') < activity.indexOf('setWebViewClient('), 'the check comes before the client');
});

test('an old WebView gets the page that says to update it: errorPath, English and German, plain HTML', () => {
  const cfg = JSON.parse(readText(path.join(MOBILE, 'capacitor.config.json')));
  assert.equal(cfg.server.errorPath, 'old-webview.html');
  assert.equal(cfg.android.minWebViewVersion, 111);
  const page = readText(path.join(MOBILE, 'shell', 'old-webview.html'));
  assert.doesNotMatch(page, /<script/i, 'the page has no script');
  assert.doesNotMatch(page, /var\(|calc\(|clamp\(|@media|grid|flex|<link/, 'no modern CSS and no stylesheet');
  assert.match(page, /<p lang="en">[\s\S]*Android System WebView[\s\S]*Chrome[\s\S]*Play Store/);
  assert.match(page, /<p lang="de">[\s\S]*Android System WebView[\s\S]*Chrome[\s\S]*Play Store/);
});

test('the generated Gradle files of Capacitor are not in git', () => {
  const lines = readText(path.join(ROOT, '.gitignore')).split('\n');
  for (const f of ['mobile/android/capacitor.settings.gradle', 'mobile/android/app/capacitor.build.gradle']) {
    assert.ok(lines.includes(f), `${f} is ignored`);
  }
});

test('rotation does not recreate the activity', () => {
  const manifest = readText(path.join(MAIN, 'AndroidManifest.xml'));
  const activity = manifest.match(/<activity[^>]*android:name="\.MainActivity"[^>]*>/);
  assert.ok(activity, 'MainActivity is declared');
  // The font size, the bold text and the layout direction also change the configuration of a running app.
  for (const change of ['orientation', 'screenSize', 'smallestScreenSize', 'screenLayout', 'fontScale', 'fontWeightAdjustment', 'layoutDirection', 'colorMode']) {
    assert.match(activity[0], new RegExp(`android:configChanges="[^"]*${change}`));
  }
});

// ---------- native part: storage and lan, as a plain script

const NATIVE = path.join(MOBILE, 'shell', 'native.capacitor.js');

// A Capacitor with the Filesystem plugin on a map. Each call waits delay(ms) first, so the order of
// calls that overlap can be tested; a missing file is rejected the way the plugin does it.
function fakeCapacitor({ delay = () => 0, lanHost = null, app = null, platform = 'android', plugins = {} } = {}) {
  let folder = platform !== 'ios'; // on iOS the folder without backup is not there at first
  const files = new Map();
  const calls = [];
  const wait = (method, p) => new Promise((resolve) => setTimeout(resolve, delay(method, p)));
  const notFound = (p) => {
    const e = new Error(`'readFile' failed because file at '${p}' does not exist.`);
    e.code = NOT_FOUND;
    return e;
  };
  const Filesystem = {
    async readFile({ path: p, directory, encoding }) {
      calls.push(['readFile', p, directory, encoding]);
      await wait('readFile', p);
      if (!files.has(p)) throw notFound(p);
      return { data: files.get(p) };
    },
    async writeFile({ path: p, data, directory, encoding, recursive }) {
      calls.push(['writeFile', p, directory, encoding]);
      await wait('writeFile', p);
      if (!folder && !recursive) throw new Error('Missing parent directory');
      folder = true;
      files.set(p, data);
      return { uri: p };
    },
    async rename({ from, to, directory, toDirectory }) {
      calls.push(['rename', from, to, directory, toDirectory]);
      await wait('rename', from);
      if (!files.has(from)) throw notFound(from);
      files.set(to, files.get(from));
      files.delete(from);
    },
  };
  const Plugins = { Filesystem, ...plugins };
  if (lanHost) Plugins.LanHost = lanHost;
  if (app) Plugins.App = app;
  return {
    files,
    calls,
    Plugins,
    getPlatform: () => platform,
    isPluginAvailable: (name) => name in Plugins,
  };
}

function loadNative(capacitor) {
  const sandbox = { window: { Capacitor: capacitor }, console };
  vm.runInNewContext(readText(NATIVE), sandbox, { filename: NATIVE });
  return sandbox.window.FortyfallNative;
}

test('storage: the saved text comes back, and a missing file gives null', async () => {
  const cap = fakeCapacitor();
  const native = loadNative(cap);
  assert.equal(await native.storage.read(), null);
  await native.storage.write('{"state":1}');
  assert.equal(await native.storage.read(), '{"state":1}');
});

test('storage: on iOS the game is in the folder that is left out of backups, and the first save creates it', async () => {
  const cap = fakeCapacitor({ platform: 'ios' });
  const native = loadNative(cap);
  assert.equal(await native.storage.read(), null);
  await native.storage.write('one');
  assert.equal(await native.storage.read(), 'one');
  assert.ok(cap.calls.length >= 5);
  for (const c of cap.calls) assert.ok(c.includes('LIBRARY_NO_CLOUD') && !c.includes('DATA'), c.join(' '));
});

test('storage: a write goes to session.json.tmp and is then renamed over session.json', async () => {
  const cap = fakeCapacitor();
  const native = loadNative(cap);
  await native.storage.write('one');
  assert.deepEqual(cap.calls.map((c) => c[0]), ['writeFile', 'rename']);
  assert.equal(cap.calls[0][1], 'session.json.tmp');
  assert.equal(cap.calls[1][1], 'session.json.tmp');
  assert.equal(cap.calls[1][2], 'session.json');
  for (const c of cap.calls) assert.equal(c[c.length - 2], 'DATA');
  assert.equal(cap.files.get('session.json'), 'one');
  assert.equal(cap.files.has('session.json.tmp'), false);
});

test('storage: a second write is still the last one, even when the first is slower', async () => {
  const cap = fakeCapacitor();
  let slowOnce = true;
  const writeFile = cap.Plugins.Filesystem.writeFile;
  cap.Plugins.Filesystem.writeFile = async (opts) => {
    if (slowOnce) {
      slowOnce = false;
      await new Promise((r) => setTimeout(r, 40));
    }
    return writeFile(opts);
  };
  const native = loadNative(cap);
  await Promise.all([native.storage.write('first'), native.storage.write('second')]);
  assert.equal(cap.files.get('session.json'), 'second');
  assert.deepEqual(cap.calls.filter((c) => c[0] === 'rename').map((c) => c[2]), ['session.json', 'session.json']);
});

test('storage: a failed write rejects and keeps the saved game', async () => {
  const cap = fakeCapacitor();
  const native = loadNative(cap);
  await native.storage.write('kept');
  cap.Plugins.Filesystem.writeFile = async () => { throw new Error('no space left'); };
  await assert.rejects(native.storage.write('lost'), /no space left/);
  assert.equal(cap.files.get('session.json'), 'kept');
});

test('storage: a save that was cut off before the rename is read from the temporary file, half a text is not', async () => {
  const cap = fakeCapacitor();
  const native = loadNative(cap);
  cap.files.set('session.json.tmp', '{"a":');
  assert.equal(await native.storage.read(), null);
  cap.files.set('session.json.tmp', '{"a":1}');
  assert.equal(await native.storage.read(), '{"a":1}');
  cap.files.set('session.json', '{"a":0}');
  assert.equal(await native.storage.read(), '{"a":0}');
});

test('storage: another read error rejects instead of giving an empty game', async () => {
  const cap = fakeCapacitor();
  const native = loadNative(cap);
  cap.Plugins.Filesystem.readFile = async () => { throw new Error('i/o error'); };
  await assert.rejects(native.storage.read(), /i\/o error/);
});

test('the back button: the shell is asked first; when it does not use the button, the app goes to the background', () => {
  const App = {
    listeners: {},
    minimized: 0,
    addListener(name, fn) { this.listeners[name] = fn; },
    minimizeApp() { this.minimized += 1; return Promise.resolve(); },
  };
  const native = loadNative(fakeCapacitor({ app: App }));
  let used = true;
  native.onBack(() => used);
  assert.ok(App.listeners.backButton, 'a backButton listener is added');
  App.listeners.backButton({ canGoBack: false });
  assert.equal(App.minimized, 0, 'used by the shell: nothing else happens');
  used = false;
  App.listeners.backButton({ canGoBack: false });
  assert.equal(App.minimized, 1, 'not used: the app is sent to the background, not ended');
});

test('lan is null without the LanHost plugin', () => {
  const native = loadNative(fakeCapacitor());
  assert.equal(native.lan, null);
});

test('lan is the LanHost plugin when Capacitor has it', () => {
  const LanHost = { start() {}, addListener() {} };
  const native = loadNative(fakeCapacitor({ lanHost: LanHost }));
  assert.equal(native.lan, LanHost);
});

// ---------- build: the native part and the routes go into the app root

test('the capacitor build puts its native part and the routes into the app root', () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'ff-android-'));
  try {
    execFileSync(process.execPath, [path.join(MOBILE, 'scripts', 'build.mjs'), '--native', 'capacitor', out], { cwd: ROOT, stdio: 'pipe' });
    assert.equal(readText(path.join(out, 'native.js')), readText(NATIVE));
    assert.equal(readText(path.join(out, 'routes.json')), readText(path.join(MOBILE, 'routes.json')));
    assert.ok(fs.existsSync(path.join(out, 'lan', 'play.html')), 'lan/ is still built');
    assert.equal(readText(path.join(out, 'old-webview.html')), readText(path.join(MOBILE, 'shell', 'old-webview.html')));
  } finally {
    fs.rmSync(out, { recursive: true, force: true });
  }
});

// ---------- the LanHost plugin: the same methods and events as native.js describes, and the wiring of the library

const PLUGIN = path.join(MAIN_KOTLIN, 'LanHostPlugin.kt');
const LAN_LIBRARY = path.join(MOBILE, 'lanserver-android');

test('the LanHost plugin has the methods and events of native.js, under the name the shell uses', () => {
  const src = readText(PLUGIN);
  assert.match(src, /@CapacitorPlugin\(\s*name\s*=\s*"LanHost"/);
  const methods = [...src.matchAll(/@PluginMethod[^\n]*\n\s*fun\s+(\w+)\(/g)].map((m) => m[1]).sort();
  assert.deepEqual(methods, ['close', 'keepAwake', 'openSettings', 'send', 'start', 'stop']);
  const events = [...new Set([...src.matchAll(/(?:emit|notifyListeners)\(\s*"(\w+)"/g)].map((m) => m[1]))].sort();
  assert.deepEqual(events, ['close', 'message', 'open', 'stopped']);
  // The shell reads these names from native.js: the comment there must name each of them.
  const shell = readText(path.join(MOBILE, 'shell', 'native.js'));
  for (const name of [...methods, ...events]) assert.match(shell, new RegExp(`\\b${name}\\b`), `native.js names ${name}`);
});

test('the plugin asks for the local network permission only from Android 17, and rejects with the codes of native.js', () => {
  const src = readText(PLUGIN);
  assert.match(src, /ACCESS_LOCAL_NETWORK/);
  // PERMISSION is the plugin's own code; PORT and NETWORK are the names of the library's LanErrorCode.
  assert.match(src, /"PERMISSION"/);
  assert.match(src, /LanHostRules\.codeOf\(/);
  const lanCodes = readText(path.join(LAN_LIBRARY, 'src', 'main', 'kotlin', 'io', 'github', 'braeubjoern', 'fortyfall', 'lan', 'LanApi.kt'));
  assert.match(lanCodes, /enum class LanErrorCode \{ PORT, NETWORK \}/);
});

test('MainActivity registers the plugin before the bridge is built', () => {
  const activity = readText(path.join(MAIN_KOTLIN, 'MainActivity.kt'));
  const register = activity.indexOf('registerPlugin(LanHostPlugin::class.java)');
  assert.ok(register >= 0, 'the plugin is registered');
  assert.ok(register < activity.indexOf('super.onCreate('), 'before super.onCreate');
});

test('the app includes the LAN library, with the same group and version as the library, and Java 17', () => {
  const settings = readText(path.join(ANDROID, 'settings.gradle'));
  assert.match(settings, /includeBuild\(\s*['"]\.\.\/lanserver-android['"]\s*\)/);
  const app = readText(path.join(APP, 'build.gradle'));
  const lib = readText(path.join(LAN_LIBRARY, 'build.gradle.kts'));
  const group = lib.match(/^group\s*=\s*"([^"]+)"/m)[1];
  const version = lib.match(/^version\s*=\s*"([^"]+)"/m)[1];
  assert.equal(readText(path.join(LAN_LIBRARY, 'settings.gradle.kts')).match(/rootProject\.name\s*=\s*"([^"]+)"/)[1], 'lanserver');
  assert.ok(app.includes(`implementation "${group}:lanserver:${version}"`), 'the app depends on the library by group, name and version');
  assert.match(lib, /JVM_17/);
  assert.equal((app.match(/VERSION_17/g) || []).length >= 2, true, 'the app compiles for Java 17 too');
});

test('the release build keeps the library with the R8 rules of the library', () => {
  const app = readText(path.join(APP, 'build.gradle'));
  const release = app.match(/release\s*\{[\s\S]*?proguardFiles([^\n]*)/);
  assert.ok(release, 'the release build has proguard files');
  assert.match(release[1], /\.\.\/\.\.\/lanserver-android\/consumer-rules\.pro/);
  assert.match(release[1], /proguard-rules\.pro/);
});

test('openSettings and lan exist only where the LanHost plugin is', async () => {
  const bare = loadNative(fakeCapacitor());
  assert.equal(bare.openSettings, undefined);
  const calls = [];
  const LanHost = { addListener() {}, openSettings: async () => { calls.push('openSettings'); } };
  const native = loadNative(fakeCapacitor({ lanHost: LanHost }));
  assert.equal(typeof native.openSettings, 'function');
  await native.openSettings();
  assert.deepEqual(calls, ['openSettings']);
});

// ---------- AppUi and ServerView: the system's own controls, and the page of a server

const kotlin = (name) => readText(path.join(MAIN_KOTLIN, `${name}.kt`));
const code = (name) => kotlin(name).replace(/\/\/[^\n]*/g, '');
const pluginMethods = (src) => [...src.matchAll(/@PluginMethod[^\n]*\n\s*fun\s+(\w+)\(/g)].map((m) => m[1]).sort();

test('AppUi and ServerView have the methods, codes and events the shell uses, and are registered', () => {
  const appUi = kotlin('AppUiPlugin');
  assert.match(appUi, /@CapacitorPlugin\(\s*name\s*=\s*"AppUi"/);
  assert.deepEqual(pluginMethods(appUi), ['haptic', 'scan', 'share', 'statusBar']);
  for (const c of ['ARGS', 'BUSY', 'UNAVAILABLE', 'CAMERA']) assert.match(appUi, new RegExp(`"${c}"`), c);
  assert.match(kotlin('ScanView'), /Failed\("SCAN"\)/);

  const search = kotlin('ServerSearchPlugin');
  assert.match(search, /@CapacitorPlugin\(\s*name\s*=\s*"ServerSearch"/);
  assert.deepEqual(pluginMethods(search), ['start', 'stop']);
  for (const c of ['ARGS', 'PERMISSION', 'NETWORK']) assert.match(search, new RegExp(`"${c}"`), c);
  assert.deepEqual([...search.matchAll(/notifyListeners\("(\w+)"/g)].map((m) => m[1]), ['found']);
  assert.match(search, /"_fortyfall\._tcp"/);
  assert.match(kotlin('MainActivity'), /registerPlugin\(ServerSearchPlugin::class\.java\)/);

  const server = kotlin('ServerViewPlugin');
  assert.match(server, /@CapacitorPlugin\(\s*name\s*=\s*"ServerView"/);
  assert.deepEqual(pluginMethods(server), ['close', 'open']);
  assert.deepEqual([...server.matchAll(/notifyListeners\("(\w+)"/g)].map((m) => m[1]), ['closed']);
  for (const c of ['ADDRESS', 'PERMISSION', 'CANCELLED', 'BUSY']) assert.match(server, new RegExp(`"${c}"`), c);
  assert.match(kotlin('ServerProbe'), /enum class Failure \{ UNREACHABLE, CERT, NOT_FORTYFALL \}/);
  for (const l of ['seat', 'dashboard', 'settings', 'leave', 'cancel', 'leaveQ', 'leaveYes', 'leaveNo', 'menu']) {
    assert.match(server.match(/val LABELS = listOf\(([^)]*)\)/)[1], new RegExp(`"${l}"`), `label ${l}`);
  }

  const activity = kotlin('MainActivity');
  for (const name of ['AppUiPlugin', 'ServerViewPlugin']) {
    const at = activity.indexOf(`registerPlugin(${name}::class.java)`);
    assert.ok(at >= 0 && at < activity.indexOf('super.onCreate('), `${name} is registered before the bridge is built`);
  }
});

test('the page of a server gets no way into the app', () => {
  const page = code('ServerPage');
  for (const f of fs.readdirSync(MAIN_KOTLIN)) {
    assert.doesNotMatch(readText(path.join(MAIN_KOTLIN, f)), /addJavascriptInterface|addWebMessageListener|addDocumentStartJavaScript|handler\.proceed/, f);
  }
  assert.doesNotMatch(page, /getBridge|bridge\.|request\.grant/);
  for (const off of ['allowFileAccess', 'allowContentAccess', 'allowFileAccessFromFileURLs', 'allowUniversalAccessFromFileURLs', 'javaScriptCanOpenWindowsAutomatically']) {
    assert.match(page, new RegExp(`\\b${off} = false`), off);
    assert.doesNotMatch(page, new RegExp(`\\b${off} = true`), off);
  }
  assert.match(page, /MIXED_CONTENT_NEVER_ALLOW/);
  assert.match(page, /onReceivedSslError[\s\S]{0,200}handler\.cancel\(\)/);
  assert.match(page, /onPermissionRequest\(request: PermissionRequest\) = request\.deny\(\)/);
  assert.match(page, /FortyfallApp\/1/);
  // Native code runs two fixed expressions and hands over six numbers, in one place.
  assert.equal((page.match(/evaluateJavascript\(/g) || []).length, 1);
  assert.doesNotMatch(page, /loadUrl\("javascript/);
  assert.deepEqual([...page.matchAll(/\bask\((\w+)/g)].map((m) => m[1]).filter((a) => a !== 'expression').sort(), ['ASK_LEAVE', 'CLOSE_LAYER', 'HAS_MENU', 'setCut']);
});

test('ServerRules is tested with the shared addresses', () => {
  const rules = readText(path.join(APP, 'src', 'test', 'kotlin', 'io', 'github', 'braeubjoern', 'fortyfall', 'ServerRulesTest.kt'));
  assert.ok(rules.includes('conformance/addresses.json'));
});

test('the scanner is made of open libraries, pinned in variables.gradle', () => {
  const app = readText(path.join(APP, 'build.gradle'));
  const ext = readText(path.join(ANDROID, 'variables.gradle'));
  for (const lib of ['camera-core', 'camera-camera2', 'camera-lifecycle', 'camera-view']) {
    assert.ok(app.includes(`"androidx.camera:${lib}:$androidxCameraVersion"`), lib);
  }
  assert.ok(app.includes('"com.google.zxing:core:$zxingVersion"'));
  assert.match(ext, /androidxCameraVersion = '\d+\.\d+\.\d+'/);
  assert.match(ext, /zxingVersion = '\d+\.\d+\.\d+'/);
  assert.doesNotMatch(app, /mlkit|play-services|com\.google\.android\.gms/);
});

// ---------- native part: the system's controls, a server's pages, the scanner

test('without the plugins the web versions are used, and nothing can be joined or scanned', () => {
  const native = loadNative(fakeCapacitor());
  assert.equal(native.ui, null);
  assert.equal(native.server, null);
  assert.equal(native.scan, null);
  assert.equal(native.statusBar, null);
  assert.equal(native.platform, 'android');
});

test('the plugins AppUi and ServerView are ui and server, the platform is the one of Capacitor', () => {
  const AppUi = { menu() {} };
  const ServerView = { open() {} };
  const native = loadNative(fakeCapacitor({ platform: 'ios', plugins: { AppUi, ServerView } }));
  assert.equal(native.ui, AppUi);
  assert.equal(native.server, ServerView);
  assert.equal(typeof native.statusBar, 'function');
  assert.equal(native.platform, 'ios');
});

test('scan: text, cancel and colour pass through, a reject becomes an answer, and only the camera is told apart', async () => {
  let answer;
  const asked = [];
  const AppUi = { scan: async (o) => { asked.push({ ...o }); return answer(); } };
  const { scan } = loadNative(fakeCapacitor({ plugins: { AppUi } }));
  const fail = (code) => () => { throw Object.assign(new Error('x'), { code }); };
  const get = async (fn) => { answer = fn; return { ...(await scan({ help: 'Point', cancel: 'Cancel', color: '#cfa142' })) }; };
  assert.deepEqual(await get(() => ({ text: 'http://192.168.1.5/play' })), { text: 'http://192.168.1.5/play' });
  assert.deepEqual(await get(() => ({ cancelled: true })), { cancelled: true });
  assert.deepEqual(await get(fail('CAMERA')), { error: 'CAMERA' });
  for (const code of ['SCAN', 'BUSY', 'UNAVAILABLE', 'ARGS', undefined]) assert.deepEqual(await get(fail(code)), { error: 'SCAN' }, String(code));
  assert.deepEqual(asked[0], { help: 'Point', cancel: 'Cancel', color: '#cfa142' });
});
