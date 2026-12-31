// Console, tab Ruleset: the short text beside the title of a closed card, e.g. "Lethal 21, Tax 2". No DOM.
window.VLRuleSummary = (s, t) => {
  const partsOn = (keys) => keys.filter((k) => VL.partOn(s, k)).map((k) => t('part.' + k));
  const list = (items) => (items.length ? items.join(', ') : t('sum.off'));

  const life = [
    t('sum.start', { n: Number(s.settings.startingLife) }),
    ...(VL.goalOf(s) ? [t('sum.goal', { n: VL.goalOf(s) })] : []),
    t('sum.steps', { steps: VL.stepsOf(s.settings).join(' / ') }),
  ].join(', ');

  const turnTimer = s.settings.turnTimer;
  const flow = turnTimer === null || turnTimer === undefined
    ? t('sum.noTimer')
    : turnTimer === 0 ? t('sum.track') : t('sum.timer', { n: turnTimer / 60 });
  const flowMore = [];
  const matchTime = VL.optOf(s, 'matchTime');
  if (matchTime > 0) flowMore.push(t('sum.limit', { n: matchTime }));
  const bestOf = VL.optOf(s, 'bestOf');
  if (bestOf > 1) flowMore.push(t('opt.bestOf' + bestOf));
  const flowText = [flow, ...flowMore].join(', ');

  const commanderParts = [];
  if (VL.partOn(s, 'cmd')) commanderParts.push(t('sum.lethal', { n: VL.cmdMax(s) }));
  if (VL.partOn(s, 'tax')) commanderParts.push(t('sum.tax', { n: VL.optOf(s, 'taxStep') }));
  const commander = list(commanderParts);

  const titles = list(partsOn(['monarch', 'initiative', 'blessing']));

  const counterParts = [];
  if (VL.partOn(s, 'poison')) {
    counterParts.push(t('sum.poison', { n: VL.optOf(s, 'poisonOut'), team: VL.optOf(s, 'poisonTeam') }));
  }
  counterParts.push(...partsOn(['energy', 'experience', 'counters']));
  const counters = list(counterParts);

  const table = list(partsOn(['dayNight', 'storm', 'planechase']));

  const n = ['attack', 'drain', 'dice', 'concede'].filter((k) => VL.partOn(s, k)).length;
  const actions = n > 0 ? t('sum.on', { n }) : t('sum.off');

  return { life, flow: flowText, commander, titles, counters, table, actions };
};