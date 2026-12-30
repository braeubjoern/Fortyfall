// In-page confirmation dialog in the Fortyfall look. Replaces window.confirm(),
// which embedded web views (e.g. the desktop app) may not show at all.
//   vlConfirm('Wirklich entfernen?', { ok: 'Entfernen' }).then((yes) => …)
//   vlConfirm('Nur zur Info', { alert: true, danger: false })   one button
// opts: ok, cancel (texts), danger (default true: red button, and the focus is on Cancel), alert.
// Resolves to true or false. Escape, the back button and a click beside the box answer "no".
//   vlMenu({ items: [{ id, label, icon }], current, cancel }): the app's menu as a sheet at the bottom edge, resolves to the id or null.
(function () {
  let count = 0;

  function vlConfirm(message, opts) {
    opts = opts || {};
    return new Promise((resolve) => {
      const danger = opts.danger !== false;
      const prevFocus = document.activeElement;
      const dlg = document.createElement('dialog');
      dlg.className = 'vl-dialog';
      dlg.setAttribute('role', 'alertdialog');
      dlg.innerHTML =
        '<div class="vl-dialog-box">' +
        '<p class="vl-dialog-text"></p>' +
        '<div class="vl-dialog-actions">' +
        '<button type="button" class="btn" data-answer="no"></button>' +
        '<button type="button" class="btn" data-answer="yes"></button>' +
        '</div></div>';
      const text = dlg.querySelector('.vl-dialog-text');
      const no = dlg.querySelector('[data-answer="no"]');
      const yes = dlg.querySelector('[data-answer="yes"]');
      text.id = `vlDialogText${++count}`;
      dlg.setAttribute('aria-labelledby', text.id);
      text.textContent = message;
      text.style.whiteSpace = 'pre-line';
      if (opts.alert) no.remove(); // information only: one button
      const tr = (key, fallback) => (window.I18N ? I18N.t(key) : fallback);
      no.textContent = opts.cancel || tr('dlg.cancel', 'Cancel');
      yes.textContent = opts.ok || tr('dlg.ok', 'OK');
      yes.classList.add(danger ? 'danger' : 'primary');

      // The page's own Escape handlers (sheets below the question) must not see this key.
      const onKey = (e) => {
        if (e.key !== 'Escape') return;
        e.preventDefault();
        e.stopPropagation();
        dlg.close();
      };
      no.onclick = () => dlg.close();
      yes.onclick = () => dlg.close('yes');
      // The dialog fills the page, so a click beside the box hits the dialog itself. A press that began in the box does not count.
      VL.onBackdrop(dlg, () => dlg.close());
      // Every way out ends here, also the system's own (back button).
      dlg.addEventListener('close', () => {
        document.removeEventListener('keydown', onKey, true);
        dlg.remove();
        if (prevFocus && prevFocus.focus) prevFocus.focus();
        resolve(dlg.returnValue === 'yes');
      });
      document.addEventListener('keydown', onKey, true);
      document.body.appendChild(dlg);
      dlg.showModal();
      (danger && !opts.alert ? no : yes).focus();
    });
  }
  window.vlConfirm = vlConfirm;

  function vlMenu({ items, current, cancel }) {
    if (document.getElementById('menu')) return Promise.resolve(null);
    return new Promise((resolve) => {
      const done = (id) => { if (dlg.open) dlg.close(); dlg.remove(); resolve(id); };
      const dlg = document.createElement('dialog');
      dlg.id = 'menu';
      dlg.className = 'sheet';
      dlg.setAttribute('aria-label', I18N.t('app.menu'));
      const list = document.createElement('div');
      list.setAttribute('role', 'menu');
      list.setAttribute('aria-label', I18N.t('app.menu'));
      dlg.append(list);
      document.body.append(dlg);
      // Cancel is an entry like the others.
      list.replaceChildren(...[...items, { id: '', label: cancel, icon: 'chevron' }].map(({ id, label, icon }) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'sheet-item';
        b.setAttribute('role', 'menuitem');
        b.dataset.id = id;
        b.innerHTML = window.VL.icon(icon) + (id && id === current ? '<span aria-hidden="true">✓</span>' : '');
        b.append(label);
        if (id && id === current) b.setAttribute('aria-current', 'page');
        b.onclick = () => done(id || null);
        return b;
      }));
      const buttons = [...list.children];
      dlg.onkeydown = (e) => {
        const at = buttons.indexOf(document.activeElement);
        const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: buttons.length - 1 }[e.key];
        if (to === undefined) return;
        e.preventDefault();
        buttons[(to + buttons.length) % buttons.length].focus();
      };
      // Outside the sheet a click hits the dialog itself, but so does one on its own edge.
      dlg.onclick = (e) => {
        const r = dlg.getBoundingClientRect();
        if (e.target === dlg && (e.clientY < r.top || e.clientX < r.left || e.clientX > r.right)) done(null);
      };
      // Escape and the back button.
      dlg.onclose = () => done(null);
      dlg.showModal();
      (list.querySelector('[aria-current]') || buttons[0]).focus();
    });
  }
  window.vlMenu = vlMenu;
})();
