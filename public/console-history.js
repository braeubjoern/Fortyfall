// Console, tab History: the statistics of the saved players and the games that were won (server/core/archive.js).
// The data is not in the state: it is asked for when the tab opens and after a game or the list of players changed.
window.VLConsoleTabs = window.VLConsoleTabs || {};
window.VLConsoleTabs.history = (ctx) => {
  const { $, t, send } = ctx;
  const root = $('historyView');
  const PAGE = 20; // games shown, and how many "Show more" adds
  // A message holds at most 64 KB and a connection may send 20 a second, so the text goes in parts, one after the other.
  const PART = 16000; const PAUSE_MS = 60; const MAX_IMPORT = 8 * 1024 * 1024; // as in core/events/archive.js
  let data = null; // { players, games, total }
  let limit = PAGE;
  let seen = ''; // what the data was asked for
  const open = new Set(); // the opened players and games
  let said = ''; // the line under the export
  let pasting = false; // the field for copied text is open (phone app)
  let busy = false; // an import is on its way
  const esc = VL.esc;
  const pic = (id) => `<span class="his-av" aria-hidden="true">${id ? VL.avatarPic(id) : ''}</span>`;
  const lang = () => I18N.lang;
  const when = (ms) => new Date(ms).toLocaleString(lang(), { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const percent = (x) => `${Math.round((x.wins / x.games) * 100)} %`;
  const nameOf = (q) => q.name || t('his.gone');

  async function load() {
    const r = await send('admin:history', { games: limit });
    if (!r || !r.ok) return;
    data = r;
    render(ctx.state);
  }

  // One row that opens: its head is a button.
  function row(id, head, body) {
    const on = open.has(id);
    return `<li class="his-row" data-key="${id}"><button type="button" class="his-head" data-row="${id}" aria-expanded="${on}"${on ? ` aria-controls="his-${id}"` : ''}>${head}<i class="ico ico-chevron" aria-hidden="true"></i></button>${on ? `<div id="his-${id}" class="his-body">${body}</div>` : ''}</li>`;
  }

  function playerHtml(x) {
    const cell = (k, v) => `<div><dt>${esc(t(k))}</dt><dd>${v}</dd></div>`;
    const place = x.place === null ? '–' : x.place.toLocaleString(lang(), { maximumFractionDigits: 1 });
    return row(x.id, `${pic(x.avatar)}<span class="his-who"><b>${esc(x.name)}</b><small>${esc(VL.scoreText(x))}${x.games ? ` · ${percent(x)}` : ''}</small></span>`,
      `<dl class="his-stats">${cell('his.played', x.games)}${cell('his.won', x.wins)}${cell('his.rate', x.games ? percent(x) : '–')}${cell('his.place', place)}${cell('rec.hit', x.hit || '–')}</dl>
       <div class="con-pair">
         <button type="button" class="btn ap-device" data-key="claim" data-claim="${x.id}">${t('adm.reconnect')}</button>
         <button type="button" class="btn danger" data-key="del" data-del-player="${x.id}">${t('his.deletePlayer')}</button>
       </div>`);
  }

  function gameHtml(g) {
    const winners = g.players.filter((q) => q.won).map((q) => esc(nameOf(q))).join(', ');
    const players = g.players.map((q) => `<li>${`<span class="his-place">${q.place}</span>`}${pic(q.avatar)}<span class="his-who"><b>${esc(nameOf(q))}</b><small>${esc([
      q.team ? t('team', { n: q.team }) : '', q.won ? t('his.winner') : '', q.how ? t(q.how === 'life' ? 'rec.life' : 'rec.' + q.how) : ''].filter(Boolean).join(' · '))}</small></span></li>`).join('');
    return row(g.id, `<span class="his-who"><b>${winners}</b><small>${esc(when(g.endedAt))} · ${esc(VL.formatName(g.format))} · ${esc(VLRecap.duration(g.ms))}</small></span>`,
      `<ol class="his-places">${players}</ol>
       <button type="button" class="btn danger" data-key="del" data-del-game="${g.id}">${t('his.deleteGame')}</button>`);
  }

  function draw() {
    if (!data) return;
    const { players, games, total } = data;
    const hadFocus = root.contains(document.activeElement);
    VLMorph(root, `
      <section class="con-sec con-card" data-key="players"><h3>${t('his.players')}</h3>
        ${players.length ? `<ul class="his-list">${players.map(playerHtml).join('')}</ul>` : `<p class="hint">${t('his.noPlayers')}</p>`}
      </section>
      <section class="con-sec con-card" data-key="games"><h3>${t('his.list')}</h3>
        ${games.length ? `<ul class="his-list">${games.map(gameHtml).join('')}</ul>` : `<p class="hint">${t('his.noGames')}</p>`}
        ${total > games.length ? `<button type="button" class="btn his-more" data-key="more" data-act="more">${t('his.more')}</button>` : ''}
        <div class="con-pair his-acts" data-key="acts">
          ${total || players.length ? `<button type="button" class="btn" data-key="export" data-act="export">${t(ctx.state.app ? 'his.copy' : 'his.export')}</button>` : ''}
          <button type="button" class="btn" data-key="import" data-act="import">${t('his.import')}</button>
          ${ctx.state.app ? `<button type="button" class="btn" data-key="paste" data-act="paste" aria-expanded="${pasting}">${t('his.paste')}</button>` : ''}
          ${total ? `<button type="button" class="btn danger" data-key="clear" data-act="clear">${t('his.clear')}</button>` : ''}
        </div>
        ${ctx.state.app ? '' : `<p class="hint his-to" data-key="toTransfer">${esc(t('his.toTransfer'))} <button type="button" class="link-btn" data-act="toTransfer">${esc(t('his.transfer'))}</button></p>`}
        <input type="file" accept=".json,application/json" class="hidden" data-key="file" data-file aria-hidden="true" tabindex="-1">
        ${pasting && ctx.state.app ? `<div class="his-paste" data-key="pasted"><label for="hisPaste">${t('his.pasteLabel')}</label><textarea id="hisPaste" class="input" rows="4" spellcheck="false" autocomplete="off"></textarea><div class="con-pair"><button type="button" class="btn" data-act="pasteCancel">${t('dlg.cancel')}</button><button type="button" class="btn primary" data-act="pasteOk">${t('his.importOk')}</button></div></div>` : ''}
        <p class="hint" role="status" data-key="said">${esc(said)}</p>
      </section>`);
    if (hadFocus && !root.contains(document.activeElement)) $('tabHistory').focus({ preventScroll: true });
  }

  function render(s) {
    // The archive changes with the end of a game and with the players.
    const now = JSON.stringify([s.phase, !!VL.winner(s), s.players.map((p) => [p.id, p.name, p.avatar])]);
    if (now !== seen) {
      seen = now;
      load();
    }
    draw();
  }

  async function save() {
    const r = await send('admin:historyExport', {});
    if (!r || !r.ok) return;
    const text = JSON.stringify(r.data, null, 2);
    said = '';
    if (ctx.state.app) {
      // The app cannot save a download.
      try {
        await navigator.clipboard.writeText(text);
        said = t('his.copied');
      } catch { said = t('his.exportFailed'); }
    } else {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
      a.download = `fortyfall-history-${r.data.exportedAt.slice(0, 10)}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    }
    draw();
  }

  // A piece may end with half of a character; then it is one character shorter, so no half is lost.
  async function sendParts(text) {
    let n = 0;
    let i = 0;
    for (;;) {
      let piece = text.slice(i, i + PART);
      const c = piece.charCodeAt(piece.length - 1);
      if (i + PART < text.length && c >= 0xD800 && c <= 0xDBFF) piece = piece.slice(0, -1);
      const r = await send('admin:importPart', { n, text: piece });
      if (!r || !r.ok) return false; // send() already shows the error
      n++;
      i += piece.length;
      if (i >= text.length) break; // an empty text still sends one piece
      await new Promise((r) => setTimeout(r, PAUSE_MS));
    }
    return true;
  }

  async function importText(text) {
    if (busy) return;
    busy = true;
    try {
      if (text.length > MAX_IMPORT) {
        said = t('err.importBig');
        return;
      }
      said = t('his.importRead');
      draw();
      if (!(await sendParts(text))) {
        said = '';
        return;
      }
      said = '';
      // A known player whose look is newer in the data also counts as already here; that is fine.
      const r = await send('admin:importCheck', {});
      if (!r || !r.ok) return;
      if (!r.players && !r.games) {
        said = t('his.importNone');
        pasting = false;
        return;
      }
      const done = await send('admin:importRun', {}, {
        text: t('his.importQ', { players: r.players, games: r.games, known: r.known }),
        ok: t('his.importOk'), danger: false,
      });
      if (done && done.ok) {
        said = t('his.imported');
        pasting = false;
        await load();
      }
    } finally {
      busy = false;
      draw();
    }
  }

  async function remove(event, what, text) {
    const r = await send(event, what, { text, ok: t('his.delete') });
    if (r && r.ok) load();
  }

  root.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const d = b.dataset;
    const profile = (id) => data.players.find((x) => x.id === id);
    if (d.row) {
      if (!open.delete(d.row)) open.add(d.row);
      draw();
    } else if (d.claim) ctx.showClaim(d.claim, profile(d.claim));
    else if (d.delPlayer) remove('admin:profileDelete', { id: d.delPlayer }, t('his.deletePlayerQ', { name: profile(d.delPlayer).name }));
    else if (d.delGame) remove('admin:gameDelete', { id: d.delGame }, t('his.deleteGameQ'));
    else if (d.act === 'clear') remove('admin:historyClear', {}, t('his.clearQ', { n: data.total }));
    else if (d.act === 'export') save();
    else if (d.act === 'import') root.querySelector('[data-file]').click();
    else if (d.act === 'paste') {
      pasting = !pasting;
      draw();
      if (pasting) root.querySelector('#hisPaste').focus();
    } else if (d.act === 'pasteCancel') {
      pasting = false;
      draw();
    } else if (d.act === 'pasteOk') importText(root.querySelector('#hisPaste').value);
    else if (d.act === 'more') {
      limit += PAGE;
      load();
    } else if (d.act === 'toTransfer') ctx.openTab('system', { focus: 'transfer' });
  });

  root.addEventListener('change', async (e) => {
    const input = e.target; // taken before the await
    if (!input.matches('[data-file]') || !input.files.length) return;
    const file = input.files[0];
    if (file.size > MAX_IMPORT * 3) {
      // Bytes, not characters; three bytes at most per character, so it is surely too big.
      said = t('err.importBig');
      input.value = ''; // so that the same file can be chosen again
      draw();
      return;
    }
    let text;
    try {
      text = await file.text();
    } catch {
      said = t('err.importFile');
      draw();
      return;
    }
    input.value = ''; // so that the same file can be chosen again
    importText(text);
  });

  return { render, show() { pasting = false; said = ''; load(); } };
};
