// What the shell asks the player: the menu, questions, haptics, sharing. The system's own controls come first
// (native.ui, see native.js), without them or when a call fails the web version is used. The scanner is not here.
//   menu({ items: [{ id, label, icon }], current, cancel, anchor }): resolves to the id, null when cancelled
//   confirm(text, { yes, no, danger }): resolves to true or false
//   haptic('tap' | 'press' | 'alert')
//   share({ url, title, anchor }): resolves to 'shared', 'cancelled', 'copied' (to the clipboard) or 'failed'
window.FortyfallUi = (function () {
  'use strict';

  const VIBRATION = { tap: 12, press: 25, alert: [80, 60, 80] };

  // Calls the system's control, else (none, or it rejects) the web version.
  async function native(name, options, web) {
    const { ui } = window.FortyfallNative;
    if (!ui) return web();
    try {
      return await ui[name](options);
    } catch (e) {
      return web();
    }
  }

  // The sheet at the bottom edge. Cancel is an entry like the others.
  function webMenu({ items, current, cancel }) {
    return new Promise((resolve) => {
      const dlg = document.getElementById('menu');
      const list = dlg.querySelector('[role="menu"]');
      const done = (id) => { dlg.close(); resolve({ id }); };
      list.replaceChildren(...[...items, { id: '', label: cancel, icon: 'chevron' }].map(({ id, label, icon }) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'sheet-item';
        b.setAttribute('role', 'menuitem');
        b.dataset.id = id;
        b.innerHTML = window.VL.icon(icon) + (id && id === current ? '<span aria-hidden="true">✓</span>' : '');
        b.append(label);
        if (id && id === current) b.setAttribute('aria-current', 'page');
        b.onclick = () => done(id || null);
        return b;
      }));
      const buttons = [...list.children];
      dlg.onkeydown = (e) => {
        const at = buttons.indexOf(document.activeElement);
        const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: buttons.length - 1 }[e.key];
        if (to === undefined) return;
        e.preventDefault();
        buttons[(to + buttons.length) % buttons.length].focus();
      };
      // Outside the sheet a click hits the dialog itself, but so does one on its own edge.
      dlg.onclick = (e) => {
        const r = dlg.getBoundingClientRect();
        if (e.target === dlg && (e.clientY < r.top || e.clientX < r.left || e.clientX > r.right)) done(null);
      };
      // Escape and the back button. The event of the menu before can come late, when this one is open already.
      dlg.onclose = () => { if (!dlg.open) resolve({ id: null }); };
      dlg.showModal();
      (list.querySelector('[aria-current]') || buttons[0]).focus();
    });
  }

  // The question of the pages (public/dialog.js), with ids for the shell.
  async function askDialog(text, { yes, no, danger }) {
    const answer = window.vlConfirm(text, { ok: yes, cancel: no, danger: !!danger });
    const dlg = document.body.lastElementChild;
    dlg.id = 'dialog';
    dlg.querySelector('.vl-dialog-text').id = 'dlgText';
    dlg.setAttribute('aria-labelledby', 'dlgText');
    dlg.querySelector('[data-answer="yes"]').id = 'dlgYes';
    dlg.querySelector('[data-answer="no"]').id = 'dlgNo';
    return { yes: await answer };
  }

  async function webShare({ url, title }) {
    if (navigator.share) {
      try {
        await navigator.share({ url, title });
        return 'shared';
      } catch (e) {
        if (e && e.name === 'AbortError') return 'cancelled';
      }
    }
    try {
      await navigator.clipboard.writeText(url); // not there on a plain http page
      return 'copied';
    } catch (e) {
      return 'failed';
    }
  }

  return {
    async menu(o) {
      const items = o.items.map(({ id, label }) => ({ id, label }));
      return (await native('menu', { ...o, items }, () => webMenu(o))).id || null;
    },
    async confirm(text, o) {
      return (await native('confirm', { text, yes: o.yes, no: o.no }, () => askDialog(text, o))).yes;
    },
    haptic(kind) {
      native('haptic', { kind }, () => {
        // Browsers block (and log) vibration before the first tap.
        const ua = navigator.userActivation;
        if (navigator.vibrate && VIBRATION[kind] && (!ua || ua.hasBeenActive)) navigator.vibrate(VIBRATION[kind]);
      });
    },
    async share(o) {
      const r = await native('share', o, () => webShare(o));
      return typeof r === 'string' ? r : r.shared ? 'shared' : 'cancelled';
    },
  };
})();
