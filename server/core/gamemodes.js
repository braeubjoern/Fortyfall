// Game modes (formats): the host reads the mode files (server/gamemodes.js reads gamemodes/, see
// gamemodes/README.md) and passes their text here. 'custom' = life set by hand, always offered.
// Names come from the files; the pages translate only the custom format by id (public/i18n.js).
// A mode: { id, name, game, life, shared, goal, steps, cmdLethal, parts, opts, own }. The own modes of the game master are
// kept in settings.ownModes (at most MAX_OWN, id own-<n>).
'use strict';

const host = require('./host');
const VL = require('../../public/rules.js');

const MAX_OWN = 20;
const OWN_ID = /^own-\d+$/;
const DEFAULT_PARTS = Object.fromEntries(VL.PARTS.map((p) => [p, !VL.PARTS_OFF.includes(p)]));
const DEFAULT_OPTS = Object.fromEntries(Object.entries(VL.OPTIONS).map(([k, o]) => [k, o.def]));
const isStep = (n) => n === null || (Number.isInteger(n) && n >= 0 && n <= VL.STEP_MAX);

// Checks the rule fields of a mode (a file, an own mode or a request). Returns { error, key } (the text for
// the log, the key of the message in the pages) or { rules: { life, shared, goal, steps, cmdLethal, parts, opts } }, complete.
function checkRules(m) {
  const shared = m.sharedLife !== undefined ? m.sharedLife : m.shared;
  if (!Number.isInteger(m.life) || m.life < 0 || m.life > VL.LIFE_MAX) return { error: `"life" must be a whole number from 0 to ${VL.LIFE_MAX}`, key: 'err.lifeInvalid' };
  if (shared !== undefined && typeof shared !== 'boolean') return { error: '"sharedLife" must be true or false', key: 'err.notPossible' };
  const goal = m.goal === undefined ? null : m.goal;
  if (goal !== null && !(Number.isInteger(goal) && goal >= 1 && goal <= VL.LIFE_MAX)) return { error: `"goal" must be a whole number from 1 to ${VL.LIFE_MAX} or null`, key: 'err.goalInvalid' };
  if (m.life < 1 && goal === null) return { error: '"life" below 1 needs a "goal"', key: 'err.goalNeeded' };
  if (goal !== null && goal <= m.life) return { error: '"goal" must be higher than "life"', key: 'err.goalTooLow' };
  let steps = [...VL.DEFAULT_STEPS];
  if (m.steps !== undefined) {
    if (!Array.isArray(m.steps) || m.steps.length !== 2 || !m.steps.every(isStep)) return { error: `"steps" must be two values, each 0 to ${VL.STEP_MAX} or null`, key: 'err.stepsInvalid' };
    steps = m.steps.map((n) => n || null); // 0 = no such button
    if (!steps[0] && !steps[1]) steps = [1, null];
  }
  const cmdLethal = m.cmdLethal === undefined ? VL.CMD_OUT : m.cmdLethal;
  if (!Number.isInteger(cmdLethal) || cmdLethal < 1 || cmdLethal > 99) return { error: '"cmdLethal" must be a whole number from 1 to 99', key: 'err.cmdLethalInvalid' };
  const parts = { ...DEFAULT_PARTS };
  if (m.parts !== undefined) {
    if (!m.parts || typeof m.parts !== 'object' || Array.isArray(m.parts)) return { error: '"parts" must be an object', key: 'err.partsInvalid' };
    for (const [k, v] of Object.entries(m.parts)) {
      if (!VL.PARTS.includes(k) || typeof v !== 'boolean') return { error: `"parts" has an unknown part or a value that is not true or false (${k})`, key: 'err.partsInvalid' };
      parts[k] = v;
    }
  }
  const opts = { ...DEFAULT_OPTS };
  if (m.opts !== undefined) {
    if (!m.opts || typeof m.opts !== 'object' || Array.isArray(m.opts)) return { error: '"opts" must be an object', key: 'err.optInvalid' };
    for (const [k, v] of Object.entries(m.opts)) {
      if (!VL.optValid(k, v)) return { error: `"opts" has an unknown rule or a value that is not allowed (${k})`, key: 'err.optInvalid' };
      opts[k] = v;
    }
  }
  return { rules: { life: m.life, shared: shared === true, goal, steps, cmdLethal, parts, opts } };
}

// Checks the mode files: files = [{ file, read }], read() returns the text of the file. A file that
// is not valid is skipped with a warning, warn(text) gets the full message.
// Returns the modes sorted by "order", then name, with 'custom' last.
function buildFormats(files, warn) {
  const modes = [];
  for (const { file, read } of files) {
    const id = file.slice(0, -'.json'.length);
    const skip = (why) => warn(`Game modes: ${file} skipped: ${why}.`);
    if (!/^[a-z0-9-]{1,40}$/.test(id) || id === 'custom' || OWN_ID.test(id)) { skip('the file name must be lowercase letters, digits and - (not "custom", not "own-<number>")'); continue; }
    let m;
    try {
      m = JSON.parse(read());
    } catch (e) {
      skip(`not valid JSON (${e.message})`);
      continue;
    }
    if (!m || typeof m !== 'object' || Array.isArray(m)) { skip('not a JSON object'); continue; }
    const name = typeof m.name === 'string' ? m.name.trim().slice(0, 80) : '';
    if (!name) { skip('"name" is missing'); continue; }
    if (m.game !== undefined && m.game !== 'mtg' && m.game !== 'other') { skip('"game" must be "mtg" or "other"'); continue; }
    const c = checkRules(m);
    if (c.error) { skip(c.error); continue; }
    if (m.order !== undefined && !Number.isFinite(m.order)) { skip('"order" must be a number'); continue; }
    modes.push({ id, name, ...(m.game ? { game: m.game } : {}), ...c.rules, own: false, order: m.order ?? Infinity });
  }
  modes.sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
  return [...modes.map(({ order, ...m }) => m), { id: 'custom', name: 'Custom life total', life: null }];
}

// Life buttons of 100 were possible before.
const fitSteps = (steps) => (Array.isArray(steps) ? steps.map((n) => (n === 100 ? VL.STEP_MAX : n)) : steps);

// The own modes of a state's settings, as read from a file: invalid ones are dropped. A goal at or below the
// mode's life (possible in an older save) is dropped alone: the mode and its other rules stay, with life at least 1.
function cleanOwn(list) {
  const out = [];
  const seen = new Set();
  for (const m of Array.isArray(list) ? list : []) {
    if (!m || typeof m !== 'object' || typeof m.id !== 'string' || !OWN_ID.test(m.id) || seen.has(m.id)) continue;
    const name = typeof m.name === 'string' ? m.name.trim().slice(0, 80) : '';
    let c = name && checkRules({ ...m, steps: fitSteps(m.steps) });
    if (c && c.key === 'err.goalTooLow') c = checkRules({ ...m, steps: fitSteps(m.steps), life: Math.max(1, m.life), goal: null });
    if (!c || c.error) continue;
    seen.add(m.id);
    out.push({ id: m.id, name, ...c.rules, own: true });
    if (out.length >= MAX_OWN) break;
  }
  return out;
}

// Fills in and checks goal, steps, parts and ownModes of settings (older states have none, a hand-edited file may
// have wrong ones).
function normalizeRules(settings) {
  settings.ownModes = cleanOwn(settings.ownModes);
  const check = (life, goal) => checkRules({ life, goal, steps: fitSteps(settings.steps), cmdLethal: settings.cmdLethal, parts: settings.parts, opts: settings.opts });
  let c = check(40, settings.goal);
  if (c.key === 'err.goalTooLow') {
    // As in cleanOwn: the goal is checked against the life the game really starts with (a points game at 0 keeps
    // its goal); a goal that is not above it is dropped alone, every other rule stays.
    const life = Number.isInteger(settings.startingLife) && settings.startingLife >= 0 && settings.startingLife <= VL.LIFE_MAX ? settings.startingLife : 40;
    c = check(life, life < settings.goal ? settings.goal : null);
  }
  const r = c.rules || checkRules({ life: 40 }).rules;
  settings.goal = r.goal;
  settings.steps = r.steps;
  settings.cmdLethal = r.cmdLethal;
  settings.parts = r.parts;
  settings.opts = r.opts;
  if (settings.startingLife < 1 && !settings.goal) settings.startingLife = 40;
}

// What is on in the settings, in the shape of a mode.
function rulesOf(settings) {
  return {
    life: settings.startingLife, shared: !!settings.sharedLife, goal: settings.goal ?? null,
    steps: settings.steps, cmdLethal: settings.cmdLethal, parts: { ...settings.parts }, opts: { ...settings.opts },
  };
}

// Match length and match time are rules of a mode only when the mode sets them (a value other than the default).
// Otherwise a Best of 3 would turn every mode into a custom one.
const MATCH_OPTS = ['bestOf', 'matchTime'];

// Whether the settings still are what mode f says.
function sameRules(settings, f) {
  const have = rulesOf(settings);
  const want = { life: f.life, shared: !!f.shared, goal: f.goal ?? null, steps: f.steps, cmdLethal: f.cmdLethal, parts: f.parts, opts: { ...f.opts } };
  for (const k of MATCH_OPTS) {
    if (f.opts && f.opts[k] !== DEFAULT_OPTS[k]) continue; // the mode names it: compare it
    delete have.opts[k];
    delete want.opts[k];
  }
  return JSON.stringify(have) === JSON.stringify(want);
}

// Choosing a mode copies all its rules (not for 'custom').
function applyFormat(settings, f) {
  settings.format = f.id;
  if (f.life == null) return;
  Object.assign(settings, {
    startingLife: f.life, sharedLife: !!f.shared, goal: f.goal ?? null, steps: [...f.steps], cmdLethal: f.cmdLethal,
    parts: { ...f.parts }, opts: { ...f.opts },
  });
}

// The bundled modes, the game master's own modes and 'custom' last.
function allFormats(own) {
  const bundled = host.formats.filter((f) => f.id !== 'custom');
  return [...bundled, ...(own || currentOwn()), ...host.formats.filter((f) => f.id === 'custom')];
}
function currentOwn() {
  const { store } = require('./state'); // required here: state.js requires this module
  return (store.state && store.state.settings.ownModes) || [];
}

// Looks in host.formats at call time (the host sets them after loading). own: the own modes, default those of the state.
const formatById = (id, own) => allFormats(own).find((f) => f.id === id);

module.exports = { MAX_OWN, buildFormats, formatById, allFormats, checkRules, normalizeRules, rulesOf, sameRules, applyFormat };
