// Texts of the card search sheet, in English and German.
// I18N (public/i18n.js) offers no way to add keys, so this file keeps its own table.
// In the browser the language is the one of I18N (when it is there); tFor() takes it directly.
'use strict';

(function () {
  const en = {
    'cards.title': 'Cards',
    'cards.searchLabel': 'Card or keyword',
    'cards.empty': 'Type a card name or a keyword.',
    'cards.none': 'Nothing found for “{text}”. Card names are in English.',
    'cards.noConnection': 'No connection to the server.',
    'cards.tryAgain': 'Try again',
    'cards.back': 'Back',
    'cards.close': 'Close',
    'cards.rulings': 'Rulings ({n})',
    'cards.illustratedBy': 'Illustrated by {artist}',
    'cards.noPicture': 'No picture without internet',
    'cards.searching': 'Searching …',
    'cards.englishText': 'English text',
    'cards.germanText': 'German text',
    'cards.noGuarantee': 'No guarantee',
    'cards.keywords': 'Keywords',
    'cards.showOnDashboard': 'Show on dashboard',
    'cards.hide': 'Hide',
    'cards.noDashboard': 'No dashboard connected.',
    'cards.onDashboard': '{name} is on the dashboard',
  };

  const de = {
    'cards.title': 'Karten',
    'cards.searchLabel': 'Karte oder Schlüsselwort',
    'cards.empty': 'Gib einen Kartennamen oder ein Schlüsselwort ein.',
    'cards.none': 'Nichts gefunden zu „{text}“. Kartennamen sind auf Englisch.',
    'cards.noConnection': 'Keine Verbindung zum Server.',
    'cards.tryAgain': 'Erneut versuchen',
    'cards.back': 'Zurück',
    'cards.close': 'Schließen',
    'cards.rulings': 'Rulings ({n})',
    'cards.illustratedBy': 'Illustration: {artist}',
    'cards.noPicture': 'Kein Bild ohne Internet',
    'cards.searching': 'Suche läuft …',
    'cards.englishText': 'Englischer Text',
    'cards.germanText': 'Deutscher Text',
    'cards.noGuarantee': 'Ohne Gewähr',
    'cards.keywords': 'Schlüsselwörter',
    'cards.showOnDashboard': 'Am Dashboard zeigen',
    'cards.hide': 'Ausblenden',
    'cards.noDashboard': 'Kein Dashboard verbunden.',
    'cards.onDashboard': '{name} ist auf dem Dashboard',
  };

  const tables = { en, de };

  // Fills {name} placeholders, like I18N.t does.
  function fill(text, params) {
    return text.replace(/\{(\w+)\}/g, (m, k) => (params && k in params ? String(params[k]) : m));
  }

  // Text in one language; a missing key falls back to English, then to the key itself.
  function tFor(lang, key, params) {
    const table = tables[lang] || en;
    return fill(table[key] ?? en[key] ?? key, params);
  }

  function currentLang() {
    const lang = typeof I18N !== 'undefined' && I18N ? I18N.lang : '';
    return tables[lang] ? lang : 'en';
  }

  function t(key, params) {
    return tFor(currentLang(), key, params);
  }

  const VLCardTexts = {
    en,
    de,
    t,
    tFor,
    currentLang,
    langs: Object.keys(tables),
  };

  if (typeof window !== 'undefined') window.VLCardTexts = VLCardTexts;
  if (typeof module !== 'undefined' && module.exports) module.exports = VLCardTexts;
})();
