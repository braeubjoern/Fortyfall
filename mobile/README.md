# Building the phone app

This folder turns Fortyfall into an app for Android and iOS, with Capacitor. How to use the app:
[docs/mobile.md](../docs/mobile.md). Running it in a browser on your computer and the conformance suite:
[docs/development.md](../docs/development.md#mobile-app).

## How it fits together

- `shell/` is the one page of the app: the start screen, the step that joins a server, the menu, and a frame that shows
  the pages of `public/`.
- `host/` runs the game inside that page, with the same core as the server (`server/core/`).
- A native plugin called `LanHost` serves the game to other phones. It uses `lanserver-android/` (Kotlin, Netty) or
  `lanserver-ios/` (Swift, SwiftNIO).
- [PROTOCOL.md](PROTOCOL.md) describes the messages between these parts.

## Build the web part

Both apps need this first. You need Node.js 24. In the root of the repository:

```bash
npm ci
node mobile/scripts/build.mjs --native capacitor
cd mobile && npm ci
```

`build.mjs` writes the files of the app to `mobile/www`. Repeat it and `npx cap sync` after every change to `public/`,
`server/core/`, `shell/`, `host/` or `client/`.

## Android

You need JDK 21 and the Android SDK 37. In `mobile/`:

```bash
npx cap sync android
cd android && ./gradlew assembleDebug
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

Capacitor copies `www/` to `app/src/main/assets/public`. The app runs on Android 8 (API 26) or newer.

The version name comes from the `package.json` in the root. Set the version code with `-PversionCode=<n>`, the default is 1.

To look into the page of a debug build, open `chrome://inspect` in Chrome. Release builds do not allow this.

### Permissions

| Permission | Used for | The user is asked |
|---|---|---|
| `INTERNET` | the server for other phones, the page of a Fortyfall server, the search for games | no |
| `ACCESS_LOCAL_NETWORK` | the same, on Android 17 or newer | when hosting, connecting or the search starts |
| `VIBRATE` | short signals in the game | no |
| `CAMERA` | the QR code scanner | when the scanner opens |

`network_security_config.xml` allows http, because the addresses in a home network have no certificate. The limit is in
`ServerRules.kt`: http only to addresses of the own network.

### Release build

R8 shrinks the release build. Netty finds some of its classes and methods by name, so they must keep their names. Most of
these rules are in `lanserver-android/consumer-rules.pro`. The rest is in the app's `proguard-rules.pro`. After a change to
the rules or to Netty, test the release APK on a device: host a game and connect two phones. With a missing rule the
server fails at the start or at the second connection.

### Signing

Without `FORTYFALL_ANDROID_KEYSTORE` the release build is signed with the public debug key of `android-tv/`. That is for
test builds only. For your own key set `FORTYFALL_ANDROID_KEYSTORE`, `FORTYFALL_ANDROID_KEYSTORE_PASSWORD` and
`FORTYFALL_ANDROID_KEY_ALIAS`. The build never creates a key. The packages in the GitHub releases are signed with the same
key as the Android TV app.

## iOS

You need a Mac with Xcode. In `mobile/`:

```bash
npx cap sync ios
open ios/App/App.xcodeproj
```

The packages come through the Swift Package Manager, there is no CocoaPods. The project names no team. For a build on a
device choose yours in Xcode under **Signing & Capabilities**. The app runs on iOS 16.4 or newer.

`npm version` in the root also writes the version into the project (`scripts/ios-version.mjs`), and a build number
made from it: 1.2.3 gets 10203.

iOS asks for the camera when the QR code scanner opens, and for the local network when the app connects to a server
or searches for one. Hosting needs no permission. The texts are in `Info.plist` and in `InfoPlist.strings` in `en.lproj` and `de.lproj`.
`Info.plist` allows http only in the own network.

### SideStore and AltStore

The app is meant for SideStore and AltStore Classic. Both sign it with the Apple ID of the player, so the build needs no
Apple developer account. How to install, use and renew apps is explained by the stores themselves:

- [SideStore guide](https://docs.sidestore.io/)
- [AltStore guide](https://faq.altstore.io/)

Both are projects of other people. Fortyfall does not guarantee that the app can be installed or renewed through them,
and does not give support for them.

After `npx cap sync ios`, on the Mac, in the root:

```bash
bash mobile/scripts/ios-ipa.sh out                        # out/Fortyfall-<version>-ios.ipa
node mobile/scripts/altstore.mjs out/Fortyfall-<version>-ios.ipa   # out/altstore.json
```

`altstore.json` is the source: name, texts, pictures, version and permissions of the app. The texts come from
`scripts/altstore.md`, the rest from the Xcode project. The workflow `desktop.yml` puts both files into the GitHub release `v<version>`. This is the address
of the source for both stores, and it always leads to the newest release:

```
https://github.com/braeubjoern/Fortyfall/releases/latest/download/altstore.json
```

The pictures are loaded from the tag of the release, so the tag must contain this folder.

## Behaviour to know about

- **Back button (Android):** the shell gets it first. It closes what is open, goes back to the table or the
  players and asks before a game is left. On the start screen the app goes to the background and does not end.
- **Old WebView (Android):** below `minWebViewVersion` in `capacitor.config.json` (111) Capacitor shows
  `shell/old-webview.html` in place of the app.
- **Background:** iOS stops the LanHost when the app goes to the background. The shell starts it again on the same port
  when the app is back. Android does not stop it, but the system may cut the connections.
- **Saved game:** `session.json`, on Android in the data folder of the app, on iOS in `Library/NoCloud`. No backup contains it.
  It is written to `session.json.tmp` first and then renamed.
- **Search for games:** the `ServerSearch` plugin listens for `_vibelife._tcp` and asks ports 3000 to 3009 of every address in
  the own /24 network. A server in Docker and a phone that hosts are not announced, so only the second way finds them. It
  runs only after a tap.
- **Pages of a server:** the `ServerView` plugin shows them in a web view of its own that has no access to the app.
  It goes up to the edges of the screen. The native part tells the page where the camera is (`setCut` in
  `public/themes.js`) and sends it nothing else. `ServerRules` decides which addresses are allowed. Its cases in Kotlin and Swift are the same as in
  `test/mobile-address.test.js`, so change all of them together.

## Tests

From the root, without Android Studio or Xcode:

```bash
node --test test/mobile-*.test.js
```

The native parts have their own tests:

| Folder | Command | Tests |
|---|---|---|
| `android/` | `./gradlew testDebugUnitTest` | routes, address rules, QR codes, server check |
| `lanserver-android/` | `./gradlew test` | the network part for Android |
| `ios/` | `swift test` | address rules, on a Mac or on Linux |
| `lanserver-ios/` | `swift test` | the network part for iOS, on a Mac or on Linux with Swift 6 |

Run the [conformance suite](../docs/development.md#mobile-app) against a network part after every change to it. From the root:

```bash
(cd mobile/lanserver-android && ./gradlew :cli:installDist)
node mobile/conformance/bridge.mjs -- mobile/lanserver-android/cli/build/install/lanserver/bin/lanserver

(cd mobile/lanserver-ios && swift build -c release --product lanserver-cli)
node mobile/conformance/bridge.mjs -- mobile/lanserver-ios/.build/release/lanserver-cli
```

## Where things are

The folders and files of the web part are listed in [docs/development.md](../docs/development.md#mobile-app). The native
projects:

| Path | Contents |
|---|---|
| `android/app/src/main/kotlin/` | `MainActivity` and the plugins `LanHostPlugin`, `AppUiPlugin` (vibration, share sheet, scanner), `ServerViewPlugin` and `ServerSearchPlugin` |
| `ios/App/App/` | the same plugins in Swift, `FortyfallViewController` and `FortyfallRouter` |

`android/` and `ios/` were generated by Capacitor and then changed. Do not generate them again.
