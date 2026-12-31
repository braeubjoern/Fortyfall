// The end of a game on a phone and on the table: who won, the recap (recap.js) and the way out. Opens once per won game
// and closes when the game goes on (Undo, a new game). play.js and table.js tell it every state.
(() => {
  const DELAY = 900; // the last taps on the life buttons must not hit a button of the dialog
  const TICK = 250;
  const t = I18N.t;
  const box = document.getElementById('endSheet');
  const body = document.getElementById('endBody');
  const menu = document.getElementById('endMenu');
  const again = document.getElementById('endAgain');
  const stopBtn = document.getElementById('endStop');
  const nextLine = document.getElementById('endNext');
  const quit = document.getElementById('endQuit');
  const error = document.getElementById('endError');
  let state = null; // of a won game, else null
  let device = {}; // see sync
  let seen = null; // the won game it has opened for
  let nextAt = null; // the countdown it has opened for (next.at)
  let timer = null;
  let ticker = null;

  // The way to the start screen of the app, null in a browser: there is no menu to go to.
  const home = () => {
    const shell = VL.shell();
    if (shell) return shell.home || null;
    return VL.inServerView ? () => { location.href = 'fortyfall-app://leave'; } : null;
  };
  // The next game starts at once here: all players sit on this device, or the phone hosts.
  const direct = () => {
    const shell = VL.shell();
    return !!(device.all || (shell && shell.hosting && shell.hosting()));
  };

  // The countdown line: the name and the seconds. The number sits in its own span, so the screen reader
  // reads the line once, not every tick.
  function showNext() {
    const n = state && state.next;
    nextLine.classList.toggle('hidden', !n);
    stopBtn.classList.toggle('hidden', !n);
    if (!n) { nextLine.dataset.at = ''; stopTick(); return; }
    if (nextLine.dataset.at !== String(n.at)) {
      const p = state.players.find((x) => x.id === n.by);
      nextLine.innerHTML = t('next.starts', { name: VL.esc(p ? p.name : '–'), n: '<span aria-hidden="true" class="end-count"></span>' });
      nextLine.dataset.at = String(n.at);
    }
    const left = Math.max(0, Math.ceil((n.at - (Date.now() + device.offset())) / 1000));
    nextLine.querySelector('.end-count').textContent = left;
    if (box.open) startTick();
  }
  function startTick() { if (!ticker) ticker = setInterval(showNext, TICK); }
  function stopTick() { clearInterval(ticker); ticker = null; }

  function draw() {
    const html = `<div class="win-name">${VLRecap.winnerHtml(state)}</div><div class="recap">${VLRecap.html(state)}</div>`;
    VL.setHtml(body, html);
    menu.classList.toggle('hidden', !home());
    // While a countdown runs, the one start button is the stop button (showNext).
    const offer = direct() || state.settings.nextGame !== false;
    again.classList.toggle('hidden', !!state.next || !offer);
    quit.classList.toggle('hidden', !device.all || !!home());
    showNext();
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
    showNext();
    box.querySelector('.end-acts > button:not(.hidden)').focus(); // not the statistics, which scroll
    box.firstElementChild.scrollTop = 0;
  }
  const close = () => { stopTick(); if (box.open) box.close(); };

  // st: the state while the player sees the game, else null. dev: { all: every player sits on this device,
  // send(data, cb): sends player:again, sendNext(data, cb): sends player:next, offset(): server clock − local clock,
  // quit(): this device forgets its seats }.
  function sync(st, dev = {}) {
    device = dev;
    const win = st && VL.winner(st);
    state = win ? st : null;
    if (!win) { seen = null; nextAt = null; clearTimeout(timer); close(); return; }
    const key = `${st.round}:${VL.sideKeyOf(win)}`;
    if (seen !== key) { seen = key; clearTimeout(timer); timer = setTimeout(open, DELAY); }
    // A countdown that begins while the dialog is closed opens it, once per countdown.
    if (st.next && st.next.at !== nextAt) {
      nextAt = st.next.at;
      if (!box.open && !timer) timer = setTimeout(open, 0);
    }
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
  const ask = (send, data, done) => {
    error.textContent = '';
    send(data, (r) => { if (r && r.ok) done(); else error.textContent = I18N.err(r); });
  };
  again.onclick = () => (direct() ? ask(device.send, {}, () => {}) : ask(device.sendNext, { on: true }, () => {}));
  stopBtn.onclick = () => ask(device.sendNext, { on: false }, () => {});
  quit.onclick = () => { const { quit: forget } = device; ask(device.send, { quit: true }, forget); };
  menu.onclick = () => { const go = home(); close(); if (go) go(); };
  box.addEventListener('click', (e) => { if (e.target === box) close(); });
  window.VLEnd = { sync, open, lost, lineHtml };
})();
