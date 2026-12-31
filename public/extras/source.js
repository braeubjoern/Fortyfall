// The one read for the card extras (cards.js, cast.js, planes.js): the search,
// one card and the pictures. On a server these are the routes under
// /api/cards/... that the extras asked before. When the game runs in the
// phone app (VL.pageState.app, also on the pages of other phones in the
// network) the same reads go over the page's socket (VL.pageSocket) to the
// host instead: 'cards:search', 'cards:card' and 'cards:image', each with an
// answer. Loaded before the three extras wherever they load; in Node the
// same file is required there.
(function (root) {
  'use strict';

  const textOf = (v) => (v == null ? '' : String(v));
  const pending = new WeakMap(); // img element -> { key, token, done }

  // VL comes from common.js (loaded by every page before the extras); the
  // pages keep their newest state and their socket on it.
  function vl() {
    const own = typeof VL !== 'undefined' ? VL : null;
    return own && typeof own === 'object' ? own : (root.VL && typeof root.VL === 'object' ? root.VL : null);
  }

  function isApp() {
    const v = vl();
    return !!(v && v.pageState && v.pageState.app);
  }

  function socketOf() {
    const v = vl();
    const s = v && v.pageSocket;
    return s && typeof s.emit === 'function' ? s : null;
  }

  function aborted() {
    const e = new Error('Aborted');
    e.name = 'AbortError';
    return e;
  }

  async function jsonOf(res, path) {
    if (!res || res.ok === false) throw new Error(`Cards: ${path} (${res ? res.status : 'no answer'})`);
    return res.json();
  }

  // One socket read with its answer. An abort drops the wait at once (the
  // answer may still come; settled promises ignore it, as the callers'
  // newest-run checks do).
  function ask(event, data, signal) {
    return new Promise((resolve, reject) => {
      const socket = socketOf();
      if (!socket) return reject(new Error('Cards: no socket'));
      if (signal && signal.aborted) return reject(aborted());
      let done = false;
      const onAbort = () => {
        if (done) return;
        done = true;
        reject(aborted());
      };
      if (signal && typeof signal.addEventListener === 'function') {
        signal.addEventListener('abort', onAbort, { once: true });
      }
      socket.emit(event, data, (answer) => {
        if (signal && typeof signal.removeEventListener === 'function') {
          signal.removeEventListener('abort', onAbort);
        }
        if (done) return;
        done = true;
        if (answer && answer.error) reject(new Error(String(answer.error)));
        else resolve(answer);
      });
    });
  }

  async function search(q, signal) {
    if (isApp()) return ask('cards:search', { q: textOf(q) }, signal);
    return jsonOf(await fetch('/api/cards/search?q=' + encodeURIComponent(textOf(q)), { signal }), '/api/cards/search');
  }

  async function card(id, signal) {
    if (isApp()) return ask('cards:card', { id: textOf(id) }, signal);
    return jsonOf(await fetch('/api/cards/card/' + encodeURIComponent(textOf(id)), { signal }), '/api/cards/card');
  }

  // The picture address on a server (the HTML of the extras builds it there).
  function imageUrl(cardId, faceIndex) {
    if (!textOf(cardId)) return '';
    return `/api/cards/image/${encodeURIComponent(textOf(cardId))}/${encodeURIComponent(textOf(faceIndex == null ? 0 : faceIndex))}`;
  }

  // A picture that cannot come: an error event on the element, so the
  // listener of the container answers with its fallback (the small line in
  // the sheet, the face text on the dashboard) as with a failed load today.
  function pictureFailed(img) {
    if (typeof Event === 'function' && img && typeof img.dispatchEvent === 'function') {
      try {
        img.dispatchEvent(new Event('error', { bubbles: true, cancelable: true }));
        return;
      } catch (e) { /* fall through to taking the element away */ }
    }
    if (img && typeof img.remove === 'function') img.remove();
  }

  // Fills img with the picture of one face. On a server the address stands at
  // once (as the HTML set it before); in the app the host answers with the
  // picture itself, and until then the box of the element keeps its space.
  // A changed or closed card never gets the picture of the old one: the
  // token of the element is replaced by every call with another face, and a
  // disconnected element is left alone.
  function image(img, id, face) {
    if (!img) return;
    const at = face == null ? 0 : face;
    const key = `${textOf(id)}/${textOf(at)}`;
    const there = pending.get(img);
    if (there && there.key === key) return; // already asked, or already there
    const token = {};
    pending.set(img, { key, token, done: false });
    if (!isApp()) {
      pending.set(img, { key, token, done: true });
      img.src = imageUrl(id, at);
      return;
    }
    const socket = socketOf();
    if (!socket) {
      pending.delete(img);
      pictureFailed(img);
      return;
    }
    socket.emit('cards:image', { id: textOf(id), face: at }, (answer) => {
      const now = pending.get(img);
      if (!now || now.token !== token) return; // a newer picture owns the element
      if (img.isConnected === false) return; // the card changed or closed meanwhile
      pending.set(img, { key, token, done: true });
      if (answer && typeof answer.src === 'string' && answer.src) img.src = answer.src;
      else pictureFailed(img);
    });
  }

  const api = { search, card, image, imageUrl, isApp };

  root.VLCardSource = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
