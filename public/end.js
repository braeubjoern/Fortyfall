// The end of a game on a phone and on the table: who won, the recap (recap.js) and the way out. Opens once per won game
// and closes when the game goes on (Undo, a new game). play.js and table.js tell it every state.
(() => {
  const DELAY = 900; // the last taps on the life buttons must not hit a button of the dialog
  const t = I18N.t;
  const box = document.getElementById('endSheet');
  const body = document.getElementById('endBody');
  const menu = document.getElementById('endMenu');
  const again = document.getElementById('endAgain');
  const quit = document.getElementById('endQuit');
  const error = document.getElementById('endError');
  let state = null; // of a won game, else null
  let device = {}; // see sync
  let seen = null; // the won game it has opened for
  let timer = null;

  // The way to the start screen of the app, null in a browser: there is no menu to go to.
  const home = () => {
    const shell = VL.shell();
    if (shell) return shell.home || null;
    return VL.inServerView ? () => { location.href = 'fortyfall-app://leave'; } : null;
  };

  function draw() {
    const html = `<div class="win-name">${VLRecap.winnerHtml(state)}</div><div class="recap">${VLRecap.html(state)}</div>`;
    if (body.dataset.html !== html) { body.dataset.html = html; body.innerHTML = html; }
    const shell = VL.shell();
    menu.classList.toggle('hidden', !home());
    again.classList.toggle('hidden', !(device.all || (shell && shell.hosting && shell.hosting())));
    quit.classList.toggle('hidden', !device.all || !!home());
  }
  function open() {
    clearTimeout(timer);
    timer = null;
    if (!state || box.open) return;
    // Another dialog is answered first.
    if (VL.topDialog()) { timer = setTimeout(open, 500); return; }
    draw();
    error.textContent = '';
    box.showModal();
    box.querySelector('.end-acts > button:not(.hidden)').focus(); // not the statistics, which scroll
    box.firstElementChild.scrollTop = 0;
  }
  const close = () => { if (box.open) box.close(); };

  // st: the state while the player sees the game, else null. dev: { all: every player sits on this device,
  // send(data, cb): sends player:again, quit(): this device forgets its seats }.
  function sync(st, dev = {}) {
    device = dev;
    const win = st && VL.winner(st);
    state = win ? st : null;
    if (!win) { seen = null; clearTimeout(timer); close(); return; }
    const key = `${st.round}:${VL.sideKeyOf(win)}`;
    if (seen !== key) { seen = key; clearTimeout(timer); timer = setTimeout(open, DELAY); }
    if (box.open) draw();
  }

  // The connection is lost: a dialog that was open, or about to open, comes back with the next state.
  function lost() {
    if (state && (timer || box.open)) seen = null;
    clearTimeout(timer);
    timer = null;
    close();
  }

  // The line in the game that says who won: a button that opens the dialog again.
  const lineHtml = (text) => `<button type="button" class="win-more" data-act="recap" aria-label="${VL.esc(`${text} – ${t('end.stats')}`)}">${VL.esc(text)}${VL.icon('dashboard')}</button>`;

  document.getElementById('endBack').onclick = close;
  // The next game closes the dialog by itself (sync).
  const ask = (data, done) => {
    error.textContent = '';
    device.send(data, (r) => { if (r && r.ok) done(); else error.textContent = I18N.err(r || {}); });
  };
  again.onclick = () => ask({}, () => {});
  quit.onclick = () => { const { quit: forget } = device; ask({ quit: true }, forget); };
  menu.onclick = () => { const go = home(); close(); if (go) go(); };
  box.addEventListener('click', (e) => { if (e.target === box) close(); });
  window.VLEnd = { sync, open, lost, lineHtml };
})();
