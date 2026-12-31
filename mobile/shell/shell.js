// The phone app's shell: the one page the app shows for ever. It runs the game host (hub, app, core) and
// shows the pages of public/ in a frame. The host lives as long as this page, so the shell never navigates
// or reloads: a reload would end the game in memory.
(function () {
  'use strict';

  const native = window.FortyfallNative;
  const App = window.FortyfallApp;
  const ui = window.FortyfallUi;
  const joining = window.FortyfallConnect;
  const lan = native.lan;
  const $ = (id) => document.getElementById(id);
  const t = (key, params) => window.I18N.t(key, params);
  const MODE_KEY = 'ff-mode';
  const PORTS = [3000, 3001, 3002, 3003, 3004, 3005, 3006, 3007, 3008, 3009];

  // The pages reload the whole window after an update they notice (checkVersion in common.js), which
  // would end the game. The shell has the new version before any page is shown.
  try { localStorage.setItem('vl-version', App.shownVersion); } catch (e) { /* storage blocked */ }
  // The console of this phone logs in with any PIN: the phone is the game master.
  try { sessionStorage.setItem('vl-pin', 'app'); } catch (e) { /* storage blocked */ }

  // Android: the app ends at the system's bars, and the background runs out into their colour (styles/theme.css).
  const bars = native.platform === 'android';
  document.documentElement.toggleAttribute('data-bars', bars);

  // The status bar with clock and battery: away while a game is shown, unless this phone's player wants to keep it.
  const BAR_KEY = 'ff-status-bar';
  let hideBar = true;
  try { hideBar = localStorage.getItem(BAR_KEY) !== 'show'; } catch (e) { /* storage blocked */ }
  // under: the pages go up to the top edge and around the camera (cut). Sideways they always go up to both sides.
  function inGame(on, under = false) {
    const hidden = on && hideBar;
    goUnder = hidden && under;
    playing = on;
    syncAwake();
    if (native.statusBar) Promise.resolve(native.statusBar({ hidden, under: goUnder })).catch(() => {});
    tellCut();
  }
  let goUnder = false;
  let playing = false; // a game or a server's page is shown
  let camera = null; // the last answer of native.onCutout
  function tellCut() {
    const sideways = camera && (camera.sideL || camera.sideR);
    const cut = goUnder ? camera : sideways ? { ...camera, left: 0, right: 0, bottom: 0, corner: 0 } : null;
    if (window.FortyfallShell) window.FortyfallShell.cut = cut;
    window.VLThemes.setCut(cut);
    for (const v of [views.play, views.other]) {
      try { if (v) v.frame.contentWindow.VLThemes.setCut(cut); } catch (e) { /* not loaded yet: the page asks by itself */ }
    }
  }

  let mode = null; // 'device' or 'lan' while a game is shown, else null (start screen)
  let lanInfo = null; // { port, addresses } while other phones can join
  let stale = false; // the saved game does not fit this version: it can only be replaced, not continued
  let staleShown = false; // the message of the start screen is the stale question (renderStart)
  let busy = false;
  let gm = null; // the last state the host sent to the shell's own connection
  let master = null;
  let masterId = null; // the 'l' id of the shell's own connection
  // The pages: { frame, route, opening }. play stays alive behind the others, so its seats stay connected and what is
  // open there stays open. other is the dashboard, the console or the about page, only while it is shown.
  // opening: the address the shell last gave the frame, until that page is loaded.
  const views = { play: null, other: null };
  let shown = null; // one of the two
  // The line that says the app must stay open: shown for a moment after each start by the player.
  let backTimer = null; // the line after an automatic restart
  const BACK_MS = 6000;
  let lanErr = null; // the error of the last start of the lan that failed
  // After a stop by the system: { port } until the lan runs again.
  let restart = null;
  // Raised by everything that makes a pending start of the lan pointless; its result is thrown away then.
  let lanTurn = 0;
  let lanQueue = Promise.resolve(); // the calls to start and stop the lan run one after the other
  let givenUrl = null; // the join address the page in views.other was last told; null: it did not ask
  let leaving = false;
  let asking = false; // the menu or a question of the shell is open

  // ---------- the host: connections of this phone's pages ('l' ids) and of other phones ('r' ids)

  const transports = new Map(); // 'l' id -> the transport of a page of this phone
  const remotes = new Set(); // 'r' ids of the other phones' connections
  let seq = 0;

  // A remote connection gone: the hub runs its disconnect handlers; nothing is sent back.
  function dropRemote(id) {
    remotes.delete(id);
    hub.closed(id);
  }

  // A new state goes to every phone with the same text. It crosses to the native part once, with all ids: one call
  // per phone is too much for the native bridge when many phones tap at the same time.
  let batch = null; // { ids, text }
  function flushRemote() {
    if (!batch) return;
    const { ids, text } = batch;
    batch = null;
    Promise.resolve(lan.send({ ids, text })).catch(() => ids.forEach((id) => dropRemote('r' + id)));
  }

  function sendRemote(id, text) {
    if (batch && batch.text === text) {
      batch.ids.push(id);
      return;
    }
    flushRemote();
    batch = { ids: [id], text };
    queueMicrotask(flushRemote);
  }

  const hub = App.createHub({
    send(id, text) {
      if (id.charAt(0) === 'l') {
        const tr = transports.get(id);
        if (tr && tr.onmessage) tr.onmessage(text);
        return;
      }
      sendRemote(id.slice(1), text);
    },
    close(id) {
      if (id.charAt(0) === 'l') {
        const tr = transports.get(id);
        transports.delete(id);
        if (tr && tr.onclose) tr.onclose();
        return;
      }
      remotes.delete(id);
      flushRemote();
      Promise.resolve(lan.close({ id: id.slice(1) })).catch(() => {});
    },
    onError: (event, error) => console.warn('Game host:', event, error && error.message),
  });

  // What FortyfallHost.connect() gives a page: a transport that the page's socket client wires up. The
  // hub opens the connection after the page has set its handlers. Only these connections are local.
  function connect() {
    const id = 'l' + (++seq);
    const tr = {
      onmessage: null,
      onclose: null,
      send: (text) => hub.message(id, text),
      close: () => {
        if (transports.delete(id)) hub.closed(id);
      },
    };
    transports.set(id, tr);
    setTimeout(() => {
      if (transports.get(id) === tr) hub.open(id, { local: true });
    }, 0);
    return tr;
  }

  // The address other phones type or scan, while lan runs; '' means nobody else can join.
  function joinUrl() {
    if (!lanInfo || !lanInfo.addresses || !lanInfo.addresses.length) return '';
    return 'http://' + lanInfo.addresses[0] + ':' + lanInfo.port + '/play';
  }

  // The first of the phone's languages that the game has, else English.
  function phoneLanguage() {
    for (const tag of navigator.languages || [navigator.language]) {
      const lang = String(tag || '').slice(0, 2).toLowerCase();
      if (window.I18N.ids.includes(lang)) return lang;
    }
    return 'en';
  }

  // Settings → System: the dashboard for other devices (/dash), off by default.
  const DASH_KEY = 'vl-dash';
  function dashOn() {
    try { return localStorage.getItem(DASH_KEY) === '1'; } catch (e) { return false; }
  }

  const app = App.createHostApp({
    hub,
    storage: native.storage,
    version: App.version,
    shownVersion: App.shownVersion,
    modes: App.modes,
    joinUrl,
    qrSvg: App.qrSvg,
    language: phoneLanguage(),
    dashOn,
    cards: App.cards,
  });

  window.FortyfallHost = {
    connect,
    joinInfo: () => {
      givenUrl = joinUrl();
      return app.joinInfo();
    },
  };

  // Other phones: their connections go to the hub with their own prefix, never as local ones.
  if (lan) {
    lan.addListener('open', ({ id }) => {
      remotes.add('r' + id);
      hub.open('r' + id, { local: false });
    });
    lan.addListener('message', ({ id, text }) => hub.message('r' + id, text));
    lan.addListener('close', ({ id }) => dropRemote('r' + id));
    lan.addListener('stopped', ({ reason } = {}) => {
      const last = restart || (lanInfo && { port: lanInfo.port });
      for (const id of [...remotes]) dropRemote(id);
      lanInfo = null;
      restart = null;
        hideBack();
      if (last) lanTurn += 1; // a restart that is still running is over too
      // The system stopped the lan: it starts again when the page is visible again.
      if (reason === 'system' && last) {
        restart = last;
        if (document.visibilityState === 'visible') restartLan();
      } else {
        showNotice(t('app.stopped'));
      }
    });
  }

  // The page can be loaded again while the native part still runs with the phones of the page before it.
  if (lan) inTurn(() => lan.stop()).catch(() => {});

  function inTurn(fn) {
    const done = lanQueue.then(fn);
    lanQueue = done.catch(() => {});
    return done;
  }

  // Starts the lan on the first free port: { info }, { err }, or { old: true } when it was stopped meanwhile.
  function startOn(ports) {
    const turn = ++lanTurn;
    return inTurn(async () => {
      let err = null;
      for (const port of ports) {
        if (turn !== lanTurn) return { old: true };
        try {
          const info = await lan.start({ port, root: 'lan' });
          if (turn === lanTurn) return { info };
          await lan.stop().catch(() => {});
          return { old: true };
        } catch (e) {
          err = e;
          if (!e || e.code !== 'PORT') break;
        }
      }
      return turn === lanTurn ? { err } : { old: true };
    });
  }

  // After an interruption: the lan on the same port if it is free, the other phones find it again there.
  async function restartLan() {
    const { port } = restart;
    const r = await startOn([port, ...PORTS.filter((x) => x !== port)]);
    if (r.old) return;
    // Hidden again meanwhile: the next time the page is visible is the next try.
    if (!r.info && document.visibilityState !== 'visible') return;
    restart = null;
    if (!r.info) {
      showNotice(lanError(r.err), { settings: !!r.err && r.err.code === 'PERMISSION' });
      return;
    }
    lanInfo = r.info;
    syncAwake();
    renewAddress();
    $('status').textContent = t('app.back');
    $('status').hidden = false;
    clearTimeout(backTimer);
    backTimer = setTimeout(hideBack, BACK_MS);
  }

  // The console or dashboard shows no address or an old one: it loads its QR code again.
  function renewAddress() {
    if (views.other && givenUrl !== null && givenUrl !== joinUrl()) views.other.frame.contentWindow.location.reload();
  }

  function hideBack() {
    clearTimeout(backTimer);
    $('status').hidden = true;
  }

  let started = null;
  // The host starts once. A failed start may be tried again.
  function startHost() {
    if (!started) started = app.start().catch((e) => { started = null; throw e; });
    return started;
  }

  // ---------- the shell's own connection: the game master's requests for the start screen

  // A connection of the shell to its own host: ask() sends an event and resolves with the answer.
  function client(onState) {
    const tr = connect();
    const id = 'l' + seq;
    const waiting = new Map();
    const queue = [];
    let greeted = false;
    let n = 0;
    const send = (text) => (greeted ? tr.send(text) : queue.push(text));
    tr.onmessage = (text) => {
      const m = JSON.parse(text);
      if (m[0] === 'c') {
        greeted = true;
        while (queue.length) tr.send(queue.shift());
      } else if (m[0] === 'a') {
        const done = waiting.get(m[1]);
        waiting.delete(m[1]);
        if (done) done(m[2]);
      } else if (m[0] === 'e' && m[1] === 'state' && onState) {
        onState(m[2]);
      }
    };
    return {
      id,
      close: tr.close,
      ask(event, data) {
        return new Promise((resolve) => {
          n += 1;
          waiting.set(n, resolve);
          send(JSON.stringify(['e', event, data === undefined ? null : data, n]));
        });
      },
    };
  }

  // The first state from the host, once: the start screen needs it before it can offer anything.
  function openMaster() {
    if (master) return master.ready;
    let firstState;
    const ready = new Promise((resolve) => { firstState = resolve; });
    master = client((s) => {
      const before = setKey();
      gm = s;
      // A change of the rules while the start screen is shown (also with a saved game), not made by the shell itself.
      if (before && setKey() !== before && !quietRules && !busy && !mode) rulesEdited = true;
      if (s.settings) {
        window.I18N.setLang(s.settings.language);
        window.VLThemes.set(s.settings.theme);
        document.body.classList.toggle('no-anim', s.settings.animations === false); // shell.css: no fade
      }
      firstState();
      if (!mode) renderStart();
    });
    master.ready = ready;
    masterId = master.id;
    // The phone is the game master: the console's PIN is not needed here, any PIN is the app's.
    master.ask('admin:auth', { pin: 'app' });
    return ready;
  }

  // ---------- what the host kept

  function savedGame() {
    if (!gm) return null;
    if (gm.restore) return { names: gm.restore.players, restore: true };
    if (gm.phase !== 'lobby' || gm.players.length) return { names: gm.players.map((p) => p.name), restore: false };
    return null;
  }

  // The core would start fresh with such a game (initialState), so that is asked first.
  function isStale(text) {
    let saved;
    try {
      saved = JSON.parse(text);
    } catch (e) {
      return false;
    }
    const s = saved && saved.state;
    return !!s && !App.sameSchema(s) && Array.isArray(s.players) && (s.players.length > 0 || s.phase !== 'lobby');
  }

  function savedMode() {
    try {
      return localStorage.getItem(MODE_KEY) === 'lan' ? 'lan' : 'device';
    } catch (e) {
      return 'device';
    }
  }

  function modeText(m) {
    return t(m === 'lan' ? 'app.modeLan' : 'app.modeDevice');
  }

  // ---------- menu and questions: one at a time

  // What fn answers, or null when something is open already. The page gets the focus back where it was: a web dialog
  // takes it away inside the frame too.
  async function once(fn) {
    if (asking) return null;
    asking = true;
    renderTabs();
    const v = shown;
    let el = null;
    try {
      const doc = v && v.frame.contentDocument;
      if (doc && doc.hasFocus()) el = doc.activeElement;
    } catch (e) { /* not reachable */ }
    try {
      return await fn();
    } finally {
      asking = false;
      renderTabs();
      if (el && v === shown && el.isConnected) {
        focusPage(v);
        el.focus({ preventScroll: true });
      }
    }
  }

  const askDialog = (text, yes, danger) => once(() => ui.confirm(text, { yes, no: t('dlg.cancel'), danger }));

  // ---------- start screen

  // settings: the permission is missing, so the system settings are offered (when the native app can open them).
  function setMessage(text, retry, settings = false) {
    staleShown = false;
    $('startSettings').hidden = !(settings && native.openSettings);
    const el = $('startMsg');
    el.textContent = text || '';
    el.hidden = !text;
    $('retry').hidden = !retry;
    $('retry').onclick = retry || null;
  }

  function renderStart() {
    const game = stale ? null : savedGame();
    $('continueBox').hidden = !game;
    if (game) {
      $('continueLine').textContent = t('app.continueLine', {
        names: game.names.join(', '),
        mode: modeText(savedMode()),
      });
    }
    // Nothing may be chosen before the host has said whether a game is saved: that would skip the question.
    const known = stale || !!gm;
    $('device').disabled = busy || !known;
    $('lan').disabled = busy || !known || !lan;
    $('continue').disabled = busy;
    // Joining a server needs neither the host nor the saved game.
    $('join').disabled = busy || !native.server;
    // The reason why a way is off, only while it is off.
    $('joinLine').textContent = native.server ? '' : t('app.lanOff');
    $('joinLine').hidden = !!native.server;
    $('lanLine').textContent = lan ? '' : t('app.lanOff');
    $('lanLine').hidden = !!lan;
    const last = joining.last();
    $('joinAgain').hidden = !last;
    $('joinAgain').disabled = busy;
    if (last) $('joinAgain').textContent = t('app.joinAgain', { name: last });
    // One gold button: what is most likely wanted.
    $('quickGo').classList.toggle('primary', !game);
    if (stale) {
      // A message that is already there (an error of the network, say) stays: the question
      // is asked again before a new game or the reset, and a failed attempt must not wipe it.
      if (staleShown || !$('startMsg').textContent) {
        setMessage(t('app.staleQ'), null);
        staleShown = true;
      }
    } else if (staleShown) setMessage('', null); // the stale game is replaced: its question goes, another message stays
    renderQuick();
    renderTabs();
    window.I18N.apply();
  }

  // The tabs at the bottom: Settings wait for the host like the start screen; Ruleset and History also for a question
  // that is open. Players stays off: there is no game without players (the button is disabled in index.html).
  function renderTabs() {
    const known = stale || !!gm;
    $('prefTabSystem').disabled = busy || !known;
    $('prefTabRules').disabled = busy || asking || !gm;
    $('prefTabHistory').disabled = busy || asking || !gm;
    syncTabs();
  }

  // The bar shows with the start screen or the settings, never in a game or while joining.
  function syncTabs() {
    const on = !($('start').hidden && $('prefs').hidden);
    $('tabs').hidden = !on;
    document.body.classList.toggle('tabbed', on);
  }
  for (const id of ['start', 'prefs']) new MutationObserver(syncTabs).observe($(id), { attributes: true, attributeFilter: ['hidden'] });

  // ---------- settings without a game

  // Chosen while the host waits for the answer about a game of another version: it gets them when it starts.
  let wanted = null;

  // The same choice as VLKeepAwake of the pages (public/keepawake.js), which this page does not load.
  const AWAKE_KEY = 'vl-keep-awake';
  function awake() {
    try { return localStorage.getItem(AWAKE_KEY) !== '0'; } catch (e) { return true; }
  }
  // The same kind of choice for the vibration of the app's own controls and the pages (Settings → System).
  const VIBRATE_KEY = 'vl-vibrate';
  function vibrate() {
    try { return localStorage.getItem(VIBRATE_KEY) !== '0'; } catch (e) { return true; }
  }
  // The system keeps the screen on, so the pages need no video: always while other phones are connected through this
  // one, else during a game if the setting is on.
  let awakeSent = false;
  function syncAwake() {
    const on = !!lanInfo || (playing && awake());
    if (!lan || (!on && !awakeSent)) return; // the native part starts with off
    awakeSent = on;
    lan.keepAwake({ on }).catch(() => {});
  }

  function renderPrefs() {
    const options = (el, list, now) => {
      el.replaceChildren(...list.map(([id, name]) => new Option(name, id, false, id === now)));
    };
    options($('prefLang'), window.I18N.LANGS.map((l) => [l.id, l.name]), window.I18N.lang);
    options($('prefTheme'), window.VLThemes.ids.map((id) => [id, t('theme.' + id)]), window.VLThemes.current);
    const set = { ...(gm && gm.settings), ...wanted };
    $('prefPlayerThemes').checked = set.playerThemes !== false;
    $('prefAnim').checked = set.animations !== false;
    $('prefBarRow').hidden = !native.statusBar;
    $('prefBar').checked = hideBar;
    $('prefAwake').checked = awake();
    $('prefDashRow').hidden = !lan; // only where this phone can open a game for others
    $('prefDash').checked = dashOn(); // kept on this phone, not in the game's settings
    $('prefVibrate').checked = vibrate();
    $('prefLifeLayout').value = set.lifeLayout === 'value' ? 'value' : 'sign';
    $('prefReset').disabled = !(stale || savedGame()); // nothing to reset without a saved game
    window.I18N.apply();
    for (const b of document.querySelectorAll('#prefSystem .info-btn')) {
      b.setAttribute('aria-label', t('info.open') + ': ' + b.closest('.info-row').querySelector('[data-i18n]').textContent);
      if (b.getAttribute('aria-expanded') === 'true') b.click(); // closed after a change of language
    }
  }

  async function setPref(change) {
    if (change.language) window.I18N.setLang(change.language);
    if (change.theme) window.VLThemes.set(change.theme);
    const hostChange = { ...change };
    if (change.dash !== undefined) {
      // Of this phone, as in the console (its dashboard switch): kept here, the host reads it
      // for its link. It is no setting of the game, so it is not sent to the host or waited with.
      try { localStorage.setItem(DASH_KEY, change.dash ? '1' : '0'); } catch (e) { /* storage blocked */ }
      delete hostChange.dash;
      if (gm) app.refresh(); // the consoles show the new state (and link, in a game) at once
    }
    if (Object.keys(hostChange).length) {
      if (gm) await master.ask('admin:settings', hostChange);
      else wanted = { ...wanted, ...hostChange };
    }
    renderPrefs();
  }

  // The settings open at a tab: System, or a console tab in a frame (Ruleset, History), loaded when it is first opened.
  function showPrefs(name = 'System') {
    renderPrefs();
    $('start').hidden = true;
    $('prefs').hidden = false;
    $('prefsTitle').focus();
    renderTabs();
    return openPrefTab(name);
  }

  // The tabs whose page is a frame of the console (the value is its ?only= page).
  const FRAMES = { Rules: 'rules', History: 'history' };
  const PREF_TABS = ['System', 'Rules', 'History'];
  const TAB_IDS = ['tabPlay', 'prefTabPeople', 'prefTabRules', 'prefTabHistory', 'prefTabSystem'];
  function markTab(current) {
    for (const id of TAB_IDS) {
      $(id).setAttribute('aria-selected', String(id === current));
      $(id).tabIndex = id === current ? 0 : -1;
    }
  }

  let tabTurn = 0; // the last tab chosen wins while the saved game is still loading
  async function openPrefTab(name) {
    const turn = ++tabTurn;
    if (FRAMES[name] && !$('pref' + name).firstChild) {
      // A saved game that waits is loaded for it, as Continue does: its pages are shown.
      if (gm.restore) await master.ask('admin:restore', { restore: true });
      if ($('prefs').hidden || turn !== tabTurn) return; // left meanwhile
      const frame = document.createElement('iframe');
      frame.title = t('con.' + FRAMES[name]);
      hideWhileLoading(frame);
      frame.addEventListener('load', () => frame.classList.remove('opening'));
      frame.src = '/admin?only=' + FRAMES[name];
      $('pref' + name).replaceChildren(frame);
    }
    for (const x of PREF_TABS) $('pref' + x).hidden = x !== name;
    markTab('prefTab' + name);
    $('prefsTitle').dataset.i18n = 'con.' + name.toLowerCase();
    $('prefsTitle').textContent = t($('prefsTitle').dataset.i18n);
  }

  // The frame of the open tab (Ruleset or History) goes. What is open inside it closes first (false), for a tab only
  // a dialog and not an explanation. A number still being typed counts.
  function dropFrame(byTab) {
    const box = Object.keys(FRAMES).map((x) => $('pref' + x)).find((el) => el.firstChild);
    if (!box) return true;
    const frame = box.firstChild;
    const page = frame.contentWindow;
    if (page.VL && (!byTab || page.VL.topDialog()) && page.VL.closeLayer()) return false;
    if (page.document.activeElement) page.document.activeElement.blur();
    frame.remove();
    return true;
  }

  // Another tab: the settings open at it, or the open tab changes. Leaving a frame tab drops its frame, as leaving the settings does.
  function goTab(name) {
    if ($('prefs').hidden) return showPrefs(name);
    const open = PREF_TABS.find((x) => !$('pref' + x).hidden);
    if (FRAMES[open] && open !== name && !dropFrame(true)) return;
    return openPrefTab(name);
  }

  // Play: back to the start screen. A question inside the open frame closes first, the frame goes.
  function closePrefs(byTab = false) {
    if ($('prefs').hidden) return false;
    if (!dropFrame(byTab)) return true;
    $('prefs').hidden = true;
    showStart($('tabPlay'));
    return true;
  }

  // ---------- quickplay: a game on this device at once

  let quickCount = 4;
  let quickMode = 'commander';
  // Chosen on this screen: sent to the host before the next new game. Until then the list follows the settings.
  let quickChosen = false;
  let quickRules = ''; // the ruleset at that moment: a later change there counts more than the choice
  // Rules changed on the start screen directly before: quickplay then uses them ('current'), not the defaults of a mode.
  let rulesEdited = false;
  let quietRules = false; // the shell changes the settings itself (freshGame, sendChosenMode): not a change of the rules
  const rulesKey = () => {
    const s = gm && gm.settings;
    return s ? JSON.stringify([s.format, s.startingLife, s.goal, s.steps, s.sharedLife, s.cmdLethal, s.parts, s.opts]) : '';
  };
  const setKey = () => (gm && gm.settings ? rulesKey() + JSON.stringify([gm.settings.turnTimer, gm.settings.cmdAffectsLife]) : '');
  // Not simply the defaults of a mode in the list.
  const customRules = () => {
    const s = gm && gm.settings;
    return !!s && (!App.formats.some((f) => f.id === s.format && f.life != null && f.id !== 'custom') || !!s.turnTimer || s.cmdAffectsLife === false);
  };
  const currentOffered = () => rulesEdited && !!gm && customRules();

  const quickFormat = () => (quickMode === 'current'
    ? { id: gm.settings.format, shared: !!gm.settings.sharedLife }
    : App.formats.find((f) => f.id === quickMode));

  // How many can play here: 2 to 4 on a phone, up to 8 on a large screen.
  const quickCounts = () => window.VL.quickCounts(quickFormat(), window.VLShared.maxSeats(innerWidth, innerHeight));

  function renderQuick() {
    const formats = App.formats.filter((f) => f.life != null && f.id !== 'custom');
    const set = gm && gm.settings && gm.settings.format;
    if (!busy && quickRules && rulesKey() && quickRules !== rulesKey()) quickChosen = false;
    const offer = currentOffered();
    if (!quickChosen && offer) quickMode = 'current';
    else if (!quickChosen && formats.some((f) => f.id === set)) quickMode = set;
    if (!formats.some((f) => f.id === quickMode) && !(offer && quickMode === 'current')) quickMode = formats[0].id;
    const select = $('quickMode');
    const key = window.I18N.lang + ' ' + formats.map((f) => f.id + ':' + (f.game || '')).join(' ') + (offer ? ' current' : ''); // names change with the language
    if (select.dataset.key !== key) {
      select.dataset.key = key;
      select.textContent = '';
      if (offer) select.add(new Option(t('app.quickCurrent'), 'current'));
      for (const node of window.VL.modeOptions(formats, (f) => new Option(window.VL.formatName(f), f.id))) select.add(node);
    }
    select.value = quickMode;
    select.disabled = busy;
    const info = $('quickInfo');
    const label = t('info.open') + ': ' + t('app.quickMode');
    if (info.getAttribute('aria-label') !== label) info.setAttribute('aria-label', label);
    const infoMode = quickMode === 'current'
      ? (gm && gm.settings && !customRules() ? App.formats.find((f) => f.id === gm.settings.format) : undefined)
      : App.formats.find((f) => f.id === quickMode);
    window.VL.setInfo(info, window.VL.modeInfoKey(infoMode));
    $('quickGo').disabled = busy || !(stale || gm);
    const counts = quickCounts();
    if (!counts.includes(quickCount)) quickCount = counts.includes(4) ? 4 : counts[0];
    const box = $('quickCount');
    if (box.dataset.key !== counts.join(' ')) {
      box.dataset.key = counts.join(' ');
      box.textContent = '';
      for (const n of counts) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'btn';
        b.textContent = n;
        b.onclick = () => { quickCount = n; renderQuick(); };
        box.appendChild(b);
      }
    }
    for (const b of box.children) {
      b.setAttribute('aria-pressed', String(Number(b.textContent) === quickCount));
      b.disabled = busy;
    }
    // The text follows the language too: the attributes are what I18N.apply() reads.
    $('quickGo').dataset.i18nParams = JSON.stringify({ n: quickCount });
    $('quickGo').textContent = t('app.quickStart', { n: quickCount });
  }

  // The host makes the players and starts (server/core/quick.js). Their logins are stored as the seats of this device
  // (public/shared.js), so /play shows them all.
  async function quickSetup() {
    const r = await master.ask('admin:quick', { format: quickMode, count: quickCount });
    if (!r || r.error) throw new Error((r && r.error) || 'no answer');
    window.VLShared.setAll(r.tokens);
  }

  // The mode chosen here goes to the host before a new game; after that the list follows the settings again.
  async function sendChosenMode() {
    if (!quickChosen || quickMode === 'current') return;
    quickChosen = false;
    quietRules = true;
    try { await master.ask('admin:settings', { format: quickMode }); } finally { quietRules = false; }
  }

  async function quickplay() {
    if (busy || !(stale || gm)) return;
    if ((stale || savedGame()) && !(await askDialog(t(stale ? 'app.staleQ' : 'app.newQ'), t('app.newOk'), true))) return;
    busy = true;
    setMessage('', null);
    renderStart();
    let ok = true;
    try {
      await freshGame();
      await quickSetup();
    } catch (e) {
      ok = false;
      await freshGame().catch(() => {}); // no half game stays behind
    }
    busy = false;
    renderStart();
    if (!ok) {
      setMessage(t('app.errOpen'), null);
      return;
    }
    quickChosen = false; // quickSetup sent the mode
    rulesEdited = false;
    rememberMode('device');
    goDevice();
  }

  function lanError(e) {
    if (e && e.code === 'PERMISSION') return t('app.errPermission');
    if (e && e.code === 'NETWORK') return t('app.errNetwork');
    if (e && e.code === 'PORT') return t('app.errPort');
    return t('app.errLan');
  }

  // Lets other phones connect. Returns '', the text of what went wrong, or null when it was stopped meanwhile.
  async function startLan() {
    if (!lan) return t('app.lanOff');
    busy = true;
    renderStart();
    const r = await startOn(PORTS);
    busy = false;
    renderStart();
    if (r.old) return null;
    lanErr = r.info ? null : r.err;
    if (!r.info) return lanError(r.err);
    lanInfo = r.info;
    syncAwake();
    return '';
  }

  function goLan() {
    mode = 'lan';
    rememberMode('lan');
    showGame('/admin');
  }

  function goDevice() {
    mode = 'device';
    showGame('/play');
  }

  function rememberMode(m) {
    try { localStorage.setItem(MODE_KEY, m); } catch (e) { /* storage blocked */ }
  }

  // The seats and sign-in tokens of the phone belong to the old game: the new one starts without them.
  function forgetLogins() {
    try {
      for (const key of Object.keys(localStorage)) {
        if (key === 'vl-seats' || key === 'vl-seat-rot' || key.startsWith('vl-token')) localStorage.removeItem(key);
      }
    } catch (e) { /* storage blocked */ }
  }

  // A new game: the saved one is replaced, after the question. As the console does it: a pending restore
  // is answered with "no", anything else with a reset.
  async function freshGame() {
    await startHost();
    await openMaster();
    quietRules = true;
    let sent = false;
    try {
      if (wanted) {
        sent = true;
        await master.ask('admin:settings', wanted);
      }
      wanted = null;
      const game = savedGame();
      if (game && game.restore) {
        sent = true;
        await master.ask('admin:restore', { restore: false });
      } else if (game) {
        sent = true;
        await master.ask('admin:resetAll', {});
      }
    } finally { quietRules = false; }
    // Nothing sent (a stale save: the host started fresh from it, no game to answer): the host
    // writes only after a state went out, so send it once. Then write at once instead of leaving
    // the old save in the storage until the next change: a write that fails throws here, and
    // stale stays (the caller shows that), as with every failure above.
    if (!sent) app.refresh();
    await app.flush();
    forgetLogins();
    stale = false;
  }

  // Settings → System: the saved game and the logins of this device go, the settings stay. Asked first.
  async function resetAll() {
    if (busy || !(stale || savedGame()) || !(await askDialog(t('reset.q'), t('reset.btn'), true))) return;
    busy = true;
    renderPrefs();
    let replaced = false;
    try {
      await freshGame();
      replaced = true;
    } catch (e) { /* the saved game stays, the button is still there */ }
    busy = false;
    // Only a replaced game takes its message away (renderStart with stale off) and frees the
    // tabs (the host has run): a failed reset leaves the start screen as it was.
    if (replaced) renderStart();
    renderPrefs();
    renderTabs();
  }

  async function chooseNew(kind) {
    if (!stale && !gm) return;
    const game = stale || savedGame();
    if (game) {
      const yes = await askDialog(t(stale ? 'app.staleQ' : 'app.newQ'), t('app.newOk'), true);
      if (!yes) return;
    }
    // First the part that can fail: without it the saved game stays.
    if (kind === 'lan') {
      // Phones of the last game connect at once: the host has to be there (it waits with a stale game).
      let problem = '';
      try {
        await startHost();
      } catch (e) {
        problem = t('app.errOpen');
      }
      problem = problem || await startLan();
      if (problem) {
        setMessage(problem, null, !!lanErr && lanErr.code === 'PERMISSION');
        return;
      }
    }
    if (game) {
      busy = true;
      renderStart();
      try {
        await freshGame();
      } catch (e) {
        busy = false;
        await stopLan();
        renderStart();
        setMessage(t('app.errOpen'), null);
        return;
      }
      busy = false;
    }
    await sendChosenMode();
    rulesEdited = false;
    if (kind === 'lan') {
      goLan();
    } else {
      rememberMode('device');
      goDevice();
    }
  }

  async function continueGame() {
    busy = true;
    renderStart();
    try {
      await startHost();
      await openMaster();
      if (gm && gm.restore) await master.ask('admin:restore', { restore: true });
    } catch (e) {
      busy = false;
      renderStart();
      setMessage(t('app.errOpen'), null);
      return;
    }
    busy = false;
    renderStart();
    if (savedMode() !== 'lan') return goDevice();
    const problem = await startLan();
    if (!problem) return goLan();
    // The game must stay reachable without a network. The mode is kept for the next time.
    if (await askDialog(problem + '\n' + t('app.hereQ'), t('app.device'), false)) goDevice();
  }

  // The first start, and the start again after a failure of the host.
  async function boot() {
    busy = true;
    setMessage(t('app.starting'), null);
    renderStart();
    let text;
    try {
      text = await native.storage.read();
    } catch (e) {
      busy = false;
      setMessage(t('app.errOpen'), boot);
      return;
    }
    stale = isStale(text);
    if (stale) {
      // Nothing is started until the player has answered the question.
      busy = false;
      setMessage('', null); // instead of the starting line: renderStart shows the question
      renderStart();
      return;
    }
    try {
      await startHost();
      await openMaster();
    } catch (e) {
      busy = false;
      setMessage(t('app.errOpen'), boot);
      return;
    }
    busy = false;
    setMessage('', null);
    renderStart();
  }

  // ---------- game: the pages and the menu

  // A page that is still loading is not seen (shell.css): the page before it stays until then, at most this long.
  const LOADING_MS = 1500;
  function hideWhileLoading(frame) {
    frame.classList.add('opening');
    clearTimeout(frame.openTimer);
    frame.openTimer = setTimeout(() => frame.classList.remove('opening'), LOADING_MS);
  }

  function addView(name, route) {
    const frame = document.createElement('iframe');
    const v = views[name] = { frame, route, opening: route };
    if (name === 'other') givenUrl = null;
    frame.className = 'page-view';
    hideWhileLoading(frame);
    frame.title = t('app.frame');
    frame.addEventListener('load', () => {
      if (views[name] !== v) return;
      // For pages without common.js; the others pass their clicks on themselves (openLink), also before they are loaded.
      try { frame.contentDocument.addEventListener('click', (e) => onPageClick(e, v)); } catch (e) { /* not reachable */ }
      // The page before it can still finish loading after a switch: it is not the current one any more.
      try {
        if (v.opening && frame.contentWindow.location.pathname !== v.opening.split('?')[0]) return;
      } catch (e) { /* not reachable */ }
      frame.classList.remove('opening');
      v.opening = null;
      focusPage(v);
    });
    frame.src = route;
    $('stage').appendChild(frame);
    return v;
  }

  // The route a frame shows. A page can open another one by itself (the table opens a seat's page): the menu and the
  // way back follow at once, also before that page is loaded.
  function routeOf(v) {
    try {
      const at = v.frame.contentWindow.location;
      if (!v.opening && at.origin === location.origin) v.route = at.pathname + at.search;
    } catch (e) { /* not reachable */ }
    return v.route;
  }

  // later: the page stays below the one that fades in (shell.css).
  function removeView(name, later = false) {
    const v = views[name];
    views[name] = null;
    if (!v) return;
    v.frame.inert = true;
    if (later) setTimeout(() => v.frame.remove(), 200); else v.frame.remove();
  }

  // The page that is shown gets the focus, so keys work in it at once.
  function focusPage(v = shown) {
    if (!v || v !== shown || asking || !$('notice').hidden) return;
    try { v.frame.contentWindow.focus(); } catch (e) { /* not reachable */ }
  }

  function showView(v) {
    if (v === views.play) removeView('other', true);
    shown = v;
    for (const x of [views.play, views.other]) {
      if (!x) continue;
      x.frame.inert = x !== v;
      if (x === v) x.frame.removeAttribute('aria-hidden');
      else x.frame.setAttribute('aria-hidden', 'true');
    }
    focusPage();
  }

  function switchTo(route) {
    const name = route.split('?')[0] === '/play' ? 'play' : 'other';
    let v = views[name];
    if (!v) {
      v = addView(name, route);
    } else if (routeOf(v) !== route) {
      if (name === 'other') givenUrl = null;
      hideWhileLoading(v.frame);
      v.frame.src = v.route = v.opening = route;
    }
    showView(v);
  }

  // The menu's entries: id, text, icon, page (none: Leave). While a game runs, the first entry says so.
  function menuItems() {
    const game = gm && gm.phase === 'running' && 'app.backToGame';
    return [
      ...(mode === 'lan'
        ? [['players', game || 'app.players', 'players', '/play'], ['dashboard', 'app.dashboard', 'dashboard', '/dash']]
        : [['table', game || 'app.table', 'table', '/play']]),
      ['settings', 'app.console', 'system', '/admin'],
      ['leave', 'app.toHome', 'leave'],
    ].map(([id, key, icon, route]) => ({ id, label: t(key), icon, route }));
  }

  // anchor: where the button of the page is, in px of this window.
  async function openMenu(anchor) {
    if (!shown || leaving) return;
    const items = menuItems();
    const now = items.find((x) => x.route === routeOf(shown));
    const id = await once(() => ui.menu({ items, current: now && now.id, cancel: t('dlg.cancel'), anchor }));
    const item = items.find((x) => x.id === id);
    if (!shown || !item) return;
    if (item.route) switchTo(item.route);
    else leaveGame();
  }

  // What the pages call (VL.shell() in public/common.js). from is the window of the page: a hidden page is still.
  window.FortyfallShell = {
    bars, // for the pages: themes.js
    cut: null, // the same; tellCut
    hosting: () => mode === 'lan', // other phones can join
    // The dashboard for other devices (/dash): the setting is kept here and the host app shows the new link.
    dashboard: {
      on: dashOn,
      set(on) {
        try { localStorage.setItem(DASH_KEY, on ? '1' : '0'); } catch (e) { /* storage blocked */ }
        app.refresh();
      },
    },
    openMenu,
    // The Cancel of the join form: back to the lobby while other phones can join, else to the start screen.
    leave: () => (mode === 'lan' ? showGame('/admin') : leaveGame()),
    // A click inside a page: see onPageClick.
    openLink(e, from) {
      const v = [views.play, views.other].find((x) => x && x.frame.contentWindow === from);
      if (v) onPageClick(e, v);
    },
    // From the end of a game to the start screen. It only asks when other phones would lose the game.
    home: () => leaveGame(mode === 'lan' && remotes.size > 0),
    // The red Stop of an own network server: asks, then back to the start screen (the phones lose the game).
    stopServer: async () => { if (await askDialog(t('app.stopServerQ'), t('app.stopServer'), true)) leaveGame(false); },
    ...(lan && { syncAwake }), // the setting has changed (keepawake.js)
    haptic(kind, from) {
      if (vibrate() && (!from || !shown || from === shown.frame.contentWindow)) ui.haptic(kind);
    },
    share: ({ url, title, rect }) => ui.share({ url, title, anchor: rect }),
  };

  // A link of the app's own pages inside a page (the console link of the table, the about page) goes
  // through the shell: the menu follows it and the back button knows the way back. A link to another site is
  // left alone, the system browser opens it.
  function onPageClick(e, v) {
    if (e.defaultPrevented) return;
    const a = e.target.closest ? e.target.closest('a[href]') : null;
    if (!a || a.hasAttribute('download')) return;
    const url = new URL(a.href, v.frame.contentWindow.location.href);
    if (url.origin !== v.frame.contentWindow.location.origin) return;
    e.preventDefault();
    switchTo(url.pathname + url.search);
  }

  function showGame(route) {
    setMessage('', null);
    $('start').hidden = true;
    $('game').hidden = false;
    $('notice').hidden = true;
    inGame(true, true);
    switchTo(route);
  }

  // from: the button that led away from here, when the player comes back from it.
  function showStart(from) {
    mode = null;
    inGame(false);
    $('game').hidden = true;
    $('start').hidden = false;
    markTab('tabPlay');
    renderStart();
    // The first button that can be used, so a keyboard or a screen reader starts where the eye does.
    (from || ($('continueBox').hidden ? $('quickGo') : $('continue'))).focus();
  }

  // Stopping again is harmless: a lan that stopped by itself is stopped here too.
  async function stopLan() {
    lanInfo = null;
    restart = null;
    lanTurn += 1;
    hideBack();
    for (const id of [...remotes]) dropRemote(id);
    if (!lan) return;
    // After a start that is still running, so that one is stopped too.
    await inTurn(async () => {
      await lan.stop().catch(() => {});
      syncAwake();
      for (const id of [...remotes]) dropRemote(id);
    });
  }

  // Saves the game, stops the other phones and shows the start screen. The game stays in memory and saved,
  // so Continue gets it back.
  async function leaveGame(ask = true) {
    if (leaving) return;
    const text = lanInfo ? t('app.leaveQ') + '\n' + t('app.leaveLan') : t('app.leaveQ');
    if (ask && !(await askDialog(text, t('app.leave'), false))) return;
    leaving = true;
    try { await app.flush(); } catch (e) { /* the next change saves again */ }
    leaving = false;
    stopLan(); // not awaited: a start that is still running may take a moment, the next one waits for it
    // The pages' connections end with their frames; the shell's own one stays for the start screen.
    for (const id of [...transports.keys()]) {
      if (id !== masterId) transports.get(id).close();
    }
    removeView('play');
    removeView('other');
    shown = null;
    $('notice').hidden = true;
    showStart();
  }

  // The other phones lost their connections: the game goes on for this phone, and the player decides.
  // settings: the permission is missing, so the settings are offered (when the native app can open them).
  function showNotice(text, { settings = false } = {}) {
    $('noticeText').textContent = text;
    $('noticeSettings').hidden = !(settings && native.openSettings);
    $('notice').hidden = false;
    $('noticeAgain').focus();
  }

  $('noticeAgain').onclick = async () => {
    $('notice').hidden = true;
    const problem = await startLan();
    if (problem === null) return;
    if (problem) {
      showNotice(problem, { settings: !!lanErr && lanErr.code === 'PERMISSION' });
      return;
    }
    renewAddress();
    focusPage();
  };
  $('noticeSettings').onclick = () => native.openSettings();
  $('noticeLeave').onclick = leaveGame;

  // The system's back button. True when the shell has used it; false on the start screen, where the
  // system closes the app.
  function onBack() {
    if (window.VL.closeLayer()) return true; // the shell's own menu or question
    if (asking || leaving) return true;
    if (joining.back() || closePrefs()) return true;
    if (!mode) return false;
    // What is open above the page is closed first (the about page has no layers and no VL).
    const page = shown.frame.contentWindow;
    if (page && page.VL && page.VL.closeLayer()) return true;
    if (shown !== views.play && views.play) showView(views.play);
    else if (routeOf(shown) !== '/play') switchTo('/play');
    else leaveGame();
    return true;
  }
  if (native.onBack) native.onBack(onBack);
  if (native.onCutout) native.onCutout((c) => { camera = c; tellCut(); });
  inGame(false); // this page may have been loaded again in the middle of a game

  // Changed by the start screen only; the game screen keeps its page.
  $('device').onclick = () => chooseNew('device');
  $('lan').onclick = () => chooseNew('lan');
  $('continue').onclick = continueGame;
  $('join').onclick = joining.show;
  $('joinAgain').onclick = joining.openLast;
  $('startSettings').onclick = () => native.openSettings();
  $('tabPlay').onclick = () => closePrefs(true);
  $('prefTabSystem').onclick = () => goTab('System');
  $('prefTabRules').onclick = () => goTab('Rules');
  $('prefTabHistory').onclick = () => goTab('History');
  // Arrow keys move the focus between the enabled tabs, as before.
  $('tabs').onkeydown = (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    const tabs = TAB_IDS.map((id) => $(id)).filter((b) => !b.disabled);
    const i = tabs.indexOf(document.activeElement);
    if (i < 0) return;
    tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length].focus();
  };
  $('prefLang').onchange = (e) => setPref({ language: e.target.value });
  $('prefTheme').onchange = (e) => setPref({ theme: e.target.value });
  $('prefPlayerThemes').onchange = (e) => setPref({ playerThemes: e.target.checked });
  $('prefAnim').onchange = (e) => setPref({ animations: e.target.checked });
  $('prefBar').onchange = (e) => {
    hideBar = e.target.checked;
    try { localStorage.setItem(BAR_KEY, hideBar ? 'hide' : 'show'); } catch (err) { /* storage blocked */ }
  };
  $('prefAwake').onchange = (e) => {
    try { localStorage.setItem(AWAKE_KEY, e.target.checked ? '1' : '0'); } catch (err) { /* storage blocked */ }
    syncAwake();
  };
  $('prefVibrate').onchange = (e) => {
    try { localStorage.setItem(VIBRATE_KEY, e.target.checked ? '1' : '0'); } catch (err) { /* storage blocked */ }
  };
  $('prefDash').onchange = (e) => setPref({ dash: e.target.checked });
  $('prefLifeLayout').onchange = (e) => setPref({ lifeLayout: e.target.value });
  $('prefReset').onclick = resetAll;
  $('quickMode').onchange = (e) => { quickMode = e.target.value; quickChosen = true; quickRules = rulesKey(); rulesEdited = false; renderQuick(); };
  $('quickGo').onclick = quickplay;
  // A window that gets larger or smaller changes how many can play here.
  window.addEventListener('resize', () => { if (!mode) renderQuick(); });

  // The game is saved when this phone is left, so nothing is lost when the app goes to the background.
  // Coming back from the system settings starts nothing by itself: only an interrupted lan starts again.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') syncAwake();
    if (document.visibilityState === 'hidden') app.flush().catch(() => {});
    else if (restart) restartLan();
  });
  window.addEventListener('pagehide', () => { app.flush().catch(() => {}); });

  joining.init({ native, ui, inGame, close: () => showStart($('join')), ports: PORTS });
  window.VL.infoButtons();
  boot();
})();
