# Android TV app

An app for Android TV boxes and TVs (Android 7 and later, ARM) that finds Fortyfall servers in the
network and shows the **dashboard** full screen. It can also **run the server itself**, so no
computer is needed. Players keep using their phones as usual.

> [!WARNING]
> **Only tested locally on my own TV & Network**

## Install

`Fortyfall-<version>-android-tv.apk` is attached to every release on the
[Releases](https://github.com/braeubjoern/Fortyfall/releases/latest) page. The app is not in the Play
Store, so it has to be sideloaded. Updating works the same way, and `-r` keeps the app's settings.

**With the Downloader app** (from the Play Store on the TV):

1. On the TV: *Settings → Device preferences → Security & restrictions → Unknown sources*, allow *Downloader*.
2. In Downloader enter the APK's download address from the release page.

**With adb from a computer** in the same network:

1. On the TV: *Settings → Device preferences → About*, press *Build* seven times (developer mode).
2. *Developer options*: turn on *USB debugging* / *Network debugging*.
3. On the computer:

```bash
adb connect <tv-address>:5555
adb install -r Fortyfall-<version>-android-tv.apk
```

On Android 11+ (wireless debugging) the TV shows its own address and port and first asks for pairing:
`adb pair <address>:<pairing-port>`, then `adb connect <address>:<port>`.

## Use

- On start the app searches the network and lists every Fortyfall server it finds (name, address,
  version). Choose one with the remote. Nothing opens or starts by itself. The last server is remembered
  and selected, so **OK** opens it.
- **Enter address** connects by hand, e.g. `192.168.1.20` or `fortyfall.local:3000` (port 3000 if left
  out). For an [own address with HTTPS](setup.md#https-with-your-own-domain) type `https://` in front.
  The TV must trust the certificate. The field starts with the TV's own network, e.g. `192.168.1.`, so
  usually only the last number is missing. **Back** closes the TV's keyboard, a second **Back** the entry.
- **Back** on the remote returns from the dashboard to the server list.
- **↻** in the dashboard's top bar reloads it. It is always selected, so **OK** is enough.
- The addresses and links on the dashboard are plain text in the app.
- If the connection drops, the app keeps retrying every few seconds.

### Server on this TV

**Start server on this TV** runs the same server as on a computer, on Node.js 24 built for Android, and
opens its dashboard. Phones join via the QR code as usual. The Magic card search and Planechase are not part of this
server.

- **First PIN:** before the first start the app asks for the admin PIN, typed twice with the TV keyboard.
  The server stores only a hash of it, in the app's private storage. The game master then logs in on a
  phone: the QR code marked **Game master: scan here** on the dashboard lobby opens the console there.
- At the next start **Start server on this TV** is selected, so **OK** starts it. While it runs, **Open
  the dashboard of this TV** opens it again. **Stop server on this TV** stops it, and the game is saved.
- When a game is won, the dashboard of this TV has two buttons: **Play again** starts the next game with the same players,
  without the PIN. **Stop server** asks first, saves the game and goes back to the server list.
- In the lobby and during a game, the top bar has **Stop server** too, next to **Reload**. The bar also says where **Back** leads.
- It runs as a foreground service with a notification and keeps Wi-Fi awake. Some TVs still cut the
  network in standby, and the server is then away until the TV is on again.
- The port is 3000, and `fortyfall.local` works as on a computer ([Setup](setup.md#local-name-fortyfalllocal)).
- Game state, PIN and log are in the app's own storage. Uninstalling the app deletes them.
- The first start after installing or updating unpacks the server and takes a little longer.

### How servers are found

1. **Service announcement:** servers announce themselves as `_fortyfall._tcp` (DNS-SD over mDNS). This
   needs the local name to be on, and in a container host networking, see
   [Setup](setup.md#local-name-fortyfalllocal).
2. **Fallback scan:** if routers block multicast, the app also checks the addresses of its own network
   (the same /24 range) on ports 3000–3002 for `/healthz`.

A server on another port or in another subnet can always be entered by hand.

## Build

You need JDK 21, Node.js 24 with npm, the Android SDK (`ANDROID_HOME`) with platform 36 and build
tools, and Node.js for Android (below).

```bash
cd android-tv
./gradlew assembleRelease
```

The APK is in `app/build/outputs/apk/release/`. Version name and code come from `package.json`. The
build packs `server.js`, `server/`, `public/`, `gamemodes/` and the used dependency files
(`scripts/stage-server.mjs`) into `assets/server.zip`.

**Node.js for Android:** the server on the TV runs on Node.js built from the official source (version and
SHA-256 in `android-tv/node/node.env`, a current LTS with security updates, with ICU).
`android-tv/node/build.sh` builds it per ABI with the Android NDK. This takes about 2–3 hours per ABI on
4 cores and needs `clang`, `make`, `python3` and, for 32-bit ARM, `gcc-multilib g++-multilib`:

```bash
ANDROID_NDK_HOME=$ANDROID_HOME/ndk/28.2.13676358 android-tv/node/build.sh arm64-v8a armeabi-v7a
```

The result goes to `android-tv/node/out/<abi>/` (`node`, `libc++_shared.so`). Gradle takes every ABI it
finds there (or in `FORTYFALL_NODE_DIR`) and puts `node` into the APK as `lib/<abi>/libnode.so`, since
Android only runs programs from an app's library folder. The APK with 64- and 32-bit ARM is about 45 MB.
In GitHub Actions, `android-node.yml` builds Node.js and caches it until `node.env` or `build.sh`
change. The release workflow uses it.

**Signing:** released APKs are signed with a private release key from the repository secrets. Android
only installs an update signed with the same key as the installed app.

- **Releases** need the secrets `FORTYFALL_KEYSTORE_BASE64` (the keystore, base64),
  `FORTYFALL_KEYSTORE_PASSWORD` and `FORTYFALL_KEY_ALIAS`. Without them the release workflow stops. It also
  checks that the APK is not signed with the debug key.
- **Local and test builds** without a key use the debug key in `android-tv/debug.keystore`. That key is
  public: anyone can sign an APK with it, so use it only for your own testing.
- For a local build with the release key, set `FORTYFALL_KEYSTORE` (path), `FORTYFALL_KEYSTORE_PASSWORD`
  and `FORTYFALL_KEY_ALIAS`.

Create the key once on your own computer (`keytool` comes with Java), and keep the file and the password
safe: without them no update can be shipped any more.
