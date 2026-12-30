# Changelog

Release notes are taken from the section of the version being released.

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
