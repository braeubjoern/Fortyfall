// SQLite store for the optional Magic card search.
// Files are built in one transaction and read back read-only.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const {
  textValue, normalizeText, normalizeCard, cleanCardDe,
  normalizeRuling, germanNameOf, collapseDigraphs, rankSearch,
} = require('./text');

const VERSION = 2;
const SIDECAR_SUFFIXES = ['-wal', '-shm', '-journal'];

function removeSidecars(file) {
  for (const suffix of SIDECAR_SUFFIXES) {
    try {
      fs.rmSync(file + suffix, { force: true });
    } catch {
      // A missing or locked sidecar must not stop the cleanup.
    }
  }
}

function deleteDbFiles(file) {
  try {
    fs.rmSync(file, { force: true });
  } catch {
    // The caller may still try to open or delete it.
  }
  removeSidecars(file);
}

function ensureParent(file) {
  fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
}

function createWriter(file, options) {
  if (!file) throw new Error('file is required');
  const writerSource = textValue(options && options.source);
  ensureParent(file);
  deleteDbFiles(file);

  let db = null;
  let state = 'open';
  let insertCard = null;
  let insertRuling = null;
  let insertMeta = null;
  let deleteCard = null;
  let deleteRulings = null;
  let rulingsIndexed = false;

  try {
    db = new DatabaseSync(file);
    db.exec('PRAGMA journal_mode=OFF');
    db.exec('PRAGMA synchronous=OFF');
    db.exec('BEGIN');
    db.exec([
      'CREATE TABLE meta (k TEXT PRIMARY KEY, v TEXT NOT NULL)',
      'CREATE TABLE cards ('
        + 'id TEXT PRIMARY KEY, sid TEXT NOT NULL, name TEXT NOT NULL, '
        + 'layout TEXT NOT NULL, set_type TEXT NOT NULL, '
        + 'name_norm TEXT NOT NULL, de_name TEXT NOT NULL, '
        + 'de_name_norm TEXT NOT NULL, text_norm TEXT NOT NULL, '
        + 'type_first TEXT NOT NULL, data TEXT NOT NULL)',
      'CREATE TABLE rulings ('
        + 'id TEXT NOT NULL, date TEXT NOT NULL, '
        + 'source TEXT NOT NULL, text TEXT NOT NULL)',
    ].join(';'));
    insertCard = db.prepare(
      'INSERT OR IGNORE INTO cards '
      + '(id, sid, name, layout, set_type, name_norm, de_name, de_name_norm, '
      + 'text_norm, type_first, data) '
      + 'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    );
    insertRuling = db.prepare(
      'INSERT INTO rulings (id, date, source, text) VALUES (?, ?, ?, ?)',
    );
    insertMeta = db.prepare('INSERT OR REPLACE INTO meta (k, v) VALUES (?, ?)');
    deleteCard = db.prepare('DELETE FROM cards WHERE id = ?');
    deleteRulings = db.prepare('DELETE FROM rulings WHERE id = ?');
  } catch (e) {
    state = 'error';
    if (db) {
      try { db.close(); } catch { /* ignore */ }
      db = null;
    }
    deleteDbFiles(file);
    throw e;
  }

  function ensureOpen() {
    if (state !== 'open') throw new Error('Card store writer is closed');
  }

  function insertCardRow(c) {
    const searchName = c.name
      || (c.faces[0] ? c.faces[0].name : '')
      || '';
    const textNorm = normalizeText(
      c.faces.map((f) => textValue(f.text)).join(' '),
    );
    const deName = germanNameOf(c);
    insertCard.run(
      c.id,
      c.sid,
      c.name,
      c.layout,
      c.setType,
      normalizeText(searchName),
      deName,
      normalizeText(deName),
      textNorm,
      c.faces[0] ? textValue(c.faces[0].type) : '',
      JSON.stringify(c),
    );
  }

  function addCard(card) {
    ensureOpen();
    const c = normalizeCard(card);
    if (!c.id) return;
    insertCardRow(c);
  }

  // Like addCard, but the new card (and its old rulings) wins: used
  // when a Scryfall card joins a card already written from MTGJSON.
  function replaceCard(card) {
    ensureOpen();
    const c = normalizeCard(card);
    if (!c.id) return;
    // Without the index this delete scans the whole rulings table,
    // so create it once, before the first replacement.
    if (!rulingsIndexed) {
      db.exec('CREATE INDEX IF NOT EXISTS idx_rulings_id_date ON rulings (id, date)');
      rulingsIndexed = true;
    }
    deleteCard.run(c.id);
    deleteRulings.run(c.id);
    insertCardRow(c);
  }

  function addRuling(ruling) {
    ensureOpen();
    const r = normalizeRuling(ruling);
    if (!r.id) return;
    insertRuling.run(r.id, r.date, r.source, r.text);
  }

  function finish(meta = {}) {
    if (state === 'finished') return;
    ensureOpen();
    try {
      db.exec(
        'DELETE FROM rulings WHERE NOT EXISTS '
        + '(SELECT 1 FROM cards WHERE cards.id = rulings.id)',
      );
      db.exec('CREATE INDEX IF NOT EXISTS idx_rulings_id_date ON rulings (id, date)');
      db.exec(
        'CREATE VIRTUAL TABLE cards_fts '
        + 'USING fts5(id UNINDEXED, name_norm, de_name_norm, text_norm)',
      );
      db.exec(
        'INSERT INTO cards_fts (id, name_norm, de_name_norm, text_norm) '
        + 'SELECT id, name_norm, de_name_norm, text_norm FROM cards',
      );
      const cardCount = db.prepare('SELECT COUNT(*) AS n FROM cards').get();
      const rulingCount = db.prepare('SELECT COUNT(*) AS n FROM rulings').get();
      insertMeta.run('version', String(VERSION));
      insertMeta.run('cards', String(cardCount.n));
      insertMeta.run('rulings', String(rulingCount.n));
      insertMeta.run('updated', textValue(meta && meta.updated));
      insertMeta.run('source', textValue(
        meta && meta.source !== undefined ? meta.source : writerSource,
      ));
      db.exec('COMMIT');
    } catch (e) {
      try { db.exec('ROLLBACK'); } catch { /* ignore */ }
      state = 'error';
      try { db.close(); } catch { /* ignore */ }
      db = null;
      throw e;
    }
    state = 'finished';
    try { db.close(); } catch { /* ignore */ }
    db = null;
  }

  function abort() {
    if (state === 'finished' || state === 'aborted') return;
    state = 'aborted';
    if (db) {
      try { db.exec('ROLLBACK'); } catch { /* ignore */ }
      try { db.close(); } catch { /* ignore */ }
      db = null;
    }
    deleteDbFiles(file);
  }

  return { addCard, replaceCard, addRuling, finish, abort };
}

function parseCount(value) {
  const n = Number.parseInt(textValue(value), 10);
  return Number.isFinite(n) ? n : 0;
}

function openStore(file) {
  if (!file) return null;
  let db = null;
  try {
    if (!fs.existsSync(file)) return null;
    db = new DatabaseSync(file, { readOnly: true });

    const quick = db.prepare('PRAGMA quick_check').all();
    const quickOk = quick.length > 0
      && quick.every((row) => String(Object.values(row)[0]) === 'ok');
    if (!quickOk) {
      db.close();
      db = null;
      return null;
    }

    const metaRows = db.prepare('SELECT k, v FROM meta').all();
    const meta = new Map(
      metaRows.map((row) => [String(row.k), String(row.v)]),
    );
    if (meta.get('version') !== String(VERSION)) {
      db.close();
      db = null;
      return null;
    }

    // Touch every table so a damaged file is rejected here.
    const cardCountRow = db.prepare('SELECT COUNT(*) AS n FROM cards').get();
    const rulingCountRow = db.prepare('SELECT COUNT(*) AS n FROM rulings').get();
    db.prepare('SELECT COUNT(*) AS n FROM cards_fts').get();

    const infoData = {
      cards: meta.has('cards') ? parseCount(meta.get('cards')) : cardCountRow.n,
      rulings: meta.has('rulings')
        ? parseCount(meta.get('rulings'))
        : rulingCountRow.n,
      updated: meta.get('updated') || '',
      source: meta.get('source') || '',
    };

    const stmtCard = db.prepare('SELECT data FROM cards WHERE id = ?');
    const stmtRulings = db.prepare(
      'SELECT id, date, source, text FROM rulings '
      + 'WHERE id = ? ORDER BY date ASC, rowid ASC',
    );
    const stmtSearch = db.prepare(
      'SELECT c.id AS id, c.name AS name, c.name_norm AS name_norm, '
      + 'c.de_name AS de_name, c.de_name_norm AS de_name_norm, '
      + 'c.type_first AS type_first '
      + 'FROM cards_fts JOIN cards AS c ON c.id = cards_fts.id '
      + 'WHERE cards_fts MATCH ?',
    );
    const stmtAll = db.prepare(
      'SELECT id, name, name_norm, de_name, de_name_norm, text_norm, type_first FROM cards',
    );
    const stmtPlanes = db.prepare(
      "SELECT id, name, type_first AS type FROM cards "
      + "WHERE layout = 'planar' AND set_type <> 'funny' "
      + 'ORDER BY name ASC, id ASC',
    );

    let closed = false;

    function info() {
      return { ...infoData };
    }

    function card(id) {
      if (closed || id == null) return null;
      const row = stmtCard.get(String(id));
      if (!row) return null;
      try {
        return cleanCardDe(JSON.parse(row.data));
      } catch {
        return null;
      }
    }

    function rulings(id) {
      if (closed || id == null) return [];
      return stmtRulings.all(String(id)).map((row) => ({
        id: String(row.id),
        date: String(row.date),
        source: String(row.source),
        text: String(row.text),
      }));
    }

    // The words are plain [letters and digits] after normalizeText,
    // and each one is quoted, so no search text can break the query.
    // The whole MATCH text is still sent as a bound parameter.
    function ftsExpr(column, words) {
      const part = words.map((w) => `"${w}"*`).join(' AND ');
      return `${column} : (${part})`;
    }

    function search(text, options = {}) {
      if (closed) return [];
      const trimmed = textValue(text).trim();
      if (trimmed.length < 2) return [];
      const qNorm = normalizeText(trimmed.slice(0, 100));
      if (!qNorm) return [];
      const words = qNorm.split(' ');
      const uniqueWords = [...new Set(words)];
      const limit = options && options.limit !== undefined
        ? options.limit
        : 20;

      // German names are searched with the typed form and with the
      // digraph-folded form, so "Glueck" and "Gluck" both find "Glück".
      const collapsed = collapseDigraphs(qNorm);
      const collapsedWords = collapsed ? collapsed.split(' ') : [];
      const deQueries = [...new Set([qNorm, collapsed].filter(Boolean))];

      function entryOf(row, fromText) {
        return {
          id: row.id, name: row.name, nameNorm: row.name_norm,
          deName: row.de_name || '', deNameNorm: row.de_name_norm || '',
          type: row.type_first, fromText,
        };
      }

      let entries;
      try {
        const found = new Map();
        for (const row of stmtSearch.all(ftsExpr('name_norm', uniqueWords))) {
          found.set(row.id, entryOf(row, false));
        }
        for (const query of deQueries) {
          const deWords = [...new Set(query.split(' '))];
          for (const row of stmtSearch.all(ftsExpr('de_name_norm', deWords))) {
            if (!found.has(row.id)) found.set(row.id, entryOf(row, false));
          }
        }
        for (const row of stmtSearch.all(ftsExpr('text_norm', uniqueWords))) {
          const old = found.get(row.id);
          if (old) {
            old.fromText = true;
          } else {
            found.set(row.id, entryOf(row, true));
          }
        }
        entries = [...found.values()];
      } catch {
        // Fall back to a plain scan if the FTS query cannot run.
        try {
          entries = stmtAll.all().map((row) => {
            const textWords = row.text_norm ? row.text_norm.split(' ') : [];
            return {
              ...entryOf(row, false),
              fromText: words.every(
                (w) => textWords.some((tw) => tw.startsWith(w)),
              ),
            };
          });
        } catch {
          return [];
        }
      }

      return rankSearch(entries, { qNorm, words, collapsed, collapsedWords }, limit);
    }

    function planes() {
      if (closed) return [];
      return stmtPlanes.all().map((row) => ({
        id: String(row.id),
        name: String(row.name),
        type: String(row.type),
      }));
    }

    function close() {
      if (closed) return;
      closed = true;
      try { db.close(); } catch { /* ignore */ }
      db = null;
    }

    return { info, search, card, rulings, planes, close };
  } catch {
    if (db) {
      try { db.close(); } catch { /* ignore */ }
    }
    return null;
  }
}

function swapIn(tmpFile, file) {
  if (!tmpFile || !file) throw new Error('tmpFile and file are required');
  if (path.resolve(tmpFile) === path.resolve(file)) return;
  ensureParent(file);
  removeSidecars(file);
  fs.renameSync(tmpFile, file);
  removeSidecars(file);
  removeSidecars(tmpFile);
}

module.exports = { VERSION, createWriter, openStore, swapIn };
