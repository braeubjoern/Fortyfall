// The game core in this process, with the interface of startServer() from helpers.js: the same tests as over
// the network, without a server, a limit of events per second or a save file. One core per test file.
'use strict';

const fs = require('fs');
const path = require('path');
const { EventEmitter } = require('events');
const host = require('../server/core/host');
const core = require('../server/core/state');
const { buildFormats } = require('../server/core/gamemodes');
const { gameView, settle } = require('../server/core/view');
const { connect } = require('../server/core/connect');
const { PIN } = require('./helpers');

const MODES = path.join(__dirname, '..', 'gamemodes');
const copy = (x) => (x === undefined ? undefined : JSON.parse(JSON.stringify(x))); // as over the network

function startCore() {
  host.version = require('../package.json').version;
  host.formats = buildFormats(fs.readdirSync(MODES).filter((f) => f.endsWith('.json')).sort()
    .map((file) => ({ file, read: () => fs.readFileSync(path.join(MODES, file), 'utf8') })), (text) => { throw new Error(text); });
  core.store.state = core.initialState(null);
  core.store.state.settings.startMode = 'auto'; // as startServer() in helpers.js

  const sockets = new Map();
  const send = (s, event, data) => {
    if (event === 'state') s.last = copy(data);
    s.client.emit(event, copy(data));
  };
  const io = {
    emit: (event, data) => { for (const s of sockets.values()) send(s, event, data); },
    to: (id) => ({ emit: (event, data) => sockets.has(id) && send(sockets.get(id), event, data) }),
    of: () => ({ sockets }),
    sockets: { sockets },
  };
  const broadcast = () => { settle(); io.emit('state', gameView(0)); };
  const login = ({ socket, on, ack }) => on('admin:auth', (data, cb) => {
    socket.data.isAdmin = data.pin === PIN;
    ack(cb, { ok: socket.data.isAdmin });
  });

  let next = 0;
  return {
    async connect() {
      const handlers = new Map();
      const client = new EventEmitter();
      client.local = true;
      const entry = { client, get last() { return client.last; }, set last(st) { client.last = st; } };
      const socket = { id: `s${++next}`, data: {}, handshake: { auth: {} }, emit: (event, data) => send(entry, event, data) };
      sockets.set(socket.id, entry);
      connect({ io, socket, on: (event, fn) => handlers.set(event, fn), broadcast, handlers: [login] });
      client.emitWithAck = (event, data) => new Promise((resolve, reject) => {
        if (!handlers.has(event)) reject(new Error(`no handler for ${event}`));
        else handlers.get(event)(copy(data), (r) => resolve(copy(r)));
      });
      client.close = () => {
        if (!sockets.delete(socket.id)) return;
        handlers.get('disconnect')('client');
      };
      send(entry, 'state', gameView(0));
      return client;
    },
    stop() {},
  };
}

module.exports = { startCore };
