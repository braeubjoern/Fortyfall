# Changelog

Release notes are taken from the section of the version being released.

## 0.6.5

Cards can be downloaded for a search during the game, and Planechase is new. This is everything new since 0.6.1.

**Before you update**

- Finish your running game. It cannot be continued after the update. Your settings stay.
- Whoever has the iPhone app from 0.6.1 finds no new package in this release.

### New features

- **Card search (optional):** the game master can download Magic cards under **System → Magic cards** from Scryfall (about 31 MB, pictures and English texts), MTGJSON (about 53 MB, German and English texts, no pictures) or **Both**, the first choice and the default when no cards are loaded. **Both** downloads from Scryfall and MTGJSON and joins them by card: pictures and English texts from Scryfall, German names and texts from MTGJSON (about 84 MB to download, about 100 MB on disk). With downloaded cards, players, the shared table and the console get a **Cards** button for the search; in the phone app a question comes first, Wi-Fi is best and the app stays open, and on Android TV the search stays unavailable.
- **Show cards on the dashboard:** in Magic modes a card, or a word explained on it, can be shown for 30 seconds, 1, 2 or 5 minutes, or until hidden; whoever showed it, and always the game master, can hide it at once. Common words are explained only when turned on under **Ruleset → Magic**.
- **Planechase (optional):** under **Ruleset → Whole table**, a shared pile of planes lies in the middle and whoever is active may roll the planar die. It needs the downloaded Magic cards (in the phone app, the cards downloaded there), is off by default, and the new **Planechase** mode at 20 life switches it on.
- **Seats at the start:** when a game starts without a turn timer, everybody without a seat gets one automatically.
- **Dice wait for the table:** when the game master also plays on the same device and no dashboard is connected, dice and drawing the starting player from the console wait until a player page or a dashboard is back.
- **Layout for the life buttons:** under **System → Layout**, the game master chooses minus left, plus right or the same number on one side, for all players.
- **Card sources:** who runs the server can set other download addresses for Scryfall and MTGJSON in `data/card-sources.json` or with `CARDS_SOURCE`, `CARDS_MTGJSON_SOURCE` and `CARDS_HOSTS`; a restart is needed.
- **End the round in the lobby:** when everybody plays on one device, **End the round** is in the lobby on every seat and signs everybody on the device out.

### Look and feel

- **Choosing a look:** in the join form you step through the looks with the arrow buttons beside the name of the current look, wrapping around at both ends, instead of a button for every look.
- **One button in the middle of the shared table:** the buttons of the bar sit in a circle around one round **Actions** button, each with its word. With one action, that button is the action at once, and **Start game** stays visible beside it.
- **Planechase has its own menu:** on the phone and the shared table the planar die opens from its own **Planechase** button. The dashboard hints at it in the lobby and beside the open plane.
- **Phone app start screen:** **Players choose their own look**, **Life buttons** and, where the phone can open a game for others, **Activate dashboard** are now also under **System** there.

### Bug fixes

- Fixed: after a lost connection, the running game no longer disappears for a moment while the phone signs in again.
- Fixed: **Reset everything** on the phone app start screen also clears a saved game from an older version; the notice goes away at once and does not come back when the app starts again.
- Fixed: a **goal** must be higher than the starting life; one that is not is refused, and an old one in a saved mode is dropped.
- Fixed: blood splatters on the dashboard no longer cover the life total or a player's name.
- Fixed: at strong zoom, the names in commander damage stay readable on their own line above the buttons, and the total in the commander damage heading is no longer cut off.
- Fixed: a code for a profile that is already in the game also gives the new device its seat, and the old device is signed out.
- Fixed: with **Animations** off or reduced motion, the life number no longer moves.
- Fixed: empty values in the dashboard's **This game** tile now use the same font as the other values.
- Fixed: **Undo** is no longer offered once the game master has corrected the same player, so a change is not taken back twice.
- Fixed: whoever gave up can no longer count life until they are back in the game; with shared life this holds for the whole team, and the question before giving up now says that the whole team is out.
- Fixed: German card texts no longer show raw marks such as `//Level_2//`.

## 0.6.1

Players keep their profile, games end up in a history, and the phone app got a proper start screen. This is everything new since 0.5.1, there was no public 0.6.0. Coming from 0.4.5, read "Before you update" under [0.5.0](https://github.com/braeubjoern/Fortyfall/releases/tag/v0.5.0) first.

**Before you update**

- Finish your running game. It cannot be continued after the update. Your settings stay.
- From source, Fortyfall now needs Node.js 24.

### New features

- **Profiles without an account:** phones are recognised. Name, avatar and colour are filled in the next time you join. You can still play as a guest, or delete your profile at any time.
- **History:** a new tab in the console with the games you played and statistics for every player.
- **Import/Export:** move players and games to another device, as a file or directly in the same network with a 6-digit transfer PIN. The phone app only does it by file.
- **Roll for the start:** everybody rolls a d20 on their own device, the highest number starts. This is the new default. You can switch back to the automatic draw or draw by hand.
- **Next game from the phone:** after a win every player can start the next game. A countdown of 10 seconds runs first and everybody can stop it. The game master can turn this off.
- **Late guests:** whoever comes during a game reserves a place for the next one and sees everyone's life until then.
- **Last changes:** tap your life to see your last 5 changes, or tap another player to see theirs.
- **Time limit:** when the time is up and the five extra turns are over without a winner, Fortyfall asks whether to keep playing or call it a draw.
- **Problems?** in the console helps when a phone cannot open the page, and shows when a phone has arrived.

### Look and feel

- Pages, looks, rulesets, players and messages open with a short, smooth animation. **Animations** switched off stops all of it.
- The join page uses the space on tablets and computers: two columns, the avatars on the right, less scrolling. Nothing jumps any more when you change the look.
- Ruleset: every group is a card that opens and closes. A closed one shows its rules in short, and a locked rule says why. On touch screens you set the numbers with wheels.
- Console: all tabs use the same cards and rows. **Seats** is now a page under **Players**, and you can drag a player without a seat onto one.
- The tab **System** explains every option.
- A ring around the avatar shows low life. A lost connection is a symbol on the avatar.
- Clearer words in many places, above all in German.

### Bug fixes for everyone

- **Damage each opponent** with the sum as gain gives only the life that was really lost when somebody stops at 0.
- Commander damage that took no life, because life stopped at 0, gives none back when you count it down.
- Players who are out or have conceded can no longer take Monarch or Initiative.
- A rule change that would leave nobody in a running game is refused.
- Removing the last player of a running game leads back to the lobby.
- A name change that is refused because the colour is taken changes nothing.
- Commander damage and counters: quick clicks all count.
- The dice button is locked while the connection is lost.
- The game master can draw the starting player again when dice are switched off, and is asked first.
- Open pages load the new files after every update of the server.

### By platform

**Phone app, test version**

- For the first time in the release: an APK for Android, and a package for iPhone and iPad that you install with SideStore or AltStore. How: [Phone app](https://github.com/braeubjoern/Fortyfall/blob/main/docs/mobile.md#install).
- New start screen with two cards: **One phone for everybody** and **Everyone with their own phone**. The tabs are at the bottom, in landscape and on wide screens at the left side.
- A phone that hosts a game can show the dashboard on other devices, for example a TV. Turn on **Activate dashboard** below the join code.
- The menu, the questions and the QR code scanner have the look of the app. The frame of the scanner turns green when the code is read.
- On tablets and in landscape the menu button sits at the left edge and the content is centred.
- A tap on the join address opens the page in the app, not in the browser.
- iPhone: **More**, the questions and the start roll fill the panel down to the edge of the screen.

**Desktop app**

- The game goes on while the app asks whether to close. On Windows all phones used to hang until you answered.
- Windows: the window and the tray show the Fortyfall icon, and the firewall question says Fortyfall instead of Bun.
- The window is never larger than the screen.

**TV and dashboard**

- The **Fullscreen** button is gone. In a browser on a computer F11 does the same.
- **Animations** switched off also stops the flashing life totals, the glow of the active player and the entrance of the winner.

**Container and reverse proxy**

- The server search of the apps shows the domain you set as own address, not only the IP.

## 0.5.1

Fixes the Windows download. Everything new since 0.4.5 is listed under [0.5.0](https://github.com/braeubjoern/Fortyfall/releases/tag/v0.5.0). Coming from 0.4.5, read "Before you update" there first.

- Windows: the download of 0.5.0 did not start ("The installer package is incomplete"). The ZIP now contains the app itself.

## 0.5.0

VibeLife is now **Fortyfall**. This is the biggest update so far: new looks, a tidier console, many more game modes, and an app for phones that you can try.

**Before you update**

- Finish your running game. This update starts a new one, your settings stay.
- The address is now `fortyfall.local`. To keep the old one, set `MDNS_NAME=vibelife` or enter the name in the console.
- Containers: the image is now `ghcr.io/braeubjoern/fortyfall`. Change it in your compose file and keep the volume. The old image name still gets updates for now.
- Containers with `MDNS_NAME=0` (the default): a name you only set in the console no longer counts, set `MDNS_NAME` as well.

**Looks**

- Four looks: *Woodcut* is new and the default, *Fantasy* is the gold one you know and stays if you already use it, *Collective* is dark sci-fi, *Sunken* is under water.
- Players can pick their own look, for their phone and their tile on the TV. The game master can turn that off.
- 400 new avatars, 100 for each look, and a new logo. The old avatars are gone.

**At the table**

- Dice and coins are thrown in 3D, on the TV and on every phone.
- Quickplay: start a game on one device right from the join page, with random names and without a PIN.
- One device for everybody: up to 8 players on a large screen, 4 on a phone. With 2 or 4 players the panels face each other. **Start game** in its lobby works without a PIN.
- New: City's Blessing.
- An attack shows who has to confirm it. Damage and block have the bigger steps too.
- Names are unique: a second "Ann" becomes "Ann 2".
- The attack button (before: Direct attack) is on for new installations. It needs at most 2 players per device. On your own turn it also pauses the turn timer until the damage is settled.
- New names: **Damage each opponent** (before: 💧 Each opponent) and **More** (before: ⚔ Commander).
- A time that is up says **Time is up** beside the number.
- Monarch and initiative pass on at once when their holder is out by life, poison or commander damage.
- **Undo** always stays in the same place and shows how long it still works, and no button covers the life total any more.
- When a game is won, every phone shows the winner and the statistics too, not only the TV. **Play again** is there if everybody
  plays on one device or your phone hosts.
- The draw of the starting player runs on the phones as well.
- Players can leave a running game. The others go on.
- When the connection is lost during a game, the game stays on screen and goes on by itself.
- **New device** in the console also shows a short code to type in.
- When everybody plays on one device, **End the game** stops a running game. The seats stay.
- On the TV, **Stop server** is always in the top bar.
- Phones explain commander damage, Monarch and the other parts of the game under **What do these mean?**
- Android TV as the server: start the next game or stop the server with the remote once a game is won.
- The TV shows a second QR code that opens the console for whoever leads the round. The turn is much larger.
- With an odd number of players the free spot on the TV shows facts about the game.

**Rules**

- New modes: Brawl for three or more, Duel Commander, Oathbreaker, Lorcana, Riftbound, Riftbound 2v2, Flesh and Blood, Flesh and Blood Blitz and Star Wars: Unlimited.
- The Magic modes now follow the official rules. For example, commander damage no longer knocks anybody out in Brawl, and in Pauper Commander 16 is enough.
- New tab **Ruleset**: turn single parts of the game on or off, each explained behind an ⓘ, and save your own mode. In the app it is also under **Settings** on the start screen.
- You can also set a goal (first to 20), a time limit for the whole game, best of 3 or 5, the poison limit, the step of the commander tax, whether life goes below 0, and whether players confirm that they are out.
- Extra counters if you want them: energy, experience, day and night, and storm.
- Life goes up to 9999. The life buttons can be set from 1 to 99.
- Games that start at 0 with a goal, like Lorcana, count points instead of life.
- The turn timer can keep running in combat.
- Mode and goal can't change in the middle of a game.
- The game mode is on the console's Game tab too. In the app, the mode chosen on the start screen counts for every new game.

**Console**

- Five tabs instead of one long page: **Game**, **Players**, **Seats**, **Ruleset** and **System**.
- Seats can be set and moved with the keyboard.
- A life total you type in counts at once, without Enter.
- **Share address** sends the address to your players or copies it.
- Once a day Fortyfall looks on GitHub for a new version and tells you. It installs nothing. Turn it off under **System** or with `UPDATE_CHECK=0`.

**Phone app, test version**

- The phone app for Android and iPhone needs no server. Play on one phone, host a game for others in your Wi-Fi, or join one. It is not in the app stores yet. The [guide](https://github.com/braeubjoern/Fortyfall/blob/main/docs/mobile.md) says how it works and how to build it.
- **Vibration** and **Reset everything** are under **Settings → System** of the start screen.

**Also**

- The container runs on Node.js 24. From source, Node.js 22 still works.
- Desktop app: the tray menu opens and copies the address set in the console.
- Screen readers get the names of the −/+ buttons and the starting player's star.
- German texts use the usual Magic words, such as Commander Tax and Marken.
- Fixed: on a shared device some texts stayed in the old language after a change.
- Fixed: after a restart the server sometimes called itself `-2`.

## 0.4.5

- Avatars: 100 new ones, animals in one of 40 fantasy classes such as the Necromancer Cow or the Warrior Mosquito, holding their gear (shield, bow, lute, broom …), also as suggested names. 16 new animals.
- Every avatar gets a battered picture with bandage, blood, black eye and dizzy stars, shown while a player is below 30 % of the starting life.
- Direct attack: a new game setting. Players send damage, part of it commander damage, to an opponent with **⚔ Attack** on the phone or in the table view. The opponent says how much they block, **Block everything** fills in the full block, and life and commander damage change by the rest. The dashboard shows open attacks on the tile with the attacker's avatar, the damage and the commander damage in it (🎖). The console lists them in their own card with the life before and after and can apply or withdraw them, and **Undo** takes back a whole attack. Damage that gets through to the monarch or the player with the initiative gives that marker to the attacker. The defender can ask to cancel an attack; the attacker keeps or cancels it.
- Each opponent loses life: **💧 Each opponent** on the phone and in the table view takes life from all opponents at once. You gain nothing, the amount once or the sum. **Undo** takes back everything.
- Concede: a player gives up and is out but stays on the dashboard. **Back in the game** takes it back. The console can do both for a player.
- Recap: after the win the dashboard shows the life of all players over the game, the placing with who eliminated whom and how, the biggest hit and the duration.
- HTTPS with your own domain: with a reverse proxy in the local network, enter the address in the console under **Own address (HTTPS)** (or in `ALLOWED_HOSTS`), then log in there once at that address. QR codes and links use it, and VibeLife recognises the proxy by itself. If `ALLOWED_HOSTS` already names an own domain that has no https, write it as `http://name:3000`.
- Dice: the phones and the table view spin the faces before showing the result, like the dashboard. Escape closes the dice sheet.
- Console: during a game the addresses and the QR code fold into one line. **New game** and **Back to lobby** stand apart from the other buttons, **Reset everything** is below the settings. On phones the player cards are shorter, with colour, avatar and team behind **Edit**.
- Phone: the actions below the life buttons share one grid with equal sizes. Your name has more room, the ★ in the top row marks the starting player.
- Dashboard at `/`: **⚙ Game master** opens the console in a new tab instead of over the scoreboard.
- Console: **New phone** is now called **New device**; the hint for a closed game names it.
- Container: `compose.yaml` runs the image read-only, without root and without extra rights.
- Saving: a crash or stop at the wrong moment no longer damages the saved game. A file that cannot be read is kept as `state.json.broken`.
- Behind a reverse proxy wrong PINs count per device, so a single device cannot lock out the game master. The new setting `TRUSTED_PROXIES` is only needed for several proxies in a row.
- With `ALLOWED_HOSTS` or `PUBLIC_URL` set to an https address, the first PIN comes from `INITIAL_PIN` or `ADMIN_PIN`.
- Fixed: the turn no longer goes to an eliminated player when someone is removed or the order is confirmed.
- Fixed: clearing seats while the order is being confirmed goes back to seating and keeps the starting player.
- Fixed: the turn timer of a restored game does not count the time the server was off.
- Fixed: a roll keeps the player's name after they leave. **Undo** no longer reports success when nothing changed. The table view shows "highest" for commander damage in the chosen language.

## 0.4.1

- Android TV: the app always starts with the server choice and no longer opens the last server or starts the server on the TV by itself. The last server is selected, so OK opens it. While the server on the TV runs, **Open the dashboard of this TV** opens it.

## 0.4.0

- Counters on the phone: poison (10 is out, 15 for a Two-Headed Giant team), commander tax per commander, and up to 3 own counters with a name. The dashboard shows them, the console can correct them.
- Monarch and Initiative: take or give back the markers on the phone or in the console; the dashboard shows the holder.
- Last change and undo: the dashboard shows each player's latest change, the phone can undo your own last change.
- Dice: D6, D20 and coin from the phone or the console, shown big on the dashboard.

## 0.3.4

- Joining: without a name of your own, the name follows the picked avatar. The suggested avatar is the first in the list and no longer shown a second time next to the name. The avatars come before the colours.
- Joining: a free colour is preselected and its name is shown. The colours sit in two rows and **Join** stays at the bottom of the screen.
- Phone: every screen starts at the top. The commander damage panel shows the highest value as "highest n/21". Opponents are shown with a colour dot.
- Dashboard: commander damage is larger and only shown for opponents who dealt damage. Avatars have a gold rim, red when a player is not connected. "free" seats are easier to read.
- Console: players come right after the game actions. **New game** is no longer highlighted during a game. **Reconnect** is now called **New device**.

## 0.3.2

- Avatars reworked. The suggested name on joining comes with a matching avatar.
- About: note that all graphics are AI-generated.

## 0.3.1

- Game settings: a switch for the automatic draw of the starting player (on by default).
- The table in the console is square by default.
- Console: new order. Game, table, game settings (full width), players, system settings and log. **Log out** sits below the log, **About** is a link at the very bottom.
- Desktop app: quitting from the dialog or the tray removes vibelife.local from the network right away. Menus are English until a language is chosen.
- Android TV: removed workarounds for servers before 0.2.7.

## 0.3.0

All changes since 0.2.0.

**Phones**
- Players add fellow players on the same phone themselves (up to 4); a shared phone shows one area per player (table view), each can be rotated.
- New players get a random default name, an animal with an everyday object ("Teapot Badger", "Dachs mit Teekanne"); tapping the field clears it, 🎲 picks another one.
- Version, **About** and **Console** (opens the game master console in a new tab) at the bottom of the page.
- "Install as app" only on phones and tablets, once per screen; the game master button is visible in portrait.

**Game and console**
- **Game modes** are JSON files in `gamemodes/` (name, starting life, shared life, order); own modes there or in `GAMEMODES_DIR`. New: Two-Headed Giant and Two-Headed Giant Commander with shared team life.
- Turn timer can be paused for combat.
- **Change PIN** in the console (System settings); needs the current PIN and logs out other consoles.
- **Action log** of every action in the server output and in rotating files, viewable in the console.
- Console fits narrow screens: fields move below their labels.

**Network**
- Server reachable as `http://vibelife.local:3000`; the name can be changed in the console and with `MDNS_NAME`. A second server takes `vibelife-2.local`.
- Servers announce themselves as `_vibelife._tcp`; `/healthz` reports app, version and local name.
- **Security:** the server only answers to addresses of the local network (IP addresses, `.local`, router names …), so web pages on the internet cannot reach it through a visitor's browser (DNS rebinding). Own names: `ALLOWED_HOSTS`.

**Android TV app (new)**
- Finds VibeLife servers in the network, address entry with the TV keyboard, dashboard full screen with a reload button and lighter effects for smoother animations.
- **Server on the TV:** runs the VibeLife server itself (Node.js 24 LTS built for Android, 64- and 32-bit ARM); asks for the admin PIN before the first start. The APK is about 45 MB.

**Other**
- Icon in the browser tab (favicon).
- Container: `compose.yaml` runs the published image hardened, with the PIN from `.env`.
