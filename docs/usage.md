# Usage

Fortyfall has three views, all served by the same server:

- **Console** (`/admin`): the game master runs the game.
- **Phones** (`/play`): each player counts their own life.
- **Dashboard** (`/dash`): the scoreboard for the TV.

On this page: [console](#game-master-console-admin) ([Game](#game), [Players](#players), [Seats](#seats),
[Ruleset](#ruleset), [System](#system), [who wins](#who-wins)), [phones](#phones-play) ([joining](#joining),
[during the game](#during-the-game), [Attack button](#attack-button), [Quickplay](#quickplay),
[sharing a device](#sharing-a-device), [install as app](#install-as-app)), [dashboard](#dashboard-dash)
([tiles](#tiles), [free spot](#free-spot), [recap](#recap-after-the-win)).

The [phone app](mobile.md) uses the same pages without a server and calls the console **Settings**.

## Game master console (`/admin`)

Log in with the admin PIN. The login lasts until the tab is closed or you press **Log out**. Before the login the
page shows the addresses to join.

The five tabs **Game**, **Players**, **Seats**, **Ruleset** and **System** are at the bottom on a phone and at the side
on a wide screen. A dot on **Players** or **Seats** means that something is missing there, such as a team or the seating.
An **i** in a circle explains a setting. Click it again, elsewhere or press Escape to close it.

Two things stay in view on every tab:

- **The status line** at the top: the lobby or whose turn it is, the time left, the format, and how many players are
  offline. Click that number to see who.
- **Open attacks** below it, only with the [attack button](#attack-button) on and while attacks wait for an answer. Each
  one names both players, the damage and what it would do without a block ("Ben: 40 → 33 life"), and says when the
  defender asks to cancel. **Apply damage** applies it in full, for a player whose phone is away. **Withdraw** drops it.
  When more than one waits, **+1** (or how many more there are) shows the others.

### Game

In the lobby the main button is **Start game**. It sets everyone's life to the starting life and draws the starting
player at random, if that is on under [Ruleset](#ruleset). Below it are the players who joined. A click on one opens **Players**.

**Connect devices** has what the others need to join:

- **Players**: the QR code for the phones and the address to type in. With the [local name](setup.md#local-name-fortyfalllocal)
  on and no own address set, `http://fortyfall.local:3000/play` shows as a second address. **Share address** sends or
  copies the address.
- **Dashboard**: the address to open on the TV, and whether a dashboard is connected.
- **Phones can't connect?** opens help for the network and the firewall. The container does not show it.

During a game **Connect devices** folds into one line, and opens again in the lobby.

During a game the tab also has:

- The turn, with the [turn timer](#ruleset) on: **End turn**, **Back** and more, see [Turns](#turns).
- **Draw starting player**, when the automatic draw is off. Turn tracking begins once you press it.
- **D6**, **D20** and **Coin** under **Roll** roll a die or flip a coin for the game master. The result
  shows on the dashboard and on every phone. **Draw starting player again** is there, too.
- **New game (same players)** under **Start over** resets all points and draws again.
- **Back to lobby** resets all points. The players stay joined.
- On a wide screen, all players with their life at the side. A click on a name opens that player under **Players**.

### Players

One short row per player, in the order they joined: avatar, name and life with the smaller life button on each side
(on wider rows also the larger one). You can also type the life. Below the name you see who holds Monarch or
Initiative, the team, and who is out or not connected. Every change made in the console shows on the dashboard with "· GM".

A click on the name opens the row. On a phone one row is open at a time. It has:

- Life: the life buttons of the game (−5, −1, +1, +5 by default).
- **Monarch**, **Initiative** and **City's blessing**, as far as they are on. City's blessing can be set for any number of players.
- **Monarch** and **Initiative** give the marker to this player. It moves away from whoever held it. Click it again to
  take it back.
- **Commander damage** from each opponent, with two values for an opponent with two commanders.
- **Counters**: **Poison**, **Commander tax** (one value per commander), **Energy**, **Experience** and the player's own
  counters. You can correct them here. Players add and remove their own counters on the phone.
- **Edit**: name, colour, avatar and team (1 to 4, or no team). The avatar button opens the 100 avatars of the player's
  look, and a list above them switches to the other looks. **… plays two commanders** is the same switch the player has
  on the phone.
- **New device** shows a QR code. Scanning it moves the player with all points to the new device
  and logs out the old one. The code works once, for 10 minutes. It also helps a player who lost
  their login.
- **Concede** and **Back in the game**, for a player whose phone is away.
- **Remove player** asks once, then the player is gone.

### Seats

Click a player, then the seat where they sit. If somebody already sits there, the two swap. Drag a seat to
move it. With a keyboard, Enter picks and places, and the arrow keys move a seat. Play goes clockwise, and the tiles on
the dashboard follow the same seating.

- **Table shape**: square (default), rectangular or round.
- **Fill empty seats automatically** seats everybody who has no seat yet, in the order they joined.
- **Spread seats evenly** undoes the dragging. Everybody keeps their place in the order.
- **Clear all seats** empties the table. **Remove from seat** empties the seat of the player you picked.

#### Turns

With the [turn timer](#ruleset) on, Fortyfall also keeps track of whose turn it is. The order stands beside the table.

1. After the start the players confirm the seating on their phones, one after the other, starting player
   first. If somebody reports a wrong order, the console shows a notice. Correct it under **Seats** and click
   **Fix order**. **Skip confirmation** skips this step.
2. The active player ends their turn on the phone. Under **Game** in the console **End turn** does the same, and **Back**
   returns to the player before. **Confirm order again** under **Seats** repeats step 1. Players who are out are skipped.
3. With a time limit there is also **Combat phase**. It pauses the timer on all screens until **End combat**
   or the next turn. The active player and the console both have the button. **Restart timer** in the console starts the
   time of this turn again. When the time is up the timer blinks, but the turn does not end by itself.

### Ruleset

Every field and switch has an (i) with its explanation.

- **Format**: the game modes from `gamemodes/`, such as Commander, Brawl, Duel Commander, Oathbreaker and
  Two-Headed Giant (see [setup.md](setup.md#game-modes)). Changing any rule by hand makes the format custom.
- **Starting life**: 0 to 9999. No life total goes above 9999.
- **Goal**: empty for none (the last player standing wins), or a score up to 9999: the first player at that score or
  more wins, and nobody is out at 0 life. Format and goal cannot be changed while a game is running, only in the lobby
  or after somebody has won.
- **Life button 1** and **2**: the amounts of the life buttons, 1 to 99. 0 turns a button off. With both at 0 the
  buttons are -1 and +1.
- **Turn timer**: off, turns without a time limit, or 1, 2, 3, 5, 10 or 15 minutes per turn. **Pause on attack** (on by
  default) lets the active player stop the time for the combat phase. Turned off, the button is gone.
- **Draw the starting player automatically** (on by default). Turned off, a game starts without a
  starting player.
- **Life can go below 0** (on by default). Turned off, life stops at 0.
- **Confirm before a player is out** (off by default): the player's page asks **Are you out?** and the player is out only
  after **I'm out**. The game master can confirm it too, or bring the player back.
- **Time limit of the game**: minutes for the whole game, 0 for none. When the time is up, the turn is finished and five
  extra turns follow. They are counted only while turns are tracked.
- **Match**: a single game, best of 3 or best of 5. The games won show on the dashboard and stay for the next game.
  Changing the teams or the length of the match starts the count again.
- **Parts of the game**: one switch per part, in the groups Commander, Titles, Counters, Whole table and Actions. A part
  that is off is hidden and refused by the server. **Lethal commander damage** is the damage from one commander that puts
  a player out, **Commander tax per cast** the step of its buttons. **Poison: player out at** and **team out at** set the
  poison limits. Energy, experience, day and night and the storm counter are off at first.
  Turning the attack button off withdraws all open attacks. It needs at most 2 players per device: while three or
  more share one, it is off for everybody and cannot be turned on.
- **Own modes**: type a name and press **Save as new mode** to keep the current rules as a mode. With an own mode
  chosen, **Save changes** overwrites it and **Delete** removes it after a question. Own modes are listed after the
  bundled ones, stay over restarts and updates, and are offered by **Start game** at a shared table.
- **Team mates share one life total**. The Two-Headed Giant formats turn it on. Every life change of a player,
  commander damage included, applies to the whole team. Assign teams under **Players**. The console
  names players without a team. They keep their own life.

### System

**Look and language**, for all devices at once:

- **Language**: English or German.
- **Look**: *Woodcut* (night blue, brass and blood red, like the logo, the default), *Fantasy* (gold on stone),
  *Collective* (dark sci-fi in neon green) or *Sunken* (pearl coral on deep blue). Each look has its own icons, player
  colours and 100 avatars. A player keeps their avatar and its style when the look changes.
- **Players choose their own look**: everybody can pick another look when joining. It applies to their own page and to
  their tile on the dashboard, on a shared device to their panel. Off: everything has the look of the game.
- **Animations enabled** on the dashboard (on by default).

**Network**:

- **Quickplay on the join page**: any device may start a quick game while nobody has joined (on by default).
  See [Quickplay](#quickplay).
- **Network name**: the server is also reachable as `http://<name>.local:3000`. The switch turns it on and off.
  See [Local name](setup.md#local-name-fortyfalllocal).
- **Own address (HTTPS)** (not on Android TV): your own domain for the QR codes and links, see
  [HTTPS with your own domain](setup.md#https-with-your-own-domain).
- **Look for updates**: the console shows under **Game** when a newer version is available, see
  [Updates](setup.md#updates).

**Change PIN**: current PIN, then the new PIN twice. Not available when the PIN comes from `ADMIN_PIN`, see
[Admin PIN](setup.md#admin-pin). **View log** shows the end of the [action log](setup.md#action-log).

**Session**: **Reset everything** ends the game and logs out all players. Settings and PIN are kept. **Log out** logs you
out of the console.

At the very bottom are the version and a link to **About**.

### Who wins

A player is out at 0 life, at 21 damage from one commander (or what the ruleset says; two commanders count separately), at
10 poison (or what the ruleset says) or after conceding. The last player, or the last team with a member left, wins. In
Two-Headed Giant a team is out as soon as one of its players is out, and poison counts for the whole
team (15 is out).

The TV then shows the [recap](#recap-after-the-win).

## Phones (`/play`)

### Joining

1. The name field holds a suggested name, such as "Hairbrush Sloth" or "Necromancer Cow". Tapping
   the field clears it, and the die next to it suggests another one. Keep it or type your own.
2. Pick one of the 16 avatars on offer (out of the 100 of your look). The one that goes with the suggested name comes
   first. As long as you have not typed a name of your own, the name follows the avatar you pick.
3. A free colour is already picked. Tap another one if you like.
4. Tap **Join**. The button stays at the bottom of the screen.

In the lobby you can **Edit** your entry or **Leave**. New players can only join in the lobby. The login is
stored on the phone and survives reloads and lost connections.

### During the game

At the top is a strip with everyone's life total. Your own life sits big in the middle, with the life buttons
below it (**−1**, **+1**, **−5** and **+5** unless the game mode says otherwise). A goal, such as 20 in Lorcana,
shows beside your life, for example "7 / 20". Only the parts of the game that are on are shown, so a mode without
commander damage has no such panel. Below 30 % of the starting life your avatar looks battered, with a bandage,
blood, a black eye and dizzy stars.

**Undo** is dimmed until you change one of your own values. For 8 seconds after that it takes back the change. Changes
made by the game master cannot be undone here.

- **Commander damage**: the damage you received from each opponent's commander, with − and +
  buttons. The heading shows the highest value, such as "highest 6/21". **I play two commanders**
  gives your opponents a second counter for your second commander.
- **Counters**: **Poison**, **Commander tax** (one per commander), **Energy** and **Experience** if they are on, and up
  to 3 counters of your own. Type a name such as "Treasure" and tap **+ Counter**. **×** removes one.
  A new game sets all of them to 0 and keeps your own counters.
- **Monarch** and **Initiative**: tap one to take the marker from whoever has it. Tap it
  again to give it back. **City's blessing** works the same, but any number of players can have it.
- **Day** and **Night** and **Spells this turn** (the storm counter), if they are on, belong to the whole table: everybody
  can change them. The spells start again at 0 with every turn.
- The die next to your name opens **D6**, **D20** and **Coin**. **Cancel** closes it. Every phone shows who
  rolled: the die spins, then the result stays for 5 seconds. You can roll once every 2 seconds.
- **Keep screen on** stops the screen from dimming. On iPhone this uses a silent video, which can
  pause music. In the phone app it is in **Settings** under **System**.

With the turn timer on, the phone asks you after the start whether the seating is right. Tap **End turn** when
your turn is over. With a time limit, **Combat phase** pauses the timer until **End combat**.

#### Damage each opponent

**Damage each opponent** takes the life you set (1 to 99) from every opponent still in the game. You gain
nothing, that amount once, or the sum of what they lost. **Undo** takes back everything at once.

Team mates are not opponents. With a shared life total the opposing team loses the amount once per
player. The dashboard shows your name next to the change.

#### Concede

**Concede**, at the bottom of the page, asks once, then you are out. Your tile stays on the dashboard
as "Conceded". Your turn ends and your markers go to the player on turn, or become free without the turn timer. In Two-Headed
Giant the whole team is out.

**Back in the game** takes it back. The turn and the markers stay where they are.

#### Attack button

Only with **Enable attack button** on under [Ruleset](#ruleset), and with at most 2 players on every device. Damage that gets
through to the monarch or the player with the initiative gives that marker to the attacker.

1. The attacker taps **Attack** below the life buttons and picks the opponent, the damage (1 to 99)
   and how much of it is commander damage. With two commanders they also pick which one dealt it.
2. The defender gets a dialog and sets **Blocked damage** and **Blocked commander damage**. The button
   shows the result, such as "Confirm: −4 life +2 commander damage", or "Confirm: no damage" when
   everything is blocked. **Block everything** fills in both values.
3. After the tap on **Confirm** the rest is taken off. Commander damage also takes life while
   **Commander damage also reduces life** is on.

**Calling it off:** the attacker sees their open attacks below the button, each with **Withdraw**. The
defender's dialog has no close button and must be answered, but **Ask to cancel** asks the attacker, who then chooses
**Keep attack** or **Cancel attack**. Until they answer, the defender can still block and confirm. If a
phone is away, the game master can confirm or withdraw the attack in the console.

**Undo:** **Undo** on the defender's phone takes back the whole attack, markers included.

**Rules:** one open attack per attacker and defender. You cannot attack yourself, a team mate
(Two-Headed Giant) or a player who is out, and nobody once the game is won. A new game, **Back to
lobby** and **Reset everything** drop all open attacks, and a player who leaves takes theirs along.

### Quickplay

While nobody has joined, the join page has a **Quickplay** line at the top. Open it, choose the number of
players and the game mode, then **Start now**. Everyone plays on this device, with random names and avatars.
A phone has room for 4, a large screen for 8. Two-Headed Giant needs 4, 6 or 8 players and puts them in teams.

This needs no PIN. The game settings go back to their defaults, the language and the look stay. Nobody else can join
until the game master presses **Back to lobby** or **Reset everything** in the console. The game master can turn
Quickplay off under [System](#system).

### Sharing a device

A device starts with one player. **+ Add another player on this device** (before joining or in the
lobby) adds more, up to 4 on a phone and up to 8 on a large screen such as a tablet (from 600 px on the
shorter side). Each new player joins on their own page in full size.

Afterwards `/play` shows the **table**: one panel per player, laid out to fill the screen. Each panel has its own
login, life buttons and **Undo**. With 2 players and the attack button on, **Attack** and the block dialog are inside
the panel as well. **More** at the bottom of a panel opens a sheet with commander damage, the two-commanders switch,
the markers, **Damage each opponent**, the counters and **Concede**. In a small panel poison, commander tax and the
markers show only their symbol. Without any of these parts there is no **More**, and **Undo** fills the row. With 2
and 4 players the panels face each other, otherwise all start upright. The button with the two arrows in a corner
turns one panel around. The button with the die in the middle rolls a d6 or a d20, or flips a coin, for the whole table.

**Start game** in the middle of the lobby starts at once. Choose a game mode that fits the number of players. The game
uses its default settings, and the names, colours and avatars stay. This needs no PIN. The button is there while
everybody who joined sits on this device and [Quickplay](#quickplay) is on. To change the settings first, start the
game in the console.

**Leave** in a panel, or **Remove this seat from the device**, removes it. With one player left the
device goes back to the normal view. The other buttons in the middle (lobby only) add a player, install the
app and switch to full screen.

### Install as app

This works best for a shared phone, since the app runs in full screen.

- iPhone/iPad (Safari): Share → **Add to Home Screen**, then open Fortyfall from the home screen.
- Android (Chrome): **Install as app**, or the browser menu ⋮ → **Install app**. Over a plain http address Chrome only
  adds a shortcut that opens in the browser. A full-screen app needs https, see
  [HTTPS with your own domain](setup.md#https-with-your-own-domain). **Full screen** helps without it.

## Dashboard (`/dash`)

For the TV. In the lobby it shows the QR code and the players who joined. During the game there is
one tile per player, placed like the seats at the table. Teams share a frame. The title bar shows
the format and, with the turn timer, the round, the active player and the time left. The games won in a match, the time
limit, day or night and the storm counter stand beside it when they are used.

**Fullscreen** hides the button and the mouse pointer after 3 seconds. `/` shows the same view
with a **Game master** button that opens the console in a new tab.

### Tiles

Each tile shows:

- Avatar (with a red rim when the player is not connected), name and life. The avatar looks
  battered below 30 % of the starting life.
- Commander damage from each opponent who dealt some. It turns red at 21. For an opponent with two
  commanders it shows both values, such as `3·5`.
- Poison (a skull), energy, experience and the player's own counters once they are above 0. Commander tax shows as "Tax 4"
  next to the name.
- **Monarch** and **Initiative** for the player who holds them, and **Starting player** or
  **Turn**. Narrow tiles show only the icons of the two markers.
- An open attack on the player, until it is answered: a sword with the attacker's avatar and the damage,
  below it "3 Cmd" for the commander damage in it and "+1 more" when another attack waits. Narrow
  tiles show only "+1". It replaces the latest change.
- The latest change, for 4 seconds: "−5", "+3" with a sword and "Ben" (commander damage from Ben), "+1" with a
  skull (poison), "+2 Tax" or the name of a counter, with "· GM" when the console made it. Taps within 3 seconds
  count as one change.

A roll from a phone or the console shows big in the middle: the die spins, then the result and who
rolled stay for 3 seconds.

Animations: the draw of the starting player, the victory display, blood on damage, sparks on healing and the
spinning die. With **Animations enabled** turned off in the console, there is no blood and no sparks, and rolls show
their result right away.

### Free spot

With 3, 5 or 7 players one spot on the dashboard stays free. It shows the last damage, the last life
gain, the biggest hit and how long the game has been running. With teams it appears when a spot between
the team frames is free. Corrections by the game master do not count.

### Recap after the win

The winner shows at the top and the recap below, until the next game starts:

- The life of every player over the whole game. The avatar stands where the player's line ends.
- How long the game took.
- The biggest hit: the most life lost at once, and who dealt it.
- The placing: the winner, then the others, the last one out first, with the time, by whom, and
  whether by commander damage, poison or conceding. Players who went out together share a place.

Fortyfall knows who dealt the damage from attacks, commander damage and **Damage each opponent**. When a
player just counts down their life, no name shows.

## About (`/about`)

Version, license (GPL-3.0), a link to the source code, and all used software and fonts with their
licenses (full texts at `/licenses.txt`). The console links to it at the bottom of **System**. On the phones
the link sits at the bottom of the join and waiting screens, next to **Console**, which opens the
game master console in a new tab.
