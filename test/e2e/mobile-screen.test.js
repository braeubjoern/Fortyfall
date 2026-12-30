// The phone app on the screen: sizes, camera and system bars, look, names of the controls.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { startServer, PIN } = require('../helpers');
const {
  app, skip, run, phone, frame, at, go, open, FAKE_LAN, IN_GAME, playGame, leave, lanGame, remote, stopped,
  visible,
} = require('./mobile-kit');

test('the app console hides the server-only parts; with the real server they all stay', { skip }, async () => {
  await run(async () => {
    const p = await phone('console');
    await open(p);
    await playGame(p, ['Anna']);
    await go(p, 'settings');
    const f = frame(p);
    await f.locator('#adminView').waitFor({ state: 'visible' });
    for (const n of ['game', 'players', 'seats', 'rules', 'system']) {
      // Players and Seats are under People, which opens first where their bar is closed (a phone).
      if (['players', 'seats'].includes(n) && !(await f.locator('#tab-' + n).isVisible())) await f.locator('#tab-people').click();
      await f.locator('#tab-' + n).click();
      assert.equal(await f.locator('.server-only:visible').count(), 0, n);
    }
    for (const sel of ['#setUpdate', '#setMdnsOn', '#setOwnUrl', '#pinChangeForm', '#pinEnvHint', '#logView', '#logoutBtn', '.ci-help']) {
      assert.equal(await f.locator(sel).first().isVisible(), false, `${sel} is hidden in the app`);
    }
    // The dashboard advice and the warning about a missing dashboard are left out in the app, also in the header.
    assert.equal(await f.locator('#dashStatus').isVisible(), false, 'the dashboard warning is hidden in the app');
    assert.equal((await f.locator('#headStatus').textContent()).includes('No dashboard connected'), false, 'the header has no dashboard warning');
    await p.close();
  });
  await run(async () => {
    const srv = await startServer();
    try {
      const p = await phone('server');
      await p.goto(srv.url + '/admin');
      await p.fill('#pinInput', PIN);
      await p.press('#pinInput', 'Enter');
      await p.waitForSelector('#adminView:not(.hidden)');
      // the PIN comes from the environment here, so the console shows its hint instead of the change form
      for (const sel of ['#setUpdate', '#setMdnsOn', '#pinEnvHint', '#logView', '#logoutBtn', '.ci-help']) {
        await p.click(sel === '.ci-help' ? '#tab-game' : '#tab-system');
        assert.equal(await p.locator(sel).first().isVisible(), true, `${sel} is shown by the server`);
      }
      assert.equal(await p.evaluate(() => document.body.classList.contains('in-app')), false, 'the server console is not in-app');
      assert.equal(await p.locator('#dashStatus').isVisible(), true, 'the server shows the dashboard status');
      assert.equal((await p.locator('#headStatus').textContent()).includes('No dashboard connected'), true, 'the server header warns about a dashboard');
    } finally {
      await srv.stop();
    }
  });
});

test('the page has the whole screen, and nothing scrolls sideways', { skip }, async () => {
  const sizes = [[320, 568], [667, 375]];
  await run(async () => {
    for (const [width, height] of sizes) {
      const p = await phone(`size ${width}x${height}`, { viewport: { width, height } });
      await open(p);
      const overflow = await p.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
      assert.equal(overflow, false, `start screen at ${width}x${height}`);
      await playGame(p, ['Anna']);
      const whole = async () => {
        const f = await p.locator('iframe.page-view:not([inert])').boundingBox();
        assert.deepEqual([f.x, f.y, f.width, f.height], [0, 0, width, height], `the page fills the screen at ${width}x${height}`);
        await p.waitForFunction((w) => document.querySelector('iframe.page-view:not([inert])').contentWindow.innerWidth === w, width); // no border inside
      };
      await whole();
      const scrolls = await frame(p).locator('body').evaluate((b) => b.ownerDocument.documentElement.scrollWidth > b.ownerDocument.documentElement.clientWidth);
      assert.equal(scrolls, false, `the table has no horizontal scrolling at ${width}x${height}`);
      await go(p, 'settings');
      await whole();
      await p.close();
    }
  });
});

test('the look chosen in the console applies to the shell and the page, also after a restart of the app', { skip }, async () => {
  await run(async () => {
    const p = await phone('theme', { native: FAKE_LAN });
    const looks = () => p.evaluate(() => [document, document.querySelector('iframe.page-view:not([inert])')?.contentDocument].filter(Boolean).map((d) => d.documentElement.dataset.theme));
    const both = () => p.waitForFunction(() => [document, document.querySelector('iframe.page-view:not([inert])').contentDocument].every((d) => d?.documentElement?.dataset.theme === 'collective'));
    await lanGame(p);
    assert.deepEqual(await looks(), ['woodcut', 'woodcut']);
    await frame(p).locator('#tab-system').click();
    await frame(p).locator('#setTheme').selectOption('collective');
    await both();
    await go(p, 'players');
    await frame(p).locator('#nameInput').fill('Anna');
    await frame(p).locator('#joinBtn').click();
    await both();
    await p.waitForFunction(() => /collective/.test(localStorage.getItem('ff-session') || ''));
    await p.reload();
    await p.locator('#continue').waitFor({ state: 'visible' });
    assert.deepEqual(await looks(), ['collective'], 'the start screen');
    await p.click('#continue');
    await p.locator('iframe.page-view:not([inert])').waitFor();
    await both();
  });
});

test('sideways the panels go up to both sides, their content stays clear of the camera and the corners', { skip }, async () => {
  await run(async () => {
    const cut = { left: 0, right: 0, bottom: 0, corner: 0, sideL: 59, sideR: 20 };
    const p = await phone('side cut', { viewport: { width: 844, height: 390 }, native: FAKE_LAN + `
      window.FortyfallNative.onCutout = (fn) => { window.__cut = fn; fn(${JSON.stringify(cut)}); };` });
    await open(p);
    await p.click('#quickGo');
    await frame(p).locator('#table .g-life').nth(3).waitFor({ state: 'visible' });
    const r = await frame(p).locator('#table').evaluate((t) => {
      const all = (sel) => [...t.querySelectorAll(sel)].filter((e) => e.getClientRects().length).map((e) => e.getBoundingClientRect());
      const span = (l) => [Math.min(...l.map((x) => x.left)), innerWidth - Math.max(...l.map((x) => x.right))];
      return { seats: span(all('.seat')), content: span(all('.seat button, .seat .g-life')) };
    });
    assert.deepEqual(r.seats, [0, 0]);
    assert.ok(r.content[0] >= 59 && r.content[1] >= 20, JSON.stringify(r.content));
  });
});

test('keep the screen on: one setting on the start screen and under System, not on the player page', { skip }, async () => {
  await run(async () => {
    const p = await phone('awake', { native: FAKE_LAN });
    await open(p);
    await p.click('#prefTabSystem');
    const was = await p.isChecked('#prefAwake');
    await p.locator('#prefAwake').setChecked(!was);
    await open(p);
    await p.click('#prefTabSystem');
    assert.equal(await p.isChecked('#prefAwake'), !was, 'kept after a restart');
    await p.click('#tabPlay');
    await p.click('#quickGo');
    await frame(p).locator('#table .g-life').first().waitFor({ state: 'visible' });
    // The system keeps the screen on, no video plays.
    const last = () => p.evaluate(() => window.FortyfallNative.lan.calls.filter((c) => c[0] === 'keepAwake').pop()?.[1] || false);
    assert.equal(await last(), !was);
    await frame(p).locator('#table .g-life').first().click();
    assert.equal(await frame(p).locator('video').count(), 0);
    await go(p, 'settings');
    await frame(p).locator('#tab-system').click();
    assert.equal(await frame(p).locator('#setAwake').isChecked(), !was);
    await frame(p).locator('#setAwake').setChecked(was);
    assert.equal(await last(), was);
    await leave(p);
    assert.equal(await last(), false, 'not on the start screen');
    await open(p);
    await p.click('#prefTabSystem');
    assert.equal(await p.isChecked('#prefAwake'), was);
  });
});

test('the status bar is away while a game is shown; the switch in the settings keeps it, a phone without it has no switch', { skip }, async () => {
  await run(async () => {
    const BAR = `window.__bar = []; window.FortyfallNative.statusBar = async ({ hidden }) => { window.__bar.push(hidden); };`;
    const p = await phone('bar', { native: FAKE_LAN + BAR });
    const last = () => p.evaluate(() => window.__bar.at(-1));
    await open(p);
    assert.equal(await last(), false);
    await playGame(p, ['Anna']);
    assert.equal(await last(), true);
    await leave(p);
    assert.equal(await last(), false, 'the start screen has it again');
    await p.click('#prefTabSystem');
    assert.equal(await p.isChecked('#prefBar'), true, 'on by default');
    await p.locator('#prefBar').uncheck();
    await open(p);
    await p.click('#continue');
    await frame(p).locator(IN_GAME).first().waitFor({ state: 'visible' });
    assert.equal(await last(), false, 'kept after a restart');
    const web = await phone('no bar', { native: FAKE_LAN });
    await open(web);
    await web.click('#prefTabSystem');
    assert.equal(await web.locator('#prefBarRow').isVisible(), false);
  });
});

test('the table goes up to the top edge and around the camera, upright and turned; the other pages start below it', { skip }, async () => {
  await run(async () => {
    const CAMERAS = {
      side: { size: [360, 780], cut: { left: 14, right: 44, bottom: 40, corner: 30 } },
      island: { size: [393, 852], cut: { left: 133.5, right: 259.5, bottom: 48, corner: 55 } },
    };
    const problems = (f) => f.locator('#table').evaluate((table) => {
      const out = [];
      const cut = window.VLThemes.cut;
      const hit = (a, b) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;
      const camera = { left: cut.left, right: cut.right, top: 0, bottom: cut.bottom };
      const seats = [...table.querySelectorAll('.seat')];
      if (seats[0].getBoundingClientRect().top !== 0) out.push('the first panel does not start at the edge');
      seats.forEach((s, i) => {
        const body = s.querySelector('.seat-body');
        if (body.scrollHeight > body.clientHeight + 1) out.push(`panel ${i + 1} does not fit`);
        const boxes = [...s.querySelectorAll('button, .s-name, .g-av, .g-life')].filter((e) => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden').map((e) => {
          let r = e.getBoundingClientRect();
          if (e.matches('.g-life')) { const g = document.createRange(); g.selectNodeContents(e); r = g.getBoundingClientRect(); }
          const y = e.matches('.g-life') ? r.height * 0.2 : 0;
          return { name: e.className, el: e, left: r.left, right: r.right, top: r.top + y, bottom: r.bottom - y };
        });
        for (const b of boxes) {
          if (hit(b, camera)) out.push(`panel ${i + 1}: the camera is over ${b.name}`);
          if (b.el.matches('.s-name') && b.right - b.left < 40) out.push(`panel ${i + 1}: ${Math.round(b.right - b.left)} px for the name`);
          for (const c of boxes) if (b !== c && b.el.matches('button') && !b.el.contains(c.el) && hit(b, c)) out.push(`panel ${i + 1}: ${b.name} covers ${c.name}`);
          if (!b.el.matches('button') || b.top > cut.corner) continue;
          // The corners of the screen: the middle of a button's outer end is on the glass.
          const x = Math.min(b.left, innerWidth - b.right) + 6, y = b.top + 6, r = cut.corner;
          if (x < r && y < r && Math.hypot(r - x, r - y) > r + 4) out.push(`panel ${i + 1}: ${b.name} is in the round corner`);
        }
      });
      return out;
    });
    const bad = [];
    for (const [name, { size: [width, height], cut }] of Object.entries(CAMERAS)) {
      const p = await phone('cut ' + name, { viewport: { width, height }, native: FAKE_LAN + `
        window.FortyfallNative.statusBar = async (o) => { window.__bar = o; };
        window.FortyfallNative.onCutout = (fn) => { window.__cut = fn; fn(${JSON.stringify(cut)}); };` });
      await open(p);
      for (const n of [2, 4]) {
        await p.click(`#quickCount .btn:text-is("${n}")`);
        await p.click('#quickGo');
        if (n > 2) await p.click('#dlgYes');
        await frame(p).locator('#table .g-life').nth(n - 1).waitFor({ state: 'visible' });
        for (const how of ['upright', 'turned']) {
          bad.push(...(await problems(frame(p))).map((x) => `${name}, ${n} players, ${how}: ${x}`));
          if (process.env.SHOTS) {
            await p.evaluate((c) => { const d = document.body.appendChild(document.createElement('i')); d.id = 'cam'; d.style.cssText = `position:fixed;z-index:9;top:${c.bottom > 45 ? 11 : 4}px;left:${c.left}px;width:${c.right - c.left}px;height:${c.bottom - (c.bottom > 45 ? 11 : 4)}px;border-radius:30px;background:#f0f`; }, cut);
            await p.screenshot({ path: `${process.env.SHOTS}/cut-${name}-${n}-${how}.png` });
            await p.evaluate(() => document.getElementById('cam').remove());
          }
          for (const f of await frame(p).locator('#table .seat-flip').all()) await f.click();
        }
        if (n === 4) {
          assert.deepEqual(await p.evaluate(() => window.__bar), { hidden: true, under: true });
          // The home indicator: the panels go down to the edge of the screen, their buttons stay above it.
          const low = await frame(p).locator('body').evaluate(() => {
            document.documentElement.style.setProperty('--inset-bottom', '34px');
            const y = (sel) => [...document.querySelectorAll(sel)].filter((e) => e.getClientRects().length).map((e) => e.getBoundingClientRect().bottom);
            const out = { edge: innerHeight - Math.max(...y('#table .seat')), button: innerHeight - Math.max(...y('#table .seat button')) };
            // What lies over a panel fills it, turned or not.
            out.over = [...document.querySelectorAll('#table .seat')].flatMap((seat) => [false, true].map((rot) => {
              const ov = seat.querySelector('.seat-ov'), was = [ov.className, seat.className];
              ov.classList.remove('hidden'); seat.classList.toggle('rot', rot);
              const a = seat.getBoundingClientRect(), b = ov.getBoundingClientRect();
              [ov.className, seat.className] = was;
              return Math.max(...['top', 'right', 'bottom', 'left'].map((k) => Math.abs(a[k] - b[k])));
            }));
            document.documentElement.style.removeProperty('--inset-bottom');
            return out;
          });
          assert.ok(Math.abs(low.edge) < 1 && low.button >= 26, `${name}: the lower edge ${JSON.stringify(low)}`);
          assert.ok(Math.max(...low.over) < 1, `${name}: the layers over the panels ${low.over}`);
          assert.equal(await p.locator('.game').evaluate((g) => innerHeight - g.querySelector('.stage').getBoundingClientRect().bottom), 0);
          await go(p, 'settings');
          const status = frame(p).locator('.con-status .con-text');
          await status.waitFor({ state: 'visible' });
          assert.ok((await status.boundingBox()).y >= cut.bottom, `${name}: the status line is below the camera`);
          await go(p, 'table');
          // Sideways the camera is at a side: the native part tells that nothing is in the way.
          await p.evaluate(() => window.__cut(null));
          assert.equal(await frame(p).locator('#table .seat[data-cut]').count(), 0);
          await p.evaluate((c) => window.__cut(c), cut);
        }
        await leave(p);
      }
      assert.equal(await p.evaluate(() => document.documentElement.hasAttribute('data-cut')), false, 'the start screen has the status bar');
    }
    assert.deepEqual(bad, []);
  });
});

test('Android: the background runs out into the system\'s bars, in the shell and in its pages; elsewhere it does not', { skip }, async () => {
  await run(async () => {
    const fades = (where) => where.evaluate((b) => getComputedStyle(b).backgroundImage.includes('linear-gradient(rgb(13, 16, 25)'));
    for (const [platform, want] of [['android', true], ['ios', false]]) {
      const p = await phone(platform, { native: FAKE_LAN + `window.FortyfallNative.platform = '${platform}';` });
      await open(p);
      assert.equal(await fades(p.locator('body')), want, `${platform}: the start screen`);
      await p.click('#device');
      await frame(p).locator('#nameInput').waitFor({ state: 'visible' });
      assert.equal(await fades(frame(p).locator('body')), want, `${platform}: a page`);
    }
  });
});

test('the names of the controls: every visible button of the shell has a name, the dialog is labelled', { skip }, async () => {
  await run(async () => {
    const p = await phone('names', { native: FAKE_LAN });
    await lanGame(p);
    await stopped(p, 'error');
    await p.locator('#notice').waitFor({ state: 'visible' });
    const unnamed = () => p.evaluate(() => [...document.querySelectorAll('button')]
      .filter((b) => b.offsetParent !== null && !(b.getAttribute('aria-label') || b.textContent).trim()).map((b) => b.id || b.outerHTML));
    assert.deepEqual(await unnamed(), []);
    await p.click('#noticeLeave');
    await p.locator('#dlgYes').waitFor({ state: 'visible' });
    assert.deepEqual(await p.locator('#dialog').evaluate((d) => [d.getAttribute('role'), d.getAttribute('aria-labelledby')]), ['alertdialog', 'dlgText']);
    await p.locator('#dlgNo').click();
    assert.deepEqual(await unnamed(), []);
    assert.equal(await p.evaluate(() => document.activeElement.id), 'noticeLeave', 'the focus is back in the notice');
  });
});

test('prefers-reduced-motion stops the transitions of the shell\'s lines', { skip }, async () => {
  await run(async () => {
    const p = await phone('motion', { native: FAKE_LAN, draw: true }); // draw: true has the animations too
    await lanGame(p);
    const duration = () => p.evaluate(() => getComputedStyle(document.querySelector('#status')).transitionDuration);
    assert.notEqual(await duration(), '0s', 'a transition is used by default');
    await p.emulateMedia({ reducedMotion: 'reduce' });
    assert.equal(await duration(), '0s');
  });
});

test('split screen at 320 px: the lines and the notice fit, and nothing scrolls sideways', { skip }, async () => {
  await run(async () => {
    for (const [width, height] of [[320, 568], [667, 375]]) {
      const p = await phone(`fit ${width}`, { viewport: { width, height }, native: FAKE_LAN });
      await lanGame(p);
      await remote(p, 'x1');
      await p.evaluate(() => { window.FortyfallNative.lan.network = true; });
      await visible(p, false);
      await stopped(p, 'system');
      await visible(p, true);
      await p.locator('#notice').waitFor({ state: 'visible' });
      const box = await p.evaluate(() => {
        const r = (sel) => document.querySelector(sel).getBoundingClientRect();
        const n = r('#notice');
        return { overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth, left: n.left, right: n.right, bottom: n.bottom, h: innerHeight, w: innerWidth };
      });
      assert.equal(box.overflow, false, `no sideways scrolling at ${width}x${height}`);
      assert.ok(box.left >= 0 && box.right <= box.w && box.bottom <= box.h, `the notice is on the screen at ${width}x${height}`);
      await p.close();
    }
  });
});
