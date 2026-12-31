// Console, tab Game: start the game, whose turn it is, dice, start over, and the addresses to join.
// In the lobby #tabGame has the class in-lobby: wide screens show the addresses beside the start button then.
// The addresses are filled by display.js (loadQr) and placed by console.js, which also handles data-turn and data-life.
window.VLConsoleTabs = window.VLConsoleTabs || {};
window.VLConsoleTabs.game = (ctx) => {
  const { $, t, send, word } = ctx;
  let planarBox = null; // the planar group under the dice row, made below
  let planeShown = null; // the shown plane (the old one until die.until, as on the dashboard)
  function shownPlaneConsole(plan) {
    const api = window.VLPlanes;
    if (!plan) { planeShown = null; return null; }
    planeShown = api && typeof api.displayPlan === 'function'
      ? api.displayPlan(plan, planeShown, Date.now() + ctx.clockOffset) || plan : plan;
    return planeShown;
  }
  // The roll buttons come back by themselves when the roll is over (no state arrives then).
  setInterval(() => {
    const locked = !!ctx.state && VL.rollLocked(ctx.state, Date.now() + ctx.clockOffset);
    $('rollBtns').querySelectorAll('[data-roll]').forEach((b) => { b.disabled = locked; });
    // The planar buttons go on and off with die.until the same way.
    if (planarBox && ctx.state && ctx.state.planar && window.VLPlanes
      && typeof window.VLPlanes.groupHtml === 'function' && typeof window.VLMorph === 'function') {
      const api = window.VLPlanes;
      const card = typeof api.cachedCard === 'function' ? api.cachedCard(ctx.state.planar.card.id) : null;
      const shown = shownPlaneConsole(ctx.state.planar);
      window.VLMorph(planarBox, api.groupHtml(ctx.state.planar,
        { t, mine: true, admin: true, now: Date.now() + ctx.clockOffset, card, prevPlan: shown, animations: !VL.noMotion(ctx.state) }));
    }
  }, 250);
  const MAX_CHIPS = 8; // two rows of four
  const show = (el, on) => el.classList.toggle('hidden', !on);
  const pname = (s, id) => VL.nameHtml(s, id);
  // The waiting action of this device (in the consoles' state only), above the dice row.
  const waitingBox = document.createElement('div');
  waitingBox.className = 'con-sec con-card waiting-box hidden';
  $('rollBox').before(waitingBox);
  // The planar die for the game master, in the dice box: nothing is loaded or drawn while
  // state.planar is null.
  planarBox = document.createElement('div');
  planarBox.className = 'hidden';
  $('rollBtns').after(planarBox);
  let renderAgain = null;
  let planesLoadTried = false;
  function loadPlanesConsole() {
    if (window.VLPlanes || planesLoadTried) return;
    const door = VL.planes;
    if (!door || typeof door.load !== 'function') return;
    planesLoadTried = true;
    door.load().then((ok) => {
      if (!ok) { planesLoadTried = false; return; }
      if (renderAgain && ctx.state) renderAgain(ctx.state);
    }, () => { planesLoadTried = false; });
  }
  // The plane's card through the one cache of planes.js, so the group here shows the German
  // name on a German page as soon as the card is known.
  let planeCardWanted = '';
  function ensurePlaneCardConsole() {
    const api = window.VLPlanes;
    const id = ctx.state && ctx.state.planar && ctx.state.planar.card && ctx.state.planar.card.id;
    if (!api || !id || typeof api.loadCard !== 'function' || planeCardWanted === id) return;
    if (typeof api.cachedCard === 'function' && api.cachedCard(id)) return;
    planeCardWanted = id;
    api.loadCard(id).then(() => {
      if (renderAgain && ctx.state) renderAgain(ctx.state);
    }, () => { planeCardWanted = ''; });
  }

  // The turn, or what is missing before the first one. '' in the lobby and without turns.
  function turnHtml(s) {
    if (!VL.turnsOn(s) || s.phase !== 'running') return '';
    if (VL.winner(s)) return `<p class="turn-now">${t('turnp.decided')}</p>`;
    const tn = s.turn;
    if (!['seating', 'confirm', 'running'].includes(tn.status)) return ''; // the starting player is not drawn yet
    if (tn.status === 'seating') {
      const complete = VL.seatingComplete(s);
      return `${window.VLConsoleTabs.seats.issue(s)}
        <p>${t(complete ? 'turnp.check' : 'turnp.seatAll')}</p>
        <div class="con-pair">
          <button type="button" class="btn" data-goto="seats">${t('con.toSeats')}</button>
          <button type="button" class="btn primary" data-turn="fixOrder" ${complete ? '' : 'disabled'}>${t('turnp.fix')}</button>
        </div>`;
    }
    if (tn.status === 'confirm') {
      return `<p>${t('turnp.confirming', { name: pname(s, tn.order[tn.confirmed]), i: tn.confirmed + 1, n: tn.order.length })}</p>
        ${window.VLConsoleTabs.seats.order(s)}
        <button type="button" class="btn" data-turn="skipConfirm">${t('turnp.skip')}</button>`;
    }
    const combat = VL.inCombat(s);
    return `<p class="turn-now"><span>${t('turn.now', { n: tn.number, name: pname(s, tn.order[tn.active]) })}</span> <span class="tt" data-turn-timer data-own></span></p>
      <div class="turn-btns">
        <button type="button" class="btn" data-turn="prev">${t('turnp.prev')}</button>
        <button type="button" class="btn primary" data-turn="next">${t('turnp.next')}</button>
      </div>
      ${s.settings.turnTimer > 0 ? `<div class="con-pair">
        ${VL.canPause(s) ? `<button type="button" class="btn" data-turn="${combat ? 'combatEnd' : 'combat'}">${combat ? '' : VL.icon('attack')}${word(combat ? 'pturn.combatEnd' : 'pturn.combat')}</button>` : ''}
        <button type="button" class="btn" data-turn="restartTimer">${t('turnp.restartTimer')}</button>
      </div>` : ''}
      ${combat ? `<p class="tt-combat">${VL.icon('attack')}${word('turn.combat')}</p>` : ''}`; // below the buttons, so that none of them moves
  }

  // data-act: 0 = the main action (start, or draw the starting player), 1 = new game, 2 = back to the lobby
  const ACTIONS = {
    start: ['admin:start'],
    draw: ['admin:rerollStart'],
    restart: ['admin:restart', 'act.restartQ'],
    again: ['admin:restart'], // the game is decided: nothing to lose
    lobby: ['admin:toLobby', 'act.lobbyQ'],
  };
  const act = (nr, key, label, cls = '', more = '') => `<button type="button" class="btn ${cls}" data-act="${nr}" data-do="${key}" ${more}>${label}</button>`;

  function mainHtml(s) {
    if (s.phase !== 'running') {
      const none = s.players.length ? '' : `<p class="hint">${t('adm.noPlayers')}</p>`; // why the button is locked
      return act(0, 'start', t('act.start', { n: s.players.length }), 'primary', s.players.length ? '' : 'disabled') + none;
    }
    if (VL.winner(s)) return act(0, 'again', t('act.restart'), 'primary');
    const starter = s.players.find((p) => p.id === s.startPlayerId);
    if (!starter) return (s.startRoll ? `<p class="hint">${t('start.wait')}</p>` : '') + act(0, 'draw', t('act.draw'), s.startRoll ? '' : 'primary');
    // Without turns nothing else says who starts.
    return VL.turnsOn(s) ? '' : `<p class="hint">${t('status.running', { n: s.players.length, name: VL.esc(starter.name) })}</p>`;
  }

  // The phone that hosts and plays goes on to its game after the start, as soon as the console is not needed any more:
  // the starting player is drawn and the seats are fixed.
  let goFrom = null; // the round before the start
  function go(s) {
    if (goFrom === null) return;
    // A new game that waits: go to the table at once, its page there starts it.
    const w = s.waitingAction;
    if (w && (w.kind === 'start' || w.kind === 'restart')) {
      if (!playsHere()) return;
      goFrom = null;
      setTimeout(() => $('toGame').click()); // a link that the app's shell opens
      return;
    }
    if (s.round === goFrom || s.phase !== 'running') return;
    if ((!s.startPlayerId && !s.startRoll) || (VL.turnsOn(s) && s.turn.status === 'seating')) return;
    goFrom = null;
    if (!playsHere()) return;
    setTimeout(() => $('toGame').click()); // a link that the app's shell opens
  }

  $('tabGame').addEventListener('change', (e) => {
    if (e.target.id === 'lobbyFormat') send('admin:settings', { format: e.target.value });
  });
  $('tabGame').addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.do) {
      const [event, question] = ACTIONS[b.dataset.do];
      const round = ctx.state.round;
      // Back to the lobby is not such an action; the others may wait for the table.
      const r = event === 'admin:toLobby'
        ? await send(event, {}, question ? t(question) : null)
        : await sendAction(event, {}, question);
      if (r && r.ok && ctx.state.app && event !== 'admin:toLobby') { goFrom = round; go(ctx.state); }
    } else if (b.dataset.waitBack !== undefined) $('toGame').click(); // the existing link, as go() does
    else if (b.dataset.waitCancel !== undefined) send('admin:cancelWaiting', {});
    else if (b.dataset.planeOpen !== undefined) void VL.planes.open({ plan: ctx.state.planar, t, lang: () => ctx.state.settings.language, now: () => Date.now() + ctx.clockOffset, returnFocus: b });
    else if (b.dataset.planar) send({ roll: 'admin:planarRoll', walk: 'admin:planeswalk', chaos: 'admin:planarChaos', onward: 'admin:planeswalk' }[b.dataset.planar], {});
    else if (b.dataset.roll) sendAction('admin:roll', { kind: b.dataset.roll });
    else if (b.dataset.shared) send('admin:shared', VL.sharedData(b));
    else if (b.dataset.goto) ctx.openTab(b.dataset.goto);
    else if (b.dataset.open) ctx.openTab('players', { focus: b.dataset.open });
    else if (b.dataset.cardsAct === 'search') VL.cards.open({ action: window.VLConsoleCards.sheetAction?.(), onState: window.VLConsoleCards.onState });
    else if (b.dataset.cardsAct === 'goto') ctx.openTab('system', { focus: 'cards' });
    else if (b.id === 'gameReroll') sendAction('admin:rerollStart', {}, 'act.rerollQ');
    else if (b.id === 'lobbyPlayers') ctx.openTab('players');
    else if (b.id === 'modeRules') ctx.openTab('rules');
  });

  // Share the join address: the app's own sheet, the browser's, the clipboard, or at least select it.
  // The button also stands under the login, so it has its own listener.
  // Resolves to 'shared', 'cancelled', 'copied' or 'failed', as the share() of the app does.
  async function share(url) {
    const shell = VL.shell();
    if (shell && shell.share) return shell.share({ url, title: 'Fortyfall', rect: VL.shellRect($('shareBtn')) });
    if (navigator.share) {
      try { await navigator.share({ url, title: 'Fortyfall' }); return 'shared'; } catch (e) { if (e.name === 'AbortError') return 'cancelled'; }
    }
    await navigator.clipboard.writeText(url); // no clipboard over plain http: that throws
    return 'copied';
  }
  let shareTimer;
  $('shareBtn').onclick = async () => {
    const how = await share($('consoleJoinUrl').textContent).catch(() => 'failed');
    if (how === 'failed') getSelection().selectAllChildren($('consoleJoinUrl'));
    clearTimeout(shareTimer);
    $('shareMsg').textContent = how === 'copied' ? t('adm.copied') : '';
    if (how === 'copied') shareTimer = setTimeout(() => { $('shareMsg').textContent = ''; }, 3000);
  };

  // A player of this device is signed in: the pages of the app share their storage.
  function playsHere() {
    try { return Object.keys(localStorage).some((k) => k.startsWith('vl-token')); } catch { return false; }
  }

  // The logins of the players of this device, like the tokens of the table: the server
  // turns them into player ids for an action that waits for the return to the table.
  function tokensHere() {
    try {
      return Object.keys(localStorage).filter((k) => k.startsWith('vl-token'))
        .map((k) => localStorage.getItem(k)).filter(Boolean);
    } catch { return []; }
  }

  // The name of a die as on its button (D20, Coin; W20, Münze), not the raw id.
  const diceName = (kind) => t('dice.' + kind);

  // How the waiting action is named in the question.
  function waitingLabel(w) {
    if (w.kind === 'roll') return t('waitAct.dice', { dice: diceName(w.dice) });
    if (w.kind === 'rerollStart') return t('waitAct.whatDraw');
    if (w.kind === 'restart') return t('waitAct.whatRestart');
    return t('waitAct.whatStart');
  }

  // What is already waiting or running, named for the question; null when nothing is.
  // A rolling die or a start roll counts only in a running game: a roll left over
  // from the last game asks nothing in the lobby.
  function busyWhat(s) {
    if (!s) return null;
    if (s.waitingAction) return { what: waitingLabel(s.waitingAction), waiting: true };
    if (s.phase !== 'running') return null;
    if (s.startRoll && s.startRoll.doneAt === null) return { what: t('waitAct.whatStartRoll'), waiting: false };
    if (s.roll && VL.rollLocked(s, Date.now() + ctx.clockOffset)) return { what: t('waitAct.dice', { dice: diceName(s.roll.kind) }), waiting: false };
    return null;
  }

  // Dice, drawing the starting player and a new game: while another such action waits
  // or runs, ask first; yes replaces it (replace), no keeps it and sends nothing.
  // Then this question is the only one: the action's own question is skipped.
  async function sendAction(event, data, question) {
    const busy = busyWhat(ctx.state);
    if (busy) {
      const key = busy.waiting ? 'act.waitingAsk' : 'act.runningAsk';
      if (!(await vlConfirm(t(key, { what: busy.what }), { ok: t('dlg.yes') }))) return undefined;
      return send(event, { ...data, tokens: tokensHere(), replace: true }, null);
    }
    return send(event, { ...data, tokens: tokensHere() }, question ? t(question) : null);
  }

  function waitingHtml(w) {
    const key = w.kind === 'roll' ? 'waitAct.roll' : w.kind === 'rerollStart' ? 'waitAct.draw' : w.kind === 'restart' ? 'waitAct.restart' : 'waitAct.start';
    const text = w.kind === 'roll' ? t(key, { dice: diceName(w.dice) }) : t(key);
    // Back to the game goes through the existing #toGame link, as go() does: the
    // shell opens it in the app, the browser follows it anywhere else.
    return `<p>${VL.esc(text)}</p><div class="con-pair"><button type="button" class="btn" data-wait-back>${VL.esc(t('con.toGame'))}</button><button type="button" class="btn" data-wait-cancel>${VL.esc(t('dlg.cancel'))}</button></div>`;
  }

  const tab = {
    render(s) {
      const running = s.phase === 'running';
      // Only in the phone app: on a server the console is not the device somebody plays on.
      const here = !!s.app && playsHere();
      show($('hostJoin'), s.app && (here || (!running && s.players.length < s.maxPlayers)));
      VLSet($('hostJoin'), 'textContent', t(here ? 'app.mySeat' : 'app.joinSelf'));
      $('hostJoin').classList.toggle('primary', !here); // then the start is the next step
      $('tabGame').classList.toggle('in-lobby', !running);
      show($('toGame'), running && playsHere());
      $('toGame').classList.toggle('primary', !VL.winner(s)); // then the next game is the main action
      go(s);
      const shell = VL.shell();
      show($('keepOpen'), !running && !!(s.app && shell && shell.hosting && shell.hosting()));
      const turn = turnHtml(s);
      show($('turnPanel'), turn);
      VLMorph($('turnPanel'), turn);
      show($('modeBox'), !running);
      VLMorph($('lobbyFormatBox'), VL.formatSelectHtml(s, 'lobbyFormat').replace('<select ', VL.modeLocked(s) ? '<select disabled ' : '<select '));
      const mode = s.formats.find((f) => f.id === s.settings.format);
      VL.setInfo($('lobbyModeInfo'), VL.modeInfoKey(mode));
      VLSet($('lobbyModeLife'), 'textContent', `${mode ? VL.formatName(mode) + ' – ' : ''}${VL.lifeGoalText(s.settings.startingLife, s.settings.goal)}`);
      const main = mainHtml(s);
      show($('adminActions'), main);
      VLMorph($('adminActions'), main);

      show($('lobbyPlayers'), !running && s.players.length);
      const chips = s.players.length > MAX_CHIPS ? MAX_CHIPS - 1 : MAX_CHIPS;
      VLMorph($('lobbyPlayers'), s.players.slice(0, chips).map((p) => `<span class="lobby-chip" data-key="${p.id}">${ctx.avatar(p, 'ap-av')}<span>${VL.esc(p.name)}</span></span>`).join('')
        + (s.players.length > chips ? `<span class="lobby-chip lobby-more" data-key="more">${t('con.more', { n: s.players.length - chips })}</span>` : ''));

      // Without the dice part only the reroll is left (when a starting player is set), and the cards button in the same row.
      const dice = VL.partOn(s, 'dice');
      const cardsFeature = s.features ? s.features.cards : undefined;
      show($('rollBox'), running && (dice || !!s.startPlayerId || cardsFeature !== undefined || !!s.planar));
      show($('rollTitle'), dice);
      // The cards button stands in the dice row, so it adds no height: search when loaded, else System.
      const cardsBtn = running && cardsFeature !== undefined ? window.VLConsoleCards.gameHtml(cardsFeature, { t }) : '';
      show($('rollBtns'), dice || !!cardsBtn);
      show($('gameReroll'), running && !!s.startPlayerId); // before that the big button draws
      show($('againBox'), running);
      let rollHtml = dice ? VL.diceHtml(VL.rollLocked(s, Date.now() + ctx.clockOffset) ? 'disabled' : '') : '';
      if (cardsBtn) {
        // diceHtml ends with the row's closing div; the cards button goes in before it, as a fourth button.
        rollHtml = dice
          ? rollHtml.replace('<div class="dice-row">', '<div class="dice-row has-cards">').replace(/<\/div>$/, () => `${cardsBtn}</div>`)
          : `<div class="dice-row dice-row-one">${cardsBtn}</div>`;
      }
      VLMorph($('rollBtns'), rollHtml);
      // The same three actions for the game master (only "Travel on" for a phenomenon).
      if (running && s.planar) { loadPlanesConsole(); ensurePlaneCardConsole(); }
      show(planarBox, running && !!s.planar);
      VLMorph(planarBox, running && s.planar && window.VLPlanes && typeof window.VLPlanes.groupHtml === 'function'
        ? window.VLPlanes.groupHtml(s.planar, { t, mine: true, admin: true, now: Date.now() + ctx.clockOffset,
          prevPlan: shownPlaneConsole(s.planar), animations: !VL.noMotion(s),
          card: typeof window.VLPlanes.cachedCard === 'function' ? window.VLPlanes.cachedCard(s.planar.card.id) : null }) : '');
      // The waiting action, above the dice row, with Back to the game and Cancel side by side.
      show(waitingBox, !!s.waitingAction);
      if (s.waitingAction) VLMorph(waitingBox, waitingHtml(s.waitingAction));
      VLMorph($('againBtns'), (VL.winner(s) ? '' : act(1, 'restart', t('act.restart'))) + act(2, 'lobby', t('act.lobby')));

      const shared = running ? VL.sharedHtml(s) : '';
      show($('sharedBox'), shared);
      VLMorph($('sharedBox'), shared);

      show($('gamePlayersBox'), running);
      VLMorph($('gamePlayers'), running ? s.players.map((p) => window.VLConsoleTabs.players.closedRow(p)).join('') : '');
    },
  };
  renderAgain = tab.render;
  return tab;
};
