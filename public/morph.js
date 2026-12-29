// Updates a part of a page without replacing it: only what differs is changed, so the focus, an open picker,
// a half typed value and the scroll position stay. No dependency.
//   VLMorph(el, html)          makes the content of el look like html
//   VLSet(el, prop, value)     sets one property of a fixed element, e.g. VLSet($('setLife'), 'value', 40)
//
// Rules for the html given to VLMorph:
//   data-key="…"   on every row that can move, appear or go. Unique among its siblings. Without a key an element is
//                  matched by its place, with the same tag, id, name and type.
//   data-own       on an element that other code fills (e.g. data-turn-timer): it is left alone after it was made.
//   value, checked, selected: the page's state. An input without a value attribute, and a select without a
//                  selected option, belong to the user: what was typed or picked there stays.
//   details[open], aria-expanded and the like come from the html too, so keep them in a variable of the module.
// The content of el belongs to VLMorph alone: do not change it with innerHTML. A row with the focus that goes away
// takes the focus with it, the caller moves it on.
//
// The field with the focus keeps its value and options. When it loses the focus it gets the newest state. After a
// change by the user this waits for CHANGE_MS, so that the server's answer comes first; a change the server
// refused is taken back then.
(function () {
  const CHANGE_MS = 1000;
  const focused = (el) => el === document.activeElement;

  // Runs again() once a field inside el (or el itself) is free: after it lost the focus, or some time after a change.
  function whenFree(el, again) {
    let changed = -Infinity;
    el.addEventListener('change', () => { changed = Date.now(); setTimeout(again, CHANGE_MS); });
    el.addEventListener('focusout', () => { if (Date.now() - changed >= CHANGE_MS) setTimeout(again, 0); });
  }

  // ---------- one element

  function attributes(o, w) {
    // A field that was not typed in yet shows its value attribute, so that waits too.
    const skip = (name) => (name === 'value' && o.nodeName === 'INPUT' && focused(o)) || (name === 'open' && o.nodeName === 'DIALOG');
    for (const { name, value } of [...w.attributes]) if (!skip(name) && o.getAttribute(name) !== value) o.setAttribute(name, value);
    for (const { name } of [...o.attributes]) if (!skip(name) && !w.hasAttribute(name)) o.removeAttribute(name);
  }

  const optionList = (sel) => JSON.stringify([...sel.options].map((x) => [x.value, x.text, x.disabled, x.parentNode.label || '']));

  function select(o, w) {
    if (focused(o)) return;
    const picked = w.querySelector('option[selected]') ? w.selectedIndex : -1;
    if (optionList(o) !== optionList(w)) {
      const before = o.value;
      o.replaceChildren(...w.childNodes);
      if (picked < 0 && [...o.options].some((x) => x.value === before)) o.value = before;
    }
    if (picked >= 0 && o.selectedIndex !== picked) o.selectedIndex = picked;
  }

  function element(o, w) {
    if (o.hasAttribute('data-own') || w.hasAttribute('data-own')) return;
    if (o.nodeName === 'svg' && o.isEqualNode(w)) return; // avatars: large, and mostly the same
    attributes(o, w);
    if (o.nodeName === 'INPUT') {
      if (o.type === 'checkbox' || o.type === 'radio') {
        if (o.checked !== w.defaultChecked) o.checked = w.defaultChecked;
      } else if (w.hasAttribute('value') && !focused(o) && o.value !== w.value) o.value = w.value;
    } else if (o.nodeName === 'TEXTAREA') {
      if ((w.defaultValue || o.defaultValue) && !focused(o) && o.value !== w.defaultValue) o.value = o.defaultValue = w.defaultValue;
    } else if (o.nodeName === 'SELECT') select(o, w);
    else children(o, w);
  }

  // ---------- the children of one element

  const keyOf = (n) => (n.nodeType === 1 ? n.getAttribute('data-key') : null);
  function alike(o, w) {
    if (o.nodeName !== w.nodeName) return false;
    if (o.nodeType !== 1) return true;
    return o.id === w.id && o.getAttribute('name') === w.getAttribute('name') && o.getAttribute('type') === w.getAttribute('type');
  }

  function children(parent, want) {
    const keyed = new Map();
    const plain = [];
    for (const n of parent.childNodes) if (keyOf(n) !== null) keyed.set(keyOf(n), n); else plain.push(n);
    let at = 0; // the plain nodes before it are used or skipped
    const pairs = [...want.childNodes].map((w) => {
      const key = keyOf(w);
      let o;
      if (key !== null) {
        o = keyed.get(key);
        if (o && o.nodeName !== w.nodeName) o = undefined;
        if (o) keyed.delete(key);
      } else {
        const i = plain.findIndex((n, j) => j >= at && alike(n, w));
        if (i >= 0) { o = plain[i]; at = i + 1; }
      }
      return [o || w, o && w];
    });
    const next = pairs.map(([n]) => n);
    const used = new Set(next);
    for (const n of [...parent.childNodes]) if (!used.has(n)) n.remove();
    // Put in order from both sides of the node with the focus: moving that one would take the focus away.
    const hold = next.findIndex((n) => n.parentNode === parent && n.contains(document.activeElement));
    let after = null;
    for (let i = next.length - 1; i >= 0; i--) {
      if (i !== hold && (next[i].parentNode !== parent || next[i].nextSibling !== after)) parent.insertBefore(next[i], after);
      after = next[i];
    }
    for (const [o, w] of pairs) {
      if (!w) continue;
      if (o.nodeType === 1) element(o, w);
      else if (o.nodeValue !== w.nodeValue) o.nodeValue = w.nodeValue;
    }
  }

  // ---------- the two calls

  const shown = new WeakMap(); // el -> { html }, the newest html it was given
  function VLMorph(el, html) {
    const patch = () => {
      const tpl = document.createElement('template');
      tpl.innerHTML = shown.get(el).html;
      children(el, tpl.content);
    };
    if (!shown.has(el)) {
      shown.set(el, {});
      whenFree(el, patch);
    }
    const last = shown.get(el);
    if (last.html === html) return;
    last.html = html;
    patch();
  }

  const values = new WeakMap(); // el -> { prop: newest value }, for value and checked
  function VLSet(el, prop, value) {
    const write = (name, v) => {
      if (name === 'value') { if (!focused(el) && el.value !== String(v)) el.value = v; } else if (el[name] !== v) el[name] = v;
    };
    if (prop === 'value' || prop === 'checked') {
      if (!values.has(el)) {
        const newest = {};
        values.set(el, newest);
        whenFree(el, () => { for (const name of Object.keys(newest)) write(name, newest[name]); });
      }
      if (prop === 'value' && value == null) value = '';
      values.get(el)[prop] = value;
    }
    write(prop, value);
  }

  window.VLMorph = VLMorph;
  window.VLSet = VLSet;
})();
