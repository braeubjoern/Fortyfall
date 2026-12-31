# Development

One Node.js server (Express 5, Socket.IO 4), static pages with vanilla JavaScript, no database. The
server holds the game state in memory, sends it to all clients after every change and saves it as JSON.

```
server.js             starts the server (also loaded by the desktop app; it also starts the extras when they are shipped); the parts are in server/
server/
  core/               the game, without Node.js (see below)
    random.js         ids, claim codes and dice from Web Crypto
    limits.js         fixed limits: players, teams, names, colours, table shapes
    host.js           server version and game modes, set by the host before the core is used
    gamemodes.js      checks the mode files (the host reads gamemodes/)
    state.js          game state: fresh session, players, seats, restore of a saved state
    game.js           game rules: turns, life, commander damage, poison, tax, counters, markers, dice, attacks
    recent.js         the last score changes (dashboard badges, last changes on the phone) and undo
    next.js           the countdown to the next game after a won one
    planar.js         Planechase: the planar deck and die, and the view that the pages get of them
    waiting.js        console actions that wait for the return to the table (dice, drawing the starting player, starting a game)
    quick.js          Quickplay: a game with random names, all players on one device
    recap.js          course of the game for the recap after it (life totals, who went out how, biggest hit)
    clients.js        connected players, one-time codes for "New device"
    archive.js        saved players (profiles) and the games that were won
    import.js         reads an exported history back in
    view.js           gameView(): the state the pages see, and settle() before each send
    connect.js        connect(): registers the events of one connection on the host's io and socket
    events/player.js  phone and dashboard events (player:*, display:hello)
    events/admin.js   console events (admin:*), except the PIN, log and host settings
    events/table.js   seats and turns (admin:seat, admin:seatPos, admin:table, admin:turn)
    events/archive.js profiles of a phone, statistics, played games, export and import
  config.js           settings from the environment (see setup.md)
  gamemodes.js        reads gamemodes/ and hands the files to core/gamemodes.js
  state.js            saves and loads the state file; store.state itself is in core/state.js
  archive.js          loads and saves archive.json (players and played games)
  broadcast.js        publicState() and broadcast() to all clients
  log.js              action log
  pin.js              admin PIN and login attempts
  network.js          allowed host names, LAN address, links for QR codes
  phones.js           when a phone last opened the join page, for the help at the QR code
  mdns.js             local name <name>.local and DNS-SD
  update.js           asks GitHub for a newer release (hint in the console)
  find.js             search for Fortyfall on ports 3000 to 3009 of the own network (only on request)
  transfer.js         transfer PIN (6 digits, 10 minutes, void after 5 wrong tries) and the routes GET /api/transfer, POST /api/transfer/check, POST /api/transfer
  http.js             pages, /api/join-info, /healthz
  sockets/index.js    Socket.IO setup: logging, rate limit, admin check, player removal
  sockets/admin.js    console events that belong to the server (PIN, log, QR code, host settings)
  sockets/quick.js    Quickplay from the join page (the game itself: core/quick.js)
  sockets/tv.js       Play again on the TV that runs the server itself (Android TV app)
  sockets/transfer.js transfer events: PIN, check, get and send of players and games
  extras/index.js     the optional parts, started only when this folder is shipped
  extras/cards/       the card search on the server: the download with its sources, the store, the pictures, the routes, the events, the shown card and Planechase
gamemodes/            game modes (formats), one JSON file each, read at start; see gamemodes/README.md
public/index.html     dashboard (/dash), console (/admin), dashboard with a link to the console (/)
  display.js          dashboard: lobby, tiles, change badges, draw and roll overlays, the shown card and the open plane
  console.js          game master console: login, status line, open attacks, tabs and what all tabs share
  console-game.js     tab Game: start, turn, dice, the Cards button, the waiting action, the planar group, start over, addresses to join
  console-players.js  page Active players under Players: rows, avatar dialog, "New device"
  console-seats.js    page Seats under Players: table editor, order of the turns
  console-history.js  tab History: statistics of the saved players, the games that were won, export
  console-transfer.js fold Import/Export in tab System: moving players and games to another device
  console-cards.js    the Magic cards section in tab System, and the Cards button with the shown-card line in tab Game
  console-settings.js tabs Ruleset and System
  connect-help.js     "Problems?" help for phones that cannot connect (console)
  morph.js            VLMorph and VLSet: update a page and keep the focus and typed text (see below)
  extras-load.js      loads the card sheet, the shown card and Planechase on first use
  radial.js           the round Actions button of the shared table, and the layout of its circle
  fx.js               life effects (blood, sparks)
  roll-view.js        the big dice and coin picture of a roll
  draw-view.js        the draw of the starting player, on the dashboard, the phones and the table
  start-roll.js       everybody rolls a d20 for the start, on the same three
  rules-summary.js    the rules of a closed group in short, for the tab Ruleset
  extras/             the card sheet, the shown card, Planechase and the keyword texts, loaded on first use
  recap.js            winner and recap (chart and facts), on the dashboard and in end.js
  end.js              dialog at the end of a game on the phones and the table
  clock-ask.js        dialog when time is up with no winner: keep playing or end as a draw
public/play.html      phones (/play)
  known.js            players this device knows, in the join form (only secret keys are kept here)
  play.js             join, waiting and game screen of one player (the look stepper, the Planechase sheet and the shown-card line)
  table.js, shared.js several players on one phone (the table view with the Actions circle)
  seat.js             one player for both: login, attack, block, undo, conceding, without drawing
  pwa.js              install as app
public/i18n.js        texts EN/DE        ┐
public/rules.js       rules of the game  ├ used by browser and server
public/common.js      helpers of the pages, with the rules in `VL`
public/avatars.js     400 avatars        ┘ (100 per look, a creature with a thing: ids, names, the painted style)
public/avatar-styles.js  the other three styles, browser only
public/avatars/<set>.js  the shapes of the 100 avatars of a look, loaded only when a page shows one of them
public/themes.js      the looks and their player colours
public/dialog.js      questions of the pages (vlConfirm), as a <dialog>
public/digits.js      digit wheels for number fields on touch screens
public/keepawake.js   keep the screen on (Wake Lock, silent-video fallback; in the phone app the system does it)
public/sw.js, manifest.webmanifest  web app manifest and service worker for "Install as app"
public/about.html     about page (/about), logic in about.js; licenses.json/.txt are generated
public/css/           built CSS (do not edit), sources in styles/
desktop/              desktop app, see desktop.md
mobile/               phone app for Android and iOS (Capacitor), see below
android-tv/           Android TV app (Java, Gradle; server on the TV with Node.js built for Android), see android-tv.md
Dockerfile, compose.yaml  container image, see container.md
test/                 automated tests (below)
scripts/              build-css.mjs (npm run build:css), stage-server.mjs and stage-files.mjs (they copy the server, and the extras are optional there), runtime-files.mjs, prune-deps.mjs, licenses.mjs, mobile-licenses.mjs (below),
                      icons.mjs (draws the logo and writes every app icon: node scripts/icons.mjs),
                      icons-css.mjs (writes styles/icons.css from styles/icons/),
                      look-css.mjs (lets a tile have another look than the page)
licenses/             license texts of the desktop and Android runtimes and the phone app's libraries
```

The game core in `server/core/` runs the rules and the events without Node.js. It may use only the
other files in `server/core/` and the shared files `public/rules.js`, `public/i18n.js`,
`public/avatars.js` and `public/themes.js`. Random numbers come from Web Crypto, so the phone app runs the same core in
its web view. `test/core.test.js` loads the core in a plain VM context without Node.js globals, fails on any other
`require`, and plays a whole game through the events.

## Data flow

```mermaid
flowchart TB
  subgraph clients["Devices in the local network"]
    direction LR
    P["📱 Phones<br/>/play"]
    D["📺 Dashboard<br/>/dash (browser or TV app)"]
    A["🎲 Console<br/>/admin"]
  end

  S[("Fortyfall server<br/>game state in memory")]

  subgraph disk["Data folder"]
    direction LR
    F["state.json<br/>game and settings"]
    H["archive.json<br/>players and played games"]
    K["admin.json<br/>PIN as hash"]
    L["logs/<br/>action log"]
  end

  G["gamemodes/*.json"]

  P <-- "↓ player:* with token<br/>↑ state" --> S
  D <-- "↓ display:hello<br/>↑ state" --> S
  A <-- "↓ admin:* after PIN login<br/>↑ state, log" --> S

  G -- "read at start" --> S
  S <-- "saved after 300 ms,<br/>loaded at start" --> F
  S <-- "saved after changes,<br/>loaded at start" --> H
  S <-- "PIN check" --> K
  S -- "one line per action" --> L
```

Every device talks to the server over Socket.IO. Phones, dashboard and console send events, and after
each change the server sends the whole public state back to everyone. That state never contains player
tokens or the PIN. Each phone only gets its own token, when it joins or moves to another phone.

An event takes this path: a handler in `server/core/events/` checks the sender and the values,
`server/core/game.js` changes `store.state` (and `recent.js` records score changes), then `broadcast()`
sends `publicState()` to all clients and schedules the save. Each state has a higher `seq`, so the table,
with one connection per seat, draws it once.

The optional card extra keeps its downloads in `data/cards/` when it is shipped. It reads the download addresses from `data/card-sources.json`. The core does not use the extra.

## State and events

`server/core/state.js` holds the game state in `store.state`. A new session replaces the whole object,
so other modules always read it through `store`. The main fields:

| Field | Contents |
|-------|----------|
| `phase` | `'lobby'` or `'running'` |
| `startRoll` | The rolls for the start, `null` without them: `rolls` by player (`result`, `at`), `among` (still in the running), `open` (have to roll), `tie`, `since`, `doneAt` |
| `settings` | `format`, `startingLife`, `sharedLife`, `cmdAffectsLife`, `startMode` (`roll`, `auto` or `manual`), `animations`, `turnTimer` (`null` = off, `0` = no limit, else seconds), `combatPause`, `goal` (score that wins, `null` = none), `steps` (life buttons), `cmdLethal`, `parts`, `opts` (see `VL.OPTIONS`), `ownModes`, `language`, `theme`, `playerThemes` (players may choose their own look), `quickplay`, `nextGame` (everybody may start the next game), `lifeLayout` (minus left and plus right, or the same number on one side), `cardShowSec` (how long a shown card stays on the dashboard, `0` = until hidden), `cardCommonWords` (whether common words are explained, too), `updateCheck`, `mdnsName`, `publicUrl` (own address for QR codes, missing = default) |
| `players` | `id`, `token`, `device` (random id of the device), `profile` (id of the saved player, `null` = guest), `name`, `color`, `avatar`, `theme` (own look, `null` = the one of the game), `team`, `partner` (two commanders), `life`, `cmd`, `cmdFree` (commander damage that cost no life), `poison`, `tax`, `counters`, `energy`, `experience`, `blessing`, `conceded`, `out` (confirmed, `confirmOut` option) |
| `waiting` | who joined during a running game and plays in the next one |
| `goal` | goal of the running game, a new one in the settings counts from the next game |
| `startPlayerId`, `round` | starting player; `round` counts the starts, so displays play the draw animation once |
| `table` | `shape` and one seat per player (`x`, `y` from 0 to 1, `pid`) |
| `turn` | `status` (`off`, `seating`, `confirm`, `running`), `order`, `confirmed`, `active`, `startedAt`, `combatAt`, `number`, `issue` |
| `markers` | `monarch`, `initiative`: player id or `null` |
| `shared` | `dayNight` (`null`, `day`, `night`) and `storm`, one value for the whole table |
| `clock` | time limit of the game: `endsAt`, `extra` (`null`, extra turn 1 to 5, 6 = over), `goOn` (keep playing after the time), see `VL.clockState()` |
| `match` | `wins`: games won per side (`VL.sideKeyOf()`), the running game is added by `VL.matchWins()` |
| `recent` | the last score changes, newest last: the newest 5 of every player and all of about the past 10 s, up to 400 (see below) |
| `attacks` | open attacks (Attack button) `{ id, from, to, dmg, cmd, slot, at, cancel }`, oldest first (see below) |
| `roll` | the latest roll `{ id, kind, result, by, at, until, name }` or `null` |
| `planar` | the Planechase deck saved with the game (the open card, the deck, the rolls, the owner, the turns, the die, the chaos and their counters), or `null` when Planechase is off; the pages only get `planar.view()`, which has the open card, the cards left, the roll cost, the player who is up, the die and the chaos |
| `history` | course of the running game for the recap, `null` in the lobby; the pages only get the summary `recap` (see below) |
| `next` | countdown to the next game `{ by, at }` or `null` |

Players:

- New players come from `newPlayer()` in `server/core/state.js`. Each has a secret token in the phone's
  `localStorage`. `player:hello` logs in again with it.
- `cmd` maps an opponent's id to the damage received from their commanders, `[first, second]`. The
  second only counts while that opponent plays two commanders (`partner`). `VL.cmdValue(p, id, slot)`
  reads it.
- `tax` has two values, one per own commander. `counters` holds up to 3 entries `{ id, name, value }`.
- `conceded` counts as out in `VL.isDead()`. `VL.gaveUp()` also counts a shared-life team mate who gave up.
  `game.concede()` also ends the player's turn and passes on their markers. The life buttons are disabled
  while a player has given up, and `player:life` is refused in that state. `VL.concedeQuestion()` asks
  about the whole team when life is shared.

Sending and saving:

- `publicState()` (`server/broadcast.js`) is sent as `state` to everyone: the fields above, players without
  `token`, `device`, `profile` and `cmdFree` (`publicPlayer()`), plus palette, formats, limits, server time, local name, own address,
  restore prompt and `pinSetup`. The state also carries `features` from the host, which tell the pages whether cards can
  be searched and which card or word is shown on the dashboard. It also carries `attackLocked` and `stats`.
  Consoles additionally get `waitingAction`, which `server/sockets/index.js` adds to their state per socket.
- Saving is debounced (300 ms). `flushSave()` writes immediately (on `SIGTERM`/`SIGINT` and when
  the desktop app quits).
- A saved session is offered for restore only if its `schema` is the one of `server/core/state.js`. Otherwise a new
  session starts and only the settings carry over, completed with defaults for missing ones. **When you change a field
  of the game or of a player, raise `SCHEMA`.** `test/core.test.js` reminds you. Settings need no new number.
- Pages, scripts and styles are sent with `Cache-Control: no-cache`, so every load checks for a newer file.
  A page that connects to a server with another version, build or other files fetches its files again and reloads once.

### Changes and undo

`server/core/recent.js` records every change of life, commander damage, poison, tax, energy, experience and own counters that a
player or the console (`by: 'gm'`) made.

- Taps of the same kind on the same target within 3 s merge into one entry. The dashboard shows an
  entry for 4 s.
- `player:undo` reverts the player's own newest entry if it is at most 10 s old. The phone offers it
  for 8 s. If the game master has corrected the same player since that change, `VL.undoBlocked()` blocks
  the undo on the server and on the phone. No older change is offered instead. With shared life, a
  correction of a team mate counts too.
- The newest 5 entries of every player stay for the whole game. The phone lists them (`VL.lastChanges()`).
- Entries with the same `group` belong together. They never merge with taps, and undo reverts the
  whole group.

`player:drain` (`n` 1–99, `gain` `none`, `once` or `sum`; `game.drain()`) takes life from
`VL.opponentsOf()`. Its entries share a `group` and carry `drain: true`, so the player who did it can
undo the opponents' entries too (`VL.canUndo()`).

### Attack button

The attack button is on with `settings.parts.attack`. The code still uses the old name, direct attack.

1. `player:attack` adds an entry to `attacks` (`game.attack()`): `dmg` 1–99, `cmd` 0..`dmg` of it
   commander damage, `slot` 2 only with a partner. There is one open attack per `from`→`to`. It is
   refused for yourself, team mates in shared life, players who are out, outside a running game and
   after a win.
2. `player:block` (`block`, `blockCmd`) answers it (`game.answerAttack()`). The entry goes first, so a
   second answer is refused. Then the unblocked rest is applied through `addLife` and `changeCmd` with
   `by` = the defender (`'gm'` for `admin:attackConfirm`), as one `group`. Damage that gets through
   also passes the defender's markers to the attacker.
3. `player:attackCancel` (defender) sets `cancel` on the entry. The attacker answers with
   `player:attackWithdraw` or `player:attackKeep`.

`pruneAttacks()` runs in `broadcast()` and drops attacks that no longer fit (player left or out, game
won, team change, mode off). A new game, back to lobby and reset clear them.

### Recap

`server/core/recap.js` keeps `history`:

- `points` holds the life totals, and changes within 3 s count as one point.
- `changes` holds what cost life, and undone changes are removed from it.
- `outs` holds who went out when, how and by whom.

`track()` runs in `broadcast()` and compares the state with it. `publicState().recap` is `null` until
the game is won, then `{ ms, points, outs, hit }`. Corrections by the game master are no hits. After a
restart the time the server was off does not count.

### Dice

`roll.by` is a player id, `'gm'`, or `'table'` for the dice of a shared device (`player:roll` with `table: true`). Each roll gets a higher `id`, so a page animates it only once.
A player can roll once every 2 s.

The planar die is separate from the normal dice. `server/core/planar.js` keeps it in `state.planar`, and it has its own `dieSeq`. The planar die never touches `state.roll`. Its faces are planeswalk, chaos and blank. The rolls are counted for the current turn, or for the current owner when turns are not tracked, and they set the cost of the next roll. A phenomenon has to be travelled on before anybody rolls again. Only the active player may roll the planar die, and the game master may always roll it. When turns are not tracked, every living player may roll it. Planechase also needs the downloaded Magic cards.

Dice rolls, drawing the starting player and starting or restarting a game can also wait for the return to the table. `server/core/waiting.js` keeps one such action in memory only. The action waits when the game master also plays on the same device, when no dashboard is connected and when no player page of that device is shown. The consoles see the waiting action as `waitingAction`, and the Game tab shows it with **Back to the game** and **Cancel**. The action runs shortly after a player page is shown or a dashboard connects. `admin:cancelWaiting` drops the waiting action. A new action replaces it only when it sends `replace: true`. Starting or restarting waits only with `startMode: 'auto'` and without timed turns.

### Events

A `player:join` during a running game puts the guest into `state.waiting` and answers with `waiting: true`. `seatWaiting()`
moves these guests to the players when the next game starts or the game goes back to the lobby. Until then they can only
leave.

Every client event answers `{ ok: true, … }` or `{ error: 'err.code', params }`.

Events, as handled in `server/core/events/` (the console's PIN, log, claim QR code and host settings events are in `server/sockets/admin.js`; the other events that need the server are in `quick.js`, `tv.js` and `transfer.js` there; the card events are in `server/extras/cards/events.js`, and in the phone app they are in `mobile/host/cards/`):

A shown card or word stands in `features.cast`. The extras module in `server/extras/cards/cast.js` keeps it in memory only, and it never saves it. Somebody can show a card or a word only when cards are loaded, when a dashboard is connected and when the mode is not one of the other games. A person can show something at most once every three seconds. The showing lasts for the time in `cardShowSec` when it starts, and `0` means that it stays until somebody hides it. The player who showed it can hide it, and the game master can always hide it. A card download pushes `cards:status` to the admins.

| Sender | Events |
|--------|--------|
| Phone | `player:hello`, `player:claim`, `player:join` (each also with `device`), `player:quick` (`format`, `count`), `player:startRoll` (the d20 for the start of the game), `player:startTable` (`format`, or `current` for the rules as they are set; `tokens` of everybody who joined), `player:again` (after a win: the next game, with `quit` back to an empty lobby; with `stop` it ends a running game and everybody stays joined; `tokens`, not needed on the phone that hosts), `player:clock` (`goOn`: keep playing or end as a draw, when time is up; `tokens` as for `player:again`), `player:next` (`on`: start or stop the countdown to the next game), `player:update`, `player:leave`, `player:profiles` (`keys`), `player:profileForget` (`key`), `player:partner`; in the game: `player:life` (± a life button), `player:cmd` (±1, `slot` 2 = second commander), `player:poison` (±1), `player:tax` (± its step, `slot`), `player:energy` and `player:experience` (±1), `player:counter` (±1), `player:out` (`on`), `player:shared` (`kind`, `value`), `player:undo`, `player:drain` (`n`, `gain`), `player:concede` (`on`), `player:attack` (`to`, `dmg`, `cmd`, `slot`), `player:attackWithdraw` (`id`), `player:attackCancel` (`id`), `player:attackKeep` (`id`), `player:block` (`id`, `block`, `blockCmd`), `player:marker` (`kind`, `on`), `player:blessing` (`on`), `player:roll` (`d6`, `d20`, `coin`; also in the lobby), `player:shown` (`shown`); Planechase: `player:planarRoll`, `player:planeswalk`, `player:planarChaos`; shown card: `player:cardShow` (`kind`, `id`), `player:cardHide`; own counters (also in the lobby): `player:counterAdd`, `player:counterRemove`; turns: `player:confirmOrder`, `player:combat`, `player:endTurn` |
| Dashboard | `display:hello`, `tv:again` (the next game after a win, only on the TV that runs the server) |
| Game master | `admin:auth`, `admin:setupPin` (first start, local only); after the login: `admin:changePin`, `admin:log`, `admin:claimCode`, `admin:history` (`games`), `admin:historyExport`, `admin:importPart` (`n`, `text`), `admin:importCheck`, `admin:importRun`, `admin:gameDelete` (`id`), `admin:historyClear`, `admin:profileDelete` (`id`), `admin:restore`, `admin:start`, `admin:restart`, `admin:rerollStart`, `admin:toLobby`, `admin:clockGoOn`, `admin:resetAll`, `admin:settings`, `admin:edit`, `admin:team`, `admin:kick`, `admin:life`, `admin:cmd`, `admin:poison`, `admin:tax`, `admin:energy`, `admin:experience`, `admin:counter`, `admin:out` (`id`, `on`), `admin:shared` (`kind`, `value`), `admin:partner`, `admin:concede` (`id`, `on`), `admin:marker` (`id` `null` = nobody), `admin:blessing` (`id`, `on`), `admin:modeSave` (`name`), `admin:modeUpdate` (`id`), `admin:modeDelete` (`id`), `admin:attackConfirm` (`id`), `admin:attackWithdraw` (`id`), `admin:roll`, `admin:cancelWaiting`, `admin:seat`, `admin:seatPos`, `admin:table`, `admin:turn`; Planechase: `admin:planarRoll`, `admin:planeswalk`, `admin:planarChaos`; cards: `admin:cardShow` (`kind`, `id`), `admin:cardHide`, `admin:cardsStatus`, `admin:cardsStart` (`source`), `admin:cardsCancel`, `admin:cardsRemove`, `admin:quick` (only on the start screen of the phone app); transfer: `admin:transferOpen`, `admin:transferClose`, and only in the desktop app `admin:transferFind`, `admin:transferPrepare`, `admin:transferRun` |
| Server | `state`, `claimed`, `replaced`, `kicked`, `resession`, `admin:revoked`, `transfer:end`, `cards:status` (the download status, only to admins) |

While a saved session waits for the restore decision, the console's game actions are refused with
`err.restoreFirst`. Only `admin:restore` and what does not touch the game work, such as login, PIN change,
log and reading the history.

Routes: `/`, `/dash`, `/admin` → `index.html`; `/play` → `play.html`; `/about` → `about.html`;
`/api/join-info` (join URL, dashboard URL and console URL, with QR SVGs); `/healthz` (JSON with app, version, name and kind,
used by the apps to recognise a server); `/api/transfer` and `/api/transfer/check` (history transfer, only with the PIN); with the card extra, `/api/cards/search`, `/api/cards/card/:id` and `/api/cards/image/:id/:face` (the phone app sends the same asks as `cards:search`, `cards:card` and `cards:image`); `/fonts/…` from `node_modules/@fontsource`; everything else from `public/`, including `/extras/…`.

## Build number

A pull request sets `"build": <number>` in `package.json`. Every place in the app and the server log then
shows the version with it, such as `0.5.0pr75`. Without the field nothing is added. Tags, image names and `version` in `/healthz`
keep the plain version, `shownVersion` there has the number.
The Android apps also carry it in their version name. iOS allows only digits and dots there, so on an iPhone it shows
inside the app only.
About reads `public/licenses.json`, so run `npm run licenses` after setting or changing the field.

## Security design

- Socket handlers are wrapped: exceptions are logged and answered with `err.invalid`, the server keeps
  running. Rate limit 20 events/s per socket, `maxHttpBufferSize` 64 KB.
- Requests and sockets are answered only for local host names (`hostAllowed()`, see [setup.md](setup.md#security)).
- `allowRequest` accepts sockets only without `Origin`, with the request's own host or with the own
  address. `ownAddress()` in `server/network.js` returns that one: `settings.publicUrl`, else
  `PUBLIC_URL`, else the first own domain in `ALLOWED_HOSTS`. On a TV server, `ownAddress()` ignores
  the address from the console.
- `admin:setupPin` requires a loopback address, a `localhost` Host header, no proxy headers and no
  other `Origin`. With an own https address from the environment it is refused (`pinFromEnvOnly()`).
  `INITIAL_PIN` (handed over by the Android TV app) is stored once, only while no PIN exists.
- The PIN uses scrypt with salt and a constant-time compare, and login is locked out after 5 failures per address. `clientAddress()` reads
  `X-Forwarded-For` only from `TRUSTED_PROXIES` and the proxy in `proxy.json`. `learnProxy()` stores that one after
  a login with the right PIN over a connection with this header. All devices behind a proxy together are locked out
  after 50 failures, against made-up addresses.
- `state.json` is written to a temporary file and renamed. An unreadable one is kept as `state.json.broken`.
- All user text is escaped (`VL.esc`) before it goes into HTML; CSP allows scripts only from `'self'`.

## Console

`public/console.js` is the frame of the console. Each tab is made once by `VLConsoleTabs.<name>(ctx)`, and it
returns `{ render(state), show?(), focus?(id) }`. The comment at the top of `console.js` describes `ctx`. Only the open tab is
drawn.

A new state arrives with every tap of every player, so the tabs never replace their content with `innerHTML`.
`VLMorph(el, html)` in `public/morph.js` changes only what differs. The focus, an open picker, a half typed value and the
scroll position stay. `VLSet(el, prop, value)` does the same for one property. The rules for the HTML, such as `data-key`
on rows, are at the top of `morph.js`.

## Translations

`public/i18n.js` has one flat dictionary per language (`en`, `de`), placeholders `{name}`. Markup uses
`data-i18n`, `data-i18n-html`, `-placeholder`, `-title`, `-aria`, `-params`; code uses `I18N.t()`.
Server errors are keys, shown with `I18N.err()`. The desktop app has its own `TEXT` table. Missing
keys fall back to English.

## CSS

Every change to the interface follows the [design guide](design.md).

Tailwind CSS v4. `styles/theme.css` (tokens, base components), `styles/themes/` (other themes),
`styles/display.css` (dashboard, with the console from `styles/console/`), `styles/play.css`, `styles/about.css`,
and the partials that these files import. The files in `public/extras/` that end in `.css` are plain files, and the CSS build does not make them.

```bash
npm run build:css   # writes public/css/*.css, commit the result
```

### Icons

The icons are SVG files, one set for each look in `styles/icons/<look>/`, all with the same names. `scripts/icons-css.mjs`
writes them to `styles/icons.css` as masks, so an icon takes the colour of the text. `npm run build:css` runs it. Do not
edit `icons.css`. Scripts use `VL.icon('attack')`, pages `<i class="ico ico-attack" aria-hidden="true"></i>`. Beside an icon
there is always a word or an `aria-label`. Do not put emoji into the labels in `i18n.js`.

### Themes

Colours, fonts, corner radii, the card frame and the background are tokens in `styles/theme.css`. They
are named after their job: `surface`, `ink` (text), `accent`, `harm`, `heal`, `magic`, `warn`, `fx-…`
(dashboard effects). Components never contain a colour of their own. For transparency use
`--alpha(var(--color-accent-300) / 40%)`. The values in `theme.css` are the theme `fantasy`;
the other themes are files on top of it. That says nothing about the default: the default is the first theme in `LIST`
in `public/themes.js`, now `woodcut`.
`--bg-title`, `--bg-primary` and `--bg-active` are the fills of titles, the main button and the active
player, `--bg-plate`, `--bg-card` and `--bg-btn` those of panels, dialogs and buttons. `--cut` is the outline of a panel
(a `clip-path`, `none` in the other looks). Every theme brings its own 16 player colours (`players` in `public/themes.js`). The server sends
those of the chosen theme as `palette` in the state. `--tint` sets how strongly they fill tiles and phones.

`--img-logo` is the logo in the colours of the look, on the start screen of the phone app. `scripts/icons.mjs` draws it.
A new look needs its own colours there. The app icons are the same for every look.

Keep one bright colour, `accent-300`, and mute the other steps. The player colours appear next to them
on every screen, so a second strong colour in frames or panels soon clashes.

`public/themes.js` lists the themes and sets `<html data-theme="…">`. The console stores the choice in
`settings.theme` for all devices. The server sends the look
with every page as the cookie `vl-theme`, so a page has the right look before it is drawn, on a new device too. The
browser also remembers it, for the phone app, which has no such cookie.

Woodcut draws buttons as hewn blocks in `::before`, behind the text: a `clip-path` on the button itself would cut off the
focus outline. For the same reason it does not cut fields and switches. Its shadows are off everywhere
(`:where()`, no weight); only rings that say something, such as not connected or chosen, are set again.

A new theme:

1. Copy `styles/themes/collective.css` to `styles/themes/<id>.css` and change the values.
2. Import it in `display.css`, `play.css`, `about.css` and `mobile/shell/shell.css`, and draw its icons in `styles/icons/<id>/`
   (same names as the other sets).
3. Add it to `LIST` in `public/themes.js` with its 16 player colours, and its name (`theme.<id>`) to `public/i18n.js`.
4. Run `npm run build:css`. With new font packages also `npm run licenses`.
5. Give it 100 avatars: ids and names in `NAMES` in `public/avatars.js`, the shapes in `public/avatars/<id>.js`, a style in
   `public/avatar-styles.js` (without one they are painted). No creature and no thing twice in a set. Choose
   general creatures and things, no trademarks and no characters of others.

### Avatars

An avatar belongs to the set of one look and is always drawn in the style of that set. When the look changes, a player
keeps the avatar. New suggestions come from the set of the current look. All ids are valid in every look.

Pages draw an avatar only with `VL.avatarPic(id, hurt)` or `VL.avatarSvg(state, player)`. While the file of a set is not
there yet, they give an empty frame, load the file and fill the frame. The server knows only the ids and names.
A saved player whose avatar no longer exists gets a free one of the look (`completeState`), the name stays. The colour of a player is `VL.hexOf(state, player)`.

### Own look per player

`player.theme` is the look a player chose, `null` means the one of the game. While `settings.playerThemes` is off, the pages
get `null` for everybody and the choice is kept. The player's page takes it as its theme (`applyLook` in `public/play.js`).
A tile or panel with another look than the page gets the class `look` and `data-theme`.

For that `scripts/look-css.mjs` changes the built `display.css` and `play.css`: every rule `:root[data-theme=x] …` also reaches
`.look[data-theme=x]`, but nothing in a part with another look. The sources need nothing special, except:

- Values that belong to a look go to `:root, .look`, sizes of the page only to `:root` (`styles/theme.css`).
- Only elements with the class `tile`, `seat` or `btn` can carry `look` themselves (`CARRIER` in the script).
- `scripts/build-css.mjs` runs this step for `npm run watch:css` as well.

The colours that show before any stylesheet is there follow the default theme: `theme-color` in the pages, the manifest,
`public/sw.js`, `mobile/capacitor.config.json`, the `colors.xml` files, the iOS launch screen and `ServerViewPlugin.swift`.

`test/themes.test.js` checks that no value is missing or misspelled and that text is readable.

## Shipped files and licenses

`scripts/runtime-files.mjs` finds the dependency files Fortyfall really uses: it follows `require()`
from `server.js` through the app's own files and adds the Socket.IO browser client and the font files the built
CSS refers to. `scripts/prune-deps.mjs <dir>` deletes everything else from `<dir>/node_modules`
(license files of the kept packages stay). `scripts/stage-server.mjs` (desktop and Android TV builds,
the TV build with `--no-extras`) and the container image run it, so the builds ship only the dependency files they use. `test/runtime.test.js`
prunes a copy and plays a short game on it.

`/about` lists Fortyfall's license (GPL-3.0, link to the source) and exactly the shipped components
with version and license; `/licenses.txt` holds all license texts. Both come from
`scripts/licenses.mjs` (runtime packages, the compiled Tailwind CSS, Electrobun/Bun and Node.js for Android from
`licenses/`). The phone app's libraries are listed in `licenses/mobile.json` and `licenses/android-app.json`; their
versions are checked against the build files by `scripts/mobile-licenses.mjs`:

```bash
npm run licenses    # after changing dependencies, fonts or the version; commit the result
```

A test fails while the files are out of date. The Linux AppImage additionally gets the Debian
copyright files of its bundled libraries (`bundle-linux-libs.mjs`, see desktop.md).

## Mobile app

The phone app runs the same game as the server, without Node.js: the core in `server/core/` and the
pages in `public/`. The app's own parts are in `mobile/`:

```
mobile/
  PROTOCOL.md         messages between a page and the game host, and the rules of the network part
  routes.json         the pages the app serves (app) and the ones other phones may load (lan)
  capacitor.config.json  settings of the native apps
  shell/              the one page of the app: start screen and game frame (shell.js, shell.css), joining a server
                      (connect.js, address.js for the allowed addresses), menu and questions (menu.js), native calls
                      (native.js, native.capacitor.js)
  host/               the game host of the app (hub.js, app.js, main.js): the server's parts without Node.js, plus `cards/` for the card search of this phone
  client/             socket.io.js, in place of the Socket.IO client: for the pages in the app and on other phones
  scripts/            build.mjs builds the app's files, ios-version.mjs writes the version into the iOS project
  dev/                the app on this computer: run.mjs, and lanhost.mjs as its network part
  conformance/        checks a network part from outside (run.mjs), and in another language (bridge.mjs)
  android/, ios/      the native projects (Capacitor), see mobile/README.md
  lanserver-android/  network part for Android (Kotlin, Netty)
  lanserver-ios/      network part for iOS (Swift, SwiftNIO)
```

The build copies the built page CSS from `public/css/`. It makes the shell CSS and the bundles of the game host and of the card worker itself.
It writes to `mobile/www/`, which git ignores, or to the folder you name:

```bash
node mobile/scripts/build.mjs [folder]   # the app root and lan/, the folder other phones may load
```

[mobile/README.md](../mobile/README.md) explains the Android and iOS builds. The workflows `mobile-android.yml` and
`mobile-ios.yml` test and build them in GitHub Actions when started by hand or by another workflow. The packages of a release
come from `desktop.yml`.

You can run the app in a browser on your computer. A network part in Node.js then takes the place of the native one:

```bash
node mobile/dev/run.mjs                  # the shell on 127.0.0.1:8080, phones on ports 3000 to 3009
```

Open `http://127.0.0.1:8080` and choose **Open**. Real phones on the same network can join. The terminal
prints their address. `--port` sets the first of the ten ports for the phones, `--shell-port` the port of the shell.
With `0` the system chooses.

Every network part must pass the conformance suite, whatever its language. The rules are in
[PROTOCOL.md](../mobile/PROTOCOL.md#the-network-part). The game behind it must be in the lobby.

```bash
node mobile/conformance/run.mjs --url http://<ip>:<port>   # one line per rule, exit code 0 if all pass
node mobile/conformance/bridge.mjs -- <program> [args]     # the same suite for a network part in another language
```

The first command checks a network part that is already running, the second one starts the program itself and puts the game
host in Node.js behind it. Use the second one for native parts. With `mobile/dev/run.mjs` the game host runs in the browser,
and the check with a client that does not read may fail there: it floods the host with far more messages than a game does.

Tests, all part of `npm test`: `test/mobile-build.test.js` (the build and the lan/ rules), `test/mobile-host.test.js` (the host
without Node.js), `test/mobile-client.test.js` (the socket stand-in), `test/mobile-conformance.test.js` (the reference network
part against the suite), `test/mobile-bridge.test.js` (the bridge), `test/mobile-cards.test.js` and `test/mobile-host-cards.test.js` (the cards in the app). The other `test/mobile-*.test.js` check addresses, the
native projects without building them, the workflows and the texts. `test/e2e/mobile-*.test.js` play in the app in a browser,
with a stand-in for the native part.

## Testing

Testing needs Node.js 24, like the app itself.

```bash
npm test                         # unit, server and security tests (Node test runner)
npx playwright install chromium  # once, for the browser tests
npm run test:e2e                 # browser tests: console, dashboard, phones, phone app
npm run test:all                 # both
```

| Files in `test/` | Cover |
|------|--------|
| `game`, `attack`, `recap`, `rules`, `switch-*`, `start-roll`, `waiting`, `next`, `quick`, `random` | The rules, straight at the core (`core-host.js`) |
| `core` | The core without Node.js: loads alone, plays a whole game, saves and restores |
| `server`, `security`, `log`, `update`, `mdns`, `gamemodes` | The real server over Socket.IO |
| `unit`, `themes`, `icons`, `avatar-styles`, `look-css`, `mode-groups`, `mode-infos` | Shared helpers, texts in both languages, looks and avatars complete, and the mode groups and mode infos |
| `cards-*`, `cast`, `keywords-*` | The card download with its sources and formats, the card search, the shown card and the keyword texts |
| `planar`, `planechase-mode`, `planes-page`, `concede`, `wait-action`, `radial`, `look-stepper`, `life-layout`, `splat`, `end-round` | Planechase, conceding, waiting console actions, the Actions button, the look stepper, the life-button layout, the dashboard effects and ending a round |
| `archive`, `import`, `transfer`, `transfer-events`, `find` | Saved players and played games, moving them to another device, the search in the network |
| `known`, `connect-help`, `phones`, `console-*`, `rules-summary` | Single parts of the pages and the server, without a browser |
| `runtime`, `extras-packaging` | The app with only the shipped dependency files, and the extras staged or left out |
| `mobile-*` | The phone app without a phone: build, game host, network part, native projects |
| `e2e/*` | Everything in Chromium. A script error or CSP violation fails the test |

Tests that need a server start their own server (`test/helpers.js`) on a free port with a temporary state folder, so files can run at the
same time. `launch()` in the helpers opens the browser without animations and taps the draw of the starting player away.
`draw: true` keeps both. Tests start with the automatic draw, `startMode: 'roll'` lets the players roll. Wait for something to happen, not for a fixed time.
`CHROMIUM_PATH` points the browser tests at another Chromium binary.

You can also run the server by hand:

```bash
PORT=3917 STATE_FILE=/tmp/fortyfall/state.json ADMIN_PIN=1234 OPEN_BROWSER=0 npm start
```
