// The IndexedDB helpers shared by the card worker, store and host: opening
// a database, finishing a request or transaction, deleting a database, and
// the small pointer database that names the current card database.
'use strict';

const POINTER_DB = 'fortyfall-cards-pointer';
const DB_PREFIX = 'fortyfall-cards-';

function openDb(idb, name, version, onUpgrade) {
  return new Promise((resolve, reject) => {
    let req;
    try {
      req = version === undefined ? idb.open(name) : idb.open(name, version);
    } catch (e) {
      reject(e);
      return;
    }
    if (typeof onUpgrade === 'function') {
      req.onupgradeneeded = () => {
        try { onUpgrade(req.result); } catch (e) { reject(e); }
      };
    }
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('cards.failed'));
    req.onblocked = () => reject(new Error('cards.failed'));
  });
}

function request(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('cards.failed'));
  });
}

function txDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('cards.failed'));
    tx.onabort = () => reject(tx.error || new Error('cards.failed'));
  });
}

function deleteDatabase(idb, name) {
  return new Promise((resolve) => {
    if (!name) return resolve();
    let req;
    try {
      req = idb.deleteDatabase(name);
    } catch {
      return resolve();
    }
    req.onsuccess = () => resolve();
    req.onerror = () => resolve();
    req.onblocked = () => resolve();
  });
}

function openPointerDb(idb) {
  return openDb(idb, POINTER_DB, 1, (db) => {
    if (!db.objectStoreNames.contains('pointer')) {
      db.createObjectStore('pointer', { keyPath: 'key' });
    }
  });
}

async function readPointer(idb) {
  const db = await openPointerDb(idb);
  try {
    const tx = db.transaction('pointer', 'readonly');
    const rows = await request(tx.objectStore('pointer').getAll());
    const map = new Map();
    for (const row of rows || []) {
      if (row && typeof row.key === 'string') map.set(row.key, row);
    }
    return map;
  } finally {
    db.close();
  }
}

async function writePointer(idb, record) {
  const db = await openPointerDb(idb);
  try {
    const tx = db.transaction('pointer', 'readwrite');
    tx.objectStore('pointer').put(record);
    await txDone(tx);
  } finally {
    db.close();
  }
}

async function deletePointer(idb, key) {
  const db = await openPointerDb(idb);
  try {
    const tx = db.transaction('pointer', 'readwrite');
    tx.objectStore('pointer').delete(key);
    await txDone(tx);
  } finally {
    db.close();
  }
}

module.exports = {
  POINTER_DB,
  DB_PREFIX,
  openDb,
  request,
  txDone,
  deleteDatabase,
  openPointerDb,
  readPointer,
  writePointer,
  deletePointer,
};
