// The connections of the phone app's game host, without Socket.IO. The rules are those of the server
// (server/sockets/index.js): the same event limit and size limit, so a page behaves the same against
// both. send() and close() are given by the caller, who moves the messages (a WebSocket or a call
// inside the app).
'use strict';

const { EVENTS_PER_SECOND, MAX_MESSAGE_BYTES } = require('../../server/core/limits'); // pings do not count

// Connections from other phones; the host itself (local) does not count.
const MAX_REMOTE = 32;
// Messages kept while a connection is being set up; the client itself queues at most 100.
const MAX_EARLY = 200;

function createHub({ send, close, onError = () => {} }) {
  const encoder = new TextEncoder();
  const conns = new Map(); // id -> { socket, local, handlers, disconnects, windowStart, events }
  const sockets = new Map(); // id -> socket, as io.sockets
  let onConnection = () => {};
  let remote = 0;

  function report(event, error) {
    try {
      onError(event, error);
    } catch {
      // a failing error handler must not stop the hub
    }
  }

  // Takes the connection out first, so the handlers and close() cannot reach it again.
  function forget(id, reason) {
    const c = conns.get(id);
    if (!c) return;
    conns.delete(id);
    sockets.delete(id);
    if (!c.local) remote -= 1;
    for (const fn of c.disconnects) {
      try {
        fn(reason);
      } catch (e) {
        report('disconnect', e);
      }
    }
  }

  // The hub closes a connection itself: after a bad message, a failed send or too many connections.
  function drop(id, reason) {
    if (!conns.has(id)) return;
    forget(id, reason);
    try {
      close(id);
    } catch {
      // the connection is gone already
    }
  }

  // False when the message could not be sent.
  function trySend(id, text) {
    if (!conns.has(id)) return true;
    try {
      send(id, text);
      return true;
    } catch {
      return false;
    }
  }

  function sendText(id, text) {
    if (!trySend(id, text)) drop(id, 'send failed');
  }

  function take(c) {
    const now = Date.now();
    if (now - c.windowStart >= 1000) {
      c.windowStart = now;
      c.events = 0;
    }
    c.events += 1;
    return c.events <= EVENTS_PER_SECOND;
  }

  function dispatch(id, c, event, data, ackId) {
    const fn = c.handlers.get(event);
    if (!fn) return; // no handler: ignored, no answer (as Socket.IO does)
    let answered = false;
    const cb = ackId === null ? undefined : (payload) => {
      if (answered) return;
      answered = true;
      sendText(id, JSON.stringify(['a', ackId, payload === undefined ? null : payload]));
    };
    const fail = (e) => {
      report(event, e);
      if (cb) cb({ error: 'err.invalid' });
    };
    try {
      const result = fn(data, cb);
      if (result && typeof result.then === 'function') result.then(undefined, fail);
    } catch (e) {
      fail(e);
    }
  }

  function message(id, text) {
    const c = conns.get(id);
    if (!c) return;
    if (c.early) return c.early.push(text) > MAX_EARLY ? drop(id, 'too many messages') : undefined;
    if (typeof text !== 'string' || encoder.encode(text).length > MAX_MESSAGE_BYTES) return drop(id, 'message too large');
    let msg;
    try {
      msg = JSON.parse(text);
    } catch {
      return drop(id, 'invalid message');
    }
    if (!Array.isArray(msg)) return drop(id, 'invalid message');
    if (msg[0] === 'p') {
      if (msg.length !== 1) return drop(id, 'invalid message');
      return sendText(id, '["p"]');
    }
    // ["e", event, data, ackId]: data may be null, ackId null when no answer is wanted
    if (msg[0] !== 'e' || msg.length !== 4 || typeof msg[1] !== 'string') return drop(id, 'invalid message');
    const ackId = msg[3];
    if (ackId !== null && !(Number.isSafeInteger(ackId) && ackId >= 1)) return drop(id, 'invalid message');
    if (!take(c)) return; // dropped without an answer; the page may retry
    dispatch(id, c, msg[1], msg[2], ackId);
  }

  function open(id, opts) {
    const local = !!opts && opts.local === true;
    if (conns.has(id)) return;
    if (!local && remote >= MAX_REMOTE) {
      try {
        close(id);
      } catch {
        // not open on the other side
      }
      return;
    }
    const c = { local, handlers: new Map(), disconnects: [], windowStart: 0, events: 0, early: [] };
    const socket = {
      id,
      local,
      data: {},
      on(event, fn) {
        if (event === 'disconnect') c.disconnects.push(fn); // only the hub runs these, never a page
        else c.handlers.set(event, fn);
      },
      emit(event, data) {
        sendText(id, JSON.stringify(['e', event, data === undefined ? null : data]));
      },
    };
    c.socket = socket;
    conns.set(id, c);
    sockets.set(id, socket);
    if (!local) remote += 1;
    sendText(id, JSON.stringify(['c', id]));
    if (!conns.has(id)) return; // the greeting could not be sent
    try {
      onConnection(socket);
    } catch (e) {
      report('connection', e);
      drop(id, 'error');
    }
    // Inside the app a page answers the greeting while it is being sent, before its handlers exist.
    const { early } = c;
    c.early = null;
    for (const text of early) message(id, text);
  }

  // The connection is gone (the page left, the network dropped): the disconnect handlers run once.
  function closed(id) {
    forget(id, 'closed');
  }

  const io = {
    sockets,
    emit(event, data) {
      const text = JSON.stringify(['e', event, data === undefined ? null : data]);
      // Failed ones are closed at the end: their disconnect handlers send a newer state to everybody,
      // which must not be followed by this older one.
      const failed = [...conns.keys()].filter((id) => !trySend(id, text));
      for (const id of failed) drop(id, 'send failed');
    },
    to(id) {
      return {
        emit(event, data) {
          sendText(id, JSON.stringify(['e', event, data === undefined ? null : data]));
        },
      };
    },
  };

  return {
    io,
    onConnection(fn) {
      onConnection = fn;
    },
    open,
    message,
    closed,
  };
}

module.exports = { createHub };
