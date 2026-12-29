// Game modes (formats): one JSON file each in GAMEMODES_DIR (gamemodes/, see gamemodes/README.md),
// read at start. The file name is the id. 'custom' = life set by hand, always offered.
// The checks are in core/gamemodes.js, shared with the app.
'use strict';

const fs = require('fs');
const path = require('path');
const { GAMEMODES_DIR } = require('./config');
const host = require('./core/host');
const { buildFormats, formatById } = require('./core/gamemodes');

// Reads the mode files of the folder; a file that is not valid is skipped with a warning.
// Returns [{ id, name, life, shared }] sorted by "order", then name, with 'custom' last.
function loadGameModes(dir) {
  let files = [];
  try {
    files = fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort();
  } catch (e) {
    console.warn(`Game modes: cannot read ${dir} (${e.code || e.message}), only the custom life total is offered.`);
  }
  return buildFormats(
    files.map((file) => ({ file, read: () => fs.readFileSync(path.join(dir, file), 'utf8') })),
    (text) => console.warn(text),
  );
}

const FORMATS = loadGameModes(GAMEMODES_DIR);
host.formats = FORMATS;

module.exports = { formatById };
