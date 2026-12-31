# Usage

Fortyfall has three views, all served by the same server:

- **[Console](#game-master-console-admin)** (`/admin`): the game master runs the game.
- **[Phones](#phones-play)** (`/play`): each player counts their own life.
- **[Dashboard](#dashboard-dash)** (`/dash`): the scoreboard for the TV.

The [phone app](mobile.md) uses the same pages without a server and calls the console **Settings**.

## Game master console (`/admin`)

<p align="center">
<img src="img/console.webp" alt="The console during a game: the tabs at the side, an open attack at the top, the turn with its timer and the players" width="640">
</p>

Log in with the admin PIN. The login lasts until you close the tab or press **Log out**.

The console has five tabs: **Game**, **Players**, **Ruleset**, **History** and **System**. They are at the bottom on a
phone and at the side on a wide screen. **Players** has two pages: **Active players**, which opens first, and **Seats**.
On a phone they stand in a second bar above the tabs while Players is open, on a wide screen they always stand indented
below it. **Players** stays greyed out until somebody has joined. A dot on **Players** or **Seats** means that
something is missing there, such as a team or the seating. An **i** in a circle explains a setting.

Two things stay in view on every tab:

- **The status line**: whose turn it is, the time left, the format and how many players are offline. Click that number to
  see who.
- **Open attacks**, while they wait for an answer. **Apply damage** applies one in full, for a player whose phone is away.
  **Withdraw** drops it. When more than one waits, **+1** shows the others.

### Game

**Start game** gives everybody the starting life. By default, the players then roll for who goes first. Below it are the
players who joined, and the game mode.

**Connect devices** has the QR code and the address for the phones, and the address for the TV. **Share address** sends or
copies it. **Problems?** helps with the network and the firewall.

During a game the tab has the turn, dice and card search for the game master, and:

- **Back to the game**, if you play on this device, too. Without a dashboard, dice and the draw of the starting player then
  wait until you are back at the table, so nobody misses the animation. **Cancel** drops the waiting action.
- **Draw starting player**, when you draw by hand or somebody does not roll, and **Draw starting player again**.
- **New game (same players)**: resets all points and draws again.
- **Set up a new round**: resets all points. The players stay joined.

### Players

One row per player with avatar, name, life and small life buttons. You can also type the life. A click on the name opens
the row:

- **Monarch**, **Initiative** and **Blessing** (City's blessing). A click gives the marker to this player, another one takes it back.
- **Commander damage** and all **Counters**, to correct them.
- **Edit**: name, colour, avatar, team, and whether the player has two commanders.
- **New device**: a QR code and a short code that move the player with all points to another phone. The code works once, for
  10 minutes. On the phone it goes under **Already playing? New device**. It also helps a player who lost their login.
- **Concede**, **Back in the game** and **Remove player**.

Guests who wait for the next game stand below the players. **Remove player** takes them off the list.

Every change made here shows on the dashboard with "· GM".

### Seats

Seats is the page under **Players**. Click a player, then the seat where they sit. If somebody already sits there, the two swap. Drag a seat to move it. A player without a seat can be dragged onto one. With a
keyboard, Enter picks and places, and the arrow keys move. Play goes clockwise, and the dashboard follows the same seating.
**Fill empty seats automatically** seats everybody in the order they joined. When a game starts without a turn timer (turns not tracked or without a time limit), the empty seats are filled automatically at the start, keeping seats given by hand.

#### Turns

With the turn timer on, Fortyfall keeps track of whose turn it is.

1. After the start the players confirm the seating on their phones. If somebody reports a wrong order, correct it under
   **Players** > **Seats** and click **Fix order**. **Skip confirmation** skips this step.
2. The active player taps **End turn** on the phone. The console has the same button, and **Back**. Players who are out
   are skipped.
3. **Combat phase** pauses the timer until **End combat** or the next turn. The [attack button](#attack-button) does this by
   itself. When the time is up the timer blinks, but the turn does not end.

### Ruleset

<p align="center">
<img src="img/ruleset.webp" alt="The Ruleset tab: groups of rules that open and close, each rule with an explanation" width="640">
</p>

The groups open and close with a tap. A closed group shows its rules in short. Every setting has an (i) with its explanation. Changing a rule makes the format custom. On a touch screen the numbers are
set with digit wheels: tap a number, swipe the digits, then **Apply**. On a computer you type the numbers as usual.

- **Format**: the game modes, such as Commander, Brawl or Two-Headed Giant. You can add
  [your own files](setup.md#game-modes), too.
- **Starting life**: 0 to 9999, which is also the most a player can have.
- **Goal**: empty means the last player standing wins. With a score, the first player who reaches it wins, and nobody is out
  at 0 life. Format and goal cannot be changed during a game.
- **Life button 1** and **2**: 1 to 99, 0 turns a button off.
- **Turn timer**: off, turns without a limit, or 1 to 15 minutes. **Pause on attack** allows the combat phase.
- **Starting player**: **Everybody rolls a D20** (the default), **Drawn automatically** or **Drawn by the game master**.
- **Life can go below 0** and **Confirm before a player is out**.
- **Time limit of the game**: when the time is up, the turn is finished and five extra turns follow. If nobody has won then, the app asks whether to keep playing or to end the game as a draw. Without a turn timer the app asks as soon as the time is up.
- **Match**: a single game, best of 3 or best of 5.
- **Parts of the game**: one switch per part. What is off is hidden everywhere. The limits for poison and commander damage
  and the step of the commander tax are here, too. The attack button needs at most 2 players per device.
- **Magic**: in Magic modes and own modes, and only where cards can be loaded — on a server or in the phone app:
  how long a shown card stays on the dashboard (30 seconds, 1, 2 or 5 minutes, or until hidden) and whether common
  words are explained, too. These two settings are not rules of a mode: changing them does not make the mode custom.
- **Planechase**: in **Whole table**, see [Planechase](#planechase). It is off by default and is shown only in Magic modes and own modes where cards can be loaded (on a
  server or in the phone app); the switch stays disabled, with a note under it, until the Magic cards are downloaded
  under **System → Magic cards**. The bundled **Planechase** mode (20 life) switches the part on.
- **Own modes**: change a rule, then press **Save as own mode**, type a name and press **Save**. **Save changes** and **Delete** work on
  the chosen own mode.
- **Team mates share one life total**, as in Two-Headed Giant. Set the teams under **Players**.

### History

- **Statistics**: games, wins, win rate, average place and biggest hit of every saved player. **New device** shows a code that moves the profile to another phone. **Delete profile** also takes the name out of the played games.
- **Played games**: every game with a winner, with places and duration. Games that were stopped do not count. Games can be deleted one by one or all at once.
- **Export as a file** saves everything as JSON. The phone app copies it as text.
- **Import a file** adds an exported history to this one, also from another device: Docker, desktop, phone app or Android TV. A preview shows what is new. Nothing is stored twice. In the phone app you can also use **Import copied text**. The file holds no secret keys, so a phone that should be recognised as an imported player needs a code once: **New device** in the statistics.
- **Import/Export** in the tab [System](#system) moves players and games straight to another Fortyfall device in the network.

### System

- **Language**: English or German. **Look**: *Woodcut*, *Fantasy*, *Collective* or *Sunken*. Both apply to all devices.
- **Players choose their own look**: for their own page and their tile on the dashboard.
- **Animations enabled**: page fades, flashing life totals, the glow and the moving life number, on all devices.
- **Layout** (Life buttons): minus left, plus right, or the same number on one side, on own phones and on a shared device.
- **Quickplay on the join page**: any device may start a [quick game](#quickplay) while nobody has joined. It also allows
  **Start game** without a PIN while everybody plays on [one device](#sharing-a-device).
- **Network name**, **Own address (HTTPS)** and **Look for updates**: see [Setup](setup.md#network).
- **Change PIN** and **View log**, see [Setup](setup.md#admin-pin).
- **Magic cards**: the optional card search, see [below](#magic-cards).
- **Reset everything** ends the game and logs out all players. Settings and PIN are kept.
- **Import/Export** (folded, below Change PIN) moves players and games between two Fortyfall devices in the same network. One device shows **Show transfer PIN**: 6 digits, valid 10 minutes, for one transfer. It becomes void after 5 wrong tries. Every server can show it, the phone app cannot. The desktop app has the other side: **Search the network** looks for Fortyfall on ports 3000 to 3009 of the own network, only when you press it. Or type the address. Enter the PIN, then **Get from there** or **Send there**. A preview shows what is new before anything is added. Nothing is stored twice.
- Transferred are players (name, avatar, colour, look) and played games. Not transferred: secret keys, settings, the PIN and the running game. A phone that should be recognised as such a player at the other server needs a code once: **New device** in the statistics. The phone app does not transfer yet: use the exported file there.

#### Magic cards

The card search needs a download. Choose the source under **System → Magic cards**, then press **Download cards**:

| Source | Contents |
|---|---|
| **Both** (pictures, German and English texts, about 84 MB to download) | The pictures and English texts come from Scryfall and German names and texts from MTGJSON |
| **Scryfall** (about 31 MB) | Pictures and English texts |
| **MTGJSON** (about 53 MB) | German and English texts, no pictures |

The server keeps the cards, so searching also works without internet. In a game that runs in the phone app, the phone
keeps them. Pictures come from Scryfall and load the first time somebody opens the card. **Update** downloads the
cards again, also from another source, and **Delete** removes them.

External data: no guarantee that it is correct, complete or available. MTGJSON data is under the MIT licence: "Copyright © 2018 – Present, Zach Halpern".

### Who wins

A player is out at 0 life, at 21 damage from one commander, at 10 poison or after conceding. The ruleset can change these
numbers. The last player or team left wins. In Two-Headed Giant the whole team is out with one of its players, and 15
poison are too many.

## Phones (`/play`)

<p align="center">
<img src="img/phone-join.webp" alt="Joining: a suggested name, the avatars and the Join button" width="200">&nbsp;&nbsp;<img src="img/phone-game.webp" alt="During a game: the own life with its buttons, and everything else below" width="200">&nbsp;&nbsp;<img src="img/phone-block.webp" alt="An attack: how much of the damage is blocked" width="200">
</p>

### Joining

Keep the suggested name or type your own, pick one of the avatars and a colour, choose a look with the arrows beside its name, and tap **Join**.
In the lobby you can **Edit** your entry or **Give up my seat**. The phone remembers your seat, also after a reload or a lost connection.

While a game runs, **Reserve a place** puts you on the list for the next one. Until then you see the life of all players.
**Withdraw** takes you off the list again.

If a phone cannot open the page, **Problems?** in the console, under **Connect devices**, helps. It also shows when a phone has arrived. In a game hosted by the phone app this is not the case: the help shows only its Wi-Fi tips.

With **Remember me here** (on at first) the phone is recognised the next time: name, avatar, colour and look are filled in, and the results count for the statistics. Several people can use one phone, **Someone else** adds another player. Without it you play as a guest. **Forget** deletes the profile. There is no account and no password: the phone keeps a secret key for this address. On a new phone or under a new address the game master gives you a code in the tab **History**.

### During the game

By default, the game opens with the question who goes first. Tap **Roll** to roll your D20. The highest number starts, a tie is rolled
again. Then your life is in the middle with its buttons, and
everyone's life at the top. Only the parts of the game that are on are shown. **What do these mean?** explains them.

- **Undo** takes back your last change for 8 seconds. The bar on it shows the time left. It is not available
  once the game master has corrected you.
- Tap your life to see your last 5 changes, or a player at the top to see theirs.
- A ring around an avatar means that life is low.
- **Commander damage**: what you received from each opponent's commander. **Two commanders** gives your opponents a
  second counter for you.
- **Counters**: poison, commander tax and others that are on, and up to 3 of your own, such as "Treasure".
- **Monarch**, **Initiative**, **Blessing** (City's blessing): tap one to take it, tap again to give it back.
- **Day**, **Night** and **Storm count** belong to the whole table.
- **Damage opponents** takes life from every opponent at once. You gain nothing, that amount, or the sum.
- The die next to your name rolls a D6 or D20 or flips a coin. Everybody sees the result.
- **Concede** puts you out, but you stay in the round and can come back with **Back in the game**. If your team shares one
  life total, the whole team is out.
- **Leave the game** takes you out for good, after a question.
- **Keep screen on**: in the browser of an iPhone this uses a silent video, which can pause music.

#### Attack button

1. The attacker taps **Attack** and picks the opponent, the damage and how much of it is commander damage.
2. The defender sets how much is blocked and taps **Confirm**. The button shows the result before.
3. The rest is taken off. If it gets through to the monarch or the player with the initiative, the attacker gets the marker.

The attacker can **Withdraw** an open attack. The defender has to answer it, or taps **Ask to cancel**, and the attacker
decides. **Undo** on the defender's phone takes back the whole attack. On your own turn the turn timer pauses until all
your attacks are settled.

#### Cards and keywords

**Cards** opens the card search (only in Magic modes and own modes, and only with downloaded cards, on a server or in a game hosted by the phone app). On a card, its keywords
are explained. Common words such as create or cast stay hidden unless the game master turns on **Explain common words, too**
under Ruleset → Magic. A card, and also a word, can be shown on the dashboard. It stays there for the time set under
**Magic** and then goes away by itself. Whoever showed it can hide it at once, and the game master always can.
Showing needs a connected dashboard.

#### Planechase

The open plane lies in the middle of the dashboard. On the phone the **Planechase** button shows it, too. There the active
player rolls the planar die, changes the plane or triggers chaos. On a phenomenon the button is **Travel on**. When turns
are not tracked, everybody still in the game may roll. On a shared device the button is in the circle in the middle, and
the game master finds the same actions in the tab **Game**.

### End of the game

Every phone shows the winner and the [recap](#recap-after-the-win). **Back to the game** closes it. If the win was a mistake,
correct the life and the game goes on.

**Play again** starts the next game without a PIN. With several phones a countdown of 10 seconds runs first, and every
player can **Stop** it. The game master can switch this off with **Everybody may start the next game** in the tab
**Ruleset**. When everybody plays on this device, or on the
phone that hosts, the next game starts at once. **End the
round** signs everybody on the device out.

### Quickplay

While nobody has joined, the join page has a **Quickplay** line. Choose the number of players and the game mode, then
**Start now**. Everyone plays on this device with random names, and no PIN is needed. Nobody else can join until the round
ends.

### Sharing a device

**+ Player on this device** puts up to 4 players on a phone and up to 8 on a tablet or another large screen.
`/play` then shows the **table** with one panel per player.

<p align="center">
<img src="img/app-table.webp" alt="Four players on one phone, each with their own panel" width="200">
</p>

- **More** in a panel opens commander damage, markers, counters and the rest.
- The button with the two arrows turns a panel around.
- The round button in the middle opens the actions of the table in a circle, such as dice, Planechase, cards or the menu
  of the app, and in the lobby also adding a player.
- **Start game** in the middle needs no PIN while everybody plays on this device and **Quickplay on the join page** is on.
  Use the rules as they are set, or pick a game mode.
- **End the game** under **More** stops the game without a winner, and the players stay joined. It is only there while
  everybody plays on this device.

### Install as app

In full screen a shared phone works best.

- iPhone and iPad (Safari): Share → **Add to Home Screen**.
- Android (Chrome): **Install as app**. This needs [HTTPS](setup.md#https-with-your-own-domain). Without it use **Full
  screen**.

## Dashboard (`/dash`)

<p align="center">
<img src="img/dashboard.webp" alt="The dashboard during a game: one tile per player with life, commander damage and markers" width="640">
</p>

In the lobby it shows the QR code to join, and a small second one that opens the console. During the game there is one tile
per player, placed like the seats at the table. `/` shows the same view with a **Game master** button.

### Tiles

Avatar, name and life, and around them:

- Commander damage per opponent, red once it is lethal. Two commanders show as `3·5`.
- Poison, other counters and the commander tax.
- Who has Monarch or Initiative, and whose turn it is.
- An open attack: a sword with the attacker's avatar and the damage.
- With Planechase, the open plane in the middle.
- A shown card or word, beside the players, until its time is up or somebody hides it.
- The latest change, for 4 seconds.
- A ring around the avatar when life is low, and a symbol on it when the phone is not connected.

The free spot shows facts about the game, such as the biggest hit, whenever places on the grid stay free.

### Recap after the win

The winner, everybody's life over the whole game, how long it took, the biggest hit, and who went out when, how and by whom.
Names show only for damage from attacks, commanders and **Damage opponents**.

## About (`/about`)

Version, license, source code and all used software. The link is at the bottom of **System** and of the join page.
