// The draw of the starting player: the names run through and stop at the one who begins. Shared by the dashboard,
// the players' phones and the table view.
// VLDraw.attach({ state, onStart, onEnd }) returns { running, seen(state), forget(), stop() }:
//   seen: called with every state. Another round with a starting player plays the draw; the first state after a
//   (re)load only remembers the round.
//   onStart, onEnd: something else (a roll, a question) can wait until the draw is over; not called by stop().
// A tap goes straight to the result, a second one closes it. Reduced motion and "Animations enabled" off: only the result.
const VLDraw = (() => {
  function overlay() {
    let ov = document.getElementById('draw');
    if (ov) return ov;
    ov = document.createElement('div');
    ov.id = 'draw';
    ov.className = 'draw hidden';
    ov.setAttribute('aria-live', 'polite');
    ov.innerHTML = '<div class="draw-inner"><div class="draw-label"></div><div id="drawName" class="draw-name"></div></div>';
    document.body.appendChild(ov);
    return ov;
  }

  function attach({ state, onStart = () => {}, onEnd = () => {} }) {
    const ov = overlay();
    const label = ov.querySelector('.draw-label');
    const nameEl = document.getElementById('drawName');
    let round = null;
    let timer = null;
    let result = null; // shows the starting player at once, null when that is done
    let running = false;

    function stop() {
      clearTimeout(timer);
      running = false;
      result = null;
      ov.classList.add('hidden');
    }
    function end() { stop(); onEnd(); }

    function play() {
      const st = state();
      const players = st.players.slice();
      const winner = players.find((p) => p.id === st.startPlayerId);
      if (!winner) return;
      clearTimeout(timer);
      running = true;
      onStart();
      const show = (p) => {
        nameEl.innerHTML = `<span class="win-av">${VL.avatarSvg(st, p)}</span><span class="draw-text">${VL.esc(p.name)}</span>`;
        nameEl.style.setProperty('--c', VL.hexOf(st, p));
      };
      result = () => {
        clearTimeout(timer);
        result = null;
        show(winner);
        ov.classList.add('done');
        label.textContent = I18N.t('draw.starts');
        timer = setTimeout(end, 3200);
      };
      ov.classList.remove('hidden', 'done');
      label.textContent = I18N.t('draw.who');
      const reduced = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (st.settings.animations === false || reduced || players.length < 2) return void result();
      let i = Math.floor(Math.random() * players.length);
      let delay = 60;
      const step = () => {
        if (delay > 380 && players[i % players.length].id === winner.id) return void result();
        i++;
        show(players[i % players.length]);
        delay = Math.min(450, delay * 1.13);
        timer = setTimeout(step, delay);
      };
      step();
    }

    ov.addEventListener('click', () => { if (result) result(); else if (running) end(); });
    return {
      get running() { return running; },
      seen(st) {
        const before = round;
        round = st.round;
        if (st.phase !== 'running') { if (running) stop(); return; }
        if (before !== null && before !== round && st.startPlayerId) play();
      },
      forget() { round = null; },
      stop,
    };
  }
  return { attach };
})();
