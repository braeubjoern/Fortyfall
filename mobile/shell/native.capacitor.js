// The part of the phone app that differs per system, for Capacitor on Android and iOS. It is a plain script: the
// Capacitor plugins are reached through window.Capacitor, there is no bundler. The game is one file in the
// app's own data folder, written to a temporary name first, so a crash never leaves half a game behind.
'use strict';

window.FortyfallNative = (function () {
  const FILE = 'session.json';
  const TMP = 'session.json.tmp';
  // The game is in no backup. On Android the manifest rules that out for the whole app, on iOS this folder does.
  const DIRECTORY = window.Capacitor.getPlatform() === 'ios' ? 'LIBRARY_NO_CLOUD' : 'DATA';
  // Saves are queued: a write that starts before the one before it is done could finish first.
  let queue = Promise.resolve();

  const fs = () => window.Capacitor.Plugins.Filesystem;

  // Plugin errors for a file that is not there: the native code gives a code, the browser a message.
  function isMissing(e) {
    return !!e && (e.code === 'OS-PLUG-FILE-0008' || /does not exist/.test(String(e.message)));
  }

  async function readText(path) {
    try {
      const r = await fs().readFile({ path, directory: DIRECTORY, encoding: 'utf8' });
      return r.data;
    } catch (e) {
      if (isMissing(e)) return null;
      throw e;
    }
  }

  const plugin = (name) => (window.Capacitor.isPluginAvailable(name) ? window.Capacitor.Plugins[name] : null);
  const lanHost = plugin('LanHost');
  const appUi = plugin('AppUi');

  // The plugin rejects when a scan fails, the shell gets the reason as an answer. Only a camera that cannot be used
  // is told apart: then the settings help.
  async function scan({ help, cancel, color }) {
    try {
      return await appUi.scan({ help, cancel, color });
    } catch (e) {
      return { error: e && e.code === 'CAMERA' ? 'CAMERA' : 'SCAN' };
    }
  }

  // Android tells where the camera is. iOS has no call for it, but the sizes are fixed: from the safe area at the top
  // follows whether it is the Dynamic Island (126 x 37, its lower edge 11 above the end of the area) or the notch.
  // Sideways iOS reports the same room at both sides: the side without the camera only needs some for the corners.
  // The view of a server does the same in ServerViewPlugin.swift.
  function onCutout(fn) {
    if (window.Capacitor.getPlatform() !== 'ios') {
      appUi.addListener('cutout', (c) => fn(c.corner || c.bottom || c.sideL || c.sideR ? c : null));
      return;
    }
    const probe = document.createElement('div');
    probe.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none;top:0;height:env(safe-area-inset-top);width:max(env(safe-area-inset-left), env(safe-area-inset-right))';
    document.body.appendChild(probe);
    let last;
    const look = () => {
      const top = probe.offsetHeight;
      const side = probe.offsetWidth;
      const turned = window.orientation; // 90: the top of the phone is at the left
      const now = [top, side, turned, window.innerWidth].join();
      if (now === last) return;
      last = now;
      const mid = window.innerWidth / 2;
      if (side) fn({ left: 0, right: 0, bottom: 0, corner: 0, sideL: turned === -90 ? 20 : side, sideR: turned === 90 ? 20 : side });
      else if (top >= 51) fn({ left: mid - 63, right: mid + 63, bottom: top - 11, corner: 55 });
      else if (top >= 44) fn({ left: mid - 105, right: mid + 105, bottom: 33, corner: 44 });
      else fn(null);
    };
    new ResizeObserver(look).observe(probe);
    window.addEventListener('resize', look);
    window.addEventListener('orientationchange', look);
    look();
  }

  return {
    storage: {
      // null when no game is saved yet; any other failure rejects, so the shell can show it.
      read: async () => {
        const text = await readText(FILE);
        if (text !== null) return text;
        // On iOS the plugin deletes the old file before it renames the new one: a crash between the two leaves
        // only the temporary file. It counts when it is complete.
        const tmp = await readText(TMP);
        try {
          JSON.parse(tmp);
          return tmp;
        } catch {
          return null;
        }
      },
      write: (text) => {
        const done = queue.then(async () => {
          // recursive: the folder on iOS does not exist before the first save
          await fs().writeFile({ path: TMP, directory: DIRECTORY, encoding: 'utf8', data: text, recursive: true });
          await fs().rename({ from: TMP, to: FILE, directory: DIRECTORY, toDirectory: DIRECTORY });
        });
        queue = done.catch(() => {});
        return done;
      },
    },
    // Other phones join through the LanHost plugin when the app has it; without it, lan and openSettings are absent.
    lan: lanHost,
    // The system settings, where the local network permission is given.
    ...(lanHost && { openSettings: () => lanHost.openSettings() }),
    // The system's menu, question, vibration and share sheet, a server's pages, the search for servers, and the scanner: see native.js.
    ui: appUi,
    server: plugin('ServerView'),
    search: plugin('ServerSearch'),
    scan: appUi && scan,
    statusBar: appUi && ((o) => appUi.statusBar(o)),
    ...(appUi && { onCutout }),
    platform: window.Capacitor.getPlatform(),
    // The system's back button goes to fn first. When fn does not use it, the app goes to the background: it
    // is not ended, since a game may be hosted. Without the App plugin the system keeps its own back button.
    onBack: (fn) => {
      const App = window.Capacitor.Plugins.App;
      if (!App) return;
      App.addListener('backButton', () => {
        if (!fn()) App.minimizeApp();
      });
    },
  };
})();
