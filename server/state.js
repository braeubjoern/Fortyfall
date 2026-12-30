// The game state on the server: loaded from STATE_FILE on start, saved after every change.
// The state itself and its rules are in core/state.js; store.state is the current session.
'use strict';

const fs = require('fs');
const path = require('path');
const host = require('./core/host');
const core = require('./core/state');
const { STATE_FILE, VERSION, SHOWN_VERSION, FILES_VERSION, mdnsName, ownUrl } = require('./config');
require('./gamemodes'); // fills host.formats, needed before the state is completed

const { store } = core;

function loadState() {
  try {
    const s = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
    const st = core.completeState(s);
    const settings = st.settings;
    if (settings.mdnsName !== undefined && (typeof settings.mdnsName !== 'string' || mdnsName(settings.mdnsName) === null)) delete settings.mdnsName;
    if (settings.publicUrl !== undefined && !(typeof settings.publicUrl === 'string' && ownUrl(settings.publicUrl))) delete settings.publicUrl;
    return { state: st, savedAt: fs.statSync(STATE_FILE).mtimeMs };
  } catch (e) {
    // No file yet: the first start. Anything else is worth a message and a copy to look at
    // (without the parser's own text: it quotes the file, which holds login tokens).
    if (e.code !== 'ENOENT') {
      console.error(`The saved game could not be read (${e.code || 'damaged'}). Starting anew, the file is kept as ${STATE_FILE}.broken.`);
      try { fs.copyFileSync(STATE_FILE, `${STATE_FILE}.broken`); } catch { /* unreadable */ }
    }
    return null;
  }
}

// ---------- saving
// Written to a second file first and then renamed, so a crash never leaves half a state file.
let saveTimer = null;
let writing = false; // a save is on its way
let saveNo = 0; // the newest save: an older one that is still being written must not replace it

function replaceStateFile(tmp) {
  try {
    fs.renameSync(tmp, STATE_FILE);
  } catch {
    // The file cannot be replaced (for example a single file mounted into a container): write into it.
    fs.copyFileSync(tmp, STATE_FILE);
    fs.rmSync(tmp, { force: true });
  }
}
const saveFailed = (e) => console.error('The game could not be saved:', e.message);

function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    if (writing) return scheduleSave();
    writing = true;
    const no = ++saveNo;
    const tmp = `${STATE_FILE}.tmp`;
    const done = (err) => {
      writing = false;
      try {
        if (err) throw err;
        if (no === saveNo) replaceStateFile(tmp);
        else fs.rmSync(tmp, { force: true });
      } catch (e) {
        saveFailed(e);
      }
    };
    fs.mkdir(path.dirname(STATE_FILE), { recursive: true }, (err) => {
      if (err) return done(err);
      fs.writeFile(tmp, JSON.stringify(store.state), { mode: 0o600, flush: true }, done);
    });
  }, 300);
}

// Writes a save that is pending or still on its way right now (the server or the desktop app stops).
function flushSave() {
  if (!saveTimer && !writing) return;
  clearTimeout(saveTimer);
  saveTimer = null;
  saveNo += 1;
  const tmp = `${STATE_FILE}.new`;
  try {
    fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
    fs.writeFileSync(tmp, JSON.stringify(store.state), { mode: 0o600, flush: true });
    replaceStateFile(tmp);
  } catch (e) {
    saveFailed(e);
  }
}

// ---------- start
host.version = VERSION;
host.shownVersion = SHOWN_VERSION;
host.filesVersion = FILES_VERSION;
const saved = loadState();
if (saved && !core.sameSchema(saved.state)) {
  console.log(`Saved session is from version ${saved.state.version || 'unknown'}, does not fit ${VERSION}: starting a new session.`);
}
store.state = core.initialState(saved);

module.exports = {
  store, freshState: core.freshState, freshTurn: core.freshTurn, newPlayer: core.newPlayer, newSession: core.newSession,
  syncSeats: core.syncSeats, scheduleSave, flushSave,
  findPlayer: core.findPlayer, cleanName: core.cleanName, colorTaken: core.colorTaken, avatarTaken: core.avatarTaken,
  clampInt: core.clampInt,
};
