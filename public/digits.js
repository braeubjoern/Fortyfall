'use strict';
// Digit wheels for number fields on touch screens. Only with a coarse pointer (a finger): with a mouse nothing changes.
//   VLDigits.attach([{ input, label: () => '…', digits: 2, empty: false, zero: () => '…' }], { title, help, preview })
//   VLDigits.sync()   redraws the tiles from the inputs (after their values or disabled state changed)
// A field with `empty` and a `zero` function: while the value is 0 the button shows the word the function returns instead of
// tiles. Each input gets a button beside it that shows its digits as tiles; the input itself is hidden. A tap opens a dialog at the
// bottom of the screen with one wheel per digit. Swipe up/down or tap above/below a digit, or use the arrow keys or type a
// digit. Escape, the back button (VL.closeLayer) and a tap beside the dialog cancel. Apply writes the numbers into the inputs
// (clamped to min/max; empty: 0 means '') and fires one change event per input whose value changed.
(function () {
  const groups = [];
  let count = 0;
  const STEP = 22; // px of finger movement per digit

  const coarse = () => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  const text = (f) => (typeof f === 'function' ? f() : (f || ''));
  // A key that is missing from public/i18n.js is reported, not added.
  const tr = (key, params) => {
    if (!window.I18N) return key;
    const s = I18N.t(key, params);
    if (s === key) console.warn(`missing i18n key: ${key}`);
    return s;
  };
  const el = (tag, cls, txt) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (txt !== undefined) e.textContent = txt;
    return e;
  };
  const bound = (s, dflt) => (s === '' || s == null || !Number.isFinite(Number(s)) ? dflt : Number(s));

  // The number an input shows, as the wheels read it: '' is 0, the range is 0 to 10^digits - 1.
  function readValue(f) {
    const raw = f.input.value.trim();
    const n = raw === '' ? 0 : Math.round(Number(raw));
    return Number.isFinite(n) ? Math.min(Math.pow(10, f.digits) - 1, Math.max(0, n)) : 0;
  }

  // Tiles: the leading zeros are dimmed, the last digit never.
  function tilesHtml(f, v) {
    const s = String(v).padStart(f.digits, '0');
    let lead = true;
    return [...s].map((ch, i) => {
      const dim = lead && ch === '0' && i < s.length - 1;
      if (ch !== '0') lead = false;
      return `<span class="dig-tile${dim ? ' dim' : ''}">${ch}</span>`;
    }).join('');
  }

  function sync() {
    for (const g of groups) {
      for (const f of g.fields) {
        const v = readValue(f);
        f.button.disabled = f.input.disabled;
        const word = f.empty && v === 0 && typeof f.zero === 'function' ? text(f.zero) : null;
        if (word !== null) {
          f.button.replaceChildren(el('span', 'dig-word', word));
          f.button.setAttribute('aria-label', `${text(f.label)}: ${word}`);
        } else {
          f.button.innerHTML = tilesHtml(f, v);
          f.button.setAttribute('aria-label', `${text(f.label)}: ${v}`);
        }
      }
    }
  }

  function attach(fields, opts) {
    if (!coarse() || !fields || !fields.length) return;
    opts = opts || {};
    const g = { fields: fields.map((f) => ({ ...f, digits: Math.max(1, f.digits || 2) })), opts };
    for (const f of g.fields) {
      const btn = el('button', 'dig-btn');
      btn.type = 'button';
      btn.addEventListener('click', () => open(g));
      f.input.classList.add('dig-hidden');
      f.input.tabIndex = -1;
      f.input.setAttribute('aria-hidden', 'true'); // the button says the number
      if (f.input.hasAttribute('aria-describedby')) btn.setAttribute('aria-describedby', f.input.getAttribute('aria-describedby'));
      // A tap on the label would put the keyboard on the hidden field: it opens the wheels instead.
      for (const label of f.input.labels || []) {
        label.addEventListener('click', (e) => {
          e.preventDefault();
          if (btn.disabled) return;
          btn.focus();
          open(g);
        });
      }
      f.input.insertAdjacentElement('afterend', btn);
      f.button = btn;
    }
    groups.push(g);
    sync();
  }

  function write(g, vals, initial) {
    g.fields.forEach((f, fi) => {
      if (vals[fi] === initial[fi]) return; // only the fields that were turned
      let str;
      if (f.empty && vals[fi] === 0) str = '';
      else str = String(Math.min(bound(f.input.max, Infinity), Math.max(bound(f.input.min, -Infinity), vals[fi])));
      if (str === f.input.value) return;
      f.input.value = str;
      f.input.dispatchEvent(new Event('change', { bubbles: true }));
    });
  }

  function open(g) {
    if (document.querySelector('dialog.dig-sheet[open]')) return;
    const uid = ++count;
    const vals = g.fields.map(readValue);
    const initial = vals.slice();
    const prevFocus = document.activeElement;
    const dlg = el('dialog', 'vl-dialog dig-sheet');
    const box = el('div', 'vl-dialog-box dig-box');
    const title = el('h2', 'dig-title', text(g.opts.title));
    title.id = `digTitle${uid}`;
    dlg.setAttribute('aria-labelledby', title.id);
    box.append(title);
    if (g.opts.help) box.append(el('p', 'dig-help', text(g.opts.help)));

    const fieldsEl = el('div', 'dig-fields');
    const wheels = [];
    g.fields.forEach((f, fi) => {
      const field = el('div', 'dig-field');
      const label = el('p', 'dig-label', text(f.label));
      label.id = `digLabel${uid}-${fi}`;
      const row = el('div', 'dig-wheels');
      row.setAttribute('role', 'group');
      row.setAttribute('aria-labelledby', label.id);
      for (let p = 0; p < f.digits; p++) {
        const w = { fi, p, digits: f.digits, el: el('div', 'dig-wheel'), up: el('span', 'dig-up'), cur: el('span', 'dig-cur'), down: el('span', 'dig-down') };
        w.el.setAttribute('role', 'spinbutton');
        w.el.setAttribute('aria-valuemin', '0');
        w.el.setAttribute('aria-valuemax', '9');
        w.el.setAttribute('aria-label', tr('dig.place', { label: text(f.label), n: p + 1, of: f.digits }));
        w.el.tabIndex = 0;
        w.el.append(w.up, w.cur, w.down);
        wheels.push(w);
        row.append(w.el);
      }
      field.append(label, row);
      fieldsEl.append(field);
    });
    box.append(fieldsEl);
    const preview = g.opts.preview ? el('p', 'dig-preview') : null;
    if (preview) box.append(preview);

    const digitOf = (fi, p) => {
      const k = Math.pow(10, g.fields[fi].digits - 1 - p);
      return Math.floor(vals[fi] / k) % 10;
    };
    const setDigit = (w, d) => {
      const k = Math.pow(10, w.digits - 1 - w.p);
      vals[w.fi] += (d - digitOf(w.fi, w.p)) * k;
      render();
    };
    const step = (w, delta) => setDigit(w, (digitOf(w.fi, w.p) + delta + 10) % 10);
    const render = () => {
      for (const w of wheels) {
        const d = digitOf(w.fi, w.p);
        w.cur.textContent = String(d);
        w.up.textContent = String((d + 9) % 10);
        w.down.textContent = String((d + 1) % 10);
        w.el.setAttribute('aria-valuenow', String(d));
      }
      if (preview) preview.innerHTML = g.opts.preview(vals.slice());
    };

    for (const w of wheels) {
      let drag = null;
      w.el.addEventListener('pointerdown', (e) => {
        if (e.button) return;
        drag = { id: e.pointerId, y: e.clientY, start: e.clientY, moved: false, acc: 0 };
        w.el.setPointerCapture(e.pointerId);
      });
      w.el.addEventListener('pointermove', (e) => {
        if (!drag || e.pointerId !== drag.id) return;
        drag.acc += drag.y - e.clientY; // up is positive: the digit below comes up
        drag.y = e.clientY;
        if (Math.abs(e.clientY - drag.start) > 8) drag.moved = true;
        while (drag.acc >= STEP) { drag.acc -= STEP; step(w, 1); }
        while (drag.acc <= -STEP) { drag.acc += STEP; step(w, -1); }
      });
      const end = (e) => {
        if (!drag || e.pointerId !== drag.id) return;
        if (e.type === 'pointerup' && !drag.moved) {
          const r = w.cur.getBoundingClientRect();
          if (e.clientY < r.top) step(w, -1); // the digit above
          else if (e.clientY > r.bottom) step(w, 1); // the digit below
        }
        drag = null;
      };
      w.el.addEventListener('pointerup', end);
      w.el.addEventListener('pointercancel', end);
      w.el.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowUp') step(w, 1);
        else if (e.key === 'ArrowDown') step(w, -1);
        else if (/^[0-9]$/.test(e.key)) {
          setDigit(w, Number(e.key));
          const next = wheels[wheels.indexOf(w) + 1];
          if (next) next.el.focus();
        } else return;
        e.preventDefault();
      });
    }

    const actions = el('div', 'vl-dialog-actions');
    const cancel = el('button', 'btn', tr('dlg.cancel'));
    const apply = el('button', 'btn primary', tr('dig.apply'));
    cancel.type = apply.type = 'button';
    cancel.onclick = () => dlg.close();
    apply.onclick = () => {
      write(g, vals, initial);
      sync();
      dlg.close();
    };
    actions.append(cancel, apply);
    box.append(actions);
    dlg.append(box);

    // The page's own Escape handlers must not see this key; the dialog still closes (cancel).
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      dlg.close();
    };
    // A press that began in the box does not count as a tap beside it.
    VL.onBackdrop(dlg, () => dlg.close());
    dlg.addEventListener('close', () => {
      document.removeEventListener('keydown', onKey, true);
      dlg.remove();
      if (prevFocus && prevFocus.focus) prevFocus.focus();
    });
    document.addEventListener('keydown', onKey, true);
    document.body.append(dlg);
    render();
    dlg.showModal();
    if (wheels[0]) wheels[0].el.focus({ preventScroll: true });
  }

  window.VLDigits = { attach, sync };
})();
