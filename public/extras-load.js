// Loads the card search (styles and scripts) on first use and opens it. VL.cards is the small door to it:
//   VL.cards.open(opts) -> Promise<boolean>   true when the sheet opened, false when loading failed
//   VL.cards.close(), VL.cards.isOpen(), VL.cards.update(state)   tell the open sheet the new state
// Loaded after common.js. A failed load leaves nothing behind, so opening can be tried again.
// Without the files (no internet, an old server) only this file is there and nothing breaks.
(function (root) {
  'use strict';

  const CSS = '/extras/cards.css';
  // The keyword explanations load with the sheet; one of them failing loses only its
  // words, the sheet itself still opens (see OPTIONAL in ensureLoaded).
  const KEYWORDS = ['/extras/keywords-1.js', '/extras/keywords-2.js', '/extras/keywords-3.js', '/extras/keywords-4.js'];
  const SCRIPTS = ['/extras/source.js', '/extras/texts.js', ...KEYWORDS, '/extras/cards.js'];
  const OPTIONAL = new Set(KEYWORDS);
  const done = new Set(); // the files that loaded; a failed one is not in here and is tried again
  const els = {}; // url -> its link or script element, so a useless one can go again
  let loading = null; // the load that is running, shared by all open() calls

  function doc() {
    return (typeof document !== 'undefined' && document) || root.document || null;
  }

  // The shared read (window.VLCardSource, from source.js): loaded by both
  // lanes below, but only once on the page.
  function sourceThere() {
    const s = root.VLCardSource;
    return !!(s && typeof s.search === 'function' && typeof s.card === 'function' && typeof s.image === 'function');
  }

  // The sheet itself (window.VLCards, from cards.js), or null when it is not there.
  function sheet() {
    const s = root.VLCards;
    return s && typeof s.open === 'function' ? s : null;
  }

  function headOf(d) {
    if (!d) return null;
    if (d.head) return d.head;
    if (typeof d.getElementsByTagName === 'function') {
      const heads = d.getElementsByTagName('head');
      if (heads && heads[0]) return heads[0];
    }
    return d.documentElement || d.body || null;
  }

  // Loads one file (a stylesheet or a script); resolves to true or false, never rejects.
  function loadOne(url, tag, set) {
    return new Promise((resolve) => {
      const d = doc();
      const head = headOf(d);
      if (!d || typeof d.createElement !== 'function' || !head || typeof head.appendChild !== 'function') return resolve(false);
      let finished = false;
      const finish = (ok) => {
        if (finished) return;
        finished = true;
        if (!ok && els[url] && typeof els[url].remove === 'function') els[url].remove();
        if (!ok && els[url] === el) delete els[url];
        resolve(ok);
      };
      const el = d.createElement(tag);
      els[url] = el;
      set(el);
      if (typeof el.addEventListener === 'function') {
        el.addEventListener('load', () => finish(true));
        el.addEventListener('error', () => finish(false));
      } else {
        el.onload = () => finish(true);
        el.onerror = () => finish(false);
      }
      try {
        head.appendChild(el);
      } catch (e) {
        finish(false);
      }
    });
  }

  const loadCss = () => loadOne(CSS, 'link', (el) => { el.rel = 'stylesheet'; el.href = CSS; });
  const loadScript = (src) => loadOne(src, 'script', (el) => { el.src = src; });

  // Loads what is still missing, in order (the texts before the sheet). The sheet counts as there
  // only when it really offers open(); scripts without it are taken out again for the next try.
  async function ensureLoaded() {
    if (sheet()) {
      done.add(CSS);
      SCRIPTS.forEach((src) => done.add(src));
      return true;
    }
    if (!done.has(CSS)) {
      if (!(await loadCss())) return false;
      done.add(CSS);
    }
    for (const src of SCRIPTS) {
      if (done.has(src)) continue;
      if (src === '/extras/source.js' && sourceThere()) { done.add(src); continue; }
      if (!(await loadScript(src))) {
        if (OPTIONAL.has(src)) continue; // without these words the sheet still opens
        return false;
      }
      done.add(src);
    }
    if (!sheet()) {
      for (const src of SCRIPTS) {
        done.delete(src);
        if (els[src] && typeof els[src].remove === 'function') els[src].remove();
        delete els[src];
      }
      return false;
    }
    return true;
  }

  // One load at a time: a second tap while loading waits for the same load.
  function loadOnce() {
    if (!loading) {
      loading = ensureLoaded().then((ok) => { loading = null; return ok; }, () => { loading = null; return false; });
    }
    return loading;
  }

  async function open(opts) {
    if (!(await loadOnce())) return false;
    const s = sheet();
    if (!s) return false;
    try {
      return !!s.open(opts);
    } catch (e) {
      return false;
    }
  }

  function close() {
    const s = root.VLCards;
    try {
      if (s && typeof s.close === 'function') s.close();
    } catch (e) { /* nothing to close */ }
  }

  function isOpen() {
    const s = root.VLCards;
    try {
      return !!(s && typeof s.isOpen === 'function' && s.isOpen());
    } catch (e) {
      return false;
    }
  }

  // Tells the sheet the newest page state, so its action can relabel (Show/Hide, off).
  function update(state) {
    const s = root.VLCards;
    try {
      if (s && typeof s.update === 'function') s.update(state);
    } catch (e) { /* the sheet needs no state to stay open */ }
  }

  const api = { open, close, isOpen, update };

  // The same door for Planechase (planes.js): its styles and script load on first use only, and
  // load() brings them in without opening the sheet (the dashboard and the dice groups need the
  // helpers). A failed load leaves nothing behind, so it can be tried again.
  const PLANES_CSS = '/extras/planes.css';
  const PLANES_SCRIPTS = ['/extras/source.js', '/extras/planes.js'];
  const planesDone = new Set();
  let planesLoading = null;

  function planesSheetApi() {
    const s = root.VLPlanes;
    return s && (typeof s.attachDash === 'function' || typeof s.open === 'function') ? s : null;
  }

  async function ensurePlanesLoaded() {
    if (planesSheetApi()) {
      planesDone.add(PLANES_CSS);
      PLANES_SCRIPTS.forEach((src) => planesDone.add(src));
      return true;
    }
    if (!planesDone.has(PLANES_CSS)) {
      if (!(await loadOne(PLANES_CSS, 'link', (el) => { el.rel = 'stylesheet'; el.href = PLANES_CSS; }))) return false;
      planesDone.add(PLANES_CSS);
    }
    for (const src of PLANES_SCRIPTS) {
      if (planesDone.has(src)) continue;
      if (src === '/extras/source.js' && sourceThere()) { planesDone.add(src); continue; }
      if (!(await loadScript(src))) return false;
      planesDone.add(src);
    }
    if (!planesSheetApi()) {
      for (const src of PLANES_SCRIPTS) {
        planesDone.delete(src);
        if (els[src] && typeof els[src].remove === 'function') els[src].remove();
        delete els[src];
      }
      return false;
    }
    return true;
  }

  function loadPlanesOnce() {
    if (!planesLoading) {
      planesLoading = ensurePlanesLoaded().then((ok) => { planesLoading = null; return ok; }, () => { planesLoading = null; return false; });
    }
    return planesLoading;
  }

  async function openPlanes(opts) {
    if (!(await loadPlanesOnce())) return false;
    const s = planesSheetApi();
    if (!s) return false;
    try {
      return !!s.open(opts);
    } catch (e) {
      return false;
    }
  }

  function closePlanes() {
    const s = root.VLPlanes;
    try {
      if (s && typeof s.close === 'function') s.close();
    } catch (e) { /* nothing to close */ }
  }

  function isPlanesOpen() {
    const s = root.VLPlanes;
    try {
      return !!(s && typeof s.isOpen === 'function' && s.isOpen());
    } catch (e) {
      return false;
    }
  }

  function updatePlanes(input) {
    const s = root.VLPlanes;
    try {
      if (s && typeof s.update === 'function') s.update(input);
    } catch (e) { /* the sheet needs no state to stay open */ }
  }

  const planesApi = { open: openPlanes, close: closePlanes, isOpen: isPlanesOpen, update: updatePlanes, load: loadPlanesOnce };

  // VL comes from common.js (a script-wide const there); on a page without it, make the object here.
  const vl = typeof VL !== 'undefined' && VL && typeof VL === 'object' ? VL : null;
  const host = vl || root.VL || (root.VL = {});
  host.cards = api;
  host.planes = planesApi;
  if (root.VL !== host) root.VL = host;

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
