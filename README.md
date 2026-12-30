<div align="center">

# 🃏 Fortyfall

**A life counter for card nights. Everyone taps on their own phone, the TV shows the whole table.**

[![Release](https://img.shields.io/github/v/release/braeubjoern/Fortyfall?color=d4a943&label=release)](https://github.com/braeubjoern/Fortyfall/releases/latest)
[![License: GPL-3.0](https://img.shields.io/github/license/braeubjoern/Fortyfall?color=2f6fb0)](LICENSE)
[![Container](https://img.shields.io/badge/container-ghcr.io-6b4fb3?logo=docker&logoColor=white)](docs/container.md)
[![Desktop](https://img.shields.io/badge/desktop-untested-c0392b)](docs/desktop.md)

<img src="docs/img/dashboard.webp" alt="The dashboard on the TV: four players with life totals, commander damage, poison, Monarch and Initiative, an open attack and the latest changes" width="820">

</div>

Start Fortyfall on a computer, a NAS or an Android TV at home. Your friends scan the QR code on the TV and are in the
game a few seconds later, up to eight of them. They need a browser and nothing else: no app, no account. It was made
for Commander, but it also knows Brawl, Two-Headed Giant, Lorcana, Riftbound, Flesh and Blood and Star Wars: Unlimited.

Everything stays in your own network. The only thing that goes out is a daily look at GitHub for a new version, and you
can switch that off.

## At the table

Your life total sits big in the middle of the phone, with the buttons right below it. Whatever you tap is on the TV
at once. Hit the wrong button? **Undo**.

<p align="center">
<img src="docs/img/phone-join.webp" alt="Joining on the phone: a suggested name with a dice button, the avatars and the Join button" width="240">&nbsp;&nbsp;&nbsp;<img src="docs/img/phone-game.webp" alt="The phone during a game: everyone's life at the top, the own life total, the life buttons, Damage each opponent, Attack, Undo, Monarch and Initiative" width="240">&nbsp;&nbsp;&nbsp;<img src="docs/img/phone-block.webp" alt="An attack on the phone: 7 damage, 3 of it commander damage, with buttons for how much is blocked" width="240">
</p>

Commander damage is counted per opponent and comes off your life by itself. Poison, commander tax, Monarch, Initiative
and City's Blessing have their place too, and you can add counters of your own, for Treasures or whatever your deck makes.

You can also attack from the phone. Pick an opponent and the damage, they say how much they block, and the rest is
taken off. If you hit the monarch, you get the crown.

Nobody has dice at hand? Roll a D6 or D20 or flip a coin, and it tumbles across every screen.

<p align="center">
<img src="docs/img/dice.webp" alt="A blue D20 with golden edges on the dashboard: Anna rolled a 13" width="560">
</p>

## Everyone brings their own look

There are four looks: *Woodcut*, *Fantasy*, *Collective* and *Sunken*. Pick one for the whole table, or let every player
choose their own. Then the TV looks like this:

<p align="center">
<img src="docs/img/looks.webp" alt="The dashboard with a different look for each player: Woodcut, Fantasy, Collective and Sunken" width="720">
</p>

Each look comes with 100 avatars. You might sit down as a Halberd Cow and lose to a Cello Shark. Below 30 % of the
starting life they get a bandage and a black eye.

## After the game

The winner gets the screen, and then come the facts: everyone's life over the whole game, who knocked out whom and how,
the biggest hit, and how long it all took.

<p align="center">
<img src="docs/img/recap.webp" alt="The recap after the win: the winner, a chart with the life of all players, the duration, the biggest hit and the placing" width="720">
</p>

## Your rules

One person runs the game from the console at `/admin`, behind a PIN. They start the game, set the seats and teams, and
correct things when somebody forgot to tap.

<p align="center">
<img src="docs/img/console.webp" alt="The game master console on a laptop: the five tabs at the side, an open attack with its result at the top, the turn with its timer, dice, and the players with their life" width="720">
</p>

The game modes are a starting point. Under **Ruleset** you can turn off what your group doesn't use, change the starting
life, play to a goal, set a turn timer or play best of three. Save it as your own mode and it is there next week.

<p align="center">
<img src="docs/img/ruleset.webp" alt="The Ruleset tab: switches for commander damage, titles, counters, the whole table and actions, each with an explanation" width="720">
</p>

## Only one phone around?

Then put it in the middle of the table. Each player gets a panel, up to four on a phone and up to eight on a tablet or
another large screen. **Quickplay** skips the setup and starts with random names and avatars.

This also works with no server and no network at all, with the app for Android and iPhone. The app is still a test
version and not in any store, so for now you have to [build it yourself](mobile/README.md).

<p align="center">
<img src="docs/img/app-start.webp" alt="The start screen of the app in two groups: Quickplay and On this device for one phone, Join a game and Host a game for several phones, and Settings below" width="240">&nbsp;&nbsp;&nbsp;<img src="docs/img/app-table.webp" alt="Four players on one phone, each with their own panel, and the menu button in the middle" width="240">
</p>

## Good to know

- Phone locked or out of Wi-Fi for a moment? It finds its way back into the game.
- A restart of the server doesn't end the game.
- The address is `fortyfall.local`, you don't have to set up anything on the router.
- English and German.

## Getting started

| Where | How |
|-------|-----|
| macOS, Windows or Linux computer | [Desktop app](docs/desktop.md) from the [Releases](https://github.com/braeubjoern/Fortyfall/releases/latest) |
| Android TV | [Android TV app](docs/android-tv.md): shows the dashboard and can run the server itself |
| Server, NAS or Raspberry Pi | [Container](docs/container.md) with Docker |
| Any computer with Node.js | [From source](#run-from-source) |
| Android phone or iPhone | [Phone app](docs/mobile.md), not released yet: build it [from source](mobile/README.md) |

> [!WARNING]
> **All builds are automatically created and only partially tested**

### Run from source

You need [Node.js](https://nodejs.org) 22 or newer.

```bash
git clone https://github.com/braeubjoern/Fortyfall.git
cd Fortyfall
npm install
npm start
```

1. The console opens at `http://localhost:3000/admin`. Choose a PIN there.
2. Open the dashboard address shown in the console on your TV.
3. Players scan the QR code, or open `http://fortyfall.local:3000/play`. Then press **Start game**.

> [!IMPORTANT]
> This is slopware. Code, design and documentation were written with [Claude Code](https://claude.com/claude-code).
> It was made with good intentions, but you use it at your own risk and without any warranty.
>
> **Only use Fortyfall in your local network**, at home or at your club. Please don't make it reachable
> from the internet, neither with port forwarding nor on a public server. Players join without an
> account, so anyone who can reach the server can join. A reverse proxy for
> [HTTPS](docs/setup.md#https-with-your-own-domain) belongs in the local network, too.
>
> Fortyfall is unofficial and not affiliated with Wizards of the Coast. All graphics are AI-generated.

## Documentation

- [Usage](docs/usage.md): console, phones and dashboard
- [Setup](docs/setup.md): settings, network, HTTPS, data and security
- [Desktop app](docs/desktop.md), [Android TV app](docs/android-tv.md), [Container](docs/container.md), [Phone app](docs/mobile.md): install and run
- [Development](docs/development.md): structure, events, styles and tests

## License

[GPL-3.0](LICENSE)
