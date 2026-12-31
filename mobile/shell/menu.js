// What the shell asks the player: the menu, questions, haptics, sharing. The menu and the questions are always in
// the app's design (public/dialog.js); haptics and sharing use the system's controls first (native.ui, see native.js).
// The scanner is not here.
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
    menu: (o) => window.vlMenu(o),
    async confirm(text, o) { return (await askDialog(text, o)).yes; },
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
