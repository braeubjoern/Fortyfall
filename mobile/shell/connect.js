// Connecting to a server: the step where its address is typed or scanned (#connect). The server's page itself is
// shown by the native part (native.server, see native.js), on top of this page and out of its reach.
//   init({ native, ui, close, inGame, ports }): once, when the shell starts. ui is FortyfallUi (menu.js), close() shows the
//     start screen again, inGame(on, under) tells whether a server's page is shown.
//   The network is searched for servers only when the player taps the button for it (native.search).
//   show(): shows the step. openLast(): connects to the server used last, last() is its name (null: none known).
//   back(): one step back, for the system's back button. False when the step is not shown.
// Text from a field, a QR code or the search is only shown as text, and opened only when address.js accepts it.
window.FortyfallConnect = (function () {
  'use strict';

  const KEY = 'ff-servers'; // [{ url, name, at }], the newest first
  const MAX = 3;
  const $ = (id) => document.getElementById(id);
  const t = (key, params) => window.I18N.t(key, params);
  const read = (text) => window.FortyfallAddress.read(text);
  const nameOf = (url) => new URL(url).host;

  let native = {};
  let close = () => {};
  let inGame = () => {};
  let ports = []; // the ports a server or a hosting phone takes, from init()
  let view = null; // 'form', 'busy' or 'error' while the step is shown
  let target = null; // { url, scanned }: the server that is opened, shown or was tried last
  let turn = 0; // raised by everything that makes a pending answer pointless
  let ended = Promise.resolve(); // the calls to the native part run one after the other: it opens one server at a time
  let scanning = false;
  let search = null; // the running search
  let found = []; // [{ url, name, phone }]: what the last search has found

  // ---------- the last servers

  function servers() {
    try {
      const list = JSON.parse(localStorage.getItem(KEY));
      return Array.isArray(list) ? list.filter((s) => s && typeof s.url === 'string' && read(s.url).url === s.url).slice(0, MAX) : [];
    } catch (e) {
      return [];
    }
  }

  function store(list) {
    try { localStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX))); } catch (e) { /* storage blocked */ }
  }

  // The name to show for a server of the list: the one it gave itself, else its address.
  const shownName = (s) => (typeof s.name === 'string' && s.name.slice(0, 60)) || nameOf(s.url);

  // Without the query: the code of a player's QR code must not be kept.
  function remember(url, name) {
    const page = new URL(url).origin + '/play';
    store([{ url: page, name: name || nameOf(page), at: Date.now() }, ...servers().filter((s) => s.url !== page)]);
  }

  // One server of a list, as a button with two lines.
  function serverButton(url, name, text, known) {
    const open = document.createElement('button');
    open.type = 'button';
    open.className = 'btn recent-open';
    const title = document.createElement('span');
    title.className = 'way-title';
    title.textContent = name;
    const line = document.createElement('span');
    line.className = 'way-line';
    line.textContent = text;
    open.append(title, line);
    open.onclick = () => connect({ url, name: known });
    return open;
  }

  function renderRecent() {
    const list = servers();
    $('recent').hidden = !list.length;
    $('recentList').replaceChildren(...list.map((s) => {
      const name = shownName(s);
      const row = document.createElement('li');
      const at = new Date(s.at);
      const open = serverButton(s.url, name, isNaN(at) ? '' : t('app.lastUsed', { date: at.toLocaleDateString(window.I18N.locale, { dateStyle: 'medium' }) }), name);
      const forget = document.createElement('button');
      forget.type = 'button';
      forget.className = 'btn recent-forget';
      forget.setAttribute('aria-label', t('app.forget', { name }));
      forget.textContent = '✕';
      forget.onclick = () => {
        store(servers().filter((x) => x.url !== s.url));
        renderRecent();
        ($('recentList').querySelector('.recent-forget') || $('connTitle')).focus();
      };
      row.append(open, forget);
      return row;
    }));
  }

  // ---------- the search in the own network

  function renderFind({ status = '', error = '', settings = false } = {}) {
    $('find').hidden = !native.search;
    $('findText').dataset.i18n = search ? 'app.findStop' : 'app.find';
    $('findText').textContent = t($('findText').dataset.i18n);
    $('findStatus').hidden = !status;
    $('findStatus').textContent = status;
    $('findError').hidden = !error;
    $('findErrorText').textContent = error;
    $('findSettings').hidden = !(settings && native.openSettings);
    $('foundList').hidden = !found.length;
  }

  function onFound({ url, name, phone } = {}) {
    const page = typeof url === 'string' && read(url).url;
    if (!search || !page || found.some((s) => s.url === page)) return;
    found.push({ url: page });
    const host = nameOf(page);
    const title = phone ? t('app.findPhone') : String(name || '').slice(0, 60) || host;
    const row = document.createElement('li');
    row.append(serverButton(page, title, title === host ? '' : host, phone ? '' : title));
    $('foundList').append(row);
    renderFind({ status: t('app.finding') });
  }

  function stopFind() {
    if (!search) return;
    search = null;
    Promise.resolve(native.search.stop()).catch(() => {});
  }

  async function find() {
    if (search) {
      stopFind();
      renderFind({ status: found.length ? t('app.findDone') : '' });
      return;
    }
    const mine = search = {};
    found = [];
    $('foundList').replaceChildren();
    formErrors();
    renderFind({ status: t('app.finding') });
    let code = '';
    try {
      await native.search.start({ ports });
    } catch (e) {
      code = (e && e.code) || 'UNKNOWN';
    }
    if (mine !== search) return;
    search = null;
    if (found.length) return renderFind({ status: t('app.findDone') });
    if (code === 'PERMISSION') return renderFind({ error: t('app.errPermission'), settings: true });
    if (code === 'NETWORK') return renderFind({ error: t('app.findNoNet') });
    if (code) return renderFind({ error: t('app.findFailed') });
    // iOS does not always say that the local network is refused: then nothing answers.
    const ios = native.platform === 'ios';
    renderFind({ error: t('app.findNone') + (ios ? ' ' + t('app.errReachIos') : ''), settings: ios });
  }

  // ---------- the views

  function showView(name) {
    stopFind();
    view = name;
    $('start').hidden = true;
    $('connect').hidden = false;
    $('connForm').hidden = name !== 'form';
    $('connBusy').hidden = name !== 'busy';
    $('connError').hidden = name !== 'error';
    if (name === 'form') {
      $('scan').hidden = !native.scan;
      found = [];
      $('foundList').replaceChildren();
      renderFind();
      renderRecent();
    }
    window.I18N.apply($('connect'));
    $('connect').scrollTop = 0;
    (name === 'busy' ? $('connCancel') : $('connTitle')).focus();
  }

  // The two errors of the form: beside the scan button and at the field.
  function formErrors({ scan = '', addr = '', settings = false } = {}) {
    $('scanError').hidden = !scan;
    $('scanErrorText').textContent = scan;
    $('scanSettings').hidden = !(settings && native.openSettings);
    $('addrError').hidden = !addr;
    $('addrError').textContent = addr;
    $('addr').setAttribute('aria-invalid', String(!!addr));
  }

  function showForm(errors) {
    formErrors(errors);
    showView('form');
  }

  function showError(text, settings = false) {
    $('connErrorText').textContent = text;
    $('connSettings').hidden = !(settings && native.openSettings);
    showView('error');
  }

  function leave() {
    turn += 1;
    stopFind();
    view = null;
    $('connect').hidden = true;
    close();
  }

  // ---------- opening a server

  // An address of the own network: the one that may also be opened without https.
  const isLocal = (url) => !read('http://' + nameOf(url)).error;

  function showFailure(code) {
    const name = nameOf(target.url);
    if (code === 'ADDRESS') return showForm(target.scanned ? { scan: t('app.errQr') } : { addr: t('app.addrInvalid') });
    if (code === 'PERMISSION') return showError(t('app.errPermission'), true);
    if (code === 'CERT') return showError(t('app.errCert', { name }));
    if (code === 'NOT_FORTYFALL') return showError(t('app.errOther', { name }));
    if (code !== 'UNREACHABLE') return showError(t('app.errConnect', { name }));
    // iOS does not say that the local network is refused: the server just does not answer.
    const ios = native.platform === 'ios' && isLocal(target.url);
    return showError(t('app.errReach', { name }) + (ios ? '\n' + t('app.errReachIos') : ''), ios);
  }

  // What the native part needs for its own menu on the server's page.
  const labels = () => ({
    seat: t('app.mySeat'),
    dashboard: t('app.dashboard'),
    settings: t('app.console'),
    leave: t('app.toHome'),
    cancel: t('dlg.cancel'),
    leaveQ: t('app.leaveServerQ'),
    leaveYes: t('app.leave'),
    leaveNo: t('dlg.cancel'),
    menu: t('app.menu'),
  });

  const closeServer = () => Promise.resolve(native.server.close()).catch(() => {});

  // Resolves to '' when the server is shown, else to the code of what went wrong.
  async function openServer(url) {
    const open = () => native.server.open({ url, labels: labels() });
    try {
      try {
        await open();
      } catch (e) {
        // A page is left over, from before this page was loaded again: it makes room.
        if (!e || e.code !== 'BUSY') throw e;
        await closeServer();
        await open();
      }
      return '';
    } catch (e) {
      return (e && e.code) || 'UNKNOWN';
    }
  }

  async function connect(to) {
    if (!native.server) return;
    const mine = ++turn;
    target = to;
    $('connBusyText').textContent = t('app.connecting', { name: to.name || nameOf(to.url) });
    formErrors();
    showView('busy');
    const before = ended;
    let done;
    ended = new Promise((resolve) => { done = resolve; });
    try {
      await before; // the one that was cancelled
      if (mine !== turn) return;
      const code = await openServer(to.url);
      if (mine !== turn) {
        if (!code) await closeServer(); // cancelled, but the page came first
        return;
      }
      if (code === 'CANCELLED') {
        showForm();
      } else if (code) {
        showFailure(code);
      } else {
        // The start screen lies under the server's page, ready for the moment it closes.
        remember(to.url, to.name);
        $('addr').value = '';
        leave();
        inGame(true, true);
      }
    } finally {
      done();
    }
  }

  function cancel() {
    turn += 1;
    closeServer();
    showForm();
  }

  // The server's page is gone: left by the player, or ended by the system.
  function onClosed({ reason } = {}) {
    inGame(false);
    if (reason !== 'crashed') return;
    const last = servers()[0];
    target = target || (last && { url: last.url });
    if (target) showError(t('app.errClosed', { name: nameOf(target.url) }));
  }

  // ---------- the form

  function submit(e) {
    e.preventDefault();
    const { url, error } = read($('addr').value);
    if (url) {
      connect({ url });
      return;
    }
    formErrors({ addr: t(error) });
    $('addr').focus();
    showField();
  }

  async function scan() {
    if (scanning || !native.scan) return;
    scanning = true;
    formErrors();
    const mine = turn;
    let r;
    try {
      const color = getComputedStyle(document.documentElement).getPropertyValue('--color-accent-400').trim();
      r = await native.scan({ help: t('app.scanHelp'), cancel: t('app.scanCancel'), color });
    } catch (e) {
      r = { error: e && e.code };
    }
    scanning = false;
    if (mine !== turn || view !== 'form' || !r || r.cancelled) return;
    if (r.error || typeof r.text !== 'string') {
      formErrors(r.error === 'CAMERA' ? { scan: t('app.errCamera'), settings: true } : { scan: t('app.errScan') });
      return;
    }
    const { url, error } = read(r.text);
    window.FortyfallShell.haptic('press');
    if (url) connect({ url, scanned: true });
    else formErrors({ scan: t(error === 'app.addrHttps' ? error : 'app.errQr') });
  }

  // Field, error and button together, above the keyboard.
  const showField = () => $('addrForm').scrollIntoView({ block: 'nearest' });

  // iOS lays the keyboard over the page and tells only the visual viewport: the step takes the room that is left.
  function fitKeyboard() {
    const vv = window.visualViewport;
    const el = $('connect');
    const covered = vv && vv.scale === 1 && innerHeight - vv.height > 1;
    el.style.top = covered ? vv.offsetTop + 'px' : '';
    el.style.height = covered ? vv.height + 'px' : '';
    if (document.activeElement === $('addr')) showField();
  }

  // ----------

  function show() {
    if (!native.server) return;
    turn += 1;
    showForm();
  }

  function openLast() {
    const last = servers()[0];
    if (last) connect({ url: last.url, name: shownName(last) });
    else show();
  }

  function back() {
    if (!view) return false;
    if (view === 'busy') cancel();
    else if (view === 'error') showForm();
    else leave();
    return true;
  }

  return {
    init(o) {
      native = o.native;
      close = o.close;
      inGame = o.inGame;
      ports = o.ports;
      $('connBack').onclick = back;
      $('scan').onclick = scan;
      $('find').onclick = find;
      $('addrForm').onsubmit = submit;
      $('connCancel').onclick = cancel;
      $('connAgain').onclick = () => connect(target);
      $('connOther').onclick = () => showForm();
      $('connLeave').onclick = leave;
      for (const id of ['connSettings', 'scanSettings', 'findSettings']) $(id).onclick = () => native.openSettings();
      if (window.visualViewport) for (const e of ['resize', 'scroll']) window.visualViewport.addEventListener(e, fitKeyboard);
      window.addEventListener('resize', fitKeyboard);
      if (native.server) native.server.addListener('closed', onClosed);
      if (native.search) native.search.addListener('found', onFound);
    },
    show,
    openLast,
    last: () => { const s = servers()[0]; return (native.server && s) ? shownName(s) : null; },
    back,
  };
})();
