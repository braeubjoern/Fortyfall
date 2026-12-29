// The avatars of the sets woodcut, collective and underwater, each in its own style (fantasy is painted by
// public/avatars.js). The creatures, things and faces come from VLAvatars.parts, this file only decides how they are
// drawn. Load it after avatars.js.
//
// The styles turn each shape into a polygon first. That makes real geometry possible: cuts that start at an
// edge and end inside the form, plates that end where the head ends. It also means that the SVG needs no
// gradients, filters, masks or ids, so any number of avatars can stand on one page.
// Nothing here is random: all irregular edges come from the avatar's id.
(() => {
  const AV = typeof VLAvatars !== 'undefined' ? VLAvatars : require('./avatars.js');

  // ---------- numbers and colours
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const n1 = (v) => String(Math.round(v * 10) / 10);
  const rng = (seed) => { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
  const lin = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  const gam = (v) => clamp(v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055, 0, 1);
  // #rrggbb to OKLab and back.
  const lab = (hex) => {
    const [r, g, b] = [1, 3, 5].map((i) => lin(parseInt(hex.slice(i, i + 2), 16) / 255));
    const l = Math.cbrt(0.4122 * r + 0.5363 * g + 0.0514 * b), m = Math.cbrt(0.2119 * r + 0.6807 * g + 0.1074 * b), s = Math.cbrt(0.0883 * r + 0.2817 * g + 0.63 * b);
    return [0.2105 * l + 0.7936 * m - 0.0041 * s, 1.978 * l - 2.4286 * m + 0.4506 * s, 0.0259 * l + 0.7828 * m - 0.8087 * s];
  };
  const hexOf = ([L, a, b]) => {
    const l = (L + 0.3963 * a + 0.2158 * b) ** 3, m = (L - 0.1056 * a - 0.0639 * b) ** 3, s = (L - 0.0895 * a - 1.2915 * b) ** 3;
    return '#' + [4.0767 * l - 3.3077 * m + 0.231 * s, -1.2684 * l + 2.6098 * m - 0.3413 * s, -0.0042 * l - 0.7034 * m + 1.7076 * s]
      .map((v) => Math.round(gam(v) * 255).toString(16).padStart(2, '0')).join('');
  };

  // ---------- shapes to polygons
  const ID = [1, 0, 0, 1, 0, 0];
  const mul = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
  const apply = (m, [x, y]) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
  const matrix = (text) => {
    let m = ID;
    for (const [, fn, args] of text.matchAll(/(\w+)\(([^)]*)\)/g)) {
      const v = args.trim().split(/[\s,]+/).map(Number);
      if (fn === 'translate') m = mul(m, [1, 0, 0, 1, v[0], v[1] || 0]);
      else if (fn === 'scale') m = mul(m, [v[0], 0, 0, v[1] ?? v[0], 0, 0]);
      else if (fn === 'rotate') {
        const r = (v[0] * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
        const [x, y] = [v[1] || 0, v[2] || 0];
        m = mul(m, [c, s, -s, c, x - c * x + s * y, y - s * x - c * y]);
      }
    }
    return m;
  };
  const dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
  const arc = (p, [rx, ry, turn, large, sweep, x, y]) => {
    const ph = (turn * Math.PI) / 180, c = Math.cos(ph), s = Math.sin(ph);
    const dx = (p[0] - x) / 2, dy = (p[1] - y) / 2;
    const u = c * dx + s * dy, v = -s * dx + c * dy;
    const grow = Math.max(1, Math.sqrt((u / rx) ** 2 + (v / ry) ** 2));
    rx *= grow; ry *= grow;
    const k = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, (rx * rx * ry * ry - rx * rx * v * v - ry * ry * u * u) / (rx * rx * v * v + ry * ry * u * u || 1)));
    const cu = (k * rx * v) / ry, cv = (-k * ry * u) / rx;
    const cx = c * cu - s * cv + (p[0] + x) / 2, cy = s * cu + c * cv + (p[1] + y) / 2;
    const a0 = Math.atan2((v - cv) / ry, (u - cu) / rx);
    let da = Math.atan2((-v - cv) / ry, (-u - cu) / rx) - a0;
    if (sweep && da < 0) da += 2 * Math.PI;
    if (!sweep && da > 0) da -= 2 * Math.PI;
    return (t) => { const a = a0 + da * t, X = rx * Math.cos(a), Y = ry * Math.sin(a); return [c * X - s * Y + cx, s * X + c * Y + cy]; };
  };
  const ARGS = { M: 2, L: 2, H: 1, V: 1, Q: 4, T: 2, C: 6, S: 4, A: 7, Z: 0 };
  // A path as lines: [{ pts, closed }]. cut(length) says into how many straight pieces a curve is cut.
  function lines(d, m, cut) {
    const out = [];
    let cur = null, p = [0, 0], start = [0, 0], ctrl = null;
    const curve = (f) => {
      const probe = [0, 1, 2, 3, 4, 5, 6].map((i) => apply(m, f(i / 6)));
      let len = 0;
      for (let i = 1; i < 7; i++) len += dist(probe[i], probe[i - 1]);
      const n = cut(len);
      for (let i = 1; i <= n; i++) cur.pts.push(apply(m, f(i / n)));
    };
    for (const [, c, rest] of d.matchAll(/([A-Za-z])([^A-Za-z]*)/g)) {
      const nums = (rest.match(/-?(?:\d+\.?\d*|\.\d+)/g) || []).map(Number);
      const up = c.toUpperCase(), rel = c !== up, k = ARGS[up];
      let i = 0, cmd = up;
      do {
        const v = nums.slice(i, i + k);
        i += k;
        if (cmd === 'Z') { if (cur) cur.closed = true; p = start; ctrl = null; cur = null; continue; }
        const abs = cmd === 'A' ? [...v.slice(0, 5), v[5] + (rel ? p[0] : 0), v[6] + (rel ? p[1] : 0)]
          : cmd === 'H' ? [v[0] + (rel ? p[0] : 0), p[1]] : cmd === 'V' ? [p[0], v[0] + (rel ? p[1] : 0)]
            : v.map((n, j) => n + (rel ? p[j % 2] : 0));
        const from = p, to = abs.slice(-2);
        if (cmd === 'M') { cur = { pts: [apply(m, to)], closed: false }; out.push(cur); start = to; ctrl = null; cmd = 'L'; p = to; continue; }
        if (!cur) { cur = { pts: [apply(m, p)], closed: false }; out.push(cur); }
        if (cmd === 'Q' || cmd === 'T') {
          const q = cmd === 'Q' ? abs.slice(0, 2) : ctrl ? [2 * from[0] - ctrl[0], 2 * from[1] - ctrl[1]] : from;
          ctrl = q;
          curve((t) => [0, 1].map((a) => (1 - t) ** 2 * from[a] + 2 * t * (1 - t) * q[a] + t * t * to[a]));
        } else if (cmd === 'C' || cmd === 'S') {
          const [q, r] = cmd === 'C' ? [abs.slice(0, 2), abs.slice(2, 4)] : [ctrl ? [2 * from[0] - ctrl[0], 2 * from[1] - ctrl[1]] : from, abs.slice(0, 2)];
          ctrl = r;
          curve((t) => [0, 1].map((a) => (1 - t) ** 3 * from[a] + 3 * t * (1 - t) ** 2 * q[a] + 3 * t * t * (1 - t) * r[a] + t ** 3 * to[a]));
        } else if (cmd === 'A') { ctrl = null; curve(arc(from, abs)); } else { ctrl = null; cur.pts.push(apply(m, to)); }
        p = to;
      } while (k && i < nums.length);
    }
    return out.filter((s) => s.pts.length > 1);
  }
  const area = (pts) => { let a = 0; for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; a += p[0] * q[1] - q[0] * p[1]; } return a / 2; };
  // These run for every mark, so they are written for speed: plain loops, the box of a polygon is kept.
  const boxes = new WeakMap();
  const boxOf = (pts) => {
    let b = boxes.get(pts);
    if (b) return b;
    b = [1e9, 1e9, -1e9, -1e9];
    for (let i = 0; i < pts.length; i++) {
      const x = pts[i][0], y = pts[i][1];
      if (x < b[0]) b[0] = x;
      if (y < b[1]) b[1] = y;
      if (x > b[2]) b[2] = x;
      if (y > b[3]) b[3] = y;
    }
    boxes.set(pts, b);
    return b;
  };
  const inside = (pts, p) => {
    const x = p[0], y = p[1], b = boxOf(pts);
    if (x < b[0] || y < b[1] || x > b[2] || y > b[3]) return false;
    let on = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const p1 = pts[i], p2 = pts[j];
      if ((p1[1] > y) !== (p2[1] > y) && x < ((p2[0] - p1[0]) * (y - p1[1])) / (p2[1] - p1[1]) + p1[0]) on = !on;
    }
    return on;
  };
  // Closed polygons turn the same way everywhere, so that "outwards" is known.
  const tidy = (pts) => {
    const out = pts.filter((p, i) => dist(p, pts[(i + 1) % pts.length]) > 0.15);
    return area(out) < 0 ? out.reverse() : out;
  };
  // Points at even steps along a line or polygon: [x, y, the outward direction].
  function walk(pts, closed, step, r) {
    const out = [];
    let rest = step * 0.5;
    for (let i = 0; i < pts.length - (closed ? 0 : 1); i++) {
      const p = pts[i], q = pts[(i + 1) % pts.length], l = dist(p, q);
      const ux = (q[0] - p[0]) / (l || 1), uy = (q[1] - p[1]) / (l || 1);
      while (rest < l) { out.push([p[0] + ux * rest, p[1] + uy * rest, uy, -ux]); rest += step * (r ? 0.75 + r() * 0.5 : 1); }
      rest -= l;
    }
    return out;
  }
  // The outward direction in every corner.
  const normals = (pts, closed = true) => pts.map((p, i) => {
    const a = closed ? pts[(i + pts.length - 1) % pts.length] : pts[Math.max(0, i - 1)], b = closed ? pts[(i + 1) % pts.length] : pts[Math.min(pts.length - 1, i + 1)];
    const la = dist(a, p) || 1, lb = dist(p, b) || 1;
    let x = (p[1] - a[1]) / la + (b[1] - p[1]) / lb, y = -(p[0] - a[0]) / la - (b[0] - p[0]) / lb;
    const l = Math.hypot(x, y);
    if (l < 0.35) return [(p[1] - a[1]) / la, -(p[0] - a[0]) / la, 1];
    x /= l; y /= l;
    return [x, y, clamp(2 / l, 1, 1.7)]; // the corner reaches further, up to a limit
  });
  const move = (pts, w) => normals(pts).map(([x, y, k], i) => { const d = w(x, y, i) * k; return [pts[i][0] + x * d, pts[i][1] + y * d]; });
  // How far it is from an edge point through the form to the other side.
  const depth = (pts, [x, y, nx, ny]) => {
    let best = 1e9;
    for (let i = 0; i < pts.length; i++) {
      const [ax, ay] = pts[i], [bx, by] = pts[(i + 1) % pts.length];
      const ex = bx - ax, ey = by - ay, det = nx * ey - ny * ex;
      if (Math.abs(det) < 1e-9) continue;
      const t = -((ax - x) * ey - (ay - y) * ex) / det, u = ((ax - x) * ny - (ay - y) * nx) / det;
      if (t > 0.3 && u >= 0 && u <= 1) best = Math.min(best, t);
    }
    return best;
  };
  // The part of a polygon inside a convex one.
  function clip(pts, by) {
    let out = pts;
    const c = tidy(by);
    for (let i = 0; i < c.length && out.length; i++) {
      const a = c[i], b = c[(i + 1) % c.length];
      const side = (p) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
      const next = [];
      for (let j = 0; j < out.length; j++) {
        const p = out[j], q = out[(j + 1) % out.length], sp = side(p), sq = side(q);
        if (sp >= 0) next.push(p);
        if ((sp >= 0) !== (sq >= 0)) { const t = sp / (sp - sq); next.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); }
      }
      out = next;
    }
    return out;
  }
  const ring = (cx, cy, rx, ry = rx, n = 12, turn = 0) => Array.from({ length: n }, (_, i) => { const a = (2 * Math.PI * i) / n + turn; return [cx + rx * Math.cos(a), cy + ry * Math.sin(a)]; });
  const D = (pts, closed = true) => { let s = ''; for (let i = 0; i < pts.length; i++) s += `${i ? 'L' : 'M'}${n1(pts[i][0])} ${n1(pts[i][1])}`; return closed ? `${s}Z` : s; };
  const path = (d, fill, more = '') => (d ? `<path d="${d}" fill="${fill}"${more}/>` : '');

  // The mark of a bite: every edge point in one of the two round holes moves towards the middle, out of the hole.
  const BITES = [[0.02, 0.34, 0.2], [0.12, 0.14, 0.13]];
  function bite(list) {
    const b = boxOf(list.filter((f) => !f.role.startsWith('thick') && f.closed).flatMap((f) => f.pts).concat(list.flatMap((f) => (f.closed ? [] : f.pts))));
    const w = b[2] - b[0] || 1, h = b[3] - b[1] || 1;
    const hit = ([x, y]) => BITES.some(([cx, cy, r]) => Math.hypot((x - b[0]) / w - cx, (y - b[1]) / h - cy) < r);
    return list.flatMap((f) => {
      const dense = [];
      f.pts.forEach((p, i) => {
        const q = f.pts[(i + 1) % f.pts.length], n = f.closed || i < f.pts.length - 1 ? Math.max(1, Math.round(dist(p, q) / 1.6)) : 1;
        for (let k = 0; k < n; k++) dense.push([p[0] + ((q[0] - p[0]) * k) / n, p[1] + ((q[1] - p[1]) * k) / n]);
      });
      if (!dense.some(hit)) return [f];
      if (!f.closed) { const pts = dense.filter((p) => !hit(p)); return pts.length > 1 ? [{ ...f, pts }] : []; }
      const mid = [b[0] + w * 0.6, b[1] + h * 0.6];
      const pts = dense.map((p) => { let q = p; for (let k = 0; k < 40 && hit(q); k++) q = [p[0] + ((mid[0] - p[0]) * k) / 40, p[1] + ((mid[1] - p[1]) * k) / 40]; return q; });
      return Math.abs(area(pts)) > 1.5 ? [{ ...f, pts }] : [];
    });
  }

  // All shapes of an avatar as polygons: { pts, closed, role, pal, part, size }.
  function flat(parts, cut, round) {
    const out = [];
    const one = ([tag, at, role], m, base) => {
      const { part } = base;
      if (tag === 'g') {
        const inner = mul(m, matrix(at.transform || ''));
        const list = role.flatMap((s) => one(s, inner, base));
        return at.mask ? bite(list) : list;
      }
      const open = /^(line|smile|brow|fx|pale|thick)/.test(role);
      let subs;
      if (tag === 'path') subs = lines(at.d, m, (len) => Math.max(open ? 3 : 1, cut(len, part)));
      else {
        const rx = Number(at.r ?? at.rx), ry = Number(at.r ?? at.ry), k = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));
        subs = [{ closed: true, pts: ring(Number(at.cx), Number(at.cy), rx, ry, round(2 * Math.PI * Math.sqrt((rx * rx + ry * ry) / 2) * k, part), 0.3).map((p) => apply(m, p)) }];
      }
      return subs.map((s) => ({ ...base, role, closed: !open || s.closed, open, pts: open ? s.pts : tidy(s.pts) })).filter((s) => s.pts.length > 1);
    };
    for (const { shape, pal, part } of parts.shapes) out.push(...one(shape, ID, { pal, part }));
    for (const f of out) f.size = f.open ? 0 : Math.abs(area(f.pts));
    return out;
  }
  // The eyes. Slit eyes are too narrow to count as eyes in the painted style: there the white of the eye is taken.
  function eyesOf(parts, list) {
    if (parts.eyes.length) return parts.eyes;
    return list.filter((f) => f.part === 'animal' && f.role === 'white' && f.size > 20).map((f) => { const b = boxOf(f.pts); return { cx: (b[0] + b[2]) / 2, cy: (b[1] + b[3]) / 2, rx: (b[2] - b[0]) / 2, ry: (b[3] - b[1]) / 2 }; });
  }
  // The polygon that is the animal's head: the one round the eyes whose size is closest to the head's.
  function headOf(parts, list) {
    const [hx, hy, rx, ry] = parts.head;
    const want = Math.PI * rx * ry;
    let best = null, bestOff = 1.1;
    for (const f of list) {
      if (f.part !== 'animal' || f.open || !/^(main|light|dark|accent|x\d)$/.test(f.role) || !inside(f.pts, [hx, hy])) continue;
      const off = Math.abs(Math.log(f.size / want));
      if (off < bestOff) { best = f; bestOff = off; }
    }
    return best;
  }

  // The side of the head that is free (-1 left, 1 right): away from a beak or trunk that points to one side,
  // else the side the thing covers less, else by the id.
  function freeSide(parts, list) {
    const [hx, hy, hrx, hry] = parts.head;
    if (parts.mouth[0] < hx - 5) return 1;
    if (parts.mouth[0] > hx + 4) return -1;
    const covered = (sd) => {
      let n = 0;
      for (let y = hy - hry * 0.6; y < 92; y += 5) for (let x = 0.6; x < 1.5; x += 0.2) { const p = [hx + sd * hrx * x, y]; if (list.some((f) => f.part === 'over' && f.size > 20 && inside(f.pts, p))) n++; }
      return n;
    };
    const less = covered(1) - covered(-1);
    return Math.abs(less) > 2 ? (less > 0 ? -1 : 1) : (parts.seed >>> 5) & 1 ? 1 : -1;
  }

  // ---------- woodcut
  // Like the logo: a few flat inks on night blue. The dark between the shapes is the block itself, so there is
  // no drawn outline but a gap of uneven width. Light comes from the upper left; on the other side cuts run
  // from the edge into the form, wide at the edge and pointed at the end. Dark forms get pale cuts on the lit side.
  const NIGHT = '#0d1019', RAY = '#1d2740', RAGE = '#64191c', BLOOD = '#b92d22', BONE = '#e6d6b0', GOLD = '#cf9a3c', PALE = '#94897a';
  const INKS = [BONE, '#dcb868', GOLD, '#d0702c', '#b05f2c', BLOOD, '#e0a78f', '#c9705c', '#7d2f38', '#80552f', '#4b3020', '#8f9a4a', '#4a6b41', '#5f7f8a', '#a3b0a8', '#3b5f8f', '#6f5682', '#94897a', '#565a63', '#30333f']
    .map((hex) => ({ hex, v: lab(hex) }));
  const FIXED = { paper: BONE, tea: '#b7692f', toast: '#dcb868', carve: '#dcb868', leaf: '#b7692f', dirt: '#80552f', gold: GOLD, white: BONE, blush: BLOOD, lamp: GOLD };
  const LIGHT = [0.57, 0.82]; // away from the light: down and to the right
  // The ink for each colour of a palette. Two colours that touch each other must not get the same ink.
  const inkCache = new WeakMap();
  function inksFor(pal, hint) {
    if (inkCache.has(pal)) return inkCache.get(pal);
    const out = {}, used = [];
    for (const role of ['main', 'dark', 'light', 'accent', 'x1', 'x2', 'x3']) {
      if (!pal[role]) continue;
      const v = lab(pal[role]);
      const main = used.length && role !== 'main' && pal[role] !== pal.main ? used[0].k : null;
      const near = INKS.map((k) => ({ k, d: Math.hypot((k.v[0] - v[0] * 0.93) * 1.1, (k.v[1] - v[1]) * 2.6, (k.v[2] - v[2]) * 2.2)
        + (v[0] < 0.8 && Math.hypot(v[1], v[2]) < 0.035 ? Math.hypot(k.v[1], k.v[2]) * 1.6 : 0) + (main ? Math.max(0, 0.13 - Math.hypot(k.v[0] - main.v[0], k.v[1] - main.v[1], k.v[2] - main.v[2])) * 1.5 : 0) })).sort((p, q) => p.d - q.d);
      const twin = used.find((u) => pal[u.role] === pal[role]);
      const exact = INKS.find((k) => k.hex === pal[role]); // a colour that is an ink stays as it is
      const pick = exact || (twin ? twin.k : (near.find(({ k }) => !used.some((u) => u.k === k)) || near[0]).k);
      out[role] = pick.hex;
      used.push({ role, k: pick });
    }
    Object.assign(out, hint);
    inkCache.set(pal, out);
    return out;
  }
  const bright = {};
  const isDark = (hex) => (bright[hex] ??= lab(hex)[0]) < 0.46;

  // A line as if made with a knife: thin at the ends, thickest in the middle, never quite even.
  function stroke(pts, w, r, ends = 0.25) {
    const all = pts.length === 2 && dist(pts[0], pts[1]) > 4 ? [pts[0], [(pts[0][0] + pts[1][0]) / 2, (pts[0][1] + pts[1][1]) / 2], pts[1]] : pts;
    const nn = normals(all, false), last = all.length - 1;
    const half = all.map((_, i) => (w / 2) * (last < 2 ? 1 : ends + (1 - ends) * Math.sin((Math.PI * (i + 0.35)) / (last + 0.7))) * (0.75 + r() * 0.5));
    return D([...all.map((p, i) => [p[0] + nn[i][0] * half[i], p[1] + nn[i][1] * half[i]]), ...all.map((p, i) => [p[0] - nn[i][0] * half[i], p[1] - nn[i][1] * half[i]]).reverse()]);
  }
  // One cut: from x/y (a little outside) along dx/dy, wide at the start, pointed at the end.
  const cutMark = (x, y, dx, dy, len, w, bend) => {
    const px = -dy * w * 0.5, py = dx * w * 0.5, ex = x + dx * len, ey = y + dy * len, mx = x + dx * len * 0.5 - dy * bend, my = y + dy * len * 0.5 + dx * bend;
    return `M${n1(x + px)} ${n1(y + py)}Q${n1(mx + px * 0.7)} ${n1(my + py * 0.7)} ${n1(ex)} ${n1(ey)}Q${n1(mx - px * 0.7)} ${n1(my - py * 0.7)} ${n1(x - px)} ${n1(y - py)}Z`;
  };
  // A mark inside the form, pointed at both ends.
  const gouge = (x, y, dx, dy, len, w, bend) => `M${n1(x)} ${n1(y)}Q${n1(x + dx * len * 0.5 - dy * (bend + w))} ${n1(y + dy * len * 0.5 + dx * (bend + w))} ${n1(x + dx * len)} ${n1(y + dy * len)}Q${n1(x + dx * len * 0.5 - dy * (bend - w))} ${n1(y + dy * len * 0.5 + dx * (bend - w))} ${n1(x)} ${n1(y)}Z`;

  // The row of cuts along the side away from the light (or, for dark forms, along the lit side).
  function edgeCuts(pts, size, r, lit) {
    const big = clamp(Math.sqrt(size) / 34, 0.32, 1.15);
    let d = '', i = 0;
    for (const e of walk(pts, true, 3.5 * big + 0.55, r)) {
      const away = (e[2] * LIGHT[0] + e[3] * LIGHT[1]) * (lit ? -1 : 1);
      if (away < 0.12) continue;
      const len = Math.min((3.2 + 6 * away) * big * (i++ % 2 ? 0.62 : 1) * (0.8 + r() * 0.4), depth(pts, e) * 0.46);
      if (len < 0.8) continue;
      const lean = 0.38, dx = -e[2] + e[3] * lean, dy = -e[3] - e[2] * lean, l = Math.hypot(dx, dy);
      d += cutMark(e[0] + e[2] * 0.5, e[1] + e[3] * 0.5, dx / l, dy / l, len + 0.5, (1.1 + 0.9 * away) * big * (0.8 + r() * 0.4) + 0.25, len * 0.08);
    }
    return d;
  }
  // Marks of the coat, scattered over a large form in rows and denser away from the light.
  function coatMarks(f, coat, r, eyes, lit, base = 0.45) {
    const [x0, y0, x1, y1] = boxOf(f.pts), cx = (x0 + x1) / 2, w = x1 - x0, h = y1 - y0;
    const dx0 = { fur: 6.2, feather: 6.4, scale: 5.2, shell: 9, skin: 11 }[coat], dy0 = { fur: 5.6, feather: 5.2, scale: 4.4, shell: 6, skin: 10 }[coat];
    let d = '', row = 0;
    for (let y = y0 + 3; y < Math.min(y1, 100); y += dy0, row++) {
      for (let x = x0 + 2 + (row % 2 ? dx0 / 2 : 0); x < x1; x += dx0) {
        const p = [x + (r() - 0.5) * dx0 * 0.35, y + (r() - 0.5) * dy0 * 0.35], chance = r(), k = 0.75 + r() * 0.5;
        const shade = (((p[0] - cx) / w) * LIGHT[0] + ((p[1] - (y0 + y1) / 2) / h) * LIGHT[1]) * (lit ? -1 : 1); // -0.7 … 0.7
        if (chance > base + shade * 1.5) continue;
        if (eyes.some((e) => Math.hypot((p[0] - e.cx) / (e.rx + 3.4), (p[1] - e.cy) / (e.ry + 3.8)) < 1)) continue;
        if (!inside(f.pts, p) || !inside(f.pts, [p[0] + 1.6, p[1] + 2.2]) || !inside(f.pts, [p[0] - 1.8, p[1]])) continue;
        // hair and feathers run down and away from the crown
        let fx = (p[0] - cx) / w, fy = 0.35 + (p[1] - y0) / h;
        const l = Math.hypot(fx, fy); fx /= l; fy /= l;
        if (coat === 'fur') d += gouge(p[0], p[1], fx, fy, 3.4 * k, 0.55, 0.5 * Math.sign(fx || 1));
        else if (coat === 'feather') d += `M${n1(p[0] - 2.2 * k)} ${n1(p[1])}Q${n1(p[0])} ${n1(p[1] + 4.4 * k)} ${n1(p[0] + 2.3 * k)} ${n1(p[1] - 0.2)}Q${n1(p[0] + 0.1)} ${n1(p[1] + 2.4 * k)} ${n1(p[0] - 2.2 * k)} ${n1(p[1])}Z`;
        else if (coat === 'scale') d += `M${n1(p[0] - 1.7 * k)} ${n1(p[1])}L${n1(p[0])} ${n1(p[1] + 2.1 * k)}L${n1(p[0] + 1.7 * k)} ${n1(p[1] - 0.2)}L${n1(p[0])} ${n1(p[1] + 0.9 * k)}Z`;
        else if (coat === 'shell') d += gouge(p[0] - 3 * k, p[1], 1, -fx * 0.5, 6 * k, 0.5, -1.2);
        else d += gouge(p[0] - 1.5, p[1], fy, -fx, 4 * k, 0.6, -0.9);
      }
    }
    return d;
  }
  // A furry edge: tufts stand out on the lower sides.
  function tufts(pts, r) {
    const out = [];
    pts.forEach((p, i) => {
      out.push(p);
      const q = pts[(i + 1) % pts.length], l = dist(p, q);
      const nx = (q[1] - p[1]) / l, ny = -(q[0] - p[0]) / l;
      if (l < 3 || l > 14 || ny < -0.75 || r() < 0.25) return;
      const n = l > 7 ? 2 : 1;
      for (let k = 0; k < n; k++) {
        const t = (k + 0.35 + r() * 0.2) / n, w = 0.32 / n, len = 1 + r() * 1.3;
        const at = (u) => [p[0] + (q[0] - p[0]) * u, p[1] + (q[1] - p[1]) * u];
        const a = at(t - w), b = at(t + w * 0.6), c = at(t);
        out.push(a, [c[0] + nx * len, c[1] + ny * len + 1.1], b);
      }
    });
    return out;
  }
  // Rough rays from the edge towards the head, never the same for two avatars.
  function rays(seed, cx, cy, fill, n = 21) {
    const r = rng(seed ^ 0x51ab);
    const turn = r() * 6.28;
    let d = '';
    for (let i = 0; i < n; i++) {
      const a = (2 * Math.PI * (i + (r() - 0.5) * 0.7)) / n + turn, from = 27 + r() * 17, half = 0.035 + r() * 0.045;
      const p = (dd, t) => [cx + Math.cos(a + t) * dd, cy + Math.sin(a + t) * dd];
      d += D([p(from, 0), p(from + 17, -half * 0.6), p(92, -half), p(92, half), p(from + 21, half * 0.5)]);
    }
    return path(d, fill);
  }

  function woodcut(id, isHurt) {
    const parts = AV.parts(id, isHurt);
    if (!parts) return null;
    const r0 = rng(parts.seed);
    // things are hewn in long straight cuts, animals are rounder
    const own = (part) => part === 'animal' || part === 'paws' || part === 'face';
    const hewn = (len, part) => clamp(Math.round(len / (own(part) ? 4.6 : 7.5)), 1, 12);
    const list = flat(parts, hewn, (len, part) => clamp(Math.round(len / (own(part) ? 5 : 7)), 7, 25));
    const head = headOf(parts, list);
    const { coat } = parts;
    const eyes = eyesOf(parts, list);
    const [hx, hy, hrx, hry] = parts.head;
    let s = '';
    // the colour of the topmost form under a point, null for the night
    const below = (p, i) => { for (let k = i - 1; k >= 0; k--) if (list[k].fill && inside(list[k].pts, p)) return list[k].fill; return null; };
    const lay = (f, i) => {
      const r = rng(parts.seed + i * 977 + 13);
      const ink = inksFor(f.pal, own(f.part) && parts.inks), role = f.role;
      const colour = (k) => FIXED[k] || ink[k] || ink.main;
      if (f.open) {
        if (role.startsWith('thick')) {
          const p = f.pts.map(([x, y]) => [x + (r() - 0.5) * 0.4, y + (r() - 0.5) * 0.4]);
          const line = D(p, false);
          s += `<path d="${line}" fill="none" stroke="${NIGHT}" stroke-width="5"/><path d="${stroke(p, 3.1, r, 0.7)}" fill="${colour(role.slice(6))}"/>`;
          return;
        }
        const w = { line: 1.7, smile: 1.9, brow: 2.3, fx: 1.5, pale: 1.4 }[role];
        if (role === 'fx' || role === 'pale') { s += path(stroke(f.pts, w, r), role === 'fx' ? GOLD : '#a3b0a8'); return; }
        // a line is a cut on a form, but a pale line on a dark form or on the night
        const on = f.pts.slice(1).map((p, k) => { const b = below([(p[0] + f.pts[k][0]) / 2, (p[1] + f.pts[k][1]) / 2], i); return b === null ? '#b7a57f' : isDark(b) ? PALE : NIGHT; });
        for (let k = 0, from = 0; k < on.length; k++) {
          if (on[k + 1] === on[k]) continue;
          s += path(stroke(f.pts.slice(from, k + 2), w, r, role === 'brow' || on[k] !== NIGHT ? 0.6 : 0.25), on[k]);
          from = k + 1;
        }
        return;
      }
      if (role === 'eye' || role === 'nose') {
        const [x0, y0, x1, y1] = boxOf(f.pts), k = (x1 - x0) / 2, b = below([x0 + k, (y0 + y1) / 2], i);
        // on a dark form the eye is the bright part
        if ((b === null || isDark(b)) && k > 1.2) { s += path(D(f.pts), role === 'eye' ? BONE : PALE) + (role === 'eye' ? path(D(ring(x0 + k * 0.95, (y0 + y1) / 2 + 0.3, k * 0.48, (y1 - y0) * 0.27, 7)), NIGHT) : ''); return; }
        s += path(D(f.pts), NIGHT);
        if (role === 'eye' && k > 1.9) s += path(D([[x0 + k * 1.1, y0 + k * 0.35], [x0 + k * 1.75, y0 + k * 0.6], [x0 + k * 1.3, y0 + k * 1.05]]), BONE);
        else if (role === 'nose' && y1 - y0 > 3.4) s += path(D([[x0 + k * 0.4, y0 + k * 0.42], [x0 + k * 1.1, y0 + k * 0.3], [x0 + k * 0.6, y0 + k * 0.75]]), BONE);
        return;
      }
      if (role === 'blush') {
        const [x0, y0, x1, y1] = boxOf(f.pts), w = (x1 - x0) / 3;
        let d = '';
        for (let k = 0; k < 3; k++) d += gouge(x0 + w * (k + 0.75), y0 - 0.4, -0.45, 0.89, y1 - y0 + 0.6, 0.5, 0);
        s += path(d, isDark(ink.main) ? '#c9705c' : BLOOD);
        return;
      }
      if (role === 'dust') { s += path(D(f.pts), '#565a63'); return; }
      if (role === 'bubble' || role === 'lens') {
        const line = D(f.pts);
        s += `<path d="${line}" fill="none" stroke="${NIGHT}" stroke-width="2.6"/><path d="${line}" fill="none" stroke="${role === 'lens' ? GOLD : '#a3b0a8'}" stroke-width="1.1"/>`;
        return;
      }
      if (role === 'glow') {
        const [x0, y0, x1, y1] = boxOf(f.pts), cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, R = (x1 - x0) / 2;
        let d = '';
        for (let k = 0; k < 11; k++) { const a = (k + r() * 0.5) * 0.571, c = Math.cos(a), sn = Math.sin(a); d += gouge(cx + c * R * 0.95, cy + sn * R * 0.95, c, sn, R * (0.3 + r() * 0.35), 0.55, 0); }
        s += path(d, colour('light'));
        return;
      }
      if (role.startsWith('lid:')) {
        const [x0, , x1, y1] = boxOf(f.pts), fill = colour(role.slice(4));
        s += path(D(move(f.pts, () => 0.5)), fill) + (x1 - x0 > 7 ? path(gouge(x0 + 1.4, y1 - 1.8, 1, 0, x1 - x0 - 2.8, 0.4, -0.8), NIGHT) : '');
        return;
      }
      if (role === 'hole') { s += path(D(f.pts), NIGHT); return; }
      const fill = (f.fill = colour(role)), dark = isDark(fill), size = f.size, skin = f.part === 'animal';
      const small = clamp(Math.sqrt(size) / 26, 0.18, 1);
      let pts = f.pts.map(([x, y]) => [x + (r() - 0.5) * 1.3 * small, y + (r() - 0.5) * 1.3 * small]);
      if (skin && coat === 'fur' && size > 300 && role === 'main') pts = tufts(pts, r);
      // the gap round the form: narrow towards the light, wide away from it
      const gap = move(pts, (nx, ny) => 0.75 + 0.75 * small + clamp(nx * LIGHT[0] + ny * LIGHT[1], 0, 1) * 0.7 + r() * 0.45);
      s += path(D(gap), NIGHT) + path(D(pts), fill);
      if (dark && size > 100) s += path(strip(pts, [-0.57, -0.82], 1.1, 0.05), PALE); // a dark form needs a light edge against the night
      if (size < 26) return;
      let marks = edgeCuts(pts, size, r, dark);
      if (skin && size > 330) marks += coatMarks({ pts }, coat, r, f === head ? eyes : [], dark);
      s += path(marks, dark ? (fill === '#4b3020' ? '#b7692f' : PALE) : NIGHT);
    };
    const firstOver = list.findIndex((f) => f.part === 'over' || f.part === 'paws');
    const split = firstOver < 0 ? list.length : firstOver;
    if (!isHurt) list.forEach(lay);
    if (!isHurt) return path('M0 0H100V100H0Z', NIGHT) + rays(parts.seed, hx, hy, RAY) + s;

    // Battered: the rays turn to dark blood, three gashes run over the head, blood runs down in drops like the
    // logo's 0, a rag is tied round the brow, and the figure leans as if it had just been hit.
    list.slice(0, split).forEach(lay);
    const r = r0, top = eyes.length ? Math.min(...eyes.map((e) => e.cy - e.ry)) : hy - hry * 0.2;
    const face = head ? head.pts : ring(hx, hy, hrx, hry);
    let h = '';
    const side = -freeSide(parts, list); // the gashes are on the free side, the knot on the other
    const y1 = Math.max(hy - hry + 1, top - 9), y2 = top - 1.6;
    if (y2 - y1 > 4) {
      const rag = clip(face, [[hx - 60, y1 + 2.4 * side], [hx + 60, y1 - 2.4 * side], [hx + 60, y2 - 1.6 * side], [hx - 60, y2 + 1.6 * side]]);
      if (rag.length > 2) {
        const b = boxOf(rag), kx = side > 0 ? b[2] - 0.5 : b[0] + 0.5, ky = (y1 + y2) / 2 - 1.6;
        const tail = [D([[kx, ky], [kx + side * 7, ky - 5.5], [kx + side * 11, ky - 1.5], [kx + side * 5, ky + 0.8]]), D([[kx, ky], [kx + side * 6, ky + 2.4], [kx + side * 7.5, ky + 9], [kx + side * 2.6, ky + 5]])].join('');
        h += `<path d="${tail}" fill="${BONE}" stroke="${NIGHT}" stroke-width="1.3"/>` + path(D(move(rag, () => 1.5)), NIGHT) + path(D(move(rag, () => 0.5)), BONE);
        let folds = '';
        for (let k = 0; k < 4; k++) folds += gouge(b[0] + ((b[2] - b[0]) * (k + 0.7)) / 4.4, y1 + 0.6, -0.3 * side, 0.95, (y2 - y1) * 0.8, 0.45, 0.4);
        h += path(folds, NIGHT);
      }
    }
    // the gashes, from the side of the rag's knot down over the cheek
    const gx = hx - side * hrx * 0.42, gy = Math.max(top - 3, hy - hry * 0.5), len = Math.min(hry * 1.25, 24);
    let wide = '', red = '', core = ''; // on a red head the wounds have a pale edge
    for (let k = -1; k <= 1; k++) {
      const x = gx + k * 4.6, y = gy + Math.abs(k) * 2.4 + k * side * 1.2, l = len * (k ? 0.74 : 1);
      wide += gouge(x + side * 0.4, y - 1.4, -0.3 * side, 0.954, l + 2.8, 2.3, 0.5 * side);
      red += gouge(x, y, -0.3 * side, 0.954, l, 1.25, 0.5 * side);
      core += gouge(x - 0.18 * side, y + 1.2, -0.3 * side, 0.954, l - 2.2, 0.7, 0.5 * side);
      if (k !== side) { // a drop runs from the lower end
        const ex = x - 0.3 * side * l, ey = y + 0.954 * l - 2, dl = 6 + r() * 6;
        const drop = (g) => `M${n1(ex - 0.6 - g)} ${n1(ey)}L${n1(ex - 0.8 - g)} ${n1(ey + dl * 0.6)}Q${n1(ex - 2.5 - g)} ${n1(ey + dl)} ${n1(ex)} ${n1(ey + dl + 1.4 + g)}Q${n1(ex + 2.5 + g)} ${n1(ey + dl)} ${n1(ex + 0.8 + g)} ${n1(ey + dl * 0.6)}L${n1(ex + 0.6 + g)} ${n1(ey)}Z`;
        wide += drop(0.9);
        red += drop(0);
        core += drop(-0.45);
      }
    }
    s += h + path(wide, NIGHT) + (head && head.fill === BLOOD ? path(red, BONE) + path(core, '#5a1620') : path(red, BLOOD));
    list.slice(split).forEach((f, i) => lay(f, i + split));
    return path('M0 0H100V100H0Z', NIGHT) + rays(parts.seed, hx, hy, RAGE, 27) + `<g transform="rotate(${-6 * side} 44 96)">${s}</g>`;
  }
  AV.styles.woodcut = woodcut;

  // ---------- collective
  // Living things taken over by a machine: cold pale skin, hard graphite plates and an eyepiece on one side of
  // the head, tubes from there into the shoulder, a green light from behind on every edge. A grid behind.
  // Smooth outlines and flat planes of light and shade, no gradients.
  const VOID = '#050908', NEON = '#46f02a', ALARM = '#ff4b3a', PLATE = '#3a4643', PLATE2 = '#55645f', PLATE3 = '#1b2321', STEELY = '#8fa39c';
  const coldCache = new WeakMap();
  // skin: drained of colour and pulled towards a cold green. things: darker, more like metal, a rest of their hue.
  function coldFor(pal, skin) {
    let both = coldCache.get(pal);
    if (!both) coldCache.set(pal, (both = {}));
    const key = skin ? 'skin' : 'thing';
    if (both[key]) return both[key];
    const out = {};
    for (const [role, hex] of Object.entries({ ...PLAIN_THINGS, ...pal })) {
      const [L, a, b] = lab(hex);
      const v = skin ? [0.27 + L * 0.5 + 0.09 * Math.max(0, 1 - L / 0.5), a * 0.66 - 0.014, b * 0.62 - 0.004] : [0.2 + L * 0.46, a * 0.5 - 0.01, b * 0.46 - 0.004];
      out[role] = [hexOf(v), hexOf([v[0] * 0.66, v[1] * 0.9 - 0.004, v[2] * 0.8 - 0.008]), hexOf([Math.min(0.93, v[0] * 1.16 + 0.03), v[1] * 0.7 - 0.012, v[2] * 0.7])];
    }
    return (both[key] = out);
  }
  const PLAIN_THINGS = { paper: '#efe4cc', tea: '#b8743a', toast: '#e0a868', carve: '#ffd36a', leaf: '#d9782e', dirt: '#5a3a22', gold: '#e7c06a', white: '#f1f5f3' };

  // The strip along the edges that face dir, w wide at most: shade on one side, light on the other.
  function strip(pts, dir, w, from = 0.1) {
    const nn = normals(pts), n = pts.length;
    const k = nn.map(([x, y]) => clamp((x * dir[0] + y * dir[1] - from) / (1 - from), 0, 1));
    let start = -1;
    for (let i = 0; i < n; i++) if (k[i] > 0 && k[(i + n - 1) % n] === 0) { start = i; break; }
    if (start < 0) return '';
    let d = '';
    for (let i = 0; i < n;) {
      const at = (start + i) % n;
      if (!k[at]) { i++; continue; }
      const run = [(at + n - 1) % n];
      while (i < n && k[(start + i) % n]) { run.push((start + i) % n); i++; }
      run.push((start + i) % n);
      const inner = run.map((j) => { const m = w * Math.sqrt(k[j]); return [pts[j][0] - nn[j][0] * m, pts[j][1] - nn[j][1] * m]; });
      d += D([...run.map((j) => pts[j]), ...inner.reverse()]);
    }
    return d;
  }
  const dot = (x, y, r, fill, more = '') => `<circle cx="${n1(x)}" cy="${n1(y)}" r="${n1(r)}" fill="${fill}"${more}/>`;
  const wire = (d, stroke, w, more = '') => `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${w}"${more}/>`;

  function collective(id, isHurt) {
    const parts = AV.parts(id, isHurt);
    if (!parts) return null;
    const list = flat(parts, (len) => clamp(Math.round(len / 3), 1, 16), (len) => clamp(Math.round(len / 2.6), 8, 34));
    const head = headOf(parts, list), face = head ? head.pts : ring(...parts.head, 24);
    const [hx, hy, hrx, hry] = parts.head;
    const eyes = eyesOf(parts, list), r = rng(parts.seed ^ 0x7ec);
    const glow = isHurt ? ALARM : NEON;
    const side = parts.side || freeSide(parts, list);
    let s = '';

    const lay = (f) => {
      const skin = f.part === 'animal' || f.part === 'paws' || f.part === 'face', role = f.role;
      const cold = coldFor(f.pal, skin), tone = (k) => cold[k] || cold.main;
      if (f.open) {
        const d = D(f.pts, false);
        if (role.startsWith('thick')) { s += wire(d, VOID, 4.6) + wire(d, tone(role.slice(6))[0], 2.8) + wire(d, tone(role.slice(6))[2], 0.7); return; }
        if (role === 'fx') { s += wire(d, glow, 0.9); return; }
        if (role === 'pale') { s += wire(d, '#7fa69a', 0.9); return; }
        const out = !list.some((g) => g !== f && g.size > 60 && inside(g.pts, f.pts[f.pts.length >> 1]));
        s += wire(d, out ? tone('main')[1] : VOID, role === 'brow' ? 1.7 : role === 'smile' ? 1.4 : 1.2);
        return;
      }
      const d = D(f.pts), [x0, y0, x1, y1] = boxOf(f.pts), cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, w = (x1 - x0) / 2;
      switch (role) {
        case 'eye': if (parts.robot) { s += path(D(move(f.pts, () => 1.1)), VOID) + path(d, glow) + dot(cx + w * 0.3, cy - w * 0.35, w * 0.24, '#f0fbec'); return; }
          s += path(d, VOID) + (w > 1.5 ? wire(D(ring(cx, cy, w * 0.52, (y1 - y0) * 0.26, 10)), '#7fb8a6', 0.6) + dot(cx + w * 0.3, cy - w * 0.35, w * 0.2, '#e9fff4') : ''); return;
        case 'nose': s += path(d, VOID) + (w > 2 ? path(D(ring(cx - w * 0.3, cy - (y1 - y0) * 0.2, w * 0.35, (y1 - y0) * 0.1, 8)), '#54655f') : ''); return;
        case 'blush': case 'dust': return;
        case 'bubble': s += wire(d, '#7fa69a', 0.7); return;
        case 'lens': s += path(d, glow, ' opacity=".18"') + wire(d, VOID, 2.4) + wire(d, glow, 0.9); return;
        case 'glow': s += path(d, glow, ' opacity=".14"') + path(D(ring(cx, cy, w * 0.62, (y1 - y0) * 0.31, 16)), glow, ' opacity=".16"'); return;
        case 'hole': s += path(d, VOID); return;
        case 'lamp': s += path(d, glow, ` stroke="${VOID}" stroke-width=".9"`) + path(D(ring(cx - w * 0.2, cy - (y1 - y0) * 0.15, w * 0.3, (y1 - y0) * 0.14, 9)), '#f0fbec', ' opacity=".7"'); return;
      }
      if (role.startsWith('lid:')) { s += path(d, tone(role.slice(4))[1], ` stroke="${VOID}" stroke-width=".6"`); return; }
      const [flat0, shade, light] = tone(role), k = Math.sqrt(f.size);
      s += path(d, flat0, ` stroke="${VOID}" stroke-width="${k > 14 ? 1.5 : 1.1}" stroke-linejoin="round"`);
      if (k < 5) return;
      const width = clamp(k * 0.2, 1, 6.5);
      s += path(strip(f.pts, [-0.42, 0.9], width, 0), shade) + (k > 9 ? path(strip(f.pts, [-0.75, -0.66], width * 0.34, 0.35), light) : '');
      if (f.part === 'animal' && f.size > 330) s += path(coatMarks(f, parts.coat, rng(parts.seed + f.size), f === head ? eyes : [], false, 0.18), shade);
      // the green light from behind, on the right edge
      if (k > 8 && role !== 'white') s += path(strip(f.pts, [0.94, -0.34], clamp(k * 0.05, 0.6, 1.5), 0.25), glow);
      if (f === body && f.part === 'animal' && k > 30 && !parts.robot) s += chest(f);
    };

    // ---------- the machine parts. All of them are cut out of the animal's own forms, so they end where it ends.
    const body = list.filter((f) => f.part === 'animal' && !f.open && f !== head && f.size > 300 && boxOf(f.pts)[2] - boxOf(f.pts)[0] > 22 && inside(f.pts, [42, 88])).sort((p, q) => q.size - p.size)[0];
    const plate = (pts, fill = PLATE) => (pts.length < 3 ? '' : path(D(pts), fill, ` stroke="${VOID}" stroke-width="1.1" stroke-linejoin="round"`) + path(strip(pts, [-0.5, -0.86], 0.7, 0.2), PLATE2) + path(strip(pts, [0.4, 0.9], 0.9, 0.2), PLATE3));
    const bolt = (x, y) => dot(x, y, 0.95, PLATE3) + dot(x - 0.2, y - 0.2, 0.45, STEELY);
    function chest(f) {
      const x = 42 + side * 15;
      const p = clip(f.pts, [[x - 8, 80], [x + 8, 80], [x + 11, 101], [x - 11, 101]]);
      if (p.length < 3) return '';
      let t = plate(p);
      for (let k = 0; k < 3; k++) t += path(D([[x - 4, 87 + k * 3.6], [x + 4, 87 + k * 3.6], [x + 4, 88.6 + k * 3.6], [x - 4, 88.6 + k * 3.6]]), k === (parts.seed >>> 3) % 3 ? glow : PLATE3);
      return t;
    }
    // The eye that is replaced: the one on that side, or the only one.
    const inFace = eyes.filter((e) => inside(face, [e.cx, e.cy])), able = inFace.length ? inFace : eyes; // not the ends of feelers
    const eye = able.filter((e) => (e.cx - hx) * side >= -1).sort((p, q) => (q.cx - p.cx) * side)[0] || able[0] || { cx: hx + side * hrx * 0.4, cy: hy - hry * 0.1, rx: 3, ry: 3 };
    const other = able.filter((e) => e !== eye).map((e) => Math.abs(e.cx - eye.cx));
    const R = clamp(Math.max(eye.rx, eye.ry) * 1.5, hrx < 14.5 ? 3.3 : 4.3, Math.min(8, other.length ? Math.min(...other) * 0.62 : 8));
    const box = boxOf(face), edge = side > 0 ? box[2] : box[0]; // the outer end of the head
    const kind = (parts.seed >>> 9) % 3;
    const loose = eyes.length && !inFace.length; // eyes on stalks: the plate sits on the head, a cable leads up to the eyepiece
    function machine() {
      let t = '';
      const ex = loose ? hx + side * hrx * 0.42 : eye.cx, ey = loose ? hy - hry * 0.25 : eye.cy;
      // temple plate: everything of the head outside of the eyepiece, from the brow to the cheek
      const inX = ex + side * R * 0.2, far = edge + side * 4;
      const top = ey - R * (kind === 1 ? 2.6 : 1.7), low = ey + R * (kind === 2 ? 2.4 : 1.5);
      const temple = clip(face, [[inX - side * R * 0.9, top], [far, top - 3], [far, low + 2], [inX + side * R * 0.7, low], [inX, ey]]);
      t += plate(temple);
      if (temple.length > 2) {
        const b = boxOf(temple), tw = b[2] - b[0];
        if (tw > 5) t += wire(`M${n1(ex + side * R * 0.9)} ${n1(ey - R * 0.95)}L${n1(edge - side * 1.2)} ${n1(ey - R * 1.15)}M${n1(ex + side * R)} ${n1(ey + R * 0.75)}L${n1(edge - side * 1.6)} ${n1(ey + R * 0.95)}`, PLATE3, 0.7);
      }
      // dark veins run from the plate into the skin
      const veins = [];
      for (let k = 0; k < 6; k++) {
        const a = (side > 0 ? 3.14 : 0) + (k - 2.5) * 0.52 + (r() - 0.5) * 0.3, pts = [];
        let q = R * 0.9, turn = 0;
        for (let j = 0; j < 4; j++, q += 2 + r() * 1.8, turn += (r() - 0.5) * 0.5) { const p = [ex + Math.cos(a + turn) * q, ey + Math.sin(a + turn) * q]; if (!inside(face, p)) break; pts.push(p); }
        if (pts.length > 1) veins.push(stroke([...pts].reverse(), 1.1, r, 0.3));
      }
      t += path(veins.join(''), head ? coldFor(head.pal, true)[head.role][1] : VOID);
      // a thin circuit under the skin, from the plate over the brow or down the cheek
      const lx = hx - side * hrx * 0.2, by = ey - R - 2.4;
      const trace = kind === 2 ? [[ex - side * R * 0.2, ey + R], [ex - side * R * 0.2, ey + R + 3.4], [ex - side * (R * 0.2 + 3), ey + R + 6]] : [[ex - side * R * 0.3, ey - R * 0.8], [ex - side * R * 0.6, by], [lx, by - 1.6]];
      if (trace.every((p) => inside(face, p))) t += wire(D(trace, false), glow, 0.6, ' opacity=".8"') + dot(...trace[2], 0.8, glow);
      // the tubes: out of the plate, behind the cheek, into the shoulder
      const px = edge - side * hrx * 0.12, py = Math.min(ey + R * 0.6, hy + hry * 0.5);
      const bb = body ? boxOf(body.pts) : null, down = bb ? Math.min(97, Math.max(84, bb[1] + 14)) : 102;
      const onBody = (x) => (bb ? clamp(x, bb[0] + 4, bb[2] - 4) : x);
      const tube = (dx, dy, out, bx) => `M${n1(px + dx * side)} ${n1(py + dy)}C${n1(px + side * out)} ${n1(py + dy + 3)} ${n1(px + side * out)} ${n1((py + down) / 2 + 6)} ${n1(bx)} ${n1(down)}`;
      const hose = (d, w) => wire(d, VOID, w + 1.6) + wire(d, PLATE, w) + wire(d, STEELY, w * 0.92, ' stroke-dasharray=".7 1.5" opacity=".75"');
      let tubes = '';
      const wide = 9 + r() * 5;
      const all = [[0, 0, wide, onBody(42 + side * 25)], [-2.6, 5, wide * 0.55, onBody(42 + side * 20.5)], [-4, 6, 1, onBody(42 + side * 15)]].slice(0, hrx < 14.5 ? 1 : 1 + ((parts.seed >>> 7) % 3));
      all.reverse().forEach((a, k) => {
        if (isHurt && k === all.length - 1) { // torn off: a short stump that sprays, and the other end on the shoulder
          const sx = px + side * 5.5, sy = py + 8;
          tubes += hose(`M${n1(px)} ${n1(py)}Q${n1(px + side * 6)} ${n1(py + 1)} ${n1(sx)} ${n1(sy)}`, 2.8) + hose(`M${n1(a[3])} ${n1(down)}q${side * 4} -7 ${side * 8} -5`, 2.8);
          for (let i = 0; i < 6; i++) tubes += dot(sx + side * r() * 5, sy + 2 + i * 2.6, 0.6 + r() * 0.8, NEON);
        } else tubes += hose(tube(...a), k === all.length - 1 ? 3 : 2);
      });
      if (bb) for (const a of all) tubes += plate(ring(a[3], down, 2.8, 1.9, 8, 0.4));
      t = tubes + plate(ring(px + side * 0.6, py + 1.6, 3.1, 4, 8, 0.4)) + bolt(px + side * 0.6, py + 1.6) + t;
      if (loose) t += hose(`M${n1(eye.cx)} ${n1(eye.cy + R * 0.8)}Q${n1(eye.cx + side * 3)} ${n1((eye.cy + ey) / 2)} ${n1(ex + side * R * 0.4)} ${n1(ey)}`, 2.2) + plate(ring(ex + side * R * 0.4, ey, 2.8, 2.8, 8, 0.39));
      if (temple.length > 2) for (const p of [[edge - side * 3, ey - R * 0.1], [ex + side * R * 1.35, ey + R * 1.2]]) if (inside(temple, [p[0] + side, p[1]]) && Math.hypot(p[0] - ex, p[1] - ey) > R + 1) t += bolt(...p);
      return t;
    }
    function eyepiece() {
      const ex = eye.cx, ey = eye.cy;
      let t = '';
      const oct = ring(ex, ey, R, R, 8, 0.39);
      t += path(D(ring(ex, ey, R + 1.1, R + 1.1, 8, 0.39)), VOID) + plate(oct, PLATE2) + dot(ex, ey, R * 0.72, VOID);
      if (isHurt) {
        t += wire(D(ring(ex, ey, R * 0.5, R * 0.5, 14)), '#5a2722', 0.9) + dot(ex + 0.6, ey + 0.4, R * 0.17, ALARM);
        t += wire(`M${n1(ex - R)} ${n1(ey - R * 0.7)}L${n1(ex - R * 0.15)} ${n1(ey - R * 0.1)}L${n1(ex + R * 0.1)} ${n1(ey + R * 0.5)}L${n1(ex + R * 0.7)} ${n1(ey + R * 0.9)}M${n1(ex - R * 0.15)} ${n1(ey - R * 0.1)}L${n1(ex + R * 0.7)} ${n1(ey - R * 0.6)}`, '#dce4e0', 0.7);
      } else if (kind === 1) t += path(D([[ex - R * 0.6, ey - R * 0.17], [ex + R * 0.6, ey - R * 0.17], [ex + R * 0.6, ey + R * 0.17], [ex - R * 0.6, ey + R * 0.17]]), NEON) + dot(ex, ey, R * 0.62, NEON, ' opacity=".2"');
      else t += dot(ex, ey, R * 0.6, '#1c5a22') + dot(ex, ey, R * 0.36, NEON) + dot(ex - R * 0.14, ey - R * 0.16, R * 0.12, '#f0fbec');
      return t;
    }
    // What failure adds: a tear in the skin that shows metal, and sparks.
    function damage() {
      // a rip across the free cheek, clear of the eye
      const o = eyes.find((e) => e !== eye), x = hx - side * hrx * 0.5, y = Math.max(hy + hry * 0.25, o ? o.cy + o.ry + 4.5 : 0);
      const up = [], low = [];
      for (let k = 0; k <= 8; k++) {
        const u = k / 8, px = x - side * 8 + side * 15 * u, py = y - 5 + 9 * u, w = Math.sin(Math.PI * u) * (k % 2 ? 3.6 : 1.5) * (0.6 + r() * 0.7);
        up.push([px + w * 0.5 * side, py - w]);
        low.push([px - w * (0.2 + r() * 0.5) * side, py + w * 0.8]);
      }
      const tear = clip([...up, ...low.reverse()], boxPts(face)).filter((p) => inside(face, p));
      let t = '';
      if (tear.length > 4) {
        t += path(D(tear), VOID, ` stroke="${ALARM}" stroke-width=".9" stroke-linejoin="round"`) + bolt(x - side * 2.4, y - 1.6) + bolt(x + side * 1.6, y + 0.9);
        t += wire(`M${n1(x)} ${n1(y)}q${-side * 3} 4 ${-side} 8`, STEELY, 0.9) + wire(`M${n1(x + side)} ${n1(y + 0.5)}q${side * 2.6} 3 ${side} 5.5`, ALARM, 0.9);
      }
      for (let k = 0; k < 5; k++) {
        const a = -1.57 + side * (0.3 + k * 0.45) + r() * 0.3, d0 = R + 2, d1 = R + 5 + r() * 6, m = (d0 + d1) / 2;
        const p = (q, turn) => [eye.cx + Math.cos(a + turn) * q, eye.cy + Math.sin(a + turn) * q];
        t += wire(D([p(d0, 0), p(m, 0.16), p(m, -0.1), p(d1, 0.04)], false), k % 2 ? '#fff1b0' : ALARM, 1);
      }
      return t;
    }
    const boxPts = (pts) => { const [a, b, c, d] = boxOf(pts); return [[a, b], [c, b], [c, d], [a, d]]; };

    // The machine sits on the finished animal, below the things it holds or wears.
    const firstOver = list.findIndex((f) => f.part === 'over' || f.part === 'paws'), split = firstOver < 0 ? list.length : firstOver;
    list.slice(0, split).forEach(lay);
    if (!parts.robot) s += machine() + eyepiece(); // a robot is a machine already
    if (isHurt) s += damage();
    list.slice(split).forEach(lay);

    // The wall: a grid, a few panels of it closed or open, and small lamps.
    const wall = rng(parts.seed ^ 0x3b1d);
    let grid = '', panels = '', deep = '', lamps = '';
    for (let k = 0; k < 9; k++) grid += `M${k * 12 + 2} 0V100M0 ${k * 12 + 2}H100`;
    for (let k = 0; k < 11; k++) {
      const x = Math.floor(wall() * 9) * 12 - 10, y = Math.floor(wall() * 8) * 12 - 10, w = 12 * (1 + Math.floor(wall() * 2)), h = 12 * (1 + Math.floor(wall() * 3));
      const box4 = `M${x + 0.8} ${y + 0.8}h${w - 1.6}v${h - 3.6}l-2 2h${3.6 - w}Z`;
      if (k % 3) panels += box4; else deep += box4;
      if (k % 4 === 1) lamps += `M${x + 2.6} ${y + 2.6}h3v1.2h-3Z`;
    }
    const back = path('M0 0H100V100H0Z', isHurt ? '#140807' : '#080f0d') + wire(grid, isHurt ? '#451815' : '#1a2c25', 0.5)
      + path(panels, isHurt ? '#230d0b' : '#0f1b17') + path(deep, isHurt ? '#0a0403' : '#040706') + path(lamps, glow, ' opacity=".75"');
    return back + (isHurt ? `<g transform="rotate(${5 * side} 44 96)">${s}</g>` : s);
  }
  AV.styles.collective = collective;

  // ---------- underwater
  // Wet, smooth forms in clear water. Light falls from the surface, so every
  // form is bright on top and turns to blue-violet below, with a pale edge of light and a net of ripples on it.
  // Outlines are deep sea blue, never black. Behind: layers of water, shafts of light, weed and bubbles.
  // Like the other styles it needs no gradients, filters, masks or ids. Nothing is random, everything comes from the id.
  (() => {
    const DEEP = '#04222f', RIM = '#c9fff2';
    // Four kinds of water, picked by the id: [surface, upper, middle, deep, weed]
    const WATERS = [
      ['#3fa9ad', '#1f7f8e', '#125c70', '#0b4054', '#072f40'], ['#4a97c4', '#2670a2', '#175080', '#0f3862', '#0a294a'],
      ['#46ab94', '#237f77', '#14595e', '#0d4149', '#082e36'], ['#7f8fcb', '#5163a8', '#374787', '#253264', '#1a2449'],
    ];
    const MURK = ['#a8586e', '#7c3553', '#55213f', '#3a1530', '#280d22'];
    const PLAIN = { paper: '#f4e9d2', tea: '#b8743a', toast: '#e0a868', carve: '#ffd36a', leaf: '#d9782e', dirt: '#6a4a32', gold: '#f2c766', white: '#fbf7ec', lamp: '#ffe07a' };
    const cache = new WeakMap();
    // [colour, below, above, dark edge] of a palette's role
    function wet(pal) {
      if (cache.has(pal)) return cache.get(pal);
      const out = {};
      for (const [role, hex] of Object.entries({ ...PLAIN, ...pal })) {
        const [L, a, b] = lab(hex);
        const base = [0.2 + L * 0.77, a * 1.08 - 0.006, b * 1.02 - 0.01];
        out[role] = [hexOf(base), hexOf([base[0] * 0.74, base[1] * 0.8 - 0.004, base[2] * 0.62 - 0.05]), hexOf([Math.min(0.97, base[0] * 1.12 + 0.05), base[1] * 0.8 - 0.015, base[2] * 0.85]),
          hexOf([Math.min(0.3, base[0] * 0.34), base[1] * 0.4 - 0.01, base[2] * 0.25 - 0.035])];
      }
      cache.set(pal, out);
      return out;
    }
    const wave = (y, amp, len, turn, x0 = 0, x1 = 100, step = 5) => { const pts = []; for (let x = x0; x <= x1; x += step) pts.push([x, y + Math.sin(x / len + turn) * amp]); return pts; };

    function underwater(id, isHurt) {
      const parts = AV.parts(id, isHurt);
      if (!parts) return null;
      const list = flat(parts, (len) => clamp(Math.round(len / 2.8), 1, 18), (len) => clamp(Math.round(len / 2.2), 10, 40));
      const head = headOf(parts, list), face = head ? head.pts : ring(...parts.head, 24);
      const [hx, hy, hrx, hry] = parts.head, eyes = eyesOf(parts, list), r = rng(parts.seed ^ 0x5ea);
      const water = isHurt ? MURK : WATERS[(parts.seed >>> 4) % WATERS.length];
      let s = '';

      // The net of light on a large form: two families of waves, broken where they leave the form or its lit part.
      function ripples(f, colour) {
        const [x0, y0, x1, y1] = boxOf(f.pts), low = y0 + (y1 - y0) * 0.72, turn = (parts.seed % 63) / 10;
        let d = '';
        for (let k = 0; k < 9; k++) {
          const y = y0 + 3 + k * 6.4;
          if (y > low) break;
          let run = [];
          const flush = () => { if (run.length > 3) d += D(run, false); run = []; };
          for (let x = x0; x <= x1; x += 1.6) {
            const p = [x, y + Math.sin(x / 3.1 + turn + k * 2.2) * 1.5 + Math.sin(x / 7 + k) * 1.2];
            const near = eyes.some((e) => Math.hypot((p[0] - e.cx) / (e.rx + 2.6), (p[1] - e.cy) / (e.ry + 2.8)) < 1);
            const gap = Math.sin(x / 4.6 + k * 1.9 + turn) > 0.55;
            if (!near && !gap && inside(f.pts, p) && inside(f.pts, [p[0], p[1] - 1.6]) && inside(f.pts, [p[0], p[1] + 1.6])) run.push(p); else flush();
          }
          flush();
        }
        return d ? wire(d, colour, 1, ' stroke-linecap="round" stroke-linejoin="round" opacity=".5"') : '';
      }

      const lay = (f) => {
        const tones = wet(f.pal), role = f.role, tone = (k) => tones[k] || tones.main;
        if (f.open) {
          const d = D(f.pts, false), more = ' stroke-linecap="round" stroke-linejoin="round"';
          if (role.startsWith('thick')) { const [c, below, above] = tone(role.slice(6)); s += wire(d, DEEP, 4.8, more) + wire(d, below, 3.1, more) + `<g transform="translate(-.3 -.6)">${wire(d, c, 1.9, more)}</g>` + `<g transform="translate(-.5 -1)">${wire(d, above, 0.6, more)}</g>`; return; }
          if (role === 'fx') { s += wire(d, '#ffe3a0', 1.3, more); return; }
          if (role === 'pale') { s += wire(d, RIM, 1, `${more} opacity=".75"`); return; }
          // a line on a form is a darker shade of it, on open water it is pale
          const on = list.slice(0, list.indexOf(f)).reverse().find((g) => !g.open && g.size > 20 && inside(g.pts, f.pts[f.pts.length >> 1]));
          s += wire(d, on ? (wet(on.pal)[on.role] || wet(on.pal).main)[3] : role === 'line' ? tone('dark')[1] : DEEP, role === 'brow' ? 2 : role === 'smile' ? 1.7 : 1.35, more);
          return;
        }
        const d = D(f.pts), [x0, y0, x1, y1] = boxOf(f.pts), cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, w = (x1 - x0) / 2, h = (y1 - y0) / 2;
        switch (role) {
          case 'eye': s += path(d, DEEP) + (w > 1.6 ? path(D(ring(cx + w * 0.1, cy + h * 0.45, w * 0.62, h * 0.36, 12)), '#2f8f9e', ' opacity=".85"') + dot(cx + w * 0.32, cy - h * 0.36, w * 0.34, '#fff') + dot(cx - w * 0.38, cy + h * 0.3, w * 0.15, '#d9fff6') : dot(cx + w * 0.3, cy - h * 0.3, w * 0.35, '#fff')); return;
          case 'nose': s += path(d, DEEP) + (w > 1.8 ? path(D(ring(cx - w * 0.25, cy - h * 0.4, w * 0.38, h * 0.22, 8)), '#8fc9d0') : ''); return;
          case 'blush': s += path(d, '#ff7f7a', ' opacity=".5"'); return;
          case 'dust': s += path(d, '#d9f2ee', ' opacity=".22"'); return;
          case 'bubble': case 'lens': s += path(d, RIM, ' opacity=".16"') + wire(d, RIM, role === 'lens' ? 1.3 : 0.9, ' opacity=".9"') + path(D(ring(cx - w * 0.4, cy - h * 0.45, w * 0.24, h * 0.14, 8)), '#fff', ' opacity=".9"'); return;
          case 'glow': s += path(d, tone('light')[2], ' opacity=".16"') + path(D(ring(cx, cy, w * 0.66, h * 0.66, 20)), tone('light')[2], ' opacity=".22"'); return;
          case 'hole': s += path(d, DEEP); return;
        }
        if (role.startsWith('lid:')) { s += path(d, tone(role.slice(4))[1], ` stroke="${DEEP}" stroke-width=".7"`); return; }
        const [c, below, above] = tone(role), k = Math.sqrt(f.size);
        s += path(d, c, ` stroke="${tone(role)[3]}" stroke-width="${k > 14 ? 1.9 : 1.3}" stroke-linejoin="round"`);
        if (k < 4.5) return;
        const width = clamp(k * 0.24, 0.9, 7.5);
        s += path(strip(f.pts, [0.42, 0.9], width, 0), below);
        if (k > 16 && role !== 'white') s += ripples(f, above);
        s += path(strip(move(f.pts, () => -0.9), [-0.35, -0.94], clamp(k * 0.085, 0.6, 2.2), 0.2), above);
        if (k > 12) { const e = [x0 + w * 0.62, y0 + h * 0.42]; if (inside(f.pts, e) && inside(f.pts, [e[0] + 2, e[1] - 1])) s += `<g transform="rotate(-32 ${n1(e[0])} ${n1(e[1])})">${path(D(ring(e[0], e[1], clamp(k * 0.075, 0.8, 2.6), clamp(k * 0.036, 0.5, 1.2), 10)), '#fff', ' opacity=".8"')}</g>`; }
      };

      const firstOver = list.findIndex((f) => f.part === 'over' || f.part === 'paws'), split = firstOver < 0 ? list.length : firstOver;
      list.slice(0, split).forEach(lay);
      const side = freeSide(parts, list);
      if (isHurt) {
        // Battered: weed tied round the brow, held by a small starfish, scratches on the cheek, air that escapes.
        const top = eyes.length ? Math.min(...eyes.map((e) => e.cy - e.ry)) : hy - hry * 0.2;
        const b1 = Math.max(hy - hry + 1.5, top - 9), b2 = top - 2;
        const weed = { main: '#5fa85a', light: '#a9d977', dark: '#2f6a45', accent: '#ff9d6a' }, tones = wet(weed);
        const kx = hx + side * hrx * 0.55;
        let ky = Math.max(hy - hry + 5, top - 7);
        if (b2 - b1 > 3.5) {
          const band = clip(face, [[hx - 60, b1 - 1.5 * side], [hx + 60, b1 + 1.5 * side], [hx + 60, b2 + 1.2 * side], [hx - 60, b2 - 1.2 * side]]);
          if (band.length > 2) {
            s += path(D(move(band, () => 0.7)), tones.main[0], ` stroke="${DEEP}" stroke-width="1.5" stroke-linejoin="round"`) + path(strip(band, [0.2, 0.98], 2, 0), tones.main[1]);
            const b = boxOf(band);
            for (let x = b[0] + 4; x < b[2] - 2; x += 6) s += wire(`M${n1(x)} ${n1(b1 + 1.8)}q1.6 1.6 .4 ${n1((b2 - b1) * 0.6)}`, tones.dark[1], 0.9);
            const ex = side > 0 ? b[0] : b[2];
            s += path(`M${n1(ex)} ${n1((b1 + b2) / 2 - 2)}q${-side * 9} -5 ${-side * 13} 2q${side * 6} 0 ${side * 13} 4Z`, tones.main[0], ` stroke="${DEEP}" stroke-width="1.2" stroke-linejoin="round"`)
              + path(`M${n1(ex)} ${n1((b1 + b2) / 2)}q${-side * 6} 5 ${-side * 6} 13q${side * 6} -3 ${side * 7} -10Z`, tones.dark[0], ` stroke="${DEEP}" stroke-width="1.2" stroke-linejoin="round"`);
            ky = (b1 + b2) / 2;
          }
        }
        const starPts = Array.from({ length: 10 }, (_, i) => { const a = (i * Math.PI) / 5 - 1.3, q = i % 2 ? 2.5 : 5.6; return [kx + Math.cos(a) * q, ky + Math.sin(a) * q]; });
        s += path(D(starPts), tones.accent[0], ` stroke="${DEEP}" stroke-width="1.3" stroke-linejoin="round"`) + path(strip(starPts, [0.4, 0.9], 1, 0), tones.accent[1]) + dot(kx, ky, 0.8, tones.accent[2]);
        const low = eyes.length ? Math.max(...eyes.map((e) => e.cy + e.ry)) : hy;
        let cuts = '', edge = '';
        for (let k = 0; k < 3; k++) {
          const x = hx + side * (hrx * 0.42 + k * 3.7), y = low + 2.2 + (k === 1 ? 0 : 1.4), a = [[x, y], [x + side * 1.4, y + 4], [x + side * 0.8, y + 8.5]];
          if (!a.every((p) => inside(face, p))) continue;
          edge += D(a, false); cuts += D(a, false);
        }
        if (cuts) s += wire(edge, DEEP, 3, ' stroke-linecap="round"') + wire(cuts, '#ff5d73', 1.6, ' stroke-linecap="round"');
        for (let k = 0; k < 7; k++) { const q = 0.8 + r() * 2.2, bx = hx + side * (hrx + 5 + r() * 6) + Math.sin(k) * 3, by = hy + 8 - k * 8; s += wire(D(ring(bx, by, q, q, 14)), '#ffe3e6', 0.9, ' opacity=".85"') + dot(bx - q * 0.35, by - q * 0.35, q * 0.24, '#fff'); }
      }
      list.slice(split).forEach(lay);

      // The water behind
      let back = path('M0 0H100V100H0Z', water[0]);
      [[17 + r() * 8, 1], [40 + r() * 10, 2], [70 + r() * 8, 3]].forEach(([y, k]) => { back += path(D([...wave(y, 2.4, 8 + r() * 4, r() * 6), [100, 100], [0, 100]]), water[k]); });
      let shafts = '';
      for (let k = 0; k < 4; k++) { const x = 2 + k * 25 + r() * 14, w = 5 + r() * 8, lean = -14 - r() * 8, y = 66 + r() * 30; shafts += D([[x, -1], [x + w, -1], [x + w * 1.7 + lean, y], [x + lean, y]]); }
      back += path(shafts, '#e2fff4', ` opacity="${isHurt ? '.06' : '.13'}"`);
      let weeds = '';
      for (const x of [3 + r() * 5, 12 + r() * 6, 84 + r() * 5, 94 + r() * 4]) {
        const h = 22 + r() * 30, sway = 3 + r() * 3, left = [], right = [], turn = r() * 6;
        for (let y = 0; y <= h; y += 4) { const px = x + Math.sin(y / 7 + turn) * sway * (y / h), half = 2.6 * (1 - y / h) + 0.3 + (y % 8 ? 1 : 0); left.push([px - half, 101 - y]); right.push([px + half, 101 - y]); }
        weeds += D([...left, ...right.reverse()]);
      }
      back += path(weeds, water[4], ' opacity=".85"');
      for (let k = 0; k < 6; k++) { const q = 0.7 + r() * 1.7, x = r() < 0.5 ? 3 + r() * 16 : 74 + r() * 23, y = 6 + r() * 80; back += wire(D(ring(x, y, q, q, 14)), RIM, 0.6, ' opacity=".7"') + dot(x - q * 0.35, y - q * 0.35, q * 0.25, '#fff', ' opacity=".8"'); }
      // the water in front: the figure sinks into the blue at the lower edge
      const front = path(D([...wave(90, 1.6, 7, r() * 6), [100, 101], [0, 101]]), water[3], ' opacity=".34"');
      return back + (isHurt ? `<g transform="rotate(${6 * side} 44 96)">${s}</g>` : s) + front;
    }
    AV.styles.underwater = underwater;
  })();

  if (typeof module !== 'undefined') module.exports = AV;
})();
