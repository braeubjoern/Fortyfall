# Desktop app

Native app with the complete server, so no Node.js is needed. Built with [Electrobun](https://docs.electrobun.dev)
(own Bun runtime, system web view). There is no installer.

## Download and start

Packages are under [Releases](https://github.com/braeubjoern/Fortyfall/releases/latest) on GitHub.

| System | File | Start |
|--------|------|-------|
| macOS 14+ (Apple Silicon) | `Fortyfall-<version>-macos-arm64.dmg` | Drag Fortyfall to **Applications** |
| Windows 11 (x64) | `Fortyfall-<version>-windows-x64.zip` | Unzip, run `Fortyfall\Fortyfall.cmd` |
| Linux (x64, glibc 2.39+) | `Fortyfall-<version>-linux-x64.AppImage` | `chmod +x Fortyfall-*.AppImage`, then start it |

- The packages have no developer signature (the macOS app is only signed ad hoc). macOS: **System Settings → Privacy & Security → Open Anyway**, or
  `xattr -dr com.apple.quarantine /Applications/Fortyfall.app`. Windows SmartScreen: **More info → Run anyway**.
- The AppImage contains WebKitGTK, GTK and the libraries they need. Basic libraries such as glibc, graphics
  drivers, X11/Wayland and fontconfig come from the system. If one is missing, the app names it on start. Without FUSE, start
  it with `--appimage-extract-and-run`.
- To update, replace the app or AppImage. To remove it, delete it and the data folder.

## Use

The window shows the game master console. Closing it asks first, then stops the app and the server (the
game state is saved). The tray or menu bar icon opens the
console, opens the dashboard in the browser, copies the player address, opens the data folder and quits.

- The port is 3000, or the next free one up to 3009.
- Allow incoming connections in the firewall, see [Setup → Network](setup.md#network).
- The app is also reachable as `http://fortyfall.local:3000`, see [Setup → Local name](setup.md#local-name-fortyfalllocal).
- The menu language follows the console language from the next start.

| System | Data folder (`state.json`, `archive.json`, `admin.json`, `logs/`) |
|--------|------------------------------------------|
| macOS | `~/Library/Application Support/io.github.braeubjoern.fortyfall/stable` |
| Windows | `%LOCALAPPDATA%\io.github.braeubjoern.fortyfall\stable` |
| Linux | `~/.local/share/io.github.braeubjoern.fortyfall/stable` |

Forgot the PIN: tray → **Open data folder**, delete `admin.json`, restart.

To change where the card downloads come from: tray → **Open data folder**, edit `card-sources.json`, then restart the app.

## Build

You need Node.js 24 and [Hutch](https://docs.electrobun.dev/electrobun/guides/hutch/)
(`curl -fsSL https://hutch.blackboard.sh/hutch/install.sh | sh`). Linux also needs `patchelf`,
[appimagetool](https://github.com/AppImage/appimagetool) and the WebKitGTK 4.1, GTK 3 and Ayatana
AppIndicator development packages.

```bash
npm run desktop:build   # result in desktop/portable/
npm run desktop:dev     # developer build with console output, own data folder …/dev
```

A build targets the system it runs on. Build on the oldest system it should run on (CI: Ubuntu 24.04).
The steps:

1. `stage.mjs` copies the server and the dependency files it really uses (`scripts/prune-deps.mjs`).
2. Hutch builds the app.
3. `mac-sign.sh` signs it ad hoc (macOS).
4. `portable.mjs` packs the DMG, ZIP or AppImage. For the AppImage, `bundle-linux-libs.mjs` copies the
   needed libraries into the app, sets their RUNPATH and points WebKit to its bundled helper processes.
   It also writes `licenses/linux-libraries/` into the app: the copyright file of every package a
   bundled library comes from, with versions and where to get the sources (needs `dpkg`).

| File | Purpose |
|------|---------|
| `desktop/src/bun/index.ts` | Port, server start, window, close dialog, tray, menu |
| `desktop/electrobun.config.ts` | Name, identifier, version (from `package.json`), icons |
| `desktop/scripts/` | `stage.mjs`, `mac-sign.sh`, `portable.mjs`, `bundle-linux-libs.mjs`, `start-test.ps1` (starts the Windows package and checks that it runs) |
| `desktop/hutch.config.ts`, `hutch.lock` | Pinned Hutch and Electrobun versions |
