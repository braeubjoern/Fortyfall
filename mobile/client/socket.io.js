// Stands in for Socket.IO's client in the phone app: the pages in public/ call io() as they do with
// Socket.IO, and the app serves this file in its place. Only the calls the pages make are here.
// The messages are in mobile/PROTOCOL.md.
(function () {
  'use strict';

  // Waits between attempts after a lost connection; the last one repeats.
  const DELAYS = [500, 1000, 2000, 3000];
  const PING_MS = 5000;
  // The host greets within this time, or the attempt has failed.
  const GREETING_MS = 5000;
  // Nothing from the host for this long: the connection is gone (the host answers every ping).
  const SILENCE_MS = 12000;
  // A page that wakes up with a last message this old pings the host and waits this long for one.
  const STALE_MS = 5000;
  const PROBE_MS = 3000;
  // Events sent while offline; the oldest are dropped first.
  const QUEUE_MAX = 100;
  const JOIN_INFO_PATH = '/api/join-info';

  // Errors of handlers are thrown later, so that the other handlers still run.
  function report(e) {
    setTimeout(() => { throw e; });
  }

  // The app's host, or null outside the app. A foreign parent may throw when its properties are read.
  function appHost() {
    try {
      const parent = window.parent;
      return parent !== window && parent.FortyfallHost ? parent.FortyfallHost : null;
    } catch (e) {
      return null;
    }
  }

  function isJoinInfo(input) {
    const raw = typeof input === 'string' ? input : input && (input.url || input.href);
    if (typeof raw !== 'string') return false;
    try {
      const u = new URL(raw, location.href);
      return u.origin === location.origin && u.pathname === JOIN_INFO_PATH;
    } catch (e) {
      return false;
    }
  }

  function valid(msg) {
    if (!Array.isArray(msg)) return false;
    switch (msg[0]) {
      case 'c': return msg.length === 2;
      case 'e': return msg.length === 3 && typeof msg[1] === 'string';
      case 'a': return msg.length === 3 && Number.isSafeInteger(msg[1]) && msg[1] >= 1;
      case 'p': return msg.length === 1;
      default: return false;
    }
  }

  const host = appHost();

  // The page's join QR code and addresses come from the host, not from a server.
  if (host) {
    const nativeFetch = window.fetch;
    window.fetch = function (...args) {
      if (!isJoinInfo(args[0])) return nativeFetch.apply(this, args);
      return Promise.resolve(host.joinInfo()).then((info) => new Response(JSON.stringify(info), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }));
    };
  }

  // Every io() call is a new connection, as with Socket.IO's forceNew.
  let ackSeq = 0;

  function io() {
    const listeners = new Map(); // event -> handlers, in order
    const queue = []; // { event, data, fn } waiting for a connection
    let current = null; // the connection being opened or open
    let startTimer = null;
    let reconnectTimer = null;
    let attempt = 0;
    let flushing = false; // events sent from a handler during the flush keep their place in the queue
    let closedByUser = false;
    let halted = false; // the page is in the back/forward cache

    const socket = { connected: false, id: undefined, on, emit, disconnect };

    function on(event, fn) {
      if (!listeners.has(event)) listeners.set(event, []);
      listeners.get(event).push(fn);
    }

    function run(event, args) {
      // A copy, so a handler that adds one does not change this round.
      for (const fn of [...(listeners.get(event) || [])]) {
        try {
          fn(...args);
        } catch (e) {
          report(e);
        }
      }
    }

    function enqueue(item) {
      if (queue.length >= QUEUE_MAX) queue.shift();
      queue.push(item);
    }

    function emit(event, ...args) {
      const fn = typeof args[args.length - 1] === 'function' ? args.pop() : null;
      let data = args.length ? args[0] : null;
      if (data === undefined) data = null;
      const item = { event, data, fn };
      const conn = current;
      if (!socket.connected || flushing || !conn) enqueue(item);
      else if (!sendItem(conn, item)) enqueue(item);
    }

    // The callback is stored before the text goes out: inside the app the answer can come during send().
    function sendItem(conn, item) {
      const ackId = item.fn ? ++ackSeq : null;
      if (item.fn) conn.pending.set(ackId, item.fn);
      return transmit(conn, JSON.stringify(['e', item.event, item.data, ackId]));
    }

    // False when the text could not be sent; the connection is lost then.
    function transmit(conn, text) {
      try {
        conn.send(text);
        return true;
      } catch (e) {
        lost(conn, 'send failed');
        return false;
      }
    }

    function flush(conn) {
      flushing = true;
      try {
        while (current === conn && queue.length) {
          const item = queue.shift();
          if (!sendItem(conn, item)) {
            // Sent again first on the next connection, so the order stays.
            queue.unshift(item);
            if (queue.length > QUEUE_MAX) queue.shift();
            break;
          }
        }
      } finally {
        flushing = false;
      }
    }

    // Every valid message from the host restarts the silence timer.
    function touch(conn) {
      conn.lastIn = Date.now();
      clearTimeout(conn.timers.silence);
      conn.timers.silence = setTimeout(() => lost(conn, 'ping timeout'), SILENCE_MS);
      clearTimeout(conn.timers.probe);
      conn.timers.probe = null;
    }

    function greet(conn, id) {
      conn.connected = true;
      clearTimeout(conn.timers.greeting);
      attempt = 0;
      socket.connected = true;
      socket.id = id;
      conn.timers.ping = setInterval(() => {
        if (current === conn) transmit(conn, '["p"]');
      }, PING_MS);
      // The queue goes out before the 'connect' handlers run, as with Socket.IO.
      flush(conn);
      if (current === conn) run('connect', []);
    }

    function receive(conn, text) {
      if (conn !== current) return;
      let msg;
      try {
        msg = JSON.parse(text);
      } catch (e) {
        return;
      }
      if (!valid(msg)) return;
      if (!conn.connected) {
        if (msg[0] === 'c') {
          touch(conn);
          greet(conn, msg[1]);
        }
        return;
      }
      if (msg[0] === 'c') return;
      touch(conn);
      if (msg[0] === 'e') {
        run(msg[1], [msg[2]]);
      } else if (msg[0] === 'a') {
        const fn = conn.pending.get(msg[1]);
        if (!fn) return;
        conn.pending.delete(msg[1]);
        try {
          fn(msg[2]);
        } catch (e) {
          report(e);
        }
      }
      // ['p'] is the answer to a ping: touch() was enough.
    }

    // Opens the transport and wires its messages to this connection only.
    function attach(conn) {
      if (host) {
        const t = host.connect();
        conn.send = (text) => t.send(text);
        conn.close = () => t.close();
        t.onmessage = (text) => receive(conn, text);
        t.onclose = () => lost(conn, 'transport close');
      } else {
        const ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws');
        conn.send = (text) => ws.send(text);
        conn.close = () => ws.close();
        ws.onmessage = (ev) => receive(conn, ev.data);
        ws.onclose = () => lost(conn, 'transport close');
        ws.onerror = () => lost(conn, 'transport error');
      }
    }

    function connectNow() {
      if (current || closedByUser || halted) return;
      clearTimeout(startTimer);
      clearTimeout(reconnectTimer);
      startTimer = null;
      reconnectTimer = null;
      const conn = { connected: false, send: null, close: null, pending: new Map(), lastIn: Date.now(), timers: {} };
      current = conn;
      conn.timers.greeting = setTimeout(() => lost(conn, 'no greeting'), GREETING_MS);
      try {
        attach(conn);
      } catch (e) {
        lost(conn, 'transport error');
      }
    }

    // The connection is gone. Its answers are forgotten, as Socket.IO does. The next attempt is
    // planned before the handlers run, so a handler's disconnect() can cancel it.
    function lost(conn, reason) {
      if (conn !== current) return;
      const wasConnected = conn.connected;
      current = null;
      clearTimeout(conn.timers.greeting);
      clearTimeout(conn.timers.silence);
      clearTimeout(conn.timers.probe);
      clearInterval(conn.timers.ping);
      conn.pending.clear();
      socket.connected = false;
      socket.id = undefined;
      if (conn.close) {
        try {
          conn.close();
        } catch (e) {
          // already closed
        }
      }
      if (!closedByUser && !halted) {
        const delay = DELAYS[Math.min(attempt, DELAYS.length - 1)];
        attempt += 1;
        reconnectTimer = setTimeout(connectNow, delay);
      }
      if (wasConnected) run('disconnect', [reason]);
    }

    function disconnect() {
      closedByUser = true;
      clearTimeout(startTimer);
      clearTimeout(reconnectTimer);
      startTimer = null;
      reconnectTimer = null;
      if (current) lost(current, 'io client disconnect');
    }

    // A page that wakes up does not wait for the next delay, and checks a connection that may be dead.
    function wake() {
      if (closedByUser || halted) return;
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
        connectNow();
        return;
      }
      const conn = current;
      if (!conn || !conn.connected || Date.now() - conn.lastIn <= STALE_MS) return;
      if (!transmit(conn, '["p"]')) return;
      clearTimeout(conn.timers.probe);
      conn.timers.probe = setTimeout(() => lost(conn, 'ping timeout'), PROBE_MS);
    }

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') wake();
    });
    window.addEventListener('online', wake);
    window.addEventListener('pagehide', () => {
      // Closed for good until the page is shown again from the cache.
      halted = true;
      clearTimeout(startTimer);
      clearTimeout(reconnectTimer);
      startTimer = null;
      reconnectTimer = null;
      if (current) lost(current, 'transport close');
    });
    window.addEventListener('pageshow', (ev) => {
      if (!ev.persisted) return;
      halted = false;
      connectNow();
    });

    // After the current script, so the handlers added right after io() see everything.
    startTimer = setTimeout(connectNow, 0);
    return socket;
  }

  window.io = io;
})();
