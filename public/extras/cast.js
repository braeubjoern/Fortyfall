// The cast panel of the dashboard: one shown card or keyword beside (or below) the board.
// The pure HTML functions are exported for plain Node tests; attach() is the browser part.
// Texts of the server are escaped. Keyword texts come from keywords-1.js .. keywords-4.js
// (VLKeywordParts in the browser, the same files in Node).
(function (root) {
  'use strict';

  const TEXTS = {
    en: {
      'cast.shownBy': 'Shown by {name}',
      'cast.gameMaster': 'Game master',
      'cards.title': 'Cards',
      'cards.illustratedBy': 'Illustrated by {artist}',
      'cards.noGuarantee': 'No guarantee',
    },
    de: {
      'cast.shownBy': 'Gezeigt von {name}',
      'cast.gameMaster': 'Spielleiter',
      'cards.title': 'Karten',
      'cards.illustratedBy': 'Illustration: {artist}',
      'cards.noGuarantee': 'Ohne Gewähr',
    },
  };

  const MAX_WORDS = 4;

  // The reads (card, picture): source.js, loaded before this file; in Node the same file.
  const SOURCE = (root && root.VLCardSource) || (typeof VLCardSource !== 'undefined' ? VLCardSource : null)
    || (typeof require === 'function' ? require('./source.js') : null);

  function esc(s) {
    const text = String(s == null ? '' : s);
    const vl = typeof VL !== 'undefined' ? VL : null;
    return vl && typeof vl.esc === 'function' ? vl.esc(text)
      : text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  }

  const has = (v) => v != null && String(v) !== '';
  const textOf = (v) => (v == null ? '' : String(v));

  function fill(text, params) {
    return String(text).replace(/\{(\w+)\}/g, (m, k) => (params && k in params ? String(params[k]) : m));
  }

  // The language: an own lang wins, then the state's, then the page language (I18N).
  function langOf(opts) {
    if (typeof opts === 'string') return opts.toLowerCase().startsWith('de') ? 'de' : 'en';
    if (opts && typeof opts.lang === 'string' && opts.lang) {
      return opts.lang.toLowerCase().startsWith('de') ? 'de' : 'en';
    }
    const fromState = opts && opts.state && opts.state.settings && opts.state.settings.language;
    if (typeof fromState === 'string' && fromState) return fromState.toLowerCase().startsWith('de') ? 'de' : 'en';
    if (opts && typeof opts.t === 'function') {
      try {
        if (opts.t('cast.gameMaster') === 'Spielleiter' || opts.t('cards.title') === 'Karten') return 'de';
        if (opts.t('cast.gameMaster') === 'Game master' || opts.t('cards.title') === 'Cards') return 'en';
      } catch (e) { /* fall through */ }
    }
    const glob = typeof I18N !== 'undefined' && I18N && I18N.lang ? String(I18N.lang) : '';
    return glob.toLowerCase().startsWith('de') ? 'de' : 'en';
  }

  const isDe = (opts) => langOf(opts) === 'de';

  // The t function of one call: opts.t, else the texts above in the language of opts.
  function tWith(opts) {
    if (opts && typeof opts.t === 'function') return opts.t;
    const lang = langOf(opts);
    return (key, params) => fill(TEXTS[lang][key] ?? TEXTS.en[key] ?? key, params);
  }

  function tFor(lang, key, params) {
    const table = TEXTS[lang] || TEXTS.en;
    return fill(table[key] ?? TEXTS.en[key] ?? key, params);
  }

  // The card sources stand once in i18n.js; in Node the same file is required here.
  const FALLBACK_HELPER = typeof require === 'function'
    ? (() => { try { return require('../i18n.js').cardSourcesFor; } catch (e) { return null; } })()
    : null;

  function sharedSourcesFor(id) {
    const helper = typeof I18N !== 'undefined' && I18N && typeof I18N.cardSourcesFor === 'function'
      ? I18N.cardSourcesFor : FALLBACK_HELPER;
    if (!helper) return [];
    const list = helper(id);
    return Array.isArray(list) ? list : [];
  }

  // The names of a source id ('scryfall' -> 'Scryfall', 'both' ->
  // 'Scryfall · MTGJSON'); an unknown source stands as itself.
  function sourceName(source, opts) {
    const raw = textOf((opts && opts.source) || source).trim();
    if (!raw) return '';
    const names = sharedSourcesFor(raw)
      .map((x) => textOf(x && x.name))
      .filter(Boolean);
    return names.length ? names.join(' · ') : raw;
  }

  // ---------------- keywords ----------------

  // All keyword entries: opts.entries or opts.parts, else VLKeywordParts, else (in Node)
  // the four keyword files.
  let nodeEntries = null;
  function nodeKeywordEntries() {
    if (nodeEntries) return nodeEntries;
    if (typeof require !== 'function') return [];
    nodeEntries = [1, 2, 3, 4].flatMap((n) => {
      try {
        const list = require(`./keywords-${n}.js`);
        return Array.isArray(list) ? list : [];
      } catch (e) { return []; }
    });
    return nodeEntries;
  }

  function flatten(list) {
    if (!Array.isArray(list)) return [];
    return list.flatMap((x) => (Array.isArray(x) ? x : [x])).filter((x) => x && typeof x === 'object');
  }

  function entriesOf(opts) {
    if (opts && Array.isArray(opts.entries)) return flatten(opts.entries);
    if (opts && Array.isArray(opts.parts)) return flatten(opts.parts);
    const parts = root && root.VLKeywordParts;
    if (Array.isArray(parts) && parts.length) return flatten(parts);
    const glob = typeof VLKeywordParts !== 'undefined' ? VLKeywordParts : null;
    if (Array.isArray(glob) && glob.length) return flatten(glob);
    return nodeKeywordEntries();
  }

  function entryById(id, opts) {
    if (!has(id)) return null;
    const want = textOf(id);
    return entriesOf(opts).find((e) => textOf(e.id) === want) || null;
  }

  function wordName(entry, opts) {
    if (!entry) return '';
    return isDe(opts) && has(entry.de) ? textOf(entry.de) : textOf(entry.name);
  }

  function wordText(entry, opts) {
    if (!entry || !entry.text) return '';
    return isDe(opts) && has(entry.text.de) ? textOf(entry.text.de) : textOf(entry.text.en);
  }

  // One keyword explanation: its name large, the text below it.
  function wordHtml(entry, opts = {}) {
    if (!entry || typeof entry !== 'object') return '';
    const de = isDe(opts);
    const name = wordName(entry, opts);
    const text = wordText(entry, opts);
    const nameLang = de && has(entry.de) ? 'de' : 'en';
    let html = `<section class="cast-word"><h3 class="cast-word-name" lang="${nameLang}">${esc(name)}</h3>`;
    if (text) html += `<p class="cast-word-text" lang="${de && has(entry.text && entry.text.de) ? 'de' : 'en'}">${esc(text)}</p>`;
    return html + '</section>';
  }

  // The known entries behind ids, in order, each once, at most MAX_WORDS (opts.wordCount).
  function knownWords(ids, opts = {}) {
    const limit = Number.isFinite(opts.wordCount) ? Math.max(0, Math.floor(opts.wordCount)) : MAX_WORDS;
    const list = Array.isArray(ids) ? ids : [];
    const seen = new Set();
    const out = [];
    for (const id of list) {
      if (out.length >= limit) break;
      if (!has(id) || seen.has(textOf(id))) continue;
      seen.add(textOf(id));
      const entry = entryById(id, opts);
      if (entry) out.push(entry);
    }
    return out;
  }

  function wordsHtml(ids, opts = {}) {
    return knownWords(ids, opts).map((e) => wordHtml(e, opts)).join('');
  }

  // ---------------- the card ----------------

  function imageUrl(cardId, faceIndex) {
    return SOURCE ? SOURCE.imageUrl(cardId, faceIndex) : '';
  }

  // In the phone app the picture comes over the socket later (source.image,
  // called by wireImages): the element then stands without a src, its id and
  // face in data attributes, and its box keeps the space until it arrives.
  const deferredPic = (face) => !!(SOURCE && typeof SOURCE.isApp === 'function' && SOURCE.isApp() && face && face.image === true);

  function faceImageSrc(card, face, index) {
    if (!face || !has(face.image)) return '';
    if (typeof face.image === 'string') return face.image;
    return face.image === true ? imageUrl(card && card.id, index) : '';
  }

  // Planes and phenomena are printed sideways; their picture is turned by 90 degrees (cast.css).
  function isSideways(faceOrType) {
    const type = typeof faceOrType === 'string' ? faceOrType : textOf(faceOrType && faceOrType.type);
    return /\b(Plane|Phenomenon)\b/.test(type);
  }

  // The German texts of a face, only when the face really has German rules text
  // (the same rule as the card sheet). A one-face card may carry them on the card itself.
  function deOf(face, card) {
    const de = face && face.de && typeof face.de === 'object' ? face.de : null;
    if (de && has(de.text)) return de;
    const own = card && card.de && typeof card.de === 'object' ? card.de : null;
    const oneFace = !Array.isArray(card && card.faces) || card.faces.length <= 1;
    return own && has(own.text) && oneFace ? own : null;
  }

  // Name, type and text of a face, large: what stands when there is no picture.
  function faceTextHtml(card, face, index, opts = {}) {
    const f = face || {};
    const de = isDe(opts) ? deOf(f, card) : null;
    const name = de && has(de.name) ? textOf(de.name) : textOf(f.name);
    const type = de && has(de.type) ? textOf(de.type) : textOf(f.type);
    const body = de ? textOf(de.text) : textOf(f.text);
    const parts = [];
    if (name) parts.push(`<h3 class="cast-facename"${de && has(de.name) ? ' lang="de"' : ''}>${esc(name)}</h3>`);
    if (type) parts.push(`<p class="cast-type"${de && has(de.type) ? ' lang="de"' : ''}>${esc(type)}</p>`);
    if (body) parts.push(`<p class="cast-text"${de ? ' lang="de"' : ''}>${esc(body).replace(/\r\n|\r|\n/g, '<br>\n')}</p>`);
    return `<div class="cast-facetext"${opts.hiddenText ? ' hidden' : ''}>${parts.join('')}</div>`;
  }

  // One face: its picture when it has one (the text of the face hidden behind it, shown
  // when the picture cannot load), else its text at once; the artist line below, as in the sheet.
  function faceHtml(card, face, index, opts = {}) {
    const t = tWith(opts);
    const f = face || {};
    const src = faceImageSrc(card, f, index);
    let html = '<section class="cast-face">';
    if (src) {
      const side = isSideways(f) ? ' is-sideways' : '';
      const alt = textOf(f.name) || textOf(card && card.name);
      const shot = deferredPic(f)
        ? `<img class="cast-img" data-card-id="${esc(card && card.id)}" data-face="${esc(index)}" alt="${esc(alt)}" loading="lazy">`
        : `<img class="cast-img" src="${esc(src)}" alt="${esc(alt)}" loading="lazy">`;
      html += `<div class="cast-picbox${side}">${shot}</div>`;
      html += faceTextHtml(card, f, index, { ...opts, hiddenText: true });
    } else {
      html += faceTextHtml(card, f, index, opts);
    }
    if (has(f.artist)) html += `<p class="cast-artist">${esc(t('cards.illustratedBy', { artist: textOf(f.artist) }))}</p>`;
    return html + '</section>';
  }

  // The answer of source.card in one shape:
  // { card, source, words } (a bare card is taken as it is, for old stand-ins).
  function normData(data, opts = {}) {
    if (data && data.card && typeof data.card === 'object') {
      return {
        card: data.card,
        source: textOf(data.source || opts.source || ''),
        words: Array.isArray(data.words) ? data.words : (Array.isArray(opts.words) ? opts.words : []),
      };
    }
    return {
      card: data && typeof data === 'object' ? data : {},
      source: textOf(opts.source || ''),
      words: Array.isArray(opts.words) ? opts.words : [],
    };
  }

  function hasCard(card) {
    return !!(card && (has(card.name) || (Array.isArray(card.faces) && card.faces.length)));
  }

  // The whole card: the faces (both faces of a two-face card), the copyright line and the
  // source name as plain text (a TV has nothing to tap), below or beside at most four keywords.
  function cardHtml(data, opts = {}) {
    const t = tWith(opts);
    const { card, source, words } = normData(data, opts);
    const faces = Array.isArray(card.faces) ? card.faces : (hasCard(card) ? [card] : []);
    const faceHtmls = faces.map((f, i) => faceHtml(card, f, i, opts)).join('');
    const name = sourceName(source, opts);
    let credit = `<p class="cast-copy" lang="en">${esc('™ & © Wizards of the Coast')}</p>`;
    if (name) credit += `<p class="cast-source">${esc(name)} · ${esc(t('cards.noGuarantee'))}</p>`;
    const wordHtmls = wordsHtml(words, opts);
    return `<div class="cast-card"><div class="cast-faceswrap${faces.length > 1 ? ' cast-faceswrap-two' : ''}"><div class="cast-faces${faces.length > 1 ? ' cast-faces-two' : ''}">${faceHtmls}</div>`
      + `<div class="cast-credit">${credit}</div></div>`
      + (wordHtmls ? `<div class="cast-words">${wordHtmls}</div>` : '')
      + '</div>';
  }

  // ---------------- the panel ----------------

  // "Shown by <name>" / "Gezeigt von <name>"; the game master stands as ''.
  function shownByHtml(cast, opts = {}) {
    const t = tWith(opts);
    const by = cast && cast.by != null ? String(cast.by) : '';
    const text = by === '' ? t('cast.gameMaster') : t('cast.shownBy', { name: by });
    return `<p class="cast-by">${esc(text)}</p>`;
  }

  // Only the name, large: while the card loads and when loading it failed.
  function nameHtml(cast, opts = {}) {
    return `<p class="cast-big">${esc(cast && cast.name)}</p>`;
  }

  // A shown keyword: its name large with its explanation. An unknown word shows its name only.
  function wordCastHtml(cast, opts = {}) {
    const entry = cast ? entryById(cast.id, opts) : null;
    if (!entry) return nameHtml(cast, opts);
    const de = isDe(opts);
    const nameLang = de && has(entry.de) ? 'de' : 'en';
    const text = wordText(entry, opts);
    let html = `<div class="cast-wordcast"><h2 class="cast-big" lang="${nameLang}">${esc(wordName(entry, opts))}</h2>`;
    if (text) html += `<p class="cast-wordcast-text" lang="${de && has(entry.text && entry.text.de) ? 'de' : 'en'}">${esc(text)}</p>`;
    return html + '</div>';
  }

  // The content of the panel for one showing: data is the card answer (null while loading
  // or after a failed load: then only the name stands).
  function panelHtml(cast, data, opts = {}) {
    let main = '';
    if (cast && cast.kind === 'word') main = wordCastHtml(cast, opts);
    else if (cast && cast.kind === 'card' && data && hasCard(normData(data, opts).card)) main = cardHtml(data, opts);
    else main = nameHtml(cast, opts);
    return `<div class="cast-in">${main}${shownByHtml(cast, opts)}</div>`;
  }

  // The same showing twice (kind, id and seq): the panel does not change and the card is not loaded again.
  function isSameCast(a, b) {
    return !!(a && b && a.seq === b.seq && a.kind === b.kind && textOf(a.id) === textOf(b.id));
  }

  // ---------------- the browser part ----------------

  // attach({ el, lang, animations, fetchCard, onLayout }) -> { sync(cast), hide(), fit() }
  // lang(): 'en' | 'de'; animations(): true when movement is on;
  // fetchCard(id, signal): the card answer; onLayout(open): the panel took its space or gave it back.
  function attach(ctx = {}) {
    const el = ctx.el || (typeof document !== 'undefined' ? document.getElementById('cast') : null);
    if (!el) return { sync() {}, hide() {}, fit() {}, isOpen: () => false };

    let shown = null; // the cast on screen { seq, kind, id }
    let data = null; // its card answer, when loaded
    let run = 0; // grows with every showing: a late answer of an earlier card is dropped
    let controller = null;
    let open = false;
    let hideTimer = null;
    let fitTimer = null;
    let scale = 1;

    const doc = typeof document !== 'undefined' ? document : null;
    const animationsOn = () => (typeof ctx.animations === 'function' ? !!ctx.animations() : true);
    const settleMs = () => (animationsOn() ? 230 : 30);

    function langNow() {
      try { return typeof ctx.lang === 'function' ? ctx.lang() : ctx.lang; } catch (e) { return undefined; }
    }

    function optsNow(extra = {}) {
      return { entries: ctx.entries, parts: ctx.parts, ...extra, lang: langNow() };
    }

    function picFallback(img) {
      const face = img && img.closest ? img.closest('.cast-face') : null;
      if (face) {
        face.classList.add('is-nopic');
        const text = face.querySelector('.cast-facetext');
        if (text) text.hidden = false;
      }
      if (img && img.remove) img.remove();
      if (open) fitLater(); // the text that stands now takes its place: fit again
    }

    function wireImages() {
      if (typeof el.querySelectorAll !== 'function') return;
      el.querySelectorAll('img.cast-img').forEach((img) => {
        // A picture asked over the socket (in the app): source.js fills the
        // element when it arrives, or lets the error listener show the text.
        if (SOURCE && img.dataset && img.dataset.cardId) SOURCE.image(img, img.dataset.cardId, img.dataset.face);
        else if (img.complete && img.naturalWidth === 0) picFallback(img);
      });
    }

    function render() {
      if (!shown) return;
      el.style.setProperty('--cast-scale', String(scale));
      el.innerHTML = panelHtml(shown, data, optsNow());
      wireImages();
    }

    // Does the content stand taller than the panel? The words and the wordcast clip their own
    // overflow, so they are asked themselves, not only the panel inside (.cast-in). Every face
    // is asked too: in a wide panel a face is height-bound and clips its text (two faces shown
    // as text), and the second face can overflow while the first still fits.
    function overflows() {
      if (typeof el.querySelector !== 'function') return false;
      const tooTall = (part) => !!(part && part.scrollHeight > part.clientHeight + 1);
      const parts = ['.cast-in', '.cast-card', '.cast-faceswrap', '.cast-words', '.cast-wordcast'];
      if (parts.some((sel) => tooTall(el.querySelector(sel)))) return true;
      if (typeof el.querySelectorAll !== 'function') return false;
      return [...el.querySelectorAll('.cast-face'), ...el.querySelectorAll('.cast-facetext')].some(tooTall);
    }

    // What does not fit goes: first keywords from the back (never a cut text, never scrolling),
    // then the sizes step down. The last steps are for long face texts without pictures, where
    // smaller sizes are the only way out. Only after the panel stands at its size.
    function fit() {
      if (!shown || !open) return;
      scale = 1;
      render();
      let words = el.querySelectorAll ? el.querySelectorAll('.cast-word') : [];
      while (overflows() && words.length) {
        words[words.length - 1].remove();
        words = el.querySelectorAll('.cast-word');
      }
      for (const next of [0.85, 0.7, 0.55, 0.45]) {
        if (!overflows()) break;
        scale = next;
        el.style.setProperty('--cast-scale', String(scale));
      }
    }

    function fitLater(ms = settleMs()) {
      if (fitTimer) clearTimeout(fitTimer);
      fitTimer = setTimeout(() => { fitTimer = null; fit(); }, ms);
    }

    function openPanel() {
      if (open) return;
      open = true;
      if (hideTimer) { clearTimeout(hideTimer); hideTimer = null; }
      el.classList.remove('hidden');
      void el.offsetWidth; // the transition of flex-basis needs the start value first
      el.classList.add('cast-open');
      if (typeof ctx.onLayout === 'function') ctx.onLayout(true);
    }

    function closePanel() {
      if (!open) return;
      open = false;
      el.classList.remove('cast-open');
      if (typeof ctx.onLayout === 'function') ctx.onLayout(false);
      const done = () => {
        hideTimer = null;
        if (open) return;
        el.classList.add('hidden');
        el.innerHTML = '';
      };
      if (animationsOn()) hideTimer = setTimeout(done, 200);
      else done();
    }

    function stopFetch() {
      if (controller && typeof controller.abort === 'function') controller.abort();
      controller = null;
    }

    // One showing. The same showing again (the state is pushed often) keeps its card;
    // a new language draws it again from the card that is loaded.
    function sync(cast, opts = {}) {
      if (!cast || typeof cast !== 'object') { hide(); return; }
      const lang = opts.lang || langNow();
      if (shown && isSameCast(shown, cast)) {
        if (langOf(lang) !== langOf(shown.lang)) {
          // only the language changed: draw again, the loaded card stays
          shown = { ...cast, lang };
          render();
          fitLater();
        }
        return;
      }
      run += 1;
      const myRun = run;
      shown = { ...cast, lang };
      data = null;
      scale = 1;
      stopFetch();
      openPanel();
      render(); // the name at once, so the panel stands before the card is loaded
      fitLater();
      if (cast.kind !== 'card' || !has(cast.id)) return;
      controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const signal = controller ? controller.signal : undefined;
      const load = ctx.fetchCard ? ctx.fetchCard(cast.id, signal)
        : SOURCE.card(cast.id, signal);
      Promise.resolve(load).then((answer) => {
        // A late answer of an earlier card must never replace a newer one (compare seq).
        if (myRun !== run || !shown || shown.seq !== cast.seq || textOf(shown.id) !== textOf(cast.id)) return;
        data = answer;
        render();
        fitLater();
      }).catch(() => {
        if (myRun !== run || !shown || shown.seq !== cast.seq) return;
        data = null; // loading failed: only the name stands
        render();
        fitLater();
      });
    }

    function hide() {
      run += 1;
      stopFetch();
      shown = null;
      data = null;
      scale = 1;
      closePanel();
    }

    if (typeof el.addEventListener === 'function') {
      el.addEventListener('error', (e) => {
        if (e.target && e.target.tagName === 'IMG') picFallback(e.target);
      }, true);
    }
    if (typeof ResizeObserver !== 'undefined' && typeof el === 'object') {
      const ro = new ResizeObserver(() => { if (open) fitLater(200); });
      ro.observe(el);
    }
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('resize', () => { if (open) fitLater(200); });
    }
    if (doc && doc.fonts && typeof doc.fonts.ready?.then === 'function') {
      doc.fonts.ready.then(() => { if (open) fitLater(); }).catch(() => {});
    }

    return {
      sync,
      hide,
      fit,
      isOpen: () => open,
      // the seq on screen, for tests and the caller
      get seq() { return shown ? shown.seq : null; },
    };
  }

  const api = {
    attach,
    esc,
    langOf,
    isDe,
    tFor,
    texts: TEXTS,
    MAX_WORDS,
    entriesOf,
    entryById,
    keywordById: entryById,
    wordName,
    wordText,
    wordHtml,
    knownWords,
    wordsHtml,
    imageUrl,
    faceImageSrc,
    isSideways,
    deOf,
    faceTextHtml,
    faceHtml,
    cardHtml,
    shownByHtml,
    byHtml: shownByHtml,
    nameHtml,
    wordCastHtml,
    panelHtml,
    sourceName,
    isSameCast,
    hasCard,
  };

  root.VLCast = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
