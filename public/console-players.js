// Console, tab Players: one short row per player with life. A click on the name opens it: commander damage, counters,
// markers, name, colour, avatar, team, a new device, concede, remove. Also the dialogs for a new device and the avatar.
// console.js handles data-life and data-setlife.
//   VLConsoleTabs.players.closedRow(p)   the short row of a player, also for the tab Game. Its data-open button is
//                                        handled by the tab it stands in
window.VLConsoleTabs = window.VLConsoleTabs || {};
window.VLConsoleTabs.players = (ctx) => {
  const { $, t, socket, send, avatar } = ctx;
  const root = $('adminPlayers');
  const panel = $('tabPlayers');
  const open = new Set(); // ids of the opened players
  const many = matchMedia('(min-width: 700px)'); // phones: only one is open at a time
  const player = (id) => ctx.state.players.find((p) => p.id === id);
  const signed = (d) => (d < 0 ? '−' + -d : '+' + d);

  // ---------------------------------------------------------------- the short row
  // An eliminated player's minus is locked; plus stays.
  const lifeBtn = (p, d, cls = '', off = '') => `<button type="button" class="mini ${cls}" data-life="${p.id}|${d}"${off} aria-label="${VL.esc(t('con.lifeStep', { name: p.name, d: signed(d) }))}">${signed(d)}</button>`;

  // Under the name. Icons first: the words after them are cut off when the space is short.
  // The life buttons for the steps of the game: the larger one outside (class ap-five, hidden on narrow rows).
  function lifeBtns(s, p, side, outer = 'ap-five') {
    const steps = VL.stepsOf(s.settings);
    const off = side < 0 && VL.isDead(p, s) ? ' disabled' : '';
    const list = steps.map((n, i) => lifeBtn(p, side * n, steps.length > 1 && i === steps.length - 1 ? outer : '', off));
    return (side < 0 ? list.reverse() : list).join('');
  }
  function signs(s, p, away) {
    const marks = VL.marksOf(s, p);
    const words = [
      VL.isDead(p, s) ? VL.esc(t('con.isOut')) : '',
      p.team ? VL.esc(t('team', { n: p.team })) : '',
      away ? `<span class="ap-away">${VL.esc(t('con.isOffline'))}</span>` : '',
    ].filter(Boolean).join(' · ');
    if (!marks.length && !words) return '';
    return `<span class="ap-signs">${away ? `<span class="ap-away">${VL.icon('offline')}</span>` : ''}${
      marks.map((k) => `<span class="ap-mark" title="${VL.esc(t('mk.' + k))}">${VL.icon(k)}<span class="sr-only">${VL.esc(t('mk.' + k))}</span></span>`).join('')
    }<span class="ap-words">${words}</span></span>`;
  }

  // more: what the button with the name says about the part it opens ('' in the tab Game: it leads to this tab).
  function shortRow(s, p, more = '') {
    // On one device all seats count as gone while another page is shown: that is no news.
    const here = p.connected || (s.app && document.body.classList.contains('no-join'));
    return `<div class="ap-row${VL.isDead(p, s) ? ' ap-dead' : ''}">
        <button type="button" class="ap-open" data-open="${p.id}" ${more}>
          <span class="ap-pic" aria-hidden="true">${avatar({ ...p, connected: here }, 'ap-av')}</span>
          <span class="ap-who"><b class="ap-name">${VL.esc(p.name)}</b> ${signs(s, p, !here)}</span>${VL.icon('chevron')}
        </button>
        <div class="ap-life">${lifeBtns(s, p, -1)}<input type="number" inputmode="numeric" enterkeyhint="done" class="ap-num" value="${p.life}" data-setlife="${p.id}" aria-label="${VL.esc(t('con.lifeOf', { name: p.name }))}">${lifeBtns(s, p, 1)}</div>
      </div>`;
  }
  const rowAttrs = (s, p, cls) => `class="ap ${cls}${VL.isDead(p, s) ? ' ap-out' : ''}" data-key="${p.id}" style="--c:${VL.hexOf(s, p)}"`;
  window.VLConsoleTabs.players.closedRow = (p) => `<div ${rowAttrs(ctx.state, p, 'ap-short')}>${shortRow(ctx.state, p)}</div>`;

  // ---------------------------------------------------------------- the opened part
  // One value with − and +. attr(d) = the attribute that sends the step, label is HTML, name says it to a screen reader.
  function stepper(name, value, step, attr, before = '') {
    const b = (d) => `<button type="button" class="mini" ${attr(d)} aria-label="${VL.esc(`${name}: ${signed(d)}`)}">${d < 0 ? '−' : '+'}</button>`;
    return `<span class="ap-step">${b(-step)}<b>${before ? `<small>${before}</small>` : ''}${value}</b>${b(step)}</span>`;
  }
  const line = (key, label, steps) => `<div class="ap-line" data-key="${key}"><span class="ap-label">${label}</span>${steps}</div>`;

  function commandHtml(s, p) {
    const others = s.players.filter((o) => o.id !== p.id);
    if (!others.length || !VL.partOn(s, 'cmd')) return '';
    const step = (o, n) => stepper(o.partner ? t('game.cmdN', { n, name: o.name }) : t('tile.cmdFrom', { name: o.name }), VL.cmdValue(p, o.id, n), 1,
      (d) => `data-cmd="${p.id}|${o.id}|${d}|${n}"`, o.partner ? `${n}:` : '');
    return `<section class="ap-part" data-key="cmd"><h4>${t('game.cmdTitle')}</h4><div class="ap-lines">${others.map((o) => line(o.id,
      `<span class="dot" style="background:${VL.hexOf(s, o)}"></span><span class="ap-from">${t('adm.cmdFrom', { name: VL.esc(o.name) })}</span>`,
      o.partner ? `<span class="ap-steps">${step(o, 1)}${step(o, 2)}</span>` : step(o, 1))).join('')}</div></section>`;
  }

  // Poison, commander tax and own counters: data-ctr = kind|player|slot or counter|step.
  function countersHtml(s, p) {
    const rows = VL.counterRows(s, p).map((r) => {
      const key = VL.esc(r.key), name = VL.counterName(r);
      return line(`${r.kind}|${key}`, `${r.kind === 'ctr' ? '' : VL.icon(r.kind)}<span class="ap-from">${VL.esc(name)}</span>`,
        stepper(name, r.value, r.step, (x) => `data-ctr="${r.kind}|${p.id}|${key}|${x}"`));
    }).join('');
    return rows ? `<section class="ap-part" data-key="ctr"><h4>${t('ctr.title')}</h4><div class="ap-lines">${rows}</div></section>` : '';
  }

  function editHtml(s, p) {
    // Colours that somebody else has are off.
    const colors = VLThemes.palette(VL.lookOf(s, p)).map((c) => {
      const taken = s.players.some((o) => o.color === c.id && o.id !== p.id);
      return `<option value="${c.id}" ${c.id === p.color ? 'selected' : ''} ${taken ? 'disabled' : ''}>${VL.esc(VL.colorName(c))}${taken ? t('taken') : ''}</option>`;
    }).join('');
    const teams = Array.from({ length: s.maxTeams }, (_, i) => `<option value="${i + 1}" ${p.team === i + 1 ? 'selected' : ''}>${t('team', { n: i + 1 })}</option>`).join('');
    const field = (key, control) => `<label class="con-field"><span>${t(key)}</span>${control}</label>`;
    return `<section class="ap-part" data-key="edit"><h4>${t('adm.edit')}</h4>
      <div class="ap-fields">
        ${field('join.name', `<input type="text" maxlength="${s.maxName}" value="${VL.esc(p.name)}" data-name="${p.id}" enterkeyhint="done" autocomplete="off">`)}
        ${field('join.color', `<select data-color="${p.id}">${colors}</select>`)}
        <div class="con-field"><span id="avl-${p.id}">${t('adm.avatar')}</span><button type="button" class="btn ap-avatar" data-avatar="${p.id}" id="avb-${p.id}" aria-labelledby="avl-${p.id} avb-${p.id}" aria-haspopup="dialog"><span class="ap-pic" aria-hidden="true">${VL.avatarPic(p.avatar)}</span><span class="truncate">${VL.esc(VL.avatarName(p.avatar))}</span></button></div>
        ${field('adm.team', `<select data-team="${p.id}"><option value="" ${p.team ? '' : 'selected'}>${t('adm.noTeam')}</option>${teams}</select>`)}
      </div>
      ${VL.partOn(s, 'cmd') ? `<div class="con-switch"><label><span>${t('adm.partner', { name: VL.esc(p.name) })}</span><input type="checkbox" role="switch" switch data-partner="${p.id}" ${p.partner ? 'checked' : ''}></label></div>` : ''}
    </section>`;
  }

  function openHtml(s, p) {
    const concede = VL.concedeLabel(p, s);
    const mark = (kind) => {
      const on = VL.holds(s, p, kind);
      return `<button type="button" class="mini mk${on ? ' on' : ''}" data-admk="${kind}|${p.id}" aria-pressed="${on}">${VL.icon(kind)}${t('mk.' + kind)}</button>`;
    };
    return `<div class="ap-body" id="apb-${p.id}" data-key="body">
        <div class="ap-col">
          <div class="ap-lives">${lifeBtns(s, p, -1, '')}${lifeBtns(s, p, 1, '')}</div>
          ${VL.markersOn(s).length ? `<div class="ap-marks">${VL.markersOn(s).map(mark).join('')}</div>` : ''}
          ${commandHtml(s, p)}
          ${countersHtml(s, p)}
        </div>
        <div class="ap-col">
          ${editHtml(s, p)}
          <div class="con-pair ap-acts">
            <button type="button" class="btn ap-device" data-key="claim" data-claim="${p.id}" title="${VL.esc(t('adm.reconnectTitle'))}">${t('adm.reconnect')}</button>
            ${concede ? `<button type="button" class="btn" data-key="concede" data-concede="${p.id}">${concede}</button>` : ''}
            ${VL.outOpen(p, s) ? `<button type="button" class="btn" data-gm-out="${p.id}|1">${t('out.gm')}</button>` : ''}
            ${p.out && VL.isDead(p, s) && !VL.gaveUp(p, s) ? `<button type="button" class="btn" data-gm-out="${p.id}|0">${t('out.back')}</button>` : ''}
            <button type="button" class="btn danger" data-key="kick" data-kick="${p.id}">${t('adm.kick')}</button>
          </div>
        </div>
      </div>`;
  }

  function rowHtml(s, p) {
    const on = open.has(p.id);
    return `<div ${rowAttrs(s, p, on ? 'ap-opened' : '')}>${shortRow(s, p, `aria-expanded="${on}"${on ? ` aria-controls="apb-${p.id}"` : ''}`)}${on ? openHtml(s, p) : ''}</div>`;
  }

  // A guest for the next game: below the players, only the way to remove it.
  function nextHtml(s, p) {
    return `<div class="ap ap-short ap-next" data-key="${p.id}" style="--c:${VL.hexOf(s, p)}"><div class="ap-row">
        <span class="ap-next-who">${avatar(p, 'ap-av')}<b class="ap-name">${VL.esc(p.name)}</b> <span class="ap-words">${VL.esc(t('con.nextGame'))}</span></span>
        <button type="button" class="btn danger" data-key="kick" data-kick="${p.id}">${t('adm.kick')}</button>
      </div></div>`;
  }

  function render(s) {
    // A row that goes away with the focus hands it to the panel.
    const hadFocus = root.contains(document.activeElement);
    const next = s.waiting || [];
    const rows = s.players.map((p) => rowHtml(s, p)).concat(next.map((p) => nextHtml(s, p))).join('');
    VLMorph(root, rows || `<p class="hint">${t('adm.noPlayers')}</p>`);
    if (hadFocus && !root.contains(document.activeElement)) panel.focus({ preventScroll: true });
  }

  const nameBtn = (id) => root.querySelector(`[data-open="${CSS.escape(id)}"]`);
  function setOpen(id, on) {
    const top = () => { const b = nameBtn(id); return b ? b.getBoundingClientRect().top : 0; };
    const was = top();
    if (on && !many.matches) open.clear();
    if (on) open.add(id); else open.delete(id);
    render(ctx.state);
    // A row above it may have closed: the pressed one stays under the finger.
    panel.scrollTop += top() - was;
    if (on) reveal(id);
  }
  // Scrolls only when hardly anything of the opened body shows: the page must not jump under the finger.
  // The body animates its height, so the full height comes from scrollHeight and the scroll waits for the animation.
  function reveal(id) {
    const el = nameBtn(id).closest('.ap');
    const head = el.querySelector('.ap-row').getBoundingClientRect();
    const body = el.querySelector('.ap-body');
    const row = el.getBoundingClientRect();
    const view = panel.getBoundingClientRect();
    if (row.top < view.top) { panel.scrollTop -= view.top - row.top + 8; return; }
    const full = body.scrollHeight;
    const shown = Math.max(0, Math.min(view.bottom, head.bottom + full) - head.bottom);
    const dy = Math.min(Math.min(160, full) - shown, head.top - view.top - 8);
    if (dy <= 0) return;
    const anims = body.getAnimations();
    const go = () => { if (open.has(id) && el.isConnected) panel.scrollBy({ top: dy, behavior: 'smooth' }); };
    if (anims.length) Promise.allSettled(anims.map((a) => a.finished)).then(go);
    else panel.scrollBy({ top: dy });
  }

  root.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const d = b.dataset;
    if (d.open) setOpen(d.open, !open.has(d.open));
    else if (d.claim) showClaim(d.claim);
    else if (d.avatar) showAvatars(d.avatar);
    else if (d.cmd) {
      const [id, fromId, delta, slot] = d.cmd.split('|');
      send('admin:cmd', { id, fromId, delta: Number(delta), slot: Number(slot) });
    } else if (d.ctr) {
      const [kind, id, key, step] = d.ctr.split('|');
      const delta = Number(step);
      send('admin:' + VL.COUNTS[kind].event, { id, delta, ...(kind === 'tax' && { slot: Number(key) }), ...(kind === 'ctr' && { counterId: key }) });
    } else if (d.admk) {
      const [kind, id] = d.admk.split('|');
      const q = player(id);
      const on = !(q && VL.holds(ctx.state, q, kind));
      if (VL.MARKERS[kind].one) send('admin:marker', { kind, id: on ? id : null });
      else send('admin:' + kind, { id, on });
    } else if (d.gmOut) {
      const [id, on] = d.gmOut.split('|');
      send('admin:out', { id, on: on === '1' });
    } else if (d.concede) {
      const p = player(d.concede);
      if (p) send('admin:concede', { id: p.id, on: !p.conceded }, p.conceded ? null : { text: t('adm.concedeQ', { name: p.name }), ok: t('concede.ok') });
    } else if (d.kick) {
      const p = player(d.kick) || (ctx.state.waiting || []).find((x) => x.id === d.kick); // a guest for the next game too
      send('admin:kick', { id: d.kick }, { text: t('adm.kickQ', { name: p ? p.name : t('player') }), ok: t('adm.kickOk') });
    }
  });
  root.addEventListener('change', (e) => {
    const { value, checked, dataset: d } = e.target;
    if (d.name) send('admin:edit', { id: d.name, name: value });
    else if (d.color) send('admin:edit', { id: d.color, color: value });
    else if (d.team) send('admin:team', { id: d.team, team: value || null });
    else if (d.partner) send('admin:partner', { id: d.partner, on: checked });
  });

  // ---------------------------------------------------------------- the avatar of a player
  const avDialog = $('avDialog');
  const avGrid = $('avGrid');
  let avFor = null;
  let avLook = ''; // the set it shows
  let avShown = ''; // what the grid shows: 100 buttons are not made again on every state
  // The pictures come after the buttons, in short slices, only for what is in view or a little outside. So the dialog
  // opens at once: names, focus and arrow keys do not wait. data-own keeps VLMorph away from them.
  const SLICE_MS = 20;
  const inView = new Set();
  let avTimer = 0;
  const picOf = (b) => b.firstElementChild;
  function drawPicture(b) {
    if (!picOf(b).firstChild) picOf(b).innerHTML = VL.avatarPic(b.dataset.pick);
  }
  function drawSlice() {
    avTimer = 0;
    const end = performance.now() + SLICE_MS;
    // From the middle of the view outwards.
    const middle = (e) => { const r = e.getBoundingClientRect(); return (r.top + r.bottom) / 2; };
    const mid = middle(avGrid);
    const far = new Map([...inView].map((b) => [b, Math.abs(middle(b) - mid)]));
    for (const b of [...inView].sort((x, y) => far.get(x) - far.get(y))) {
      inView.delete(b);
      drawPicture(b);
      if (performance.now() > end) break;
    }
    if (inView.size && avDialog.open) avTimer = setTimeout(drawSlice, 0);
  }
  const watcher = new IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries) if (isIntersecting) inView.add(target); else inView.delete(target);
    if (inView.size && !avTimer) avTimer = setTimeout(drawSlice, 0);
  }, { root: avGrid, rootMargin: '50% 0px' });
  function drawAvatars(s) {
    const p = s.players.find((o) => o.id === avFor);
    const taken = new Set(s.players.filter((o) => o.id !== avFor).map((o) => o.avatar));
    const now = JSON.stringify([I18N.lang, avLook, avFor, p.avatar, [...taken]]);
    if (now === avShown) return;
    avShown = now;
    $('avLook').innerHTML = VLThemes.ids.map((id) => `<option value="${id}"${id === avLook ? ' selected' : ''}>${VL.esc(t('look.' + id))}</option>`).join('');
    const list = VLAvatars.list.filter((a) => a.set === avLook).sort((x, y) => VL.avatarName(x).localeCompare(VL.avatarName(y)));
    const first = list.some(({ id }) => id === p.avatar) ? p.avatar : list.find(({ id }) => !taken.has(id)).id; // the grid's Tab stop
    VLMorph(avGrid, list.map(({ id }) => {
      const name = VL.avatarName(id) + (taken.has(id) ? t('taken') : '');
      const on = id === p.avatar;
      return `<button type="button" class="av-btn" data-key="${id}" data-pick="${id}" title="${VL.esc(name)}" aria-label="${VL.esc(name)}" aria-pressed="${on}" tabindex="${id === first ? 0 : -1}" ${taken.has(id) ? 'disabled' : ''}><span class="block size-full" data-own aria-hidden="true"></span></button>`;
    }).join(''));
    // Watching again reports every button once more, also the new ones.
    watcher.disconnect();
    for (const b of avGrid.children) watcher.observe(b);
  }
  function showAvatars(id) {
    const p = player(id);
    if (!p) return;
    avFor = id;
    // The set of the player's look comes first.
    avLook = VL.lookOf(ctx.state, p);
    $('avTitle').textContent = t('con.avatarOf', { name: p.name });
    drawAvatars(ctx.state);
    avDialog.showModal();
    const now = avGrid.querySelector('[aria-pressed=true]') || avGrid.querySelector('button:not(:disabled)');
    drawPicture(now);
    now.scrollIntoView({ block: 'center' });
    now.focus({ preventScroll: true });
  }
  $('avLook').onchange = (e) => { avLook = e.target.value; drawAvatars(ctx.state); avGrid.scrollTop = 0; };
  avGrid.addEventListener('click', (e) => {
    const b = e.target.closest('[data-pick]');
    if (!b || !avFor) return;
    const p = player(avFor);
    if (p && p.avatar !== b.dataset.pick) send('admin:edit', { id: avFor, avatar: b.dataset.pick });
    avDialog.close();
  });
  // The grid is one stop of the Tab key, so Cancel is near. Arrow keys move in it.
  avGrid.addEventListener('keydown', (e) => {
    const all = [...avGrid.children];
    const at = all.indexOf(document.activeElement);
    const cols = getComputedStyle(avGrid).gridTemplateColumns.split(' ').length;
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -cols, ArrowDown: cols, Home: 1, End: -1 }[e.key];
    if (at < 0 || !step) return;
    e.preventDefault();
    let to = e.key === 'Home' ? 0 : e.key === 'End' ? all.length - 1 : at + step;
    while (all[to] && all[to].disabled) to += step;
    if (!all[to]) return;
    all[at].tabIndex = -1;
    all[to].tabIndex = 0;
    all[to].focus();
  });
  $('avCancel').onclick = () => avDialog.close();
  // The event comes a moment after close(): by then the dialog may be open again.
  avDialog.addEventListener('close', () => { if (!avDialog.open) avFor = null; });
  VL.onBackdrop(avDialog, () => avDialog.close());
  socket.on('state', (s) => {
    if (!avFor) return;
    if (s.players.some((p) => p.id === avFor)) drawAvatars(s); else avDialog.close();
  });

  // ---------------------------------------------------------------- a player on a new device
  const claimModal = $('claimModal');
  let claimFor = null;
  let claimSeat = false; // for a player of this game, not for a profile
  async function showClaim(id, profile) {
    const p = profile || player(id);
    if (!p) return;
    const r = await send('admin:claimCode', profile ? { profile: id } : { id });
    if (!r || r.error) return;
    claimFor = id;
    claimSeat = !profile;
    $('claimText').textContent = t(profile ? 'claim.profileText' : 'claim.text');
    $('claimName').textContent = p.name;
    $('claimQr').innerHTML = r.svg;
    $('claimUrl').textContent = r.url;
    $('claimCode').textContent = `${r.code.slice(0, 4)}-${r.code.slice(4)}`;
    $('claimHint').textContent = t(profile ? 'claim.profileHint' : 'claim.hint', { min: r.minutes });
    if (!claimModal.open) claimModal.showModal();
  }
  ctx.showClaim = showClaim;
  // Escape and the back button close it like any <dialog>, so everything ends here.
  claimModal.addEventListener('close', () => { if (claimModal.open) return; claimFor = null; $('claimQr').innerHTML = ''; });
  claimModal.addEventListener('click', (e) => { if (e.target.closest('[data-close-claim]')) claimModal.close(); });
  VL.onBackdrop(claimModal, () => claimModal.close());
  // Close as soon as the code has been used, or if the player is gone.
  socket.on('claimed', ({ id }) => { if (id === claimFor) claimModal.close(); });
  socket.on('state', (s) => { if (claimFor && claimSeat && !s.players.some((p) => p.id === claimFor)) claimModal.close(); });

  return {
    render,
    // Opens the row of a player.
    focus(id) {
      if (!nameBtn(id)) return false;
      setOpen(id, true);
      nameBtn(id).focus({ preventScroll: true });
      return true;
    },
  };
};
