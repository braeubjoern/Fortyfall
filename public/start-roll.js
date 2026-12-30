// Every player rolls a d20 for the start of the game. All dice stay in view, in the colour of their player, until the
// one who begins is known. Shared by the dashboard, the players' phones and the table view. Styles: styles/start-roll.css.
// VLStartRoll.attach({ box, state, offset, mine, only, roll, leave, onEnd }) returns { running, sync(), stop() }:
//   box: the panel it belongs to, without it the whole page. mine(): the player who rolls here, null on the dashboard.
//   only: just the die of mine(). roll(cb): sends the roll. leave: adds a button to leave the game.
//   sync: called with every state; what is shown comes from the state and the time alone, also after a reload.
//   onEnd: the view has closed; not called by stop().
// A tap on the result closes it. Reduced motion and "Animations enabled" off: the dice do not turn.
const VLStartRoll = (() => {
  function attach({ box, state, offset, mine, only = false, roll, leave = null, onEnd = () => {} }) {
    const root = document.createElement('div');
    root.className = 'start-roll hidden' + (box ? ' in-seat' : '');
    root.innerHTML = '<div class="sr-in"><div class="sr-label"></div><div class="sr-dice"></div><div class="sr-acts">' +
      '<button type="button" class="btn primary sr-btn"></button>' +
      '<button type="button" class="btn sr-leave" data-act="leave"></button>' +
      '</div></div>';
    (box || document.body).appendChild(root);
    const label = root.querySelector('.sr-label');
    label.setAttribute('aria-live', 'polite');
    const dice = root.querySelector('.sr-dice');
    const btn = root.querySelector('.sr-btn');
    const leaveBtn = root.querySelector('.sr-leave');
    if (leave) {
      leaveBtn.addEventListener('click', () => leave());
    } else {
      leaveBtn.remove();
    }

    let timer = null;    // the 100 ms loop while the view is open
    let waiting = false; // the roll has been sent, the answer is not there yet
    let closed = null;   // the doneAt of a result the user closed by tapping

    // no animations: the setting is off or the system asks for less motion
    function spinOf(st) {
      return VL.noMotion(st) ? 0 : VL.ROLL_SPIN_MS;
    }

    function nameOf(st, id) {
      const p = st.players.find((x) => x.id === id);
      return p ? p.name : id;
    }

    function lastAtOf(sr) {
      let last = 0;
      for (const id of Object.keys(sr.rolls)) last = Math.max(last, sr.rolls[id].at);
      return last;
    }

    function sync() {
      const st = state();
      const sr = st && st.startRoll;
      const spin = st ? spinOf(st) : 0;
      const now = Date.now() + offset();
      const open = !!st && st.phase === 'running' && !!sr;
      // hide when there is nothing to show, the result has been on screen long enough, or it was closed
      const gone = !open || (sr.doneAt !== null && now >= sr.doneAt + spin + 3200) || (sr.doneAt !== null && closed === sr.doneAt);
      if (gone) {
        if (!root.classList.contains('hidden')) {
          root.classList.add('hidden');
          clearInterval(timer);
          timer = null;
          onEnd();
        }
        return;
      }

      const lastAt = lastAtOf(sr);
      const turning = now < lastAt + spin;
      const done = sr.doneAt !== null && !turning;
      const tieShown = sr.tie && sr.doneAt === null && now >= sr.since + spin;
      const me = mine();
      const canRoll = !!me && sr.doneAt === null && sr.open.includes(me.id) && (!sr.tie || now >= sr.since + spin);

      root.classList.remove('hidden');
      root.classList.toggle('done', done);
      if (done) {
        label.textContent = I18N.t('draw.starts') + ' ' + nameOf(st, st.startPlayerId);
      } else if (tieShown) {
        label.textContent = I18N.t('start.tie', { names: sr.among.map((id) => nameOf(st, id)).join(', ') });
      } else {
        label.textContent = I18N.t('draw.who');
      }

      // the cells in the order of state.players, or only the die of mine() when only
      const shown = only ? (me ? [me] : []) : st.players;
      const keep = new Set(shown.map((p) => p.id));
      for (const el of Array.from(dice.querySelectorAll('.sr-cell'))) {
        if (!keep.has(el.dataset.pid)) el.remove();
      }
      // Moving a cell in the page would start its animation again: only when it is not in its place.
      shown.forEach((p, i) => {
        const el = updateCell(st, p, sr, spin, now, done, tieShown);
        if (dice.children[i] !== el) dice.insertBefore(el, dice.children[i] || null);
      });
      dice.style.setProperty('--n', shown.length);

      // The language can change with a state.
      if (btn.dataset.text !== I18N.t('start.roll')) {
        btn.dataset.text = I18N.t('start.roll');
        btn.innerHTML = VL.icon('d20') + '<span>' + VL.esc(btn.dataset.text) + '</span>';
      }
      if (leave) leaveBtn.textContent = I18N.t('game.leave');
      btn.classList.toggle('hidden', !(canRoll && !waiting));
      if (leave) leaveBtn.classList.toggle('hidden', sr.doneAt !== null);

      if (!timer) timer = setInterval(sync, 100);
    }

    // one cell per player, kept between sync() calls
    function updateCell(st, p, sr, spin, now, done, tieShown) {
      let el = dice.querySelector('.sr-cell[data-pid="' + p.id + '"]');
      if (!el) {
        el = document.createElement('div');
        el.className = 'sr-cell';
        el.dataset.pid = p.id;
        el.innerHTML = '<div class="sr-die"></div><div class="sr-name"></div>';
      }
      const hex = VL.hexOf(st, p);
      el.style.setProperty('--c', hex);
      el.style.setProperty('--t', VL.textOn(hex));
      el.querySelector('.sr-name').textContent = p.name;
      const r = sr.rolls[p.id];
      const die = el.querySelector('.sr-die');
      const key = r ? String(r.at) : '';
      // only replace the die when its roll changes, so a toss is never restarted
      if (die.dataset.at !== key) {
        die.dataset.at = key;
        die.innerHTML = r
          ? VL.dieHtml('d20', r.result, now < r.at + spin ? 'toss' : '')
          : '<span class="sr-empty">' + VL.icon('d20') + '</span>';
      }
      // once the roll has stopped, the result is announced to screen readers
      if (r && now >= r.at + spin) {
        el.setAttribute('role', 'img');
        el.setAttribute('aria-label', p.name + ': ' + r.result);
      } else {
        el.removeAttribute('role');
        el.removeAttribute('aria-label');
      }
      const winner = st.startPlayerId === p.id;
      el.classList.toggle('win', done && winner);
      el.classList.toggle('out', (done && !winner) || (tieShown && !sr.among.includes(p.id)));
      el.classList.toggle('again', tieShown && sr.open.includes(p.id));
      return el;
    }

    btn.addEventListener('click', () => {
      if (waiting) return;
      waiting = true;
      VL.buzz();
      roll(() => { waiting = false; sync(); });
    });

    // a click on the result closes this view
    root.addEventListener('click', () => {
      const st = state();
      if (root.classList.contains('done') && st && st.startRoll) {
        closed = st.startRoll.doneAt;
        sync();
      }
    });

    return {
      get running() { return !root.classList.contains('hidden'); },
      sync,
      stop() {
        clearInterval(timer);
        timer = null;
        root.classList.add('hidden');
      },
    };
  }

  return { attach };
})();
