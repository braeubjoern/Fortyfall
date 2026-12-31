// Small in-memory IndexedDB stand-in for Node tests. No dependency.
// Implements just what the phone worker and store use: open (with
// onupgradeneeded), deleteDatabase, transaction/objectStore with
// put/get/getAll/getAllKeys/delete, and key ordering. A put while
// `quotaExceeded` is set fails with a QuotaExceededError.
'use strict';

function clone(value) {
  if (value === undefined) return undefined;
  return typeof structuredClone === 'function' ? structuredClone(value) : JSON.parse(JSON.stringify(value));
}

function keyCompare(a, b) {
  const rank = (k) => (typeof k === 'number' ? 0 : typeof k === 'string' ? 1 : 2);
  if (rank(a) !== rank(b)) return rank(a) - rank(b);
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

function keyFromValue(keyPath, value) {
  if (!keyPath) return undefined;
  let cur = value;
  for (const part of String(keyPath).split('.')) {
    if (cur == null) return undefined;
    cur = cur[part];
  }
  return cur;
}

class FakeDOMStringList {
  constructor(names) {
    this._names = [...names];
  }

  get length() {
    return this._names.length;
  }

  contains(name) {
    return this._names.includes(name);
  }

  item(index) {
    return this._names[index] ?? null;
  }

  [Symbol.iterator]() {
    return this._names[Symbol.iterator]();
  }
}

class FakeObjectStore {
  constructor(db, name, definition, tx) {
    this._db = db;
    this._name = name;
    this._definition = definition;
    this._tx = tx;
    this._data = db._record.stores.get(name).data;
  }

  _nextAutoKey() {
    const rec = this._db._record.stores.get(this._name);
    rec.autoKey += 1;
    return rec.autoKey;
  }

  _run(work) {
    const tx = this._tx;
    tx._pending += 1;
    const req = { result: undefined, error: null, onsuccess: null, onerror: null };
    setTimeout(() => {
      if (tx._failed) {
        tx._pending -= 1;
        tx._maybeComplete();
        return;
      }
      let result;
      try {
        result = work();
      } catch (e) {
        req.error = e;
        if (typeof req.onerror === 'function') req.onerror({ target: req });
        tx._fail(e);
        tx._pending -= 1;
        return;
      }
      req.result = result;
      if (typeof req.onsuccess === 'function') req.onsuccess({ target: req });
      tx._pending -= 1;
      tx._maybeComplete();
    }, 0);
    return req;
  }

  put(value, key) {
    const store = this;
    return this._run(() => {
      if (this._db._indexedDB._quotaExceeded) {
        const e = new Error('QuotaExceededError: storage quota exceeded');
        e.name = 'QuotaExceededError';
        throw e;
      }
      const actualKey = key !== undefined ? key : keyFromValue(this._definition.keyPath, value);
      const finalKey = actualKey !== undefined ? actualKey : this._nextAutoKey();
      this._data.set(finalKey, clone(value));
      return finalKey;
    });
  }

  add(value, key) {
    return this.put(value, key);
  }

  get(key) {
    return this._run(() => {
      const value = this._data.get(key);
      return value === undefined ? undefined : clone(value);
    });
  }

  getAll() {
    return this._run(() => {
      const keys = [...this._data.keys()].sort(keyCompare);
      return keys.map((k) => clone(this._data.get(k)));
    });
  }

  getAllKeys() {
    return this._run(() => [...this._data.keys()].sort(keyCompare));
  }

  delete(key) {
    return this._run(() => {
      this._data.delete(key);
      return undefined;
    });
  }

  clear() {
    return this._run(() => {
      this._data.clear();
      return undefined;
    });
  }
}

class FakeTransaction {
  constructor(db, names) {
    this._db = db;
    this._names = Array.isArray(names) ? names : [names];
    this.oncomplete = null;
    this.onerror = null;
    this.onabort = null;
    this.error = null;
    this._pending = 0;
    this._failed = false;
    this._completed = false;
    this._completeScheduled = false;
  }

  objectStore(name) {
    if (!this._names.includes(name)) throw new Error(`NotFoundError: ${name}`);
    const rec = this._db._record.stores.get(name);
    if (!rec) throw new Error(`NotFoundError: ${name}`);
    return new FakeObjectStore(this._db, name, rec.definition, this);
  }

  _maybeComplete() {
    if (this._failed || this._completed || this._pending > 0 || this._completeScheduled) return;
    // Only complete once at least one request has run; callers always
    // issue requests synchronously after creating the transaction.
    if (!this._hadRequest) return;
    this._completeScheduled = true;
    setTimeout(() => {
      if (this._failed || this._completed) return;
      this._completed = true;
      if (typeof this.oncomplete === 'function') this.oncomplete({ target: this });
    }, 0);
  }

  _fail(error) {
    if (this._failed) return;
    this._failed = true;
    this.error = error;
    setTimeout(() => {
      if (typeof this.onerror === 'function') this.onerror({ target: this });
      else if (typeof this.onabort === 'function') this.onabort({ target: this });
    }, 0);
  }
}

// Track that a transaction had a request: wrap objectStore creation.
const _origObjectStore = FakeTransaction.prototype.objectStore;
FakeTransaction.prototype.objectStore = function wrapped(name) {
  this._hadRequest = true;
  return _origObjectStore.call(this, name);
};

class FakeDB {
  constructor(indexedDB, name, record) {
    this._indexedDB = indexedDB;
    this._record = record;
    this.name = name;
    this.version = record.version;
    this._closed = false;
  }

  get objectStoreNames() {
    return new FakeDOMStringList([...this._record.stores.keys()]);
  }

  createObjectStore(name, options = {}) {
    if (this._record.stores.has(name)) {
      const e = new Error(`ConstraintError: ${name}`);
      e.name = 'ConstraintError';
      throw e;
    }
    this._record.stores.set(name, {
      definition: { keyPath: options.keyPath, autoIncrement: !!options.autoIncrement },
      data: new Map(),
      autoKey: 0,
    });
    return { name };
  }

  transaction(names, mode = 'readonly') {
    return new FakeTransaction(this, names);
  }

  close() {
    this._closed = true;
  }
}

function createFakeIndexedDB() {
  const dbs = new Map(); // name -> { version, stores: Map }
  const indexedDB = {
    _dbs: dbs,
    _quotaExceeded: false,
    setQuotaExceeded(value) {
      this._quotaExceeded = !!value;
    },
    open(name, version) {
      const req = { result: undefined, error: null, onsuccess: null, onerror: null, onupgradeneeded: null, onblocked: null, onversionchange: null };
      setTimeout(() => {
        let record = dbs.get(name);
        if (!record) {
          record = { version: version || 1, stores: new Map() };
          dbs.set(name, record);
          const db = new FakeDB(indexedDB, name, record);
          req.result = db;
          if (typeof req.onupgradeneeded === 'function') {
            req.onupgradeneeded({ target: req, oldVersion: 0, newVersion: db.version });
          }
          if (typeof req.onsuccess === 'function') req.onsuccess({ target: req });
          return;
        }
        if (version !== undefined && version < record.version) {
          const e = new Error('VersionError: requested version is less than existing');
          e.name = 'VersionError';
          req.error = e;
          if (typeof req.onerror === 'function') req.onerror({ target: req });
          return;
        }
        if (version !== undefined && version > record.version) {
          const oldVersion = record.version;
          record.version = version;
          const db = new FakeDB(indexedDB, name, record);
          req.result = db;
          if (typeof req.onupgradeneeded === 'function') {
            req.onupgradeneeded({ target: req, oldVersion, newVersion: version });
          }
          if (typeof req.onsuccess === 'function') req.onsuccess({ target: req });
          return;
        }
        const db = new FakeDB(indexedDB, name, record);
        req.result = db;
        if (typeof req.onsuccess === 'function') req.onsuccess({ target: req });
      }, 0);
      return req;
    },
    deleteDatabase(name) {
      const req = { result: undefined, error: null, onsuccess: null, onerror: null, onblocked: null };
      setTimeout(() => {
        dbs.delete(name);
        if (typeof req.onsuccess === 'function') req.onsuccess({ target: req });
      }, 0);
      return req;
    },
  };
  return indexedDB;
}

module.exports = { createFakeIndexedDB };
