// Planechase: the open plane on the dashboard, the phone line and sheet, and the dice-sheet group.
// The pure HTML and rules (which actions, the roll cost, the chaos paragraph, waiting for die.until)
// are exported for plain Node tests; attachDash() and open() are the browser parts.
// Texts of the server are escaped. Picture and text come through source.js (on a server the
// card routes, in the phone app the socket reads), exactly as the card sheet does it; without
// a picture the text stands.
(function (root) {
  'use strict';

  const CHAOS_MS = 6000; // how long the chaos sentence stays lit after a chaos
  // The dashboard fit, in this order: reminder text out, then smaller font in steps
  // (planes.css never lets it under 1.6 % of the screen height), then on portrait screens
  // a smaller share of the width for the picture — never under 30 % of the band, after that
  // the picture goes entirely (with its artist line) — and only then the font further down
  // to 1.2 %. The name always stands.
  const FIT_SCALES = [0.85, 0.7, 0.55, 0.45];
  const FIT_SCALES_LOW = [0.38, 0.32];
  const FIT_PIC_SHARES = [0.32, 0.30];
  const FACE_KEYS = { walk: 'planar.faceWalk', chaos: 'planar.faceChaos', blank: 'planar.faceBlank' };
  const FACE_SYMBOLS = { walk: '⇄', chaos: '✹', blank: '○' };
  const ACT_EVENT = { roll: 'planarRoll', walk: 'planeswalk', chaos: 'planarChaos', onward: 'planeswalk' };

  const TEXTS = {
    en: {
      'planar.title': 'Planechase',
      'planar.die': 'Planar die',
      'planar.roll': 'Roll planar die ({n})',
      'planar.rollFree': 'Roll planar die (free)',
      'planar.walk': 'Change plane',
      'planar.chaos': 'Trigger chaos',
      'planar.onward': 'Travel on',
      'planar.left': '{n} cards left',
      'planar.faceWalk': 'Planeswalk',
      'planar.faceChaos': 'Chaos',
      'planar.faceBlank': 'Blank',
      'planar.phenomenon': 'Phenomenon',
      'planar.open': 'Open plane',
      'planar.notYourTurn': 'Only the active player rolls.',
      'planar.rollPlain': 'Roll',
      'planar.costHint': 'First roll of a turn is free, each further roll costs 1 mana more.',
      'planar.effectHint': 'Triggers the chaos ability of the open plane.',
      'dlg.cancel': 'Cancel',
      'dash.planechaseActions': 'Actions: Planechase button on your phone',
      'cards.close': 'Close',
      'cards.illustratedBy': 'Illustrated by {artist}',
      'cards.noGuarantee': 'No guarantee',
    },
    de: {
      'planar.title': 'Planechase',
      'planar.die': 'Planarer Würfel',
      'planar.roll': 'Planaren Würfel rollen ({n})',
      'planar.rollFree': 'Planaren Würfel rollen (frei)',
      'planar.walk': 'Ebene wechseln',
      'planar.chaos': 'Chaos auslösen',
      'planar.onward': 'Weiterreisen',
      'planar.left': 'Noch {n} Karten',
      'planar.faceWalk': 'Ebenenwechsel',
      'planar.faceChaos': 'Chaos',
      'planar.faceBlank': 'Leer',
      'planar.phenomenon': 'Phänomen',
      'planar.open': 'Ebene öffnen',
      'planar.notYourTurn': 'Nur wer am Zug ist, darf würfeln.',
      'planar.rollPlain': 'Würfeln',
      'planar.costHint': 'Der erste Wurf im Zug ist kostenlos, jeder weitere kostet 1 Mana mehr.',
      'planar.effectHint': 'Löst die Chaos-Fähigkeit der offenen Ebene aus.',
      'dlg.cancel': 'Abbrechen',
      'dash.planechaseActions': 'Aktionen: Planechase-Knopf am Handy',
      'cards.close': 'Schließen',
      'cards.illustratedBy': 'Illustration: {artist}',
      'cards.noGuarantee': 'Ohne Gewähr',
    },
  };

  // The reads (card, picture): source.js, loaded before this file; in Node the same file.
  const SOURCE = (root && root.VLCardSource) || (typeof VLCardSource !== 'undefined' ? VLCardSource : null)
    || (typeof require === 'function' ? require('./source.js') : null);

  const has = (v) => v != null && String(v) !== '';
  const textOf = (v) => (v == null ? '' : String(v));
  const numOf = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

  function esc(s) {
    const text = textOf(s);
    const vl = typeof VL !== 'undefined' ? VL : null;
    return vl && typeof vl.esc === 'function' ? vl.esc(text)
      : text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  }

  function fill(text, params) {
    return String(text).replace(/\{(\w+)\}/g, (m, k) => (params && k in params ? String(params[k]) : m));
  }

  // The language: an own lang (or lang()) wins, then the state's, then the page language (I18N).
  function langOf(opts) {
    let lang = '';
    if (typeof opts === 'string') lang = opts;
    else if (opts && typeof opts.lang === 'function') { try { lang = opts.lang(); } catch (e) { lang = ''; } }
    else if (opts && typeof opts.lang === 'string') lang = opts.lang;
    if (!lang && opts && opts.state && opts.state.settings && opts.state.settings.language) lang = opts.state.settings.language;
    if (!lang && typeof I18N !== 'undefined' && I18N && I18N.lang) lang = I18N.lang;
    return textOf(lang).toLowerCase().startsWith('de') ? 'de' : 'en';
  }

  const isDe = (opts) => langOf(opts) === 'de';

  // The t function of one call: opts.t, else the texts above in the language of opts.
  function tWith(opts) {
    if (opts && typeof opts.t === 'function') return opts.t;
    const lang = langOf(opts);
    return (key, params) => fill(TEXTS[lang][key] ?? TEXTS.en[key] ?? key, params);
  }

  // The credit lines (artist, source) keep their own texts, as in cast.js: the pages' I18N has
  // no cards.illustratedBy, so these never stand as a bare key.
  function ownT(opts, key, params) {
    const lang = langOf(opts);
    return fill(TEXTS[lang][key] ?? TEXTS.en[key] ?? key, params);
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

  // The current server time of one call: a number, a function, or the local clock.
  function nowOf(opts) {
    const v = opts && (typeof opts.now === 'function' ? opts.now() : opts.now);
    return Number.isFinite(Number(v)) && v != null && v !== '' ? Number(v) : Date.now();
  }

  // The planar state of a page state ({ planar }) or of a planar object itself; null when there is none.
  function planOf(input) {
    if (!input || typeof input !== 'object') return null;
    if ('planar' in input) return input.planar && typeof input.planar === 'object' ? input.planar : null;
    return input.card && typeof input.card === 'object' ? input : null;
  }

  const cardOf = (plan) => (plan && plan.card && typeof plan.card === 'object' ? plan.card : {});
  const isPhenomenon = (plan) => cardOf(plan).kind === 'phenomenon';
  const costOf = (plan) => Math.max(0, Math.floor(numOf(plan && plan.cost)));
  // Without turns the state carries no active player (planar.by null): the price of a roll
  // is then unknown to the pages, so the plain word stands and the cost hint explains it.
  const noTurnsOf = (plan) => { const by = planOf(plan) && planOf(plan).by; return by == null || by === ''; };

  // Who may use the planar actions from this device — the one decision behind the buttons,
  // used by the phone page and the shared table (the console's game master may always act).
  // opts: { playerId, dead, won } — the pages resolve dead/won with their own rules
  // (VL.isDead / VL.winner of the state); no player id is a spectator: nobody.
  // With turns (by set) only that player; without turns (by null) every living player;
  // after a win nobody.
  function mayAct(planInput, opts = {}) {
    const plan = planOf(planInput);
    if (!plan || opts.won) return false;
    const meId = opts.playerId ?? opts.meId ?? opts.id;
    if (!has(meId) || opts.dead) return false;
    if (noTurnsOf(plan)) return true;
    return textOf(plan.by) === textOf(meId);
  }

  // The plane's name in the page's language: from the loaded card when it is known (opts.card/
  // opts.data, else the shared cache below), else the English name of the state. Every place
  // that names the plane goes through here, so a German page never shows the English name
  // once the card is known.
  function displayName(planInput, opts = {}) {
    const plan = planOf(planInput);
    if (!plan) return '';
    if (has(opts.name)) return textOf(opts.name);
    const raw = opts.data || opts.card || null;
    const rawCard = raw ? normData(raw) : null;
    // A handed-in card of another plane (the newest while the old one still stands) is not this name.
    const data = rawCard && textOf(rawCard.id) && textOf(cardOf(plan).id) && textOf(rawCard.id) !== textOf(cardOf(plan).id) ? null : raw;
    const fromData = data ? planeName(plan, normData(data), opts) : '';
    if (fromData) return fromData;
    const cached = cachedCard(cardOf(plan).id);
    if (cached) {
      const fromCache = planeName(plan, normData(cached), opts);
      if (fromCache) return fromCache;
    }
    return textOf(cardOf(plan).name);
  }

  // The event a button sends: players send 'player:*', the logged-in console 'admin:*'.
  function eventFor(act, admin = false) {
    const base = ACT_EVENT[act];
    return base ? `${admin ? 'admin' : 'player'}:${base}` : '';
  }

  // The die is still rolling until die.until (server time; 0 without animations).
  function pendingDie(plan, now) {
    const until = numOf(plan && plan.die && plan.die.until);
    return until > 0 && until > nowOf(now == null ? {} : { now });
  }

  const waitingMs = (plan, now) => Math.max(0, numOf(plan && plan.die && plan.die.until) - nowOf(now == null ? {} : { now }));

  // Which card stands on the dashboard: while the die rolls the old card stays, the new one comes at die.until.
  function displayPlan(plan, prev, now) {
    const p = planOf(plan);
    if (!p) return null;
    const old = planOf(prev);
    if (old && pendingDie(p, now) && textOf(cardOf(old).id) !== textOf(cardOf(p).id)) return old;
    return p;
  }

  // The chaos of the last roll lights its sentence for a few seconds (not while the die still rolls).
  // While the die rolls, the faces change (anchored at the roll's start); with animations
  // off the final face stands at once. The final face itself stays until the next roll.
  const ROLL_FACES = ['walk', 'chaos', 'blank'];
  function rollingFace(now, at) {
    const start = has(at) ? Number(at) : 0;
    const diff = Math.max(0, nowOf({ now }) - start);
    return ROLL_FACES[Math.floor(diff / 180) % ROLL_FACES.length];
  }

  function resultFace(planInput, opts = {}) {
    const plan = planOf(planInput);
    const final = plan && plan.die ? faceNameOf(plan.die) : '';
    if (!final) return null;
    const pend = pendingDie(plan, opts.now);
    const face = pend && opts.animations !== false ? rollingFace(opts.now, plan.die.at) : final;
    return { face, final, pending: pend };
  }

  // The face in the phone line: from the roll until die.until plus 4 seconds, on every phone.
  function lineFace(planInput, now) {
    const plan = planOf(planInput);
    const die = plan && plan.die;
    const face = die ? faceNameOf(die) : '';
    if (!face) return '';
    const until = numOf(die.until) || numOf(die.at);
    return until && nowOf(now == null ? {} : { now }) <= until + 4000 ? face : '';
  }

  function chaosOn(plan, now) {
    const p = planOf(plan);
    if (!p || !p.chaos || !has(p.chaos.at) || pendingDie(p, now)) return false;
    const age = nowOf(now == null ? {} : { now }) - Number(p.chaos.at);
    return age >= 0 && age < CHAOS_MS;
  }

  // ---------------- texts ----------------

  function rollLabel(plan, opts = {}) {
    const t = tWith(opts);
    if (noTurnsOf(plan)) return t('planar.rollPlain'); // no turns: no price can be told
    const n = costOf(plan);
    return n > 0 ? t('planar.roll', { n }) : t('planar.rollFree');
  }

  const leftLabel = (plan, opts = {}) => (plan && plan.left != null ? tWith(opts)('planar.left', { n: plan.left }) : '');

  function faceNameOf(faceOrDie) {
    const face = typeof faceOrDie === 'string' ? faceOrDie : textOf(faceOrDie && (faceOrDie.face || faceOrDie.result));
    return FACE_KEYS[face] ? face : '';
  }

  const faceSymbol = (faceOrDie) => FACE_SYMBOLS[faceNameOf(faceOrDie)] || '';

  function faceHtml(faceOrDie, opts = {}) {
    const face = faceNameOf(faceOrDie);
    if (!face) return '';
    const label = tWith(opts)(FACE_KEYS[face]);
    return `<span class="plane-die-now plane-face-${face}"><span class="plane-face-sym" aria-hidden="true">${esc(FACE_SYMBOLS[face])}</span><span>${esc(label)}</span></span>`;
  }

  // The paragraphs of a card text: blank lines between them, else one paragraph per line.
  function paragraphsOf(text) {
    const raw = textOf(text).trim();
    if (!raw) return [];
    const parts = /\n[ \t]*\n/.test(raw) ? raw.split(/\r?\n[ \t]*\r?\n+/) : raw.split(/\r?\n/);
    return parts.map((p) => p.trim()).filter(Boolean);
  }

  // The chaos sentence: the paragraph with "chaos ensues", in German the one with "Chaos".
  const isChaosPara = (p) => /chaos ensues/i.test(p) || /\bChaos\b/.test(p) || /\bCHAOS\b/.test(p);

  function chaosIndex(text) {
    const paras = Array.isArray(text) ? text : paragraphsOf(text);
    return paras.findIndex(isChaosPara);
  }

  const chaosParagraph = (text) => {
    const paras = Array.isArray(text) ? text : paragraphsOf(text);
    const i = chaosIndex(paras);
    return i >= 0 ? paras[i] : '';
  };

  // Mana symbols ({1}, {W/U}, {T}) as chips, exactly as in the card sheet: the helper of
  // cards.js when it is there (VLCards in the browser, require in Node), else the same code here.
  function ownSymbolsHtml(value) {
    return textOf(value).split(/(\{[^{}\s]{1,16}\})/g).map((part) => {
      if (!/^\{[^{}\s]{1,16}\}$/.test(part)) return esc(part).replace(/\r\n|\r|\n/g, '<br>\n');
      return `<span class="vlcards-sym" role="img" aria-label="${esc(part)}">${esc(part.slice(1, -1))}</span>`;
    }).join('');
  }

  let nodeSymbols = null;
  let nodeSymbolsTried = false;
  function symbolsHtml(value) {
    const sheet = root && root.VLCards;
    if (sheet && typeof sheet.symbolsHtml === 'function') return sheet.symbolsHtml(value);
    if (typeof require === 'function' && !nodeSymbolsTried) {
      nodeSymbolsTried = true;
      try {
        const found = require('./cards.js');
        if (found && typeof found.symbolsHtml === 'function') nodeSymbols = found.symbolsHtml;
      } catch (e) { /* the own helper below stands the same */ }
    }
    return nodeSymbols ? nodeSymbols(value) : ownSymbolsHtml(value);
  }

  // Reminder text in round brackets ("(...)" explains a word of the rules): the first thing
  // the dashboard leaves out when a long plane does not fit its band. Nested brackets go too.
  function hasReminder(text) {
    return /\([^()]*\)/.test(textOf(text));
  }

  function withoutReminder(text) {
    let out = textOf(text);
    let prev = '';
    while (out !== prev) {
      prev = out;
      out = out.replace(/\([^()]*\)/g, ' ');
    }
    return out.replace(/[ \t]+/g, ' ').replace(/ +([.,;:!?])/g, '$1').replace(/[ \t]+\n/g, '\n').trim();
  }

  // Paragraphs as HTML; the chaos paragraph gets the marker when opts.chaos is on.
  function textHtml(text, opts = {}) {
    let paras = Array.isArray(text) ? text : paragraphsOf(text);
    if (opts.noReminder) paras = paras.map(withoutReminder).filter(Boolean);
    const at = opts.chaos ? chaosIndex(paras) : -1;
    return paras.map((p, i) => `<p class="plane-text-p${i === at ? ' is-chaos' : ''}">${symbolsHtml(p)}</p>`).join('');
  }

  // ---------------- the actions ----------------

  // Which actions a planar state offers. opts: { mine/canAct, admin, now, t }.
  // mine = it is this player's turn (the console may always act); while the die rolls all are off.
  // A phenomenon offers only travelling on.
  function actionsFor(planInput, opts = {}) {
    const plan = planOf(planInput);
    if (!plan || !cardOf(plan).id && !cardOf(plan).name) return [];
    const t = tWith(opts);
    const can = opts.mine !== undefined ? !!opts.mine : (opts.canAct !== undefined ? !!opts.canAct : true);
    const off = !can || pendingDie(plan, opts.now);
    const mk = (act, key) => ({
      act,
      event: eventFor(act, !!opts.admin),
      labelKey: key,
      label: act === 'roll' ? rollLabel(plan, { t }) : t(key),
      disabled: off,
      ...(act === 'roll' && !noTurnsOf(plan) ? { cost: costOf(plan) } : {}),
    });
    if (isPhenomenon(plan)) return [mk('onward', 'planar.onward')];
    const cost = costOf(plan);
    return [
      mk('roll', noTurnsOf(plan) ? 'planar.rollPlain' : (cost > 0 ? 'planar.roll' : 'planar.rollFree')),
      mk('walk', 'planar.walk'),
      mk('chaos', 'planar.chaos'),
    ];
  }

  // The group in a dice sheet: heading, the plane's name as a button to its sheet, the
  // result of the last roll in its fixed place, the chaos sentence after a chaos, the
  // actions and the hint. The old plane stands until die.until, as on the dashboard
  // (opts.prevPlan is the shown plan the caller keeps, see displayPlan).
  // In #planeSheet (opts.sheet, phone and shared table) the heading is not shown (the
  // sheet already says it; the section keeps it as aria-label) and the result stands in
  // the bottom status line in place of the hint, so no place is reserved between the
  // name and the actions. The console keeps the full group.
  function groupHtml(planInput, opts = {}) {
    const plan = planOf(planInput);
    if (!plan || !isPhenomenon(plan) && !cardOf(plan).name && !cardOf(plan).id) return '';
    const inSheet = !!opts.sheet;
    const t = tWith(opts);
    const shown = displayPlan(plan, opts.prevPlan || opts.previous, opts.now) || plan;
    const phen = isPhenomenon(shown);
    // Until die.until the group shows the shown (old) plane's actions, all off — not the
    // next card's (a phenomenon coming up does not replace them with "Travel on" early).
    const pend = pendingDie(plan, opts.now);
    const canAct = opts.mine !== undefined ? !!opts.mine : (opts.canAct !== undefined ? !!opts.canAct : true);
    const buttons = actionsFor(shown, { ...opts, t, mine: pend ? false : canAct }).map((a) =>
      `<button type="button" class="btn plane-btn" data-planar="${esc(a.act)}"${a.disabled ? ' disabled' : ''}>${esc(a.label)}</button>`).join('');
    const tag = isPhenomenon(shown) ? ` <span class="plane-phen">${esc(t('planar.phenomenon'))}</span>` : '';
    // The result place is always there (its height is reserved, so nothing jumps): while
    // the die rolls the faces change aria-hidden; the final face stands announced once.
    const res = resultFace(plan, opts);
    const liveFinal = !!(res && (!res.pending || opts.animations === false));
    const resultInner = !res ? ''
      : (res.pending && opts.animations !== false
        ? `<span aria-hidden="true">${faceHtml(res.face, { t })}</span>`
        : faceHtml(res.final, { t }));
    const result = `<div class="plane-result" aria-live="${liveFinal ? 'polite' : 'off'}">${resultInner}</div>`;
    // After a chaos (rolled or triggered) its sentence stands under the result.
    const given = opts.card || opts.data || null;
    const givenCard = given ? normData(given) : null;
    const paraCard = givenCard && (!textOf(givenCard.id) || textOf(givenCard.id) === textOf(cardOf(shown).id))
      ? givenCard : normData(cachedCard(cardOf(shown).id));
    const paraFace = facesOf(paraCard)[0] || {};
    const para = chaosParagraph(faceData(paraCard, paraFace, opts).text);
    const showPara = !phen && para && !pendingDie(plan, opts.now)
      && (chaosOn(plan, opts.now) || (res && res.final === 'chaos'));
    const chaosPara = showPara ? `<p class="plane-text-p is-chaos plane-chaos-para">${symbolsHtml(para)}</p>` : '';
    // Off-turn buttons get their reason in place of the hint (the line is always there,
    // so the group keeps its height); while the die rolls the hint stands as usual.
    const notTurn = !canAct && !pend;
    const hintText = notTurn ? t('planar.notYourTurn')
      : (phen ? '' : t(noTurnsOf(plan) ? 'planar.costHint' : 'planar.effectHint'));
    const hint = hintText ? `<p class="plane-hint">${esc(hintText)}</p>` : '';
    const err = opts.error ? `<p class="plane-err" role="alert">${esc(opts.error)}</p>` : '';
    const name = displayName(shown, opts);
    const nameBtn = `<button type="button" class="btn plane-group-namebtn" data-plane-open aria-label="${esc(t('planar.open'))}: ${esc(name)}" title="${esc(name)}">`
      + `<span class="plane-group-name">${esc(name)}</span>${tag}</button>`;
    if (inSheet) {
      // One status line at the bottom, always there at the hint's height: an error, the
      // result of the last roll, or the hint — never an extra line of its own, so
      // nothing moves when a result or an error appears or disappears.
      const status = opts.error ? `<p class="plane-err plane-status" role="alert">${esc(opts.error)}</p>`
        : res ? `<p class="plane-hint plane-status" aria-live="${liveFinal ? 'polite' : 'off'}">${resultInner}</p>`
        : hintText ? `<p class="plane-hint plane-status">${esc(hintText)}</p>`
        : `<p class="plane-hint plane-status"></p>`;
      return `<section class="plane-group is-sheet" aria-label="${esc(t('planar.die'))}">`
        + `${nameBtn}<div class="plane-actions">${buttons}</div>${chaosPara}${status}</section>`;
    }
    return `<section class="plane-group" aria-label="${esc(t('planar.die'))}">`
      + `<h3 class="plane-group-title">${esc(t('planar.die'))}</h3>`
      + `${nameBtn}${result}${chaosPara}<div class="plane-actions">${buttons}</div>${hint}${err}</section>`;
  }

  // The one line of the phone page: the plane's name; a tap opens its sheet. While a roll
  // is fresh (until die.until plus 4 seconds) its face stands before the name, on every phone.
  function lineHtml(planInput, opts = {}) {
    const plan = planOf(planInput);
    if (!plan) return '';
    const shown = displayPlan(plan, opts.prevPlan || opts.previous, opts.now) || plan;
    const name = displayName(shown, opts);
    if (!name) return '';
    const t = tWith(opts);
    const face = lineFace(plan, opts.now);
    const faceText = face ? `${FACE_SYMBOLS[face]} ${t(FACE_KEYS[face])} ·` : '';
    const tag = isPhenomenon(shown) ? `<span class="plane-line-tag">${esc(t('planar.phenomenon'))}</span>` : '';
    return `<button type="button" class="plane-line${isPhenomenon(shown) ? ' is-phenomenon' : ''}" data-plane-open title="${esc(t('planar.open'))}" aria-label="${esc(faceText ? `${faceText} ${name}` : name)}">`
      + `${faceText ? `<span class="plane-line-die">${esc(faceText)}</span> ` : ''}<span class="plane-line-name">${esc(name)}</span>${tag}<span class="plane-line-open" aria-hidden="true">›</span></button>`;
  }

  // ---------------- the card ----------------

  function imageUrl(cardId, faceIndex) {
    return SOURCE ? SOURCE.imageUrl(cardId, faceIndex) : '';
  }

  // In the phone app the picture comes over the socket later (source.image):
  // the element then stands without a src, its id and face in data
  // attributes, and its box keeps the space until it arrives.
  const deferredPic = (face) => !!(SOURCE && typeof SOURCE.isApp === 'function' && SOURCE.isApp() && face && face.image === true);

  function faceImageSrc(card, face, index) {
    if (!face || !has(face.image)) return '';
    if (typeof face.image === 'string') return face.image;
    return face.image === true ? imageUrl(card && card.id, index) : '';
  }

  // Planes and phenomena are printed sideways; their picture is turned by 90 degrees (planes.css).
  function isSideways(faceOrType) {
    if (faceOrType && typeof faceOrType === 'object') {
      if (faceOrType.kind === 'plane' || faceOrType.kind === 'phenomenon') return true;
      return /\b(Plane|Phenomenon)\b/.test(textOf(faceOrType.type));
    }
    return /\b(Plane|Phenomenon)\b/.test(textOf(faceOrType));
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

  // Name, type and text of a face in the page's language.
  function faceData(card, face, opts = {}) {
    const f = face || {};
    const de = isDe(opts) ? deOf(f, card) : null;
    return {
      name: de && has(de.name) ? textOf(de.name) : textOf(f.name || (card && card.name)),
      type: de && has(de.type) ? textOf(de.type) : textOf(f.type),
      text: de ? textOf(de.text) : textOf(f.text),
      de: !!de,
    };
  }

  // The answer of source.card in one shape (a bare card is taken as it is).
  function normData(data) {
    if (data && data.card && typeof data.card === 'object') return data.card;
    return data && typeof data === 'object' ? data : {};
  }

  function normCardData(data, opts = {}) {
    if (data && data.card && typeof data.card === 'object') {
      return { card: data.card, source: textOf(data.source || opts.source || '') };
    }
    return { card: data && typeof data === 'object' ? data : {}, source: textOf(opts.source || '') };
  }

  // Artist, copyright and source of a loaded card, as in cast.js: "Illustration: …",
  // "™ & © Wizards of the Coast", then the source with "Ohne Gewähr".
  function creditParts(card, source, opts = {}) {
    const faces = facesOf(card);
    if (!faces.length) return [];
    const parts = [];
    const artFace = faces.find((f) => has(f.artist));
    // With the picture hidden by the dashboard fit, its artist line goes with it.
    if (artFace && !opts.hidePic) parts.push({ cls: 'plane-artist', text: ownT(opts, 'cards.illustratedBy', { artist: textOf(artFace.artist) }) });
    parts.push({ cls: 'plane-copy', lang: 'en', text: '™ & © Wizards of the Coast' });
    const name = sourceName(source, opts);
    if (name) parts.push({ cls: 'plane-source', text: `${name} · ${ownT(opts, 'cards.noGuarantee')}` });
    return parts;
  }

  function creditHtml(card, source, opts = {}) {
    return creditParts(card, source, opts).map((part) =>
      `<p class="${part.cls}"${part.lang ? ` lang="${part.lang}"` : ''}>${esc(part.text)}</p>`).join('');
  }

  // The word of the way out: "Close" / "Schließen", as in the card sheet (texts.js there,
  // the own table here; the pages' I18N has no cards.close).
  function closeLabelOf(opts = {}) {
    if (has(opts.closeLabel)) return textOf(opts.closeLabel);
    return ownT(opts, 'cards.close'); // "Close" / "Schließen" in the page's language, like the credits
  }

  function facesOf(card) {
    if (card && Array.isArray(card.faces) && card.faces.length) return card.faces.filter((f) => f && typeof f === 'object');
    return card && (has(card.name) || has(card.type) || has(card.text)) ? [card] : [];
  }

  function picHtml(card, face, index, opts = {}) {
    const f = face || {};
    const src = faceImageSrc(card, f, index);
    if (!src) return '';
    const side = isSideways(f) || isSideways(card) ? ' is-sideways' : '';
    const alt = textOf(f.name) || textOf(card && card.name);
    const shot = deferredPic(f)
      ? `<img class="plane-img" data-card-id="${esc(card && card.id)}" data-face="${esc(index)}" alt="${esc(alt)}" loading="lazy">`
      : `<img class="plane-img" src="${esc(src)}" alt="${esc(alt)}" loading="lazy">`;
    return `<div class="plane-picbox${side}">${shot}</div>`;
  }

  // Type line and paragraphs of every face; the name stands in the heading of the caller.
  function cardTextHtml(card, opts = {}) {
    return facesOf(card).map((f) => {
      const d = faceData(card, f, opts);
      const type = d.type ? `<p class="plane-type"${d.de ? ' lang="de"' : ''}>${esc(d.type)}</p>` : '';
      return `${type}<div class="plane-text">${textHtml(d.text, opts)}</div>`;
    }).join('');
  }

  function planeName(plan, card, opts = {}) {
    const faces = facesOf(card);
    const fromFace = faces.length ? faceData(card, faces[0], opts).name : '';
    return fromFace || textOf(card && card.name) || textOf(cardOf(plan).name);
  }

  // The dashboard band: picture and text beside each other, the die face while it rolls,
  // and under it one line of its own (the cards left, artist, copyright, source) that the
  // text box above it can never enter. animate marks a new plane (once).
  function dashHtml(planInput, data, opts = {}) {
    const plan = planOf(planInput);
    if (!plan || !cardOf(plan).name && !cardOf(plan).id) return '';
    const shown = displayPlan(plan, opts.prevPlan || opts.previous, opts.now) || plan;
    const { card, source } = normCardData(data || cachedCard(cardOf(shown).id), opts);
    const faces = facesOf(card);
    const face = faces[0] || {};
    const name = planeName(shown, card, opts);
    if (!has(name)) return '';
    const t = tWith(opts);
    const now = nowOf(opts);
    const chaos = opts.chaos !== undefined ? !!opts.chaos : chaosOn(shown, now);
    const die = opts.showDie !== undefined ? opts.showDie : (pendingDie(plan, now) ? plan.die : null);
    const dieHtmlNow = !die ? ''
      : (pendingDie(plan, now) && opts.animations !== false && typeof die === 'object'
        ? `<span aria-hidden="true">${faceHtml(rollingFace(now, die.at), { t })}</span>`
        : faceHtml(die, { t }));
    const styleBits = [];
    if (Number.isFinite(opts.scale) && opts.scale !== 1) styleBits.push(`--plane-scale:${opts.scale}`);
    if (Number.isFinite(opts.picShare)) styleBits.push(`--plane-pic-share:${opts.picShare}`);
    if (Number.isFinite(opts.fontFloorPct) && opts.fontFloorPct !== 1.6) styleBits.push(`--plane-font-floor:${opts.fontFloorPct}vh`);
    const style = styleBits.length ? ` style="${styleBits.join(';')}"` : '';
    const cls = `plane-dash${opts.animate ? ' is-new' : ''}${isPhenomenon(shown) ? ' is-phenomenon' : ''}${die ? ' is-rolling' : ''}`;
    const lang = isDe(opts) && faces.length && deOf(face, card) ? ' lang="de"' : '';
    const footParts = [];
    const left = leftLabel(shown, opts);
    if (left) footParts.push(`<span class="plane-left">${esc(left)}</span>`);
    if (opts.showActionsHint) footParts.push(`<span class="plane-actions-hint">${esc(t('dash.planechaseActions'))}</span>`);
    for (const part of creditParts(card, source, opts)) {
      footParts.push(`<span class="${part.cls}"${part.lang ? ` lang="${part.lang}"` : ''}>${esc(part.text)}</span>`);
    }
    const foot = footParts.length ? `<p class="plane-foot">${footParts.join(' · ')}</p>` : '';
    return `<section class="${cls}"${style} aria-live="polite">`
      + `${dieHtmlNow}<div class="plane-dash-main">${opts.hidePic ? '' : picHtml(card, face, 0, opts)}`
      + `<div class="plane-dash-text"><h2 class="plane-dash-name"${lang}>${esc(name)}</h2>${cardTextHtml(card, { ...opts, chaos })}</div></div>`
      + `${foot}</section>`;
  }

  // The phone sheet: title, name, picture with the artist and copyright under it, and the
  // text (German when the page is German), cards left, and the word button Close below.
  function sheetHtml(planInput, data, opts = {}) {
    const plan = planOf(planInput);
    if (!plan || !cardOf(plan).name && !cardOf(plan).id) return '';
    const { card, source } = normCardData(data || cachedCard(cardOf(plan).id), opts);
    const face = facesOf(card)[0] || {};
    const name = planeName(plan, card, opts);
    const t = tWith(opts);
    const now = nowOf(opts);
    const chaos = opts.chaos !== undefined ? !!opts.chaos : chaosOn(plan, now);
    const close = closeLabelOf(opts);
    const left = leftLabel(plan, opts);
    const lang = isDe(opts) && facesOf(card).length && deOf(face, card) ? ' lang="de"' : '';
    // No phenomenon tag here: the word already stands in the type line (once is enough).
    // Artist, copyright and source stand as one quiet line under the picture, each part
    // in its own lang span, separated by " · " (all parts stay: the licence needs them).
    const pageLang = isDe(opts) ? 'de' : 'en';
    const copySpans = creditParts(card, source, opts)
      .filter((part) => part.cls !== 'plane-artist')
      .map((part) => `<span class="${part.cls}" lang="${part.lang || pageLang}">${esc(part.text)}</span>`);
    const pics = facesOf(card).map((f, i) => {
      const pic = picHtml(card, f, i, opts);
      const spans = [];
      if (has(f.artist)) spans.push(`<span class="plane-artist" lang="${pageLang}">${esc(ownT(opts, 'cards.illustratedBy', { artist: textOf(f.artist) }))}</span>`);
      if (i === 0) spans.push(...copySpans);
      const bits = spans.length ? `<p class="plane-credits">${spans.join(' · ')}</p>` : '';
      if (!pic && !bits) return '';
      return `<div class="plane-sheet-picwrap">${pic}${bits}</div>`;
    }).join('');
    return `<div class="plane-sheet-in">`
      + `<div class="plane-sheet-headrow"><div class="plane-sheet-head"><h2 class="plane-sheet-title">${esc(t('planar.title'))}</h2></div>`
      + `<h3 class="plane-sheet-name"${lang}>${esc(name)}</h3></div>`
      + `<div class="plane-sheet-main">${pics}<div class="plane-sheet-text">${cardTextHtml(card, { ...opts, chaos })}</div></div>`
      + `${left ? `<p class="plane-left">${esc(left)}</p>` : ''}`
      + `<div class="plane-close-row"><button type="button" class="btn plane-close" data-plane-close>${esc(close)}</button></div></div>`;
  }

  // ---------------- loading a card ----------------

  // One cache for every card of this page: the dashboard band, the sheet and the name lines
  // load a card once (by its oracle id) and read it from here — so the German name stands in
  // the same words everywhere, as soon as the card is known.
  const cardCache = {};
  const cardInflight = {};

  function cachedCard(id) {
    const want = textOf(id);
    return want ? cardCache[want] || null : null;
  }

  function cacheCard(id, data) {
    const want = textOf(id);
    if (want && data) cardCache[want] = data;
    return data || null;
  }

  // The card answer for an oracle id, cached (a load already running is shared).
  // opts.fetchCard(id, signal) for tests and the sheet, else source.card.
  function loadCard(id, opts = {}) {
    const want = textOf(id);
    if (!want) return Promise.resolve(null);
    if (cardCache[want]) return Promise.resolve(cardCache[want]);
    if (cardInflight[want]) return cardInflight[want];
    const load = opts.fetchCard ? opts.fetchCard(want, opts.signal)
      : SOURCE.card(want, opts.signal);
    cardInflight[want] = Promise.resolve(load).then((data) => {
      delete cardInflight[want];
      cardCache[want] = data;
      return data;
    }, (e) => {
      delete cardInflight[want];
      throw e;
    });
    return cardInflight[want];
  }

  // ---------------- the dashboard (browser part) ----------------

  // attachDash({ t, lang, animations, now, fetchCard, onData, el/boardEl }) -> { sync(plan), html(), fit(), hide() }
  // now(): server time. onData(): the board is drawn again (a card loaded, the die is done, chaos is over).
  // The band stands inside the board grid (display.js lays it between the rows); html() only gives its markup.
  function attachDash(ctx = {}) {
    const rootEl = () => {
      const el = typeof ctx.el === 'function' ? ctx.el() : (ctx.el || (typeof ctx.boardEl === 'function' ? ctx.boardEl() : null)
        || (typeof document !== 'undefined' ? document.getElementById('board') : null));
      return el && typeof el.querySelector === 'function' ? el : null;
    };
    const nowFn = () => (typeof ctx.now === 'function' ? numOf(ctx.now()) || Date.now() : Date.now());
    const langNow = () => (typeof ctx.lang === 'function' ? ctx.lang() : ctx.lang);

    let shown = null; // the newest planar state
    let displayed = null; // the card on screen (the old one while the die rolls)
    let timer = null;
    let run = 0;
    const failed = new Set();
    let failedSeq = null;
    let scale = 1;
    let scaleStep = 0;
    let lowStep = 0;
    let noReminder = false;
    let picShare = null;
    let picStep = 0;
    let hidePic = false;
    let fontFloorPct = 1.6;
    let fitTimer = null;
    let includedKey = ''; // seq+id that html() already handed out, so the entrance plays once

    function resetFit() {
      scale = 1;
      scaleStep = 0;
      lowStep = 0;
      noReminder = false;
      picShare = null;
      picStep = 0;
      hidePic = false;
      fontFloorPct = 1.6;
    }

    function optsNow(extra = {}) {
      return {
        t: ctx.t, lang: langNow(),
        animations: typeof ctx.animations === 'function' ? ctx.animations() : ctx.animations,
        ...extra,
      };
    }

    function stopTimers() {
      if (timer) clearTimeout(timer);
      timer = null;
    }

    function schedule() {
      stopTimers();
      if (!shown) return;
      const now = nowFn();
      if (pendingDie(shown, now)) {
        timer = setTimeout(() => {
          timer = null;
          if (shown && displayed && textOf(cardOf(shown).id) !== textOf(cardOf(displayed).id)) {
            displayed = shown;
            resetFit();
            includedKey = '';
          }
          schedule(); // a chaos that comes with this roll may now light its sentence
          if (ctx.onData) ctx.onData();
        }, Math.max(0, waitingMs(shown, now)));
      } else if (displayed && chaosOn(displayed, now) && displayed.chaos) {
        const at = Number(displayed.chaos.at) + CHAOS_MS + 30;
        timer = setTimeout(() => { timer = null; if (ctx.onData) ctx.onData(); }, Math.max(0, at - now));
      }
    }

    function ensureFetch(id) {
      const want = textOf(id);
      if (!want || cachedCard(want) || failed.has(want)) return;
      run += 1;
      loadCard(want, { fetchCard: ctx.fetchCard }).then(() => {
        if (ctx.onData) ctx.onData();
        fitLater();
      }).catch(() => {
        failed.add(want);
        failedSeq = shown ? shown.seq : null;
      });
    }

    function sync(planInput) {
      const plan = planOf(planInput);
      shown = plan;
      if (!plan) {
        displayed = null;
        resetFit();
        includedKey = '';
        stopTimers();
        run += 1;
        return;
      }
      if (failedSeq !== plan.seq) { failed.clear(); failedSeq = null; }
      const now = nowFn();
      if (!displayed) {
        displayed = plan;
      } else if (pendingDie(plan, now) && textOf(cardOf(displayed).id) !== textOf(cardOf(plan).id)) {
        // keep the old card; schedule() (and the timer) show the new one at die.until
      } else {
        if (displayed.seq !== plan.seq || textOf(cardOf(displayed).id) !== textOf(cardOf(plan).id)) resetFit();
        displayed = plan;
      }
      ensureFetch(cardOf(plan).id);
      schedule();
    }

    function html(opts = {}) {
      const plan = displayed || shown;
      if (!plan) return '';
      const now = nowFn();
      const key = `${plan.seq}|${textOf(cardOf(plan).id)}`;
      const animate = opts.animate !== undefined ? !!opts.animate : includedKey !== key;
      if (opts.animate === undefined) includedKey = key;
      const die = shown && pendingDie(shown, now) ? shown.die : null;
      return dashHtml(plan, cachedCard(cardOf(plan).id), {
        ...optsNow(), ...opts, animate, scale, now, noReminder, picShare, hidePic, fontFloorPct,
        showDie: die, prevPlan: null, chaos: chaosOn(displayed || plan, now), showActionsHint: true,
      });
    }

    const portraitScreen = () => {
      if (typeof window !== 'undefined' && window && typeof window.matchMedia === 'function') {
        try { return !!window.matchMedia('(max-aspect-ratio: 1/1)').matches; } catch (e) { /* fall through */ }
      }
      return typeof window !== 'undefined' && !!window && window.innerWidth <= window.innerHeight;
    };

    // Does the shown card carry reminder text (in round brackets) in this language?
    function shownHasReminder() {
      const data = displayed && cachedCard(cardOf(displayed).id);
      if (!data) return false;
      const card = normData(data);
      return facesOf(card).some((f) => hasReminder(faceData(card, f, optsNow()).text));
    }

    // Nothing is ever cut or overlaps: the text box is bounded by the band (the line under
    // it has its own space, one line or two when it wraps — the smaller text box it leaves
    // is what over() measures here), and what does not fit steps down in this order: first
    // the reminder text out, then the font in steps (never under 1.6 % of the screen height,
    // planes.css), then on portrait screens the picture's share of the width — never under
    // 30 % of the band instead of a stamp: after FIT_PIC_SHARES the picture goes entirely
    // (with its artist line) and name and text take the full width — and only then, if the
    // text still does not fit, the font further down to 1.2 %. The name always stands.
    // Measured on the text box itself, and again after the picture loaded, after the fonts
    // are ready and on resize (fitLater below, and display.js after every board draw).
    // A picture asked over the socket (in the app): the board is drawn by
    // display.js, so the deferred elements of the band are filled here, after
    // the draw and again after a fit redraw; source.image leaves a picture
    // that is already asked or there alone.
    function wireDashImages() {
      const el = rootEl();
      if (!el || !SOURCE || typeof el.querySelectorAll !== 'function') return;
      el.querySelectorAll('img.plane-img[data-card-id]').forEach((img) => {
        if (img.dataset && img.dataset.cardId) SOURCE.image(img, img.dataset.cardId, img.dataset.face);
      });
    }

    function fit() {
      if (!rootEl() || !displayed) return;
      wireDashImages();
      const over = () => {
        const el = rootEl();
        const text = el && el.querySelector ? el.querySelector('.plane-dash-text') : null;
        return !!(text && (text.scrollHeight > text.clientHeight + 1 || text.scrollWidth > text.clientWidth + 1));
      };
      let guard = 0;
      while (over() && guard++ < 16) {
        if (!noReminder && shownHasReminder()) {
          noReminder = true; // first step: the reminder text in round brackets goes
        } else if (scaleStep < FIT_SCALES.length) {
          scale = FIT_SCALES[scaleStep]; // then the font down in steps (floor 1.6 %)
          scaleStep += 1;
        } else if (portraitScreen() && picStep < FIT_PIC_SHARES.length) {
          picShare = FIT_PIC_SHARES[picStep]; // portrait: less picture, more text width (never under 30 %)
          picStep += 1;
        } else if (portraitScreen() && !hidePic) {
          hidePic = true; // instead of a stamp: no picture, its artist line goes with it
        } else if (fontFloorPct > 1.2) {
          fontFloorPct = 1.2; // only now: the font further down, to 1.2 % of the screen height
        } else if (lowStep < FIT_SCALES_LOW.length) {
          scale = FIT_SCALES_LOW[lowStep];
          lowStep += 1;
        } else {
          break;
        }
        if (ctx.onData) ctx.onData(); // the board is drawn again; the loop measures the new box
      }
      wireDashImages();
    }

    function fitLater(ms = 40) {
      if (fitTimer) clearTimeout(fitTimer);
      fitTimer = setTimeout(() => { fitTimer = null; fit(); }, ms);
    }

    // Measure again when the picture is in, the fonts are ready, and on resize.
    if (typeof window !== 'undefined' && window && typeof window.addEventListener === 'function') {
      window.addEventListener('resize', () => fitLater(60));
    }
    if (typeof document !== 'undefined' && document && typeof document.addEventListener === 'function') {
      document.addEventListener('load', (e) => {
        const img = e && e.target;
        if (img && img.tagName === 'IMG' && img.classList && img.classList.contains('plane-img')) fitLater();
      }, true);
      if (document.fonts && document.fonts.ready && typeof document.fonts.ready.then === 'function') {
        document.fonts.ready.then(() => fitLater()).catch(() => {});
      }
    }

    return {
      sync,
      html,
      fit,
      hide: () => sync(null),
      isOpen: () => !!displayed,
      isRolling: () => !!shown && pendingDie(shown, nowFn()),
      get seq() { return displayed ? displayed.seq : null; },
      get plan() { return displayed; },
    };
  }

  // ---------------- the sheet (browser part) ----------------

  let dlg = null;
  let sheetBox = null;
  let sheetPlan = null;
  let sheetData = null;
  let sheetOpts = {};
  let sheetRun = 0;
  let sheetController = null;
  let returnFocus = null;

  const sheetIsOpen = () => !!(dlg && dlg.open);

  function sheetOptsNow() {
    return {
      t: sheetOpts.t,
      lang: typeof sheetOpts.lang === 'function' ? sheetOpts.lang() : sheetOpts.lang,
      now: typeof sheetOpts.now === 'function' ? sheetOpts.now() : sheetOpts.now,
      closeLabel: sheetOpts.closeLabel,
    };
  }

  function renderSheet() {
    if (!sheetBox || !sheetPlan) return;
    sheetBox.innerHTML = sheetHtml(sheetPlan, sheetData, sheetOptsNow());
    // A picture asked over the socket (in the app): source.js fills the
    // element when it arrives, or lets the error listener take it away.
    if (SOURCE && typeof sheetBox.querySelectorAll === 'function') {
      sheetBox.querySelectorAll('img.plane-img[data-card-id]').forEach((img) => {
        if (img.dataset && img.dataset.cardId) SOURCE.image(img, img.dataset.cardId, img.dataset.face);
      });
    }
  }

  function fetchSheetCard(id) {
    const want = textOf(id);
    if (!want) return;
    sheetRun += 1;
    const myRun = sheetRun;
    if (sheetController && typeof sheetController.abort === 'function') sheetController.abort();
    sheetController = typeof AbortController !== 'undefined' ? new AbortController() : null;
    loadCard(want, { fetchCard: sheetOpts.fetchCard, signal: sheetController ? sheetController.signal : undefined }).then((data) => {
      if (myRun !== sheetRun || !sheetPlan || textOf(cardOf(sheetPlan).id) !== want) return;
      sheetData = data;
      renderSheet();
    }).catch(() => {
      if (myRun !== sheetRun) return;
      sheetData = null; // loading failed: name and text of the state stand
      renderSheet();
    });
  }

  function closeSheet() {
    if (!dlg || !dlg.open) return;
    sheetRun += 1;
    if (sheetController && typeof sheetController.abort === 'function') sheetController.abort();
    sheetController = null;
    dlg.close();
  }

  function ensureSheet() {
    if (dlg) return dlg;
    if (typeof document === 'undefined') return null;
    dlg = document.createElement('dialog');
    dlg.className = 'plane-sheet';
    dlg.setAttribute('aria-label', 'Planechase');
    sheetBox = document.createElement('div');
    sheetBox.className = 'plane-sheet-box';
    dlg.appendChild(sheetBox);
    (document.body || document.documentElement).appendChild(dlg);
    sheetBox.addEventListener('click', (e) => {
      const b = e.target && e.target.closest ? e.target.closest('[data-plane-close]') : null;
      if (b) closeSheet();
    });
    sheetBox.addEventListener('error', (e) => {
      const img = e.target;
      if (!img || img.tagName !== 'IMG') return;
      const box = img.closest ? img.closest('.plane-picbox') : null;
      if (box) box.classList.add('is-nopic');
      if (img.remove) img.remove();
    }, true);
    dlg.addEventListener('cancel', (e) => { e.preventDefault(); closeSheet(); });
    dlg.addEventListener('close', () => {
      sheetPlan = null;
      sheetData = null;
      if (returnFocus && typeof returnFocus.focus === 'function') {
        try { returnFocus.focus({ preventScroll: true }); } catch (e) { returnFocus.focus(); }
      }
      returnFocus = null;
    });
    const vl = typeof VL !== 'undefined' ? VL : null;
    if (vl && typeof vl.onBackdrop === 'function') vl.onBackdrop(dlg, () => closeSheet());
    return dlg;
  }

  // open({ plan/planar/state, t, lang, now, fetchCard }) -> true when the sheet stands. One sheet, made once.
  function openSheet(opts = {}) {
    if (typeof document === 'undefined') return false;
    const plan = planOf(opts.plan || opts.planar || opts.state);
    if (!plan) return false;
    ensureSheet();
    if (!dlg) return false;
    sheetOpts = opts;
    const id = textOf(cardOf(plan).id);
    const changed = !sheetPlan || textOf(cardOf(sheetPlan).id) !== id || sheetPlan.seq !== plan.seq;
    sheetPlan = plan;
    if (changed) sheetData = null;
    if (!dlg.open) {
      const a = document.activeElement;
      // Closing the sheet returns to where it was opened (the name button of the dice
      // sheet, when the caller hands it over as returnFocus).
      returnFocus = opts.returnFocus || (a && !dlg.contains(a) ? a : returnFocus);
      dlg.showModal();
    }
    renderSheet();
    const closeBtn = sheetBox.querySelector('[data-plane-close]');
    if (closeBtn && typeof closeBtn.focus === 'function') {
      try { closeBtn.focus({ preventScroll: true }); } catch (e) { /* the sheet stands anyway */ }
    }
    if (changed) fetchSheetCard(id);
    return true;
  }

  // The newest state while the sheet is open (a new plane, or none any more).
  function updateSheet(input) {
    if (!sheetIsOpen()) return;
    const plan = planOf((input && (input.plan || input.planar)) || input);
    if (!plan) return closeSheet();
    const changed = textOf(cardOf(plan).id) !== textOf(cardOf(sheetPlan).id) || sheetPlan.seq !== plan.seq;
    sheetPlan = plan;
    if (changed) sheetData = null;
    renderSheet();
    if (changed) fetchSheetCard(cardOf(plan).id);
  }

  const api = {
    attachDash,
    open: openSheet,
    close: closeSheet,
    isOpen: sheetIsOpen,
    update: updateSheet,
    esc,
    langOf,
    isDe,
    tWith,
    nowOf,
    planOf,
    isPhenomenon,
    costOf,
    noTurnsOf,
    mayAct,
    eventFor,
    pendingDie,
    waitingMs,
    rollingFace,
    resultFace,
    lineFace,
    displayPlan,
    chaosOn,
    rollLabel,
    leftLabel,
    faceNameOf,
    faceSymbol,
    faceHtml,
    dieHtml: faceHtml,
    paragraphsOf,
    isChaosPara,
    chaosIndex,
    chaosParagraph,
    symbolsHtml,
    hasReminder,
    withoutReminder,
    displayName,
    cachedCard,
    cacheCard,
    loadCard,
    normCardData,
    creditParts,
    sourceName,
    creditHtml,
    textHtml,
    actionsFor,
    groupHtml,
    lineHtml,
    imageUrl,
    faceImageSrc,
    isSideways,
    deOf,
    faceData,
    facesOf,
    picHtml,
    cardTextHtml,
    dashHtml,
    bandHtml: dashHtml,
    sheetHtml,
    CHAOS_MS,
    FIT_SCALES,
    FIT_SCALES_LOW,
    FIT_PIC_SHARES,
    TEXTS,
  };

  root.VLPlanes = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
