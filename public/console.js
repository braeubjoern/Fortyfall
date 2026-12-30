// Game master console (/admin): the frame. PIN login, status line, notes, open attacks, tabs and what all tabs share.
// The tabs themselves are in console-game.js, console-players.js, console-seats.js,
// console-history.js and console-settings.js.
// Actions are 'admin:*' messages, answered only after the PIN login. display.js calls init() once with the page (its
// socket, mode and the current state) and render() after every state update.
//
// A tab is VLConsoleTabs.<name> = (ctx) => ({ render(state), show?(), focus?(id) }), made once.
//   ctx = { $, t, word, socket, send, avatar, openTab(name, opts), get state(), get clockOffset() }
//     showClaim(id, profile?)        the code for a new device, of a player or a profile (made by console-players.js)
//     word(key, params)              like t(), without a sign such as ⚔ at its start or end: the console has icons
//     send(event, data, question?)   asks first if there is a question, shows an error in the note line, and resolves
//                                    to the server's answer (undefined after "no" or without a connection)
//     openTab(name, { focus: id })   opens a tab, id goes to its focus()
//   render  only for the open tab: on every state and when it opens. Uses VLMorph and VLSet (morph.js), never innerHTML
//   show    after the tab was opened and drawn
//   focus   shows one thing in the tab (Players: a player's id) and puts the focus there, true if it did
// Buttons every tab may use, handled here:
//   data-life="<player>|<step>", data-setlife="<player>" (number field), data-turn="<action>" (data-confirm = question)
window.VLConsole = {
  init(page) {
    const { $, t, MODE, socket, avatar } = page;
    const TABS = ['game', 'players', 'seats', 'rules', 'history', 'system'];
    const NOTE_MS = 8000; // how long an error stays
    const QUIET_MS = 600; // the attacks change their height only this long after a tap,
    const QUIET_MAX_MS = 3000; // but wait no longer than this
    let isAdmin = false;
    let headPhase = null; // the phase the address block was opened or closed for

    const show = (el, on) => el.classList.toggle('hidden', !on);
    const word = (key, params) => t(key, params).replace(/^[\p{So}\uFE0F\s]+|[\p{So}\uFE0F\s]+$/gu, '');
    const setText = (el, text) => { if (el.textContent !== text) el.textContent = text; };

    // ---------------------------------------------------------------- explanations
    // A click or tap on an (i) opens its text below its row; several can stay open. The same (i) closes it,
    // Escape closes the last one opened. data-info = the text keys, one paragraph each.
    const infoOpen = []; // the open (i) buttons, oldest first
    let infoSeq = 0;
    let infoLang = I18N.lang;
    function infoPanel(btn) {
      if (!btn.infoPanel) {
        const panel = document.createElement('div');
        panel.id = `info-${++infoSeq}`;
        panel.className = 'info-panel hidden';
        const row = btn.closest('.con-switch, .con-field, h1, h2, h3, h4, p');
        (row || btn).after(panel); // a bare (i) keeps its panel inside its own box
        btn.setAttribute('aria-controls', panel.id);
        btn.infoPanel = panel;
      }
      return btn.infoPanel;
    }
    function setInfo(btn, on) {
      const panel = infoPanel(btn);
      const i = infoOpen.indexOf(btn);
      if (on && i < 0) infoOpen.push(btn);
      if (!on && i >= 0) infoOpen.splice(i, 1);
      if (on) panel.innerHTML = btn.dataset.info.split(' ').map((k) => `<p>${t(k)}</p>`).join('');
      panel.classList.toggle('hidden', !on);
      btn.setAttribute('aria-expanded', String(on));
    }
    document.addEventListener('click', (e) => {
      const btn = e.target.closest('.info-btn');
      if (btn) setInfo(btn, !infoOpen.includes(btn));
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && infoOpen.length) setInfo(infoOpen[infoOpen.length - 1], false);
    });

    // ---------------------------------------------------------------- login
    socket.on('connect', () => {
      const pin = MODE === 'admin' && sessionStorage.getItem('vl-pin');
      if (pin) socket.emit('admin:auth', { pin }, (r) => { isAdmin = r.ok; render(); });
      render();
    });
    socket.on('disconnect', () => render());
    // One tab alone, without bars: the app's start screen shows it in a frame (/admin?only=rules, ?only=history).
    const only = VL.shell() ? new URLSearchParams(location.search).get('only') : null;
    const ONLY = ['rules', 'history'].includes(only) ? only : null;
    document.body.classList.toggle('only-tab', !!ONLY);
    if (MODE === 'admin') $('adminModal').classList.remove('hidden');

    function logout() {
      isAdmin = false;
      sessionStorage.removeItem('vl-pin');
      for (const d of document.querySelectorAll('dialog[open]')) d.close(); // they belong to the console behind the login
      render();
    }

    // First start: set the admin PIN (only accepted from the server machine itself).
    const IS_LOCAL = /^(localhost|127\.\d+\.\d+\.\d+|\[::1\])$/.test(location.hostname);
    $('setupForm').onsubmit = (e) => {
      e.preventDefault();
      const pin = $('setupPin').value;
      if (pin.length < 4) { $('setupError').textContent = t('setup.tooShort'); return; }
      if (pin !== $('setupPin2').value) { $('setupError').textContent = t('setup.mismatch'); return; }
      socket.emit('admin:setupPin', { pin }, (r) => {
        if (!r || !r.ok) { $('setupError').textContent = I18N.err(r) || t('setup.failed'); return; }
        sessionStorage.setItem('vl-pin', pin);
        $('setupError').textContent = '';
        $('setupPin').value = $('setupPin2').value = '';
        isAdmin = true;
        render();
      });
    };

    socket.on('admin:revoked', () => {
      $('pinError').textContent = t('pinChange.revoked');
      logout();
    });

    $('pinInput').addEventListener('input', () => $('pinInput').removeAttribute('aria-invalid'));
    $('pinForm').onsubmit = (e) => {
      e.preventDefault();
      const pin = $('pinInput').value;
      socket.emit('admin:auth', { pin }, (r) => {
        isAdmin = r.ok;
        if (r.ok) { sessionStorage.setItem('vl-pin', pin); $('pinError').textContent = ''; $('pinInput').value = ''; }
        else {
          $('pinError').textContent = r.error ? I18N.err(r) : t('pin.wrong');
          // A wrong PIN: the field is marked and selected again, ready for the next try.
          $('pinInput').setAttribute('aria-invalid', 'true');
          $('pinInput').focus();
          $('pinInput').select();
        }
        render();
      });
    };

    document.querySelectorAll('[data-logout]').forEach((b) => {
      b.onclick = () => { socket.emit('admin:auth', { pin: '' }); logout(); };
    });

    // ---------------------------------------------------------------- actions and their errors
    let noteTimer;
    function note(text) {
      clearTimeout(noteTimer);
      $('adminError').textContent = text;
      if (text) noteTimer = setTimeout(() => note(''), NOTE_MS);
    }
    $('conNoteClose').onclick = () => { note(''); panel(tab).focus({ preventScroll: true }); };

    // Nothing is sent without a connection: Socket.IO would keep it and send it before the login after the reconnect.
    function offline() {
      if (socket.connected) return false;
      note(t('status.disconnected'));
      render(); // a changed field goes back to what the server knows
      return true;
    }

    // confirm: optional question; shown in an in-page dialog (window.confirm is unreliable in web views)
    async function send(event, data, confirm) {
      if (confirm) {
        const c = typeof confirm === 'string' ? { text: confirm } : confirm;
        if (!(await vlConfirm(c.text, { ok: c.ok || t('dlg.yes'), danger: c.danger }))) return undefined;
      }
      if (offline()) return undefined;
      return new Promise((resolve) => {
        socket.emit(event, data, (r) => {
          note(I18N.err(r));
          if (r && r.error === 'err.noAdmin') logout();
          resolve(r);
        });
      });
    }

    // Buttons that more than one tab has.
    const panels = document.querySelector('.con-panels');
    panels.addEventListener('click', (e) => {
      const b = e.target.closest('[data-life], [data-turn]');
      if (!b) return;
      if (b.dataset.life) {
        const [id, d] = b.dataset.life.split('|');
        send('admin:life', { id, delta: Number(d) });
      } else send('admin:turn', { action: b.dataset.turn }, b.dataset.confirm ? { text: b.dataset.confirm, danger: false } : null);
    });
    // A life typed by hand counts 700 ms after the last key press, and at Enter or when the field is left (change).
    // The same value is sent once per typing. Nothing is sent for an empty or not whole value (a lone minus sign).
    const LIFE_TYPING_MS = 700;
    const lifeSent = new Map(); // player -> the value sent during the current typing
    const lifeTimers = new Map();
    const sendLife = (field) => {
      const id = field.dataset.setlife;
      const v = field.value.trim();
      if (!/^-?\d+$/.test(v) || lifeSent.get(id) === v) return;
      lifeSent.set(id, v);
      send('admin:life', { id, value: v });
    };
    panels.addEventListener('input', (e) => {
      if (!e.target.matches('[data-setlife]')) return;
      const id = e.target.dataset.setlife;
      clearTimeout(lifeTimers.get(id));
      lifeTimers.set(id, setTimeout(() => sendLife(e.target), LIFE_TYPING_MS));
    });
    panels.addEventListener('change', (e) => {
      if (!e.target.matches('[data-setlife]')) return;
      clearTimeout(lifeTimers.get(e.target.dataset.setlife));
      sendLife(e.target);
    });
    // Leaving the field: the next typing starts afresh and the field shows the newest state.
    panels.addEventListener('focusout', (e) => {
      if (!e.target.matches('[data-setlife]')) return;
      clearTimeout(lifeTimers.get(e.target.dataset.setlife));
      lifeSent.delete(e.target.dataset.setlife);
    });

    // ---------------------------------------------------------------- tabs
    const tabButton = (name) => $('tab-' + name);
    const panel = (name) => $(tabButton(name).getAttribute('aria-controls'));
    const scrolled = {}; // tab -> how far it was scrolled
    let tab = 'game';
    const PEOPLE = ['players', 'seats']; // the two pages of Players
    const noPeople = () => !!page.state && !page.state.players.length && !(page.state.waiting && page.state.waiting.length);
    try { const last = sessionStorage.getItem('vl-tab'); if (TABS.includes(last)) tab = last; } catch { /* storage blocked */ }
    if (ONLY) tab = ONLY;

    function markTab() {
      for (const name of TABS) {
        const on = name === tab;
        tabButton(name).setAttribute('aria-selected', on);
        tabButton(name).tabIndex = on ? 0 : -1;
        panel(name).hidden = !on;
      }
      const people = PEOPLE.includes(tab);
      $('conTabs').classList.toggle('people-open', people);
      $('tab-people').setAttribute('aria-expanded', String(people));
      $('tab-people').tabIndex = -1;
    }

    function openTab(name, opts = {}) {
      if (ONLY) name = ONLY;
      if (PEOPLE.includes(name) && noPeople()) name = 'game';
      const from = panel(tab);
      const changed = name !== tab;
      const hadFocus = from.contains(document.activeElement);
      if (changed) {
        scrolled[tab] = from.scrollTop;
        tab = name;
        try { sessionStorage.setItem('vl-tab', tab); } catch { /* storage blocked */ }
        markTab();
      }
      if (!page.state || !isAdmin) return;
      modules[tab].render(page.state);
      if (changed) panel(tab).scrollTop = scrolled[tab] || 0;
      if (modules[tab].show) modules[tab].show();
      const done = opts.focus !== undefined && modules[tab].focus && modules[tab].focus(opts.focus);
      // The button that was pressed may be in the panel that is hidden now.
      if (!done && changed && (hadFocus || opts.focus !== undefined)) panel(tab).focus({ preventScroll: true });
      VL.tickTimers(page.state, page.clockOffset);
    }

    // Tabs at the side: short screens in landscape and wide screens (styles/console/frame.css).
    const rail = matchMedia('(orientation: landscape) and (max-height: 499px), (min-width: 1024px) and (min-height: 500px)');
    const orient = () => $('conTabs').setAttribute('aria-orientation', rail.matches ? 'vertical' : 'horizontal');
    rail.addEventListener('change', orient);
    orient();

    $('conTabs').addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.id === 'tab-people') { if (!PEOPLE.includes(tab)) openTab('players'); } else openTab(b.id.slice(4));
    });
    // Arrow keys move the focus, Enter or Space opens: opening on focus would redraw the panel at every step.
    $('conTabs').addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.altKey || e.metaKey) return;
      const all = [...$('conTabs').querySelectorAll('button')].filter((b) => !b.disabled && b.getClientRects().length);
      const at = all.indexOf(document.activeElement);
      if (at < 0) return;
      let to = null;
      if (e.key === 'Home') to = 0;
      else if (e.key === 'End') to = all.length - 1;
      else if (e.key === 'ArrowDown' || (e.key === 'ArrowRight' && !rail.matches)) to = (at + 1) % all.length;
      else if (e.key === 'ArrowUp' || (e.key === 'ArrowLeft' && !rail.matches)) to = (at + all.length - 1) % all.length;
      else if (e.key === 'ArrowRight') { // from the rail into the panel
        const first = [...panel(tab).querySelectorAll('a[href], button, input, select, summary')].find((el) => !el.disabled && el.getClientRects().length);
        (first || panel(tab)).focus();
      } else return;
      e.preventDefault();
      if (to === null) return;
      $('conTabs').querySelectorAll('button').forEach((b) => { b.tabIndex = b === all[to] ? 0 : -1; });
      all[to].focus();
    });
    // The Tab key comes back to the open tab.
    $('conTabs').addEventListener('focusout', (e) => { if (!$('conTabs').contains(e.relatedTarget)) markTab(); });

    // Not while someone types or answers a question: that would take the field away.
    let lastPhase = null;
    function followPhase(phase) {
      const changed = lastPhase !== null && phase !== lastPhase;
      lastPhase = phase;
      if (!changed || document.querySelector('dialog[open]')) return;
      const a = document.activeElement;
      if (a && a.matches('input[type=text], input[type=number], input[type=password], textarea') && $('adminView').contains(a)) return;
      openTab('game');
      panel(tab).scrollTop = 0;
    }

    // ---------------------------------------------------------------- status line
    const nobodyJoins = (s) => s.app && document.body.classList.contains('no-join');
    function statusHtml(s) {
      if (s.restore) return t('con.restore');
      if (s.phase !== 'running') return t('con.lobby', { n: s.players.length, max: s.maxPlayers });
      const win = VL.winner(s);
      if (win) return t('con.won', { name: VL.esc(VL.sideName(win)) });
      if (s.turn && s.turn.status === 'seating') return t('turn.seating');
      const asked = VL.confirmPlayer(s);
      if (asked) return t('turn.confirm', { name: VL.esc(asked.name), i: s.turn.confirmed + 1, n: s.turn.order.length });
      const active = VL.activePlayer(s);
      if (active) return t('con.turn', { n: s.turn.number, name: VL.esc(active.name) });
      return t('con.running', { n: s.players.length });
    }
    function renderStatus(s) {
      const lost = !socket.connected;
      VLMorph($('conText'), lost ? t('status.disconnected') : statusHtml(s));
      $('conText').classList.toggle('con-lost', lost);
      setText($('conLive'), $('conText').textContent);
      setText($('conFormat'), VL.formatLabel(s));
      // On one device all seats count as gone while another page is shown: no warning.
      const off = lost || nobodyJoins(s) ? 0 : s.players.filter((p) => !p.connected).length;
      show($('conOffline'), off);
      setText($('conOffline').querySelector('span'), t('con.offline', { n: off }));
      const shell = VL.shell();
      show($('stopServer'), !!(s.app && s.phase !== 'running' && shell && shell.stopServer && shell.hosting()));
    }
    $('conOffline').onclick = () => openTab('players');
    $('stopServer').onclick = () => VL.shell().stopServer();

    function renderBadges(s) {
      const badge = (name, on) => { tabButton(name).querySelector('.con-badge').hidden = !on; };
      const players = s.settings.sharedLife && s.players.some((p) => !p.team);
      const seats = s.phase === 'running' && s.turn && s.turn.status === 'seating' && !VL.winner(s);
      badge('players', players);
      badge('seats', seats);
      badge('people', players || seats);
    }

    // ---------------------------------------------------------------- open attacks, on every tab
    // The game master can answer for an absent phone or take an attack back.
    const sent = new Set(); // ids of attacks that were answered here, until the server is done
    let allAttacks = false; // "+2 more" is open
    let attackLayout = ''; // what decides about the height of the strip
    let attacksDue = 0; // a change of the height waits since
    let attacksTimer;
    let lastTap = 0;
    document.addEventListener('pointerdown', () => { lastTap = Date.now(); }, true);

    function attackHtml(s, a) {
      const who = (id) => {
        const p = s.players.find((x) => x.id === id);
        return p ? `<span class="adm-atk-p" style="--c:${VL.hexOf(s, p)}">${avatar(p, 'ap-av')}<b>${VL.esc(p.name)}</b></span>` : '';
      };
      const d = s.players.find((x) => x.id === a.to);
      const btn = (act, label) => `<button type="button" class="btn" data-atk-gm="${act}" data-id="${VL.esc(a.id)}"${sent.has(a.id) ? ' disabled' : ''}>${VL.esc(label)}</button>`;
      return `<div class="adm-atk-row" data-key="${VL.esc(a.id)}">
        <div class="adm-atk-who">${who(a.from)}<span class="adm-atk-to" role="img" aria-label="${VL.esc(t('atk.attacks'))}">${VL.icon('attack')}</span>${who(a.to)}
          <span class="adm-atk-dmg"><b>${a.dmg}</b> <span class="adm-atk-words">${VL.esc(t('atk.dmg'))}${a.cmd ? `, ${VL.esc(t(a.slot === 2 ? 'atk.ofCmd2' : 'atk.ofCmd', { n: a.cmd }))}` : ''}</span></span></div>
        <p class="adm-atk-res">${VL.attackResult(s, a).map((x) => `<span>${VL.esc(x)}</span>`).join(' ')}
          ${a.cancel ? `<span class="adm-atk-ask">${VL.esc(t('atk.asksCancel', { name: d ? d.name : '?' }))}</span>` : ''}</p>
        <div class="adm-atk-btns">${btn('withdraw', t('atk.withdraw'))}${btn('confirm', t('atk.apply'))}</div>
      </div>`;
    }

    function renderAttacks(now = false) {
      clearTimeout(attacksTimer);
      const s = page.state;
      const open = !isAdmin || s.restore || s.phase !== 'running' ? [] : s.attacks || [];
      if (open.length < 2) allAttacks = false;
      const shown = allAttacks ? open : open.slice(0, 1);
      // Text goes in at once. What moves the page below the strip waits while a finger may be on its way.
      // The length of a result counts: it may need a second line.
      const layout = JSON.stringify([shown.map((a) => [a.id, a.cancel, VL.attackResult(s, a).map((x) => x.length)]), open.length > 1]);
      if (layout !== attackLayout && !now) {
        const at = Date.now();
        attacksDue = attacksDue || at;
        const wait = Math.min(lastTap + QUIET_MS, attacksDue + QUIET_MAX_MS) - at;
        if (wait > 0) { attacksTimer = setTimeout(renderAttacks, wait); return; }
      }
      attacksDue = 0;
      attackLayout = layout;
      const list = $('admAttackList');
      // A pressed button is switched off until the answer, and loses the focus by that.
      const hadFocus = list.contains(document.activeElement) || (sent.size && document.activeElement === document.body);
      for (const id of sent) if (!open.some((a) => a.id === id)) sent.delete(id);
      show($('admAttacks'), open.length);
      setText($('admAttacksTitle'), open.length ? t('adm.attacks', { n: open.length }) : '');
      VLMorph(list, shown.map((a) => attackHtml(s, a)).join('') + (open.length > 1
        ? `<button type="button" class="btn adm-atk-more" data-key="more" data-atk-more aria-expanded="${allAttacks}" aria-label="${VL.esc(t('con.moreAttacks', { n: open.length - 1 }))}">${t('con.more', { n: open.length - 1 })}${VL.icon('chevron')}</button>` : ''));
      if (hadFocus && document.activeElement === document.body) (list.querySelector('button:not(:disabled)') || panel(tab)).focus({ preventScroll: true });
    }
    // The answer to what was sent just before never comes.
    socket.on('disconnect', () => { if (sent.size) { sent.clear(); renderAttacks(); } });
    $('admAttackList').addEventListener('click', (e) => {
      if (e.target.closest('[data-atk-more]')) { allAttacks = !allAttacks; renderAttacks(true); return; }
      const b = e.target.closest('[data-atk-gm]');
      const id = b && b.dataset.id;
      // One answer per attack: a double click must not send twice.
      if (!id || sent.has(id) || offline()) return;
      sent.add(id);
      renderAttacks();
      socket.emit(b.dataset.atkGm === 'confirm' ? 'admin:attackConfirm' : 'admin:attackWithdraw', { id }, (r) => {
        if (r && r.ok) return;
        sent.delete(id);
        // Already answered or withdrawn elsewhere: nothing to report.
        if (!VL.attackGone(page.state, r, id)) note(I18N.err(r));
        if (r && r.error === 'err.noAdmin') logout();
        renderAttacks();
      });
    });

    // ---------------------------------------------------------------- blocks that stand in two places
    // The update hint and the addresses: under the login, then in the tab Game.
    function renderInfo(s) {
      const place = (el, host) => { if (el.parentNode !== host) host.append(el); };
      place($('updateHint'), $(isAdmin ? 'gameUpdate' : 'pinUpdate'));
      place($('consoleHead'), $(isAdmin ? 'gameConnect' : 'pinConnect'));

      // A newer version. Not during a game: the update would interrupt it.
      const u = s.update;
      show($('updateHint'), u && (s.phase !== 'running' || s.restore));
      if (u) {
        setText($('updateTitle'), t('upd.title', { version: u.version, current: s.shownVersion || s.version }));
        setText($('updateHow'), t(u.container ? 'upd.container' : 'upd.app'));
        $('updateLink').href = u.url;
      }

      const dash = s.displays ? word('ci.dashOk') + (s.displays > 1 ? ` (${s.displays}×)` : '') : VL.icon('warn') + word('ci.dashWarn');
      VLMorph($('dashStatus'), dash);
      $('dashStatus').className = 'dash-status ' + (s.displays ? 'ok' : 'warn');
      VLMorph($('headStatus'), s.app ? '' : dash); // the phone app has no dashboard to connect
      const starter = s.players.find((p) => p.id === s.startPlayerId);
      const win = VL.winner(s);
      setText($('gameStatus'), s.restore ? t('con.restore')
        : win ? t('status.wonBy', { name: VL.sideName(win) })
        : s.phase === 'running' ? t('status.running', { n: s.players.length, name: starter ? starter.name : '–' })
        : t('status.lobby', { n: s.players.length, max: s.maxPlayers, online: s.players.filter((p) => p.connected).length }));
      // Nobody can join during a game: the addresses fold into one line when it starts and open again in
      // the lobby. In between the game master opens and closes them as they like.
      const phase = s.restore ? 'lobby' : s.phase;
      if (phase !== headPhase) { headPhase = phase; $('consoleHead').open = phase !== 'running'; }
    }

    // After a restart nothing else can be done until the game master picks a session.
    function renderRestore(r) {
      show($('restoreBox'), r);
      $('adminView').classList.toggle('restore-pending', !!r);
      if (!r) return;
      const when = new Date(r.savedAt).toLocaleString(I18N.locale, { weekday: 'short', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });
      VLMorph($('restoreText'), t(r.players.length === 1 ? 'restore.text1' : 'restore.textN', {
        when: VL.esc(when),
        what: t(r.phase === 'running' ? 'restore.running' : 'restore.lobby'),
        n: r.players.length,
        names: r.players.map(VL.esc).join(', '),
      }));
    }
    $('restoreYes').onclick = () => send('admin:restore', { restore: true });
    $('restoreNo').onclick = () => send('admin:restore', { restore: false }, { text: t('restore.noQ'), ok: t('restore.noOk') });

    // ---------------------------------------------------------------- everything together
    const ctx = {
      $, t, word, socket, send, avatar, openTab,
      get state() { return page.state; },
      get clockOffset() { return page.clockOffset; },
    };
    const modules = Object.fromEntries(TABS.map((name) => [name, window.VLConsoleTabs[name](ctx)]));
    markTab();

    // In the phone app: there from the start, since the app looks for the button as soon as the page is loaded.
    if (MODE === 'admin') {
      VL.appMenu($('pinView'), { place: 'corner' });
      VL.appMenu($('conStatus'), { place: 'start' });
    }
    let pinShown = false;
    function render() {
      if (MODE !== 'admin') return;
      const s = page.state;
      if (infoLang !== I18N.lang) { // open explanations follow a new language
        infoLang = I18N.lang;
        infoOpen.forEach((b) => setInfo(b, true));
      }
      // The name of each (i) names its topic: "Explanation: Monarch" (the label beside it).
      document.querySelectorAll('.info-btn').forEach((b) => {
        infoPanel(b);
        const topic = b.dataset.topic ? t(b.dataset.topic) : b.previousElementSibling ? b.previousElementSibling.textContent.trim() : '';
        const name = topic ? `${t('info.open')}: ${topic}` : t('info.open');
        if (b.getAttribute('aria-label') !== name) b.setAttribute('aria-label', name);
      });
      const setup = !!(s && s.pinSetup) && !isAdmin;
      show($('pinView'), !isAdmin);
      show($('adminView'), isAdmin);
      show($('pinLogin'), !setup);
      // The PIN field gets the focus once, when the login appears; a redraw does not take it back.
      const login = !isAdmin && !setup;
      if (login && !pinShown) $('pinInput').focus();
      pinShown = login;
      show($('pinSetup'), setup && IS_LOCAL);
      show($('pinSetupRemote'), setup && !IS_LOCAL);
      setText($('pinConnection'), s && !socket.connected ? t('status.disconnected') : '');
      if (!s) return;
      // The phone app's console has no server: its server-only parts are hidden (styles/display.css).
      document.body.classList.toggle('in-app', !!s.app);
      renderInfo(s);
      renderAttacks();
      if (isAdmin) {
        renderStatus(s);
        renderRestore(s.restore);
        renderBadges(s);
        VLClockAsk.sync(s.restore ? null : s, { all: true, offset: () => page.clockOffset, answer: (goOn, cb) => socket.emit(goOn ? 'admin:clockGoOn' : 'admin:toLobby', {}, cb) });
        if (!s.restore) {
          followPhase(s.phase);
          // Without players there is nothing to see under Players.
          // A focus on a Players button would be lost when it gets disabled: move it to Game first.
          const onPeople = ['tab-people', ...PEOPLE.map((x) => 'tab-' + x)].includes(document.activeElement && document.activeElement.id);
          for (const id of ['tab-people', ...PEOPLE.map((x) => 'tab-' + x)]) $(id).disabled = noPeople();
          if (PEOPLE.includes(tab) && noPeople()) openTab('game');
          if (onPeople && noPeople()) $('tab-game').focus();
          modules.system.renderDash();
          modules[tab].render(s);
        }
        VL.tickTimers(s, page.clockOffset);
      }
    }

    return { render };
  },
};
