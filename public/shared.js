// Several players on one phone or tablet ("shared device").
//
// The device keeps a list of seats in localStorage. Every seat has its own sign-in token, so the
// server sees ordinary players. Seat "1" uses the normal token key, so a player who was already
// signed in keeps their seat.
//
//   /play               one seat: the normal player page; several seats: the table (table.js),
//                       one panel per seat, each with its own connection
//   /play?seat=<id>     the normal player page for one seat: joining and editing in full size
(function () {
  const SEATS_KEY = 'vl-seats';
  const ROT_KEY = 'vl-seat-rot';
  const DEVICE_KEY = 'vl-device';
  // Most seats a device keeps; the window decides how many it may add (maxSeats).
  const MAX_SEATS = 8;
  const params = new URLSearchParams(location.search);

  function read(key, fallback) {
    try { const v = JSON.parse(localStorage.getItem(key)); return v === null ? fallback : v; } catch { return fallback; }
  }
  function write(key, v) {
    try { localStorage.setItem(key, JSON.stringify(v)); } catch {}
  }
  // A large screen (shorter side 600 CSS px or more) fits eight panels, a phone four.
  const maxSeats = (w, h) => (Math.min(w, h) >= 600 ? MAX_SEATS : 4);
  function seats() {
    const s = read(SEATS_KEY, null);
    return Array.isArray(s) && s.length ? s.map(String).slice(0, MAX_SEATS) : ['1'];
  }
  const tokenKey = (seat) => (!seat || seat === '1' ? 'vl-token' : `vl-token-${seat}`);
  const newId = () => Math.random().toString(36).slice(2, 8);

  // A random id of this device, sent with every sign-in: the server counts the players per device with it.
  let device = null;
  function deviceId() {
    device = device || read(DEVICE_KEY, null);
    if (typeof device !== 'string') {
      device = newId() + newId() + newId();
      write(DEVICE_KEY, device);
    }
    return device;
  }

  // A seat page only for a seat this device knows.
  const seatParam = params.get('seat');
  const seat = seatParam && seats().includes(seatParam) ? seatParam : null;

  // Back to one seat: the remaining player moves to seat "1" (normal token key).
  function collapseIfSingle() {
    const s = seats();
    if (s.length !== 1) return false;
    if (s[0] !== '1') {
      try {
        const tok = localStorage.getItem(tokenKey(s[0]));
        if (tok) localStorage.setItem('vl-token', tok); else localStorage.removeItem('vl-token');
        localStorage.removeItem(tokenKey(s[0]));
      } catch {}
    }
    try { localStorage.removeItem(SEATS_KEY); localStorage.removeItem(ROT_KEY); } catch {}
    return true;
  }

  window.VLShared = {
    device: deviceId,
    maxSeats,
    seats,
    count: () => seats().length,
    // A phone starts with one player; up to four (a large screen eight) can be added on the device itself.
    canAdd: () => seats().length < maxSeats(innerWidth, innerHeight),
    // This page is the seat page of a device with several seats (null: normal page or table).
    seat,
    seatNo: seat ? seats().indexOf(seat) + 1 : 0,
    // true: /play shows the table instead of the normal player page
    table: !seat && seats().length > 1,
    tokenKey: tokenKey(seat || '1'),
    tokenFor: tokenKey,
    // Adds a seat; returns its id (null when the device is full).
    add() {
      const s = seats();
      if (s.length >= maxSeats(innerWidth, innerHeight)) return null;
      const id = newId();
      s.push(id);
      write(SEATS_KEY, s);
      return id;
    },
    // Takes over the logins of a whole table (Quickplay): one seat per token, all upright.
    setAll(tokens) {
      for (const id of seats()) try { localStorage.removeItem(tokenKey(id)); } catch {}
      write(SEATS_KEY, tokens.map((_, i) => String(i + 1)));
      write(ROT_KEY, {});
      try { tokens.forEach((tok, i) => localStorage.setItem(tokenKey(String(i + 1)), tok)); } catch {}
    },
    remove(id) {
      const s = seats().filter((x) => x !== id);
      if (!s.length) s.push('1');
      write(SEATS_KEY, s);
      try { localStorage.removeItem(tokenKey(id)); } catch {}
      const r = read(ROT_KEY, {});
      delete r[id];
      write(ROT_KEY, r);
      collapseIfSingle();
    },
    // Whether a panel is turned around: as the table places it (opposite), unless its player chose the other way with ⟲.
    rotated(id, opposite) {
      const own = read(ROT_KEY, {})[id];
      return own === 'turned' || own === 'upright' ? own === 'turned' : opposite;
    },
    flip(id, opposite) {
      const turned = !this.rotated(id, opposite);
      const r = read(ROT_KEY, {});
      if (turned === opposite) delete r[id]; else r[id] = turned ? 'turned' : 'upright';
      write(ROT_KEY, r);
    },
  };
})();
