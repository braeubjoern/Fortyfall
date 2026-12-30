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

The tabs are at the bottom on a phone and at the side on a wide screen. A dot on **Players** or **Seats** means that
something is missing there, such as a team or the seating. An **i** in a circle explains a setting.

Two things stay in view on every tab:

- **The status line**: whose turn it is, the time left, the format and how many players are offline. Click that number to
  see who.
- **Open attacks**, while they wait for an answer. **Apply damage** applies one in full, for a player whose phone is away.
  **Withdraw** drops it. When more than one waits, **+1** shows the others.

### Game

**Start game** gives everybody the starting life and draws the starting player. Below it are the players who joined, and
the game mode.

**Connect devices** has the QR code and the address for the phones, and the address for the TV. **Share address** sends or
copies it. **Phones can't connect?** helps with the network and the firewall.

During a game the tab has the turn, dice for the game master, and:

- **To my seat in the game**, if you play on this device, too.
- **Draw starting player**, when the automatic draw is off, and **Draw starting player again**.
- **New game (same players)**: resets all points and draws again.
- **Back to lobby**: resets all points. The players stay joined.

### Players

One row per player with avatar, name, life and small life buttons. You can also type the life. A click on the name opens
the row:

- **Monarch**, **Initiative** and **City's blessing**. A click gives the marker to this player, another one takes it back.
- **Commander damage** and all **Counters**, to correct them.
- **Edit**: name, colour, avatar, team, and whether the player has two commanders.
- **New device**: a QR code and a short code that move the player with all points to another phone. The code works once, for
  10 minutes. On the phone it goes under **Game already running**. It also helps a player who lost their login.
- **Concede**, **Back in the game** and **Remove player**.

Every change made here shows on the dashboard with "· GM".

### Seats

Click a player, then the seat where they sit. If somebody already sits there, the two swap. Drag a seat to move it. With a
keyboard, Enter picks and places, and the arrow keys move. Play goes clockwise, and the dashboard follows the same seating.
**Fill empty seats automatically** seats everybody in the order they joined.

#### Turns

With the turn timer on, Fortyfall keeps track of whose turn it is.

1. After the start the players confirm the seating on their phones. If somebody reports a wrong order, correct it under
   **Seats** and click **Fix order**. **Skip confirmation** skips this step.
2. The active player taps **End turn** on the phone. The console has the same button, and **Back**. Players who are out
   are skipped.
3. **Combat phase** pauses the timer until **End combat** or the next turn. The [attack button](#attack-button) does this by
   itself. When the time is up the timer blinks, but the turn does not end.

### Ruleset

<p align="center">
<img src="img/ruleset.webp" alt="The Ruleset tab: a switch for each part of the game, each with an explanation" width="640">
</p>

Every setting has an (i) with its explanation. Changing a rule makes the format custom.

- **Format**: the game modes, such as Commander, Brawl or Two-Headed Giant. You can add
  [your own files](setup.md#game-modes), too.
- **Starting life**: 0 to 9999, which is also the most a player can have.
- **Goal**: empty means the last player standing wins. With a score, the first player who reaches it wins, and nobody is out
  at 0 life. Format and goal cannot be changed during a game.
- **Life button 1** and **2**: 1 to 99, 0 turns a button off.
- **Turn timer**: off, turns without a limit, or 1 to 15 minutes. **Pause on attack** allows the combat phase.
- **Draw the starting player automatically**, **Life can go below 0** and **Confirm before a player is out**.
- **Time limit of the game**: when the time is up, the turn is finished and five extra turns follow.
- **Match**: a single game, best of 3 or best of 5.
- **Parts of the game**: one switch per part. What is off is hidden everywhere. The limits for poison and commander damage
  and the step of the commander tax are here, too. The attack button needs at most 2 players per device.
- **Own modes**: type a name and press **Save as new mode**. **Save changes** and **Delete** work on the chosen own mode.
- **Team mates share one life total**, as in Two-Headed Giant. Set the teams under **Players**.

### System

- **Language**: English or German. **Look**: *Woodcut*, *Fantasy*, *Collective* or *Sunken*. Both apply to all devices.
- **Players choose their own look**: for their own page and their tile on the dashboard.
- **Animations enabled** on the dashboard.
- **Quickplay on the join page**: any device may start a [quick game](#quickplay) while nobody has joined.
- **Network name**, **Own address (HTTPS)** and **Look for updates**: see [Setup](setup.md#network).
- **Change PIN** and **View log**, see [Setup](setup.md#admin-pin).
- **Reset everything** ends the game and logs out all players. Settings and PIN are kept.

### Who wins

A player is out at 0 life, at 21 damage from one commander, at 10 poison or after conceding. The ruleset can change these
numbers. The last player or team left wins. In Two-Headed Giant the whole team is out with one of its players, and 15
poison are too many.

## Phones (`/play`)

<p align="center">
<img src="img/phone-join.webp" alt="Joining: a suggested name, the avatars and the Join button" width="200">&nbsp;&nbsp;<img src="img/phone-game.webp" alt="During a game: the own life with its buttons, and everything else below" width="200">&nbsp;&nbsp;<img src="img/phone-block.webp" alt="An attack: how much of the damage is blocked" width="200">
</p>

### Joining

Keep the suggested name or type your own, pick one of the avatars and a colour, and tap **Join**. This works only in the
lobby. There you can **Edit** your entry or **Give up my seat**. The phone remembers your seat, also after a reload or a
lost connection.

### During the game

The game opens with the draw of the starting player. A tap skips it. Then your life is in the middle with its buttons, and
everyone's life at the top. Only the parts of the game that are on are shown. **What do these mean?** explains them.

- **Undo** takes back your last change for 8 seconds. The bar on it shows the time left.
- **Commander damage**: what you received from each opponent's commander. **I play two commanders** gives your opponents a
  second counter for you.
- **Counters**: poison, commander tax and others that are on, and up to 3 of your own, such as "Treasure".
- **Monarch**, **Initiative**, **City's blessing**: tap one to take it, tap again to give it back.
- **Day**, **Night** and **Spells this turn** belong to the whole table.
- **Damage each opponent** takes life from every opponent at once. You gain nothing, that amount, or the sum.
- The die next to your name rolls a D6 or D20 or flips a coin. Everybody sees the result.
- **Concede** puts you out, but you stay in the round and can come back with **Back in the game**.
- **Leave the game** takes you out for good, after a question.
- **Keep screen on**: on iPhone this uses a silent video, which can pause music.

#### Attack button

1. The attacker taps **Attack** and picks the opponent, the damage and how much of it is commander damage.
2. The defender sets how much is blocked and taps **Confirm**. The button shows the result before.
3. The rest is taken off. If it gets through to the monarch or the player with the initiative, the attacker gets the marker.

The attacker can **Withdraw** an open attack. The defender has to answer it, or taps **Ask to cancel**, and the attacker
decides. **Undo** on the defender's phone takes back the whole attack. On your own turn the turn timer pauses until all
your attacks are settled.

### End of the game

Every phone shows the winner and the [recap](#recap-after-the-win). **Back to the game** closes it. If the win was a mistake,
correct the life and the game goes on.

**Play again** starts the next game without a PIN, when everybody plays on this device or on the phone that hosts. **End the
round** signs everybody on the device out.

### Quickplay

While nobody has joined, the join page has a **Quickplay** line. Choose the number of players and the game mode, then
**Start now**. Everyone plays on this device with random names, and no PIN is needed. Nobody else can join until the round
ends.

### Sharing a device

**+ Add another player on this device** puts up to 4 players on a phone and up to 8 on a tablet or another large screen.
`/play` then shows the **table** with one panel per player.

<p align="center">
<img src="img/app-table.webp" alt="Four players on one phone, each with their own panel" width="200">
</p>

- **More** in a panel opens commander damage, markers, counters and the rest.
- The button with the two arrows turns a panel around.
- The die in the middle rolls for the whole table.
- **Start game** in the middle needs no PIN while everybody plays on this device. Use the rules as they are set, or pick a
  game mode.
- **End the game** stops a running game. The seats stay.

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
- The latest change, for 4 seconds.

With an odd number of players the free spot shows facts about the game, such as the biggest hit.

### Recap after the win

The winner, everybody's life over the whole game, how long it took, the biggest hit, and who went out when, how and by whom.
Names show only for damage from attacks, commanders and **Damage each opponent**.

## About (`/about`)

Version, license, source code and all used software. The link is at the bottom of **System** and of the join page.
