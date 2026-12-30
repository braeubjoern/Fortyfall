// "Problems?" help for phones that cannot connect: in the console, beside the QR code.
// The answer shown depends on the state: whether a phone has arrived, and what runs the server (index.html).
//   VLConnectHelp.update(root, s)   root = the <details> of the help, s = the state
(function (root) {
  const isNode = typeof module !== 'undefined';
  const I18N = isNode ? require('./i18n.js') : root.I18N;
  const RECENT = 10 * 60 * 1000; // a phone seen this long ago still counts as arrived

  // The answer to "the page keeps loading" for this kind of server.
  function loadsKey(s) {
    if (s.app) return 'help.loadsApp';
    if (s.tvServer) return 'help.loadsTv';
    if (s.kind === 'docker') return 'help.loadsDocker';
    return 'help.loadsPc';
  }

  function phoneArrived(s) {
    return s.phoneSeen > 0 && s.serverNow - s.phoneSeen < RECENT;
  }

  function update(el, s) {
    if (!el) return;
    const loads = el.querySelector('[data-help="loads"]');
    const key = loadsKey(s);
    if (loads && loads.dataset.i18nHtml !== key) {
      loads.dataset.i18nHtml = key;
      I18N.apply(loads.parentElement);
    }
    // A game hosted by the phone app has no phone to wait for: only the answer for it is shown.
    const arrived = phoneArrived(s);
    const wait = el.querySelector('[data-help="wait"]');
    const ok = el.querySelector('[data-help="ok"]');
    if (wait) wait.classList.toggle('hidden', !!s.app || arrived);
    if (ok) ok.classList.toggle('hidden', !!s.app || !arrived);
  }

  const VLConnectHelp = { loadsKey, phoneArrived, update };
  if (isNode) module.exports = VLConnectHelp; else root.VLConnectHelp = VLConnectHelp;
})(typeof window !== 'undefined' ? window : globalThis);
