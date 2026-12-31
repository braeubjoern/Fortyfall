// Shared helpers of the pages: texts, markup and the phone app, together with the rules of public/rules.js.
const VL_AVATARS = typeof VLAvatars !== 'undefined' ? VLAvatars : require('./avatars.js');
const VL_RULES = typeof Rules !== 'undefined' ? Rules : require('./rules.js');

const VL_HTML = new WeakMap(); // element → the HTML of VL.setHtml
const VL_INFO_LANG = new WeakMap(); // info button → the language its text was last set in

const VL = {
  ...VL_RULES,
  colorHex(state, id) {
    const c = state.palette.find((x) => x.id === id);
    return c ? c.hex : '#666';
  },
  // The look of player p: the own one, else the one of the game. Colour and avatar of a player are drawn in it everywhere.
  lookOf(state, p) {
    return p.theme || state.settings.theme;
  },
  // The colour of player p in that look.
  hexOf(state, p) {
    return p.theme && typeof VLThemes !== 'undefined' ? VL.colorHex({ palette: VLThemes.palette(p.theme) }, p.color) : VL.colorHex(state, p.color);
  },
  // The attributes of a tile (cls = its classes) that shows player p in the own look, when the page has another one
  // (styles: scripts/look-css.mjs).
  lookAttrs(state, p, cls) {
    const own = p.theme && p.theme !== state.settings.theme;
    return own ? `class="${cls} look" data-theme="${p.theme}"` : `class="${cls}"`;
  },
  // Black or white text, whichever reads better on the given background.
  textOn(hex) {
    const n = parseInt(hex.slice(1), 16);
    const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
      v /= 255;
      return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    });
    const L = 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
    return L > 0.35 ? '#111' : '#fff';
  },
  esc(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  },
  // ---------- updates
  // Version of the files this browser last loaded (sent to the server for the action log).
  clientVersion() {
    try { return localStorage.getItem('vl-version') || ''; } catch { return ''; }
  },
  // Every state carries the version, the build and a hash of the page files of the server. A page whose files
  // come from another one (an update, or the browser cache) fetches its files again past the cache and
  // reloads – once per version.
  checkVersion(state) {
    VL.pageState = state; // for the app's menu on a server's page
    const version = state.filesVersion || state.shownVersion || state.version;
    if (typeof window === 'undefined' || !version) return false;
    if (!VL.pageVersion) {
      let known = null;
      try { known = localStorage.getItem('vl-version'); } catch {}
      VL.pageVersion = version;
      // First visit: the files were just loaded, so nothing to refresh.
      if (known === null || known === version) {
        try { localStorage.setItem('vl-version', version); } catch {}
        return false;
      }
    } else if (VL.pageVersion === version) return false;
    try {
      localStorage.setItem('vl-version', version);
      if (sessionStorage.getItem('vl-reloaded') === version) return false; // reloaded already: no loop
      sessionStorage.setItem('vl-reloaded', version);
    } catch {
      return false; // no storage: a reload could not tell that it already happened
    }
    const urls = [location.pathname, ...[...document.scripts].map((s) => s.src), ...[...document.querySelectorAll('link[rel="stylesheet"]')].map((l) => l.href)].filter(Boolean);
    Promise.all(urls.map((u) => fetch(u, { cache: 'reload' }).catch(() => {}))).then(() => {
      // A seat of a shared phone reloads the whole split screen.
      try { (window.top || window).location.reload(); } catch { location.reload(); }
    });
    return true;
  },
  sideName(side) {
    return side.team ? `Team ${side.team}` : side.players[0].name; // "Team" reads the same in English and German
  },
  fmtTime(ms) {
    const neg = ms < 0;
    const s = Math.ceil(Math.abs(ms) / 1000);
    return `${neg ? '+' : ''}${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  },
  // Writes html into el only if it is not what this function wrote there last: an unchanged part keeps its elements,
  // focus and running animations, and weak devices (TV box) have nothing to do.
  setHtml(el, html) {
    if (VL_HTML.get(el) === html) return false;
    VL_HTML.set(el, html);
    el.innerHTML = html;
    return true;
  },
  // The name of player id as HTML, '?' for one who left.
  nameHtml(state, id) {
    const p = state.players.find((x) => x.id === id);
    return VL.esc(p ? p.name : '?');
  },
  // No animations: the setting of the game is off or the system asks for less motion.
  noMotion(state) {
    return state.settings.animations === false || !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
  },
  // A click beside the box of a <dialog> hits the dialog itself. A press that began in the box does not count.
  onBackdrop(dlg, close) {
    let pressed = null;
    dlg.addEventListener('pointerdown', (e) => { pressed = e.target; });
    dlg.addEventListener('click', (e) => { if (e.target === dlg && pressed === dlg) close(); });
  },
  // Refresh every [data-turn-timer] element; call it a few times per second.
  tickTimers(state, clockOffset) {
    const left = state ? VL.turnLeft(state, Date.now() + clockOffset) : null;
    const paused = VL.inCombat(state);
    document.querySelectorAll('[data-turn-timer]').forEach((el) => {
      const text = left === null ? '' : (paused ? '⏸ ' : '') + VL.fmtTime(left) + (left < 0 ? ' ' + I18N.t('turn.timeUp') : '');
      if (el.textContent !== text) el.textContent = text;
      el.classList.toggle('paused', paused);
      el.classList.toggle('low', left !== null && left >= 0 && left <= 15000);
      el.classList.toggle('over', left !== null && left < 0);
    });
    const clock = state && VL.clockState(state, Date.now() + clockOffset);
    const texts = { last: 'clock.last', extra: 'clock.extra', over: 'clock.over', noTurns: 'clock.over' };
    document.querySelectorAll('[data-game-clock]').forEach((el) => {
      if (!clock) return;
      const run = clock.phase === 'run';
      const text = run ? VL.fmtTime(clock.left) : clock.phase === 'extra' ? I18N.t('clock.extra', { n: clock.extra }) : I18N.t(texts[clock.phase]);
      if (el.textContent !== text) el.textContent = text;
      el.classList.toggle('low', run && clock.left < 5 * 60000); // under five minutes
    });
    const stats = state && state.stats;
    document.querySelectorAll('[data-game-time]').forEach((el) => {
      const text = stats ? VL.fmtTime(Math.max(0, (stats.endedAt || Date.now() + clockOffset) - stats.startedAt)) : '';
      if (el.textContent !== text) el.textContent = text;
    });
  },
  // Display name of a format, colour or avatar in the current language (pages only, needs i18n.js).
  formatName(f) {
    const key = { custom: 'fmt.customName', brawl: 'fmt.brawl', brawlmulti: 'fmt.brawlmulti' }[f.id];
    return key ? I18N.t(key) : f.name;
  },
  // "5 games, 2 wins" of a profile (server/core/archive.js).
  scoreText(x) {
    return `${I18N.t('his.games', { n: x.games })}, ${I18N.t('his.wins', { n: x.wins })}`;
  },
  colorName(c) {
    return I18N.t('color.' + c.id);
  },
  avatarName(a) {
    return VL_AVATARS.name(a.id || a, I18N.lang);
  },
  // The SVG of an avatar, always in the style of its own set. Every page draws its avatars with this or with avatarSvg.
  avatarPic(id, hurt = false) {
    return VL_AVATARS.svg(id, { hurt });
  },
  // The player's avatar SVG, battered when hurt.
  avatarSvg(state, p) {
    return VL.avatarPic(p.avatar, VL.isHurt(p, state));
  },
  // ---------- the phone app around the page
  // The page runs in one of two ways in the app: in the frame of the app's shell (VL.shell()), or as the page of a
  // server in a view of its own (VL.inServerView). In a browser neither is the case.

  // The shell's interface { hosting(), openMenu(rect), haptic(kind, window), openLink(click, window), share({ url, title, rect }) }, or null outside the app.
  shell() {
    try {
      return (window.parent !== window && window.parent.FortyfallShell) || null;
    } catch {
      return null; // a frame of another site
    }
  },
  // true: the page of a server, shown by the app.
  inServerView: typeof navigator !== 'undefined' && /\bFortyfallApp\/1\b/.test(navigator.userAgent || ''),
  // Where el is on the screen, as { x, y, width, height } in CSS px of the app's window: what the shell expects as rect.
  shellRect(el) {
    const r = el.getBoundingClientRect();
    let dx = 0, dy = 0;
    try {
      const f = window.frameElement && window.frameElement.getBoundingClientRect();
      if (f) { dx = f.left; dy = f.top; }
    } catch { /* a frame of another site */ }
    return { x: r.left + dx, y: r.top + dy, width: r.width, height: r.height };
  },
  // Whether this page is really seen: its tab is visible, and in the app's shell its
  // frame is not inert below another page (the console above it). True outside a browser.
  pageShown() {
    if (typeof document === 'undefined') return true;
    if (document.visibilityState !== 'visible') return false;
    try {
      const f = window.frameElement;
      if (f && f.inert) return false;
    } catch { /* a frame of another site */ }
    return true;
  },
  // Tells the server (send(shown)) whether this player page is shown: now, on every
  // visibility change, and when the shell makes its frame inert or not. Returns a
  // function that sends the current value again (after a reconnect). A page that is
  // connected but not shown counts as away for a waiting console action (waiting.js).
  watchShown(send) {
    if (typeof document === 'undefined') return () => {};
    let last;
    const tell = (force = false) => {
      const shown = VL.pageShown();
      if (!force && shown === last) return;
      last = shown;
      send(shown);
    };
    tell();
    document.addEventListener('visibilitychange', tell);
    try {
      const f = window.frameElement;
      if (f && typeof MutationObserver !== 'undefined') new MutationObserver(tell).observe(f, { attributes: true, attributeFilter: ['inert'] });
    } catch { /* a frame of another site */ }
    return tell;
  },
  // Vibrates: ms is a number, or an array for a pattern. In the app the system's own haptics are used.
  // Elsewhere only after the first tap: browsers block (and log) vibration before any user gesture.
  buzz(ms = 12) {
    const shell = VL.shell();
    if (shell) return void shell.haptic(Array.isArray(ms) || ms >= 60 ? 'alert' : ms < 20 ? 'tap' : 'press', window);
    const ua = navigator.userActivation;
    if (navigator.vibrate && (!ua || ua.hasBeenActive)) navigator.vibrate(ms);
  },
  // Puts the menu button of the app into host and returns it; null outside the app. It opens the app's menu, and so
  // does a swipe up from the bottom edge of the page. A host that already has the button keeps it, so this can be
  // called on every render.
  // place: 'start' (first child), 'end' (last child, default) or 'corner' (at the top left of host, which must be
  // positioned). The word "Menu" stands beside the symbol; symbol: true leaves it out, where a game needs the room.
  appMenu(host, { place = 'end', symbol = false } = {}) {
    if (!VL.shell() && !VL.inServerView) return null;
    const there = [...host.children].find((el) => el.hasAttribute('data-app-menu'));
    if (there) return there;
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'app-menu';
    b.dataset.appMenu = place;
    b.dataset.i18nAria = 'app.menu'; // follows a change of the language
    b.setAttribute('aria-label', I18N.t('app.menu'));
    b.setAttribute('aria-haspopup', 'menu');
    b.innerHTML = VL.icon('menu') + (symbol ? '' : `<span data-i18n="app.menu">${VL.esc(I18N.t('app.menu'))}</span>`);
    b.onclick = () => VL.openAppMenu(b);
    if (place === 'start') host.prepend(b); else host.append(b);
    VL.listenForSwipe();
    return b;
  },
  // Opens the app's menu at button b. The focus is on b then, so it is back there after the menu.
  // On the shared table b can be the menu item of the circle (public/radial.js), gone when the circle
  // closes: then the focus goes to its visible centre button instead, and is back there after the menu.
  openAppMenu(b) {
    const centre = b.closest && b.closest('.table-bar') && b.closest('.table-bar').querySelector('.radial-centre');
    (centre && centre.getClientRects().length ? centre : b).focus({ preventScroll: true });
    const shell = VL.shell();
    const r = VL.shellRect(b);
    if (shell) shell.openMenu(r);
    // Before the first state only the app itself can show its menu: the page of a server has no other way
    // to the app than this address. The app catches it, the page stays.
    else if (!VL.pageState || !window.vlMenu) location.href = 'fortyfall-app://menu?' + [['x', r.x], ['y', r.y], ['w', r.width], ['h', r.height]].map(([k, v]) => `${k}=${Math.round(v)}`).join('&');
    else VL.serverMenu();
  },
  // The app's menu on the page of a server, in the look of the page. A phone that hosts has only the seat.
  async serverMenu() {
    const { t } = I18N;
    const s = VL.pageState;
    const pages = { seat: '/play', dashboard: '/dash', settings: '/admin' };
    const current = Object.keys(pages).find((id) => pages[id] === location.pathname);
    const id = await window.vlMenu({
      items: [
        { id: 'seat', label: t(s.phase === 'running' ? 'app.backToGame' : 'app.mySeat'), icon: 'players' },
        ...(s.app ? [] : [{ id: 'dashboard', label: t('app.dashboard'), icon: 'dashboard' }, { id: 'settings', label: t('app.console'), icon: 'system' }]),
        { id: 'leave', label: t('app.toHome'), icon: 'leave' },
      ],
      current,
      cancel: t('dlg.cancel'),
    });
    if (id === 'leave') VL.askLeave(); else if (id && id !== current) location.href = pages[id];
  },
  // The question before the app leaves the server. The app asks for it, too (its back button).
  async askLeave() {
    if (await window.vlConfirm(I18N.t('app.leaveServerQ'), { ok: I18N.t('app.leave'), danger: false })) location.href = 'fortyfall-app://leave';
  },
  // The swipe for appMenu: one finger, from the bottom 72 px, 48 px up within 600 ms and twice as far as sideways.
  listenForSwipe() {
    if (VL.listenForSwipe.on) return;
    VL.listenForSwipe.on = true;
    const opts = { passive: true, capture: true };
    let from = null;
    let quietUntil = 0; // clicks before this time belong to the swipe
    document.addEventListener('touchstart', (e) => {
      quietUntil = 0;
      const p = e.touches[0];
      const low = innerHeight - p.clientY;
      from = e.touches.length === 1 && low >= 0 && low <= 72 && VL.swipeFree(e.target) ? { x: p.clientX, y: p.clientY, at: Date.now() } : null;
    }, opts);
    document.addEventListener('touchmove', (e) => {
      if (!from) return;
      const p = e.touches[0];
      const up = from.y - p.clientY;
      if (e.touches.length > 1 || Date.now() - from.at > 600) from = null;
      else if (up >= 48) {
        const straight = up >= 2 * Math.abs(p.clientX - from.x);
        from = null;
        // On the shared table the menu button sits in the closed circle: then the swipe opens at its centre button.
        const b = straight && [...document.querySelectorAll('[data-app-menu], .radial-centre')].find((el) => el.getClientRects().length);
        if (!b) return;
        quietUntil = Date.now() + 1000; // until the finger is up, see below
        VL.openAppMenu(b);
      }
    }, opts);
    const end = () => { from = null; if (quietUntil) quietUntil = Date.now() + 400; };
    document.addEventListener('touchend', end, opts);
    document.addEventListener('touchcancel', end, opts);
    document.addEventListener('click', (e) => {
      if (Date.now() >= quietUntil) return;
      quietUntil = 0;
      e.preventDefault();
      e.stopImmediatePropagation();
    }, true);
  },
  // The open dialog on top: their order in the page is the order they lie in.
  topDialog() {
    return [...document.querySelectorAll('dialog[open]')].pop();
  },
  // The seating order and an attack (play.html) have no way out but an answer. So they never block the way to the app's
  // menu or its back button.
  mustAnswer(dlg) {
    return dlg.matches('#confirmBox, #blkBox');
  },
  // May a swipe up that starts on el open the menu? Not where it scrolls, drags or types, and not below a dialog.
  swipeFree(el) {
    if (!el.closest || el.closest('input, textarea, select, [contenteditable]')) return false;
    if (VL.topDialog() && !VL.mustAnswer(VL.topDialog())) return false;
    if ([...document.querySelectorAll('[aria-modal="true"]')].some((d) => d.getClientRects().length)) return false;
    const more = (n) => n.scrollHeight - n.clientHeight - n.scrollTop > 1;
    const root = document.scrollingElement;
    const style = (n) => getComputedStyle(n);
    for (let n = el; n && n !== root; n = n.parentElement) {
      if (/auto|scroll/.test(style(n).overflowY) && more(n)) return false;
      if (style(n).touchAction === 'none') return false; // dragged by the page: the seats of the table editor
    }
    return !more(root) || [root, document.body].some((n) => /hidden|clip/.test(style(n).overflowY));
  },
  // The (i) buttons of the player page and the app's settings (the console has its own, console.js): a tap opens the text
  // at the end of the button's row. data-info = the text keys, one paragraph each.
  infoButtons() {
    document.addEventListener('click', (e) => {
      const btn = e.target.closest && e.target.closest('.info-btn[data-info]');
      if (!btn) return;
      const row = btn.closest('.info-row');
      let panel = row.querySelector('.info-panel');
      if (!panel) {
        panel = document.createElement('div');
        panel.id = 'info-' + document.querySelectorAll('.info-panel').length;
        panel.className = 'info-panel';
        panel.hidden = true;
        btn.setAttribute('aria-controls', panel.id);
        row.append(panel);
      }
      panel.hidden = !panel.hidden;
      if (!panel.hidden) panel.innerHTML = btn.dataset.info.split(' ').map((k) => `<p>${I18N.t(k)}</p>`).join('');
      btn.setAttribute('aria-expanded', String(!panel.hidden));
    });
  },
  // Closes the topmost thing that is open above the page, the way the page does it: for the app's back button. True
  // when the page has used it.
  closeLayer() {
    // Until its styles are there, a page counts the dialogs it hides as shown.
    if (document.readyState !== 'complete') return false;
    const dlg = VL.topDialog();
    if (dlg && VL.mustAnswer(dlg)) return false;
    if (dlg) {
      if (dlg.dispatchEvent(new Event('cancel', { cancelable: true }))) dlg.close();
      return true;
    }
    const shown = (sel) => [...document.querySelectorAll(sel)].find((el) => el.getClientRects().length > 0);
    if (shown('.info-panel')) { // the last explanation opened closes first (console.js)
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      return true;
    }
    // The table: each seat has its own sheets, closed with their own button.
    const button = shown('.seat [data-act="ask-no"], .seat-sheet .sheet-close, .seat-sheet [data-atk-act="cancel"], .seat-sheet [data-drn-act="cancel"]');
    if (button) button.click();
    return !!button;
  },
  // An icon of the current look (styles/icons.css). Always beside a word, or in a button with an aria-label.
  icon: (name) => `<i class="ico ico-${name}" aria-hidden="true"></i>`,
  // The name of player o for a narrow row: "Anna Maria" becomes "Anna…". Another player with the same first word: the full
  // name (the row cuts it at its end). Not escaped.
  shortName(state, o) {
    const first = (n) => n.trim().split(/\s+/)[0];
    const word = first(o.name);
    if (word === o.name.trim()) return word;
    return state.players.some((x) => x.id !== o.id && first(x.name) === word) ? o.name : word + '…';
  },
  // Commander damage counters of player p, one row per opponent ('' without opponents). An opponent
  // with two commanders gets two compact counters in the same row. btn: extra button attributes.
  cmdRowsHtml(state, p, btn = '') {
    const b = (o, d, slot, label) => `<button type="button" class="cbtn" ${btn} data-from="${o.id}"${slot ? ` data-slot="${slot}"` : ''} data-d="${d}" aria-label="${VL.esc(label)}: ${d < 0 ? '−' : '+'}${Math.abs(d)}">${d < 0 ? '−' : '+'}</button>`;
    return state.players.filter((o) => o.id !== p.id).map((o) => {
      const oh = VL.hexOf(state, o);
      const who = `<span class="cmd-who" style="--oc:${oh}"><i class="cmd-dot"></i><span class="cmd-name" title="${VL.esc(o.name)}">${VL.esc(VL.shortName(state, o))}</span></span>`;
      if (!o.partner) {
        const v = VL.cmdValue(p, o.id);
        const from = I18N.t('tile.cmdFrom', { name: o.name });
        return `<div class="cmd-row ${VL.cmdLethal(state, v) ? 'lethal' : ''}">${who}${b(o, -1, 0, from)}<span class="cmd-val">${v}</span>${b(o, 1, 0, from)}</div>`;
      }
      const step = (n) => {
        const v = VL.cmdValue(p, o.id, n);
        return `<div class="cstep ${VL.cmdLethal(state, v) ? 'lethal' : ''}" role="group" aria-label="${VL.esc(I18N.t('game.cmdN', { n, name: o.name }))}">
          ${b(o, -1, n, I18N.t('game.cmdN', { n, name: o.name }))}<span class="cmd-val"><small>${n}</small>${v}</span>${b(o, 1, n, I18N.t('game.cmdN', { n, name: o.name }))}</div>`;
      };
      return `<div class="cmd-row partner">${who}${step(1)}${step(2)}</div>`;
    }).join('');
  },
  // Rows for poison, commander tax (one per own commander) and the player's own counters.
  // Buttons: class cbtn, data-k = poison | tax | ctr, data-d = step; remove: class ctr-del.
  countersHtml(state, p, btn = '') {
    const t = I18N.t;
    const b = (k, d, extra, label) => `<button type="button" class="cbtn" ${btn} data-k="${k}"${extra} data-d="${d}" aria-label="${VL.esc(label)}: ${d < 0 ? '−' : '+'}${Math.abs(d)}">${d < 0 ? '−' : '+'}</button>`;
    // Two-Headed Giant: the team's total against 15 next to the label.
    const team = VL.teamOf(p, state)
      ? ` <small class="ctr-team">${VL.esc(t('ctr.team', { n: VL.poisonOf(p, state), max: VL.poisonMax(p, state) }))}</small>` : '';
    return VL.counterRows(state, p).map((r) => {
      const id = VL.esc(r.key);
      // With little room only the symbol is shown (.ctr-word, styles/play.css). Own counters have none and keep their name.
      const label = r.kind === 'ctr'
        ? `${VL.esc(r.name)}<button type="button" class="ctr-del" ${btn} data-id="${id}" aria-label="${VL.esc(t('ctr.removeQ', { name: r.name }))}">×</button>`
        : `${VL.icon(r.kind)}<span class="ctr-word">${VL.esc(VL.counterName(r))}</span>${r.of > 1 ? `<span class="ctr-num" aria-hidden="true">${r.key}</span>` : ''}`;
      const extra = r.kind === 'ctr' ? ` data-id="${id}"` : r.kind === 'tax' ? ` data-slot="${r.key}"` : '';
      const named = VL.counterName(r);
      return `<div class="ctr-row ${r.lethal ? 'lethal' : ''}"><span class="ctr-name">${label}${r.kind === 'poison' ? team : ''}</span>${b(r.kind, -r.step, extra, named)}<span class="cmd-val">${r.value}</span>${b(r.kind, r.step, extra, named)}</div>`;
    }).join('');
  },
  // The name of a row of counterRows, not escaped: "Poison", "Commander tax", "Commander tax 2", an own name.
  counterName(r) {
    return r.name || (r.of > 1 ? I18N.t(`ctr.${r.kind}N`, { n: r.key }) : I18N.t('ctr.' + r.kind));
  },
  CHANGE_BADGE_MS: 4000, // how long the dashboard shows a change
  UNDO_BTN_MS: 8000, // how long the phone offers "undo" after the player's own change
  // Short text for a recorded change (state.recent entry), HTML-escaped: "\u22125", "+3 \u2694 Ben", "+1 \u2620",
  // "+2 Tax", "+1 Energy"; " \u00b7 GM" when the console made it.
  changeLabel(state, e) {
    const { lead, name, gm } = VL.changeParts(state, e);
    return lead + (name ? ' ' + name : '') + gm;
  },
  // The same text in parts, so the dashboard can shorten only the name: { lead: "+3 \u2694", name: "Ben", gm: " \u00b7 GM" }.
  changeParts(state, e) {
    const t = I18N.t;
    let lead = (e.delta > 0 ? '+' : '\u2212') + Math.abs(e.delta);
    let name = '';
    if (e.kind === 'cmd') {
      const o = state.players.find((x) => x.id === e.from);
      lead += ' \u2694';
      name = VL.esc(o ? o.name : '?') + (e.slot === 2 ? '\u00b2' : '');
    } else if (e.kind === 'poison') {
      lead += ' \u2620';
    } else if (e.kind === 'energy' || e.kind === 'experience') {
      name = VL.esc(t('ctr.' + e.kind));
    } else if (e.kind === 'tax') {
      name = VL.esc(t('ctr.taxShort', { v: '' }).trim());
    } else if (e.kind === 'ctr') {
      const p = state.players.find((x) => x.id === e.pid);
      const c = p && (p.counters || []).find((x) => x.id === e.ctrId);
      name = VL.esc(c ? c.name : '?');
    } else if (e.drain && e.by !== e.pid) { // each opponent loses: whose doing it was
      const o = state.players.find((x) => x.id === e.by);
      name = VL.esc(o ? o.name : '?');
    }
    return { lead, name, gm: e.by === 'gm' ? ` \u00b7 ${VL.esc(t('chg.gm'))}` : '' };
  },
  // The latest change shown on a player's tile: newest entry of pid, only while younger than 4 s (now = server time).
  badgeEntry(state, pid, now) {
    const list = state.recent || [];
    for (let i = list.length - 1; i >= 0; i--) {
      if (list[i].pid === pid) return now - list[i].at <= VL.CHANGE_BADGE_MS ? list[i] : null;
    }
    return null;
  },
  // The change the player can undo now: their own newest entry (see canUndo), younger than 8 s and newer than
  // `after` (the time of the entry undone last, so older ones are not offered again). Else null. A change the
  // game master has since corrected (undoBlocked) is not offered, and no older one instead.
  undoEntry(state, pid, now, after = 0) {
    const list = state.recent || [];
    for (let i = list.length - 1; i >= 0; i--) {
      const e = list[i];
      if (!VL.canUndo(e, pid)) continue;
      if (VL.undoBlocked(list, i, state)) return null;
      return now - e.at <= VL.UNDO_BTN_MS && e.at > after ? e : null;
    }
    return null;
  },
  // The time left for undo, as the bar on its button (--left, styles/play.css).
  undoLeft(btn, e, now) {
    btn.style.setProperty('--left', e ? Math.max(0, 1 - (now - e.at) / VL.UNDO_BTN_MS).toFixed(2) : 0);
  },
  // This device leads the game itself: the phone app in a game without other phones.
  leadsHere(state) {
    const shell = VL.shell();
    return !!(state && state.app && shell && !(shell.hosting && shell.hosting()));
  },
  // What the parts of the running game mean: a button and, when open, the explanations of the console.
  partsHelpHtml(state, open) {
    const parts = ['cmd', 'tax', 'monarch', 'initiative', 'blessing', 'poison', 'energy', 'experience', 'dayNight', 'storm'].filter((k) => VL.partOn(state, k));
    if (!parts.length) return '';
    const list = parts.map((k) => `<dt>${VL.esc(I18N.t('part.' + k))}</dt><dd>${VL.esc(I18N.t(`part.${k}Info`))}</dd>`).join('');
    return `<div class="parts-help"><button type="button" class="link-btn" data-act="help" aria-expanded="${!!open}">${VL.esc(I18N.t('game.help'))}</button>${open ? `<dl>${list}</dl>` : ''}</div>`;
  },
  // The markers a player holds as small symbols (beside the avatar): Monarch, Initiative, City's blessing.
  // Empty without any. Each has its own symbol per look and its name as title and label.
  markIconsHtml(state, p) {
    const on = VL.marksOf(state, p);
    if (!on.length) return '';
    return `<span class="mk-ind">${on.map((k) => `<span class="mk-i" title="${VL.esc(I18N.t('mk.' + k))}" aria-label="${VL.esc(I18N.t('mk.' + k))}" role="img">${VL.icon(k)}</span>`).join('')}</span>`;
  },
  // The markers that are on as toggle chips (class "on" = this player holds it); btn = extra attributes.
  // '' when none is on.
  markersHtml(state, p, btn = '') {
    const has = (kind) => VL.holds(state, p, kind);
    const chip = (kind) => `<button type="button" class="mk-chip${has(kind) ? ' on' : ''}" ${btn} data-mk="${kind}" aria-pressed="${has(kind)}">${VL.icon(kind)}<span class="ctr-word">${VL.esc(I18N.t('mk.' + kind))}</span></button>`;
    const chips = VL.markersOn(state).map(chip).join('');
    return chips && `<div class="mk-row">${chips}</div>`;
  },
  // ---------- values of the whole game: each function gives '' when its rule is off
  // Spells of this turn. Dashboard: a symbol with the number, nothing at 0. Buttons: a row like countersHtml;
  // the reset to 0 only between turns, the turn step resets it anyway.
  stormHtml(state, btn) {
    if (!VL.partOn(state, 'storm')) return '';
    const t = I18N.t;
    const n = state.shared.storm;
    const title = t('storm.title');
    if (!btn) {
      if (!n) return '';
      const label = VL.esc(title + ' ' + n);
      return `<span class="game-storm" title="${label}" aria-label="${label}" role="img">${VL.icon('storm')}${n}</span>`;
    }
    const b = (d) => `<button type="button" class="cbtn" ${btn} data-shared="storm" data-v="${d}" aria-label="${VL.esc(title + ' ' + (d > 0 ? '+1' : '−1'))}">${d > 0 ? '+' : '−'}</button>`;
    const reset = n > 0 && state.turn.status !== 'running'
      ? `<button type="button" class="cbtn" ${btn} data-shared="storm" data-v="0" aria-label="${VL.esc(t('storm.reset'))}">0</button>` : '';
    return `<div class="ctr-row"><span class="ctr-name">${VL.icon('storm')}<span class="ctr-word">${VL.esc(title)}</span></span>${b(-1)}<span class="cmd-val">${n}</span>${b(1)}${reset}</div>`;
  },
  // btn: attributes for its buttons, without them only the symbol (dashboard). Neither (null) shows nothing there.
  dayNightHtml(state, btn) {
    if (!VL.partOn(state, 'dayNight')) return '';
    const cur = state.shared.dayNight;
    if (!btn) return cur ? `<span class="game-dn" title="${VL.esc(I18N.t('dn.' + cur))}" aria-label="${VL.esc(I18N.t('dn.' + cur))}" role="img">${VL.icon(cur)}</span>` : '';
    // A tap on the current value sends '' (null again), so its data-v is ''.
    const chip = (v) => `<button type="button" class="mk-chip${cur === v ? ' on' : ''}" ${btn} data-shared="dayNight" data-v="${cur === v ? '' : v}" aria-pressed="${cur === v}">${VL.icon(v)}<span class="ctr-word">${VL.esc(I18N.t('dn.' + v))}</span></button>`;
    return `<div class="mk-row" role="group" aria-label="${VL.esc(I18N.t('dn.title'))}">${chip('day')}${chip('night')}</div>`;
  },
  // The time left of the game: a span that tickTimers fills (the text here does not change).
  clockHtml: (state) => {
    if (!VL.clockState(state, Date.now())) return '';
    const title = VL.esc(I18N.t('clock.title'));
    return `<span class="game-clock" data-game-clock title="${title}"></span>`;
  },
  // The games won in a match (bestOf), one line. '' when the match is off or nobody has won a game yet.
  matchHtml: (state) => {
    if (VL.optOf(state, 'bestOf') <= 1) return '';
    const sides = VL.sides(state);
    const all = sides.map((s) => ({ name: VL.esc(VL.sideName(s)), n: VL.matchWins(state, s) }));
    if (!all.some((r) => r.n > 0)) return '';
    // Two sides show both scores; with more only the sides that have won a game.
    const shown = sides.length === 2 ? all : all.filter((r) => r.n > 0);
    const text = sides.length === 2
      ? `${shown[0].name} ${shown[0].n} : ${shown[1].n} ${shown[1].name}`
      : shown.map((r) => `${r.name} ${r.n}`).join(' · ');
    const title = VL.esc(I18N.t('match.title'));
    return `<span class="game-match" title="${title}">${text}</span>`;
  },
  // One line for the dashboard, only to look at.
  gameBarHtml: (state) => (state.phase === 'running' ? VL.matchHtml(state) + VL.clockHtml(state) + VL.dayNightHtml(state) + VL.stormHtml(state) : ''),
  // The same with buttons for the pages that can change it. A button has data-shared = kind and data-v = value.
  sharedHtml(state, btn = ' ') {
    const html = VL.matchHtml(state) + VL.clockHtml(state) + VL.dayNightHtml(state, btn) + VL.stormHtml(state, btn);
    return html && `<div class="shared-row">${html}</div>`;
  },
  // What such a button sends.
  sharedData: (b) => ({ kind: b.dataset.shared, value: b.dataset.v === '' ? null : Number.isNaN(Number(b.dataset.v)) ? b.dataset.v : Number(b.dataset.v) }),
  // Whether the table's "More" sheet has anything for p: any of its parts is on.
  moreHas(state, p) {
    return Object.values(VL.COUNTS).some((c) => VL.partOn(state, c.part)) || VL.markersOn(state).length > 0 || !!VL.sharedHtml(state)
      || VL.canDrain(p, state) || !!VL.concedeState(p, state);
  },
  // The event and data a marker chip (markersHtml) sends.
  markerEvent(chip) {
    const on = !chip.classList.contains('on');
    return VL.MARKERS[chip.dataset.mk].one ? ['player:marker', { kind: chip.dataset.mk, on }] : ['player:' + chip.dataset.mk, { on }];
  },
  // The life buttons of one side ('minus' or 'plus') for the steps in settings, outer button first on the left
  // and last on the right, so the markup reads like the screen. data-s = 1 for the smaller step (next to the
  // life total), 2 for the larger one.
  lifeBtnsHtml(settings, side, btn = '') {
    const sign = side === 'minus' ? -1 : 1;
    const list = VL.stepsOf(settings).map((n, i) => `<button type="button" class="lbtn ${side}" ${btn} data-s="${i + 1}" data-d="${sign * n}">${sign < 0 ? '−' : '+'}${n}</button>`);
    return (sign < 0 ? list.reverse() : list).join('');
  },
  // Life total as HTML, with the goal beside it ("7 Goal 20") when the game has one.
  lifeHtml(state, p) {
    const goal = VL.goalOf(state);
    return `${p.life}${goal ? `<small class="goal"> ${I18N.t('life.goal', { goal })}</small>` : ''}`;
  },
  // Dice buttons (d6, d20, coin); `attr` is put on every button, data-roll holds the kind.
  diceHtml(attr = '') {
    const b = (k) => `<button type="button" class="dice-btn" ${attr} data-roll="${k}">${VL.icon(k)}${VL.esc(I18N.t('dice.' + k))}</button>`;
    return `<div class="dice-row">${b('d6')}${b('d20')}${b('coin')}</div>`;
  },
  // Text of a roll: `result` (number or Heads/Tails), `by` as HTML (roller name escaped) and a one-line form.
  rollText(state, roll) {
    const result = roll.kind === 'coin' ? I18N.t('dice.' + roll.result) : String(roll.result);
    let who;
    if (roll.by === 'gm') who = I18N.t('chg.gm');
    else if (roll.by === 'table') who = I18N.t('app.table'); // the dice in the middle of the table view
    else { const p = state.players.find((x) => x.id === roll.by); who = p ? p.name : roll.name || '?'; }
    const byHtml = I18N.t(roll.kind === 'coin' ? 'dice.byCoin' : 'dice.by', { name: VL.esc(who) });
    return { result, byHtml, line: `${byHtml}: ${result}` };
  },
  // How long a roll spins before its result shows, the same on the dashboard, the phones and the table view.
  ROLL_SPIN_MS: 1500,
  // A roll counts as "latest" on a phone until 5 s after the spin.
  ROLL_LINE_MS: 6500,
  // The coin as a picture (styles/roll.css): a crowned head on one side, a 1 in a wreath on the other.
  // result: the side that ends up in front. cls: 'toss' throws it once, 'spin' turns it until replaced,
  // 'mini' is the size of the text. Hidden from screen readers, the result is always there as text too.
  coinHtml(result, cls = '') {
    const leaf = (a) => `<path d="M50 12q5 5 0 12q-5-7 0-12z" transform="rotate(${a} 50 50) rotate(${a < 180 ? 35 : -35} 50 18)"/>`;
    const wreath = [30, 52, 74, 96, 118, 140, 220, 242, 264, 286, 308, 330].map(leaf).join('');
    const face = (side, art) => `<span class="coin-face coin-${side}"><svg viewBox="0 0 100 100"><circle class="coin-rim" cx="50" cy="50" r="44"/><g class="coin-art">${art}</g></svg></span>`;
    const heads = '<path d="M28 38L25 18l12 9 13-14 13 14 12-9-3 20z"/><path d="M30 42h40v12c0 5-1 9-3 13-4 9-10 15-17 19-7-4-13-10-17-19-2-4-3-8-3-13z"/>'
      + '<g class="coin-cut"><path d="M35 50q5-4 10 0q-5 4-10 0zM55 50q5-4 10 0q-5 4-10 0z"/><path d="M50 50v11M37 66q6-5 13-2q7-3 13 2M44 71h12M43 77l3-3M50 80v-5M57 77l-3-3" fill="none"/></g>';
    const tails = `${wreath}<path d="M42 36l12-8h4v38h7v7H41v-7h8V38l-7 4z"/>`;
    const edge = '<i></i>'.repeat(5);
    return `<span class="coin coin-is-${result === 'tails' ? 'tails' : 'heads'} ${cls}" aria-hidden="true"><span class="coin-body">${face('heads', heads)}${edge}${face('tails', tails)}</span></span>`;
  },
  // A die as a picture (styles/roll.css), a real solid whose face with the result is turned to the front.
  // Same cls as coinHtml. At text size the d20 is a plain outline, its numbers would be too small to read.
  dieHtml(kind, result, cls = '') {
    if (kind === 'd20' && /mini/.test(cls)) {
      return `<span class="die die-d20 ${cls}" aria-hidden="true"><span class="die-move"><svg viewBox="0 0 100 100"><path class="die-hex" d="M50 4l40 23v46L50 96 10 73V27z"/><path class="die-lines" d="M50 24l24 42H26zM50 4v20M10 27l40-3 40 3M10 27l16 39M90 27L74 66M10 73l16-7 24 30 24-30 16 7"/></svg></span></span>`;
    }
    const n = (x) => (Math.abs(x) < 1e-6 ? 0 : +x.toFixed(4));
    const faces = VL.dieFaces(kind);
    const front = faces[result - 1];
    const html = faces.map((f, i) => {
      // How dark a face is: by its direction once the die lies still, with light from the upper left.
      const [x, y, z] = front.axes.map((v) => v.reduce((sum, c, j) => sum + c * f.axes[2][j], 0));
      const shade = Math.round(Math.min(1, Math.max(0, 0.95 - (-0.35 * x - 0.55 * y + 0.76 * z))) * 60);
      const at = `translate3d(${f.center.map((c) => `${n(c)}em`).join(',')}) matrix3d(${f.axes.map((v) => `${v.map(n).join(',')},0`).join(',')},0,0,0,1)`;
      const inner = kind === 'd6' ? '<b></b>'.repeat(i + 1) : `<b${i === 5 || i === 8 ? ' class="die-under"' : ''}>${i + 1}</b>`;
      return `<span class="die-face die-n${i + 1}" style="--shade:${shade}%;transform:${at}">${inner}</span>`;
    }).join('');
    // The inverse of the front face's own turn brings it to the front, upright.
    const [x, y, z] = front.axes;
    const turn = [0, 1, 2].map((i) => `${n(x[i])},${n(y[i])},${n(z[i])},0`).join(',');
    return `<span class="die die-${kind} ${cls}" aria-hidden="true"><span class="die-move"><span class="die-body" style="transform:matrix3d(${turn},0,0,0,1)">${html}</span></span></span>`;
  },
  // The faces of a die in the order of their numbers: the middle and the axes (right, down, outwards) of
  // each, in units of the die's size. Opposite faces add up to 7 and 21, as on real dice.
  dieFaces(kind) {
    const cache = VL.dieFaces.cache = VL.dieFaces.cache || {};
    if (cache[kind]) return cache[kind];
    const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const unit = (a) => { const l = Math.hypot(...a); return a.map((c) => c / l); };
    const face = (center, up) => { const z = unit(center); const y = unit(up.map((c) => -c)); return { center, axes: [cross(y, z), y, z] }; };
    if (kind === 'd6') {
      const h = 0.36;
      cache.d6 = [[[0, 0, h], [0, -1, 0]], [[0, -h, 0], [0, 0, -1]], [[h, 0, 0], [0, -1, 0]], [[-h, 0, 0], [0, -1, 0]], [[0, h, 0], [0, 0, 1]], [[0, 0, -h], [0, -1, 0]]]
        .map(([c, up]) => face(c, up));
      return cache.d6;
    }
    // The 12 corners of the icosahedron; three corners at the distance of an edge make a face.
    const g = (1 + Math.sqrt(5)) / 2;
    const k = 0.5 / Math.hypot(1, g);
    const corners = [];
    for (const a of [-k, k]) for (const b of [-k * g, k * g]) corners.push([0, a, b], [a, b, 0], [b, 0, a]);
    const near = (a, b) => Math.abs(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) - 2 * k) < 1e-6;
    const all = [];
    corners.forEach((a, i) => corners.forEach((b, j) => corners.forEach((c, l) => {
      if (i < j && j < l && near(a, b) && near(b, c) && near(a, c)) {
        const m = a.map((v, x) => (v + b[x] + c[x]) / 3);
        all.push(face(m, a.map((v, x) => v - m[x])));
      }
    })));
    const out = [];
    let low = 1;
    for (const f of all) {
      if (out.includes(f)) continue;
      const back = all.find((o) => Math.hypot(...o.center.map((v, x) => v + f.center[x])) < 1e-6);
      const nr = low % 2 ? low : 21 - low; // large and small numbers mixed
      out[nr - 1] = f;
      out[20 - nr] = back;
      low += 1;
    }
    cache.d20 = out;
    return out;
  },
  rollPicture(roll, cls) { return roll.kind === 'coin' ? VL.coinHtml(roll.result, cls) : VL.dieHtml(roll.kind, roll.result, cls); },
  // The roll line of the phones and the table view at time now (server time): the coin or die turns first
  // (not with animations off), then the result, '' once the roll is no longer the latest. The HTML stays
  // the same while it turns, so the callers do not restart the animation.
  rollLineHtml(state, roll, now) {
    if (!roll) return '';
    const age = now - roll.at;
    if (age >= VL.ROLL_LINE_MS) return '';
    const txt = VL.rollText(state, roll);
    const turning = age < VL.ROLL_SPIN_MS && !(state.settings && state.settings.animations === false);
    return `${txt.byHtml}: ${VL.rollPicture(roll, turning ? 'mini spin' : 'mini')}${turning ? '' : VL.esc(txt.result)}`;
  },
  // The event and data a counter button (countersHtml) sends.
  counterEvent(b) {
    const delta = Number(b.dataset.d);
    const { k, id, slot } = b.dataset;
    return ['player:' + VL.COUNTS[k].event, { delta, ...(id && { id }), ...(slot && { slot: Number(slot) }) }];
  },
  // Name field and button to add an own counter (hidden at the limit of 3).
  counterFormHtml(p, btn = '') {
    if ((p.counters || []).length >= 3) return '';
    return `<form class="ctr-form" autocomplete="off"><input type="text" class="ctr-input" maxlength="16" enterkeyhint="done" placeholder="${VL.esc(I18N.t('ctr.namePh'))}" aria-label="${VL.esc(I18N.t('ctr.namePh'))}">
      <button type="submit" class="btn ctr-add" ${btn}>${VL.esc(I18N.t('ctr.add'))}</button></form><p class="ctr-err error"></p>`;
  },
  // ---------- each opponent loses life, conceding
  // The form { n, gain, err } of the sheet, brought into range. gain = 'none' | 'once' | 'sum'.
  drainForm(form = {}) {
    const n = Number.isInteger(form.n) ? Math.min(99, Math.max(1, form.n)) : 1;
    return { n, gain: ['once', 'sum'].includes(form.gain) ? form.gain : 'none', err: form.err || '' };
  },
  // The sheet of player p (buttons: data-drn, data-drn-gain, data-drn-act).
  drainSheetHtml(state, p, form, btn = '') {
    const t = I18N.t;
    const f = VL.drainForm(form);
    const opps = VL.opponentsOf(state, p);
    const gain = { none: 0, once: f.n, sum: f.n * opps.length };
    const chips = Object.keys(gain).map((g) => `<button type="button" class="atk-chip${g === f.gain ? ' sel' : ''}" ${btn} data-drn-gain="${g}" aria-pressed="${g === f.gain}">${VL.esc(t('drn.' + g, { n: gain[g] }))}</button>`).join('');
    const label = t('drn.send', { n: f.n }) + (gain[f.gain] ? t('drn.sendGain', { n: gain[f.gain] }) : '');
    return `<h2 class="atk-title">${VL.esc(t('drn.title'))}</h2>
      <p class="drn-who">${opps.map((o) => VL.esc(o.name)).join(', ')}</p>
      ${VL.attackStepHtml(t('drn.n'), 'drn', 'n', f.n, 1, 99, btn)}
      <p class="sheet-sub">${VL.esc(t('drn.you'))}</p>
      <div class="atk-chips">${chips}</div>
      <p class="error atk-err" role="alert">${VL.esc(f.err)}</p>
      <div class="atk-actions">
        <button type="button" class="atk-btn" ${btn} data-drn-act="cancel">${VL.esc(t('dlg.cancel'))}</button>
        <button type="button" class="atk-btn" ${btn} data-drn-act="send"${opps.length ? '' : ' disabled'}>${VL.esc(label)}</button>
      </div>`;
  },
  // Applies a tap on one of the sheet's form buttons; false for Cancel and Apply (the page handles them).
  drainTap(form, d) {
    if (d.drn) form.n += Number(d.d);
    else if (d.drnGain) form.gain = d.drnGain;
    else return false;
    form.err = '';
    return true;
  },
  // Icon and label of the concede button for VL.concedeState, as HTML ('' = no button).
  concedeLabel(p, state) {
    const c = VL.concedeState(p, state);
    return c ? `${VL.icon(c === 'on' ? 'flag' : 'undo')}${VL.esc(I18N.t('concede.' + c))}` : '';
  },
  // "Eliminated" or "Conceded" for a player who is out.
  outLabel(p, state) {
    return I18N.t(p.conceded && VL.partOn(state, 'concede') ? 'game.conceded' : 'game.out');
  },
  // Replaces el's content and puts the focus back on the button with the same data-* attributes, so a
  // stepper tapped again and again keeps the focus across updates.
  replaceKeepFocus(el, html) {
    const a = document.activeElement;
    const key = a && el.contains(a) ? [...a.attributes].filter((x) => x.name.startsWith('data-')).map((x) => `[${x.name}="${CSS.escape(x.value)}"]`).join('') : '';
    el.innerHTML = html;
    const again = key && el.querySelector(key);
    if (again && !again.disabled) again.focus();
  },
  // For rows with counters: when only numbers and classes differ, they change in place. A button that is being pressed
  // must stay the same element, otherwise the browser drops the click.
  updateRows(el, html) {
    const next = document.createElement('template');
    next.innerHTML = html;
    const now = [...el.querySelectorAll('*')], want = [...next.content.querySelectorAll('*')];
    const same = now.length === want.length && now.every((x, i) => x.tagName === want[i].tagName && x.childNodes.length === want[i].childNodes.length
      && [...x.childNodes].every((c, k) => c.nodeType === want[i].childNodes[k].nodeType));
    if (!same) return VL.replaceKeepFocus(el, html);
    now.forEach((x, i) => {
      for (const { name } of [...x.attributes]) if (!want[i].hasAttribute(name)) x.removeAttribute(name);
      for (const { name, value } of want[i].attributes) if (x.getAttribute(name) !== value) x.setAttribute(name, value);
      if (x.type === 'checkbox') x.checked = want[i].checked; // once ticked, it ignores its attribute
      x.childNodes.forEach((c, k) => { const v = want[i].childNodes[k].nodeValue; if (c.nodeValue !== v) c.nodeValue = v; });
    });
  },
  // What an attack does to the defender without a block, for the console: ["Ben: 40 → 33 life",
  // "Commander damage from Anna: 0 → 3"] (plain text). With shared life the total is the team's.
  attackResult(state, attack) {
    const from = state.players.find((x) => x.id === attack.from);
    const d = state.players.find((x) => x.id === attack.to);
    if (!from || !d) return [];
    const loss = VL.blockLoss(state, attack, {});
    const out = [];
    if (loss.life > 0) out.push(I18N.t('atk.resLife', { name: d.name, from: d.life, to: d.life - loss.life }));
    if (loss.cmd > 0) {
      const had = VL.cmdValue(d, attack.from, attack.slot);
      out.push(I18N.t('atk.resCmd', { name: from.name, from: had, to: had + loss.cmd }));
    }
    return out;
  },
  // One line for an open attack, HTML-escaped: "Anna → Ben: 7 (3 commander)", "(3 from commander 2)" for the
  // second one; show = 'to' leaves out the attacker and starts with the icon (the attacker's own list), 'from' the
  // defender (a title of the dashboard, so no markup).
  attackLine(state, attack, show = 'both') {
    const name = (id) => VL.nameHtml(state, id);
    const who = show === 'to' ? name(attack.to) : show === 'from' ? name(attack.from) : `${name(attack.from)} → ${name(attack.to)}`;
    const cmd = attack.cmd ? ' ' + VL.esc(I18N.t(attack.slot === 2 ? 'atk.lineCmd2' : 'atk.lineCmd', { n: attack.cmd })) : '';
    return `${show === 'to' ? VL.icon('attack') : ''}${who}: ${attack.dmg}${cmd}`;
  },
  // The value after a step button d (data-d, data-min, data-max), kept inside its range.
  stepTo: (v, d) => Math.min(Number(d.max), Math.max(Number(d.min), v + Number(d.d))),
  // A − / value / + row; key goes into data-<attr>, the value into data-<attr>-val. steps: those of the life
  // buttons; the smallest above 1 gets the outer buttons (more do not fit on a phone). data-min/max keep a tap inside the range.
  attackStepHtml(label, attr, key, value, min, max, btn = '', steps = []) {
    const more = steps.filter((n) => n > 1);
    const deltas = more.length ? [1, Math.min(...more)] : [1];
    const b = (d) => `<button type="button" class="cbtn" ${btn} data-${attr}="${key}" data-d="${d}" data-min="${min}" data-max="${max}"${(d < 0 ? value <= min : value >= max) ? ' disabled' : ''} aria-label="${VL.esc(label)} ${d < 0 ? '−' : '+'}${Math.abs(d)}">${d < 0 ? '−' : '+'}${Math.abs(d)}</button>`;
    return `<div class="ctr-row atk-row${more.length ? ' atk-steps' : ''}"><span class="ctr-name">${VL.esc(label)}</span>${deltas.map((x) => b(-x)).reverse().join('')}<span class="cmd-val" data-${attr}-val="${key}">${value}</span>${deltas.map((x) => b(x)).join('')}</div>`;
  },
  // The attack sheet of player p for a form (see attackForm).
  attackSheetHtml(state, p, form, btn = '') {
    const t = I18N.t;
    const f = VL.attackForm(state, p, form);
    const chip = (sel, attrs, label, hex) => `<button type="button" class="atk-chip${sel ? ' sel' : ''}" ${btn} ${attrs} aria-pressed="${sel}"${hex ? ` style="--oc:${hex}"` : ''}>${hex ? '<i class="cmd-dot"></i>' : ''}<span class="atk-chip-name">${label}</span></button>`;
    const targets = VL.attackTargets(state, p);
    const opps = targets.length
      ? targets.map((o) => chip(o.id === f.to, `data-atk-to="${VL.esc(o.id)}"`, VL.esc(o.name), VL.hexOf(state, o))).join('')
      : `<p class="cmd-hint">${VL.esc(t('atk.noOpp'))}</p>`;
    const slots = p.partner && f.cmd > 0
      ? `<div class="atk-chips atk-slots">${[1, 2].map((n) => chip(f.slot === n, `data-atk-slot="${n}"`, VL.esc(t('atk.slot', { n })))).join('')}</div>` : '';
    return `<h2 class="atk-title">${VL.esc(t('atk.open'))}</h2>
      <p class="sheet-sub">${VL.esc(t('atk.opp'))}</p>
      <div class="atk-chips">${opps}</div>
      ${VL.attackStepHtml(t('atk.dmg'), 'atk', 'dmg', f.dmg, 1, VL.ATTACK_MAX, btn, VL.stepsOf(state.settings))}
      ${VL.partOn(state, 'cmd') ? VL.attackStepHtml(t('atk.cmd'), 'atk', 'cmd', f.cmd, 0, f.dmg, btn) : ''}
      ${slots}
      <p class="error atk-err" role="alert">${VL.esc(f.err)}</p>
      <div class="atk-actions">
        <button type="button" class="atk-btn" ${btn} data-atk-act="cancel">${VL.esc(t('dlg.cancel'))}</button>
        <button type="button" class="atk-btn" ${btn} data-atk-act="send"${f.to ? '' : ' disabled'}>${VL.esc(t('atk.send'))}</button>
      </div>`;
  },
  // The attacker's open attacks, each with Withdraw ('' when there are none).
  // When the defender asked to cancel, the row says so and has Cancel attack (withdraw) and Keep attack.
  attackOutHtml(state, p, btn = '') {
    const t = I18N.t;
    const b = (act, id, label) => `<button type="button" class="atk-btn atk-withdraw" ${btn} data-atk-act="${act}" data-id="${VL.esc(id)}">${VL.esc(label)}</button>`;
    return VL.attacksBy(state, p.id).map((a) => {
      if (!a.cancel) {
        const d = state.players.find((x) => x.id === a.to);
        return `<div class="atk-out-row"><div class="atk-main"><span class="atk-line">${VL.attackLine(state, a, 'to')}</span><span class="atk-wait">${VL.esc(t('atk.waitingFor', { name: d ? d.name : '?' }))}</span></div>${b('withdraw', a.id, t('atk.withdraw'))}</div>`;
      }
      return `<div class="atk-out-row atk-asked"><span class="atk-line">${VL.attackLine(state, a, 'to')}</span><span class="atk-ask">${VL.esc(t('atk.wantsCancel'))}</span>
        <span class="atk-out-acts">${b('keep', a.id, t('atk.keep'))}${b('withdraw', a.id, t('atk.cancelAccept'))}</span></div>`;
    }).join('');
  },
  // The defender's dialog for an attack and a block form (see blockForm). It has no dismiss: the attack is
  // answered or withdrawn. Ask to cancel (data-blk-act="cancel") needs the attacker's consent.
  // opts.undo: show "Undo" (data-blk-act="undo") because the defender has an undoable change of their own,
  // for example the answer to the attack before this one.
  blockDialogHtml(state, attack, form, btn = '', opts = {}) {
    const t = I18N.t;
    const f = VL.blockForm(attack, form);
    const from = state.players.find((x) => x.id === attack.from);
    const params = { name: VL.esc(from ? from.name : '?'), dmg: attack.dmg, cmd: attack.cmd };
    const text = t(attack.cmd ? 'atk.incoming' : 'atk.incomingPlain', params);
    const normal = attack.dmg - attack.cmd;
    const loss = VL.blockLoss(state, attack, f);
    let label = t('atk.confirmNone');
    if (loss.life > 0) label = t('atk.confirm', { life: loss.life }) + (loss.cmd > 0 ? t('atk.confirmCmd', { cmd: loss.cmd }) : '');
    else if (loss.cmd > 0) label = t('atk.confirmCmdOnly', { cmd: loss.cmd });
    return `<h2 class="atk-title">${VL.esc(t('atk.open'))}</h2>
      <p class="blk-text">${text}</p>
      ${normal > 0 ? VL.attackStepHtml(t('atk.block'), 'blk', 'block', f.block, 0, normal, btn, VL.stepsOf(state.settings)) : ''}
      ${attack.cmd > 0 ? VL.attackStepHtml(t('atk.blockCmd'), 'blk', 'blockCmd', f.blockCmd, 0, attack.cmd, btn) : ''}
      <p class="error blk-err" role="alert">${VL.esc(f.err)}</p>
      ${attack.cancel ? `<p class="blk-asked">${VL.esc(t('atk.cancelWait', { name: from ? from.name : '?' }))}</p>` : ''}
      <div class="blk-acts">
        <button type="button" class="atk-btn blk-all" ${btn} data-blk-act="all"${f.block === normal && f.blockCmd === attack.cmd ? ' disabled' : ''}>${VL.esc(t('atk.blockAll'))}</button>
        <button type="button" class="atk-btn blk-confirm" ${btn} data-blk-act="confirm" data-id="${VL.esc(attack.id)}">${VL.esc(label)}</button>
        <button type="button" class="atk-btn blk-cancel" ${btn} data-blk-act="cancel" data-id="${VL.esc(attack.id)}"${attack.cancel ? ' disabled' : ''}>${VL.esc(t('atk.askCancel'))}</button>
        ${opts.undo ? `<button type="button" class="atk-btn blk-undo" ${btn} data-blk-act="undo">${VL.esc(t('undo'))}</button>` : ''}
      </div>`;
  },
  // "20 life", or "0 points · goal 20" for a mode that counts points: { life, goal } of a mode or of the settings.
  lifeGoalText(life, goal) {
    return I18N.t(goal && life === 0 ? 'fmt.points' : 'fmt.life', { life }) + (goal ? ' · ' + I18N.t('fmt.goal', { goal }) : '');
  },
  formatLabel(state) {
    const f = state.formats.find((x) => x.id === state.settings.format);
    if (f && f.life != null) return VL.formatName(f);
    return I18N.t(VL.countsPoints(state) ? 'fmt.customPoints' : 'fmt.custom', { life: state.settings.startingLife });
  },
  // The name of a mode group, in the current language.
  groupName(id) {
    return I18N.t(`fmt.group.${id}`);
  },
  // The info text key of a bundled mode, '' for own modes, 'custom' and modes without a text.
  modeInfoKey(f) {
    if (!f || !f.game || !f.id || f.id === 'custom' || typeof I18N === 'undefined') return '';
    const key = `fmt.info.${f.id}`;
    return I18N.t(key) !== key ? key : '';
  },
  // Connects an (i) button whose text can change: sets its data-info, keeps its place when there is none
  // (visibility, so nothing jumps) and refills an open panel when the text or the language changed.
  setInfo(btn, key) {
    if (!btn) return;
    if (!key) {
      if (btn.getAttribute && btn.getAttribute('aria-expanded') === 'true') btn.click();
      if (btn.style && btn.style.visibility !== 'hidden') btn.style.visibility = 'hidden';
      return;
    }
    if (btn.style && btn.style.visibility !== '') btn.style.visibility = '';
    const changed = !btn.dataset || btn.dataset.info !== key;
    if (changed && btn.dataset) btn.dataset.info = key;
    const lang = typeof I18N !== 'undefined' ? I18N.lang : '';
    const open = btn.getAttribute && btn.getAttribute('aria-expanded') === 'true';
    if (open && typeof I18N !== 'undefined' && (changed || VL_INFO_LANG.get(btn) !== lang)) {
      const id = btn.getAttribute('aria-controls');
      const panel = id && typeof document !== 'undefined' && document.getElementById ? document.getElementById(id) : null;
      const info = btn.dataset && btn.dataset.info ? btn.dataset.info : key;
      if (panel) panel.innerHTML = info.split(' ').map((k) => `<p>${I18N.t(k)}</p>`).join('');
    }
    VL_INFO_LANG.set(btn, lang);
  },
  // The modes split into their groups: Magic, other games, then the rest (a mode without a game, or with one
  // that is not known). The order inside a group stays as given; empty groups are left out.
  modeGroups(formats) {
    const groups = ['mtg', 'other', 'own'].map((id) => ({ id, modes: [] }));
    for (const f of formats || []) {
      const id = f.game === 'mtg' || f.game === 'other' ? f.game : 'own';
      groups.find((g) => g.id === id).modes.push(f);
    }
    return groups.filter((g) => g.modes.length);
  },
  // The options for a <select> from optionOf(f): one <optgroup> per group, or the plain options with one group.
  modeOptions(formats, optionOf) {
    const groups = VL.modeGroups(formats);
    if (groups.length === 1) return groups[0].modes.map(optionOf);
    return groups.map((g) => {
      const group = document.createElement('optgroup');
      group.label = VL.groupName(g.id);
      for (const f of g.modes) group.appendChild(optionOf(f));
      return group;
    });
  },
  // The select of the game modes, with life and goal of each: the rules tab and the lobby of the console.
  formatSelectHtml(s, id) {
    const option = (f) => {
      const on = f.id === s.settings.format ? ' selected' : '';
      const rules = f.life != null && f.id !== 'custom' ? ` – ${VL.lifeGoalText(f.life, f.goal)}` : '';
      return `<option value="${f.id}"${on}>${VL.esc(VL.formatName(f))}${rules}</option>`;
    };
    const groups = VL.modeGroups(s.formats);
    const body = groups.length === 1
      ? groups[0].modes.map(option).join('')
      : groups.map((g) => `<optgroup label="${VL.esc(VL.groupName(g.id))}">${g.modes.map(option).join('')}</optgroup>`).join('');
    return `<select id="${id}">${body}</select>`;
  },
};
if (typeof window !== 'undefined') {
  window.VL = VL;
  // The app's shell opens the links of its pages. On the window, so the page's own handlers come first.
  const shell = VL.shell();
  if (shell && shell.openLink) window.addEventListener('click', (e) => shell.openLink(e, window));
}
if (typeof module !== 'undefined') module.exports = VL;
