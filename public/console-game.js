// Console, tab Game: start the game, whose turn it is, dice, start over, and the addresses to join.
// In the lobby #tabGame has the class in-lobby: wide screens show the addresses beside the start button then.
// The addresses are filled by display.js (loadQr) and placed by console.js, which also handles data-turn and data-life.
window.VLConsoleTabs = window.VLConsoleTabs || {};
window.VLConsoleTabs.game = (ctx) => {
  const { $, t, send, word } = ctx;
  // The roll buttons come back by themselves when the roll is over (no state arrives then).
  setInterval(() => {
    const locked = !!ctx.state && VL.rollLocked(ctx.state, Date.now() + ctx.clockOffset);
    $('rollBtns').querySelectorAll('button').forEach((b) => { b.disabled = locked; });
  }, 250);
  const MAX_CHIPS = 8; // two rows of four
  const show = (el, on) => el.classList.toggle('hidden', !on);
  const pname = (s, id) => VL.nameHtml(s, id);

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
    if (goFrom === null || s.round === goFrom || s.phase !== 'running') return;
    if ((!s.startPlayerId && !s.startRoll) || (VL.turnsOn(s) && s.turn.status === 'seating')) return;
    goFrom = null;
    if (!playsHere()) return;
    setTimeout(() => $('toGame').click()); // a link that the app's shell opens
  }

  $('tabGame').addEventListener('change', (e) => {
    if (e.target.id === 'lobbyFormat') send('admin:settings', { format: e.target.value });
  });
  $('tabGame').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.do) {
      const [event, question] = ACTIONS[b.dataset.do];
      const round = ctx.state.round;
      send(event, {}, question ? t(question) : null).then((r) => {
        if (r && r.ok && ctx.state.app && event !== 'admin:toLobby') { goFrom = round; go(ctx.state); }
      });
    } else if (b.dataset.roll) send('admin:roll', { kind: b.dataset.roll });
    else if (b.dataset.shared) send('admin:shared', VL.sharedData(b));
    else if (b.dataset.goto) ctx.openTab(b.dataset.goto);
    else if (b.dataset.open) ctx.openTab('players', { focus: b.dataset.open });
    else if (b.id === 'gameReroll') send('admin:rerollStart', {}, t('act.rerollQ'));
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

  return {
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
      VLSet($('lobbyModeLife'), 'textContent', `${mode ? VL.formatName(mode) + ' – ' : ''}${VL.lifeGoalText(s.settings.startingLife, s.settings.goal)}`);
      const main = mainHtml(s);
      show($('adminActions'), main);
      VLMorph($('adminActions'), main);

      show($('lobbyPlayers'), !running && s.players.length);
      const chips = s.players.length > MAX_CHIPS ? MAX_CHIPS - 1 : MAX_CHIPS;
      VLMorph($('lobbyPlayers'), s.players.slice(0, chips).map((p) => `<span class="lobby-chip" data-key="${p.id}">${ctx.avatar(p, 'ap-av')}<span>${VL.esc(p.name)}</span></span>`).join('')
        + (s.players.length > chips ? `<span class="lobby-chip lobby-more" data-key="more">${t('con.more', { n: s.players.length - chips })}</span>` : ''));

      // Without the dice part only the reroll is left (when a starting player is set).
      const dice = VL.partOn(s, 'dice');
      show($('rollBox'), running && (dice || !!s.startPlayerId));
      show($('rollTitle'), dice);
      show($('rollBtns'), dice);
      show($('gameReroll'), running && !!s.startPlayerId); // before that the big button draws
      show($('againBox'), running);
      VLMorph($('rollBtns'), VL.diceHtml(VL.rollLocked(s, Date.now() + ctx.clockOffset) ? 'disabled' : ''));
      VLMorph($('againBtns'), (VL.winner(s) ? '' : act(1, 'restart', t('act.restart'))) + act(2, 'lobby', t('act.lobby')));

      const shared = running ? VL.sharedHtml(s) : '';
      show($('sharedBox'), shared);
      VLMorph($('sharedBox'), shared);

      show($('gamePlayersBox'), running);
      VLMorph($('gamePlayers'), running ? s.players.map((p) => window.VLConsoleTabs.players.closedRow(p)).join('') : '');
    },
  };
};
