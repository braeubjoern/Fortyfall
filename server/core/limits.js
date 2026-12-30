// The fixed limits: players, teams, names, colors, avatars, table shapes, and what a connection may send.
'use strict';

const AVATARS = require('../../public/avatars.js');

const MAX_PLAYERS = 8;
const MAX_TEAMS = 4;
const MAX_NAME = 28;
// The player colours. Their values belong to the theme (public/themes.js).
const COLORS = ['red', 'pink', 'purple', 'violet', 'indigo', 'blue', 'sky', 'cyan', 'teal', 'green', 'lightgreen', 'lime', 'yellow', 'orange', 'brown', 'grey'];
const COLOR_IDS = new Set(COLORS);
const AVATAR_IDS = new Set(AVATARS.ids);
const TABLE_SHAPES = ['round', 'rect', 'square'];

// What one connection may send, on the server and in the phone app: more events per second are dropped (a phone sends a
// few), a larger message closes the connection (the largest is a few hundred bytes).
const EVENTS_PER_SECOND = 20;
const MAX_MESSAGE_BYTES = 64 * 1024;

module.exports = { EVENTS_PER_SECOND, MAX_MESSAGE_BYTES, MAX_PLAYERS, MAX_TEAMS, MAX_NAME, COLORS, COLOR_IDS, AVATAR_IDS, TABLE_SHAPES };
