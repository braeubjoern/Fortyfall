// The archive on the server: ARCHIVE_FILE next to the saved game, read at the start and written at every change.
// Changes are rare (somebody joins, a game ends, the console), so it is written at once.
'use strict';

const fs = require('fs');
const path = require('path');
const archive = require('./core/archive');
const { ARCHIVE_FILE } = require('./config');

try {
  archive.load(JSON.parse(fs.readFileSync(ARCHIVE_FILE, 'utf8')));
} catch (e) {
  // No file yet: nobody is known. Anything else is worth a message and a copy (without the parser's text: it quotes the file).
  if (e.code !== 'ENOENT') {
    console.error(`The history could not be read (${e.code || 'damaged'}). Starting anew, the file is kept as ${ARCHIVE_FILE}.broken.`);
    try { fs.copyFileSync(ARCHIVE_FILE, `${ARCHIVE_FILE}.broken`); } catch { /* unreadable */ }
  }
}

// Written to a second file first and then renamed, so a crash never leaves half a file.
archive.save = () => {
  const tmp = `${ARCHIVE_FILE}.tmp`;
  try {
    fs.mkdirSync(path.dirname(ARCHIVE_FILE), { recursive: true });
    fs.writeFileSync(tmp, JSON.stringify(archive.data), { mode: 0o600, flush: true });
    fs.renameSync(tmp, ARCHIVE_FILE);
  } catch (e) {
    console.error('The history could not be saved:', e.message);
  }
};

// The state before the latest import, in case the wrong file was chosen.
archive.backup = () => {
  try { fs.copyFileSync(ARCHIVE_FILE, `${ARCHIVE_FILE}.before-import`); } catch (e) {
    if (e.code !== 'ENOENT') console.error('The history could not be copied before the import:', e.message);
  }
};
