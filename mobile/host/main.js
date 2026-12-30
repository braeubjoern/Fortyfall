// The game host as a browser script (host.js, see scripts/build.mjs): the shell starts it. The modes and
// the version are those of this build; the QR code is drawn as in server/http.js.
'use strict';

const QRCode = require('qrcode');
const { createHub } = require('./hub');
const { createHostApp } = require('./app');
const { sameSchema } = require('../../server/core/state');
const { buildFormats } = require('../../server/core/gamemodes');

const qrSvg = (url) => QRCode.toString(url, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' });
// __FF_MODES__, __FF_VERSION__ and __FF_SHOWN_VERSION__ are set by the build (esbuild define).
const modes = __FF_MODES__.map(([file, text]) => ({ file, read: () => text }));

// The start screen offers the formats before the host runs.
const formats = buildFormats(modes, () => {}); // the host warns about a bad file
window.FortyfallApp = { createHub, createHostApp, qrSvg, version: __FF_VERSION__, shownVersion: __FF_SHOWN_VERSION__, modes, formats, sameSchema };
