// The part of the phone app that differs per system, for the browser: the game is kept in localStorage,
// and this version cannot host other phones (lan is null). The native apps give the same object.
//
// The LanHost interface (lan, the shell calls it as described here; null where other phones cannot join):
//   start({ port, root }): resolves to { port, addresses }; rejects with a code 'PERMISSION', 'NETWORK' or 'PORT'.
//   stop(), keepAwake({ on }), close({ id }): resolve when done. stop() is also fine when nothing runs.
//   send({ ids, text }): the same text to each of these phones; one that is gone is skipped, its 'close' tells so.
//   addListener(name, fn): 'open' ({ id }), 'message' ({ id, text }), 'close' ({ id }) and
//     'stopped' ({ reason, message }). reason 'system' means the system stopped the lan, and the shell starts it
//     again on the same port once the page is visible; any other reason shows a notice.
// Optional, only in the native apps (the browser version has neither):
//   openSettings(): opens the system settings, where the local network permission is given.
//   onBack(fn): the system's back button. fn() returns true when the shell has used it, false when the system
//     should close the app (on the start screen).
// The system's own controls (plugin AppUi). null: the web versions of menu.js are used, also when a call rejects.
//   ui.menu({ items: [{ id, label }], current, cancel, anchor }): resolves to { id }, null when cancelled. current is
//     the id of the view that is shown, anchor { x, y, width, height } the button in px of the shell's window.
//   ui.confirm({ text, yes, no }): resolves to { yes: boolean }.
//   ui.haptic({ kind }): 'tap', 'press' or 'alert'.
//   ui.share({ url, title, anchor }): resolves to { shared: boolean }.
// A server's pages in a view of their own (plugin ServerView). null: joining a server is not possible.
//   server.open({ url, labels }), server.close(), server.addListener('closed', fn).
// The search for servers in the own network (plugin ServerSearch). null: the step that joins a server does not offer it.
//   search.start({ ports }): asks for the local network where the system wants that, and resolves when the search is
//     over or stopped. Rejects with 'PERMISSION' or 'NETWORK'. Never called without a tap of the player.
//   search.stop(), search.addListener('found', fn): fn gets { url, name, phone }, phone is true for a phone that hosts.
// scan({ help, cancel }): the QR code scanner, resolves to { text }, { cancelled: true } or { error: 'CAMERA' | 'SCAN' }.
//   null: there is no scanner.
// statusBar({ hidden, under }): hides or shows the system's status bar (clock, battery), resolves when done. A swipe from the
//   edge shows it for a moment. null: it cannot be changed, and the settings do not offer it. under: the shell goes
//   up to the top edge of the screen and keeps clear of the camera itself.
// onCutout(fn): fn gets { left, right, bottom, corner, sideL, sideR } in px: the camera in the top edge (all 0 without
//   one), the radius of the screen's corners, and sideways instead the room both take at the left and right. null when
//   nothing is in the way. Again on every change. Optional. A server's page gets it from the native part.
// platform: 'ios', 'android' or 'web'.
window.FortyfallNative = {
  storage: {
    // Rejects when storage is blocked: the shell then shows an error instead of an empty game.
    read: async () => localStorage.getItem('ff-session'),
    write: async (text) => localStorage.setItem('ff-session', text),
  },
  lan: null,
  ui: null,
  server: null,
  search: null,
  scan: null,
  statusBar: null,
  platform: 'web',
};
