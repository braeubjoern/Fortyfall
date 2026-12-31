// The game host as a browser script (host.js, see scripts/build.mjs): the shell starts it. The modes and
// the version are those of this build; the QR code is drawn as in server/http.js.
'use strict';

const QRCode = require('qrcode');
const { createHub } = require('./hub');
const { createHostApp } = require('./app');
const { sameSchema } = require('../../server/core/state');
const { buildFormats } = require('../../server/core/gamemodes');
const { makeCards } = require('./cards/index');
const { openStore } = require('./cards/store');
const { makeFetchImage } = require('./cards/images');

// The words the pages explain; the card part searches and shows them.
const words = [
  ...require('../../public/extras/keywords-1.js'),
  ...require('../../public/extras/keywords-2.js'),
  ...require('../../public/extras/keywords-3.js'),
  ...require('../../public/extras/keywords-4.js'),
];

// For createHostApp's optional cards: the shell passes this and the card part
// runs, but no download starts until the console asks for one. The worker
// file itself is built by a later package.
function cards({ io, broadcast }) {
  return makeCards({
    io,
    broadcast,
    makeWorker: () => new Worker('/cards-worker.js'),
    openStore,
    fetchImage: makeFetchImage(),
    words,
  });
}

const qrSvg = (url) => QRCode.toString(url, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' });
// __FF_MODES__, __FF_VERSION__ and __FF_SHOWN_VERSION__ are set by the build (esbuild define).
const modes = __FF_MODES__.map(([file, text]) => ({ file, read: () => text }));

// The start screen offers the formats before the host runs.
const formats = buildFormats(modes, () => {}); // the host warns about a bad file
window.FortyfallApp = { createHub, createHostApp, qrSvg, version: __FF_VERSION__, shownVersion: __FF_SHOWN_VERSION__, modes, formats, sameSchema, cards, makeCards, makeFetchImage };
