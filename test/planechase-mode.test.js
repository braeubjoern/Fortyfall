// The Planechase part and mode (public/rules.js, public/i18n.js, gamemodes/planechase.json and the
// switch in the console's Rules tab): off by default, the mode loads after the other Magic modes,
// every text is in both languages, and the switch is shown or locked as the settings say.
// Plain Node checks of the files and a small fake DOM for the render, like card-settings.test.js.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const I18N = require('../public/i18n.js');
const VL = require('../public/rules.js');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const html = read('public/index.html');
const settingsSrc = read('public/console-settings.js');

test.after(() => I18N.setLang('en'));

test('the part: in VL.PARTS, off by default, on only when the settings say so', () => {
  assert.ok(VL.PARTS.includes('planechase'), 'the part is listed');
  assert.ok(VL.PARTS_OFF.includes('planechase'), 'off unless a mode or the game master switches it on');
  assert.equal(VL.partOn({ settings: {} }, 'planechase'), false);
  assert.equal(VL.partOn({ settings: { parts: {} } }, 'planechase'), false);
  assert.equal(VL.partOn({ settings: { parts: { planechase: false } } }, 'planechase'), false);
  assert.equal(VL.partOn({ settings: { parts: { planechase: true } } }, 'planechase'), true);
});

test('the mode: loads as a Magic mode at 20 life with the part on, after the other Magic modes', () => {
  const raw = JSON.parse(read('gamemodes/planechase.json'));
  assert.deepEqual(raw, {
    name: 'Planechase',
    game: 'mtg',
    life: 20,
    sharedLife: false,
    parts: { cmd: false, tax: false, planechase: true },
    order: 70,
  });
  const { buildFormats } = require('../server/core/gamemodes');
  const dir = path.join(ROOT, 'gamemodes');
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort()
    .map((file) => ({ file, read: () => fs.readFileSync(path.join(dir, file), 'utf8') }));
  const warnings = [];
  const modes = buildFormats(files, (w) => warnings.push(w));
  assert.deepEqual(warnings, [], 'every bundled mode file loads');
  // No other mode changed: the same modes in the same order, Planechase inserted after Two-Headed Giant Commander.
  assert.deepEqual(modes.map((m) => m.id), ['commander', 'paupercmd', 'brawl', 'brawlmulti', 'duelcmd', 'oathbreaker', 'life20', 'thg', 'thgcmd', 'planechase', 'lorcana', 'riftbound', 'riftbound2v2', 'fab', 'fabblitz', 'swu', 'custom']);
  const byId = Object.fromEntries(modes.map((m) => [m.id, m]));
  assert.deepEqual([byId.planechase.name, byId.planechase.game, byId.planechase.life, byId.planechase.shared, byId.planechase.parts.planechase], ['Planechase', 'mtg', 20, false, true]);
  assert.deepEqual([byId.commander.life, byId.life20.life, byId.thg.life, byId.thg.shared, byId.lorcana.goal, byId.swu.life], [40, 20, 30, true, 20, 30]);
  for (const m of modes) {
    if (m.id === 'custom') continue;
    assert.equal(m.parts.planechase, m.id === 'planechase', `${m.id}: planechase only in the Planechase mode`);
  }
});

test('the texts: part, mode info and planar.* in English and German', () => {
  const planar = ['planar.title', 'planar.die', 'planar.roll', 'planar.rollFree', 'planar.walk', 'planar.chaos', 'planar.onward', 'planar.resolve', 'planar.left', 'planar.faceWalk', 'planar.faceChaos', 'planar.faceBlank', 'planar.phenomenon', 'planar.open', 'planar.effectHint'];
  const keys = ['part.planechase', 'part.planechaseInfo', 'part.planechaseNeeds', 'fmt.info.planechase', ...planar];
  try {
    I18N.setLang('en');
    assert.deepEqual(keys.map((k) => I18N.t(k)), [
      'Planechase',
      'A shared pile of planes lies in the middle. Whoever is active may roll the planar die.',
      'Needs the Magic cards: System → Magic cards.',
      'A shared pile of planes lies in the middle, and whoever is active may roll the planar die. It needs the Magic cards.',
      'Planechase', 'Planar die', 'Roll · {n} mana', 'Roll · free', 'Change plane', 'Trigger chaos', 'Travel on',
      'Finish the phenomenon first, then travel on.', '{n} left in the pile', 'Planeswalk', 'Chaos', 'Nothing',
      'Phenomenon', 'Show the plane', 'For card effects. Costs nothing.',
    ]);
    assert.equal(I18N.t('planar.roll', { n: 2 }), 'Roll · 2 mana');
    assert.equal(I18N.t('planar.left', { n: 3 }), '3 left in the pile');
    I18N.setLang('de');
    assert.deepEqual(keys.map((k) => I18N.t(k)), [
      'Planechase',
      'Ein gemeinsamer Stapel Ebenen liegt in der Mitte. Wer am Zug ist, darf den Planarwürfel werfen.',
      'Braucht die Magic-Karten: System → Magic-Karten.',
      'Ein gemeinsamer Stapel Ebenen liegt in der Mitte, und wer am Zug ist, darf den Planarwürfel werfen. Es braucht die Magic-Karten.',
      'Planechase', 'Planarer Würfel', 'Würfeln · {n} Mana', 'Würfeln · kostenlos', 'Ebene wechseln', 'Chaos auslösen', 'Weiterreisen',
      'Erst das Phänomen abhandeln, dann weiterreisen.', 'Noch {n} im Stapel', 'Weltenwechsel', 'Chaos', 'Nichts',
      'Phänomen', 'Ebene ansehen', 'Für Karteneffekte. Kostet nichts.',
    ]);
    assert.equal(I18N.t('planar.roll', { n: 2 }), 'Würfeln · 2 Mana');
    assert.equal(I18N.t('planar.left', { n: 3 }), 'Noch 3 im Stapel');
    // The (i) texts stay at most two sentences and say that the cards are needed.
    for (const k of ['part.planechaseInfo', 'fmt.info.planechase']) {
      assert.ok(I18N.t(k).split('.').filter((s) => s.trim()).length <= 2, k);
    }
    assert.match(I18N.t('fmt.info.planechase'), /Magic-Karten/);
    I18N.setLang('en');
    assert.match(I18N.t('fmt.info.planechase'), /Magic cards/);
    assert.ok(I18N.t('fmt.info.planechase').split('.').filter((s) => s.trim()).length <= 2);
  } finally {
    I18N.setLang('en');
  }
});

test('the switch: in Whole table after the storm counter, with its (i) button and the note under it', () => {
  assert.match(html, /<div class="con-switch hidden" id="planechaseSwitch"><label><span data-i18n="part\.planechase">Planechase<\/span><input id="setPlanechase" aria-describedby="planechaseHint" type="checkbox" role="switch" switch><\/label><button type="button" class="info-btn" data-info="part\.planechaseInfo" aria-expanded="false">i<\/button><\/div>/);
  assert.match(html, /<p id="planechaseHint" class="hint hidden" data-i18n="part\.planechaseNeeds">Needs the Magic cards: System → Magic cards\.<\/p>/);
  const stormAt = html.indexOf('data-part="storm"');
  const switchAt = html.indexOf('id="planechaseSwitch"');
  const actionsAt = html.indexOf('data-sum="actions"');
  assert.ok(stormAt >= 0 && switchAt > stormAt && actionsAt > switchAt, 'after the storm counter, still in the fold Whole table');
  const magicFold = html.slice(html.indexOf('id="magicFold"'), html.indexOf('</details>', html.indexOf('id="magicFold"')));
  assert.doesNotMatch(magicFold, /planechase/, 'not a part of the Magic fold');
  for (const id of ['planechaseSwitch', 'setPlanechase', 'planechaseHint']) {
    assert.equal(html.split(`id="${id}"`).length - 1, 1, `#${id} stands once`);
  }
  assert.match(settingsSrc, /setPlanechase: \(el\) => \(\{ parts: \{ planechase: el\.checked \} \}\)/);
});

// ---------- the Rules tab drawn with small browser fakes ----------

function setupRules() {
  I18N.setLang('en');
  const els = {};
  const makeEl = (id) => {
    const classes = new Set(id === 'planechaseSwitch' ? ['hidden'] : []);
    const handlers = [];
    return {
      id, value: '', checked: false, disabled: false, textContent: '', dataset: {}, handlers,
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
      partOn: (s, k) => !!(s.settings.parts && s.settings.parts[k]),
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
    { id: 'planechase', name: 'Planechase', game: 'mtg' },
    { id: 'lorcana', name: 'Lorcana', game: 'other' },
    { id: 'own-1', name: 'Mine', own: true },
    { id: 'custom', name: 'Custom' },
  ];
  const render = ({ format = 'commander', features = { cards: true }, parts = {} } = {}) => {
    const s = {
      settings: {
        format, startingLife: 40, turnTimer: null, startMode: 'roll', combatPause: true,
        nextGame: true, cmdAffectsLife: false, steps: [1, 5], sharedLife: false, goal: null, parts,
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

test('render: with loaded cards in a Magic mode the switch works and the note is hidden', () => {
  const { els, render } = setupRules();
  render({ parts: { planechase: true } });
  assert.equal(els.setPlanechase.checked, true);
  assert.equal(els.setPlanechase.disabled, false);
  assert.equal(els.planechaseSwitch.classList.contains('hidden'), false);
  assert.equal(els.planechaseHint.classList.contains('hidden'), true);

  render({ format: 'planechase', parts: { planechase: true } });
  assert.equal(els.setPlanechase.checked, true);
  assert.equal(els.setPlanechase.disabled, false);

  render({ format: 'own-1', parts: { planechase: false } });
  assert.equal(els.planechaseSwitch.classList.contains('hidden'), false, 'own modes stand with the Magic modes');
  assert.equal(els.setPlanechase.disabled, false);
});

test('render: without loaded cards the switch is disabled and the note stands under it', () => {
  const { els, render } = setupRules();
  render({ features: { cards: false }, parts: { planechase: false } });
  assert.equal(els.setPlanechase.checked, false);
  assert.equal(els.setPlanechase.disabled, true);
  assert.equal(els.planechaseSwitch.classList.contains('hidden'), false);
  assert.equal(els.planechaseHint.classList.contains('hidden'), false);

  // The Planechase mode can be chosen without cards; its switch then stays on but locked.
  render({ format: 'planechase', features: { cards: false }, parts: { planechase: true } });
  assert.equal(els.setPlanechase.checked, true);
  assert.equal(els.setPlanechase.disabled, true);
  assert.equal(els.planechaseHint.classList.contains('hidden'), false);
});

test('render: hidden in other games and when this server has no card search', () => {
  const { els, render } = setupRules();
  render({ format: 'lorcana', features: { cards: true }, parts: { planechase: true } });
  assert.equal(els.planechaseSwitch.classList.contains('hidden'), true, 'other games');
  assert.equal(els.planechaseHint.classList.contains('hidden'), true);

  render({ features: {}, parts: { planechase: true } });
  assert.equal(els.planechaseSwitch.classList.contains('hidden'), true, 'features.cards is undefined: phone app or TV as host');
  assert.equal(els.planechaseHint.classList.contains('hidden'), true);
  assert.equal(els.setPlanechase.disabled, true);
});

test('change: the switch sends only the planechase part', async () => {
  const { sent, render, fireChange } = setupRules();
  render({});
  fireChange({ id: 'setPlanechase', checked: true, type: 'checkbox', dataset: {} });
  await Promise.resolve();
  assert.deepEqual(sent, [{ event: 'admin:settings', data: { parts: { planechase: true } } }]);
});

test('dashboard hints and radial word: lobby, running-game and circle texts in both languages', () => {
  try {
    I18N.setLang('en');
    assert.equal(I18N.t('lobby.planechase'), 'Planechase: planes lie in the middle of the dashboard.');
    assert.equal(I18N.t('dash.planechaseActions'), 'Actions: Planechase button on your phone');
    assert.equal(I18N.t('radial.plane'), 'Planechase');
    I18N.setLang('de');
    assert.equal(I18N.t('lobby.planechase'), 'Planechase: Die Ebenen liegen in der Mitte des Dashboards.');
    assert.equal(I18N.t('dash.planechaseActions'), 'Aktionen: Planechase-Knopf am Handy');
    assert.equal(I18N.t('radial.plane'), 'Planechase');
  } finally { I18N.setLang('en'); }
});

test('docs and changelog: the part, the mode and the cards it needs are named', () => {
  assert.match(read('docs/usage.md'), /\*\*Planechase\*\*: in \*\*Whole table\*\*/);
  assert.match(read('docs/usage.md'), /switch stays disabled, with a note under it, until the Magic cards are downloaded/);
  assert.match(read('docs/usage.md'), /bundled \*\*Planechase\*\* mode \(20 life\) switches the part on/);
  assert.match(read('gamemodes/README.md'), /`planechase` \(Planechase, a shared pile of planes; Magic only, needs the downloaded Magic cards\)/);
  const log = read('CHANGELOG.md');
  const unreleased = log.slice(log.indexOf('## 0.6.5'), log.indexOf('## 0.6.1'));
  assert.match(unreleased, /\*\*Planechase \(optional\):\*\*/);
  assert.match(unreleased, /new \*\*Planechase\*\* mode at 20 life switches it on/);
});
