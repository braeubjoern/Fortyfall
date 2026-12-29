// The address of a server, as a player types it or as its QR code gives it: read(text) returns { url }, the page
// to open, or { error } with a text key of i18n.js. Plain http is only for the own network: private addresses,
// names ending in .local and names without a dot (iOS loads no other address without https).
(function (root) {
  'use strict';

  const PORT = 3000; // the server's own default port
  const PAGES = ['/play', '/dash', '/admin'];

  function isPrivateIp(host) {
    const m = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(host);
    if (!m) return /^\[(::1|f[cd]|fe[89ab])/i.test(host);
    const [a, b] = [Number(m[1]), Number(m[2])];
    return a === 10 || a === 127 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31)
      || (a === 169 && b === 254) || (a === 100 && b >= 64 && b <= 127);
  }

  function isLocal(host) {
    return isPrivateIp(host) || host.endsWith('.local') || (!host.includes('.') && !host.startsWith('['));
  }

  function read(text) {
    const typed = String(text || '').trim();
    if (!typed) return { error: 'app.addrEmpty' };
    const scheme = /^([a-z][a-z0-9+.-]*):\/\//i.exec(typed);
    if (scheme && !/^https?$/i.test(scheme[1])) return { error: 'app.addrInvalid' };
    let url;
    try {
      url = new URL(scheme ? typed : 'http://' + typed);
    } catch (e) {
      return { error: 'app.addrInvalid' };
    }
    if (url.username || url.password || !/^(\[[0-9a-f:.]+\]|[a-z0-9._-]+)$/i.test(url.hostname)) return { error: 'app.addrInvalid' };
    const local = isLocal(url.hostname);
    if (!scheme) {
      // new URL() drops port 80 as the default of http, but a player who types it means it.
      const port80 = /^[^/?#]*:0*80(?=[/?#]|$)/.test(typed);
      if (!local) url = new URL('https://' + typed);
      else if (!url.port && !port80) url.port = PORT;
    }
    if (url.protocol === 'http:' && !local) return { error: 'app.addrHttps' };
    const page = PAGES.includes(url.pathname);
    return { url: url.origin + (page ? url.pathname + url.search : '/play') };
  }

  const api = { read };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.FortyfallAddress = api;
})(typeof window !== 'undefined' ? window : globalThis);
