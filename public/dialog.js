// In-page confirmation dialog in the Fortyfall look. Replaces window.confirm(),
// which embedded web views (e.g. the desktop app) may not show at all.
//   vlConfirm('Wirklich entfernen?', { ok: 'Entfernen' }).then((yes) => …)
//   vlConfirm('Nur zur Info', { alert: true, danger: false })   one button
// opts: ok, cancel (texts), danger (default true: red button, and the focus is on Cancel), alert.
// Resolves to true or false. Escape, the back button and a click beside the box answer "no".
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
      let pressed = null;
      dlg.addEventListener('pointerdown', (e) => { pressed = e.target; });
      dlg.addEventListener('click', (e) => { if (e.target === dlg && pressed === dlg) dlg.close(); });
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
})();
