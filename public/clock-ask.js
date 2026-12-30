// The question when the time limit is up and the five extra turns are over with no winner (VL.clockAsk): keep playing
// or end the game as a draw. The console asks, and a phone or the table where all players sit on this device (or the
// phone that hosts). Only a visible page asks; each game is asked once here, Esc closes the question on this device only.
(() => {
  const t = I18N.t;
  const POLL = 250;
  let state = null; // the state the page shows, null when no game runs
  let dev = null; // { all: everybody sits here, answer(goOn, cb), offset(): server clock − local clock }
  let seen = null; // the game (round) the question was shown for
  let box = null; // the open dialog

  const hosting = () => {
    const shell = VL.shell();
    return !!(shell && shell.hosting && shell.hosting());
  };

  function open() {
    const d = document.createElement('dialog');
    d.className = 'vl-dialog';
    d.setAttribute('role', 'alertdialog');
    d.setAttribute('aria-labelledby', 'clockAskTitle');
    d.innerHTML = '<div class="vl-dialog-box">'
      + `<h2 id="clockAskTitle" class="vl-dialog-text">${VL.esc(t('clock.askTitle'))}</h2>`
      + `<p class="vl-dialog-text">${VL.esc(t('clock.askText'))}</p>`
      + '<p class="error" role="alert"></p>'
      + '<div class="vl-dialog-actions">'
      + `<button type="button" class="btn primary" data-answer="on">${VL.esc(t('clock.goOn'))}</button>`
      + `<button type="button" class="btn primary" data-answer="off">${VL.esc(t('clock.end'))}</button>`
      + '</div></div>';
    const error = d.querySelector('.error');
    d.querySelectorAll('[data-answer]').forEach((b) => {
      b.onclick = () => dev.answer(b.dataset.answer === 'on', (r) => {
        if (r && r.ok) close(); // the state that follows closes it anyway
        else error.textContent = I18N.err(r);
      });
    });
    d.addEventListener('close', () => d.remove());
    document.body.appendChild(d);
    d.showModal();
    box = d;
  }
  function close() {
    if (box) box.close();
    box = null;
  }

  // Runs every POLL ms: time passes without state updates, so the question can fall due on its own.
  function check() {
    if (!state || !dev || !VL.clockAsk(state, Date.now() + dev.offset())) {
      seen = null;
      close();
      return;
    }
    if (box && box.open) return;
    if (seen === state.round || (!dev.all && !hosting())) return;
    if (document.visibilityState !== 'visible' || VL.topDialog()) return; // another dialog is answered first
    seen = state.round;
    open();
  }

  // st: the state while a game runs, else null. d: see dev above.
  function sync(st, d) {
    state = st;
    dev = d;
    check();
  }

  setInterval(check, POLL);
  window.VLClockAsk = { sync };
})();
