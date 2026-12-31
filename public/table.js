// The table: several players on one device, one panel per seat (up to 8 on a large screen).
//
// Every seat has its own connection and sign-in token, so the server sees ordinary players.
// Joining and editing happen on the seat page (/play?seat=<id>) in full size; the table shows the
// lobby and the game. With 2 and 4 seats the players sit opposite each other; each panel can also be turned on its own.
(() => {
  if (!VLShared.table) return;
  const $ = (id) => document.getElementById(id);
  const t = I18N.t;
  const esc = VL.esc;
  const enc = encodeURIComponent;

  // A reconnect code (?claim=…) opened here goes to a new seat.
  const claim = new URLSearchParams(location.search).get('claim');
  if (claim) {
    const id = VLShared.add();
    if (id) { location.replace(`/play?seat=${enc(id)}&claim=${enc(claim)}`); return; }
    history.replaceState(null, '', '/play');
  }

  document.querySelectorAll('body > .screen').forEach((el) => el.classList.add('hidden'));
  document.body.classList.add('table-mode');
  const root = $('table');
  root.classList.remove('hidden');
  const ids = VLShared.seats();
  root.dataset.n = String(ids.length);

  let state = null;
  const rollView = VLRoll.attach({ state: () => state, offset: () => clockOffset, light: true, busy: () => drawView.running || seats.some((s) => s.startRoll.running) });
  // The draw of the starting player; the questions of a seat wait for it (renderOverlay).
  const drawView = VLDraw.attach({ state: () => state, onStart: () => rollView.stop(), onEnd: () => { rollView.flush(); renderAll(); } });
  let clockOffset = 0; // server time − local time
  const buzz = VL.buzz;
  VLKeepAwake.startSaved();
  VL.infoButtons(); // the (i) buttons of the start sheet

  // ---------------------------------------------------------------- seats
  // Where each upright panel touches the bar (its place is in styles/play.css), in the order of the panels: a side
  // (t b l r), a corner (tl tr bl br), or - for a panel that does not.
  const MEET = {
    2: { portrait: 'b t', landscape: 'b t' },
    3: { portrait: 'b tr tl', landscape: 'b tr tl' },
    4: { portrait: 'br bl tr tl', landscape: 'br bl tr tl' },
    5: { portrait: 'b tr tl', landscape: 'br bl - tr tl' },
    6: { portrait: 'br bl tr tl', landscape: '- br bl - tr tl' },
    7: { portrait: '- br bl tr tl', landscape: 'br bl - - tr tl' },
    8: { portrait: '- - br bl tr tl', landscape: '- br bl - - tr tl' },
  };
  const portrait = matchMedia('(orientation: portrait)');
  portrait.addEventListener('change', () => seats.forEach((s) => setRot(s.el, s.no - 1)));
  const seats = ids.map((id, i) => {
    const el = document.createElement('section');
    el.className = 'seat tinted';
    el.dataset.seat = id;
    setRot(el, i);
    el.innerHTML = `<div class="seat-in">
        <div class="seat-body"></div>
        <div class="seat-ov hidden"></div>
        <button class="seat-flip" type="button" data-act="flip" data-i18n-aria="seat.flip" aria-label="${esc(t('seat.flip'))}">${VL.icon('turn-seat')}</button>
      </div>`;
    root.appendChild(el);
    // The player: login, attack, undo and the like (public/seat.js). The panel is drawn here.
    const s = VLSeat({
      socket: io({ forceNew: true, auth: { v: VL.clientVersion() } }),
      tokenKey: VLShared.tokenFor(id),
      state: () => state,
      now: () => Date.now() + clockOffset,
      redraw(rebuild) { if (rebuild) s.ovHtml = null; refresh(s); },
      say(text) {
        const err = s.body.querySelector('[data-f="undoErr"]');
        if (!err) return;
        err.textContent = text;
        clearTimeout(s.sayTimer);
        s.sayTimer = setTimeout(() => { err.textContent = ''; }, 3000);
      },
      ask: (text, { ok }) => ask(s, text, ok),
      onForget() { s.cmdOpen = false; },
      onConcede() { s.cmdOpen = false; render(s); },
    });
    Object.assign(s, {
      id, no: i + 1, el,
      body: el.querySelector('.seat-body'),
      ov: el.querySelector('.seat-ov'),
      mode: '', lastLife: null, wasMyTurn: false,
      cmdOpen: false, ask: null,
    });
    // The roll for the start, in the panel of the player. The leave button works like the others in the panel (data-act).
    s.startRoll = VLStartRoll.attach({
      box: el.querySelector('.seat-in'), only: true, state: () => state, offset: () => clockOffset, mine: () => s.me(),
      roll: (cb) => s.socket.emit('player:startRoll', {}, cb), leave: VL.shell() || VL.inServerView ? null : () => {},
      onEnd: () => { rollView.flush(); render(s); renderBar(); },
    });
    wire(s);
    return s;
  });
  const seatOf = (el) => seats.find((s) => s.el === el);
  // The card extras read over a seat's socket in the phone app (extras/source.js).
  VL.pageSocket = seats[0] ? seats[0].socket : null;

  // 2 and 4 seats: the upper panels face the players on the other side.
  function opposite(i) { return (ids.length === 2 || ids.length === 4) && i < ids.length / 2; }
  // Turns the panel, and notes for the styles (styles/play.css):
  // data-meet: the corner or side of the panel, as its player sees it, that touches the bar in the middle
  // data-flip: the side of the head with the button that turns the panel, away from the bar
  function setRot(el, i) {
    const rot = VLShared.rotated(el.dataset.seat, opposite(i));
    const upright = MEET[ids.length][portrait.matches ? 'portrait' : 'landscape'].split(' ')[i] || '-';
    const turned = { t: 'b', b: 't', l: 'r', r: 'l' };
    const meet = upright === '-' ? '' : rot ? [...upright].map((c) => turned[c]).join('') : upright;
    el.classList.toggle('rot', rot);
    if (meet) el.dataset.meet = meet; else delete el.dataset.meet;
    el.dataset.flip = meet.length === 2 && meet[1] === 'r' ? 'l' : 'r';
  }
  // In the phone app the panels go up to the top edge: what each of them keeps free there, as its player sees it.
  // A panel wide enough to have the camera in its middle, or a wide one, starts its content below it.
  function placeCut() {
    const cut = VLThemes.cut;
    const set = (s, kind, v = {}) => {
      if (kind) s.el.dataset.cut = kind; else delete s.el.dataset.cut;
      s.el.toggleAttribute('data-tight', !!v.tight);
      for (const k of ['l', 'r', 'b', 'c']) {
        if (kind) s.el.style.setProperty(`--cut-${k}`, `${Math.round(v[k])}px`); else s.el.style.removeProperty(`--cut-${k}`);
      }
    };
    for (const s of seats) {
      const r = s.el.getBoundingClientRect();
      // Sideways the camera and the round corners are at the sides: the panel goes up to the edge, its content does not.
      s.el.style.setProperty('--side-l', `${cut && r.left < 4 ? cut.sideL || 0 : 0}px`);
      s.el.style.setProperty('--side-r', `${cut && innerWidth - r.right < 4 ? cut.sideR || 0 : 0}px`);
      // At the lower edge the content stays above the system's bar. The panel's own padding counts for it.
      s.el.style.setProperty('--side-b', innerHeight - r.bottom < 4 ? 'max(0px, var(--inset-bottom) - 0.5rem)' : '0px');
      if (!cut || !(cut.bottom || cut.corner) || r.top > 4) { set(s, null); continue; }
      const round = cut.corner * 0.25; // a button this far from both edges is clear of the round corner
      let left = r.left < 4 ? round : 0;
      let right = innerWidth - r.right < 4 ? round : 0;
      let kind = 'side';
      let b = 0;
      let tight = false;
      if (cut.bottom && cut.right > r.left && cut.left < r.right) {
        b = cut.bottom;
        const mid = (cut.left + cut.right) / 2;
        const room = Math.max(cut.left - r.left, r.right - cut.right); // beside the camera
        if (r.width > 300 || room < 110) kind = 'in';
        else if (mid - r.left < r.right - mid) left = Math.max(left, cut.right - r.left + 6);
        else right = Math.max(right, r.right - cut.left + 6);
        tight = kind === 'side' && r.width - room > 40;
      }
      const rot = s.el.classList.contains('rot');
      set(s, kind, { l: rot ? right : left, r: rot ? left : right, b, c: cut.corner, tight });
    }
  }
  window.addEventListener('vl-cut', placeCut);
  window.addEventListener('resize', placeCut);
  placeCut();

  const me = (s) => s.me();
  // All players of the game sit on this device: only then it may end the game (player:again with stop).
  const allHere = () => VL.allHere(state, seats.map(me));
  let hereShown = false; // what the End-the-round buttons of the panels show
  // A seat signing in or out can change allHere() while only its own panel is redrawn: show the new
  // answer on the others too, but only the button – an open sheet or form of theirs is not rebuilt
  // (their More sheet reads allHere() when it next opens). Unchanged, nothing is touched.
  function syncHere() {
    const here = allHere();
    if (here === hereShown) return;
    hereShown = here;
    seats.forEach((x) => x.body.querySelector('[data-act="end-round"]')?.classList.toggle('hidden', !here));
  }

  function wire(s) {
    const so = s.socket;
    // Whether this table page is shown (waiting.js): shared by all seats of the page.
    const tellShown = VL.watchShown((shown) => so.emit('player:shown', { shown }));
    so.on('connect', () => {
      tellShown(true); // a new connection: the server knows nothing of this page yet
      rollView.forget(); // a roll or a draw made while offline is not replayed
      drawView.forget();
      s.helloDone = false;
      s.fresh = true; // maybe another server, with a count of its own
      s.hello();
    });
    so.on('disconnect', () => render(s));
    so.on('state', (st) => {
      if (VL.checkVersion(st)) return; // server updated: reloading with fresh files
      s.seen(st);
      // Every seat gets the same state: the first one draws all panels, the others only their own if it changed.
      if (!s.fresh && state && st.seq <= state.seq) { if (modeOf(s)[0] !== s.mode) refresh(s); else syncHere(); return; }
      s.fresh = false;
      state = st;
      clockOffset = st.serverNow - Date.now();
      document.body.classList.toggle('no-anim', st.settings.animations === false); // play.css: no fade or flashing life number, as on the phone (play.js)
      drawView.seen(st);
      seats.forEach((x) => x.startRoll.sync());
      if (st.phase === 'running') rollView.seen(st.roll); else rollView.hide();
      I18N.setLang(st.settings.language);
      VLThemes.set(st.settings.theme);
      renderAll();
    });
  }

  // An in-panel question, so it faces the player even in a turned panel.
  function ask(s, text, ok) {
    return new Promise((res) => { s.ask = { text, ok, res }; render(s); });
  }

  // ---------------------------------------------------------------- render
  function renderAll() {
    seats.forEach(render);
    hereShown = allHere();
    renderBar();
    VL.tickTimers(state, clockOffset);
  }

  function refresh(s) {
    render(s);
    syncHere();
    renderBar();
    VL.tickTimers(state, clockOffset);
  }

  function modeOf(s) {
    if (!state || !s.helloDone || !s.socket.connected) return ['connecting', null];
    if (s.notice) return ['notice', null];
    if (state.restore) return ['restore', null];
    const p = me(s);
    if (!p) return [state.phase === 'lobby' && state.players.length < state.maxPlayers ? 'join' : 'closed', null];
    return [state.phase === 'lobby' ? 'wait' : 'game', p];
  }

  const removeBtn = () => `<button type="button" class="btn" data-act="remove">${t('seat.remove')}</button>`;

  // The panel's frame is rebuilt only when its mode or the language changes; buttons stay put between updates.
  const skeleton = {
    connecting: () => `<div class="seat-center"><div class="spinner"></div><p>${t('play.connecting')}</p>${state ? `<p class="muted">${t('play.lost')}</p>` : ''}</div>`,
    restore: () => `<div class="seat-center"><div class="spinner"></div><h2>${t('rs.title')}</h2><p class="muted">${t('rs.text')}</p></div>`,
    notice: () => `<div class="seat-center"><h2 data-f="title"></h2><p class="muted" data-f="text"></p>
      <button type="button" class="btn primary" data-act="notice-ok">OK</button>${removeBtn()}</div>`,
    join: (s) => `<div class="seat-center"><h2>${t('table.player', { n: s.no })}</h2>
      <button type="button" class="btn primary big-btn" data-act="join">${t('join.submit')}</button>${removeBtn()}</div>`,
    closed: () => `<div class="seat-center"><h2 data-f="title"></h2><p class="muted">${t('closed.text')}</p>${removeBtn()}</div>`,
    wait: () => `<div class="seat-center">
        <div class="seat-av" data-f="av"></div>
        <div class="seat-name" data-f="name"></div>
        <p class="muted">${t(VL.leadsHere(state) ? 'wait.here' : 'wait.wait')}</p>
        <div class="seat-row">
          <button type="button" class="btn" data-act="edit">${t('wait.edit')}</button>
          <button type="button" class="btn danger" data-act="leave">${t('wait.leave')}</button>
          <button type="button" class="btn danger hidden" data-act="end-round">${t('end.quit')}</button>
        </div>
        <label class="awake-opt"><input type="checkbox" data-act="partner"> <span>${t('partner')}</span></label>
      </div>`,
    // The roll and errors appear in the head, Undo beside Commands: the life buttons never move for them.
    game: () => `<div class="s-head">
        <span class="s-who"><span class="g-av" data-f="av"></span><span data-f="marks"></span><span class="s-name" data-f="name"></span><span class="s-star" data-f="star"></span></span>
        <span class="s-cast hidden" data-f="cast"><span class="s-cast-text" data-f="castText"></span><button type="button" class="btn s-cast-hide" data-act="cast-hide">${esc(t('cards.hideDash'))}</button></span>
        <span class="s-note"><span class="s-dice dice-result" data-f="dice" aria-live="polite"></span><span class="undo-err" data-f="undoErr" role="alert"></span><span class="undo-err" data-f="rollErr" role="alert"></span></span>
      </div>
      <div class="s-turn" data-f="turn"></div>
      <div class="s-life">
        <div class="g-life" data-f="life"></div>
      </div>
      <div class="s-status" data-f="status"></div>
      <div class="s-acts">
        <div class="atk-out s-atk-out" data-f="atkOut" aria-live="polite"></div>
        <button type="button" class="s-cmd" data-act="cmd" data-f="cmd"></button>
        <button type="button" class="undo-btn off" data-act="undo" data-f="undo" aria-label="${esc(t('undo'))}">${VL.icon('undo')}<span class="undo-txt">${esc(t('undo'))}</span></button>
        <button type="button" class="atk-btn s-atk hidden" data-act="atk-open" data-f="atk">${VL.icon('attack')}<span>${esc(t('atk.open'))}</span></button>
      </div>`,
  };

  function render(s) {
    const [mode, p] = modeOf(s);
    s.el.dataset.mode = mode;
    if (p) {
      const hex = VL.hexOf(state, p);
      s.el.style.setProperty('--c', hex);
      s.el.style.setProperty('--t', VL.textOn(hex));
    } else {
      s.el.style.removeProperty('--c');
      s.el.style.removeProperty('--t');
    }
    // The panel has the look of its player (see VL.lookAttrs).
    const own = !!p && VL.lookOf(state, p) !== state.settings.theme;
    s.el.classList.toggle('look', own);
    if (own) s.el.dataset.theme = p.theme; else delete s.el.dataset.theme;
    if (mode !== s.mode) {
      s.mode = mode;
      s.lastLife = null;
      if (mode !== 'game') { s.cmdOpen = false; s.reset(); }
    }
    // The fixed texts of a panel are written once per mode, so a new language writes them again.
    const built = `${mode} ${I18N.lang}`;
    if (built !== s.built) {
      s.built = built;
      s.body.innerHTML = skeleton[mode](s);
    }
    const f = (name) => s.body.querySelector(`[data-f="${name}"]`);
    if (mode === 'notice') {
      f('title').textContent = t(s.notice.title);
      f('text').textContent = t(s.notice.text, s.notice.params);
    } else if (mode === 'closed') {
      const full = state.phase === 'lobby';
      f('title').textContent = t(full ? 'closed.full' : 'closed.running');
    } else if (mode === 'wait') {
      VL.setHtml(f('av'), VL.avatarSvg(state, p));
      f('av').classList.toggle('low', VL.lowLife(p, state));
      f('name').textContent = p.name;
      const two = s.body.querySelector('[data-act="partner"]');
      two.checked = !!p.partner;
      two.closest('label').classList.toggle('hidden', !VL.partOn(state, 'cmd'));
      // End the round (sign everybody on this device out, as in the dialog after a win): only in the lobby
      // and only when all players sit on this device, beside Edit and Leave, as visible as they are.
      s.body.querySelector('[data-act="end-round"]')?.classList.toggle('hidden', !allHere());
    } else if (mode === 'game') {
      renderGame(s, p, f);
    }
    renderOverlay(s, p, mode);
  }

  function renderGame(s, p, f) {
    VL.setHtml(f('av'), VL.avatarSvg(state, p));
    f('av').classList.toggle('low', VL.lowLife(p, state));
    f('name').textContent = p.name;
    const star = p.id === state.startPlayerId;
    f('star').textContent = star ? '★' : '';
    // The star is a picture for the eye: a screen reader and a tooltip get the word.
    const starEl = f('star');
    if (star) starEl.setAttribute('role', 'img'); else starEl.removeAttribute('role');
    if (star) starEl.setAttribute('aria-label', t('tile.start')); else starEl.removeAttribute('aria-label');
    starEl.title = star ? t('tile.start') : '';
    const marks = VL.markIconsHtml(state, p);
    VL.setHtml(f('marks'), marks);
    const lifeEl = f('life');
    lifeEl.parentNode.dataset.layout = state.settings.lifeLayout === 'value' ? 'value' : 'sign';
    // The life buttons follow the steps of the game (also when the game master changes them).
    const steps = VL.stepsOf(state.settings).join();
    if (lifeEl.parentNode.dataset.steps !== steps) {
      const box = lifeEl.parentNode;
      box.dataset.steps = steps;
      box.dataset.n = String(steps.split(',').length);
      box.querySelectorAll('.lbtn').forEach((b) => b.remove());
      lifeEl.insertAdjacentHTML('beforebegin', VL.lifeBtnsHtml(state.settings, 'minus', 'data-act="life"'));
      lifeEl.insertAdjacentHTML('afterend', VL.lifeBtnsHtml(state.settings, 'plus', 'data-act="life"'));
    }
    // Who gave up (own or a team mate's with shared life) cannot count life here either.
    const gaveUp = VL.gaveUp(p, state);
    lifeEl.parentNode.querySelectorAll('.lbtn').forEach((b) => { b.disabled = gaveUp; });
    lifeEl.innerHTML = VL.lifeHtml(state, p);
    lifeEl.dataset.len = String(p.life).length; // the goal is small and not counted; // three characters or more get a smaller size
    if (s.lastLife !== null && s.lastLife !== p.life) {
      lifeEl.classList.remove('down', 'up');
      void lifeEl.offsetWidth;
      lifeEl.classList.add(p.life < s.lastLife ? 'down' : 'up');
    }
    s.lastLife = p.life;

    const win = VL.winner(state);
    const st = f('status');
    if (win) {
      const iWon = win.players.some((o) => o.id === p.id);
      st.className = `s-status g-win${iWon ? ' me' : ''}`;
      const text = iWon ? t(win.team ? 'game.winTeam' : 'game.winYou') : t('game.winOther', { name: VL.sideName(win) });
      if (!st.querySelector('.win-more') || st.textContent !== text) st.innerHTML = VLEnd.lineHtml(text);
    } else if (VL.outOpen(p, state)) {
      st.className = 's-status g-dead';
      st.innerHTML = `${esc(t('out.q'))} <button type="button" class="atk-btn s-back" data-act="out" data-on="1">${esc(t('out.confirm'))}</button>`;
    } else if (VL.isDead(p, state)) {
      st.className = 's-status g-dead';
      st.textContent = VL.outLabel(p, state);
      if (p.out && !VL.gaveUp(p, state)) st.insertAdjacentHTML('beforeend', ` <button type="button" class="atk-btn s-back" data-act="out" data-on="0">${VL.icon('undo')}${esc(t('out.back'))}</button>`);
    } else {
      st.className = 's-status hidden';
      st.textContent = '';
    }
    // The way back is right here, not only in the sheet, also when conceding ended the game.
    if (p.conceded && VL.partOn(state, 'concede')) st.insertAdjacentHTML('beforeend', ` <button type="button" class="atk-btn s-back" data-act="concede">${VL.icon('undo')}${esc(t('concede.off'))}</button>`);

    const maxCmd = VL.partOn(state, 'cmd') ? Math.max(0, ...VL.cmdValues(p)) : 0;
    const cmd = f('cmd');
    VL.setHtml(cmd, `${VL.icon('chevron')}<span class="cmd-txt">${t('table.cmd')}${maxCmd ? ` <span class="cmd-max${VL.cmdLethal(state, maxCmd) ? ' lethal' : ''}">· ${t('game.cmdMax', { n: maxCmd, max: VL.cmdMax(state) })}</span>` : ''}</span>`);
    cmd.classList.toggle('open', s.cmdOpen);
    cmd.classList.toggle('hidden', !VL.moreHas(state, p)); // nothing in the sheet: Undo takes the row
    if (!VL.moreHas(state, p)) s.cmdOpen = false;

    renderTurn(s, p, win, f('turn'));
    s.sync(p);
    f('atk').classList.toggle('hidden', !s.canAttack(p));
    const out = f('atkOut');
    const outHtml = s.attackOn() ? VL.attackOutHtml(state, p, 'data-act="atk"') : '';
    if (out.dataset.html !== outHtml) { out.dataset.html = outHtml; VL.replaceKeepFocus(out, outHtml); }
    syncUndo(s, p);
    syncCast(s, p, f);
  }

  // What is on the dashboard, in the head of this panel between the name and the
  // turn-around button: there only where the showing player sits (their own seat
  // may hide it). Without it the head is exactly as before: nothing is reserved.
  function syncCast(s, p, f) {
    const el = f('cast');
    if (!el) return;
    const cardsOn = !!(state && state.features && state.features.cards === true);
    const c = cardsOn ? state.features.cast : null;
    const may = !!(c && p && c.byId === p.id);
    el.classList.toggle('hidden', !may);
    el.classList.toggle('is-on', may);
    if (may) {
      const text = t('cards.onDash', { name: c.name });
      f('castText').textContent = text;
      f('castText').title = text; // the cut text in full, for whoever looks closer
    }
  }

  // ---------------------------------------------------------------- direct attack
  // As on the phone, with the forms kept per seat: the sheet and the dialog are overlays of the seat
  // (renderOverlay), so the other seats stay usable.
  const blockDialog = (s) => `<div class="seat-card blk-card" role="alertdialog" aria-label="${esc(t('atk.open'))}">${VL.blockDialogHtml(state, s.blkAttack, s.blkForm, 'data-act="blk"', { undo: s.blkUndo })}</div>`;
  const attackSheet = (s, p) => `<div class="seat-sheet atk-sheet" role="dialog" aria-label="${esc(t('atk.open'))}">${VL.attackSheetHtml(state, p, s.atkForm, 'data-act="atk"')}</div>`;
  const drainSheet = (s, p) => `<div class="seat-sheet atk-sheet" role="dialog" aria-label="${esc(t('drn.title'))}">${VL.drainSheetHtml(state, p, s.drnForm, 'data-act="drn"')}</div>`;

  // "Undo" in the seat for 8 s after the player's own change.
  function syncUndo(s, p) {
    const btn = s.body.querySelector('[data-f="undo"]');
    if (!btn) return;
    const e = s.undoEntry(p);
    btn.classList.toggle('off', !e); // dimmed, not hidden
    btn.disabled = !e;
    VL.undoLeft(btn, e, Date.now() + clockOffset);
    // The block dialog covers the button: it carries its own Undo while one is possible.
    if (s.blkAttack && !!e !== s.blkUndo) render(s);
    const d = s.body.querySelector('[data-f="dice"]');
    if (d) {
      const roll = state.roll;
      const html = VL.rollLineHtml(state, roll, Date.now() + clockOffset);
      VL.setHtml(d, html);
    }
  }

  // A text about combat with the icon in place of the symbol it may start with.
  const withSword = (text) => VL.icon('attack') + esc(text);
  function renderTurn(s, p, win, el) {
    const tn = state.turn;
    const on = !win && tn && tn.status !== 'off';
    el.classList.toggle('hidden', !on);
    el.classList.remove('mine');
    if (!on) { s.wasMyTurn = false; el.innerHTML = ''; return; }
    const name = (id) => VL.nameHtml(state, id);
    if (tn.status === 'seating') {
      el.innerHTML = `<span class="t-msg">${t('pturn.seating')}</span>`;
    } else if (tn.status === 'confirm') {
      const k = tn.order.indexOf(p.id);
      el.innerHTML = `<span class="t-msg">${k === tn.confirmed ? t('pturn.pleaseConfirm') : t('pturn.waitFor', { name: name(tn.order[tn.confirmed]), i: tn.confirmed + 1, n: tn.order.length })}</span>`;
    } else if (tn.status === 'running') {
      const mine = tn.order[tn.active] === p.id;
      el.classList.toggle('mine', mine);
      // The end-turn button is kept between updates, so a tap is never lost.
      const combat = VL.inCombat(state);
      const timer = VL.canPause(state);
      const key = `${mine ? `mine:${tn.number}` : `other:${tn.order[tn.active]}`}:${combat}:${timer}`;
      if (el.dataset.key !== key) {
        el.dataset.key = key;
        // With the turn timer: the active player pauses it for the combat phase (unless that is off).
        const combatBtn = timer
          ? `<button type="button" class="btn s-combat${combat ? ' on' : ''}" data-act="combat" data-on="${!combat}">${combat ? t('pturn.combatEnd') : withSword(t('pturn.combat'))}</button>` : '';
        el.innerHTML = mine
          ? `<span class="t-label">${t('pturn.mine', { n: tn.number })}</span><span class="t-timer" data-turn-timer></span>
             <span class="s-btns">${combatBtn}<button type="button" class="btn primary s-end" data-act="end">${t('pturn.end')}</button></span>`
          : `<span class="t-label">${t('pturn.other', { name: name(tn.order[tn.active]) })}</span><span class="t-timer" data-turn-timer></span>
             ${combat ? `<span class="t-combat">${withSword(t('turn.combat'))}</span>` : ''}`;
      }
      if (mine && !s.wasMyTurn) buzz([120, 80, 120]);
      s.wasMyTurn = mine;
      return;
    }
    el.dataset.key = '';
  }

  // Overlays inside the panel: a question, the seating confirmation, the commander damage.
  function renderOverlay(s, p, mode) {
    let html = '';
    const tn = state && state.turn;
    if (s.ask) {
      html = `<div class="seat-card"><p>${esc(s.ask.text)}</p>
        <div class="seat-row"><button type="button" class="btn" data-act="ask-no">${t('dlg.cancel')}</button>
        <button type="button" class="btn danger" data-act="ask-yes">${esc(s.ask.ok)}</button></div></div>`;
    } else if (mode === 'game' && s.blkAttack) {
      html = blockDialog(s);
    } else if (mode === 'game' && tn && tn.status === 'confirm' && tn.order.indexOf(p.id) === tn.confirmed && !VL.winner(state) && !drawView.running && !s.startRoll.running) {
      const k = tn.confirmed;
      const name = (id) => VL.nameHtml(state, id);
      html = `<div class="seat-card order-card"><h2>${t('confirm.title')}</h2>
        <p>${k === 0 ? t('pturn.first') : t('pturn.after', { name: name(tn.order[k - 1]) })}</p>
        <ol class="confirm-order">${tn.order.map((id) => `<li class="${id === p.id ? 'me' : ''}">${name(id)}</li>`).join('')}</ol>
        <div class="confirm-acts"><button type="button" class="btn primary" data-act="confirm-yes">${t('confirm.yes')}</button>
        <button type="button" class="btn" data-act="confirm-no">${t('confirm.no')}</button></div></div>`;
    } else if (mode === 'game' && s.atkForm) {
      html = attackSheet(s, p);
    } else if (mode === 'game' && s.drnForm) {
      html = drainSheet(s, p);
    } else if (mode === 'game' && s.cmdOpen) {
      html = cmdSheet(s, p);
    }
    s.ov.classList.toggle('hidden', !html);
    if (s.ovHtml !== html) {
      s.ovHtml = html;
      // Keep what is being typed into the counter name field across an update from elsewhere.
      const input = s.ov.querySelector('.ctr-input');
      const typed = input ? input.value : '';
      const focused = input && document.activeElement === input;
      const err = s.ov.querySelector('.ctr-err');
      const errText = err ? err.textContent : '';
      (s.cmdOpen ? VL.updateRows : VL.replaceKeepFocus)(s.ov, html);
      const next = s.ov.querySelector('.ctr-input');
      if (next && typed) next.value = typed;
      if (next && focused) next.focus();
      const nextErr = s.ov.querySelector('.ctr-err');
      if (nextErr) nextErr.textContent = errText;
    }
    const confirm = s.ov.querySelector('.blk-confirm');
    if (confirm) {
      confirm.disabled = s.blkBusy;
      // A new attack puts the focus on Confirm, unless someone is busy in another seat.
      const a = document.activeElement;
      if (s.blkFresh && (!a || a === document.body || s.el.contains(a))) confirm.focus();
    }
    s.blkFresh = false;
  }

  function cmdSheet(s, p) {
    const rows = VL.cmdRowsHtml(state, p, 'data-act="cbtn"');
    const concede = VL.concedeLabel(p, state);
    const marks = VL.markersHtml(state, p, 'data-act="mk"');
    const ctr = VL.countersHtml(state, p, 'data-act="ctr"');
    const shared = VL.sharedHtml(state, 'data-act="shared"');
    const cmdOn = VL.partOn(state, 'cmd');
    const ctrOn = VL.partOn(state, 'counters');
    return `<div class="seat-sheet">
      <div class="sheet-head"><h2>${t(cmdOn ? 'game.cmdTitle' : 'table.cmd')}</h2><button type="button" class="sheet-close" data-act="cmd" aria-label="${esc(t('dlg.cancel'))}">✕</button></div>
      ${cmdOn ? `<div class="cmd-list">${rows || `<p class="cmd-hint">${t('game.noOpp')}</p>`}</div>
      <label class="awake-opt"><input type="checkbox" data-act="partner"${p.partner ? ' checked' : ''}> <span>${t('partner')}</span></label>` : ''}
      ${marks ? `<div class="mk-wrap">${marks}</div>` : ''}
      ${shared ? `<div class="mk-wrap">${shared}</div>` : ''}
      ${VL.canDrain(p, state) ? `<div class="act-row"><button type="button" class="atk-btn" data-act="drn-open">${VL.icon('drain')}${esc(t('drn.open'))}</button></div>` : ''}
      ${ctr ? `<h2 class="sheet-sub">${t('ctr.title')}</h2>
      <div class="cmd-list">${ctr}</div>` : ''}
      ${ctrOn ? VL.counterFormHtml(p) : ''}
      ${VL.partsHelpHtml(state, s.helpOpen)}
      ${concede ? `<button type="button" class="atk-btn concede-btn" data-act="concede">${concede}</button>` : ''}
      ${VL.shell() || VL.inServerView || !allHere() ? '' : `<button type="button" class="atk-btn concede-btn" data-act="stop">${esc(t('game.stop'))}</button>`}
      ${VL.shell() || VL.inServerView ? '' : `<button type="button" class="atk-btn concede-btn" data-act="leave">${esc(t('game.leave'))}</button>`}
      <button type="button" class="dice-btn dice-cancel" data-act="cmd">${esc(t('dlg.cancel'))}</button>
    </div>`;
  }

  // ---------------------------------------------------------------- bar in the middle
  // One round button (radial.js) with the actions in a circle around it; Start stays beside it in the lobby.
  // In the phone app the button for the app's menu, in every phase. In the lobby also: add a player, install as app,
  // full screen. During the game the dice of the whole table instead of these.
  const bar = document.createElement('div');
  bar.className = 'table-bar';
  bar.dataset.n = String(ids.length); // the bar moves to a point where panels meet (styles/play.css)
  bar.innerHTML = `<button type="button" class="bar-btn bar-start hidden" aria-haspopup="dialog">${VL.icon('quick')}<span data-i18n="table.start">${esc(t('table.start'))}</span></button>
    <button type="button" class="bar-btn" data-bar="add" data-i18n-aria="seat.add" aria-label="${esc(t('seat.add'))}">＋</button>
    <button type="button" class="bar-btn pwa-install" data-i18n-aria="pwa.install" aria-label="${esc(t('pwa.install'))}">${VL.icon('device')}</button>
    <button type="button" class="bar-btn pwa-fs" data-i18n-aria="pwa.fullscreen" aria-label="${esc(t('pwa.fullscreen'))}">${VL.icon('fullscreen')}</button>
    <button type="button" class="bar-dice hidden" data-i18n-aria="dice.title" aria-label="${esc(t('dice.title'))}" aria-haspopup="dialog">${VL.icon('d6')}</button>
    <button type="button" class="bar-plane hidden" data-i18n-aria="planar.title" aria-label="${esc(t('planar.title'))}" aria-haspopup="dialog">${VL.icon('plane')}</button>
    <button type="button" class="bar-cards hidden" data-i18n-aria="cards.title" aria-label="${esc(t('cards.title'))}" aria-haspopup="dialog">${VL.icon('cards')}</button>`;
  document.body.appendChild(bar);
  const addBtn = bar.querySelector('[data-bar="add"]');
  const installBtn = bar.querySelector('.pwa-install');
  const fsBtn = bar.querySelector('.pwa-fs');
  addBtn.onclick = () => {
    const id = VLShared.add();
    if (id) location.href = `/play?seat=${enc(id)}`;
  };
  // The dice: the dialog of the player page. The result appears in every panel.
  const dice = bar.querySelector('.bar-dice');
  const planeBtn = bar.querySelector('.bar-plane');
  const cardsBtn = bar.querySelector('.bar-cards');
  const diceBox = $('diceSheet');
  document.body.appendChild(diceBox);
  const planeBox = $('planeSheet');
  document.body.appendChild(planeBox);
  // Planechase in its own sheet (extras/planes.js), for the active player: nothing is loaded
  // or drawn while state.planar is null.
  const PLANAR_EVENTS = { roll: 'player:planarRoll', walk: 'player:planeswalk', chaos: 'player:planarChaos', onward: 'player:planeswalk' };
  const planeDiceBox = document.createElement('div');
  planeDiceBox.id = 'planeDiceTable';
  $('planeGroup').appendChild(planeDiceBox);
  let planesLoadTried = false;
  function loadPlanesTable() {
    if (window.VLPlanes || planesLoadTried) return;
    const door = VL.planes;
    if (!door || typeof door.load !== 'function') return;
    planesLoadTried = true;
    door.load().then((ok) => {
      if (!ok) { planesLoadTried = false; return; }
      syncPlaneDice();
    }, () => { planesLoadTried = false; });
  }
  // The seat that sends a planar action: with turns the active player's seat; without turns
  // (planar.by null) the first connected living seat. The one mayAct of planes.js decides.
  const activePlaneSeat = () => {
    const plan = state && state.planar;
    if (!plan) return null;
    const api = window.VLPlanes;
    return seats.find((s) => {
      const p = me(s);
      if (!p || !s.socket.connected) return false;
      if (api && typeof api.mayAct === 'function') {
        return api.mayAct(plan, { playerId: p.id, dead: VL.isDead(p, state), won: !!VL.winner(state) });
      }
      return (plan.by == null || plan.by === '') || plan.by === p.id; // before planes.js is there
    }) || null;
  };
  // The plane's card through the one cache of planes.js, so the group here shows the German
  // name on a German page as soon as the card is known.
  let planeCardWanted = '';
  function ensurePlaneCardTable(plan) {
    const api = window.VLPlanes;
    const id = plan && plan.card && plan.card.id;
    if (!api || !id || typeof api.loadCard !== 'function' || planeCardWanted === id) return;
    if (typeof api.cachedCard === 'function' && api.cachedCard(id)) return;
    planeCardWanted = id;
    api.loadCard(id).then(() => {
      if (state && state.planar && state.planar.card.id === id) syncPlaneDice();
    }, () => { planeCardWanted = ''; });
  }
  // The shown plane: while the die rolls the old name stands, at die.until the new one
  // (planes.displayPlan, as on the dashboard and the phone). The group reads it.
  let planeShown = null;
  let planeErr = '';
  let planeErrTimer = 0;
  function shownPlaneTable(plan) {
    const api = window.VLPlanes;
    if (!plan) { planeShown = null; return null; }
    planeShown = api && typeof api.displayPlan === 'function'
      ? api.displayPlan(plan, planeShown, Date.now() + clockOffset) || plan : plan;
    return planeShown;
  }
  async function openPlaneSheetTable(fromBtn) {
    const plan = state && state.planar;
    if (!plan) return;
    buzz();
    let ok = false;
    try {
      ok = VL.planes && VL.planes.open ? await VL.planes.open({
        plan, t, lang: () => state.settings.language, now: () => Date.now() + clockOffset, returnFocus: fromBtn || undefined,
      }) : false;
    } catch { ok = false; }
    if (!ok) sayCards(t('play.offline'));
  }
  function syncPlaneDice() {
    const plan = state && state.planar;
    if (!plan) { shownPlaneTable(null); VL.setHtml(planeDiceBox, ''); return; }
    loadPlanesTable();
    ensurePlaneCardTable(plan);
    const api = window.VLPlanes;
    if (!api || typeof api.groupHtml !== 'function') { VL.setHtml(planeDiceBox, ''); return; }
    const mine = !!activePlaneSeat();
    const card = typeof api.cachedCard === 'function' ? api.cachedCard(plan.card.id) : null;
    const shown = shownPlaneTable(plan);
    VL.setHtml(planeDiceBox, api.groupHtml(plan, {
      t, mine, now: Date.now() + clockOffset, sheet: true, card, prevPlan: shown, animations: !VL.noMotion(state), error: planeErr,
    }));
  }
  function planeAct(act) {
    const s = activePlaneSeat();
    if (!s) return;
    buzz();
    // The plane sheet stays open (its click handler does not close it for planar buttons):
    // the result stands in the group. Errors stand there too, and in the seats as before.
    s.socket.emit(PLANAR_EVENTS[act], {}, (r) => {
      if (r && r.ok) return;
      planeErr = I18N.err(r);
      syncPlaneDice();
      clearTimeout(planeErrTimer);
      planeErrTimer = setTimeout(() => { planeErr = ''; syncPlaneDice(); }, 3000);
      const errs = seats.map((x) => x.body.querySelector('[data-f="rollErr"]')).filter(Boolean);
      const say = (text) => errs.forEach((el) => { el.textContent = text; });
      say(planeErr);
      setTimeout(say, 3000, '');
    });
  }
  const rollLock = () => VL.rollLocked(state, Date.now() + clockOffset);
  dice.onclick = () => { if (rollLock()) return; $('diceBtns').innerHTML = state && VL.partOn(state, 'dice') ? VL.diceHtml() : ''; syncPlaneDice(); diceBox.showModal(); };
  // The roll buttons are off while a roll runs; the answer of the server is the same (err.rollRunning).
  setInterval(() => {
    if (!state) return;
    const locked = rollLock();
    dice.disabled = locked;
    if (diceBox.open) for (const b of $('diceBtns').querySelectorAll('button')) b.disabled = locked; // the same buttons: a click and the focus last
    syncPlaneDice(); // the planar buttons go on and off with die.until, without a new state
  }, 200);
  diceBox.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b && e.target !== diceBox) return;
    diceBox.close();
    if (b && b.dataset.roll) rollDice(b.dataset.roll);
  });
  planeBtn.onclick = () => { syncPlaneDice(); planeBox.showModal(); };
  planeBox.addEventListener('click', (e) => {
    const openBtn = e.target.closest ? e.target.closest('[data-plane-open]') : null;
    if (openBtn) { void openPlaneSheetTable(openBtn); return; } // over the plane sheet; closing returns here
    const b = e.target.closest('button');
    if (!b && e.target !== planeBox) return;
    if (b && b.dataset.planar) { planeAct(b.dataset.planar); return; } // stays open: the result stands in the group
    planeBox.close();
  });
  function rollDice(kind) {
    const s = seats.find((x) => me(x) && x.socket.connected);
    if (!s) return;
    buzz();
    s.socket.emit('player:roll', { kind, table: true }, (r) => {
      if (r && r.ok) return;
      const errs = seats.map((x) => x.body.querySelector('[data-f="rollErr"]')).filter(Boolean);
      const say = (text) => errs.forEach((el) => { el.textContent = text; });
      say(I18N.err(r));
      setTimeout(say, 3000, '');
    });
  }
  // Cards: the sheet comes from extras (VL.cards), one for the whole table. It closes like the dice sheet
  // when a player has to decide something, when the game is won, and when the cards are deleted.
  const closeCards = () => { if (VL.cards && VL.cards.close) VL.cards.close(); };
  const mustDecide = () => !!document.querySelector('.vl-dialog[open]') || seats.some((s) => {
    if (s.ask || s.blkAttack) return true;
    const tn = state && state.turn;
    const p = me(s);
    return !!(p && tn && tn.status === 'confirm' && tn.order.indexOf(p.id) === tn.confirmed);
  });
  function sayCards(text) {
    const errs = seats.map((x) => x.body.querySelector('[data-f="undoErr"]')).filter(Boolean);
    const say = (x) => errs.forEach((el) => { el.textContent = x; });
    say(text);
    setTimeout(say, 3000, '');
  }
  // The seat whose player shows or hides: the seat that opened the sheet if known
  // (the panel last used here), else the first player of this device.
  let castOpener = null;
  let lastSeat = null;
  function castSeat() {
    if (castOpener && me(castOpener)) return castOpener;
    if (lastSeat && me(lastSeat)) return lastSeat;
    return seats.find((x) => me(x) && x.socket.connected) || seats.find(me) || null;
  }
  function openerSeat() {
    const a = document.activeElement;
    const inSeat = a && a.closest ? seatOf(a.closest('.seat')) : null;
    return inSeat || castSeat();
  }
  const castNow = () => (state && state.features && state.features.cards === true && state.features.cast) || null;
  const castItem = (x) => (x && x.kind === 'word'
    ? { kind: 'word', id: String(x.id || ''), name: String(x.name || '') }
    : { kind: 'card', id: String((x && x.id) || ''), name: String((x && x.name) || '') });
  const castShown = (it) => {
    const c = castNow();
    const s = castSeat();
    return !!(c && s && me(s) && c.byId === me(s).id && c.kind === it.kind && c.id === it.id);
  };
  // The action of the sheet, sent with the socket of the seat above; errors as a short line there.
  const cardAction = {
    label(x) { return t(castShown(castItem(x)) ? 'cards.hideDash' : 'cards.showDash'); },
    disabled() { return !state || state.displays === 0; },
    hint() { return !state || state.displays === 0 ? t('cards.noDashLine') : ''; },
    run(x) {
      const it = castItem(x);
      const hide = castShown(it);
      const s = castSeat();
      if (!s) return { errorText: t('err.notPossible') };
      return new Promise((res) => s.socket.emit(hide ? 'player:cardHide' : 'player:cardShow', hide ? {} : { kind: it.kind, id: it.id },
        (r) => res(r && r.ok ? undefined : { errorText: I18N.err(r) || t('err.notPossible') })));
    },
  };
  cardsBtn.onclick = async () => {
    buzz();
    castOpener = openerSeat();
    let ok = false;
    try { ok = VL.cards && VL.cards.open ? await VL.cards.open({ action: cardAction }) : false; } catch { ok = false; }
    if (!ok) sayCards(t('play.offline')); // the short message for a lost connection
  };
  // The one button in the middle: the actions above sit in a circle around it (public/radial.js).
  // With one action the centre button is that action at once; renderBar tells it which there are.
  const radial = VLRadial.attach(bar, {
    buttons: [addBtn, installBtn, fsBtn, dice, planeBtn, cardsBtn],
    // The short word of each action in the circle (radial.* in i18n.js); the aria-labels stay long.
    word: (el) => (el.hasAttribute('data-app-menu') ? 'radial.menu' : el === addBtn ? 'radial.add' : el === installBtn ? 'radial.install'
      : el === fsBtn ? 'radial.fullscreen' : el === dice ? 'radial.dice' : el === planeBtn ? 'radial.plane' : el === cardsBtn ? 'radial.cards' : ''),
  });
  let barPhase = '';
  let wasDecide = false;
  let wasWon = false;
  let wasDialog = false;
  // Starting the game here: the modes that fit the number of players, each with its default settings. Only while
  // everybody who joined sits on this device.
  const startBtn = bar.querySelector('.bar-start');
  const startBox = $('startSheet');
  document.body.appendChild(startBox);
  document.body.appendChild($('endSheet')); // the end of the game: end.js
  const startModes = () => {
    if (!state || state.phase !== 'lobby' || state.restore || !state.settings.quickplay) return [];
    if (!seats.every(me) || state.players.length !== seats.length) return [];
    return state.formats.filter((f) => f.life != null && VL.quickCounts(f, state.maxPlayers).includes(seats.length));
  };
  const tokens = () => seats.map((x) => { try { return localStorage.getItem(x.tokenKey); } catch { return null; } });
  function renderStart() {
    const modes = startModes();
    startBtn.classList.toggle('hidden', !modes.length);
    root.classList.toggle('can-start', modes.length > 0); // nobody waits for the game master then
    if (!modes.length && startBox.open) startBox.close();
    if (!startBox.open) return;
    // With the starting player drawn by hand only the console can start the game as it is set there.
    // The settings' own mode is offered first; the same mode is not listed twice.
    // A mode with a text gets its (i) beside it, never inside the button.
    const row = (button, f, name) => {
      const key = VL.modeInfoKey(f);
      const info = key ? `<button type="button" class="info-btn" data-info="${esc(key)}" aria-expanded="false" aria-label="${esc(t('info.open') + ': ' + name)}">i</button>` : '';
      return `<div class="info-row">${button}${info}</div>`;
    };
    const ownMode = state.formats.find((f) => f.id === state.settings.format);
    // The first button starts with the rules of the console: other life or goal than the mode, no (i).
    const ownInfo = ownMode && state.settings.startingLife === ownMode.life && (state.settings.goal || null) === (ownMode.goal || null) ? ownMode : undefined;
    const own = state.settings.startMode !== 'manual' ? row(`<button type="button" class="btn primary start-mode" data-mode-id="current"><b>${esc(t('table.startSet', { mode: VL.formatLabel(state) }))}</b> <span>${esc(VL.lifeGoalText(state.settings.startingLife, state.settings.goal))}</span></button>`, ownInfo, VL.formatLabel(state)) : '';
    const rest = own ? modes.filter((f) => f.id !== state.settings.format) : modes;
    const btn = (f) => row(`<button type="button" class="btn start-mode" data-mode-id="${esc(f.id)}"><b>${esc(VL.formatName(f))}</b> <span>${esc(VL.lifeGoalText(f.life, f.goal))}</span></button>`, f, VL.formatName(f));
    const groups = VL.modeGroups(rest);
    const html = own + groups.map((g) => {
      const items = (groups.length > 1 ? `<h3 class="start-group">${esc(VL.groupName(g.id))}</h3>` : '') + g.modes.map(btn).join('');
      return groups.length > 1 ? `<div class="start-col">${items}</div>` : items;
    }).join('');
    VL.setHtml($('startModes'), html);
  }
  startBtn.onclick = () => { radial.close(); $('startError').textContent = ''; startBox.showModal(); renderStart(); };
  startBox.addEventListener('click', (e) => {
    if (e.target.closest('.info-btn')) return; // the (i) opens its text and starts nothing
    if (e.target === startBox || e.target.closest('#startCancel')) return startBox.close();
    const b = e.target.closest('.start-mode');
    const s = b && seats.find((x) => me(x) && x.socket.connected);
    if (!s) return;
    buzz();
    s.socket.emit('player:startTable', { format: b.dataset.modeId, tokens: tokens() }, (r) => {
      if (r && r.ok) startBox.close(); else $('startError').textContent = I18N.err(r);
    });
  });
  function renderBar() {
    renderStart();
    addBtn.classList.toggle('hidden', !state || !VLShared.canAdd());
    VLPwa.sync();
    const menu = VL.appMenu(bar, { place: 'start', symbol: true });
    const play = !!state && state.phase === 'running' && !state.restore && seats.some(me);
    const rolls = play && VL.partOn(state, 'dice');
    const diceOn = rolls && !seats.some((s) => s.startRoll.running); // not while everybody rolls for the start
    dice.classList.toggle('hidden', !diceOn);
    const planeOn = play && !!state.planar && !seats.some((s) => s.startRoll.running);
    planeBtn.classList.toggle('hidden', !planeOn);
    const cardsShown = play && !!(state.features && state.features.cards === true); // room in the bar, also during the start roll
    const cardsOn = cardsShown && !seats.some((s) => s.startRoll.running);
    cardsBtn.classList.toggle('hidden', !cardsOn);
    // The actions of the circle: the app's menu in every phase, the lobby buttons in the lobby,
    // dice and cards in the game. Each keeps the hidden state it was just given.
    const lobbyPhase = !!state && state.phase === 'lobby';
    const phaseNow = state ? state.phase : '';
    const phaseChanged = !!barPhase && !!phaseNow && barPhase !== phaseNow; // from one known phase to another, not from '' to the first
    if (phaseNow) barPhase = phaseNow;
    const radialActs = [menu, lobbyPhase ? addBtn : null, lobbyPhase ? installBtn : null, lobbyPhase ? fsBtn : null, dice, planeBtn, cardsBtn]
      .filter((el, i, a) => el && a.indexOf(el) === i && !el.classList.contains('hidden'));
    radial.sync(radialActs);
    if (state && seats.every((s) => s.helloDone)) {
      VLEnd.sync(play ? state : null, {
        all: seats.every(me) && state.players.length === seats.length,
        send: (data, cb) => {
          const s = seats.find((x) => me(x) && x.socket.connected);
          if (s) s.socket.emit('player:again', { ...data, tokens: tokens() }, cb); else cb({ error: 'err.notPossible' });
        },
        sendNext: (data, cb) => {
          const s = seats.find((x) => me(x) && x.socket.connected);
          if (s) s.socket.emit('player:next', data, cb); else cb({ error: 'err.notPossible' });
        },
        offset: () => clockOffset,
        quit: () => { VLShared.setAll([]); location.replace('/play'); },
      });
      VLClockAsk.sync(play ? state : null, {
        all: seats.every(me) && state.players.length === seats.length,
        answer: (goOn, cb) => {
          const s = seats.find((x) => me(x) && x.socket.connected);
          if (s) s.socket.emit('player:clock', { goOn, tokens: tokens() }, cb); else cb({ error: 'err.notPossible' });
        },
        offset: () => clockOffset,
      });
    }
    syncPlaneDice();
    if (!diceOn && diceBox.open) diceBox.close();
    if (!planeOn && planeBox.open) planeBox.close();
    if (VL.cards && VL.cards.update) { try { VL.cards.update(state); } catch (e) { /* relabels on the next state */ } }
    if (!cardsOn || (state && VL.winner(state)) || mustDecide()) closeCards();
    // The circle closes only on the change: a player who has to decide, a won game, a real phase
    // change or a dialog that opens. A value that stays true (a sheet of a seat open all the time)
    // must not close it again at every state, so each is compared with the one before. The list of
    // actions changing leaves it open; sync above lays it out again.
    const decideNow = mustDecide();
    const wonNow = !!(state && VL.winner(state));
    const dialogNow = !!document.querySelector('dialog[open]') || !!document.querySelector('.seat-ov:not(.hidden)');
    if ((decideNow && !wasDecide) || (wonNow && !wasWon) || (dialogNow && !wasDialog) || phaseChanged) radial.close();
    wasDecide = decideNow;
    wasWon = wonNow;
    wasDialog = dialogNow;
    const startShown = !startBtn.classList.contains('hidden');
    bar.classList.toggle('hidden', !startShown && !radialActs.length);
    root.classList.toggle('has-bar', startShown || radialActs.length > 0 || rolls || planeOn || cardsShown); // the panels keep clear of it, also during the roll for the start: nothing jumps
  }
  // A rotated tablet or a resized window may allow another seat.
  window.addEventListener('resize', renderBar);

  // ---------------------------------------------------------------- actions
  // Adding an own counter (button or Enter in the name field); errors show in the sheet.
  root.addEventListener('submit', (e) => {
    const form = e.target.closest('.ctr-form');
    if (!form) return;
    e.preventDefault();
    const s = seatOf(form.closest('.seat'));
    if (!s) return;
    const input = form.querySelector('.ctr-input');
    s.socket.emit('player:counterAdd', { name: input.value }, (r) => {
      const err = s.ov.querySelector('.ctr-err');
      if (err) err.textContent = r && r.error ? t(r.error) : '';
      if (r && r.ok) { const cur = s.ov.querySelector('.ctr-input'); if (cur) cur.value = ''; }
    });
  });

  root.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-act]');
    if (!b || b.disabled || b.matches('input')) return;
    const s = seatOf(b.closest('.seat'));
    if (!s) return;
    lastSeat = s; // the seat last used here may be the one that opens the card sheet
    const so = s.socket;
    switch (b.dataset.act) {
      case 'flip': VLShared.flip(s.id, opposite(s.no - 1)); setRot(s.el, s.no - 1); placeCut(); break;
      case 'join': location.href = `/play?seat=${enc(s.id)}`; break;
      case 'edit': location.href = `/play?seat=${enc(s.id)}&edit=1`; break;
      case 'remove': VLShared.remove(s.id); location.replace('/play'); break;
      case 'leave':
        if (!(await ask(s, t(state.phase === 'running' ? 'game.leaveQ' : 'seat.removeQ'), t(state.phase === 'running' ? 'game.leave' : 'wait.leave')))) return;
        so.emit('player:leave', {}, () => { s.forget(); VLShared.remove(s.id); location.replace('/play'); });
        break;
      case 'end-round': { // sign everybody on this device out, as the dialog after a win does (end.js)
        if (!(await ask(s, t('end.quitQ'), t('end.quit')))) return;
        so.emit('player:again', { quit: true, tokens: tokens() }, (r) => {
          if (r && !r.ok) return s.say(I18N.err(r));
          VLShared.setAll([]); location.replace('/play');
        });
        break;
      }
      case 'notice-ok': s.notice = null; render(s); break;
      case 'life': s.lifeTap(b); break;
      case 'undo': s.undo(); break;
      case 'cmd': s.cmdOpen = !s.cmdOpen; s.helpOpen = false; render(s); break;
      case 'help': s.helpOpen = !s.helpOpen; render(s); break;
      case 'atk-open': s.cmdOpen = false; s.openAttack(); break;
      case 'atk': s.attackTap(b); break;
      case 'drn-open': s.cmdOpen = false; s.openDrain(); break;
      case 'drn': s.drainTap(b); break;
      case 'concede': s.concede(); break;
      case 'stop': { // the running game ends, the seats stay in the lobby
        if (!(await ask(s, t('game.stopQ'), t('game.stop')))) return;
        so.emit('player:again', { stop: true, tokens: tokens() }, (r) => { if (r && !r.ok) s.say(I18N.err(r)); });
        break;
      }
      case 'recap': VLEnd.open(); break;
      case 'cast-hide': so.emit('player:cardHide', {}, (r) => { if (r && !r.ok) s.say(I18N.err(r) || t('err.notPossible')); }); break;
      case 'out': so.emit('player:out', { on: b.dataset.on === '1' }, () => {}); break;
      case 'blk': s.blockTap(b); break;
      case 'ctr': s.counterTap(b); break;
      case 'mk': s.markerTap(b); break;
      case 'shared': so.emit('player:shared', VL.sharedData(b), () => {}); break;
      case 'cbtn': s.cmdTap(b); break;
      case 'end': b.disabled = true; buzz(25); so.emit('player:endTurn', {}, () => {}); break;
      case 'combat': b.disabled = true; buzz(20); so.emit('player:combat', { on: b.dataset.on === 'true' }, () => {}); break;
      case 'confirm-yes': s.confirmOrder(true); break;
      case 'confirm-no': s.confirmOrder(false); break;
      case 'ask-yes': case 'ask-no': {
        const a = s.ask;
        s.ask = null;
        render(s);
        if (a) a.res(b.dataset.act === 'ask-yes');
        break;
      }
    }
  });
  root.addEventListener('change', (e) => {
    const el = e.target.closest('input[data-act="partner"]');
    const s = el && seatOf(el.closest('.seat'));
    if (s) s.partner(el.checked);
  });

  // Escape closes the attack sheet of the seat that has the focus; the other seats are left alone.
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const s = document.activeElement && seatOf(document.activeElement.closest('.seat'));
    if (!s || s.blkAttack || s.ask) return;
    if (s.atkForm || s.drnForm) s.closeForms();
  });

  setInterval(() => state && VL.tickTimers(state, clockOffset), 250);
  setInterval(() => { if (state) for (const s of seats) { const p = me(s); if (p && s.mode === 'game') syncUndo(s, p); } }, 100);
  renderAll();
})();
