// Dashboard (/dash, the TV) and game master console (/admin); / is the dashboard with a link to the console.
// Renders the state the server pushes over Socket.IO; console actions are 'admin:*' messages,
// answered only after the PIN login.
(() => {
  const $ = (id) => document.getElementById(id);
  // /dash = dashboard (display only), /admin = game master console (laptop), / = dashboard with a link to the console
  const MODE = /^\/dash\b/.test(location.pathname) ? 'dash' : /^\/admin\b/.test(location.pathname) ? 'admin' : 'main';
  document.body.classList.add('mode-' + MODE);
  // The about page leads back here.
  document.querySelectorAll('.about-link').forEach((a) => { a.href = '/about?from=' + location.pathname; });
  const t = I18N.t;
  const setTitle = () => { document.title = t(MODE === 'admin' ? 'title.admin' : 'title.dash'); };
  setTitle();
  const socket = io({ auth: { v: VL.clientVersion() } });
  VL.pageSocket = socket; // the card extras read over it in the phone app (extras/source.js)
  let state = null;
  let clockOffset = 0; // server time − local time, for the turn timer

  // ---------------------------------------------------------------- QR
  // Addresses are links: a click opens the page in a new tab (e.g. to test it on this computer).
  // Not in the Android TV app, which adds FortyfallTV/<version> to its user agent: there they are plain text.
  const TV_APP = /\bFortyfallTV\//.test(navigator.userAgent);
  // In the phone app they open in the app, like the join button.
  function link(el, url) {
    if (TV_APP) { el.textContent = url; return; }
    const a = document.createElement('a');
    if ((VL.shell() || VL.inServerView) && url) {
      const u = new URL(url);
      a.href = u.pathname + u.search;
    } else {
      a.href = url;
      a.target = '_blank';
      a.rel = 'noopener';
    }
    a.textContent = url;
    el.replaceChildren(a);
  }
  async function loadQr() {
    try {
      const r = await fetch('/api/join-info');
      const info = await r.json();
      // An empty url: nobody else can join (the phone app without other phones). No join blocks, no error.
      const join = !!info.url;
      $('qr').closest('.qr-card').classList.toggle('hidden', !join);
      document.body.classList.toggle('no-join', !join); // the console leaves out what needs other devices
      $('qr').innerHTML = info.svg;
      link($('joinUrl'), info.url);
      $('consoleQr').innerHTML = info.svg;
      link($('consoleJoinUrl'), info.url);
      if (join) {
        // The help names the port the phones actually use.
        const port = JSON.stringify({ port: new URL(info.url).port || (info.url.startsWith('https:') ? '443' : '80') });
        for (const el of document.querySelectorAll('[data-help="loads"]')) el.dataset.i18nParams = port;
        I18N.apply($('consoleHelp'));
      }
      $('dashUrl').classList.toggle('hidden', !info.dashUrl);
      link($('dashUrl'), info.dashUrl);
      // The phone app's dashboard address: only while it is on (empty = off).
      for (const el of document.querySelectorAll('.app-dash-url')) {
        el.classList.toggle('hidden', !info.dashUrl);
        link(el, info.dashUrl || '');
      }
      $('leadQr').parentElement.classList.toggle('hidden', !info.adminUrl);
      $('leadQr').innerHTML = info.adminSvg || '';
      link($('leadUrl'), info.adminUrl || '');
      // The local name (fortyfall.local) as a second address to type in.
      for (const id of ['localUrl', 'consoleLocalUrl']) {
        $(id).classList.toggle('hidden', !info.localUrl);
        if (info.localUrl) link($(id).lastElementChild, info.localUrl);
      }
      if (MODE === 'admin' && state) consoleUi.render();
    } catch (e) {
      $('joinUrl').textContent = $('consoleJoinUrl').textContent = t('qr.failed');
    }
  }
  loadQr();
  // The addresses change: the server's mDNS name is ready a moment after the start, the own address is set in the console.
  let addresses = null;

  // ---------------------------------------------------------------- state
  socket.on('connect', () => {
    $('status').textContent = '';
    rollView.forget(); // a roll made while offline is not replayed
    if (MODE !== 'admin') socket.emit('display:hello');
  });
  socket.on('disconnect', () => { $('status').textContent = t('status.disconnected'); });

  socket.on('state', (s) => {
    if (VL.checkVersion(s)) return; // server updated: reloading with fresh files
    state = s;
    $('appVersion').textContent = s.version ? `v${s.shownVersion || s.version}` : '';
    const adr = `${s.localHost || ''} ${s.ownAddress || ''} ${!!s.dash}`; // s.dash: the link is loaded again when it changes
    if (adr !== addresses) { addresses = adr; loadQr(); }
    clockOffset = s.serverNow - Date.now();
    VLThemes.set(s.settings.theme);
    if (I18N.setLang(s.settings.language)) { setTitle(); VL.setHtml($('board'), ''); } // rebuild everything in the new language
    render();
    if (MODE !== 'admin' && !dashOff()) { drawView.seen(s); startRoll.sync(); rollSeen(s.roll); }
  });

  // A dashboard on another device of the phone app while the phone's dashboard is off: no game, only a text.
  function dashOff() {
    return MODE !== 'admin' && !!state.app && !state.dash && !VL.shell();
  }

  function render() {
    const running = state.phase === 'running';
    $('formatName').textContent = VL.formatLabel(state);
    VL.setHtml($('turnInfo'), turnInfoHtml());
    const bar = VL.gameBarHtml(state);
    VL.setHtml($('gameBar'), bar);
    $('lobby').classList.toggle('hidden', running);
    $('board').classList.toggle('hidden', !running);
    const off = dashOff();
    document.body.classList.toggle('dash-off', off);
    // Another device of the phone app: no link to the game master.
    $('adminBtn').classList.toggle('hidden', MODE !== 'admin' && !!state.app && !VL.shell());
    document.body.classList.toggle('no-anim', state.settings.animations === false); // display.css: no flashing, glow or entrance
    if (off) { clearGameOverlays(); syncCast(); syncPlanes(); return; }
    if (MODE !== 'admin') {
      syncPlanes(); // sets the band the board lays out below; loads its files only with a plane
      if (running) { renderBoard(); if (planesView) planesView.fit(); }
      else { clearGameOverlays(); renderLobby(); }
      // Guests for the next game: one quiet line while a game runs.
      const next = running ? state.waiting || [] : [];
      $('nextGame').classList.toggle('hidden', !next.length);
      $('nextGame').innerHTML = next.length ? t('next.dash', { names: next.map((p) => VL.esc(p.name)).join(', ') }) : '';
      syncCast(); // a shown card or keyword beside/below the board (extras/cast.js)
    } else {
      VLConnectHelp.update($('consoleHelp'), state);
    }
    if (MODE === 'admin') consoleUi.render();
  }

  // Avatar; a disconnected player gets a symbol, low life a red outline (class 'low').
  const avatar = (p, cls = '') => {
    const low = VL.lowLife(p, state);
    const title = t(p.connected ? 'av.on' : 'av.off') + (low ? ', ' + t('av.low') : '');
    return `<span class="av ${cls} ${p.connected ? 'on' : 'off'}${low ? ' low' : ''}" title="${title}">${VL.avatarSvg(state, p)}</span>`;
  };

  // ---------------------------------------------------------------- turn info (top bar)
  function turnInfoHtml() {
    const tn = state.turn;
    if (state.phase !== 'running' || !tn || tn.status === 'off' || VL.winner(state)) return '';
    if (tn.status === 'seating') return t('turn.seating');
    if (tn.status === 'confirm') {
      const p = VL.confirmPlayer(state);
      return t('turn.confirm', { name: VL.esc(p ? p.name : '–'), i: tn.confirmed + 1, n: tn.order.length });
    }
    const p = VL.activePlayer(state);
    return t('turn.now', { n: tn.number, name: VL.esc(p ? p.name : '–') }) + '<span class="tt" data-turn-timer></span>'
      + (VL.inCombat(state) ? ` <span class="tt-combat">${VL.icon('attack')}${t('turn.combat')}</span>` : '');
  }
  setInterval(() => {
    VL.tickTimers(state, clockOffset); drawNext();
    if (planesView && planesView.isRolling && planesView.isRolling()) renderBoard(); // the rolling faces change there
  }, 250);
  // The change badge on a tile goes away 4 s after the change (a new state brings the next one).
  setInterval(() => {
    const now = Date.now() + clockOffset;
    // the open-attack badge (.tile-atk) has no data-at and stays until the attack is answered
    document.querySelectorAll('.tile-chg:not(.tile-atk)').forEach((el) => { if (now - Number(el.dataset.at) > VL.CHANGE_BADGE_MS) el.remove(); });
  }, 250);

  // Back in the lobby (reset, "Back to lobby"): nothing of the last game may stay on screen.
  function clearGameOverlays() {
    if (planesView) planesView.sync(null);
    renderWinner(null);
    drawView.stop();
    rollView.drop();
    rollView.hide();
    $('fx').innerHTML = '';
    VL.setHtml($('board'), ''); // next game starts without "life changed" comparisons
  }

  // ---------------------------------------------------------------- lobby
  function renderLobby() {
    $('lobbyHint').textContent = t(state.restore ? 'lobby.restore' : 'lobby.wait');
    $('lobbyHint').classList.toggle('restore', !!state.restore);
    // A saved game waits for the game master: no count and no seats, the sentence takes their place (names stay hidden).
    if (state.restore) {
      $('lobbyCount').textContent = '';
      VL.setHtml($('lobbyList'), '');
      $('lobbyPlane').classList.add('hidden');
      return;
    }
    // Planechase on: one short line under the hint, naming what is missing without loaded cards.
    const planeOn = VL.partOn(state, 'planechase');
    $('lobbyPlane').classList.toggle('hidden', !planeOn);
    if (planeOn) $('lobbyPlane').textContent = state.features && state.features.cards === true ? t('lobby.planechase') : t('part.planechaseNeeds');
    $('lobbyCount').textContent = `${state.players.length} / ${state.maxPlayers}`;
    const items = state.players.map((p) => {
      const hex = VL.hexOf(state, p);
      return `<li style="--c:${hex};--t:${VL.textOn(hex)}">
        ${avatar(p)}
        <span class="name">${VL.esc(p.name)}</span>
        ${p.team ? `<span class="lteam">${t('team', { n: p.team })}</span>` : ''}
      </li>`;
    });
    for (let i = state.players.length; i < state.maxPlayers; i++) items.push(`<li class="empty">${t('lobby.free')}</li>`);
    VL.setHtml($('lobbyList'), items.join(''));
  }

  // ---------------------------------------------------------------- board
  // Column count that gives the largest tiles (a bit wider than tall) for n tiles in a w×h box.
  function bestCols(n, w, h) {
    let best = 1, bestScore = 0;
    for (let c = 1; c <= n; c++) {
      const score = Math.min(w / c / 1.4, h / Math.ceil(n / c));
      if (score > bestScore) { bestScore = score; best = c; }
    }
    return best;
  }
  // Font size for browsers without container query units (older smart-TV browsers).
  const fallbackFs = (w, h, cols, rows) => Math.round(Math.min(h / rows * 0.42, w / cols * 0.36)) + 'px';

  // Grid cell for every player so the tiles follow the seating around the table:
  // seated players go to the cells closest to their seat, everybody else fills up in join order.
  let placeCache = { key: null, map: null };
  function tablePlacement(cols, rows) {
    const ids = new Set(state.players.map((p) => p.id));
    const seated = state.table.seats.filter((x) => x.pid && ids.has(x.pid));
    if (!seated.length) return null;
    const key = JSON.stringify([cols, rows, seated.map((x) => [x.pid, x.x, x.y]), [...ids]]);
    if (placeCache.key === key) return placeCache.map;
    const cells = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) cells.push({ r, c, x: (c + 0.5) / cols, y: (r + 0.5) / rows });
    // At most 8 players and 8 cells: trying every assignment is cheap.
    let best = null, bestCost = Infinity;
    const used = cells.map(() => false), pick = [];
    (function dfs(i, cost) {
      if (cost >= bestCost) return;
      if (i === seated.length) { bestCost = cost; best = pick.slice(); return; }
      for (let k = 0; k < cells.length; k++) {
        if (used[k]) continue;
        used[k] = true; pick[i] = k;
        dfs(i + 1, cost + (cells[k].x - seated[i].x) ** 2 + (cells[k].y - seated[i].y) ** 2);
        used[k] = false;
      }
    })(0, 0);
    const map = {};
    seated.forEach((x, i) => { map[x.pid] = cells[best[i]]; });
    const free = cells.filter((_, k) => !best.includes(k));
    state.players.forEach((p) => { if (!map[p.id]) map[p.id] = free.shift(); });
    placeCache = { key, map };
    return map;
  }

  // Poison and own counters as chips next to the commander damage, only when above 0.
  function extraChips(p) {
    return VL.counterRows(state, p).filter((r) => r.value && r.kind !== 'tax').map((r) => r.kind === 'ctr'
      ? `<div class="cmd has ctr"><span class="cmd-name">${VL.esc(r.name)}</span><b>${r.value}</b></div>`
      : `<div class="cmd has ${r.kind} ${r.lethal ? 'lethal' : ''}" title="${t('ctr.' + r.kind)}"><span class="cmd-name">${VL.icon(r.kind)}</span><b>${r.value}</b></div>`).join('');
  }

  // Facts about the running game, for the cell that stays free with an odd number of players.
  function statTile(span) {
    const st = state.stats;
    if (!st) return '';
    const who = (id) => VL.esc((state.players.find((p) => p.id === id) || {}).name || '');
    const row = (label, e, sign, none) => {
      const to = e && (e.pids.length > 1 ? t('stat.many', { n: e.pids.length }) : who(e.pids[0]));
      return `<div><dt>${t(label)}</dt><dd>${e
        ? `<span class="st-who">${e.by && !e.pids.includes(e.by) ? `${who(e.by)} → ` : ''}${to}</span><span class="st-n ${sign === '+' ? 'gain' : 'loss'}">${sign}${e.n}</span>`
        : `<span class="st-none">${t(none)}</span>`}</dd></div>`;
    };
    return `<section class="stat-tile" style="grid-column:span ${span}"><h2>${t('stat.title')}</h2><dl>
      ${row('stat.dmg', st.damage, '−', 'stat.none')}
      ${row('stat.heal', st.heal, '+', 'stat.noneHeal')}
      ${row('stat.big', st.hit, '−', 'stat.none')}
      <div><dt>${t('stat.time')}</dt><dd class="st-n" data-game-time></dd></div>
    </dl></section>`;
  }

  function renderBoard() {
    const board = $('board');
    const W = board.clientWidth || innerWidth;
    const H = board.clientHeight || innerHeight - 70;
    const win = VL.winner(state);
    const winIds = new Set(win ? win.players.map((p) => p.id) : []);
    const active = win ? null : VL.activePlayer(state);
    let place = null; // player id -> grid cell

    // Keep existing tiles so the life change animation can compare values.
    const prev = {};
    board.querySelectorAll('.tile').forEach((t) => { prev[t.dataset.id] = Number(t.dataset.life); });

    const hits = []; // [playerId, lifeChange]
    // The open plane is a row of the board grid between the player rows (planes.css):
    // seated tiles at and below planeShiftAfter move one row down, so nothing covers a life total.
    const planeHtml = planeBoardHtml();
    let planeShiftAfter = -1;
    const tile = (p) => {
      const hex = VL.hexOf(state, p);
      const dead = VL.isDead(p, state);
      const isStart = p.id === state.startPlayerId;
      const others = state.players.filter((o) => o.id !== p.id);
      // Opponent with two commanders: both values in the same chip ("3·5").
      const cmd = (VL.partOn(state, 'cmd') ? others : []).map((o) => {
        const v1 = VL.cmdValue(p, o.id, 1);
        const v2 = o.partner ? VL.cmdValue(p, o.id, 2) : 0;
        const oh = VL.hexOf(state, o);
        const vals = o.partner ? `<b class="${VL.cmdLethal(state, v1) ? 'lethal-v' : ''}">${v1}</b><i class="cmd-sep">·</i><b class="${VL.cmdLethal(state, v2) ? 'lethal-v' : ''}">${v2}</b>` : `<b>${v1}</b>`;
        return `<div class="cmd ${v1 || v2 ? 'has' : ''} ${[v1, v2].some((v) => VL.cmdLethal(state, v)) ? 'lethal' : ''}" title="${t(o.partner ? 'tile.cmdFrom2' : 'tile.cmdFrom', { name: VL.esc(o.name) })}">
          <span class="dot" style="background:${oh}"></span><span class="cmd-name">${VL.esc(o.name)}</span>${vals}
        </div>`;
      }).join('') + extraChips(p);
      // One pill per marker the player holds (Monarch, Initiative), styled like the Starting player pill.
      const markerPills = (q) => VL.marksOf(state, q).map((kind) => `<span class="badge tile-mk" title="${t('mk.' + kind)}" aria-label="${t('mk.' + kind)}">${VL.icon(kind)}<span class="mk-l">${t('mk.' + kind)}</span></span>`).join('');
      // Last change of a player, only while it is young. Only the name may be cut when the tile is narrow; the full text is the title.
      // An open direct attack on the player replaces it: sword, the attacker's avatar and the damage, below it the commander part and how many more wait.
      const attackBadge = (pid) => {
        const list = VL.attacksOn(state, pid);
        if (!list.length) return '';
        const a = list[0];
        const from = state.players.find((x) => x.id === a.from);
        const n = list.length - 1;
        // Narrow tiles hide the words (.atk-w); the title has the full text with all names.
        const cmd = a.cmd ? `<span class="atk-c">${a.cmd} Cmd</span>` : '';
        const more = n ? `<span class="atk-n"><span class="atk-w">${t(n === 1 ? 'tile.atkMore1' : 'tile.atkMore', { n })}</span><span class="atk-s">+${n}</span></span>` : '';
        const title = list.map((x) => VL.attackLine(state, x, 'from')).join('; ');
        return `<span class="tile-chg tile-atk" title="${title.replace(/"/g, '&quot;')}"><span class="atk-top"><span class="atk-i">${VL.icon('attack')}</span>${from ? avatar(from, 'atk-av') : ''}<b class="atk-v">${a.dmg}</b></span>${cmd || more ? `<span class="atk-sub">${cmd}${more}</span>` : ''}</span>`;
      };
      // The signs of the text (VL.changeLabel) as icons of the look.
      const drawn = (lead) => lead.replace('\u2694', VL.icon('attack')).replace('\u2620', VL.icon('poison'));
      const changeBadge = (pid) => {
        const atk = attackBadge(pid);
        if (atk) return atk;
        const e = VL.badgeEntry(state, pid, Date.now() + clockOffset);
        if (!e) return '';
        const { lead, name, gm } = VL.changeParts(state, e);
        return `<span class="tile-chg${gm ? ' by-gm' : ''}" data-at="${e.at}" title="${VL.changeLabel(state, e)}"><span class="chg-l">${drawn(lead)}</span>${name ? `<span class="chg-n"> ${name}</span>` : ''}${gm ? `<span class="chg-gm">${gm}</span>` : ''}</span>`;
      };
      const tax = p.tax || [0, 0];
      const taxText = !VL.partOn(state, 'tax') ? '' : p.partner ? (tax[0] || tax[1] ? `${tax[0]} · ${tax[1]}` : '') : tax[0] ? String(tax[0]) : '';
      let flash = '';
      if (prev[p.id] !== undefined && prev[p.id] !== p.life) flash = p.life < prev[p.id] ? 'down' : 'up';
      if (flash) hits.push([p.id, p.life - prev[p.id]]);
      const isActive = active && active.id === p.id;
      const cell = place && place[p.id];
      const rowNo = cell ? cell.r + 1 + (planeShiftAfter >= 0 && cell.r >= planeShiftAfter ? 1 : 0) : 0;
      const pos = cell ? `grid-row:${rowNo};grid-column:${cell.c + 1};` : '';
      return `<div ${VL.lookAttrs(state, p, `tile ${dead ? 'dead' : ''} ${winIds.has(p.id) ? 'won' : ''} ${isActive ? 'active' : ''} ${flash}`)} data-id="${p.id}" data-life="${p.life}" style="${pos}--ld:${String(p.life).length};--c:${hex};--t:${VL.textOn(hex)}">
        <div class="tile-head">
          ${avatar(p, 'tile-av')}
          <span class="tile-name">${VL.esc(p.name)}</span>
          ${markerPills(p)}
          ${taxText ? `<span class="tile-tax" title="${t('ctr.tax')}">${VL.icon('tax')}<span class="tax-l">${t('ctr.taxShort', { v: '' }).trim()}</span> ${taxText}</span>` : ''}
          ${isActive ? `<span class="badge turn">${VL.inCombat(state) ? VL.icon('attack') : t('tile.turn')} <span data-turn-timer></span></span>` : ''}
          ${isStart && !isActive ? `<span class="badge start-badge">${t('tile.start')}</span>` : ''}
          ${VL.outOpen(p, state) ? `<span class="badge">${t('out.open')}</span>` : ''}
        </div>
        <div class="life">${VL.lifeHtml(state, p)}</div>
        ${changeBadge(p.id)}
        ${cmd ? `<div class="cmds">${cmd}</div>` : ''}
        ${dead ? `<div class="dead-label">${VL.outLabel(p, state)}</div>` : ''}
      </div>`;
    };

    const grouped = VL.teamsUsed(state);
    board.classList.toggle('grouped', grouped);
    if (!grouped) {
      const n = state.players.length;
      const cols = n <= 1 ? 1 : n <= 4 ? 2 : n <= 6 ? 3 : 4;
      const rows = Math.ceil(n / cols) || 1;
      board.style.setProperty('--cols', cols);
      board.style.setProperty('--rows', planeHtml ? rows + 1 : rows);
      board.style.setProperty('--fs', fallbackFs(W, H, cols, planeHtml ? rows + 1 : rows));
      const planeTop = rows > 1 ? Math.ceil(rows / 2) : 1; // tile rows above the plane
      planeShiftAfter = planeHtml ? planeTop : -1;
      board.style.gridTemplateRows = planeHtml ? planeRowsTemplate(planeTop, rows) : '';
      place = tablePlacement(cols, rows);
      const tiles = state.players.map(tile);
      if (planeHtml) tiles.splice(Math.min(tiles.length, planeTop * cols), 0, planeHtml);
      VL.setHtml(board, tiles.join('') + (n > 1 && cols * rows > n ? statTile(cols * rows - n) : ''));
      if (planeHtml) placePlaneRow(board, planeTop);
    } else {
      // One framed box per team; players without a team get their own unframed box.
      const sides = VL.sides(state);
      const gc = bestCols(sides.length, W, H);
      const gr = Math.ceil(sides.length / gc);
      board.style.setProperty('--cols', gc);
      board.style.setProperty('--rows', planeHtml ? gr + 1 : gr);
      const planeTop = gr > 1 ? Math.ceil(gr / 2) : 1;
      board.style.gridTemplateRows = planeHtml ? planeRowsTemplate(planeTop, gr) : '';
      const cw = W / gc, ch = H / (gr + (planeHtml ? 1 : 0));
      const sideHtmls = sides.map((sd) => {
        const n = sd.players.length;
        const ih = ch - (sd.team ? 50 : 0);
        const c = bestCols(n, cw, ih);
        const r = Math.ceil(n / c);
        const out = sd.players.every((p) => VL.isDead(p, state));
        const won = win && sd.players.includes(win.players[0]);
        return `<div class="side ${sd.team ? 'team' : 'solo'} ${out ? 'out' : ''} ${won ? 'won' : ''}" style="--cols:${c};--rows:${r};--fs:${fallbackFs(cw, ih, c, r)}">
          ${sd.team ? `<div class="side-label">${t('team', { n: sd.team })}${state.settings.sharedLife ? t('side.shared', { life: sd.players[0].life }) : ''}${out ? t('side.out') : ''}</div>` : ''}
          <div class="side-tiles">${sd.players.map(tile).join('')}</div>
        </div>`;
      });
      if (planeHtml) sideHtmls.splice(Math.min(sideHtmls.length, planeTop * gc), 0, planeHtml);
      VL.setHtml(board, sideHtmls.join('') + (gc * gr > sides.length ? statTile(gc * gr - sides.length) : ''));
      if (planeHtml) placePlaneRow(board, planeTop);
    }

    if (state.settings.animations !== false) {
      hits.forEach(([id, change]) => {
        const el = board.querySelector(`.tile[data-id="${id}"]`);
        if (el) VLFx.lifeChanged(el, id, change);
      });
    }
    renderWinner(win);
    VL.tickTimers(state, clockOffset);
  }

  // ---------------------------------------------------------------- winner
  // The countdown to the next game (state.next): a line under the recap, for the room. Not a button.
  function drawNext() {
    const el = $('winNext');
    const n = state && state.next;
    el.classList.toggle('hidden', !n);
    if (!n) return;
    const p = state.players.find((x) => x.id === n.by);
    const left = Math.max(0, Math.ceil((n.at - (Date.now() + clockOffset)) / 1000));
    el.textContent = t('next.starts', { name: p ? p.name : '–', n: left });
  }
  let shownWinner = null; // key of the winner currently on screen, so it animates only once
  let shownRecap = null; // its HTML, so other updates do not draw the lines again
  function renderWinner(win) {
    const ov = $('winner');
    const key = win ? (win.team ? 't' + win.team : 'p' + win.players[0].id) : null;
    if (!key || MODE === 'admin') { ov.classList.add('hidden'); tvActs(false); shownWinner = null; return; }
    $('winName').innerHTML = VLRecap.winnerHtml(state);
    ov.classList.toggle('has-recap', !!state.recap);
    const recap = VLRecap.html(state);
    if (recap !== shownRecap) { $('winRecap').innerHTML = recap; shownRecap = recap; }
    drawNext();
    if (shownWinner !== key) {
      ov.classList.remove('hidden', 'pop');
      void ov.offsetWidth;
      ov.classList.add('pop');
      tvActs(true);
      shownWinner = key;
    }
  }

  // The Android TV app shows the server that runs on this TV (FortyfallTv, DashActivity.java): the remote starts the next
  // game or stops the server. The focus goes there a moment later, so that OK pressed for something else does nothing.
  const TV_HOST = MODE === 'dash' && window.FortyfallTv;
  let tvFocus = null;
  function tvActs(on) {
    if (!TV_HOST || $('winActs').classList.contains('hidden') === !on) return;
    clearTimeout(tvFocus);
    $('winActs').classList.toggle('hidden', !on);
    if (on) tvFocus = setTimeout(() => $('winAgain').focus(), 1000);
    else $('reloadBtn').focus();
  }
  if (TV_HOST) {
    $('winAgain').onclick = () => socket.emit('tv:again', {}, () => {});
    $('winStop').onclick = () => TV_HOST.stopServer(); // the app asks first
    // The same stop in the lobby and in the game, next to Reload; and where the remote's Back leads.
    $('stopBtn').classList.remove('hidden');
    $('stopBtn').onclick = () => TV_HOST.stopServer();
    $('backHint').classList.remove('hidden');
  }

  // ---------------------------------------------------------------- start-player draw
  // public/draw-view.js, not in the console.
  const drawView = VLDraw.attach({ state: () => state, onStart: () => rollView.stop(), onEnd: () => rollView.flush() });
  const startRoll = VLStartRoll.attach({ state: () => state, offset: () => clockOffset, mine: () => null, onEnd: () => rollView.flush() });

  // ---------------------------------------------------------------- dice and coin
  // The picture of a roll (public/roll-view.js). The start-player draw wins: a roll that arrives while it runs
  // is shown right after it.
  const rollView = VLRoll.attach({ state: () => state, offset: () => clockOffset, busy: () => drawView.running || startRoll.running });
  const rollSeen = (roll) => rollView.seen(roll);

  // ---------------------------------------------------------------- the open plane (extras/planes.js)
  // Only on the dashboard, and only while state.planar stands: nothing is loaded or drawn while it
  // is null. The files load on the first plane (VL.planes, extras-load.js: planes.css, then
  // planes.js). The band is a row of the board grid between the player rows (renderBoard above),
  // so the players stand above and below it and no life total is covered; a shown card
  // (state.features.cast) stays a flex item beside the board, never over the plane.
  let planesView = null;

  function planesApi() {
    const s = window.VLPlanes;
    return s && typeof s.attachDash === 'function' ? s : null;
  }

  function ensurePlanesView() {
    if (planesView || !planesApi()) return planesView;
    planesView = planesApi().attachDash({
      t,
      lang: () => (state.settings ? state.settings.language : 'en'),
      animations: () => castAnimations(),
      now: () => Date.now() + clockOffset, // the server time of die.until, as with the other dice
      boardEl: () => $('board'),
      onData: () => { if (state && state.phase === 'running') renderBoard(); },
    });
    return planesView;
  }

  function planeBoardHtml() {
    return MODE !== 'admin' && state && state.planar && planesView ? planesView.html() : '';
  }

  // Row heights of the board with the plane: player rows share the rest, the plane keeps 34 %.
  function planeRowsTemplate(top, total) {
    const bottom = Math.max(0, total - top);
    const parts = [`repeat(${top},minmax(0,1fr))`, 'minmax(0,34%)'];
    if (bottom) parts.push(`repeat(${bottom},minmax(0,1fr))`);
    return parts.join(' ');
  }

  function placePlaneRow(boardEl, top) {
    const el = boardEl.querySelector('.plane-dash');
    if (!el) return;
    el.style.gridColumn = '1 / -1';
    el.style.gridRow = String(top + 1);
  }

  function syncPlanes() {
    const plan = MODE !== 'admin' && !dashOff() && state && state.phase === 'running' && state.planar
      ? state.planar : null;
    if (!plan) {
      if (planesView) planesView.sync(null);
      return;
    }
    if (!planesApi()) {
      const door = window.VL && VL.planes;
      if (door && typeof door.load === 'function') {
        void door.load().then((ok) => {
          if (!ok || !state || !state.planar) return;
          ensurePlanesView();
          syncPlanes();
          if (state.phase === 'running') renderBoard();
        });
      }
      return;
    }
    ensurePlanesView().sync(plan);
  }

  // ---------------------------------------------------------------- shown card or keyword (extras/cast.js)
  // On the dashboard (/dash and /), never in the console; only when the card search is there
  // (state.features.cards) and a showing stands in state.features.cast. The files load on the
  // first showing, like the card sheet (public/extras-load.js): cast.css, the keyword texts,
  // then cast.js. A failed load leaves nothing behind and is tried again at the next state.
  const CAST_CSS = '/extras/cast.css';
  const CAST_SCRIPTS = ['/extras/source.js', '/extras/keywords-1.js', '/extras/keywords-2.js', '/extras/keywords-3.js', '/extras/keywords-4.js', '/extras/cast.js'];
  const castDone = new Set();
  const castEls = {};
  let castLoading = null;
  let castView = null;
  let boardAnimToken = 0;
  let boardAnimFrame = null;
  let castMainTimer = null;

  function castSheet() {
    const s = window.VLCast;
    return s && typeof s.attach === 'function' ? s : null;
  }

  function loadCastFile(url, tag, set) {
    return new Promise((resolve) => {
      let finished = false;
      const el = document.createElement(tag);
      castEls[url] = el;
      const finish = (ok) => {
        if (finished) return;
        finished = true;
        if (!ok) { el.remove(); delete castEls[url]; }
        resolve(ok);
      };
      set(el);
      el.addEventListener('load', () => finish(true));
      el.addEventListener('error', () => finish(false));
      document.head.appendChild(el);
    });
  }

  async function ensureCastLoaded() {
    if (castSheet()) {
      castDone.add(CAST_CSS);
      CAST_SCRIPTS.forEach((src) => castDone.add(src));
      return true;
    }
    if (!castDone.has(CAST_CSS)) {
      if (!(await loadCastFile(CAST_CSS, 'link', (el) => { el.rel = 'stylesheet'; el.href = CAST_CSS; }))) return false;
      castDone.add(CAST_CSS);
    }
    for (const src of CAST_SCRIPTS) {
      if (castDone.has(src)) continue;
      // The shared read may already be there from the card sheet or the planes.
      if (src === '/extras/source.js' && window.VLCardSource) { castDone.add(src); continue; }
      if (!(await loadCastFile(src, 'script', (el) => { el.src = src; }))) return false;
      castDone.add(src);
    }
    if (!castSheet()) {
      for (const src of CAST_SCRIPTS) {
        castDone.delete(src);
        if (castEls[src]) castEls[src].remove();
        delete castEls[src];
      }
      return false;
    }
    return true;
  }

  function loadCast() {
    if (!castLoading) {
      castLoading = ensureCastLoaded().then((ok) => { castLoading = null; return ok; }, () => { castLoading = null; return false; });
    }
    return castLoading;
  }

  function castAnimations() {
    return !!state && state.settings.animations !== false
      && !(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  // The board gets smaller or bigger while the panel comes or goes (200 ms, styles/motion.css):
  // lay it out again on every frame of the movement, afterwards once more. With animations off
  // it is laid out once, at its new size. A new card in the open panel calls this never.
  function layoutBoardAnimated() {
    if (!state || state.phase !== 'running') return;
    boardAnimToken += 1;
    if (boardAnimFrame) cancelAnimationFrame(boardAnimFrame);
    boardAnimFrame = null;
    if (!castAnimations()) { renderBoard(); return; }
    const token = boardAnimToken;
    const start = performance.now();
    const step = () => {
      if (token !== boardAnimToken || !state || state.phase !== 'running') return;
      renderBoard();
      if (performance.now() - start < 210) boardAnimFrame = requestAnimationFrame(step);
    };
    boardAnimFrame = requestAnimationFrame(step);
  }

  function castLayout(open) {
    const main = document.querySelector('main');
    clearTimeout(castMainTimer);
    if (open) main.classList.add('has-cast');
    else if (!castAnimations()) main.classList.remove('has-cast');
    else castMainTimer = setTimeout(() => main.classList.remove('has-cast'), 200); // the panel still stands in the column
    layoutBoardAnimated();
  }

  function ensureCastView() {
    if (castView || !castSheet()) return castView;
    castView = castSheet().attach({
      el: $('cast'),
      lang: () => (state.settings ? state.settings.language : 'en'),
      animations: () => castAnimations(),
      onLayout: castLayout,
    });
    return castView;
  }

  function syncCast() {
    const show = MODE !== 'admin' && !dashOff() && state && state.features && state.features.cards === true
      ? state.features.cast || null : null;
    if (!show) {
      if (castView) castView.sync(null);
      return;
    }
    if (!castSheet()) {
      void loadCast().then((ok) => { if (ok) syncCast(); }); // then with the cast that stands now
      return;
    }
    ensureCastView().sync(show);
  }

  if (MODE !== 'admin') window.addEventListener('resize', () => { if (state && state.phase === 'running') { renderBoard(); if (planesView) planesView.fit(); } });

  // ---------------------------------------------------------------- dashboard extras
  // The Android TV app shows the dashboard full screen anyway; instead it gets a reload button,
  // which keeps the focus (nothing else to select on the TV), so OK on the remote reloads.
  if (TV_APP) {
    document.body.classList.add('tv-app'); // lighter effects for the weak GPUs of TV boxes (display.css)
    const reload = $('reloadBtn');
    reload.classList.remove('hidden');
    reload.onclick = () => location.reload();
    reload.focus();
  }
  if (MODE === 'dash') {
    // Hide the mouse pointer when nobody is touching the dashboard.
    let idleTimer;
    const wake = () => {
      document.body.classList.remove('idle');
      clearTimeout(idleTimer);
      idleTimer = setTimeout(() => document.body.classList.add('idle'), 3000);
    };
    ['mousemove', 'keydown', 'touchstart'].forEach((ev) => document.addEventListener(ev, wake));
    wake();
    // Keep the screen on (Wake Lock, or a silent video over plain http).
    VLKeepAwake.start();
    window.addEventListener('resize', () => { if (state && state.phase === 'running') { renderBoard(); if (planesView) planesView.fit(); } });
  }

  // In the phone app: the button for its menu. The console has its own in the status line.
  if (MODE !== 'admin') VL.appMenu(document.querySelector('.topbar'), { place: 'start' });

  // ---------------------------------------------------------------- console (console.js)
  const consoleUi = VLConsole.init({
    $, t, MODE, socket, avatar,
    get state() { return state; },
    get clockOffset() { return clockOffset; },
  });
})();
