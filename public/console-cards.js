// Console: the Magic cards. In the tab System the section above Import/Export (source choice, download,
// progress, update, delete) and in the tab Game one button beside the dice buttons. The HTML of every state
// is a pure function (sectionHtml, gameHtml) so the test can call it in plain Node; the factory at the end
// draws it and talks to the server (admin:cardsStatus/Start/Cancel/Remove, and the pushed cards:status).
(function (root) {
  'use strict';

  const STATES = ['none', 'loading', 'setup', 'ready'];
  const ERRORS = ['cards.noNet', 'cards.noSpace', 'cards.badFile', 'cards.failed'];
  const DAY_MS = 86400000;
  // The choices of the card data: Both first (the default without loaded
  // cards), then Scryfall and MTGJSON. The single sources stand once in
  // i18n.js (I18N.cardSourcesFor, loaded by this page and by the card sheet);
  // only their text keys live here. The names are linked on the source line.
  const SOURCE_KEYS = {
    both: 'cards.sourceBoth',
    scryfall: 'cards.sourceScryfall',
    mtgjson: 'cards.sourceMtgjson',
  };
  const SOURCE_IDS = ['both', 'scryfall', 'mtgjson'];
  // In the phone app the sizes are those of this phone (Both needs about
  // 80 MB there); on a server they stand in the choice texts above.
  const SOURCE_BOTH_APP_KEY = 'cards.sourceBothApp';
  const APP_SOURCE_SIZES = { scryfall: '31 MB', mtgjson: '53 MB', both: '80 MB' };

  function sharedSourcesFor(id) {
    const helper = typeof I18N !== 'undefined' && I18N && typeof I18N.cardSourcesFor === 'function'
      ? I18N.cardSourcesFor : null;
    if (helper) return helper(id);
    if (typeof require === 'function') {
      try {
        const shared = require('./i18n.js');
        if (shared && typeof shared.cardSourcesFor === 'function') return shared.cardSourcesFor(id);
      } catch (e) { /* no list then */ }
    }
    return [];
  }

  function sourceInfos(app) {
    return SOURCE_IDS.map((id) => {
      const first = id === 'both' ? null : sharedSourcesFor(id)[0];
      return {
        id,
        name: first ? first.name : '',
        url: first ? first.url : '',
        key: app && id === 'both' ? SOURCE_BOTH_APP_KEY : SOURCE_KEYS[id],
      };
    });
  }

  // Escaping, like VL.esc (used when common.js is there, checked at call time).
  function esc(s) {
    const text = String(s == null ? '' : s);
    const vl = typeof VL !== 'undefined' ? VL : null;
    if (vl && typeof vl.esc === 'function') return vl.esc(text);
    return text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  }

  // opts can be { t, locale, lang, now } or a t function on its own.
  function optsOf(optsOrT, opts) {
    if (typeof optsOrT === 'function') return { ...(opts || {}), t: optsOrT };
    return optsOrT || {};
  }

  function tOf(opts) {
    if (opts && typeof opts.t === 'function') return opts.t;
    if (typeof I18N !== 'undefined' && I18N && typeof I18N.t === 'function') return I18N.t;
    return (key) => key;
  }

  // The locale of the page: an own one wins, else the language of I18N (cards are dated and counted in it).
  function localeOf(opts) {
    if (opts && opts.locale) return opts.locale;
    const lang = opts && opts.lang ? String(opts.lang) : '';
    if (lang) return lang.length > 2 ? lang : (lang.slice(0, 2) === 'de' ? 'de-DE' : 'en-GB');
    if (typeof I18N !== 'undefined' && I18N) {
      if (I18N.locale) return I18N.locale;
      if (I18N.lang) return I18N.lang === 'de' ? 'de-DE' : 'en-GB';
    }
    return 'en-GB';
  }

  // A date as a Date: 'YYYY-MM-DD' counts as that day (UTC, so no day shifts), also a Date or a time number.
  function dateOf(value) {
    if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
    if (typeof value === 'number' && Number.isFinite(value)) return new Date(value);
    if (typeof value !== 'string') return null;
    const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ].*)?$/.exec(value.trim());
    if (m) {
      const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
      return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]) ? d : null;
    }
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }

  // Whole days between the update day and now (now defaults to the real time).
  function daysOld(updated, now) {
    const from = dateOf(updated);
    const to = dateOf(now === undefined || now === null ? Date.now() : now);
    if (!from || !to) return 0;
    return Math.max(0, Math.floor((to.getTime() - from.getTime()) / DAY_MS));
  }

  // Whole months of 30 days, but only over the 90 days: 0 while the cards are fresh.
  function monthsOld(updated, now) {
    const days = daysOld(updated, now);
    return days > 90 ? Math.floor(days / 30) : 0;
  }

  function formatCount(n, locale) {
    const num = Number(n);
    const text = Number.isFinite(num) ? String(Math.max(0, Math.floor(num))) : '0';
    try {
      return Number(text).toLocaleString(locale || 'en-GB');
    } catch (e) {
      return text;
    }
  }

  function formatDate(updated, locale) {
    const d = dateOf(updated);
    if (!d) return '';
    try {
      return d.toLocaleDateString(locale || 'en-GB', { day: 'numeric', month: 'numeric', year: 'numeric', timeZone: 'UTC' });
    } catch (e) {
      return d.toISOString().slice(0, 10);
    }
  }

  // The loader status in one shape: { state, percent, cards, updated, error, source }.
  // source is '' or the id of what is loading or loaded; an unknown source reads as ''.
  function normalizeStatus(status) {
    const s = status && typeof status === 'object' ? status : {};
    const percent = Number(s.percent);
    const cards = Number(s.cards);
    return {
      state: STATES.includes(s.state) ? s.state : 'none',
      percent: Number.isFinite(percent) ? Math.max(0, Math.min(100, Math.round(percent))) : 0,
      cards: Number.isFinite(cards) ? Math.max(0, Math.floor(cards)) : 0,
      updated: s.updated == null ? '' : s.updated,
      error: typeof s.error === 'string' ? s.error : '',
      source: SOURCE_IDS.includes(s.source) ? s.source : '',
    };
  }

  // The source of the status line: the one of the status. An old server without a source only knows
  // Scryfall, so loaded or loading cards without a source read as Scryfall.
  function lineSource(s) {
    if (SOURCE_IDS.includes(s.source)) return s.source;
    if (s.state === 'loading' || s.state === 'setup' || s.cards) return 'scryfall';
    return '';
  }

  // The source ticked in the choice: while loading it is the loading one, else the picked one (opts.source),
  // else the loaded one, else Both without loaded cards. Loaded or loading cards of an old server without
  // a source read as Scryfall, the only source such a server knows.
  function choiceSource(s, opts) {
    if ((s.state === 'loading' || s.state === 'setup') && SOURCE_IDS.includes(s.source)) return s.source;
    if (opts && SOURCE_IDS.includes(opts.source)) return opts.source;
    if (SOURCE_IDS.includes(s.source)) return s.source;
    if (s.state === 'loading' || s.state === 'setup' || s.cards) return 'scryfall';
    return 'both';
  }

  // The text key for a loader error; an unknown cause reads as a failed download.
  function errorKey(error) {
    return ERRORS.includes(error) ? error : 'cards.failed';
  }

  // state.features.cards: undefined = no card search on this server, false = none loaded, true = loaded.
  function cardsFeature(state) {
    return state && state.features ? state.features.cards : undefined;
  }

  function readyText(s, t, locale) {
    if (!s.cards || !dateOf(s.updated)) return '';
    return t('cards.ready', { n: formatCount(s.cards, locale), date: formatDate(s.updated, locale) });
  }

  function oldText(s, t, now) {
    const months = monthsOld(s.updated, now);
    return months ? t('cards.old', { n: months }) : '';
  }

  const button = (act, key, label, attrs = '') =>
    `<button type="button" class="btn" data-key="${key}" data-cards-act="${act}"${attrs ? ` ${attrs}` : ''}>${esc(label)}</button>`;

  // The small heart beside "Card data from …": a thank-you to the source. It beats only while loading;
  // its markup is the same on every progress update, and VLMorph keeps the keyed element, so it never restarts.
  function heartHtml(beating) {
    return `<svg class="con-cards-heart${beating ? ' beating' : ''}" data-key="heart" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"><path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z" fill="currentColor"/></svg>`;
  }

  function sourceLink(info) {
    return `<a class="con-cards-source-link" href="${esc(info.url)}" target="_blank" rel="noopener noreferrer">${esc(info.name)}</a>`;
  }

  // One translated text with the placeholders filled by links; the text between
  // them stays escaped text in its own span, like before.
  function linkedParts(raw, byKey) {
    const parts = [];
    let last = 0;
    const text = String(raw);
    for (const m of text.matchAll(/\{(source|first|second)\}/g)) {
      if (m.index > last) parts.push(`<span>${esc(text.slice(last, m.index))}</span>`);
      if (byKey[m[1]]) parts.push(byKey[m[1]]);
      last = m.index + m[0].length;
    }
    if (last < text.length) parts.push(`<span>${esc(text.slice(last))}</span>`);
    return parts.join('');
  }

  // "Card data from <source>" with each source name as a link and one heart;
  // '' when no source is known yet. Both sources stand in one line:
  // "Card data from Scryfall and MTGJSON".
  function fromHtml(s, t, beating) {
    const list = sharedSourcesFor(lineSource(s)).filter((x) => x && x.name && x.url);
    if (!list.length) return '';
    const links = list.map(sourceLink);
    const raw = links.length === 1
      ? String(t('cards.from', { source: '{source}' }))
      : String(t('cards.fromBoth', { first: '{first}', second: '{second}' }));
    const inner = linkedParts(raw, links.length === 1
      ? { source: links[0] }
      : { first: links[0], second: links.slice(1).join(' · ') });
    // A translation without a placeholder still gets its links, after the text.
    const extra = /\{(source|first|second)\}/.test(raw) ? '' : links.join('');
    return `<p class="con-cards-from">${heartHtml(beating)}${inner}${extra}</p>`;
  }

  // The choice of the source: three radio cards, Both first. Disabled while a download runs; in every other state the
  // ticked card is the source the next download (or update) loads.
  function choiceHtml(t, pick, disabled, app) {
    const opts = sourceInfos(app).map((info) => `<label class="con-cards-source-opt" data-key="source-${info.id}"><input type="radio" name="cardsSource" value="${info.id}" data-cards-source="${info.id}"${info.id === pick ? ' checked' : ''}${disabled ? ' disabled' : ''}><span>${esc(t(info.key))}</span></label>`).join('');
    return `<div class="con-cards-source" data-key="choice" role="group" aria-label="${esc(t('cards.source'))}"><p class="con-cards-source-label">${esc(t('cards.source'))}</p>${opts}</div>`;
  }

  function progressHtml(percent, t) {
    const label = t('cards.downloading', { p: percent });
    return `<div class="con-cards-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${percent}" aria-label="${esc(label)}"><span class="con-cards-fill" style="width:${percent}%"></span></div>`;
  }

  // The section in the tab System, for one loader status. The skeleton never changes: a text block, the
  // choice of the source, the line of the source, the notice about external data, a progress slot and the
  // buttons, so the buttons keep their place and only the words change. The progress slot is there in every
  // state and empty outside loading, and the source line keeps its height even while it is empty. While
  // cards are loaded and an update (or a failed one) runs, the ready line with the old number stays under
  // the text. opts.source is the source ticked here (the factory keeps the user's pick).
  function sectionHtml(status, optsOrT, maybeOpts) {
    const opts = optsOf(optsOrT, maybeOpts);
    const t = tOf(opts);
    const locale = localeOf(opts);
    const s = normalizeStatus(status);
    const ready = readyText(s, t, locale);
    const old = oldText(s, t, opts.now);
    const subs = [];
    let main = '';
    let progress = '';
    let buttons = '';

    if (s.state === 'loading' || s.state === 'setup') {
      main = s.state === 'loading' ? t('cards.downloading', { p: s.percent }) : t('cards.settingUp');
      if (opts.app) subs.push(t('cards.keepOpenApp')); // the app has to stay open for the download
      if (s.state === 'loading') progress = progressHtml(s.percent, t);
      if (ready) subs.push(ready);
      if (old) subs.push(old);
      buttons = button('cancel', 'cancel', t('dlg.cancel'));
    } else if (s.error) {
      main = t(errorKey(s.error));
      if (ready) subs.push(ready);
      if (old) subs.push(old);
      buttons = button('start', 'try', t('app.tryAgain'));
      if (s.cards) buttons += button('remove', 'remove', t('cards.delete'));
    } else if (s.state === 'ready' && s.cards) {
      main = ready || t('cards.intro');
      if (old) subs.push(old);
      buttons = button('start', 'update', t('cards.update')) + button('remove', 'remove', t('cards.delete'));
    } else {
      main = t('cards.intro');
      buttons = button('start', 'download', t('cards.download'));
    }

    const busy = s.state === 'loading' || s.state === 'setup';
    const subHtml = subs.map((x) => `<p class="con-cards-sub">${esc(x)}</p>`).join('');
    return `<div class="con-cards-lines" data-key="lines"><p class="con-cards-text" data-key="main">${esc(main)}</p><div class="con-cards-subs" data-key="subs">${subHtml}</div></div>`
      + choiceHtml(t, choiceSource(s, opts), busy, !!opts.app)
      + `<div class="con-cards-source-line" data-key="sourceLine">${fromHtml(s, t, busy)}</div>`
      + `<p class="con-cards-notice" data-key="notice">${esc(t('cards.external'))}</p>`
      + `<div class="con-cards-progress" data-key="progress">${progress}</div>`
      + `<div class="con-pair con-cards-actions" data-key="actions">${buttons}</div>`;
  }

  // The one button beside the dice buttons in the tab Game: '' when this server has no card search at all.
  // It has the dice buttons' class and their label in both cases; without loaded cards the hint stands as
  // the title of the button, and a tap goes to System instead of opening the search.
  function gameHtml(feature, optsOrT, maybeOpts) {
    if (feature !== true && feature !== false) return '';
    const opts = optsOf(optsOrT, maybeOpts);
    const t = tOf(opts);
    const label = esc(t('cards.title'));
    if (feature === true) {
      return `<button type="button" class="dice-btn" data-key="search" data-cards-act="search">${label}</button>`;
    }
    const hint = esc(t('cards.noneHint'));
    return `<button type="button" class="dice-btn" data-key="goto" data-cards-act="goto" title="${hint}" aria-label="${hint}">${label}</button>`;
  }

  // What is on the dashboard (state.features.cast); only with loaded cards.
  function castOf(state) {
    return state && state.features && state.features.cards === true ? (state.features.cast || null) : null;
  }

  // The line in the tab Game, in the box of the cards button: "<name> is on the
  // dashboard" with Hide. The game master may always hide it.
  function castInnerHtml(c, t) {
    return `<span>${esc(t('cards.onDash', { name: c.name }))}</span>`
      + `<button type="button" class="btn" data-cards-act="cast-hide">${esc(t('cards.hideDash'))}</button>`;
  }

  function castHtml(state, optsOrT, maybeOpts) {
    const opts = optsOf(optsOrT, maybeOpts);
    const t = tOf(opts);
    const c = castOf(state);
    if (!c || !c.name) return '';
    return `<div class="con-cards-cast is-on" data-key="cast">${castInnerHtml(c, t)}</div>`;
  }

  function morphInto(el, html) {
    if (!el) return;
    if (typeof VLMorph === 'function') VLMorph(el, html);
    else if (typeof root.VLMorph === 'function') root.VLMorph(el, html);
    else el.innerHTML = html;
  }

  // The section of the tab System: draws on every state, asks for the loader status when the console is
  // logged in (the first render of the tab) and again after a reconnect, and follows cards:status.
  function create(ctx) {
    const { $, t, socket, send } = ctx || {};
    let view = null;
    let box = null;
    let loader = normalizeStatus(null);
    let asked = false; // the status was asked for since the last connect
    let flight = null; // the ask that is running
    let picked = ''; // the source ticked here; '' follows the status (loaded or loading)
    let castState = null; // newest page state for the dashboard line and the sheet action
    let castLine = null; // the line in the tab Game (made once, below the cards button)
    let castLineKey = ''; // what the line shows, so a state with the same cast does not redraw it

    function els() {
      if (!view) view = $('cardsView');
      if (!box) box = $('cardsBox');
      return { view, box };
    }

    function draw(stateArg) {
      const { view: el, box: section } = els();
      const st = stateArg || ctx.state;
      const feature = cardsFeature(st);
      section.classList.toggle('hidden', feature === undefined);
      if (feature === undefined) {
        morphInto(el, '');
        return;
      }
      morphInto(el, sectionHtml(loader, { t, locale: localeOf({}), now: Date.now(), source: picked || undefined, app: !!(st && st.app) }));
    }

    function applyStatus(next) {
      if (!next || typeof next !== 'object') return;
      loader = normalizeStatus(next);
      draw();
    }

    // ---- on the dashboard: the line in the tab Game and the action of the sheet
    // The button in the tab Game (console-game.js) opens the sheet with this action
    // and this onState; VLConsoleCards offers both (set below, once per instance).
    function errText(r) {
      const i18n = typeof I18N !== 'undefined' && I18N ? I18N : null;
      return (i18n && typeof i18n.err === 'function' && i18n.err(r)) || t(r && r.error ? r.error : 'err.notPossible');
    }

    function emitRaw(event, data) {
      return new Promise((res) => {
        if (socket && typeof socket.emit === 'function') socket.emit(event, data, (r) => res(r || { error: 'err.notPossible' }));
        else if (typeof send === 'function') Promise.resolve(send(event, data)).then((r) => res(r || { error: 'err.notPossible' }), () => res({ error: 'err.notPossible' }));
        else res({ error: 'err.notPossible' });
      });
    }

    const sheetItem = (x) => (x && x.kind === 'word'
      ? { kind: 'word', id: String(x.id || ''), name: String(x.name || '') }
      : { kind: 'card', id: String((x && x.id) || ''), name: String((x && x.name) || '') });
    const sheetShown = (it) => {
      const c = castOf(castState || ctx.state);
      return !!(c && c.kind === it.kind && c.id === it.id); // the game master may always hide
    };
    function sheetAction() {
      return {
        label(x) { return t(sheetShown(sheetItem(x)) ? 'cards.hideDash' : 'cards.showDash'); },
        disabled() { const s = castState || ctx.state; return !s || s.displays === 0; },
        hint() { const s = castState || ctx.state; return !s || s.displays === 0 ? t('cards.noDashLine') : ''; },
        async run(x) {
          const it = sheetItem(x);
          const hide = sheetShown(it);
          const r = await emitRaw(hide ? 'admin:cardHide' : 'admin:cardShow', hide ? {} : { kind: it.kind, id: it.id });
          return r && r.ok ? undefined : { errorText: errText(r) };
        },
      };
    }

    // The sheet's onState: a new page state redraws the line and the action reads it.
    function onCastState(s) {
      castState = s || castState;
      drawCast(s);
    }

    function pushSheet(s) {
      const vl = root.VL || (typeof VL !== 'undefined' && VL ? VL : null);
      const api = vl && vl.cards;
      if (api && typeof api.update === 'function') { try { api.update(s); } catch (e) { /* relabels on the next state */ } }
    }

    // The line sits in the box of the cards button in the tab Game, under its row;
    // its place (one tap high) is always there, so nothing moves when it appears.
    function ensureCastLine() {
      if (castLine) return castLine;
      if (typeof document === 'undefined' || !document || typeof document.createElement !== 'function') return null;
      let roll = null;
      try { roll = $('rollBox'); } catch (e) { return null; }
      if (!roll || typeof roll.appendChild !== 'function') return null;
      castLine = document.createElement('div');
      castLine.className = 'con-cards-cast is-off';
      castLine.id = 'cardsCastLine';
      castLine.setAttribute('role', 'status');
      castLine.innerHTML = '';
      castLine.addEventListener('click', (e) => {
        const b = e.target && e.target.closest ? e.target.closest('[data-cards-act="cast-hide"]') : null;
        if (!b) return;
        void emitRaw('admin:cardHide', {}).then((r) => {
          if (r && r.ok) return;
          const span = castLine.querySelector ? castLine.querySelector('span') : null;
          if (span) span.textContent = errText(r); // short line, the button stays for another tap
        });
      });
      roll.appendChild(castLine);
      return castLine;
    }

    function drawCast(stateArg) {
      const el = ensureCastLine();
      if (!el) return;
      const st = stateArg || castState || ctx.state;
      const c = castOf(st);
      el.classList.toggle('is-off', !(st && st.features && st.features.cards === true)); // other games show none of it
      el.classList.toggle('is-on', !!(c && c.name));
      const key = c && c.name ? `${c.kind}:${c.id}:${c.name}` : '';
      if (key !== castLineKey) {
        castLineKey = key;
        el.innerHTML = c && c.name ? castInnerHtml(c, t) : '';
      }
    }

    // Asked once per connection. render() only runs while logged in, so this never asks as a guest;
    // a refused or unanswered ask may be tried on the next render.
    function ensureStatus() {
      if (asked || flight) return flight;
      asked = true;
      flight = (async () => {
        try {
          const r = await send('admin:cardsStatus', {});
          if (r && r.status) {
            asked = true;
            applyStatus(r.status);
          } else {
            asked = false;
          }
        } catch (e) {
          asked = false;
        } finally {
          flight = null;
        }
      })();
      return flight;
    }

    async function act(event, data, question) {
      const r = question ? await send(event, data || {}, question) : await send(event, data || {});
      if (r && r.status) applyStatus(r.status);
      return r;
    }

    // The source a download loads: the ticked one, else the one of the status, else Both
    // without loaded cards (Scryfall for the loaded cards of an old server without a source).
    function startSource() {
      if (SOURCE_IDS.includes(picked)) return picked;
      if (SOURCE_IDS.includes(loader.source)) return loader.source;
      if (loader.state === 'loading' || loader.state === 'setup' || loader.cards) return 'scryfall';
      return 'both';
    }

    // In the app a download (also an update) first asks: the source, its
    // size, that it comes from the internet and that Wi-Fi is best. On a
    // server nothing changes.
    function inApp() {
      const st = castState || ctx.state;
      return !!(st && st.app);
    }

    function downloadQuestion(source) {
      const names = sharedSourcesFor(source)
        .filter((x) => x && x.name)
        .map((x) => x.name)
        .join(' · ');
      return {
        text: t('cards.downloadQ', { source: names || source, size: APP_SOURCE_SIZES[source] || '' }),
        ok: t('cards.download'),
        danger: false,
      };
    }

    els().view.addEventListener('click', (e) => {
      const b = e.target.closest('[data-cards-act]');
      if (!b) return;
      if (b.dataset.cardsAct === 'start') {
        const source = startSource();
        act('admin:cardsStart', { source }, inApp() ? downloadQuestion(source) : undefined);
      }
      else if (b.dataset.cardsAct === 'cancel') act('admin:cardsCancel');
      else if (b.dataset.cardsAct === 'remove') {
        act('admin:cardsRemove', {}, { text: t('cards.deleteQ'), ok: t('cards.delete'), danger: false });
      }
    });

    // A ticked radio card is the pick of this console; the next draw ticks it again.
    els().view.addEventListener('change', (e) => {
      const el = e && e.target;
      const value = el && el.value;
      const fromData = el && el.dataset ? el.dataset.cardsSource : '';
      if (SOURCE_IDS.includes(value) && (el.name === 'cardsSource' || fromData || el.type === 'radio')) picked = value;
    });

    socket.on('cards:status', applyStatus);
    socket.on('state', (s) => { onCastState(s); pushSheet(s); });
    socket.on('connect', () => { asked = false; });
    socket.on('disconnect', () => { asked = false; });

    // The tab Game reaches this instance through VLConsoleCards (its button passes
    // { action, onState } itself when it opens the sheet).
    VLConsoleCards.sheetAction = sheetAction;
    VLConsoleCards.onState = onCastState;

    return {
      sheetAction,
      onState: onCastState,
      render(s) {
        castState = s || castState;
        draw(s);
        drawCast(s);
        pushSheet(s || castState);
        if (cardsFeature(s || ctx.state) !== undefined) ensureStatus();
      },
      // openTab(System, { focus: 'cards' }): the section gets the focus, like the fold of the transfer.
      focus(id) {
        if (id !== 'cards') return false;
        if (cardsFeature(ctx.state) === undefined) return false;
        const { box: section } = els();
        try { section.scrollIntoView({ block: 'center' }); } catch (e) { /* the focus below still counts */ }
        try { section.focus({ preventScroll: true }); } catch (e) { section.focus(); }
        return true;
      },
      draw,
      applyStatus,
      status: () => ({ ...loader }),
    };
  }

  const VLConsoleCards = create;
  VLConsoleCards.create = create;
  VLConsoleCards.sectionHtml = sectionHtml;
  VLConsoleCards.gameHtml = gameHtml;
  VLConsoleCards.normalizeStatus = normalizeStatus;
  VLConsoleCards.errorKey = errorKey;
  VLConsoleCards.cardsFeature = cardsFeature;
  VLConsoleCards.formatCount = formatCount;
  VLConsoleCards.formatDate = formatDate;
  VLConsoleCards.monthsOld = monthsOld;
  VLConsoleCards.daysOld = daysOld;
  VLConsoleCards.SOURCES = SOURCE_IDS;
  VLConsoleCards.castOf = castOf;
  VLConsoleCards.castHtml = castHtml;
  VLConsoleCards.sheetAction = null; // set by the instance (sheetAction above)
  VLConsoleCards.onState = null;

  root.VLConsoleCards = VLConsoleCards;
  if (typeof module !== 'undefined' && module.exports) module.exports = VLConsoleCards;
})(typeof window !== 'undefined' ? window : globalThis);
