// The card search sheet: a <dialog> with a search field, a list of results and one card.
// All texts from the server are escaped. The parts without DOM (the HTML of the list and of a
// card, the order of the requests) are exported too, so they can be tested in plain Node.
'use strict';

(function () {
  // Texts: in the browser the card texts (texts.js, loaded before this file), in Node the same file.
  const TEXTS = typeof VLCardTexts !== 'undefined' ? VLCardTexts
    : (typeof require === 'function' ? require('./texts.js') : null);

  // The reads (search, card, picture): source.js, loaded before this file; in Node the same file.
  const SOURCE = typeof VLCardSource !== 'undefined' ? VLCardSource
    : (typeof require === 'function' ? require('./source.js') : null);

  // The card sources stand once in i18n.js (loaded by the pages that open
  // this sheet, and by the console); in Node the same file is required here.
  const FALLBACK_HELPER = typeof require === 'function'
    ? (() => { try { return require('../i18n.js').cardSourcesFor; } catch (e) { return null; } })()
    : null;

  function sharedSourcesFor(id) {
    const helper = typeof I18N !== 'undefined' && I18N && typeof I18N.cardSourcesFor === 'function'
      ? I18N.cardSourcesFor : FALLBACK_HELPER;
    if (!helper) return [];
    const list = helper(id);
    return Array.isArray(list) ? list.filter((x) => x && x.name && x.url) : [];
  }

  // The keyword explanations (keywords-1..4.js): in the browser they push their lists to
  // VLKeywordParts, in Node they are required here. One missing file loses only its words.
  let nodeWords = null;
  function nodeKeywordEntries() {
    if (nodeWords) return nodeWords;
    nodeWords = [];
    if (typeof require !== 'function') return nodeWords;
    for (const file of ['./keywords-1.js', './keywords-2.js', './keywords-3.js', './keywords-4.js']) {
      try {
        const list = require(file);
        if (Array.isArray(list)) nodeWords.push(...list);
      } catch (e) { /* this part is missing; the rest stays */ }
    }
    return nodeWords;
  }

  // VLKeywordParts holds one list per file; a flat list of entries works too.
  function flattenWords(parts) {
    const out = [];
    for (const part of Array.isArray(parts) ? parts : []) {
      if (Array.isArray(part)) out.push(...part);
      else if (part && typeof part === 'object') out.push(part);
    }
    return out;
  }

  // All keyword entries: an explicit list (opts.entries for tests and the demo),
  // else VLKeywordParts, else the Node files.
  function keywordEntries(opts) {
    const given = opts && (opts.entries || opts.keywordEntries || opts.keywordsList);
    if (Array.isArray(given)) return flattenWords(given);
    const parts = typeof VLKeywordParts !== 'undefined' ? VLKeywordParts : null;
    if (Array.isArray(parts) && parts.length) return flattenWords(parts);
    return nodeKeywordEntries();
  }

  function findKeyword(id, opts) {
    if (!has(id)) return null;
    const want = textOf(id);
    return keywordEntries(opts).find((w) => w && textOf(w.id) === want) || null;
  }

  // The words of an answer, as clean ids: at most max of them, in the given order.
  function normWords(data, max = 10) {
    const list = Array.isArray(data) ? data : (data && Array.isArray(data.words) ? data.words : []);
    const out = [];
    for (const id of list) {
      if (typeof id !== 'string') continue;
      const text = id.trim();
      if (text && !out.includes(text)) out.push(text);
      if (out.length >= max) break;
    }
    return out;
  }

  function textT(key, params) {
    const src = typeof VLCardTexts !== 'undefined' ? VLCardTexts : TEXTS;
    return src && typeof src.t === 'function' ? src.t(key, params) : key;
  }

  // Escaping, like VL.esc (used when common.js is there, checked at call time).
  function esc(s) {
    const own = String(s == null ? '' : s).replace(/[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
    const vl = typeof VL !== 'undefined' ? VL : null;
    return vl && typeof vl.esc === 'function' ? vl.esc(s == null ? '' : s) : own;
  }

  const has = (v) => v != null && String(v) !== '';
  const textOf = (v) => (v == null ? '' : String(v));

  // The t function of one call: opts.t, else opts.lang, else the browser's language.
  function tWith(opts) {
    if (opts && typeof opts.t === 'function') return opts.t;
    const lang = opts && opts.lang;
    const src = typeof VLCardTexts !== 'undefined' ? VLCardTexts : TEXTS;
    if (lang && src && typeof src.tFor === 'function') return (k, p) => src.tFor(lang, k, p);
    return textT;
  }

  // The language of the page: opts.lang, else opts.t, else the browser's language.
  function pageIsDe(opts) {
    if (opts && typeof opts.lang === 'string' && opts.lang) {
      return opts.lang.toLowerCase().startsWith('de');
    }
    const src = typeof VLCardTexts !== 'undefined' ? VLCardTexts : TEXTS;
    if ((!opts || typeof opts.t !== 'function') && src && typeof src.currentLang === 'function') {
      return src.currentLang() === 'de';
    }
    try { return tWith(opts)('cards.title') === 'Karten'; } catch (e) { return false; }
  }

  // The language of the card texts; an explicit wish (the toggle) wins over the page language.
  // english/showEnglish only count when true: false is the normal state on every page.
  function cardLang(opts) {
    if (opts && (opts.cardLang === 'de' || opts.cardLang === 'en')) return opts.cardLang;
    if (opts && typeof opts.showDe === 'boolean') return opts.showDe ? 'de' : 'en';
    if (opts && opts.english === true) return 'en';
    if (opts && opts.showEnglish === true) return 'en';
    if (opts && typeof opts.textLang === 'string' && opts.textLang) {
      return opts.textLang.toLowerCase().startsWith('de') ? 'de' : 'en';
    }
    return pageIsDe(opts) ? 'de' : 'en';
  }

  function hasExplicitCardLang(opts) {
    return !!(opts && (opts.cardLang === 'de' || opts.cardLang === 'en'
      || typeof opts.showDe === 'boolean' || opts.english === true
      || opts.showEnglish === true
      || (typeof opts.textLang === 'string' && opts.textLang)));
  }

  // The German texts of a face, only when the face really has German rules text.
  // A one-face card may also carry them on the card itself.
  function deOf(face, card) {
    const de = face && face.de && typeof face.de === 'object' ? face.de : null;
    if (de && has(de.text)) return de;
    const own = card && card.de && typeof card.de === 'object' ? card.de : null;
    const oneFace = !Array.isArray(card && card.faces) || card.faces.length <= 1;
    return own && has(own.text) && oneFace ? own : null;
  }

  // The name of a keyword in the page's language; in German the English name stays
  // small below it (like the German card name in the results).
  function wordNameHtml(entry, opts = {}) {
    const enName = textOf(entry && entry.name);
    const deName = textOf(entry && entry.de);
    if (pageIsDe(opts) && deName) {
      const small = enName && enName !== deName
        ? `<span class="vlcards-word-name-en" lang="en">${esc(enName)}</span>` : '';
      return `<span class="vlcards-word-name" lang="de">${esc(deName)}</span>${small}`;
    }
    return `<span class="vlcards-word-name" lang="en">${esc(enName)}</span>`;
  }

  // The explanation in the page's language; English is the fallback like everywhere.
  function wordTextOf(entry, opts = {}) {
    const texts = entry && entry.text && typeof entry.text === 'object' ? entry.text : {};
    if (pageIsDe(opts) && has(texts.de)) return textOf(texts.de);
    return textOf(texts.en || texts.de);
  }

  function wordIdPart(id) {
    return textOf(id).replace(/[^a-zA-Z0-9_-]+/g, '-');
  }

  // The entries for these ids, in order, without repeats; unknown ids are skipped.
  function wordsOf(ids, opts = {}) {
    const out = [];
    const seen = new Set();
    for (const id of normWords(ids, 10000)) {
      if (seen.has(id)) continue;
      seen.add(id);
      const entry = findKeyword(id, opts);
      if (entry && has(entry.id)) out.push(entry);
    }
    return out;
  }

  // The keywords of a card, below its text: one button per word; a tap opens its
  // explanation right below it (the DOM code in onMainClick, the motion in cards.css).
  function keywordsHtml(ids, opts = {}) {
    const words = wordsOf(ids, opts);
    if (!words.length) return '';
    const t = tWith(opts);
    const items = words.map((entry) => {
      const boxId = `vlcards-word-${wordIdPart(entry.id)}`;
      return `<div class="vlcards-keyword"><button type="button" class="vlcards-word-btn" data-word-toggle="${esc(entry.id)}" aria-expanded="false" aria-controls="${esc(boxId)}">`
        + `${wordNameHtml(entry, opts)}</button>`
        + `<div class="vlcards-word-text" id="${esc(boxId)}" aria-hidden="true"><div class="vlcards-word-text-in">`
        + `<p lang="${pageIsDe(opts) ? 'de' : 'en'}">${esc(wordTextOf(entry, opts))}</p></div></div></div>`;
    }).join('');
    return `<section class="vlcards-keywords"><h3 class="vlcards-keywords-title">${esc(t('cards.keywords'))}</h3>${items}</section>`;
  }

  // The keyword group above the cards in the search results (at most 10 words).
  function searchWordsHtml(ids, opts = {}) {
    const words = wordsOf(normWords(ids, 10), opts);
    if (!words.length) return '';
    const t = tWith(opts);
    const items = words.map((entry) =>
      `<li><button type="button" class="vlcards-result vlcards-word-result" data-word-id="${esc(entry.id)}">${wordNameHtml(entry, opts)}</button></li>`).join('');
    return `<div class="vlcards-wordgroup"><h3 class="vlcards-keywords-title">${esc(t('cards.keywords'))}</h3><ul class="vlcards-results">${items}</ul></div>`;
  }

  // One keyword in full: Back, its name (English small in German) and its explanation.
  function wordHtml(entry, opts = {}) {
    const t = tWith(opts);
    const w = entry || {};
    const deName = textOf(w.de);
    const enName = textOf(w.name);
    const showDe = pageIsDe(opts) && deName;
    const titleName = showDe ? deName : enName;
    const head = titleName
      ? `<div class="vlcards-titleblock"><h2 class="vlcards-name" lang="${showDe ? 'de' : 'en'}">${esc(titleName)}</h2>`
        + (showDe && enName && enName !== deName ? `<p class="vlcards-name-en" lang="en">${esc(enName)}</p>` : '') + '</div>'
      : '';
    const text = wordTextOf(w, opts);
    const body = text ? `<p class="vlcards-word-body" lang="${pageIsDe(opts) ? 'de' : 'en'}">${esc(text)}</p>` : '';
    return `<div class="vlcards-detail vlcards-word-detail">`
      + `<div class="vlcards-toprow"><button type="button" class="btn vlcards-back" data-action="back">← ${esc(t('cards.back'))}</button>${head}</div>`
      + `${body}</div>`;
  }

  // ---------------- pure HTML (no DOM) ----------------

  // The picture of one face: the server route for a printing, or a direct URL (the demo).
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

  // Planes and phenomena are printed sideways; their picture is turned by 90 degrees (cards.css).
  function isSideways(faceOrType) {
    const type = typeof faceOrType === 'string' ? faceOrType : textOf(faceOrType && faceOrType.type);
    return /\b(Plane|Phenomenon)\b/.test(type);
  }

  // Power/toughness, or loyalty, or defense; '' when a face has none of them.
  function statLine(face) {
    if (!face) return '';
    if (has(face.power) && has(face.toughness)) return `${textOf(face.power)}/${textOf(face.toughness)}`;
    if (has(face.loyalty)) return textOf(face.loyalty);
    if (has(face.defense)) return textOf(face.defense);
    return '';
  }

  // The picture box of a face. It keeps its space (aspect-ratio) until the picture is there;
  // a picture that fails to load gets the small line from the DOM code.
  function picHtml(card, face, index, optsOrT) {
    // No picture at all (image '' or false, as the server sends it): no picture
    // area and no request, the text takes the whole width. The small line is
    // there hidden in the box and only shows when a picture (image true, or a
    // direct address) could not be loaded.
    if (!face || face.image === false || face.image === '') return '';
    const src = faceImageSrc(card, face, index);
    if (!src) return '';
    const t = typeof optsOrT === 'function' ? optsOrT : tWith(optsOrT);
    const side = isSideways(face) ? ' is-sideways' : '';
    const none = esc(t('cards.noPicture'));
    const alt = textOf(face.name) || textOf(card && card.name);
    const shot = deferredPic(face)
      ? `<img class="vlcards-img" data-card-id="${esc(card && card.id)}" data-face="${esc(index)}" alt="${esc(alt)}" loading="lazy">`
      : `<img class="vlcards-img" src="${esc(src)}" alt="${esc(alt)}" loading="lazy">`;
    return `<div class="vlcards-picbox${side}">${shot}`
      + `<p class="vlcards-nopic" hidden>${none}</p></div>`;
  }

  // {2}, {W/U}, {T}: a small round chip with the symbol. The text in braces stays in the
  // aria-label for screen readers. {T} shows as T: the arrow is missing in some fonts.
  // Everything else is escaped; the symbol itself is escaped too, so no HTML can come through.
  function symbolsHtml(value) {
    return textOf(value).split(/(\{[^{}\s]{1,16}\})/g).map((part) => {
      if (!/^\{[^{}\s]{1,16}\}$/.test(part)) return esc(part).replace(/\r\n|\r|\n/g, '<br>\n');
      return `<span class="vlcards-sym" role="img" aria-label="${esc(part)}">${esc(part.slice(1, -1))}</span>`;
    }).join('');
  }

  // One face: its picture and its text. The name is only a heading when the card has several faces
  // or the face has another name than the card.
  function faceHtml(card, face, index, opts = {}) {
    const t = tWith(opts);
    const f = face || {};
    const faces = card && Array.isArray(card.faces) ? card.faces : [];
    const de = cardLang(opts) === 'de' ? deOf(f, card) : null;
    const faceName = de && has(de.name) ? textOf(de.name) : textOf(f.name);
    const typeText = de && has(de.type) ? textOf(de.type) : textOf(f.type);
    const bodyText = de ? textOf(de.text) : textOf(f.text);
    const parts = [];
    if (has(f.name) && (faces.length > 1 || textOf(f.name) !== textOf(card && card.name))) {
      const nameLang = de && has(de.name) ? ' lang="de"' : '';
      parts.push(`<h3 class="vlcards-face-name"${nameLang}>${esc(faceName)}</h3>`);
      if (de && has(de.name) && has(f.name) && textOf(f.name) !== faceName) {
        parts.push(`<p class="vlcards-name-en vlcards-face-name-en" lang="en">${esc(f.name)}</p>`);
      }
    }
    if (has(f.mana)) parts.push(`<p class="vlcards-mana">${symbolsHtml(f.mana)}</p>`);
    if (has(typeText)) {
      const typeLang = de && has(de.type) ? ' lang="de"' : '';
      parts.push(`<p class="vlcards-type"${typeLang}>${esc(typeText)}</p>`);
    }
    if (has(bodyText)) {
      const textLang = de ? ' lang="de"' : '';
      parts.push(`<p class="vlcards-text"${textLang}>${symbolsHtml(bodyText)}</p>`);
    }
    const stat = statLine(f);
    if (stat) parts.push(`<p class="vlcards-stat">${esc(stat)}</p>`);
    if (has(f.artist)) parts.push(`<p class="vlcards-artist">${esc(t('cards.illustratedBy', { artist: textOf(f.artist) }))}</p>`);
    return `<section class="vlcards-face">${picHtml(card, f, index, t)}<div class="vlcards-face-text">${parts.join('')}</div></section>`;
  }

  // The rulings as a closed <details> with their number; '' without rulings.
  function rulingsHtml(rulings, opts = {}) {
    const t = tWith(opts);
    const list = (Array.isArray(rulings) ? rulings : []).filter((r) => r && typeof r === 'object');
    if (!list.length) return '';
    const items = list.map((r) => {
      const when = has(r.date) ? `<time datetime="${esc(r.date)}">${esc(r.date)}</time> ` : '';
      return `<li>${when}${symbolsHtml(r.text)}</li>`;
    }).join('');
    return `<details class="vlcards-rulings"><summary>${esc(t('cards.rulings', { n: list.length }))}</summary>`
      + `<ul class="vlcards-rulings-list" lang="en">${items}</ul></details>`;
  }

  // Where the card data comes from; only the known sources get a link, and
  // 'both' gets both of them. Their names and addresses come from i18n.js.
  function sourcesOf(card, opts) {
    const raw = (opts && opts.source) || (card && card.source) || '';
    return sharedSourcesFor(textOf(raw));
  }

  // The whole card detail: Back, the faces (the second below the first), the copyright line, the rulings.
  // The card texts are English (lang="en"), in German only the faces with German text (lang="de");
  // the Back button is the page's language.
  function cardHtml(card, rulings, opts = {}) {
    const t = tWith(opts);
    const c = card || {};
    const faces = Array.isArray(c.faces) ? c.faces : [];
    const wantDe = cardLang(opts) === 'de';
    const hasDe = faces.some((f) => deOf(f, c));
    const showToggle = hasDe && (pageIsDe(opts) || hasExplicitCardLang(opts));
    const enName = textOf(c.name) || textOf(faces[0] && faces[0].name);
    let deTitle = '';
    if (hasDe && faces.length) {
      const names = faces.map((f) => {
        const de = deOf(f, c);
        return de && has(de.name) ? textOf(de.name) : textOf(f && f.name);
      });
      deTitle = faces.length > 1 ? names.join(' // ') : (names[0] || enName);
    }
    let titleName = enName;
    let titleLang = 'en';
    if (wantDe && deTitle) {
      titleName = deTitle;
      titleLang = faces.some((f) => { const de = deOf(f, c); return de && has(de.name); }) ? 'de' : 'en';
    }
    let head = titleName ? `<h2 class="vlcards-name" lang="${titleLang}">${esc(titleName)}</h2>` : '';
    if (head && showToggle && deTitle && enName && deTitle !== enName) {
      // The English name small below the title. Empty in the English view, so nothing jumps.
      const small = wantDe
        ? `<p class="vlcards-name-en" lang="en">${esc(enName)}</p>`
        : '<p class="vlcards-name-en" lang="en" aria-hidden="true"></p>';
      head = `<div class="vlcards-titleblock">${head}${small}</div>`;
    }
    const langBtn = showToggle
      ? `<div class="vlcards-langrow"><button type="button" class="vlcards-langbtn" data-action="toggle-lang">${esc(wantDe ? t('cards.englishText') : t('cards.germanText'))}</button></div>`
      : '';
    const srcs = sourcesOf(c, opts);
    const sourceHtml = srcs.length
      ? `<p class="vlcards-source">${srcs.map((src) => `<a href="${esc(src.url)}" target="_blank" rel="noopener noreferrer">${esc(src.name)}</a>`).join(' · ')} · ${esc(t('cards.noGuarantee'))}</p>`
      : '';
    const body = faces.map((f, i) => faceHtml(c, f, i, opts)).join('');
    const words = opts && Array.isArray(opts.words) ? opts.words : c.words;
    return `<div class="vlcards-detail">`
      + `<div class="vlcards-toprow"><button type="button" class="btn vlcards-back" data-action="back">← ${esc(t('cards.back'))}</button>${head}</div>`
      + langBtn
      + `<div class="vlcards-detail-main" lang="en">${body}</div>${keywordsHtml(words, opts)}`
      + `<p class="vlcards-copyright" lang="en">${esc('™ & © Wizards of the Coast')}</p>${sourceHtml}`
      + `${rulingsHtml(rulings, opts)}</div>`;
  }

  // The German name of a search hit: the one format the store really sends
  // (store.search: { id, name, type, de: '<German name>' } for a German hit).
  function hitDeName(hit) {
    if (!hit || typeof hit !== 'object') return '';
    return typeof hit.de === 'string' && has(hit.de) ? textOf(hit.de) : '';
  }

  // The search results: one button per card, name and type. In German a hit found
  // by its German name shows that name first and the English one below it (the
  // button is a column, so the two lines stack).
  function resultsHtml(cards, opts = {}) {
    const list = Array.isArray(cards) ? cards : [];
    // The keyword group stands above the cards (from the words of the search answer).
    const group = opts && opts.words ? searchWordsHtml(opts.words, opts) : '';
    if (!list.length) return group;
    const showDe = pageIsDe(opts);
    const items = list.map((c) => {
      const card = c || {};
      const type = has(card.type) ? `<span class="vlcards-result-type" lang="en">${esc(card.type)}</span>` : '';
      const deName = showDe ? hitDeName(card) : '';
      const enName = textOf(card.name);
      let nameHtml;
      if (deName) {
        // German name first, English name below it as its own line of the button.
        const below = enName && enName !== deName
          ? `<span class="vlcards-result-name-en" lang="en">${esc(enName)}</span>` : '';
        nameHtml = `<span class="vlcards-result-name" lang="de">${esc(deName)}</span>${below}`;
      } else {
        nameHtml = `<span class="vlcards-result-name" lang="en">${esc(card.name)}</span>`;
      }
      return `<li><button type="button" class="vlcards-result" data-card-id="${esc(card.id)}">`
        + `${nameHtml}${type}</button></li>`;
    }).join('');
    return `${group}<ul class="vlcards-results">${items}</ul>`;
  }

  // The states of the list.
  function emptyHtml(opts = {}) {
    return `<p class="vlcards-state">${esc(tWith(opts)('cards.empty'))}</p>`;
  }

  function searchingHtml(opts = {}) {
    return `<p class="vlcards-state" role="status">${esc(tWith(opts)('cards.searching'))}</p>`;
  }

  function noneHtml(text, opts = {}) {
    return `<p class="vlcards-state">${esc(tWith(opts)('cards.none', { text: textOf(text) }))}</p>`;
  }

  // No connection, with "Try again"; opts.back adds the way back to the list (a card that did not load).
  function errorHtml(opts = {}) {
    const t = tWith(opts);
    const back = opts.back ? `<button type="button" class="btn vlcards-back" data-action="back">← ${esc(t('cards.back'))}</button>` : '';
    const retry = opts.retry === 'card' ? 'card' : 'search';
    return `<div class="vlcards-state vlcards-error">${back}<p>${esc(t('cards.noConnection'))}</p>`
      + `<button type="button" class="btn vlcards-retry" data-action="retry" data-retry="${retry}">${esc(t('cards.tryAgain'))}</button></div>`;
  }

  function stateHtml(kind, opts = {}) {
    if (kind === 'searching') return searchingHtml(opts);
    if (kind === 'none') return noneHtml(opts.text, opts);
    if (kind === 'error') return errorHtml(opts);
    return emptyHtml(opts);
  }

  // ---------------- the order of the requests ----------------

  // Only the newest run counts: starting a run aborts the one before it, and an old answer is dropped.
  function createLatestRun() {
    let runId = 0;
    let controller = null;
    function next() {
      runId += 1;
      if (controller) controller.abort();
      controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      return { id: runId, signal: controller ? controller.signal : undefined };
    }
    function current(id) { return id === runId; }
    function abort() {
      runId += 1;
      if (controller) controller.abort();
      controller = null;
    }
    return { next, current, abort, get id() { return runId; } };
  }

  // Runs fn(signal) as the newest request: null when a newer run has taken over, the value when still
  // current, and the error of the current run is thrown on.
  async function loadLatest(latest, fn) {
    const run = latest.next();
    try {
      const value = await fn(run.signal);
      return latest.current(run.id) ? value : null;
    } catch (e) {
      if (!latest.current(run.id)) return null;
      throw e;
    }
  }

  // Calls fn only after ms without a call; cancel() drops the waiting call.
  function debounce(fn, ms) {
    let timer = null;
    function wrapped(...args) {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => { timer = null; fn(...args); }, ms);
    }
    wrapped.cancel = () => { if (timer) clearTimeout(timer); timer = null; };
    return wrapped;
  }

  // ---------------- loading (through source.js) ----------------

  const defaultLoad = {
    search(text, signal) {
      return SOURCE.search(text, signal);
    },
    card(id, signal) {
      return SOURCE.card(id, signal);
    },
  };

  const normCards = (data) => (Array.isArray(data) ? data : (data && Array.isArray(data.cards) ? data.cards : []));
  const normCard = (data) => {
    const source = textOf((data && data.source) || '');
    const words = normWords(data);
    if (data && data.card) return { card: data.card, rulings: Array.isArray(data.rulings) ? data.rulings : [], source, words };
    return { card: data || {}, rulings: (data && Array.isArray(data.rulings) ? data.rulings : []), source, words };
  };

  // ---------------- the dialog (browser only) ----------------

  let dlg = null;
  let els = null;
  let currentLoad = defaultLoad;
  let currentAction = null;
  let currentOnState = null;
  let actionNote = ''; // the short line in the foot: why not, or the error of the server
  let lastPageState = null;
  let returnFocus = null;
  let view = 'list'; // 'list', 'detail' (one card) or 'word' (one keyword)
  let lastState = 'empty'; // empty | searching | results | none | error
  let lastCards = [];
  let lastWords = [];
  let lastQuery = '';
  let pendingText = '';
  let listScroll = 0;
  let selectedId = '';
  let detailCard = null;
  let detailRulings = [];
  let detailWords = [];
  let detailWord = null;
  let selectedWordId = '';
  let detailSource = '';
  let detailInEnglish = false;
  let detailSeq = 0;
  let cardTimer = null;
  const latest = createLatestRun();

  function makeEl(tag, cls, text) {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text != null) el.textContent = text;
    return el;
  }

  function writeMain(html) {
    const vl = typeof VL !== 'undefined' ? VL : null;
    if (vl && typeof vl.setHtml === 'function') vl.setHtml(els.main, html);
    else els.main.innerHTML = html;
  }

  function applyTexts() {
    els.title.textContent = textT('cards.title');
    els.closeBtn.textContent = textT('cards.close');
    els.searchLabel.textContent = textT('cards.searchLabel');
  }

  function hideAction() {
    if (!els) return;
    els.foot.hidden = true;
    els.actionBtn.textContent = '';
    els.actionBtn.disabled = false;
    if (els.actionNote) { els.actionNote.textContent = ''; els.actionNote.hidden = true; }
  }

  // The dialog is made once, on the first open().
  function ensureDialog() {
    if (dlg) return dlg;
    if (typeof document === 'undefined') return null;
    dlg = makeEl('dialog', 'vlcards-sheet');
    dlg.id = 'vlcardsSheet';
    dlg.setAttribute('aria-labelledby', 'vlcardsTitle');

    const box = makeEl('div', 'vlcards-box');
    const head = makeEl('div', 'vlcards-head');
    const titleRow = makeEl('div', 'vlcards-titlerow');
    const title = makeEl('h2', 'vlcards-title', '');
    title.id = 'vlcardsTitle';
    const closeBtn = makeEl('button', 'btn vlcards-close', '');
    closeBtn.type = 'button';
    titleRow.append(title, closeBtn);

    const field = makeEl('label', 'vlcards-field');
    const searchLabel = makeEl('span', 'vlcards-label', '');
    const searchInput = makeEl('input', 'vlcards-search');
    searchInput.type = 'search';
    searchInput.id = 'vlcardsSearch';
    searchInput.maxLength = 100;
    searchInput.autocomplete = 'off';
    searchInput.setAttribute('enterkeyhint', 'search');
    field.htmlFor = searchInput.id;
    field.append(searchLabel, searchInput);
    head.append(titleRow, field);

    const main = makeEl('div', 'vlcards-main');
    const foot = makeEl('div', 'vlcards-foot');
    foot.hidden = true;
    const actionNote = makeEl('p', 'vlcards-action-note', '');
    actionNote.setAttribute('role', 'status');
    actionNote.hidden = true;
    const actionBtn = makeEl('button', 'btn primary vlcards-action', '');
    actionBtn.type = 'button';
    foot.append(actionNote, actionBtn);

    box.append(head, main, foot);
    dlg.append(box);
    (document.body || document.documentElement).appendChild(dlg);
    els = { box, title, closeBtn, searchLabel, searchInput, main, foot, actionBtn, actionNote };

    applyTexts();
    closeBtn.addEventListener('click', () => closeSheet());
    searchInput.addEventListener('input', onInput);
    actionBtn.addEventListener('click', onActionClick);
    main.addEventListener('click', onMainClick);
    main.addEventListener('error', (e) => { if (e.target && e.target.tagName === 'IMG') picFallback(e.target); }, true);
    dlg.addEventListener('cancel', (e) => { e.preventDefault(); closeSheet(); });
    dlg.addEventListener('close', onDialogClose);
    const vl = typeof VL !== 'undefined' ? VL : null;
    if (vl && typeof vl.onBackdrop === 'function') vl.onBackdrop(dlg, () => closeSheet());
    else {
      let pressed = null;
      dlg.addEventListener('pointerdown', (e) => { pressed = e.target; });
      dlg.addEventListener('click', (e) => { if (e.target === dlg && pressed === dlg) closeSheet(); });
    }
    return dlg;
  }

  // The list, from the state of the last search. restore keeps the scroll position of the list.
  function renderList({ restore = false } = {}) {
    hideAction();
    let html;
    if (lastState === 'results' && (lastCards.length || lastWords.length)) html = resultsHtml(lastCards, { words: lastWords });
    else if (lastState === 'none') html = noneHtml(lastQuery);
    else if (lastState === 'error') html = errorHtml();
    else if (lastState === 'searching') html = searchingHtml();
    else html = emptyHtml();
    writeMain(html);
    els.main.scrollTop = restore ? listScroll : 0;
  }

  // A picture that cannot be loaded: the space becomes the small line, the text stays.
  function picFallback(img) {
    const box = img && img.closest ? img.closest('.vlcards-picbox') : null;
    if (box) {
      box.classList.add('is-nopic');
      const line = box.querySelector('.vlcards-nopic');
      if (line) line.hidden = false;
    }
    if (img && img.remove) img.remove();
  }

  function wireImages() {
    els.main.querySelectorAll('img.vlcards-img').forEach((img) => {
      // A picture asked over the socket (in the app): source.js fills the
      // element when it arrives, or lets the error listener show the line.
      if (SOURCE && img.dataset && img.dataset.cardId) SOURCE.image(img, img.dataset.cardId, img.dataset.face);
      else if (img.complete && img.naturalWidth === 0) picFallback(img);
    });
  }

  // What the action acts on: the card itself, or a small object for a keyword
  // ({ kind: 'word', id, name, word }); both carry the English name as .name.
  function currentActionItem() {
    if (view === 'word' && detailWord) {
      return { kind: 'word', id: textOf(detailWord.id), name: textOf(detailWord.name), word: detailWord };
    }
    if (view === 'detail' && detailCard) return detailCard;
    return null;
  }

  // The foot of the sheet: the caller's action for this card or keyword. Its label
  // may change with the page state (VLCards.update), it can be off with a short line
  // why (hint), and a failed run shows its line there (actionNote), never an alert.
  function showAction() {
    const item = currentActionItem();
    if (!currentAction || !item || !els) return hideAction();
    let label = '';
    let hint = '';
    let disabled = false;
    try { label = typeof currentAction.label === 'function' ? currentAction.label(item) : ''; }
    catch (e) { label = ''; }
    try { hint = typeof currentAction.hint === 'function' ? currentAction.hint(item) : ''; }
    catch (e) { hint = ''; }
    try { disabled = typeof currentAction.disabled === 'function' && !!currentAction.disabled(item); }
    catch (e) { disabled = false; }
    const note = actionNote || (hint == null ? '' : String(hint));
    els.actionBtn.textContent = label == null ? '' : String(label);
    els.actionBtn.disabled = disabled;
    if (els.actionNote) {
      els.actionNote.textContent = note;
      els.actionNote.hidden = !note;
    }
    els.foot.hidden = !els.actionBtn.textContent && !note;
  }

  function renderDetail(card, rulings, words) {
    detailCard = card;
    detailWord = null;
    detailRulings = Array.isArray(rulings) ? rulings : [];
    detailWords = normWords(words);
    actionNote = '';
    writeMain(cardHtml(card, detailRulings, { english: detailInEnglish, source: detailSource, words: detailWords }) + `<!--${++detailSeq}-->`);
    els.main.scrollTop = 0;
    wireImages();
    showAction();
  }

  function renderWord(entry) {
    detailWord = entry;
    detailCard = null;
    actionNote = '';
    writeMain(wordHtml(entry) + `<!--${++detailSeq}-->`);
    els.main.scrollTop = 0;
    showAction();
  }

  // Opens one keyword explanation on a card and closes the others; a second tap closes it.
  function toggleWord(btn) {
    const box = btn && btn.closest ? btn.closest('.vlcards-keyword') : null;
    const text = box && box.querySelector ? box.querySelector('.vlcards-word-text') : null;
    const wasOpen = btn && btn.getAttribute && btn.getAttribute('aria-expanded') === 'true';
    if (els && els.main) {
      for (const b of els.main.querySelectorAll('[data-word-toggle]')) b.setAttribute('aria-expanded', 'false');
      for (const b of els.main.querySelectorAll('.vlcards-word-text')) {
        b.classList.remove('is-open');
        b.setAttribute('aria-hidden', 'true');
      }
    }
    if (!wasOpen && btn && text) {
      btn.setAttribute('aria-expanded', 'true');
      text.classList.add('is-open');
      text.setAttribute('aria-hidden', 'false');
    }
  }

  // The quiet button on the card: show this card in English, or back in German.
  // The scroll position and the place of the button stay; the button keeps the focus.
  function toggleDetailLang() {
    if (!detailCard || !els) return;
    detailInEnglish = !detailInEnglish;
    const top = els.main.scrollTop;
    let keepFocus = false;
    try {
      const active = document.activeElement;
      keepFocus = !!(active && els.main.contains && els.main.contains(active)
        && active.closest && active.closest('[data-action="toggle-lang"]'));
    } catch (e) { keepFocus = false; }
    renderDetail(detailCard, detailRulings, detailWords);
    els.main.scrollTop = top;
    if (keepFocus) {
      const btn = els.main.querySelector('[data-action="toggle-lang"]');
      if (btn) {
        try { btn.focus({ preventScroll: true }); } catch (e) { btn.focus(); }
      }
    }
  }

  // ---- searching

  const laterSearch = debounce((q) => { void runSearch(q); }, 150);
  const laterSearching = debounce((q) => { showSearching(q); }, 300);

  function showSearching(q) {
    if (view !== 'list' || pendingText !== q) return;
    if (lastState === 'results' && lastQuery === q) return;
    lastState = 'searching';
    renderList();
  }

  async function runSearch(q) {
    pendingText = q;
    lastQuery = q;
    try {
      const data = await loadLatest(latest, (signal) => (currentLoad.search || defaultLoad.search)(q, signal));
      if (data === null) return; // a newer request has taken over
      pendingText = '';
      lastCards = normCards(data);
      lastWords = normWords(data, 10);
      lastState = (lastCards.length || lastWords.length) ? 'results' : 'none';
      view = 'list';
      renderList();
    } catch (e) {
      pendingText = '';
      lastState = 'error';
      lastCards = [];
      lastWords = [];
      view = 'list';
      renderList();
    }
  }

  function onInput() {
    const q = (els.searchInput.value || '').trim();
    laterSearch.cancel();
    laterSearching.cancel();
    if (view !== 'list') { // typing leaves the card or keyword and goes back to the list
      latest.abort();
      if (cardTimer) { clearTimeout(cardTimer); cardTimer = null; }
      view = 'list';
      detailCard = null;
      detailWord = null;
      detailWords = [];
      actionNote = '';
      hideAction();
      renderList({ restore: true });
    }
    if (q.length < 2) {
      latest.abort();
      pendingText = '';
      lastState = 'empty';
      lastCards = [];
      lastWords = [];
      lastQuery = q;
      renderList();
      return;
    }
    laterSearch(q);
    laterSearching(q);
  }

  function retrySearch() {
    const q = (els.searchInput.value || '').trim() || lastQuery;
    if (q.length < 2) { lastState = 'empty'; return renderList(); }
    laterSearch.cancel();
    laterSearching.cancel();
    laterSearching(q);
    void runSearch(q);
  }

  // ---- one card

  async function openCard(id, keepScroll = false) {
    if (!id || !els) return;
    if (!keepScroll) listScroll = els.main.scrollTop;
    selectedId = String(id);
    laterSearch.cancel();
    laterSearching.cancel();
    pendingText = '';
    view = 'detail';
    detailCard = null;
    detailWord = null;
    detailRulings = [];
    detailWords = [];
    detailSource = '';
    detailInEnglish = false;
    actionNote = '';
    hideAction();
    if (cardTimer) clearTimeout(cardTimer);
    cardTimer = setTimeout(() => {
      cardTimer = null;
      if (view === 'detail' && !detailCard) writeMain(searchingHtml());
    }, 300);
    try {
      const data = await loadLatest(latest, (signal) => (currentLoad.card || defaultLoad.card)(id, signal));
      if (cardTimer) { clearTimeout(cardTimer); cardTimer = null; }
      if (data === null) return;
      const { card, rulings, source, words } = normCard(data);
      detailSource = source || '';
      renderDetail(card, rulings, words);
    } catch (e) {
      if (cardTimer) { clearTimeout(cardTimer); cardTimer = null; }
      detailCard = null;
      if (view === 'detail') writeMain(errorHtml({ back: true, retry: 'card' }));
    }
  }

  // One keyword from the search: the same sheet, its name and explanation, Back to the list.
  function openWord(id) {
    const entry = findKeyword(id);
    if (!entry || !els) return;
    if (cardTimer) { clearTimeout(cardTimer); cardTimer = null; }
    listScroll = els.main.scrollTop;
    selectedWordId = textOf(entry.id);
    laterSearch.cancel();
    laterSearching.cancel();
    pendingText = '';
    view = 'word';
    detailCard = null;
    detailRulings = [];
    detailWords = [];
    renderWord(entry);
  }

  function backToList() {
    latest.abort();
    if (cardTimer) { clearTimeout(cardTimer); cardTimer = null; }
    pendingText = '';
    const fromWord = view === 'word';
    view = 'list';
    detailCard = null;
    detailWord = null;
    detailWords = [];
    actionNote = '';
    renderList({ restore: true });
    let btn = null;
    if (fromWord) btn = [...els.main.querySelectorAll('[data-word-id]')].find((b) => b.dataset.wordId === selectedWordId);
    if (!btn) btn = [...els.main.querySelectorAll('[data-card-id]')].find((b) => b.dataset.cardId === selectedId);
    if (btn) {
      try { btn.focus({ preventScroll: true }); } catch (e) { btn.focus(); }
    } else els.searchInput.focus();
  }

  function onMainClick(e) {
    const target = e.target && e.target.closest ? e.target : null;
    if (!target) return;
    if (target.closest('[data-action="back"]')) return backToList();
    if (target.closest('[data-action="toggle-lang"]')) return toggleDetailLang();
    const retry = target.closest('[data-action="retry"]');
    if (retry) {
      if (retry.dataset.retry === 'card') return void openCard(selectedId, true);
      return retrySearch();
    }
    const wordToggle = target.closest('[data-word-toggle]');
    if (wordToggle) return toggleWord(wordToggle);
    const wordResult = target.closest('[data-word-id]');
    if (wordResult && wordResult.dataset.wordId) return openWord(wordResult.dataset.wordId);
    const result = target.closest('[data-card-id]');
    if (result && result.dataset.cardId) void openCard(result.dataset.cardId);
  }

  // The run may answer with { errorText } (or a plain text): shown as the short line
  // in the foot. A good answer changes nothing here; the new page state relabels.
  async function onActionClick() {
    const item = currentActionItem();
    if (!currentAction || !item || typeof currentAction.run !== 'function') return;
    actionNote = '';
    showAction();
    try {
      const r = await currentAction.run(item);
      const text = typeof r === 'string' ? r : (r && typeof r.errorText === 'string' ? r.errorText : '');
      if (text) {
        actionNote = text;
        showAction();
      }
    } catch (e) { /* the caller stands for its own run */ }
  }

  // ---- open and close

  function stopLoading() {
    laterSearch.cancel();
    laterSearching.cancel();
    if (cardTimer) { clearTimeout(cardTimer); cardTimer = null; }
    pendingText = '';
    latest.abort();
  }

  function updateSheet(stateArg) {
    lastPageState = stateArg || null;
    if (currentOnState) {
      try { currentOnState(stateArg); } catch (e) { /* the page's own callback */ }
    }
    if (currentAction && (view === 'detail' || view === 'word')) showAction();
  }

  function onDialogClose() {
    stopLoading();
    view = 'list';
    detailCard = null;
    detailWord = null;
    detailWords = [];
    actionNote = '';
    hideAction();
    if (returnFocus && document.contains(returnFocus) && typeof returnFocus.focus === 'function') {
      try { returnFocus.focus({ preventScroll: true }); } catch (e) { returnFocus.focus(); }
    }
    returnFocus = null;
  }

  function closeSheet() {
    if (!dlg || !dlg.open) return;
    stopLoading();
    dlg.close(); // the close handler puts the focus back
  }

  function openSheet(opts) {
    const { load = defaultLoad, action = null, onState = null } = opts || {};
    if (typeof document === 'undefined') return false;
    ensureDialog();
    if (!dlg) return false;
    currentLoad = load || defaultLoad;
    currentAction = action || null;
    currentOnState = typeof onState === 'function' ? onState : null;
    actionNote = '';
    if (!dlg.open) {
      const a = document.activeElement;
      returnFocus = a && !dlg.contains(a) ? a : returnFocus;
    }
    applyTexts();
    stopLoading();
    view = 'list';
    detailCard = null;
    detailWord = null;
    detailWords = [];
    hideAction();
    if (!dlg.open) dlg.showModal();
    // The last search is still there; a search that was running starts again.
    if (lastState === 'searching') {
      const q = (els.searchInput.value || '').trim();
      if (q.length >= 2) {
        renderList({ restore: true });
        laterSearching(q);
        void runSearch(q);
      } else {
        lastState = 'empty';
        renderList({ restore: true });
      }
    } else {
      renderList({ restore: true });
    }
    try { els.searchInput.focus({ preventScroll: true }); } catch (e) { els.searchInput.focus(); }
    return true;
  }

  const api = {
    open: openSheet,
    close: closeSheet,
    isOpen: () => !!(dlg && dlg.open),
    update: updateSheet,
    symbolsHtml, // the mana-symbol chips, also used by planes.js
  };

  if (typeof window !== 'undefined') window.VLCards = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      ...api,
      VLCards: api,
      defaultLoad,
      esc,
      symbolsHtml,
      imageUrl,
      isSideways,
      statLine,
      faceHtml,
      picHtml,
      cardHtml,
      resultsHtml,
      rulingsHtml,
      emptyHtml,
      searchingHtml,
      noneHtml,
      errorHtml,
      stateHtml,
      createLatestRun,
      loadLatest,
      debounce,
      keywordEntries,
      findKeyword,
      normWords,
      keywordsHtml,
      searchWordsHtml,
      wordsHtml: searchWordsHtml,
      wordHtml,
      wordDetailHtml: wordHtml,
    };
  }
})();
