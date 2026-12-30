// The profiles of a phone, and the console's tab History.
// Reading events answer with data and change nothing; importing a file changes the archive.
'use strict';

const archive = require('../archive');
const files = require('../import');
const { PROFILE, dropClaims } = require('../clients');

const MAX_KEYS = 8; // a phone keeps no more (public/known.js)
const MAX_IMPORT = 8 * 1024 * 1024; // characters of an imported file. A file comes in parts, because one message holds at most 64 KB (limits.js).

module.exports = ({ socket, on, ack, adminOn }) => {
  // The profiles this phone has the keys of, in the same order; null = not known here (any more).
  on('player:profiles', (data, cb) => {
    const keys = data && Array.isArray(data.keys) ? data.keys.slice(0, MAX_KEYS) : [];
    ack(cb, { ok: true, profiles: archive.mine(keys) });
  });
  // "Forget me" on the phone.
  on('player:profileForget', (data, cb) => {
    const x = archive.byKey(data && data.key);
    if (!x) return ack(cb, { error: 'err.playerNotFound' });
    dropClaims(PROFILE + x.id);
    archive.forget(x.id);
    ack(cb, { ok: true });
  });

  const adminRead = (event, answer) => on(event, (data, cb) => {
    if (!socket.data.isAdmin) return ack(cb, { error: 'err.noAdmin' });
    ack(cb, { ok: true, ...answer(data || {}) });
  });
  adminRead('admin:history', (data) => archive.view(data.games));
  adminRead('admin:historyExport', () => ({ data: archive.dump() }));

  // Importing a file: it comes in parts, then it is checked, then the game master runs it. What is kept stays for this connection.
  let parts = [];
  let size = 0;
  let checked = null;
  on('admin:importPart', (data, cb) => {
    if (!socket.data.isAdmin) return ack(cb, { error: 'err.noAdmin' });
    if (!data) data = {};
    const { n, text } = data;
    if (n === 0) { parts = []; size = 0; checked = null; }
    if (typeof text !== 'string' || n !== parts.length) return ack(cb, { error: 'err.importFile' });
    size += text.length;
    if (size > MAX_IMPORT) {
      parts = [];
      size = 0;
      return ack(cb, { error: 'err.importBig' });
    }
    parts.push(text);
    ack(cb, { ok: true });
  });
  on('admin:importCheck', (_data, cb) => {
    if (!socket.data.isAdmin) return ack(cb, { error: 'err.noAdmin' });
    const r = files.read(parts.join(''));
    parts = [];
    size = 0;
    checked = r.error ? null : r;
    ack(cb, r.error ? { error: r.error } : { ok: true, ...files.plan(r) });
  });
  adminOn('admin:importRun', () => {
    if (checked === null) return 'err.importFile';
    const data = checked;
    checked = null;
    return files.merge(data);
  });

  adminOn('admin:gameDelete', (data) => (typeof data.id === 'string' && archive.drop(data.id) ? null : 'err.notPossible'));
  adminOn('admin:historyClear', () => { archive.drop(); });
  adminOn('admin:profileDelete', (data) => {
    dropClaims(PROFILE + data.id);
    return archive.forget(data.id) ? null : 'err.playerNotFound';
  });
};
