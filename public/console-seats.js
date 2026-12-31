// Console, tab Seats: the table editor (who sits where), and the order of the turns. console.js handles data-turn.
//   VLConsoleTabs.seats.order(state)   the list with the order of the turns, also for the tab Game
//   VLConsoleTabs.seats.issue(state)   the line with what a player reported about the order, or ''
// A seat moves by dragging it, or with the arrow keys. A free player is seated by dragging it onto a seat, or a click, Enter or Space picks a player and then a seat.
window.VLConsoleTabs = window.VLConsoleTabs || {};
window.VLConsoleTabs.seats = (ctx) => {
  const { $, t, send, word } = ctx;
  const STEP = 0.02; // an arrow key moves a seat this far,
  const KEYS_MS = 400; // and the server hears of it this long after the last one
  const tbl = $('tbl');
  let picked = null; // id of the player picked for placing
  let drag = null; // the seat that is being moved
  let chip = null; // the free player that is being dragged to a seat
  let keyed = null; // { i, x, y, n, timer }: a seat moved by keys, the server does not know its place yet
  $('tblHint').setAttribute('aria-live', 'polite');
  const show = (el, on) => el.classList.toggle('hidden', !on);
  const redraw = () => render(ctx.state);

  window.VLConsoleTabs.seats.order = (s) => {
    const tn = s.turn;
    const confirm = tn.status === 'confirm';
    const name = (id) => VL.nameHtml(s, id);
    // A word says what a sign would only hint at.
    const mark = (done, now) => (done ? word('pturn.confirmed').replace(/[.\s]+$/, '') : !now ? '' : confirm ? t('atk.waiting') : word('tile.turn'));
    return `<ol class="order">${tn.order.map((id, i) => {
      const now = i === (confirm ? tn.confirmed : tn.active);
      const done = confirm && i < tn.confirmed;
      return `<li data-key="${id}" class="${done ? 'done' : now ? 'now' : ''}"><span>${name(id)}</span><b>${mark(done, now)}</b></li>`;
    }).join('')}</ol>`;
  };
  window.VLConsoleTabs.seats.issue = (s) => {
    const x = s.turn.issue;
    return x ? `<p class="warn">${VL.icon('warn')}<span>${VL.esc(t(x.after ? 'turnp.issueAfter' : 'turnp.issue', { by: x.by, after: x.after }))}</span></p>` : '';
  };

  // Seat position inside the table box; a seat never sticks out over the edge (half a seat + its number).
  const seatX = (x) => `clamp(var(--seat-w) / 2 + 0.4rem, ${x * 100}%, 100% - var(--seat-w) / 2 - 0.2rem)`;
  const seatY = (y) => `clamp(2.2rem, ${y * 100}%, calc(100% - 1.8rem))`;

  function render(s) {
    if (drag || chip) return; // don't pull the seat away under the finger
    if (keyed && keyed.n !== s.table.seats.length) { clearTimeout(keyed.timer); keyed = null; } // other seats now
    if (picked && !s.players.some((p) => p.id === picked)) picked = null;
    const { table, players, turn } = s;
    const running = s.phase === 'running';
    const number = {};
    VL.seatOrder(table).forEach((x, i) => { number[x.index] = i + 1; });
    const active = VL.activePlayer(s);
    tbl.className = `tbl shape-${table.shape}${table.seats.length > 6 ? ' many' : ''}`;
    VLSet($('tblShape'), 'value', table.shape);
    VLMorph(tbl, `<div class="tbl-top" data-key="top"><span>${word('tbl.clockwise')} ${VL.icon('turn-seat')}</span></div>` + table.seats.map((x, i) => {
      const p = x.pid && players.find((o) => o.id === x.pid);
      const hex = p ? VL.hexOf(s, p) : '';
      const on = !!p && p.id === picked;
      const starts = !!p && p.id === s.startPlayerId && running;
      const team = !!p && VL.teamOf(p, s) ? t('team', { n: p.team }) : ''; // shared life: the team beside the name
      const at = keyed && keyed.i === i ? keyed : x;
      const cls = ['seat', p ? 'taken' : 'empty', on ? 'sel' : '', p && active && p.id === active.id ? 'active' : ''].filter(Boolean).join(' ');
      return `<button type="button" class="${cls}" data-key="${i}" data-seat="${i}" aria-pressed="${on}" aria-describedby="seatKeys"
          aria-label="${VL.esc(p ? t('con.seat', { n: number[i], name: p.name }) + (starts ? `, ${t('tile.start')}` : '') + (team ? `, ${team}` : '') : t('con.seatFree', { n: number[i] }))}"
          style="left:${seatX(at.x)};top:${seatY(at.y)};${p ? `background:${hex};color:${VL.textOn(hex)}` : ''}">
        <span class="seat-no">${number[i]}</span>
        <span class="seat-name">${p ? VL.esc(p.name) : t('tbl.free')}</span>
        ${team ? `<span class="seat-team">${VL.esc(team)}</span>` : ''}
        ${starts ? `<span class="seat-start">${t('tile.start')}</span>` : ''}
      </button>`;
    }).join(''));

    const seated = new Set(table.seats.map((x) => x.pid));
    const free = players.filter((p) => !seated.has(p.id));
    VLMorph($('tblFree'), !players.length ? '' : free.length
      ? `<div class="tbl-free-title">${t('tbl.noSeat')}</div>` + free.map((p) => {
        const hex = VL.hexOf(s, p);
        const team = VL.teamOf(p, s) ? ` <small>${VL.esc(t('team', { n: p.team }))}</small>` : '';
        return `<button type="button" class="free-chip ${p.id === picked ? 'sel' : ''}" data-key="${p.id}" data-free="${p.id}" aria-pressed="${p.id === picked}" style="background:${hex};color:${VL.textOn(hex)}">${VL.esc(p.name)}${team}</button>`;
      }).join('')
      : `<div class="tbl-ok">${t('tbl.allSeated')}</div>`);

    const sel = picked && players.find((p) => p.id === picked);
    VLMorph($('tblHint'), sel ? `${t('tbl.selected', { name: VL.esc(sel.name) })}
      ${seated.has(picked) ? `<button type="button" class="btn" id="tblUnseat">${t('tbl.unseat')}</button>` : ''}` : '');

    // The turns: fix the order first, then see it.
    const turns = running && VL.turnsOn(s) && !VL.winner(s);
    const complete = VL.seatingComplete(s);
    const seating = turns && turn.status === 'seating';
    show($('seatFix'), seating);
    VLMorph($('seatFix'), seating ? `${window.VLConsoleTabs.seats.issue(s)}
      <button type="button" class="btn primary" data-turn="fixOrder" ${complete ? '' : 'disabled'}>${t('turnp.fix')}</button>
      <p class="hint">${t(complete ? 'turnp.check' : 'turnp.seatAll')}</p>` : '');
    const ordered = turns && ['confirm', 'running'].includes(turn.status);
    VLMorph($('seatOrder'), ordered ? window.VLConsoleTabs.seats.order(s)
      + (turn.status === 'confirm' ? `<button type="button" class="btn" data-turn="skipConfirm">${t('turnp.skip')}</button>` : '') : '');
    show($('seatReconfirm'), turns && turn.status === 'running');
    $('seatReconfirm').disabled = !complete;
  }

  function clickSeat(i) {
    const seat = ctx.state.table.seats[i];
    if (!seat) return;
    if (picked) {
      if (seat.pid !== picked) send('admin:seat', { seat: i, pid: picked });
      picked = null;
    } else if (seat.pid) picked = seat.pid;
    redraw();
  }

  // Arrow keys move the seat that has the focus. It is sent once they rest.
  function sendKeyed() {
    if (!keyed) return;
    const k = keyed;
    clearTimeout(k.timer);
    send('admin:seatPos', { seat: k.i, x: k.x, y: k.y }).then(() => { if (keyed === k) { keyed = null; redraw(); } });
  }
  // Without an answer the seat goes back to the place the server knows.
  ctx.socket.on('disconnect', () => {
    if (!keyed) return;
    clearTimeout(keyed.timer);
    keyed = null;
    redraw();
  });
  tbl.addEventListener('keydown', (e) => {
    const dir = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    const el = e.target.closest('.seat');
    if (!dir || !el || drag || e.ctrlKey || e.altKey || e.metaKey) return;
    e.preventDefault(); // the panel does not scroll
    const i = Number(el.dataset.seat);
    if (keyed && keyed.i !== i) sendKeyed();
    const from = keyed && keyed.i === i ? keyed : ctx.state.table.seats[i];
    const to = (v, d) => Math.min(0.97, Math.max(0.03, Math.round((v + d * STEP) * 1000) / 1000));
    if (keyed) clearTimeout(keyed.timer);
    keyed = { i, x: to(from.x, dir[0]), y: to(from.y, dir[1]), n: ctx.state.table.seats.length, timer: setTimeout(sendKeyed, KEYS_MS) };
    redraw();
  });
  // Escape drops the pick. The focus stays with the player it was about.
  $('tabSeats').addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !picked) return;
    const pid = picked;
    const lost = e.target.id === 'tblUnseat';
    picked = null;
    redraw();
    if (lost) focusPlayer(pid);
  });
  function focusPlayer(pid) {
    const i = ctx.state.table.seats.findIndex((x) => x.pid === pid);
    const el = tbl.querySelector(`[data-seat="${i}"]`);
    if (el) el.focus({ preventScroll: true });
  }

  // Moving a seat. A press without a move picks the seat, see up().
  tbl.addEventListener('pointerdown', (e) => {
    const el = e.target.closest('.seat');
    if (!el || e.button !== 0 || drag) return;
    dragged = false;
    drag = { el, i: Number(el.dataset.seat), id: e.pointerId, x0: e.clientX, y0: e.clientY, moved: false };
    el.setPointerCapture(e.pointerId);
  });
  tbl.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    if (!drag.moved && Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) < 5) return;
    drag.moved = true;
    drag.el.classList.add('dragging');
    const r = tbl.getBoundingClientRect();
    drag.x = Math.min(0.97, Math.max(0.03, (e.clientX - r.left) / r.width));
    drag.y = Math.min(0.97, Math.max(0.03, (e.clientY - r.top) / r.height));
    drag.el.style.left = seatX(drag.x);
    drag.el.style.top = seatY(drag.y);
  });
  let dragged = false; // the click after a move is not a click on the seat
  const up = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag;
    dragged = d.moved;
    drag = null;
    d.el.classList.remove('dragging');
    const back = () => {
      const x = ctx.state.table.seats[d.i];
      if (x) { d.el.style.left = seatX(x.x); d.el.style.top = seatY(x.y); }
    };
    if (d.moved && e.type === 'pointerup') send('admin:seatPos', { seat: d.i, x: d.x, y: d.y }).then((r) => { if (!r || !r.ok) back(); });
    else if (d.moved) back();
    redraw(); // what came in meanwhile
  };
  tbl.addEventListener('pointerup', up);
  tbl.addEventListener('pointercancel', up);
  tbl.addEventListener('click', (e) => {
    const el = e.target.closest('.seat');
    const was = dragged;
    dragged = false;
    if (el && (!was || e.detail === 0)) clickSeat(Number(el.dataset.seat));
  });

  // Dragging a free player onto a seat. A press without a move picks the player (click).
  let chipMoved = false; // the click after a move is not a click on the player
  const seatAt = (x, y) => document.elementsFromPoint(x, y).find((el) => el.matches('.seat')) || null;
  const aim = (seat) => {
    if (chip.seat === seat) return;
    if (chip.seat) chip.seat.classList.remove('drop');
    if (seat) seat.classList.add('drop');
    chip.seat = seat;
  };
  $('tblFree').addEventListener('pointerdown', (e) => {
    const el = e.target.closest('.free-chip');
    if (!el || e.button !== 0 || chip) return;
    chipMoved = false;
    chip = { el, pid: el.dataset.free, id: e.pointerId, x0: e.clientX, y0: e.clientY, moved: false, seat: null };
    el.setPointerCapture(e.pointerId);
  });
  $('tblFree').addEventListener('pointermove', (e) => {
    if (!chip || e.pointerId !== chip.id) return;
    const [dx, dy] = [e.clientX - chip.x0, e.clientY - chip.y0];
    if (!chip.moved && Math.hypot(dx, dy) < 5) return;
    chip.moved = true;
    chip.el.classList.add('dragging');
    chip.el.style.transform = `translate(${dx}px, ${dy}px)`;
    aim(seatAt(e.clientX, e.clientY));
  });
  const drop = (e) => {
    if (!chip || e.pointerId !== chip.id) return;
    const c = chip;
    const seat = c.seat;
    aim(null);
    chip = null;
    chipMoved = c.moved;
    c.el.classList.remove('dragging');
    c.el.style.transform = '';
    if (c.moved && seat && e.type === 'pointerup') {
      picked = null;
      send('admin:seat', { seat: Number(seat.dataset.seat), pid: c.pid });
    }
    redraw(); // what came in meanwhile
  };
  $('tblFree').addEventListener('pointerup', drop);
  $('tblFree').addEventListener('pointercancel', drop);

  $('tabSeats').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const was = chipMoved;
    chipMoved = false;
    if (was && b.dataset.free && e.detail !== 0) return;
    if (b.dataset.free) { picked = picked === b.dataset.free ? null : b.dataset.free; redraw(); }
    else if (b.id === 'tblUnseat') {
      const i = ctx.state.table.seats.findIndex((x) => x.pid === picked);
      focusPlayer(picked); // the button goes away
      picked = null;
      if (i >= 0) send('admin:seat', { seat: i, pid: null });
      redraw();
    } else if (b.id === 'tblAuto') send('admin:table', { action: 'autofill' });
    else if (b.id === 'tblRelayout') send('admin:table', { action: 'relayout' });
    else if (b.id === 'tblClear') send('admin:table', { action: 'clear' }, { text: t('tbl.clearQ'), ok: t('tbl.clearOk') });
    else if (b.id === 'seatReconfirm') send('admin:turn', { action: 'fixOrder' }, { text: t('turnp.reconfirmQ'), danger: false });
  });
  $('tblShape').addEventListener('change', (e) => send('admin:table', { shape: e.target.value }));

  return { render };
};
