// The Magic fold of the console's Rules tab (public/index.html, public/console-settings.js,
// public/i18n.js): the two card settings, when the fold shows, and the docs. Plain Node checks
// of the files and a small fake DOM for the render, like the other tests of public pages.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const I18N = require('../public/i18n.js');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const html = read('public/index.html');
const settingsSrc = read('public/console-settings.js');

test.after(() => I18N.setLang('en'));

test('the fold: after Actions, built like the folds beside it, with both (i) buttons and no rule fields', () => {
  const actionsAt = html.indexOf('data-i18n="parts.actions"');
  const foldAt = html.indexOf('<details class="con-card con-fold hidden" id="magicFold" data-sum="magic">');
  assert.ok(actionsAt >= 0 && foldAt > actionsAt, 'the Magic fold stands after the fold Actions');
  const fold = html.slice(foldAt, html.indexOf('</details>', foldAt));
  assert.match(fold, /<summary><h3 data-i18n="parts\.magic">Magic<\/h3><span class="rule-sum"><\/span><\/summary>/);
  assert.match(fold, /<label for="setCardShowSec" data-i18n="set\.cardShow">Show cards on the dashboard for<\/label> <button type="button" class="info-btn" data-info="set\.cardShowInfo" aria-expanded="false">i<\/button>/);
  assert.match(fold, /<select id="setCardShowSec">/);
  const options = [...fold.matchAll(/<option value="([^"]+)" data-i18n="([^"]+)"( selected)?>/g)]
    .map((m) => [m[1], m[2], !!m[3]]);
  assert.deepEqual(options, [
    ['30', 'set.cardShow30', false],
    ['60', 'set.cardShow60', false],
    ['120', 'set.cardShow120', true],
    ['300', 'set.cardShow300', false],
    ['0', 'set.cardShowUntil', false],
  ]);
  assert.match(fold, /<div class="con-switch"><label><span data-i18n="set\.cardCommon">Explain common words, too<\/span><input id="setCardCommonWords" type="checkbox" role="switch" switch><\/label><button type="button" class="info-btn" data-info="set\.cardCommonInfo" aria-expanded="false">i<\/button><\/div>/);
  // No part and no opt: the two settings are no rules of a mode.
  assert.doesNotMatch(fold, /data-part=|data-opt=/);
  for (const id of ['magicFold', 'setCardShowSec', 'setCardCommonWords']) {
    assert.equal(html.split(`id="${id}"`).length - 1, 1, `#${id} stands once`);
  }
});

test('the texts in English and German, and the error texts of showing a card', () => {
  const keys = ['parts.magic', 'set.cardShow', 'set.cardShow30', 'set.cardShow60', 'set.cardShow120', 'set.cardShow300', 'set.cardShowUntil', 'set.cardShowInfo', 'set.cardCommon', 'set.cardCommonInfo', 'cards.noDash', 'cards.tooFast', 'cards.notFound'];
  try {
    I18N.setLang('en');
    assert.deepEqual(keys.map((k) => I18N.t(k)), [
      'Magic',
      'Show cards on the dashboard for',
      '30 seconds',
      '1 minute',
      '2 minutes',
      '5 minutes',
      'Until hidden',
      'How long a card or a word stays on the dashboard. Whoever showed it can hide it at once, and the game master always can.',
      'Explain common words, too',
      'Words that are on many cards, such as create or cast. Off: they stay hidden.',
      'No dashboard connected.',
      'Too fast – wait a moment.',
      'Card or word not found.',
    ]);
    I18N.setLang('de');
    assert.deepEqual(keys.map((k) => I18N.t(k)), [
      'Magic',
      'Karten am Dashboard zeigen für',
      '30 Sekunden',
      '1 Minute',
      '2 Minuten',
      '5 Minuten',
      'Bis zum Ausblenden',
      'Wie lange eine Karte oder ein Wort auf dem Dashboard bleibt. Wer sie gezeigt hat, kann sie sofort ausblenden, und die Spielleitung kann das immer.',
      'Auch häufige Wörter erklären',
      'Wörter, die auf vielen Karten stehen, zum Beispiel create oder cast. Aus: Sie bleiben verborgen.',
      'Kein Dashboard verbunden.',
      'Zu schnell – warte einen Moment.',
      'Karte oder Wort nicht gefunden.',
    ]);
  } finally {
    I18N.setLang('en');
  }
});

// ---------- the Rules tab drawn with small browser fakes ----------

function setupRules() {
  I18N.setLang('en');
  const els = {};
  const makeEl = (id) => {
    const classes = new Set(id === 'magicFold' ? ['hidden'] : []);
    const handlers = [];
    return {
      id, value: '', checked: false, textContent: '', dataset: {}, handlers,
      classList: {
        toggle(cls, force) { if (force) classes.add(cls); else classes.delete(cls); },
        contains(cls) { return classes.has(cls); },
      },
      addEventListener(type, fn) { handlers.push({ type, fn }); },
      setAttribute() {},
      querySelector() { return { open: false, textContent: '' }; },
      querySelectorAll() { return []; },
    };
  };
  const sent = [];
  const sandbox = {
    document: { querySelectorAll: () => [] },
    I18N,
    VLKeepAwake: { saved: () => false, save() {} },
    VL: {
      esc: (s) => String(s),
      modeLocked: () => false,
      formatSelectHtml: () => '',
      modeInfoKey: () => '',
      setInfo() {},
      cmdMax: () => 21,
      partOn: () => false,
      optOf: () => 0,
      stepsOf: () => [1, 5],
      DEFAULT_STEPS: [1, 5],
      formatName: () => '',
      shell: () => null,
    },
    VLMorph(el, htmlText) { el.html = htmlText; },
    VLSet(el, prop, value) { if (el) el[prop] = value; },
    VLRuleSummary: () => ({}),
    matchMedia: () => ({ matches: false }),
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(settingsSrc, sandbox, { filename: 'console-settings.js' });

  const ctx = {
    $: (id) => (els[id] ||= makeEl(id)),
    t: (key, params) => I18N.t(key, params),
    send: async (event, data) => { sent.push(JSON.parse(JSON.stringify({ event, data }))); return { ok: true }; },
    state: null,
  };
  const view = sandbox.window.VLConsoleTabs.rules(ctx);
  const formats = [
    { id: 'commander', name: 'Commander', game: 'mtg' },
    { id: 'lorcana', name: 'Lorcana', game: 'other' },
    { id: 'own-1', name: 'Mine', own: true },
    { id: 'custom', name: 'Custom' },
  ];
  const render = ({ format = 'commander', features = { cards: true }, settings = {} } = {}) => {
    const s = {
      settings: {
        format, startingLife: 40, turnTimer: null, startMode: 'roll', combatPause: true,
        nextGame: true, cmdAffectsLife: false, steps: [1, 5], sharedLife: false, goal: null,
        ...settings,
      },
      formats, players: [], features,
    };
    ctx.state = s;
    view.render(s);
    return s;
  };
  const fireChange = (target) => {
    for (const h of els.tabRules.handlers.filter((x) => x.type === 'change')) h.fn({ target });
  };
  return { els, sent, render, fireChange };
}

test('render: shown in Magic and own modes when the server can have cards, hidden in other games and without the feature', () => {
  const { els, render } = setupRules();
  render({ features: { cards: false }, settings: { cardShowSec: 60, cardCommonWords: true } });
  assert.equal(els.magicFold.classList.contains('hidden'), false, 'a defined feature is enough, also without loaded cards');
  assert.equal(els.setCardShowSec.value, '60');
  assert.equal(els.setCardCommonWords.checked, true);

  render({ format: 'lorcana', features: { cards: true } });
  assert.equal(els.magicFold.classList.contains('hidden'), true, 'other games');

  render({ features: {} });
  assert.equal(els.magicFold.classList.contains('hidden'), true, 'features.cards is undefined: this server cannot have cards');

  render({ format: 'own-1', features: { cards: true } });
  assert.equal(els.magicFold.classList.contains('hidden'), false, 'own modes');

  render({ format: 'custom', features: { cards: true } });
  assert.equal(els.magicFold.classList.contains('hidden'), false, 'custom stands with the own modes');
});

test('render: the defaults are 2 minutes and common words off, an unknown time reads as 2 minutes', () => {
  const { els, render } = setupRules();
  render({});
  assert.equal(els.setCardShowSec.value, '120');
  assert.equal(els.setCardCommonWords.checked, false);
  render({ settings: { cardShowSec: 0 } });
  assert.equal(els.setCardShowSec.value, '0', 'until hidden');
  render({ settings: { cardShowSec: 45 } });
  assert.equal(els.setCardShowSec.value, '120');
});

test('change: the select and the switch send only their own setting, nothing of the mode', async () => {
  const { sent, render, fireChange } = setupRules();
  render({});
  fireChange({ id: 'setCardShowSec', value: '0', dataset: {} });
  fireChange({ id: 'setCardCommonWords', checked: true, type: 'checkbox', dataset: {} });
  await Promise.resolve();
  assert.deepEqual(sent, [
    { event: 'admin:settings', data: { cardShowSec: 0 } },
    { event: 'admin:settings', data: { cardCommonWords: true } },
  ]);
  assert.match(settingsSrc, /setCardShowSec: \(el\) => \(\{ cardShowSec: Number\(el\.value\) \}\)/);
  assert.match(settingsSrc, /setCardCommonWords: \(el\) => \(\{ cardCommonWords: el\.checked \}\)/);
});

test('docs: usage and the changelog say how showing a card works, the design guide where it stands', () => {
  const usage = read('docs/usage.md');
  assert.match(usage, /keywords\s+are explained\. Common words such as create or cast stay hidden unless the game master turns on \*\*Explain common words, too\*\*/);
  assert.match(usage, /can be shown on the dashboard\. It stays there for the time set under\s+\*\*Magic\*\* and then goes away by itself\. Whoever showed it can hide it at once, and the game master always can\./);
  assert.match(usage, /30 seconds, 1, 2 or 5 minutes, or until hidden/);
  assert.match(usage, /changing them does not make the mode custom/);
  const design = read('docs/design.md');
  assert.match(design, /A shown card stands beside the players, covers no life total and goes by itself\./);
  const log = read('CHANGELOG.md');
  const unreleased = log.slice(log.indexOf('## 0.6.5'), log.indexOf('## 0.6.1'));
  assert.match(unreleased, /Show cards on the dashboard/);
  assert.match(unreleased, /until hidden; whoever showed it, and always the game master, can hide it at once/);
  assert.match(unreleased, /Common words are explained only when turned on under \*\*Ruleset → Magic\*\*/);
});
