// Player page (/play) for one player per phone: join, wait in the lobby, life and commander damage,
// turns. With several players on one device /play shows the table (table.js) instead, and this page
// only joins or edits one seat (/play?seat=<id>). Messages to the server are 'player:*'.
(() => {
  const $ = (id) => document.getElementById(id);
  // Several players on this device: /play is the table (table.js).
  if (VLShared.table) return;
  const socket = io({ auth: { v: VL.clientVersion() } });
  const t = I18N.t;
  // Seat page (/play?seat=<id>): joining or editing one seat of a shared device in full size;
  // everything else happens at the table.
  const SEAT = VLShared.seat;
  const params = new URLSearchParams(location.search);
  const toTable = () => location.replace('/play');
  if (SEAT) {
    document.body.classList.add('seat-page');
    $('seatBar').classList.remove('hidden');
    $('seatBarText').textContent = t('seat.banner', { n: VLShared.seatNo });
  }
  if (SEAT) VL.appMenu($('seatBar'), { place: 'start' });
  else { VL.appMenu(document.body, { place: 'corner' }); VL.appMenu(document.querySelector('#gameScreen .g-head'), { symbol: true }); }
  let state = null;
  const rollView = VLRoll.attach({ state: () => state, offset: () => clockOffset, light: true, busy: () => drawView.running });
  // The draw of the starting player; the question about the seating order waits for it.
  const drawView = VLDraw.attach({ state: () => state, onStart: () => rollView.stop(), onEnd: () => { rollView.flush(); render(); } });
  let editing = !!SEAT && params.get('edit') === '1';
  let selectedColor = null;
  let selectedAvatar = null;
  let selectedLook = null; // chosen in the form, null = not yet
  let avatarChoices = null; // the 16 avatars offered, the suggested one first
  let choicesLook = null; // the look they come from
  let avatarPicked = false; // chosen by the player, not only suggested
  let lastLife = null;
  let clockOffset = 0; // server time − local time
  let wasMyTurn = false;

  // The player of this page: login, attack, undo and the like (public/seat.js). Drawn here.
  let sayTimer = 0;
  const seat = VLSeat({
    socket,
    tokenKey: VLShared.tokenKey, // each seat on a shared device has its own sign-in
    state: () => state,
    now: () => Date.now() + clockOffset,
    redraw(rebuild) {
      if (rebuild) for (const id of ['atkCard', 'drnCard', 'blkCard']) $(id).dataset.html = '';
      render();
    },
    say(text) {
      $('undoErr').textContent = text;
      clearTimeout(sayTimer);
      sayTimer = setTimeout(() => { $('undoErr').textContent = ''; }, 3000);
    },
    ask: vlConfirm,
    onForget() { editing = false; selectedColor = null; selectedAvatar = null; },
  });
  const me = seat.me;

  // A QR code from the game master (?claim=…) lets this device take over an existing seat.
  let claimCode = new URLSearchParams(location.search).get('claim');
  if (claimCode) history.replaceState(null, '', location.pathname + (SEAT ? `?seat=${encodeURIComponent(SEAT)}` : ''));

  const screens = ['connecting', 'joinScreen', 'closedScreen', 'waitScreen', 'gameScreen', 'noticeScreen', 'restoreScreen'];
  function show(id) {
    const changed = $(id).classList.contains('hidden');
    screens.forEach((s) => $(s).classList.toggle('hidden', s !== id));
    if (id !== 'gameScreen') closeDialogs(); // they belong to the game screen
    // The phone app's menu: in the head of the game, else at the top left. On a seat page it is in its bar.
    if (!SEAT) document.body.classList.toggle('in-game', id === 'gameScreen');
    if (changed) window.scrollTo(0, 0); // a new screen starts at the top
  }

  const buzz = VL.buzz;

  // Keep the phone's screen on while the page is open (Wake Lock, or a silent video over plain http).
  // Players can switch it off; the choice is remembered on the device.
  // In the phone app the option is in the settings instead, under System.
  const awake = [...document.querySelectorAll('.awake-toggle')];
  for (const el of awake) {
    el.parentElement.classList.toggle('hidden', !!VL.shell() || VL.inServerView);
    el.checked = VLKeepAwake.saved();
    el.onchange = () => { VLKeepAwake.save(el.checked); for (const x of awake) x.checked = el.checked; };
  }
  VLKeepAwake.startSaved();

  // Shared device: add another player here, or remove this seat.
  function syncSeatButtons() {
    document.querySelectorAll('.lead-link, .lead-btn').forEach((el) => el.classList.toggle('hidden', !state || !!state.app)); // the app has its menu
    document.querySelectorAll('.seat-add').forEach((el) => el.classList.toggle('hidden', !!SEAT || !VLShared.canAdd()));
    // The hint "several players work best as an app" only once a phone has several players.
    document.body.classList.toggle('one-seat', VLShared.count() <= 1);
    // The version at the end of the page.
    if (state) document.querySelectorAll('.app-ver').forEach((el) => { el.textContent = `v${state.version}`; });
    if (state) nameConsole(!!state.app);
  }

  // The phone app calls the game master's console "Settings", also on the phones that joined its game.
  function nameConsole(app) {
    const link = app ? 'app.console' : 'play.consoleLink';
    const hint = app ? 'closed.hintApp' : 'closed.hint';
    // The console of a game hosted by a phone opens only in the app of that phone: not for the others.
    const noConsole = app && !VL.shell();
    document.querySelectorAll('[data-i18n="play.consoleLink"], [data-i18n="app.console"]').forEach((el) => {
      if (el.dataset.i18n !== link) { el.dataset.i18n = link; el.textContent = t(link); }
      el.classList.toggle('hidden', noConsole);
      if (el.previousSibling && el.previousSibling.nodeType === 3) el.previousSibling.textContent = noConsole ? '' : ' · ';
    });
    const el = document.querySelector('#closedScreen [data-i18n-html]');
    if (el.dataset.i18nHtml !== hint) { el.dataset.i18nHtml = hint; el.innerHTML = t(hint); }
  }
  document.querySelectorAll('.seat-add').forEach((el) => {
    // The new player joins on their own seat page; afterwards the table shows everyone.
    el.onclick = () => { buzz(); const id = VLShared.add(); if (id) location.href = `/play?seat=${encodeURIComponent(id)}`; };
  });
  document.querySelectorAll('.seat-remove').forEach((el) => {
    el.onclick = async () => {
      if (me()) {
        // Signed in (only possible in the lobby here): leave the game, then free the seat.
        if (!(await vlConfirm(t('seat.removeQ'), { ok: t('seat.removeOk') }))) return;
        await new Promise((res) => socket.emit('player:leave', {}, res));
        seat.forget();
      }
      VLShared.remove(SEAT);
      toTable();
    };
  });
  syncSeatButtons();

  // ---------------------------------------------------------------- connection
  socket.on('connect', () => {
    frozen = false; // the sign-in below goes out; see keepGame
    rollView.forget(); // a roll or a draw made while offline is not replayed
    drawView.forget();
    seat.helloDone = false;
    if (claimCode) {
      const code = claimCode;
      claimCode = null;
      takeSeat(code, (r) => {
        seat.notice = { title: 'notice.claimFailed', text: r.error, params: r.params };
        seat.hello();
      });
    } else {
      seat.hello();
    }
  });

  // A lost connection during a running game keeps the game on screen, dimmed and locked, with a note; nothing
  // is sent or buffered for later. Shown until the state arrives again.
  let kept = false;
  let frozen = false;
  const emitNow = socket.emit;
  socket.emit = function (...args) {
    if (!frozen) return emitNow.apply(this, args);
    const cb = args.find((a) => typeof a === 'function');
    if (cb) setTimeout(() => cb({ ok: false, error: 'play.offline' }), 0);
    return this;
  };
  function keepGame(on) {
    kept = on;
    frozen = on;
    // The head stays usable: it holds the menu, the way out.
    [...$('gameScreen').children].forEach((el) => { el.inert = on && !el.classList.contains('g-head'); });
    $('diceBtn').disabled = on;
    $('gameScreen').classList.toggle('offline', on);
    $('offlineNote').classList.toggle('hidden', !on);
  }

  // Takes over the seat with a claim code (the QR link or the code typed in); failed(r) when it does not work.
  function takeSeat(code, failed) {
    socket.emit('player:claim', { code, device: VLShared.device() }, (r) => {
      if (!r.ok) return failed(r);
      seat.loggedIn(r.id, r.token);
      seat.helloDone = true;
      buzz(30);
      render();
    });
  }
  $('claimForm').onsubmit = (e) => {
    e.preventDefault();
    const code = $('claimInput').value.trim();
    if (!code) return;
    $('claimErr').textContent = '';
    takeSeat(code, (r) => { $('claimErr').textContent = I18N.err(r); });
  };

  socket.on('disconnect', () => {
    quickBusy = false;
    if (state && state.phase === 'running' && me() && !$('gameScreen').classList.contains('hidden')) {
      VLEnd.lost();
      closeDialogs();
      if (Array.isArray(socket.sendBuffer)) socket.sendBuffer.length = 0; // nothing waits for later
      keepGame(true);
      return;
    }
    $('lostText').classList.toggle('hidden', !state);
    show('connecting');
  });
  socket.on('state', (s) => {
    if (VL.checkVersion(s)) return; // server updated: reloading with fresh files
    seat.seen(s);
    if (kept) keepGame(false);
    state = s;
    clockOffset = s.serverNow - Date.now();
    drawView.seen(s);
    if (s.phase === 'running') rollView.seen(s.roll); else rollView.hide();
    I18N.setLang(s.settings.language);
    VLThemes.set(s.settings.theme); // saved; applyLook then shows the player's own
    render();
    syncDice();
  });
  // ---------------------------------------------------------------- render
  // The page has the look its player chose, in the form already while choosing.
  function applyLook() {
    const p = me();
    const form = state.phase === 'lobby' && !state.restore && (!p || editing);
    if (!form) selectedLook = null;
    const own = state.settings.playerThemes && ((form && selectedLook) || (p && p.theme));
    VLThemes.set(own || state.settings.theme, { save: false });
    // The About link shows the look of this page (public/about.js reads it from the address).
    document.querySelectorAll('.about-link[href^="/about"]').forEach((a) => { a.href = `/about?from=/play&look=${VLThemes.current}`; });
  }

  function render() {
    if (kept) return; // the game stays on screen until the state arrives again
    if (!state || !seat.helloDone || !socket.connected) return show('connecting');
    applyLook();
    syncSeatButtons();
    VLEnd.sync(state.phase === 'running' && !state.restore && !seat.notice && !SEAT && me() ? state : null, {
      all: false,
      send: (data, cb) => socket.emit('player:again', data, cb),
    });
    if (seat.notice) {
      $('noticeTitle').textContent = t(seat.notice.title);
      $('noticeText').textContent = t(seat.notice.text, seat.notice.params);
      document.documentElement.style.removeProperty('--c');
      return show('noticeScreen');
    }
    if (state.restore) {
      document.documentElement.style.removeProperty('--c');
      return show('restoreScreen');
    }
    const p = me();
    if (!p) {
      const full = state.players.length >= state.maxPlayers;
      if (state.phase !== 'lobby' || full) {
        $('closedScreen').querySelector('h1').textContent = t(full && state.phase === 'lobby' ? 'closed.full' : 'closed.running');
        return show('closedScreen');
      }
      return renderForm(null);
    }
    // A seat page is only for joining and editing: the rest happens at the table.
    if (SEAT && !(state.phase === 'lobby' && editing)) return toTable();
    syncPartnerToggles();
    if (state.phase === 'lobby') return editing ? renderForm(p) : renderWait(p);
    editing = false;
    renderGame(p);
  }

  function setPlayerColor(hex) {
    document.documentElement.style.setProperty('--c', hex);
    document.documentElement.style.setProperty('--t', VL.textOn(hex));
    document.querySelector('meta[name=theme-color]').content = hex;
  }

  // ---------- quickplay: a game on this device at once, while nobody has joined
  let quickCount = 4;
  let quickMode = null;
  let quickBusy = false;
  function renderQuick() {
    const on = !!state.quickplay && !SEAT && !me() && !state.players.length;
    $('quickBox').classList.toggle('hidden', !on);
    if (!on) return;
    const formats = state.formats.filter((f) => f.life != null && f.id !== 'custom');
    // The mode set in the console first, if it is one of the list.
    if (!formats.some((f) => f.id === quickMode)) quickMode = (formats.find((f) => f.id === state.settings.format) || formats[0]).id;
    const key = formats.map((f) => f.id).join(' ');
    if ($('quickMode').dataset.key !== key) {
      $('quickMode').dataset.key = key;
      $('quickMode').replaceChildren(...formats.map((f) => new Option(VL.formatName(f), f.id)));
    }
    $('quickMode').value = quickMode;
    const counts = VL.quickCounts(formats.find((f) => f.id === quickMode), VLShared.maxSeats(innerWidth, innerHeight));
    if (!counts.includes(quickCount)) quickCount = counts.includes(4) ? 4 : counts[0];
    $('quickCount').innerHTML = counts.map((n) => `<button type="button" class="btn" data-n="${n}" aria-pressed="${n === quickCount}">${n}</button>`).join('');
    $('quickGo').disabled = quickBusy;
  }
  $('quickCount').onclick = (e) => {
    const b = e.target.closest('[data-n]');
    if (!b) return;
    quickCount = Number(b.dataset.n);
    buzz();
    renderQuick();
    $('quickCount').querySelector('[aria-pressed="true"]').focus(); // the buttons are new
  };
  $('quickMode').onchange = (e) => { quickMode = e.target.value; renderQuick(); };
  window.addEventListener('resize', () => { if (state && !$('joinScreen').classList.contains('hidden')) renderQuick(); });
  $('quickGo').onclick = () => {
    if (quickBusy) return;
    quickBusy = true;
    $('quickError').textContent = '';
    buzz();
    renderQuick();
    socket.emit('player:quick', { format: quickMode, count: quickCount }, (r) => {
      quickBusy = false;
      if (r.error) {
        $('quickError').textContent = I18N.err(r);
        return renderQuick();
      }
      VLShared.setAll(r.tokens);
      toTable();
    });
  };

  // ---------- join / edit form
  let generatedName = null; // the suggested name: the one of the selected avatar (see selectAvatar)
  function renderForm(p) {
    const wasHidden = $('joinScreen').classList.contains('hidden');
    show('joinScreen');
    document.documentElement.style.removeProperty('--c');
    $('joinTitle').textContent = t(p ? 'join.editTitle' : 'join.title');
    $('joinBtn').textContent = t(p ? 'join.save' : 'join.submit');
    // Cancel is always there where the form has a page before it: the table, the app's start screen, the lobby.
    $('cancelEdit').classList.toggle('hidden', !(p || SEAT || VL.shell() || VL.inServerView));
    // The footer (About, Console) only on the first page.
    document.querySelector('#joinScreen .app-foot').classList.toggle('hidden', !!(p || SEAT));
    if (wasHidden) {
      $('nameInput').value = p ? p.name : $('nameInput').value || defaultName();
      if (p) generatedName = VL.avatarName(p.avatar);
      selectedColor = p ? p.color : selectedColor;
      avatarPicked = false;
      if (p) { selectedAvatar = p.avatar; avatarChoices = null; }
    }
    renderQuick();
    renderLooks();
    $('nameInput').maxLength = state.maxName;
    updateCount();

    const taken = new Set(state.players.filter((o) => !p || o.id !== p.id).map((o) => o.color));
    if (selectedColor && taken.has(selectedColor)) selectedColor = null;
    // The first free colour is preselected, so a new player only has to tap "Join".
    if (!selectedColor) { const free = state.palette.find((c) => !taken.has(c.id)); if (free) selectedColor = free.id; }
    // The chosen colour's name next to the label.
    const selC = state.palette.find((c) => c.id === selectedColor);
    $('colorName').textContent = selC ? VL.colorName(selC) : '';
    $('palette').innerHTML = VLThemes.palette(VLThemes.current).map((c) => `
      <button type="button" class="swatch ${c.id === selectedColor ? 'sel' : ''} ${taken.has(c.id) ? 'taken' : ''}"
        data-color="${c.id}" style="background:${c.hex};color:${VL.textOn(c.hex)}" ${taken.has(c.id) ? 'disabled' : ''}
        aria-label="${VL.colorName(c)}${taken.has(c.id) ? t('taken') : ''}">${c.id === selectedColor ? '✓' : taken.has(c.id) ? '✕' : ''}</button>`).join('');
    $('palette').querySelectorAll('.swatch').forEach((b) => {
      b.onclick = () => { selectedColor = b.dataset.color; buzz(); renderForm(me()); };
    });

    // Avatars are unique like colours. 16 from the collection are offered, picked at random, the
    // suggested one (when editing: the player's own) first. They stay in place while picking, so
    // the first one can always be picked again.
    const takenAv = new Set(state.players.filter((o) => !p || o.id !== p.id).map((o) => o.avatar));
    const offered = (id) => !!avatarChoices && avatarChoices.includes(id);
    // The avatars come from the set of the look. In another look there are new ones; an avatar the player chose stays.
    const look = VLThemes.current;
    const random = (n, exclude) => VL.randomAvatars(n, exclude, look);
    if (choicesLook !== look) {
      if (choicesLook && selectedAvatar && !p && !avatarPicked) selectAvatar(random(1, [...takenAv])[0]);
      choicesLook = look;
      avatarChoices = null;
    }
    if (!selectedAvatar || (takenAv.has(selectedAvatar) && !offered(selectedAvatar))) {
      const match = VLAvatars.byName($('nameInput').value);
      selectAvatar(match && !takenAv.has(match) ? match : random(1, [...takenAv])[0]);
    }
    if (!avatarChoices) avatarChoices = [selectedAvatar, ...random(15, [...takenAv, selectedAvatar])];
    // Only an avatar that somebody else took is replaced.
    avatarChoices.forEach((id, i) => {
      if (!takenAv.has(id)) return;
      avatarChoices[i] = random(1, [...takenAv, ...avatarChoices, selectedAvatar])[0];
      if (id === selectedAvatar) selectAvatar(avatarChoices[i]);
    });
    // Selected by typing its name, but not offered yet: it takes the last place.
    if (!offered(selectedAvatar)) avatarChoices[avatarChoices.length - 1] = selectedAvatar;
    $('avatarName').textContent = VL.avatarName(selectedAvatar);
    $('avatarGrid').innerHTML = avatarChoices.map((id) => `
      <button type="button" class="av-pick ${id === selectedAvatar ? 'sel' : ''}" data-avatar="${id}"
        aria-label="${VL.esc(VL.avatarName(id))}">${VL.avatarPic(id)}</button>`).join('');
    $('avatarGrid').querySelectorAll('.av-pick').forEach((b) => {
      b.onclick = () => { selectAvatar(b.dataset.avatar, true); buzz(); renderForm(me()); };
    });
  }

  // The looks to choose from, each button in its own.
  function renderLooks() {
    $('lookField').classList.toggle('hidden', !state.settings.playerThemes);
    $('lookRow').innerHTML = VLThemes.ids.map((id) => `<button type="button" class="btn look" data-theme="${id}" aria-pressed="${id === VLThemes.current}">${VL.esc(t('look.' + id))}</button>`).join('');
  }
  $('lookRow').onclick = (e) => {
    const b = e.target.closest('[data-theme]');
    if (!b) return;
    selectedLook = b.dataset.theme;
    buzz();
    render();
    $('lookRow').querySelector('[aria-pressed="true"]').focus(); // the buttons are new
  };

  // Selects an avatar. Without an own name (field empty, suggested name or name of the avatar so
  // far) its name goes into the field. A field just emptied for typing is only filled by a tap on
  // an avatar (`picked`), otherwise when it is left.
  function selectAvatar(id, picked = false) {
    const value = $('nameInput').value.trim();
    const match = VLAvatars.byName(value);
    const own = value && value !== generatedName && !(match && match === selectedAvatar);
    selectedAvatar = id;
    if (picked) avatarPicked = true;
    generatedName = VL.avatarName(id);
    if (own || (!value && !picked)) return;
    $('nameInput').value = generatedName;
    updateCount();
  }

  // New players start with a random name (creature and thing); the die picks another one. The suggestion
  // does not stand in the way: tapping the field empties it, and leaving it empty brings it back.
  // The suggested name brings its avatar along, and the die also deals new avatars to choose from.
  function defaultName() {
    const others = state.players.filter((o) => !me() || o.id !== me().id);
    const pick = VL.randomPick(I18N.lang, others.map((o) => o.name), others.map((o) => o.avatar), state.maxName, VLThemes.current);
    generatedName = pick.name;
    selectedAvatar = pick.avatar;
    avatarPicked = false;
    avatarChoices = null;
    return generatedName;
  }
  $('rerollName').onclick = () => {
    $('nameInput').value = defaultName();
    buzz();
    updateCount();
    renderForm(me());
  };
  $('nameInput').addEventListener('focus', () => {
    if (generatedName && $('nameInput').value === generatedName) {
      $('nameInput').value = '';
      updateCount();
    }
  });
  $('nameInput').addEventListener('blur', () => {
    if (generatedName && !$('nameInput').value.trim()) {
      $('nameInput').value = generatedName;
      updateCount();
    }
  });

  function updateCount() {
    const n = Array.from($('nameInput').value).length;
    $('nameCount').textContent = `${n}/${state ? state.maxName : 28}`;
  }
  $('nameInput').addEventListener('input', () => {
    updateCount();
    const match = VLAvatars.byName($('nameInput').value);
    if (match && match !== selectedAvatar && !state.players.some((o) => o.avatar === match && (!me() || o.id !== me().id))) {
      selectedAvatar = match;
      avatarPicked = true;
      generatedName = VL.avatarName(match);
      renderForm(me());
    }
  });

  const lookData = () => (state.settings.playerThemes && selectedLook ? { theme: selectedLook } : {});
  $('joinScreen').onsubmit = (e) => {
    e.preventDefault();
    const name = $('nameInput').value.trim();
    if (!name) return ($('joinError').textContent = t('err.name'));
    if (!selectedColor) return ($('joinError').textContent = t('err.color'));
    if (!selectedAvatar) return ($('joinError').textContent = t('err.avatar'));
    $('joinError').textContent = '';
    $('nameInput').blur();
    if (me()) {
      socket.emit('player:update', { name, color: selectedColor, avatar: selectedAvatar, ...lookData() }, (r) => {
        if (r.error) return ($('joinError').textContent = I18N.err(r));
        editing = false;
        if (SEAT) return toTable();
        render();
      });
    } else {
      socket.emit('player:join', { name, color: selectedColor, avatar: selectedAvatar, ...lookData(), device: VLShared.device() }, (r) => {
        if (r.error) return ($('joinError').textContent = I18N.err(r));
        seat.loggedIn(r.id, r.token);
        buzz(30);
        if (SEAT) return toTable();
        render();
      });
    }
  };
  $('noticeOk').onclick = () => { seat.notice = null; render(); };
  $('cancelEdit').onclick = () => {
    editing = false;
    $('joinError').textContent = '';
    if (SEAT) return toTable();
    if (!me()) { // the form of a new player: back to where it came from
      const shell = VL.shell();
      if (shell && shell.leave) return void shell.leave();
      if (VL.inServerView) return void VL.openAppMenu($('cancelEdit')); // the page of a server has only the menu
      return;
    }
    render();
  };

  // ---------- lobby wait
  function renderWait(p) {
    show('waitScreen');
    const shell = VL.shell();
    const hosting = !!(shell && shell.hosting && shell.hosting()); // this phone hosts the game for others
    $('toStart').classList.toggle('hidden', !hosting);
    $('waitGm').classList.toggle('hidden', hosting);
    const gm = VL.leadsHere(state) ? 'wait.here' : 'wait.wait';
    if ($('waitGm').dataset.i18n !== gm) { $('waitGm').dataset.i18n = gm; $('waitGm').textContent = t(gm); }
    const hex = VL.hexOf(state, p);
    setPlayerColor(hex);
    $('meCard').innerHTML = `<div class="me-av">${VL.avatarSvg(state, p)}</div><div class="me-name">${VL.esc(p.name)}</div><div class="me-sub">${t('wait.me')}</div>`;
    $('waitCount').textContent = t('wait.count', { n: state.players.length, max: state.maxPlayers });
  }
  // Out of a running game for good. The app has its menu for it.
  $('gameLeave').classList.toggle('hidden', !!VL.shell() || VL.inServerView);
  $('gameLeave').onclick = async () => {
    if (!(await vlConfirm(t('game.leaveQ'), { ok: t('game.leave') }))) return;
    socket.emit('player:leave', {}, (r) => { if (r.ok) { seat.forget(); toTable(); } });
  };
  let helpOpen = false;
  $('gHelp').onclick = (e) => { if (e.target.closest('[data-act="help"]')) { helpOpen = !helpOpen; render(); } };
  $('editBtn').onclick = () => { editing = true; render(); };
  $('leaveBtn').onclick = async () => {
    if (!(await vlConfirm(t('wait.leaveQ'), { ok: t('wait.leave') }))) return;
    // Back to a fresh /play: the sign-up form, as on a newly scanned phone.
    socket.emit('player:leave', {}, (r) => { if (r.ok) { seat.forget(); toTable(); } });
  };

  $('gWin').onclick = () => VLEnd.open();

  // ---------- dialogs of the game
  // From the lowest to the topmost, as in play.html. A question of the page (vlConfirm) lies above all of them.
  const DIALOGS = ['confirmBox', 'atkSheet', 'drnSheet', 'diceSheet', 'blkBox'].map($);
  const questionOpen = () => !!document.querySelector('.vl-dialog[open]');
  // Opens or closes d; true when it has just been opened as the topmost. The browser puts what opens last on top, so dialogs that
  // belong above d are opened again. While a question of the page is open nothing new covers it.
  function setDialog(d, on) {
    if (d.open === on) return false;
    if (!on) { d.close(); return false; }
    if (questionOpen()) return false;
    const focus = document.activeElement;
    d.showModal();
    const above = DIALOGS.slice(DIALOGS.indexOf(d) + 1).filter((x) => x.open);
    for (const x of above) { x.close(); x.showModal(); }
    if (above.length) focus.focus();
    return !above.length;
  }
  // What had to wait for the answer to a question comes now.
  document.addEventListener('close', (e) => { if (e.target.matches('.vl-dialog') && state) render(); }, true);
  // Escape, the back button and a click beside the sheet close it.
  function dismissable(d, close) {
    let pressed = null; // a press that began in the sheet does not count
    d.addEventListener('pointerdown', (e) => { pressed = e.target; });
    d.addEventListener('click', (e) => { if (e.target === d && pressed === d) close(); });
    d.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
    // Closed by the system without asking.
    d.addEventListener('close', () => { if (!d.open && !$('gameScreen').classList.contains('hidden')) close(); });
  }
  // Only an answer closes it. Where the system closes it all the same (Android, back pressed twice), it opens again.
  function mustAnswer(d) {
    d.addEventListener('cancel', (e) => e.preventDefault());
    d.addEventListener('keydown', (e) => { if (e.key === 'Escape') e.preventDefault(); });
    d.addEventListener('close', () => { if (!d.open && state) render(); });
  }

  // ---------- game
  function renderGame(p) {
    show('gameScreen');
    const hex = VL.hexOf(state, p);
    setPlayerColor(hex);
    $('gName').innerHTML = `<span class="g-av">${VL.avatarSvg(state, p)}</span>${VL.markIconsHtml(state, p)}<span class="g-name-text">${VL.esc(p.name)}</span>`;

    const lifeEl = $('gLife');
    const steps = VL.stepsOf(state.settings).join();
    if ($('lifeArea').dataset.steps !== steps) {
      const box = $('lifeArea');
      box.dataset.steps = steps;
      box.dataset.n = String(steps.split(',').length);
      box.querySelectorAll('.lbtn').forEach((b) => b.remove());
      lifeEl.insertAdjacentHTML('beforebegin', VL.lifeBtnsHtml(state.settings, 'minus'));
      lifeEl.insertAdjacentHTML('afterend', VL.lifeBtnsHtml(state.settings, 'plus'));
    }
    lifeEl.innerHTML = VL.lifeHtml(state, p);
    if (lastLife !== null && lastLife !== p.life) {
      lifeEl.classList.remove('down', 'up');
      void lifeEl.offsetWidth;
      lifeEl.classList.add(p.life < lastLife ? 'down' : 'up');
    }
    lastLife = p.life;
    // Out box: the question while the player would be out and has to confirm it, else the label (and the way back).
    const gd = $('gDead');
    const dead = VL.isDead(p, state);
    const openOut = VL.outOpen(p, state);
    const back = !!p.out && dead && !VL.gaveUp(p, state);
    gd.classList.toggle('hidden', !(dead || openOut));
    const outHtml = openOut
      ? `${VL.esc(t('out.q'))} <button type="button" class="btn" data-out="1">${VL.esc(t('out.confirm'))}</button>`
      : dead ? `${VL.esc(VL.outLabel(p, state))}${back ? ` <button type="button" class="btn" data-out="0">${VL.esc(t('out.back'))}</button>` : ''}` : '';
    if (gd.dataset.html !== outHtml) { gd.dataset.html = outHtml; gd.innerHTML = outHtml; }

    const win = VL.winner(state);
    const iWon = !!win && win.players.some((o) => o.id === p.id);
    $('gWin').classList.toggle('hidden', !win);
    $('gWin').classList.toggle('me', iWon);
    const winHtml = win ? VLEnd.lineHtml(iWon ? t(win.team ? 'game.winTeam' : 'game.winYou') : t('game.winOther', { name: VL.sideName(win) })) : '';
    if ($('gWin').dataset.html !== winHtml) { $('gWin').dataset.html = winHtml; $('gWin').innerHTML = winHtml; }
    if (win) $('gDead').classList.add('hidden');

    renderTurn(p, win);

    // Overview of everyone's life total: in turn order, else around the table, else teams together / join order.
    const teams = VL.teamsUsed(state);
    const active = win ? null : VL.activePlayer(state);
    const byId = (id) => state.players.find((o) => o.id === id);
    let order;
    if (state.turn.order.length) order = state.turn.order.map(byId).filter(Boolean);
    else if (state.table.seats.some((x) => x.pid)) order = VL.seatOrder(state.table).map((x) => byId(x.pid)).filter(Boolean);
    else order = teams ? VL.sides(state).flatMap((s) => s.players) : state.players;
    order = order.concat(state.players.filter((o) => !order.includes(o)));
    $('gOverview').innerHTML = order.map((o) => {
      const oh = VL.hexOf(state, o);
      const cls = ['ov-chip', o.id === p.id ? 'me' : '', VL.isDead(o, state) ? 'dead' : '', o.id === state.startPlayerId ? 'start' : '', active && active.id === o.id ? 'active' : ''].join(' ');
      return `<div class="${cls}" style="--oc:${oh};--ot:${VL.textOn(oh)}">
        <span class="ov-name">${teams && o.team ? `<b class="ov-team">T${o.team}</b>` : ''}${o.id === state.startPlayerId ? `<span role="img" aria-label="${t('tile.start')}" title="${t('tile.start')}">★</span> ` : ''}${VL.esc(o.name)}</span>
        <span class="ov-life">${o.life}</span>
      </div>`;
    }).join('');

    // Only the parts that are on.
    const on = (k) => VL.partOn(state, k);
    $('cmdPanel').classList.toggle('hidden', !on('cmd'));
    $('ctrPanel').classList.toggle('hidden', !(on('poison') || on('tax') || on('counters') || on('energy') || on('experience')));
    $('ctrForm').classList.toggle('hidden', !on('counters'));
    $('diceBtn').classList.toggle('hidden', !on('dice'));
    $('diceLine').classList.toggle('hidden', !on('dice'));
    $('gCmd').innerHTML = VL.cmdRowsHtml(state, p) || `<p class="cmd-hint">${t('game.noOpp')}</p>`;
    $('gCmd').querySelectorAll('.cbtn').forEach((b) => {
      b.onclick = () => seat.cmdTap(b);
    });
    renderCounters(p);
    syncUndo();
    seat.sync(p);
    syncAttack(p);
    syncDrain(p);
    const mkHtml = VL.markersHtml(state, p);
    if ($('gMk').dataset.html !== mkHtml) { $('gMk').dataset.html = mkHtml; $('gMk').innerHTML = mkHtml; }
    $('gMk').classList.toggle('hidden', !mkHtml);
    const help = VL.partsHelpHtml(state, helpOpen);
    if ($('gHelp').dataset.html !== help) { $('gHelp').dataset.html = help; VL.replaceKeepFocus($('gHelp'), help); }
    const shHtml = VL.sharedHtml(state);
    if ($('gShared').dataset.html !== shHtml) { $('gShared').dataset.html = shHtml; VL.replaceKeepFocus($('gShared'), shHtml); }
    $('gShared').classList.toggle('hidden', !shHtml);
    const maxCmd = Math.max(0, ...VL.cmdValues(p));
    $('gCmdMax').textContent = maxCmd ? t('game.cmdMax', { n: maxCmd, max: VL.cmdMax(state) }) : '';
    $('gCmdMax').classList.toggle('lethal', VL.cmdLethal(state, maxCmd));
    $('gCmdHint').textContent = t(state.settings.cmdAffectsLife ? 'game.cmdHintLife' : 'game.cmdHint', { max: VL.cmdMax(state) })
      + (state.players.some((o) => o.id !== p.id && o.partner) ? ' ' + t('game.cmdPartnerHint', { max: VL.cmdMax(state) }) : '');
  }

  // Poison, commander tax and own counters.
  function renderCounters(p) {
    const html = VL.countersHtml(state, p);
    if ($('gCtr').dataset.html !== html) { $('gCtr').dataset.html = html; $('gCtr').innerHTML = html; }
    $('ctrForm').classList.toggle('hidden', (p.counters || []).length >= 3 || !VL.partOn(state, 'counters'));
  }
  // One listener for the out box: its buttons are redrawn with the state.
  $('gDead').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-out]');
    if (b) socket.emit('player:out', { on: b.dataset.out === '1' }, () => {}); // a refused change shows in the next state
  });
  $('gCtr').addEventListener('click', (e) => {
    const b = e.target.closest('.ctr-del, .cbtn');
    if (b) seat.counterTap(b);
  });
  function syncUndo() {
    const p = state && me();
    const e = seat.undoEntry(p);
    $('undoBtn').classList.toggle('off', !e);
    $('undoBtn').disabled = !e;
    VL.undoLeft($('undoBtn'), e, Date.now() + clockOffset);
    // The block dialog covers the button: it carries its own Undo while one is possible.
    if (!!e !== seat.blkUndo && $('blkBox').open) { seat.sync(p); syncAttack(p); }
  }
  $('undoBtn').onclick = seat.undo;
  setInterval(syncUndo, 250);
  // Dice and coin: the sheet closes after a roll; the latest roll (anyone's) is shown for 5 s.
  const diceSheet = (on) => setDialog($('diceSheet'), on);
  $('diceBtn').onclick = () => diceSheet(true);
  $('diceClose').onclick = () => diceSheet(false);
  $('diceCancel').onclick = () => diceSheet(false);
  dismissable($('diceSheet'), () => diceSheet(false));
  $('diceBtns').addEventListener('click', (e) => {
    const b = e.target.closest('[data-roll]');
    if (!b) return;
    buzz();
    diceSheet(false);
    socket.emit('player:roll', { kind: b.dataset.roll }, (r) => {
      if (r && r.ok) return;
      $('diceErr').textContent = I18N.err(r || {});
      setTimeout(() => { $('diceErr').textContent = ''; }, 3000);
    });
  });
  function syncDice() {
    const locked = !!state && VL.rollLocked(state, Date.now() + clockOffset);
    const btns = VL.diceHtml(locked ? 'disabled' : '');
    $('diceBtn').disabled = locked;
    if ($('diceBtns').dataset.html !== btns) { $('diceBtns').dataset.html = btns; $('diceBtns').innerHTML = btns; }
    const roll = state && state.roll;
    const html = state ? VL.rollLineHtml(state, roll, Date.now() + clockOffset) : '';
    if ($('diceResult').dataset.html !== html) { $('diceResult').dataset.html = html; $('diceResult').innerHTML = html; }
  }
  setInterval(syncDice, 100); // also the pace of the spinning faces
  $('gMk').addEventListener('click', (e) => {
    const b = e.target.closest('.mk-chip');
    if (b) seat.markerTap(b);
  });
  $('gShared').addEventListener('click', (e) => {
    const b = e.target.closest('[data-shared]');
    if (b) socket.emit('player:shared', VL.sharedData(b), () => {});
  });
  $('ctrForm').onsubmit = (e) => {
    e.preventDefault();
    socket.emit('player:counterAdd', { name: $('ctrName').value }, (r) => {
      $('ctrError').textContent = r && r.error ? t(r.error) : '';
      if (r && r.ok) $('ctrName').value = '';
    });
  };

  // ---------- each opponent loses life, conceding
  function syncDrain(p) {
    $('drnBtn').classList.toggle('hidden', !VL.canDrain(p, state));
    if (seat.drnForm) setHtml($('drnCard'), VL.drainSheetHtml(state, p, seat.drnForm));
    setDialog($('drnSheet'), !!seat.drnForm);
    const label = VL.concedeLabel(p, state);
    $('concedeBtn').classList.toggle('hidden', !label);
    $('concedeBtn').innerHTML = label;
  }
  $('drnBtn').onclick = seat.openDrain;
  $('concedeBtn').onclick = seat.concede;

  // ---------- direct attack
  // Replaces el's content when it changed and keeps the focus on the same button.
  function setHtml(el, html) {
    if (el.dataset.html === html) return;
    el.dataset.html = html;
    VL.replaceKeepFocus(el, html);
  }
  function closeDialogs() {
    seat.reset();
    DIALOGS.forEach((d) => setDialog(d, false));
  }
  // The sheet (attacker) and the dialog (defender), as seat.sync left their forms.
  function syncAttack(p) {
    $('atkBtn').classList.toggle('hidden', !seat.canAttack(p));
    setHtml($('atkOut'), p && seat.attackOn() ? VL.attackOutHtml(state, p) : '');
    if (seat.atkForm) setHtml($('atkCard'), VL.attackSheetHtml(state, p, seat.atkForm));
    setDialog($('atkSheet'), !!seat.atkForm);
    if (!seat.blkAttack) return void setDialog($('blkBox'), false);
    setHtml($('blkCard'), VL.blockDialogHtml(state, seat.blkAttack, seat.blkForm, '', { undo: seat.blkUndo }));
    const confirm = $('blkCard').querySelector('.blk-confirm');
    confirm.disabled = seat.blkBusy;
    if (setDialog($('blkBox'), true) || seat.blkFresh) confirm.focus();
    seat.blkFresh = false;
  }
  $('atkBtn').onclick = seat.openAttack;
  for (const id of ['atkSheet', 'drnSheet']) dismissable($(id), seat.closeForms);
  const taps = (id, tap, which = 'button') => $(id).addEventListener('click', (e) => {
    const b = e.target.closest(which);
    if (b && !b.disabled) tap(b);
  });
  taps('atkCard', seat.attackTap);
  taps('drnCard', seat.drainTap);
  taps('atkOut', seat.attackTap, '[data-atk-act="withdraw"], [data-atk-act="keep"]');
  taps('blkCard', (b) => {
    seat.blockTap(b);
    if (b.dataset.blkAct === 'all') $('blkCard').querySelector('.blk-confirm').focus();
  });
  mustAnswer($('blkBox'));
  mustAnswer($('confirmBox'));

  // "I play two commanders": in the lobby and during the game.
  function syncPartnerToggles() {
    const p = me();
    document.querySelectorAll('.partner-toggle').forEach((el) => {
      el.checked = !!(p && p.partner);
      const row = el.closest('label');
      if (row && state) row.classList.toggle('hidden', !VL.partOn(state, 'cmd'));
    });
  }
  document.querySelectorAll('.partner-toggle').forEach((el) => {
    el.onchange = () => seat.partner(el.checked);
  });

  // ---------- turns
  // A text about combat with the icon in place of the symbol it may start with.
  const withSword = (text) => VL.icon('attack') + VL.esc(text);
  function renderTurn(p, win) {
    const tn = state.turn;
    const panel = $('gTurn');
    const on = !win && tn && tn.status !== 'off';
    panel.classList.toggle('hidden', !on);
    if (!on || tn.status !== 'confirm' || tn.order.indexOf(p.id) !== tn.confirmed) setDialog($('confirmBox'), false);
    panel.classList.remove('mine');
    if (!on) { wasMyTurn = false; return; }
    const name = (id) => { const o = state.players.find((x) => x.id === id); return o ? VL.esc(o.name) : '?'; };

    if (tn.status === 'seating') {
      panel.innerHTML = `<div class="t-msg">${t('pturn.seating')}</div>`;
    } else if (tn.status === 'confirm') {
      const k = tn.order.indexOf(p.id);
      if (k === tn.confirmed) {
        $('confirmText').innerHTML = k === 0 ? t('pturn.first') : t('pturn.after', { name: name(tn.order[k - 1]) });
        $('confirmOrder').innerHTML = tn.order.map((id) => `<li class="${id === p.id ? 'me' : ''}">${name(id)}</li>`).join('');
        if (!drawView.running && setDialog($('confirmBox'), true)) $('confirmBox').querySelector('.confirm-card').focus(); // no answer by a stray Enter
        panel.innerHTML = `<div class="t-msg">${t('pturn.pleaseConfirm')}</div>`;
      } else {
        panel.innerHTML = `<div class="t-msg">${k >= 0 && k < tn.confirmed ? t('pturn.confirmed') : ''}${t('pturn.waitFor', { name: name(tn.order[tn.confirmed]), i: tn.confirmed + 1, n: tn.order.length })}</div>`;
      }
    } else if (tn.status === 'running') {
      const mine = tn.order[tn.active] === p.id;
      panel.classList.toggle('mine', mine);
      const combat = VL.inCombat(state);
      // With the turn timer: the active player pauses it for the combat phase.
      const combatBtn = VL.canPause(state)
        ? `<button id="combatBtn" class="btn combat-btn${combat ? ' on' : ''}">${combat ? t('pturn.combatEnd') : withSword(t('pturn.combat'))}</button>` : '';
      if (mine) {
        panel.innerHTML = `<div class="t-row"><span class="t-label">${t('pturn.mine', { n: tn.number })}</span><span class="t-timer" data-turn-timer></span></div>
          <div class="t-btns">${combatBtn}<button id="endTurn" class="btn primary end-btn">${t('pturn.end')}</button></div>`;
        if (combatBtn) $('combatBtn').onclick = () => { buzz(20); socket.emit('player:combat', { on: !combat }, () => {}); };
        $('endTurn').onclick = () => {
          $('endTurn').disabled = true;
          buzz(25);
          socket.emit('player:endTurn', {}, () => {});
        };
      } else {
        // How many turns until it's mine (skipping players who are out).
        let wait = 0;
        for (let k = 1; k < tn.order.length; k++) {
          const o = state.players.find((x) => x.id === tn.order[(tn.active + k) % tn.order.length]);
          if (!o) continue;
          if (o.id === p.id) { wait += 1; break; }
          if (!VL.isDead(o, state)) wait += 1;
        }
        const dead = VL.isDead(p, state);
        panel.innerHTML = `<div class="t-row"><span class="t-label">${t('pturn.other', { name: name(tn.order[tn.active]) })}</span><span class="t-timer" data-turn-timer></span></div>
          ${combat ? `<div class="t-combat">${withSword(t('turn.combat'))}</div>` : ''}
          ${dead ? '' : `<div class="t-sub">${wait === 1 ? t('pturn.next') : t('pturn.inN', { n: wait })}</div>`}`;
      }
      if (mine && !wasMyTurn) buzz([120, 80, 120]);
      wasMyTurn = mine;
    }
    VL.tickTimers(state, clockOffset);
  }
  setInterval(() => state && VL.tickTimers(state, clockOffset), 250);
  $('confirmYes').onclick = () => seat.confirmOrder(true);
  $('confirmNo').onclick = () => seat.confirmOrder(false);

  $('lifeArea').addEventListener('click', (e) => {
    const b = e.target.closest('.lbtn');
    if (b) seat.lifeTap(b);
  });

})();
