// One round button in the middle of the shared table, with the actions of the bar in a circle
// around it (public/table.js). The buttons keep their own clicks; this file only shows them in
// a circle, with their word, and closes again on an outside tap, Escape or the centre button.
//
//   VLRadial.attach(host, { buttons, word }) -> { sync(list), open(), close(), toggle(), isOpen(), centre }
//     word(el) -> the i18n key of the short word of a button (the table gives its own words).
//   VLRadial.layout({ width, height, cx, cy, insets, items }) -> { radius, startAngle, items }
//     items: [{ width, height }] = the size of each word. Each result item has the centre of its
//     button (x, y), its side ('below' | 'left' | 'right', the side of the word), and the boxes
//     of the button, the word and both together. All boxes stay inside the safe area.
(function (root) {
  'use strict';

  const TAU = Math.PI * 2;
  const BUTTON = 44; // px, the touch target
  const GAP = 8; // px between the buttons
  const LABEL_GAP = 4; // px between a button and its word
  const PREFERRED = 96; // px, the radius when there is room

  // Boxes are { x, y, width, height } (top left). Touching edges do not overlap.
  const overlaps = (a, b) => a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
  const inside = (b, lim) => b.x >= lim.x && b.y >= lim.y && b.x + b.width <= lim.x + lim.width && b.y + b.height <= lim.y + lim.height;

  // The size of a word: { width, height }, or { label: {...} }, or { labelWidth, labelHeight }.
  function labelSize(item) {
    const s = item && item.label ? item.label : item || {};
    return { width: s.width != null ? s.width : s.labelWidth || 64, height: s.height != null ? s.height : s.labelHeight || 18 };
  }

  // One item at button centre (x, y): the box of button and word together, for a side of the word.
  function place(x, y, side, label) {
    const half = BUTTON / 2;
    let box;
    let word;
    if (side === 'right') {
      const w = BUTTON + LABEL_GAP + label.width;
      const h = Math.max(BUTTON, label.height);
      box = { x: x - half, y: y - h / 2, width: w, height: h };
      word = { x: x + half + LABEL_GAP, y: y - label.height / 2, width: label.width, height: label.height };
    } else if (side === 'left') {
      const w = BUTTON + LABEL_GAP + label.width;
      const h = Math.max(BUTTON, label.height);
      box = { x: x - half - LABEL_GAP - label.width, y: y - h / 2, width: w, height: h };
      word = { x: x - half - LABEL_GAP - label.width, y: y - label.height / 2, width: label.width, height: label.height };
    } else { // below
      const w = Math.max(BUTTON, label.width);
      const h = BUTTON + LABEL_GAP + label.height;
      box = { x: x - w / 2, y: y - half, width: w, height: h };
      word = { x: x - label.width / 2, y: y + half + LABEL_GAP, width: label.width, height: label.height };
    }
    return { x, y, side, label, box, word, button: { x: x - half, y: y - half, width: BUTTON, height: BUTTON } };
  }

  // The sides of the word to try, in order: below first, then beside the button.
  function sideOrder(dx, dy) {
    const out = dx >= 0 ? 'right' : 'left';
    const inn = dx >= 0 ? 'left' : 'right';
    return dy > 0.25 ? ['below', inn, out] : ['below', out, inn];
  }

  // All items on one circle: every box inside the safe area, none on the centre button or another item.
  function tryAt(radius, start, cx, cy, sizes, lim, centreBox) {
    const out = [];
    for (let i = 0; i < sizes.length; i++) {
      const angle = start + (i * TAU) / sizes.length;
      const x = cx + Math.cos(angle) * radius;
      const y = cy + Math.sin(angle) * radius;
      let put = null;
      for (const side of sideOrder(Math.cos(angle), Math.sin(angle))) {
        const cand = place(x, y, side, sizes[i]);
        cand.angle = angle;
        if (!inside(cand.box, lim) || overlaps(cand.box, centreBox) || out.some((o) => overlaps(cand.box, o.box))) continue;
        put = cand;
        break;
      }
      if (!put) return null;
      out.push(put);
    }
    return { radius, startAngle: start, items: out };
  }

  // The circle for the place that is there: the largest radius (from the preferred one down) and a
  // start angle whose boxes all fit. The button can stand at a third of the screen, so the radius
  // and the start angle come from the room to every edge, the safe areas included.
  function layout(opts) {
    const sizes = (opts.items || []).map(labelSize);
    const n = sizes.length;
    const cx = opts.cx || 0;
    const cy = opts.cy || 0;
    const ins = opts.insets || {};
    const lim = {
      x: ins.left || 0, y: ins.top || 0,
      width: (opts.width || 0) - (ins.left || 0) - (ins.right || 0),
      height: (opts.height || 0) - (ins.top || 0) - (ins.bottom || 0),
    };
    if (!n) return { radius: 0, startAngle: 0, items: [] };
    if (n === 1) {
      const it = place(cx, cy, 'below', sizes[0]);
      it.angle = 0;
      return { radius: 0, startAngle: 0, items: [it] };
    }
    const centreBox = { x: cx - BUTTON / 2, y: cy - BUTTON / 2, width: BUTTON, height: BUTTON };
    // The buttons keep GAP px between each other and from the centre button.
    const minR = Math.ceil(Math.max(BUTTON + GAP, (BUTTON + GAP) / (2 * Math.sin(Math.PI / n))));
    const pref = Math.max(minR, Math.floor(opts.preferred != null ? opts.preferred : PREFERRED));
    const starts = [];
    for (let k = 0; k < 120; k++) starts.push(-Math.PI / 2 + (k * Math.PI) / 60);
    for (let r = pref; r >= minR; r--) {
      for (const s of starts) {
        const got = tryAt(r, s, cx, cy, sizes, lim, centreBox);
        if (got) return got;
      }
    }
    // More room can help a word below a top item clear the centre button.
    for (let r = pref + 1; r <= pref + 80; r++) {
      for (const s of starts) {
        const got = tryAt(r, s, cx, cy, sizes, lim, centreBox);
        if (got) return got;
      }
    }
    // Nothing fits (a screen too small for the words): the smallest circle, every word below.
    return {
      radius: minR,
      startAngle: -Math.PI / 2,
      items: sizes.map((label, i) => {
        const angle = -Math.PI / 2 + (i * TAU) / n;
        const it = place(cx + Math.cos(angle) * minR, cy + Math.sin(angle) * minR, 'below', label);
        it.angle = angle;
        return it;
      }),
    };
  }

  function attach(host, opts = {}) {
    const doc = host.ownerDocument || root.document;
    const win = doc.defaultView || root;
    const known = new Set();
    let list = [];
    let isOpen = false;
    let closeTimer = null;

    // The centre button says "Actions", so it is not a second "Menu" beside the app's menu in the circle.
    const actionsText = () => {
      const i18n = root.I18N || (typeof I18N !== 'undefined' ? I18N : null);
      try { return i18n ? i18n.t('radial.actions') : 'Actions'; } catch { return 'Actions'; }
    };
    const iconMenu = () => {
      const vl = (typeof VL !== 'undefined' && VL) || root.VL;
      return vl && vl.icon ? vl.icon('menu') : '<i class="ico ico-menu" aria-hidden="true"></i>';
    };
    const animated = () => {
      try {
        return !(doc.body && doc.body.classList.contains('no-anim'))
          && !(win.matchMedia && win.matchMedia('(prefers-reduced-motion: reduce)').matches);
      } catch { return false; }
    };

    // The centre button: in the bar after Start, so Start stays beside it in the lobby.
    const centre = doc.createElement('button');
    centre.type = 'button';
    centre.className = 'bar-btn radial-centre';
    centre.dataset.i18nAria = 'radial.actions';
    centre.setAttribute('aria-label', actionsText());
    centre.setAttribute('aria-haspopup', 'menu');
    centre.setAttribute('aria-expanded', 'false');
    centre.innerHTML = iconMenu();
    const startBtn = host.querySelector('.bar-start');
    if (startBtn && startBtn.nextSibling) host.insertBefore(centre, startBtn.nextSibling);
    else if (startBtn) host.appendChild(centre);
    else host.prepend(centre);

    // A layer under the items: a tap outside must not reach a life button below.
    const backdrop = doc.createElement('div');
    backdrop.className = 'radial-backdrop';
    backdrop.hidden = true;
    backdrop.setAttribute('aria-hidden', 'true');
    (host.parentElement || doc.body).insertBefore(backdrop, host);

    // The short word of a button (its own text in the current language; the aria-label stays the full
    // one), shown when the menu is open.
    function wordOf(el) {
      let word = el.querySelector(':scope > .radial-word');
      if (!word) {
        word = doc.createElement('span');
        word.className = 'radial-word';
        word.setAttribute('aria-hidden', 'true');
        el.appendChild(word);
      }
      const i18n = root.I18N || (typeof I18N !== 'undefined' ? I18N : null);
      const own = typeof opts.word === 'function' ? opts.word(el) : '';
      const key = own || el.getAttribute('data-i18n-aria');
      let text = '';
      try { text = (key && i18n ? i18n.t(key) : '') || el.getAttribute('aria-label') || ''; } catch { text = el.getAttribute('aria-label') || ''; }
      if (word.textContent !== text) word.textContent = text;
      return word;
    }
    function ensure(el) {
      known.add(el);
      el.classList.add('radial-act');
      wordOf(el);
    }
    (opts.buttons || []).forEach(ensure);

    // The safe areas, measured: the CSS variables hold env(...) values, a probe reads them in px.
    function insetsOf() {
      const probe = doc.createElement('div');
      probe.style.cssText = 'position:fixed;top:0;left:0;visibility:hidden;pointer-events:none;'
        + 'padding-left:var(--inset-left);padding-right:var(--inset-right);padding-top:var(--inset-top);padding-bottom:var(--inset-bottom)';
      doc.body.appendChild(probe);
      const cs = win.getComputedStyle(probe);
      const v = { left: parseFloat(cs.paddingLeft) || 0, right: parseFloat(cs.paddingRight) || 0, top: parseFloat(cs.paddingTop) || 0, bottom: parseFloat(cs.paddingBottom) || 0 };
      probe.remove();
      return v;
    }

    const estimate = (text) => Math.min(96, Math.max(28, (text || '').length * 7));

    // Puts the items on their circle. Their words are measured where they stand at the centre.
    // The items are absolute in the bar (styles/play.css), so their left/top are relative to the
    // bar's box: the bar is moved with a transform, fixed items would take the bar as their origin.
    function applyLayout() {
      const r = centre.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const barBox = host.getBoundingClientRect();
      const put = (el, x, y) => { el.style.left = `${x - barBox.left}px`; el.style.top = `${y - barBox.top}px`; };
      for (const el of list) { put(el, cx, cy); el.dataset.radialSide = 'below'; }
      const sizes = list.map((el) => {
        const w = wordOf(el);
        return { width: w.offsetWidth || estimate(w.textContent), height: w.offsetHeight || 18 };
      });
      const laid = layout({ width: win.innerWidth, height: win.innerHeight, cx, cy, insets: insetsOf(), items: sizes });
      list.forEach((el, i) => {
        put(el, laid.items[i].x, laid.items[i].y);
        el.dataset.radialSide = laid.items[i].side;
      });
      return laid;
    }

    function open() {
      if (isOpen || list.length < 2) return;
      clearTimeout(closeTimer);
      closeTimer = null;
      host.classList.remove('radial-closing');
      isOpen = true;
      centre.setAttribute('aria-expanded', 'true');
      centre.innerHTML = '<span aria-hidden="true">✕</span>'; // the close symbol
      host.classList.add('radial-open');
      backdrop.hidden = false;
      applyLayout();
      if (!animated()) return;
      for (const el of list) el.classList.add('radial-pre');
      backdrop.classList.add('radial-pre');
      void host.offsetWidth;
      win.requestAnimationFrame(() => {
        for (const el of list) el.classList.remove('radial-pre');
        backdrop.classList.remove('radial-pre');
      });
    }

    function finishClose(backFocus) {
      closeTimer = null;
      host.classList.remove('radial-open', 'radial-closing');
      backdrop.hidden = true;
      backdrop.classList.remove('radial-pre');
      for (const el of known) {
        el.classList.remove('radial-pre');
        el.style.left = '';
        el.style.top = '';
        delete el.dataset.radialSide;
      }
      if (backFocus) centre.focus({ preventScroll: true });
    }

    function close(closeOpts = {}) {
      if (!isOpen) return;
      isOpen = false;
      centre.setAttribute('aria-expanded', 'false');
      centre.innerHTML = iconMenu();
      const backFocus = !doc.querySelector('dialog[open]')
        && (closeOpts.focus === true || (closeOpts.focus !== false && host.contains(doc.activeElement)));
      clearTimeout(closeTimer);
      if (closeOpts.fast || !animated()) finishClose(backFocus);
      else {
        host.classList.add('radial-closing');
        backdrop.classList.add('radial-pre');
        closeTimer = setTimeout(() => finishClose(backFocus), 160);
      }
    }

    function toggle() { if (isOpen) close(); else open(); }

    // Which actions there are now: none, one (the centre button is that action) or several (the circle).
    function sync(next) {
      list = [...new Set((next || []).filter(Boolean))];
      list.forEach(ensure);
      for (const el of known) {
        el.classList.toggle('radial-on', list.includes(el));
        if (!isOpen && !host.classList.contains('radial-closing')) { el.style.left = ''; el.style.top = ''; delete el.dataset.radialSide; }
      }
      host.classList.toggle('radial-multi', list.length >= 2);
      host.classList.toggle('radial-single', list.length === 1);
      host.classList.toggle('radial-none', list.length === 0);
      centre.setAttribute('aria-label', actionsText());
      if (isOpen) {
        if (list.length < 2) close({ fast: true });
        else applyLayout();
      }
    }

    centre.addEventListener('click', toggle);
    backdrop.addEventListener('click', () => close());
    // A tap on an item closes the menu and runs the item (its own click runs first, at the button).
    host.addEventListener('click', (e) => {
      if (isOpen && e.target.closest && e.target.closest('.radial-on')) close();
    });
    doc.addEventListener('keydown', (e) => {
      if (isOpen && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close({ focus: true }); }
    }, true);
    host.addEventListener('keydown', (e) => {
      if (!isOpen) return;
      const all = [centre, ...list];
      const at = all.indexOf(doc.activeElement);
      if (at < 0) return;
      let to = null;
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') to = all[(at + 1) % all.length];
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') to = all[(at - 1 + all.length) % all.length];
      else if (e.key === 'Home') to = list[0];
      else if (e.key === 'End') to = list[list.length - 1];
      if (!to) return;
      e.preventDefault();
      to.focus({ preventScroll: true });
    });
    win.addEventListener('resize', () => { if (isOpen) applyLayout(); });

    sync(opts.buttons || []);
    return { sync, open, close, toggle, isOpen: () => isOpen, centre, backdrop };
  }

  const api = { attach, layout };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.VLRadial = api;
})(typeof window !== 'undefined' ? window : globalThis);
