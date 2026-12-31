// Players this device knows, in the join form (play.js). The device keeps only the secret keys of its profiles; the
// name, avatar, colour and results come from the server (server/core/archive.js). There are no accounts.
//   const known = VLKnown({ socket, state, pick, redraw })
//     state()      the latest state
//     pick(x)      fills the form with a profile, or with a new random player (null)
//     redraw()     draws the page again
//   known.load()          asks the server for the profiles; call it before the login, so the form opens filled
//   known.prepare(p)      before the form is drawn; p = the player signed in here, or null
//   known.render(p)       draws the parts of the form
//   known.picked()          the form shows a known player
//   known.touched()       the player changed the form: it is not filled by itself any more
//   known.joinData()      what player:join needs to remember the player, {} for a guest
//   known.add(key)        keeps the key of a profile
const VLKnown = (o) => {
  const KEYS = 'vl-profiles'; // the keys, last used first
  const GUEST = 'vl-remember'; // '0' = not to be remembered
  const MAX = 8;
  const $ = (id) => document.getElementById(id);
  const t = (k, p) => I18N.t(k, p);

  let list = []; // the profiles known here: { key, id, name, avatar, … }
  let chosen = null; // the key of the picked profile, null = somebody else
  let decided = false; // picked or typed: leave the form alone
  let stale = false; // a player was signed in here since the last load

  // Without storage nobody is remembered longer than the page is open.
  let keys = [];
  try { keys = JSON.parse(localStorage.getItem(KEYS)) || []; } catch { /* storage blocked or damaged */ }
  keys = Array.isArray(keys) ? keys.filter((k) => typeof k === 'string').slice(0, MAX) : [];
  let remember = true;
  try { remember = localStorage.getItem(GUEST) !== '0'; } catch { /* storage blocked */ }
  function save(next) {
    keys = next.slice(0, MAX);
    try { localStorage.setItem(KEYS, JSON.stringify(keys)); } catch { /* storage blocked */ }
  }

  const free = () => list.filter((x) => !x.playing);
  const current = () => free().find((x) => x.key === chosen) || null;

  // A key the server does not know stays: another server may have the same address (in another home network).
  function load(then) {
    stale = false;
    if (!keys.length) { list = []; return; }
    const asked = keys;
    o.socket.emit('player:profiles', { keys: asked }, (r) => {
      if (!r || !r.profiles) return;
      list = r.profiles.map((x, i) => x && { ...x, key: asked[i] }).filter(Boolean);
      if (chosen && !current()) chosen = null;
      if (then) then();
    });
  }

  function choose(x) {
    decided = true;
    chosen = x ? x.key : null;
    o.pick(x);
  }

  function prepare(p) {
    if (p) { stale = true; decided = false; chosen = null; return; }
    if (stale) return load(o.redraw);
    if (remember && !decided && !chosen && free().length) {
      choose(free()[0]);
      decided = false;
    }
  }

  function render(p) {
    const some = !p && remember ? free() : [];
    $('knownBox').classList.toggle('hidden', !some.length);
    $('rememberBox').classList.toggle('hidden', !!p);
    $('codeBox').classList.toggle('hidden', !!p);
    $('remember').checked = remember;
    $('rememberText').textContent = t(remember ? 'known.text' : 'known.guest');
    const now = current();
    const chip = (key, on, pic, name, sub) => `<button type="button" class="btn known-chip" data-known="${VL.esc(key)}" aria-pressed="${on}">${pic}<span><b>${VL.esc(name)}</b>${sub ? `<small>${VL.esc(sub)}</small>` : ''}</span></button>`;
    const html = some.map((x) => chip(x.key, x === now, `<span class="known-av">${VL.avatarPic(x.avatar)}</span>`, x.name, x.games ? VL.scoreText(x) : '')).join('')
      + (some.length ? chip('', !now, '', t('known.other'), '') : '');
    const box = $('knownList');
    if (box.dataset.html !== html) {
      const focus = box.contains(document.activeElement);
      box.innerHTML = box.dataset.html = html;
      if (focus) box.querySelector('[aria-pressed="true"]').focus(); // the buttons are new
    }
    // Nobody picked: the button is invisible but keeps its place, so the form below does not move.
    $('knownForget').classList.toggle('keep-place', !now);
    if (now) $('knownForget').textContent = t('known.forget', { name: now.name });
  }

  $('knownList').onclick = (e) => {
    const b = e.target.closest('[data-known]');
    if (!b) return;
    VL.buzz();
    choose(list.find((x) => x.key === b.dataset.known) || null);
    o.redraw();
  };
  $('remember').onchange = (e) => {
    remember = e.target.checked;
    try { localStorage.setItem(GUEST, remember ? '1' : '0'); } catch { /* storage blocked */ }
    o.redraw();
  };
  $('knownForget').onclick = async () => {
    const x = current();
    if (!x || !(await vlConfirm(t('known.forgetQ', { name: x.name }), { ok: t('known.forgetOk') }))) return;
    o.socket.emit('player:profileForget', { key: x.key }, (r) => {
      if (!r.ok) { $('joinError').textContent = I18N.err(r); return; }
      save(keys.filter((k) => k !== x.key));
      list = list.filter((y) => y !== x);
      choose(null);
      o.redraw();
    });
  };

  return {
    load,
    prepare,
    render,
    picked: () => !!current(),
    touched() { decided = true; },
    joinData: () => (remember ? { remember: true, ...(current() && { key: chosen }) } : {}),
    add(key) {
      save([key, ...keys.filter((k) => k !== key)]);
      stale = true;
      decided = false;
      chosen = null;
    },
  };
};
