// One player on this device, without any drawing: the login, and what the player does in the game (attack, block,
// damage to each opponent, undo, conceding). The player page (play.js) has one, the shared table (table.js) one per panel.
// Both draw the forms kept here in their own way and pass on the taps on the buttons that VL's markup made.
//
// o: socket, tokenKey, state() the latest state, now() the server's time, redraw(rebuild) after a form changed (rebuild:
// a button was switched off by hand, so the markup has to be made anew), say(text) shows an error for a moment,
// ask(text, options) a question as in dialog.js, onForget() and onConcede() for what the page itself has to reset.
const VLSeat = (o) => {
  const buzz = VL.buzz;
  const fail = (r) => I18N.err(r || { error: 'err.notPossible' });
  const s = {
    socket: o.socket,
    tokenKey: o.tokenKey,
    myId: null,
    helloDone: false,
    restore: false, // the last state offered to restore an old game
    notice: null, // { title, text, params }
    undone: 0, // time of the entry undone last
    cancelAsked: 0, // this player's attacks whose defender asks to cancel

    me: () => { const st = o.state(); return (st && s.myId && st.players.find((p) => p.id === s.myId)) || null; },
    // The own entry while this login waits for the next game, else null.
    waiting() { const st = o.state(); return (st && s.myId && (st.waiting || []).find((p) => p.id === s.myId)) || null; },

    // ---------- login
    hello() {
      let token = null;
      try { token = localStorage.getItem(s.tokenKey); } catch {}
      s.socket.emit('player:hello', { token, device: VLShared.device() }, (r) => {
        if (r.ok) s.myId = r.id;
        else if (r.pending) s.myId = null; // keep the login until the game master has decided
        else { s.myId = null; s.dropToken(); }
        s.helloDone = true;
        o.redraw();
      });
    },
    loggedIn(id, token) {
      s.myId = id;
      try { localStorage.setItem(s.tokenKey, token); } catch {}
    },
    dropToken() { try { localStorage.removeItem(s.tokenKey); } catch {} },
    forget() {
      s.myId = null;
      s.dropToken();
      s.reset();
      if (o.onForget) o.onForget();
    },
    // What a new state means for the login; before it is drawn.
    seen(st) {
      // Session just restored or replaced: "connecting" until this player has logged in again.
      if (s.restore && !st.restore) s.helloDone = false;
      s.restore = !!st.restore;
      if (st.restore) s.myId = null; // server restarted: keep the login, wait for the game master
      else if (s.myId && !st.players.some((p) => p.id === s.myId) && !(st.waiting || []).some((p) => p.id === s.myId)) s.forget();
    },

    // ---------- the forms. null = closed; blkAttack: the open attack the dialog shows
    reset() {
      s.atkForm = null;
      s.drnForm = null;
      s.blkForm = { id: null };
      s.blkAttack = null;
      s.blkBusy = false; // a confirm is on its way
      s.blkFresh = false; // the dialog shows a new attack
      s.blkUndo = false; // the dialog has its own Undo
    },
    attackOn: () => { const st = o.state(); return !!st && VL.partOn(st, 'attack') && st.phase === 'running'; },
    // Eliminated players and a finished game take no part (the server refuses and drops their attacks).
    canAttack: (p) => s.attackOn() && !!p && !VL.winner(o.state()) && !VL.isDead(p, o.state()),
    // Brings the forms into range for the latest state. Call it before drawing them.
    sync(p) {
      const st = o.state();
      const on = s.attackOn() && !!p;
      // A new request to cancel one of this player's attacks: buzz once.
      const asked = on ? VL.attacksBy(st, p.id).filter((a) => a.cancel).length : 0;
      if (asked > s.cancelAsked) buzz([80, 60, 80]);
      s.cancelAsked = asked;
      if (!s.canAttack(p)) { s.atkForm = null; s.atkCombat = false; }
      if (s.atkForm) s.atkForm = VL.attackForm(st, p, s.atkForm);
      if (!p || !VL.canDrain(p, st)) s.drnForm = null;
      if (s.drnForm) s.drnForm = VL.drainForm(s.drnForm);
      // The dialog: open attacks on this player, oldest first.
      const at = (on && VL.attacksOn(st, p.id)[0]) || null;
      s.blkAttack = at;
      if (!at) { s.blkForm = { id: null }; s.blkBusy = false; return; }
      if (s.blkForm.id !== at.id) { s.blkForm = { id: at.id }; s.blkBusy = false; s.blkFresh = true; buzz([80, 60, 80]); }
      s.blkForm = { ...VL.blockForm(at, s.blkForm), id: at.id };
      s.blkUndo = !!s.undoEntry(p);
    },

    // ---------- taps: d = the data-* of the button b
    // On the own turn the attack starts the combat phase: the turn timer waits while the player chooses.
    openAttack() {
      buzz();
      const st = o.state();
      const t = st.turn;
      if (VL.canPause(st) && !VL.inCombat(st) && t.status === 'running' && t.order[t.active] === s.myId) {
        s.atkCombat = true;
        s.socket.emit('player:combat', { on: true }, () => {});
      }
      s.atkForm = {};
      o.redraw(true);
    },
    openDrain() { buzz(); s.drnForm = {}; o.redraw(true); },
    closeForms() {
      // Nothing sent: the timer goes on, unless combat had started before.
      if (s.atkForm && s.atkCombat) s.socket.emit('player:combat', { on: false }, () => {});
      s.atkCombat = false;
      s.atkForm = null;
      s.drnForm = null;
      o.redraw();
    },
    attackTap(b) {
      const d = b.dataset;
      if (d.atkAct === 'withdraw' || d.atkAct === 'keep') {
        buzz();
        b.disabled = true;
        s.socket.emit(d.atkAct === 'keep' ? 'player:attackKeep' : 'player:attackWithdraw', { id: d.id }, (r) => {
          if ((r && r.ok) || VL.attackGone(o.state(), r, d.id)) return;
          b.disabled = false;
          o.say(fail(r));
        });
        return;
      }
      const form = s.atkForm;
      if (!form) return;
      buzz();
      if (d.atkTo) form.to = d.atkTo;
      else if (d.atk) form[d.atk] = VL.stepTo(form[d.atk], d);
      else if (d.atkSlot) form.slot = Number(d.atkSlot);
      else if (d.atkAct === 'cancel') return void s.closeForms();
      else if (d.atkAct === 'send') {
        b.disabled = true;
        s.socket.emit('player:attack', { to: form.to, dmg: form.dmg, cmd: form.cmd, slot: form.slot }, (r) => {
          if (r && r.ok) { s.atkForm = null; s.atkCombat = false; }
          else if (s.atkForm) s.atkForm.err = fail(r);
          o.redraw(true);
        });
        return;
      }
      form.err = '';
      o.redraw();
    },
    blockTap(b) {
      const d = b.dataset;
      const form = s.blkForm;
      if (!form.id) return;
      buzz();
      if (d.blk) { form[d.blk] = VL.stepTo(form[d.blk], d); form.err = ''; return void o.redraw(); }
      if (d.blkAct === 'undo') return void s.undo();
      if (d.blkAct === 'all') { form.block = form.blockCmd = VL.ATTACK_MAX; form.err = ''; return void o.redraw(); } // capped by VL.blockForm
      const id = form.id;
      if (d.blkAct === 'cancel') {
        b.disabled = true;
        s.socket.emit('player:attackCancel', { id }, (r) => {
          // Stays disabled when it worked: the state with the request arrives.
          if ((r && r.ok) || VL.attackGone(o.state(), r, id)) return;
          if (s.blkForm.id === id) s.blkForm.err = fail(r);
          o.redraw(true);
        });
      } else if (d.blkAct === 'confirm') {
        s.blkBusy = true;
        b.disabled = true;
        s.socket.emit('player:block', { id, block: form.block, blockCmd: form.blockCmd }, (r) => {
          if (r && r.ok) return; // stays disabled until the state without this attack arrives
          s.blkBusy = false;
          if (s.blkForm.id === id) s.blkForm.err = fail(r);
          o.redraw();
        });
      }
    },
    drainTap(b) {
      const form = s.drnForm;
      if (!form) return;
      buzz();
      if (VL.drainTap(form, b.dataset)) return void o.redraw();
      if (b.dataset.drnAct === 'cancel') return void s.closeForms();
      b.disabled = true;
      s.socket.emit('player:drain', { n: form.n, gain: form.gain }, (r) => {
        if (r && r.ok) s.drnForm = null;
        else if (s.drnForm) s.drnForm.err = fail(r);
        o.redraw(true);
      });
    },

    // "Undo" for 8 s after the player's own change: the entry it would take back, or null.
    undoEntry: (p) => (p && o.state().phase === 'running' ? VL.undoEntry(o.state(), p.id, o.now(), s.undone) : null),
    undo() {
      const e = s.undoEntry(s.me());
      buzz();
      s.socket.emit('player:undo', {}, (r) => {
        if (r && r.ok) { if (e) s.undone = e.at; o.say(''); } else o.say(I18N.err(r));
        o.redraw();
      });
    },
    async concede() {
      const p = s.me();
      if (!p) return;
      const on = !p.conceded;
      if (on && !(await o.ask(I18N.t(VL.concedeQuestion(p, o.state())), { ok: I18N.t('concede.ok') }))) return;
      if (o.onConcede) o.onConcede();
      s.socket.emit('player:concede', { on }, (r) => { if (!(r && r.ok)) o.say(I18N.err(r)); });
    },
    // The buttons of VL.countersHtml.
    async counterTap(b) {
      if (!b.classList.contains('ctr-del')) {
        buzz();
        return void s.socket.emit(...VL.counterEvent(b), () => {});
      }
      const c = ((s.me() || {}).counters || []).find((x) => x.id === b.dataset.id);
      if (c && (await o.ask(I18N.t('ctr.removeQ', { name: c.name }), { ok: I18N.t('ctr.remove') }))) s.socket.emit('player:counterRemove', { id: c.id }, () => {});
    },
    markerTap(b) { buzz(); s.socket.emit(...VL.markerEvent(b), () => {}); },
    cmdTap(b) { buzz(); s.socket.emit('player:cmd', { fromId: b.dataset.from, slot: Number(b.dataset.slot || 1), delta: Number(b.dataset.d) }); },
    lifeTap(b) { buzz(); s.socket.emit('player:life', { delta: Number(b.dataset.d) }); },
    partner(on) { buzz(); s.socket.emit('player:partner', { on }, () => {}); },
    // The answer to "is this the right order?".
    async confirmOrder(ok) {
      if (ok) buzz(20);
      else if (!(await o.ask(I18N.t('confirm.noQ'), { ok: I18N.t('confirm.noOk'), danger: false }))) return;
      s.socket.emit('player:confirmOrder', { ok }, () => {});
    },
  };
  s.reset();
  s.socket.on('replaced', () => {
    s.forget();
    s.notice = { title: 'notice.replacedTitle', text: 'notice.replacedText' };
    o.redraw();
  });
  // The game master restored the old session or started a new one: log in again.
  s.socket.on('resession', () => { s.helloDone = false; s.hello(); });
  s.socket.on('kicked', () => { if (s.myId) s.forget(); o.redraw(); });
  return s;
};
