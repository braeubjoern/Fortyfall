// Console, tab System: moving players and games to another Fortyfall device (server/sockets/transfer.js).
// A fold in the tab (index.html, #transferView). Drawn by VLMorph; the phone app draws nothing.
window.VLTransfer = (ctx) => {
  const { $, t, send } = ctx;
  const view = $('transferView');
  const esc = VL.esc;
  let st = null; // the last state from render()
  let busy = false; // a transfer is on its way
  let transfer = null; // { pin, end } while the transfer PIN is shown; end is a Date.now() time
  let searching = false; // the search of the network runs
  let found = null; // the servers of the last search, null before one
  let hisAddr = ''; // the fields, kept over redraws
  let hisPin = '';
  let moved = ''; // the status line: the search and the transfer
  const ENDS = { sent: 'his.endSent', received: 'his.endReceived', expired: 'his.endExpired', failed: 'his.endFailed' };
  const KIND = { docker: 'his.kind.docker', desktop: 'his.kind.desktop', tv: 'his.kind.tv', server: 'his.kind.server' };

  const serverHtml = (s) => (s.kind === 'phone'
    ? `<li class="his-phone"><span class="his-who"><b>${esc(s.name || s.url)}</b><small>${esc(t('his.kind.phone'))}</small></span><small>${esc(t('his.phoneFile'))}</small></li>`
    : `<li><button type="button" class="btn his-server" data-server="${esc(s.url)}"><span class="his-who"><b>${esc(s.name || s.url)}</b><small>${esc(t(KIND[s.kind] || 'his.kind.server'))} · ${esc(s.url)}</small></span></button></li>`);

  // Sharing the PIN (every kind), and the search, address and PIN for getting or sending (desktop only).
  function transferHtml() {
    const off = busy ? ' disabled' : '';
    let pin = '';
    if (transfer) {
      const d = String(transfer.pin);
      const time = new Date(transfer.end).toLocaleTimeString(I18N.lang, { hour: '2-digit', minute: '2-digit' });
      pin = `<div class="his-share">
          <output class="his-pin" aria-label="${esc(d)}">${esc(d.slice(0, 3))} ${esc(d.slice(3))}</output>
          <p class="hint">${esc(t('his.pinUntil', { time }))}<br>${esc(t('his.pinHint'))}</p>
          <button type="button" class="btn" data-key="shareEnd" data-act="shareEnd">${esc(t('his.shareEnd'))}</button>
        </div>`;
    }
    const desk = ctx.state.kind === 'desktop' ? `
        <div class="his-find">
          <button type="button" class="btn" data-key="find" data-act="find"${off || searching ? ' disabled' : ''}>${esc(t('his.find'))}</button>
          ${found ? (found.length ? `<ul class="his-list">${found.map(serverHtml).join('')}</ul>` : `<p class="hint">${esc(t('his.noServers'))}</p>`) : ''}
          <div class="his-field"><label for="hisAddr">${esc(t('his.addr'))}</label><input id="hisAddr" class="input" type="text" inputmode="url" autocomplete="off" value="${esc(hisAddr)}"></div>
          <div class="his-field"><label for="hisPin">${esc(t('his.pinOther'))}</label><input id="hisPin" class="input" type="text" inputmode="numeric" maxlength="7" autocomplete="off" value="${esc(hisPin)}"></div>
          <div class="con-pair his-start">
            <button type="button" class="btn" data-key="pull" data-act="pull"${off}>${esc(t('his.get'))}</button>
            <button type="button" class="btn" data-key="push" data-act="push"${off}>${esc(t('his.send'))}</button>
          </div>
        </div>` : '';
    return `<p class="hint">${esc(t('his.transferHint'))}</p>
        <div class="con-pair his-start"><button type="button" class="btn" data-key="share" data-act="share">${esc(t('his.showPin'))}</button></div>
        ${pin}${desk}
        <p class="hint" role="status" data-key="moved">${esc(moved)}</p>`;
  }

  // The fields keep what was typed, also when the section is drawn again.
  function syncFields() {
    const a = view.querySelector('#hisAddr');
    const p = view.querySelector('#hisPin');
    if (a && a.value !== hisAddr) a.value = hisAddr;
    if (p && p.value !== hisPin) p.value = hisPin;
  }

  function draw() {
    if (!st || !ctx.state || ctx.state.app) {
      VLMorph(view, '');
      return;
    }
    VLMorph(view, transferHtml());
    syncFields();
  }

  async function share() {
    const r = await send('admin:transferOpen', {});
    if (!r || !r.ok) return;
    transfer = { pin: r.pin, end: Date.now() + r.ms };
    draw();
  }

  async function shareEnd() {
    transfer = null; // hidden at once; the server closes the sharing
    draw();
    await send('admin:transferClose', {});
  }

  async function find() {
    if (busy || searching) return;
    searching = true;
    moved = t('his.searching');
    draw();
    const r = await send('admin:transferFind', {});
    searching = false;
    moved = '';
    if (r && r.ok) found = r.servers || [];
    draw();
  }

  // Gets the data from the other device, or sends it there; the address and the PIN are the fields.
  async function transferTo(dir) {
    if (busy) return;
    const url = hisAddr.trim();
    const pin = hisPin.replace(/\D/g, '');
    if (!url || !pin) {
      const empty = view.querySelector(url ? '#hisPin' : '#hisAddr');
      if (empty) empty.focus();
      return;
    }
    busy = true;
    moved = '';
    draw();
    try {
      const p = await send('admin:transferPrepare', { url, pin, dir });
      if (!p || !p.ok) return; // send() shows the error
      if (!p.players && !p.games) {
        moved = t('his.importNone');
        return;
      }
      const done = await send('admin:transferRun', {}, {
        text: t(dir === 'get' ? 'his.importQ' : 'his.sendQ', { players: p.players, games: p.games, known: p.known }),
        ok: t('his.importOk'), danger: false,
      });
      if (!done || !done.ok) return;
      hisPin = '';
      moved = t(dir === 'get' ? 'his.imported' : 'his.sent');
    } finally {
      busy = false;
      draw();
    }
  }

  view.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const d = b.dataset;
    if (d.act === 'share') share();
    else if (d.act === 'shareEnd') shareEnd();
    else if (d.act === 'find') find();
    else if (d.server) {
      hisAddr = d.server;
      draw();
    } else if (d.act === 'pull') transferTo('get');
    else if (d.act === 'push') transferTo('send');
  });

  view.addEventListener('input', (e) => {
    if (e.target.id === 'hisAddr') hisAddr = e.target.value;
    else if (e.target.id === 'hisPin') hisPin = e.target.value;
  });

  // The other device ended the transfer, or this one did: the PIN goes, the line says how it went.
  if (ctx.socket) ctx.socket.on('transfer:end', (info) => {
    const how = info && info.how;
    transfer = null;
    moved = ENDS[how] ? t(ENDS[how]) : '';
    draw();
  });

  return { render(s) { st = s; draw(); } };
};
