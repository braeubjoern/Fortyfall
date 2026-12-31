// The looks of the pages. A theme is a set of CSS values in styles/themes/<id>.css; this file knows
// which ones exist and switches between them: <html data-theme="…">. The console sets it for all
// devices (settings.theme). Loaded in <head>, so the saved theme applies before the first paint.
(() => {
  // color: the browser's own bars (theme-color); the name is the text 'theme.<id>' in i18n.js.
  // players: the 16 player colours, one for each id in server/core/limits.js. A player keeps the id when
  // the theme changes, so every id stays the same kind of colour ("red" is some red) in every theme.
  // The first one is the default. A device or a server that has a saved look keeps it.
  const LIST = [
    {
      id: 'woodcut', color: '#0d1019', // pigments of printed sheets: white or black text is readable on each (4.5:1)
      players: {
        red: '#b92d22', pink: '#bd4b76', purple: '#88397c', violet: '#6446a3',
        indigo: '#32418c', blue: '#2b67ac', sky: '#83b3d6', cyan: '#1f7f86',
        teal: '#1b5a4f', green: '#3c7a34', lightgreen: '#8fb253', lime: '#cdd37e',
        yellow: '#e8b02c', orange: '#bb5a14', brown: '#75482e', grey: '#75736f',
      },
    },
    {
      id: 'fantasy', color: '#05060a', // jewel tones
      players: {
        red: '#b52a22', pink: '#b8326a', purple: '#82309a', violet: '#5a3aa6',
        indigo: '#2f3f95', blue: '#1f62b0', sky: '#3a8fcf', cyan: '#16929e',
        teal: '#17705f', green: '#2e7d3a', lightgreen: '#6b9b2f', lime: '#a3a52a',
        yellow: '#d4a22a', orange: '#c8621c', brown: '#7a4a2a', grey: '#747a86',
      },
    },
    {
      id: 'collective', color: '#060908', // signal lamps: lighter and cooler, none close to the neon accent
      players: {
        red: '#c4443d', pink: '#c9558c', purple: '#a04fb0', violet: '#745ccb',
        indigo: '#3f4ea6', blue: '#3b78c9', sky: '#7fc0ee', cyan: '#2894a8',
        teal: '#1b6d70', green: '#378a55', lightgreen: '#92b76f', lime: '#d5dc7c',
        yellow: '#e6ac3a', orange: '#cc6a22', brown: '#83583f', grey: '#a3aeb2',
      },
    },
    {
      id: 'underwater', color: '#041c26', // like a reef: clear and a little milky, none close to the pearl coral of the accent
      players: {
        red: '#c23a44', pink: '#cf5f95', purple: '#9a4bb0', violet: '#7258cc',
        indigo: '#3d4db0', blue: '#2f78cf', sky: '#79c3ee', cyan: '#1f9fb0',
        teal: '#157568', green: '#2f8f57', lightgreen: '#8cc063', lime: '#d3dc78',
        yellow: '#f0b840', orange: '#dd7030', brown: '#86583c', grey: '#98a9ae',
      },
    },
  ];
  const KEY = 'vl-theme';
  const isBrowser = typeof document !== 'undefined';
  const find = (id) => LIST.find((x) => x.id === id);
  let current = LIST[0];

  // An unknown id changes nothing (a page can be older than the server for a moment).
  // save: false = only for this page, for the look a player chose. The saved one is the look of the game.
  function set(id, { save = true } = {}) {
    const next = find(id);
    if (!next || !isBrowser) return;
    try { if (save && localStorage.getItem(KEY) !== next.id) localStorage.setItem(KEY, next.id); } catch (e) { /* storage blocked */ }
    current = next;
    document.documentElement.dataset.theme = next.id;
    const meta = document.querySelector('meta[name=theme-color]');
    // Player pages show the player's colour there instead.
    if (meta && LIST.some((x) => x.color === meta.content)) meta.content = next.color;
  }

  if (isBrowser) {
    // The server sends its look with every page (cookie, server/http.js). Pages of the app have none and use the saved one.
    let saved = (/(?:^|; )vl-theme=([\w-]+)/.exec(document.cookie) || [])[1];
    try { if (!find(saved)) saved = localStorage.getItem(KEY); } catch (e) { /* storage blocked */ }
    // /about?look=<id> shows the look of the page that links there (play.js), without saving it.
    const asked = new URLSearchParams(location.search).get('look');
    if (find(asked)) set(asked, { save: false });
    else set(find(saved) ? saved : LIST[0].id);
    // In the Android app, in its shell's frame or as a server's page: the page ends at the system's bars.
    let bars = /\bFortyfallApp\/1\b/.test(navigator.userAgent) && /Android/.test(navigator.userAgent);
    try { bars ||= window.parent !== window && !!window.parent.FortyfallShell?.bars; } catch (e) { /* a frame of another site */ }
    document.documentElement.toggleAttribute('data-bars', bars);
  }

  // Runs change(), which gives the page another look, and blends the old picture of the page into the new one
  // (styles/play.css has the time). At once where the browser cannot do that or motion is not wanted.
  function fade(change, on = true) {
    if (!on || document.hidden || !document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) return change();
    document.startViewTransition(change).ready.catch(() => { /* skipped by the next one: change() has run anyway */ });
  }

  // The player colours of a theme as the pages get them in the state: [{ id, hex }].
  const palette = (id) => Object.entries((find(id) || LIST[0]).players).map(([color, hex]) => ({ id: color, hex }));

  // The look `delta` steps from `id` in LIST order, wrapping at both ends (the stepper in the
  // join form). An unknown id starts at the first look, like palette(). With a look more in
  // LIST it steps through that many without any change here.
  function step(id, delta = 1) {
    const ids = LIST.map((x) => x.id);
    const at = ids.indexOf(id);
    if (at < 0) return ids[0];
    return ids[(((at + delta) % ids.length) + ids.length) % ids.length];
  }

  // In the phone app a page can go up to the top edge of the screen. cut is what is in the way there, in px of the page:
  // { left, right, bottom } of the camera (all 0: none) and corner, the radius of the screen's corners. Sideways these
  // are 0, and sideL and sideR are the room the camera and the corners take at the sides. null: nothing.
  // --inset-top, -left and -right are the room the styles keep free, the table goes around the camera (table.js).
  function setCut(cut) {
    const root = document.documentElement;
    VLThemes.cut = cut || null;
    root.toggleAttribute('data-cut', !!cut);
    const room = cut ? { top: cut.bottom ? cut.bottom + 4 : 0, left: cut.sideL || 0, right: cut.sideR || 0 } : {};
    for (const side of ['top', 'left', 'right']) {
      if (cut) root.style.setProperty(`--inset-${side}`, `${room[side]}px`); else root.style.removeProperty(`--inset-${side}`);
    }
    window.dispatchEvent(new Event('vl-cut'));
  }

  const VLThemes = { LIST, ids: LIST.map((x) => x.id), palette, step, set, fade, setCut, cut: null, get current() { return current.id; } };
  if (isBrowser) {
    window.VLThemes = VLThemes;
    try { if (window.parent !== window) setCut(window.parent.FortyfallShell?.cut); } catch (e) { /* a frame of another site */ }
  }
  if (typeof module !== 'undefined') module.exports = VLThemes;
})();
