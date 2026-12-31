// Console, tabs Rules and System. The forms are in index.html. Every field sends its value when it changes and shows
// the server's one (VLSet). The selects whose options change are drawn by VLMorph on the span around them.
window.VLConsoleTabs = window.VLConsoleTabs || {};
{
  const option = (value, on, label) => `<option value="${value}" ${on ? 'selected' : ''}>${label}</option>`;
  const select = (id, options) => `<select id="${id}">${options.join('')}</select>`;
  // events: { id of the field: (field) => settings to send }
  const onChange = (panel, events, send) => panel.addEventListener('change', (e) => {
    const make = events[e.target.id];
    if (make) send('admin:settings', make(e.target));
  });

  window.VLConsoleTabs.rules = (ctx) => {
    const { $, t, send } = ctx;
    const num = (id) => ($(id).value.trim() === '' ? null : Number($(id).value));
    const steps = () => ({ steps: [num('setStep1'), num('setStep2')] });
    onChange($('tabRules'), {
      setFormat: (el) => ({ format: el.value }),
      setLife: (el) => ({ startingLife: el.value }),
      setTimer: (el) => ({ turnTimer: el.value === '' ? null : Number(el.value) }),
      setStartMode: (el) => ({ startMode: el.value }),
      setCombatPause: (el) => ({ combatPause: el.checked }),
      setNextGame: (el) => ({ nextGame: el.checked }),
      setCmdLethal: (el) => ({ cmdLethal: Number(el.value) }),
      setCmdLife: (el) => ({ cmdAffectsLife: el.checked }),
      setDirectAttack: (el) => ({ parts: { attack: el.checked } }),
      setPlanechase: (el) => ({ parts: { planechase: el.checked } }),
      setGoal: (el) => ({ goal: el.value.trim() === '' ? '' : Number(el.value) }),
      setStep1: steps,
      setStep2: steps,
      setShared: (el) => ({ sharedLife: el.checked }),
      setCardShowSec: (el) => ({ cardShowSec: Number(el.value) }),
      setCardCommonWords: (el) => ({ cardCommonWords: el.checked }),
    }, send);
    // On a screen with room the fold "flow" is open too.
    if (window.matchMedia('(min-width: 700px) and (min-height: 500px)').matches) $('tabRules').querySelector('[data-sum=flow]').open = true;

    // The further rules (VL.OPTIONS): the field says which one it is.
    $('tabRules').addEventListener('change', (e) => {
      const key = e.target.dataset.opt;
      if (key) send('admin:settings', { opts: { [key]: e.target.type === 'checkbox' ? e.target.checked : Number(e.target.value) } });
    });
    // One switch per part of the game (the attack switch has its own id).
    $('partList').addEventListener('change', (e) => {
      if (e.target.dataset.part) send('admin:settings', { parts: { [e.target.dataset.part]: e.target.checked } });
    });
    // The own mode that is chosen. Changing a rule by hand makes the format custom: the mode stays the one to change.
    let lastOwn = null;
    let lastMode = null; // the format before "custom", this page only
    const ownNow = () => {
      const st = ctx.state;
      if (!st) return null;
      const cur = st.settings.format;
      if (cur !== 'custom') lastOwn = cur;
      return st.formats.find((f) => f.own && f.id === lastOwn) || null;
    };
    const modeName = () => $('modeName').value.trim();
    const showForm = (on) => { $('modeForm').classList.toggle('hidden', !on); $('modeToName').setAttribute('aria-expanded', String(on)); };
    $('modeToName').onclick = () => {
      const on = $('modeForm').classList.contains('hidden');
      showForm(on);
      if (on) { $('modeName').scrollIntoView({ block: 'center' }); $('modeName').focus(); }
    };
    $('tabRules').addEventListener('change', () => { $('modeSaved').textContent = ''; }); // the line "saved" is over with the next change
    $('modeSave').onclick = async () => {
      const name = modeName();
      if (!name) { $('modeName').focus(); return; }
      const r = await send('admin:modeSave', { name });
      if (r && r.ok) {
        $('modeName').value = '';
        $('modeSaved').textContent = t('set.modeSaved', { name });
        showForm(false);
      }
    };
    $('modeUpdate').onclick = () => { const m = ownNow(); if (m) send('admin:modeUpdate', { id: m.id }); };
    $('modeDelete').onclick = () => {
      const m = ownNow();
      if (m) send('admin:modeDelete', { id: m.id }, { text: t('set.modeDeleteQ', { name: m.name }), ok: t('set.modeDelete') });
    };

    // Digit wheels (digits.js). The two life buttons share one wheel group with a preview of their buttons.
    if (window.VLDigits && VLDigits.attach) {
      const labelOf = (id) => $('tabRules').querySelector(`label[for="${id}"]`).dataset.i18n;
      const stepPreview = (values) => {
        const raw = Array.isArray(values) ? values : [$('setStep1').value, $('setStep2').value];
        const steps = VL.stepsOf({ steps: raw.map((v) => (v === '' || v == null ? null : Number(v))) });
        const life = Number($('setLife').value) || 0;
        return [...steps].reverse().map((n) => `<span class="dig-minus">−${n}</span>`).join('')
          + `<span class="dig-life">${life}</span>` + steps.map((n) => `<span class="dig-plus">+${n}</span>`).join('');
      };
      VLDigits.attach([
        { input: $('setStep1'), label: () => t('set.step1'), digits: 2 },
        { input: $('setStep2'), label: () => t('set.step2'), digits: 2 },
      ], { title: () => t('dig.steps'), help: () => t('dig.stepsHelp'), preview: stepPreview });
      VLDigits.attach([{ input: $('setLife'), label: () => t(labelOf('setLife')), digits: 4 }],
        { title: () => t(labelOf('setLife')), help: () => t('dig.help') });
      VLDigits.attach([{ input: $('setGoal'), label: () => t(labelOf('setGoal')), digits: 4, empty: true, zero: () => t('set.goalPh') }],
        { title: () => t(labelOf('setGoal')), help: () => t('dig.goalHelp') });
      // Every other number field: one digit per digit of its max.
      const grouped = new Set(['setLife', 'setGoal', 'setStep1', 'setStep2']);
      for (const el of $('tabRules').querySelectorAll('input[type=number]')) {
        if (grouped.has(el.id)) continue;
        const label = () => t(labelOf(el.id));
        VLDigits.attach([{ input: el, label, digits: String(el.max).length }], { title: label, help: () => t('dig.help') });
      }
    }

    // Of this device, so it does not go to the server.
  $('setAwake').checked = VLKeepAwake.saved();
  $('setAwake').onchange = (e) => VLKeepAwake.save(e.target.checked);
  // Dashboard for other devices: the phone app's switch (shown in render below while it hosts for others).
  document.querySelectorAll('.set-dash').forEach((el) => { el.onchange = (e) => { const d = VL.shell() && VL.shell().dashboard; if (d) d.set(e.target.checked); }; });

  return {
      render(s) {
        const set = s.settings;
        const locked = VL.modeLocked(s);
        VLMorph($('formatBox'), VL.formatSelectHtml(s, 'setFormat').replace('<select ', locked ? '<select disabled aria-describedby="modeHint" ' : '<select '));
        VL.setInfo($('formatInfo'), VL.modeInfoKey(s.formats.find((f) => f.id === s.settings.format)));
        VLSet($('setGoal'), 'disabled', locked);
        $('modeHint').classList.toggle('hidden', !locked);
        VLSet($('setLife'), 'value', set.startingLife);
        VLSet($('setTimer'), 'value', set.turnTimer === null || set.turnTimer === undefined ? '' : String(set.turnTimer));
        VLSet($('setStartMode'), 'value', set.startMode);
        VLSet($('setCombatPause'), 'checked', set.combatPause !== false);
        VLSet($('setNextGame'), 'checked', set.nextGame !== false);
        VLSet($('setCombatPause'), 'disabled', !(set.turnTimer > 0)); // nothing to pause
        VLSet($('setCmdLife'), 'checked', !!set.cmdAffectsLife);
        VLSet($('setCmdLethal'), 'value', VL.cmdMax(s));
        for (const id of ['setCmdLife', 'setCmdLethal']) VLSet($(id), 'disabled', !VL.partOn(s, 'cmd'));
        VLSet($('setDirectAttack'), 'checked', VL.partOn(s, 'attack'));
        VLSet($('setDirectAttack'), 'disabled', !!s.attackLocked);
        $('attackHint').classList.toggle('hidden', !s.attackLocked);
        VLSet($('setGoal'), 'value', set.goal || '');
        const st = Array.isArray(set.steps) ? set.steps : VL.DEFAULT_STEPS;
        VLSet($('setStep1'), 'value', st[0] || 0);
        VLSet($('setStep2'), 'value', st[1] || 0);
        for (const el of $('partList').querySelectorAll('[data-part]')) VLSet(el, 'checked', VL.partOn(s, el.dataset.part));
        for (const el of $('tabRules').querySelectorAll('[data-opt]')) VLSet(el, el.type === 'checkbox' ? 'checked' : 'value', el.type === 'checkbox' ? VL.optOf(s, el.dataset.opt) : String(VL.optOf(s, el.dataset.opt)));
        for (const id of ['optPoisonOut', 'optPoisonTeam']) VLSet($(id), 'disabled', !VL.partOn(s, 'poison'));
        VLSet($('optTaxStep'), 'disabled', !VL.partOn(s, 'tax'));
        // The Magic fold: only where this server can have cards, and not in other games. Its settings are
        // no rules of a mode, so they never make the mode custom and get no summary.
        const cardMode = (s.formats || []).find((f) => f.id === set.format);
        const cardsFeature = s.features ? s.features.cards : undefined;
        const magicOn = cardsFeature !== undefined && !(cardMode && cardMode.game === 'other');
        $('magicFold').classList.toggle('hidden', !magicOn);
        // Planechase (in Whole table): shown like the Magic fold, but the switch works only with loaded cards.
        VLSet($('setPlanechase'), 'checked', VL.partOn(s, 'planechase'));
        VLSet($('setPlanechase'), 'disabled', cardsFeature !== true);
        $('planechaseSwitch').classList.toggle('hidden', !magicOn);
        $('planechaseHint').classList.toggle('hidden', !magicOn || cardsFeature === true);
        const showSec = Number(set.cardShowSec);
        VLSet($('setCardShowSec'), 'value', String([30, 60, 120, 300, 0].includes(showSec) ? showSec : 120));
        VLSet($('setCardCommonWords'), 'checked', !!set.cardCommonWords);
        const own = ownNow();
        if (set.format !== 'custom') lastMode = set.format;
        const from = set.format === 'custom' && lastMode ? (s.formats || []).find((f) => f.id === lastMode) : null;
        const changed = set.format === 'custom';
        $('modeBar').classList.toggle('hidden', !(changed || own));
        $('modeChanged').classList.toggle('hidden', !changed);
        VLSet($('modeChanged'), 'textContent', changed ? (from ? t('set.changedFrom', { mode: VL.formatName(from) }) : t('set.changed')) : '');
        $('modeUpdate').classList.toggle('hidden', !(own && changed));
        $('modeToName').classList.toggle('hidden', !changed);
        $('modeDelete').classList.toggle('hidden', !own);
        if (!changed) showForm(false);
        VLSet($('setShared'), 'checked', !!set.sharedLife);
        // Shared life needs teams: say who has none yet.
        const solo = set.sharedLife ? s.players.filter((p) => !p.team) : [];
        $('sharedHint').classList.toggle('hidden', !solo.length);
        VLSet($('sharedHint'), 'textContent', solo.length ? t('set.sharedHint', { names: solo.map((p) => p.name).join(', ') }) : '');
        const sums = VLRuleSummary(s, t);
        for (const el of $('tabRules').querySelectorAll('[data-sum]')) VLSet(el.querySelector('.rule-sum'), 'textContent', sums[el.dataset.sum] || '');
        if (window.VLDigits && VLDigits.sync) VLDigits.sync();
      },
    };
  };

  window.VLConsoleTabs.system = (ctx) => {
    const { $, t, socket, send, word } = ctx;
    let lastName = ''; // the last network name that was on

    // The switch of the network name sends the name in the field, '' = off.
    const nameNow = () => {
      $('setMdns').value = $('setMdns').value.trim() || ctx.state.localDefault || 'fortyfall';
      return { mdnsName: $('setMdns').value };
    };
    onChange($('tabSystem'), {
      setLanguage: (el) => ({ language: el.value }),
      setTheme: (el) => ({ theme: el.value }),
      setPlayerThemes: (el) => ({ playerThemes: el.checked }),
      setAnim: (el) => ({ animations: el.checked }),
      setLifeLayout: (el) => ({ lifeLayout: el.value }),
      setQuick: (el) => ({ quickplay: el.checked }),
      setUpdate: (el) => ({ updateCheck: el.checked }),
      setMdnsOn: (el) => (el.checked ? nameNow() : { mdnsName: '' }),
      setMdns: nameNow,
      setOwnUrl: (el) => ({ publicUrl: el.value.trim() }),
    }, send);
    $('resetAllBtn').onclick = () => send('admin:resetAll', {}, { text: t('reset.q'), ok: t('reset.btn') });

    // Change the PIN. The server logs out other consoles.
    $('pinChangeForm').onsubmit = (e) => {
      e.preventDefault();
      const msg = $('pinChangeMsg');
      const current = $('pinCurrent').value, pin = $('pinNew').value;
      msg.classList.add('error');
      if (pin.length < 4) { msg.textContent = t('setup.tooShort'); return; }
      if (pin !== $('pinNew2').value) { msg.textContent = t('setup.mismatch'); return; }
      socket.emit('admin:changePin', { current, pin }, (r) => {
        if (!r || !r.ok) { msg.textContent = I18N.err(r) || t('setup.failed'); return; }
        sessionStorage.setItem('vl-pin', pin);
        $('pinCurrent').value = $('pinNew').value = $('pinNew2').value = '';
        msg.classList.remove('error');
        msg.textContent = t('pinChange.done');
      });
    };

    // The end of the action log, newest lines at the bottom.
    function loadLog() {
      socket.emit('admin:log', {}, (r) => {
        if (!r || !r.ok) { $('logText').textContent = I18N.err(r); return; }
        $('logFile').textContent = r.file + (r.cut ? ` · ${t('log.cut')}` : '');
        $('logText').textContent = r.text || t('log.empty');
        $('logText').scrollTop = $('logText').scrollHeight;
      });
    }
    $('logRefresh').onclick = loadLog;
    $('logView').ontoggle = () => { if ($('logView').open) loadLog(); };

    const transfer = window.VLTransfer(ctx); // the fold of the transfer, console-transfer.js
    const cards = window.VLConsoleCards(ctx); // the Magic cards, console-cards.js

    return {
      // openTab(System, { focus: 'transfer' }) from the History tab: the fold opens and gets the focus.
      // openTab(System, { focus: 'cards' }) from the tab Game: the section of the cards gets the focus.
      focus(id) {
        if (id === 'cards') return cards.focus(id);
        if (id !== 'transfer') return false;
        $('transferBox').open = true;
        const summary = $('transferBox').querySelector('summary');
        summary.scrollIntoView({ block: 'center' });
        summary.focus();
        return true;
      },
      // Runs for every tab: the same switch is below the join code, too. Only while this phone hosts for others.
      renderDash() {
        const shell = VL.shell();
        const dashOk = !!(shell && shell.dashboard && shell.hosting && shell.hosting());
        document.querySelectorAll('.dash-set').forEach((el) => el.classList.toggle('hidden', !dashOk));
        if (dashOk) document.querySelectorAll('.set-dash').forEach((el) => VLSet(el, 'checked', !!shell.dashboard.on()));
      },
      render(s) {
        cards.render(s);
        transfer.render(s);
        const set = s.settings;
        VLMorph($('languageBox'), select('setLanguage', I18N.LANGS.map((l) => option(l.id, l.id === set.language, l.name))));
        VLMorph($('themeBox'), select('setTheme', VLThemes.ids.map((id) => option(id, id === set.theme, t('theme.' + id)))));
        VLSet($('setPlayerThemes'), 'checked', set.playerThemes !== false);
        VLSet($('setAnim'), 'checked', set.animations !== false);
        VLSet($('setLifeLayout'), 'value', set.lifeLayout === 'value' ? 'value' : 'sign');
        VLSet($('setQuick'), 'checked', !!set.quickplay);
        VLSet($('setUpdate'), 'checked', set.updateCheck !== false && !s.updateFromEnv);
        VLSet($('setUpdate'), 'disabled', !!s.updateFromEnv);

        // Local name in the network (fortyfall.local). Off: the last name that was accepted, never a refused one.
        const name = s.localName;
        if (name) lastName = name;
        VLSet($('setMdns'), 'value', name || lastName || s.localDefault || 'fortyfall');
        VLSet($('setMdnsOn'), 'checked', !!name);
        VLSet($('setMdnsOn'), 'disabled', !!s.localLocked);
        $('mdnsName').classList.toggle('hidden', !name);
        const port = location.port ? ':' + location.port : '';
        VLSet($('mdnsHint'), 'textContent', !name ? ''
          : s.localHost ? t('set.mdnsOn', { url: `http://${s.localHost}${port}` })
          : s.localError ? t('set.mdnsError', { error: s.localError }) : t('set.mdnsWait'));
        // Own address for QR codes, e.g. https://game.example.net; empty = the default from the environment.
        $('ownUrlSet').classList.toggle('hidden', !!s.tvServer);
        VLSet($('setOwnUrl'), 'value', set.publicUrl || '');
        VLSet($('setOwnUrl'), 'placeholder', s.ownAddressDefault || 'https://game.example.net');
        VLSet($('ownUrlHint'), 'textContent', s.ownAddress ? t('set.ownUrlOn', { url: s.ownAddress }) : '');

        $('pinBox').classList.toggle('hidden', !!s.pinFromEnv);
        $('pinEnvHint').classList.toggle('hidden', !s.pinFromEnv);
        VLSet($('logRefresh'), 'textContent', word('log.refresh'));
        VLSet($('conVersion'), 'textContent', s.version ? `v${s.shownVersion || s.version}` : '');
      },
    };
  };
}
