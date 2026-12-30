// The big dice and coin picture of a roll, shared by the dashboard, the players' phones and the table view.
// VLRoll.attach({ state, offset, busy, light }) returns { seen(roll), hide(), flush() }:
//   state(): the current state, offset(): server time - local time, busy(): true while something else
//   (the start-player draw) holds the screen; a roll that comes in then is shown by flush().
//   light: the page stays visible behind the picture and can be used, and the result is shown for a shorter time.
// A roll is animated once, when its id is newer than the last one this page has seen. The first state after a
// (re)load only remembers the id. A roll older than 5 s (e.g. a restored session) is not animated.
// Reduced motion and "Animations enabled" off: only the result. The picture does not take taps.
const VLRoll = (() => {
  function overlay() {
    let ov = document.getElementById('rollOv');
    if (ov) return ov;
    ov = document.createElement('div');
    ov.id = 'rollOv';
    ov.className = 'roll-ov hidden';
    ov.setAttribute('aria-live', 'polite');
    ov.innerHTML = '<div class="roll-in"><div id="rollPic"></div><div id="rollResult" class="roll-result"></div><div id="rollBy" class="roll-by"></div></div>';
    document.body.appendChild(ov);
    return ov;
  }

  function attach({ state, offset, busy = () => false, light = false }) {
    let lastId = null;
    let run = 0;
    let pending = null;
    const ov = overlay();
    ov.classList.toggle('light', light);
    const $ = (id) => document.getElementById(id);

    function play(roll) {
      const mine = ++run;
      const st = state();
      const txt = VL.rollText(st, roll);
      const reduced = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
      const still = st.settings.animations === false || reduced;
      $('rollPic').innerHTML = VL.rollPicture(roll, still ? '' : 'toss');
      const done = () => {
        $('rollResult').textContent = txt.result;
        $('rollBy').innerHTML = txt.byHtml;
        ov.classList.add('done');
        setTimeout(() => { if (mine === run) ov.classList.add('hidden'); }, light ? 1500 : 3000);
      };
      ov.classList.remove('hidden', 'done');
      if (still) { done(); return; }
      $('rollBy').textContent = '';
      $('rollResult').textContent = '';
      setTimeout(() => { if (mine === run) done(); }, VL.ROLL_SPIN_MS); // as long as the toss in styles/roll.css
    }

    return {
      seen(roll) {
        const id = roll ? roll.id : 0;
        if (lastId === null) { lastId = id; return; }
        if (!roll || id <= lastId) { if (id < lastId) lastId = id; return; } // id lower: new session
        lastId = id;
        if (Date.now() + offset() - roll.at > 5000) return;
        if (busy()) pending = roll; else play(roll);
      },
      // A roll made while the page was offline is not replayed.
      forget() { lastId = null; },
      hide() { run += 1; pending = null; ov.classList.add('hidden'); },
      // Cancels what runs (a draw starts) but keeps what waits.
      stop() { run += 1; ov.classList.add('hidden'); },
      flush() {
        const r = pending;
        pending = null;
        if (r && Date.now() + offset() - r.at <= 5000) play(r);
      },
      drop() { pending = null; },
    };
  }
  return { attach };
})();
