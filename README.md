<div align="center">

# <img src="public/img/themes/woodcut-logo.svg" alt="" height="34" align="top"> Fortyfall

**A life counter for card nights. Everyone taps on their own phone, the TV shows the whole table.**

[![Release](https://img.shields.io/github/v/release/braeubjoern/Fortyfall?color=d4a943&label=release)](https://github.com/braeubjoern/Fortyfall/releases/latest)
[![License: GPL-3.0](https://img.shields.io/github/license/braeubjoern/Fortyfall?color=2f6fb0)](LICENSE)
[![Container](https://img.shields.io/badge/container-ghcr.io-6b4fb3?logo=docker&logoColor=white)](docs/container.md)
[![Desktop](https://img.shields.io/badge/desktop-tested-2e8b57)](docs/desktop.md)
[![Mobile](https://img.shields.io/badge/mobile-test_version-d4822f)](docs/mobile.md)

<img src="docs/img/dashboard.webp" alt="The dashboard on the TV in the Woodcut look: four players with life totals, commander damage, poison, energy, Monarch, Initiative and an open attack" width="820">

</div>

Start it on a computer, a NAS or an Android TV at home. Your friends scan the QR code and are in the game a few seconds
later, up to eight of them. They need a browser, that's it. No app, no account.

Made for Commander. Also knows Brawl, Two-Headed Giant, Planechase, Lorcana, Riftbound, Flesh and Blood and Star Wars: Unlimited.

**New in 0.6.5:** a Magic card search with pictures and German texts, cards on the TV, and Planechase.
Everything else is in the [changelog](CHANGELOG.md).

## Getting started

| Where | How |
|-------|-----|
| macOS, Windows or Linux computer | [Desktop app](docs/desktop.md) from the [Releases](https://github.com/braeubjoern/Fortyfall/releases/latest) |
| Android TV | [Android TV app](docs/android-tv.md): shows the dashboard and can run the server itself |
| Server, NAS or Raspberry Pi | [Container](docs/container.md) with Docker |
| Any computer with Node.js | [From source](#run-from-source) |
| Android phone | [Phone app](docs/mobile.md#install), a test version, from the [Releases](https://github.com/braeubjoern/Fortyfall/releases/latest) |

> [!WARNING]
> All builds are created automatically. The desktop app is tested, everything else only partially.

### Run from source

You need [Node.js](https://nodejs.org) 24.

```bash
git clone https://github.com/braeubjoern/Fortyfall.git
cd Fortyfall
npm install
npm start
```

1. The console opens at `http://localhost:3000/admin`. Choose a PIN there.
2. Open the dashboard address shown in the console on your TV.
3. Players scan the QR code, or open `http://fortyfall.local:3000/play`. Then press **Start game**.

## At the table

Your life sits big in the middle of the phone, the buttons right below. Tap, and it's on the TV. Wrong button? **Undo**.

<p align="center">
<img src="docs/img/phone-join.webp" alt="Joining on the phone in the Fantasy look: the name with a dice button, avatars, colours and the Join button" width="240">&nbsp;&nbsp;&nbsp;<img src="docs/img/phone-game.webp" alt="The phone during a game in the Sunken look: everyone's life at the top, the own life in the middle, the life buttons below" width="240">&nbsp;&nbsp;&nbsp;<img src="docs/img/phone-block.webp" alt="An attack on the phone in the Collective look: 7 damage, 3 of it commander damage, with buttons for how much is blocked" width="240">
</p>

- **Commander damage** is counted per opponent and comes off your life by itself.
- **Poison, commander tax, Monarch, Initiative, City's blessing**: all there. Something missing? Add your own counter.
- **Attack from the phone:** pick an opponent and the damage, they say what they block, the rest is taken off.
- **No dice at hand?** Roll a D6 or D20 or flip a coin. It tumbles across every screen.
- **A card you do not know?** Look it up with picture, text and rulings, and show it to everyone on the TV. The game
  master downloads the cards once under **System → Magic cards**.
- **Planechase:** the open plane lies in the middle of the dashboard, and you roll the planar die on your phone. It
  needs the downloaded cards, too.

<p align="center">
<img src="docs/img/dice.webp" alt="The result of a D20 on the dashboard in the Fantasy look" width="560">
</p>

Next time your phone is recognised. Name, avatar and colour are already filled in, still without an account.

<p align="center">
<img src="docs/img/join-wide.webp" alt="The join page on a large screen in the Sunken look: name and colour on the left, the avatars on the right" width="720">
</p>

## Everyone brings their own look

Four looks: *Woodcut*, *Fantasy*, *Collective* and *Sunken*. One for the whole table, or everyone picks their own. Each
has 100 avatars, so you might sit down as a Halberd Cow and lose to a Cello Shark.

<p align="center">
<img src="docs/img/looks.webp" alt="The dashboard with a different look for each player: Woodcut, Fantasy, Collective and Sunken" width="720">
</p>

## After the game

The winner gets the screen. Then the facts: everyone's life over the whole game, who knocked out whom, the biggest hit,
how long it took. The game goes into the history, and any player can
start the next one from their phone.

<p align="center">
<img src="docs/img/recap.webp" alt="The recap after the win in the Sunken look: the winner, a chart with the life of all players, the duration, the biggest hit and the placing" width="720">
</p>

## Your rules

One person runs the game from the console at `/admin`, behind a PIN. Start the game, set seats and teams, fix it when
somebody forgot to tap.

<p align="center">
<img src="docs/img/console.webp" alt="The game master console on a laptop with its tabs at the side and the running game" width="720">
</p>

The game modes are only a starting point. Under **Ruleset** you switch off what your group doesn't use, change the starting
life, play to a goal, set a turn timer or play best of three. Save it as your own mode and it's there next week.

<p align="center">
<img src="docs/img/ruleset.webp" alt="The Ruleset tab in the Fantasy look: groups of rules as cards that open and close, each rule with an explanation" width="720">
</p>

## Only one phone around?

Put it in the middle of the table. Everyone gets a panel, up to four on a phone, up to eight on a tablet or another large
screen. **Quickplay** skips the setup and starts with random names and avatars.

With the [phone app](docs/mobile.md) this works without a server and without any network. Or one phone hosts the game and
the others join it, with the dashboard on the TV if you want. There is an APK for
Android. For the iPhone you have to [build it yourself](mobile/README.md) on a Mac.

<p align="center">
<img src="docs/img/app-start.webp" alt="The start screen of the app: one phone for everybody, or everyone with their own phone" width="240">&nbsp;&nbsp;&nbsp;<img src="docs/img/app-table.webp" alt="Four players on one phone in the Collective look, each with their own panel" width="240">&nbsp;&nbsp;&nbsp;<img src="docs/img/app-dashboard.webp" alt="The app hosts a game: the QR code to join, and below it the switch for the dashboard with its link" width="240">
</p>

## Good to know

- Phone locked or out of Wi-Fi? It finds its way back into the game.
- Server restarted? The console asks, and the game goes on.
- The address is `fortyfall.local`, except with the container. Nothing to set up on the router.
- Everything stays in your own network. Once a day the server looks on GitHub for a new version, and you can switch that
  off. Magic cards are only loaded from the internet if you turn them on.
- English and German.

> [!IMPORTANT]
> This is slopware. Code, design and documentation were written with [Claude Code](https://claude.com/claude-code).
> All graphics are AI-generated.
> It was made with good intentions, but you use it at your own risk and without any warranty.
>
> **Only use Fortyfall in your local network**, at home or at your club. Please don't make it reachable
> from the internet, neither with port forwarding nor on a public server. Players join without an
> account, so anyone who can reach the server can join. A reverse proxy for
> [HTTPS](docs/setup.md#https-with-your-own-domain) belongs in the local network, too.

## Documentation

- [Usage](docs/usage.md): console, phones and dashboard
- [Setup](docs/setup.md): settings, network, HTTPS, data and security
- [Desktop app](docs/desktop.md), [Android TV app](docs/android-tv.md), [Container](docs/container.md), [Phone app](docs/mobile.md): install and run
- [Development](docs/development.md): structure, events, styles and tests
- [Design guide](docs/design.md): how the interface looks and behaves, for every change to it

## Contact

Questions, bugs and ideas: [open an issue](https://github.com/braeubjoern/Fortyfall/issues) on GitHub, or write to
[dev@bjoern.stream](mailto:dev@bjoern.stream).

## License

[GPL-3.0](LICENSE)

## Trademarks

Card data from Scryfall and MTGJSON: pictures and English texts from Scryfall, German names and texts from MTGJSON.
Card texts and images © Wizards of the Coast. MTGJSON (https://mtgjson.com) is under the MIT licence.
Copyright © 2018 – Present, Zach Halpern.
Fortyfall is unofficial Fan Content permitted under the Fan Content Policy, not approved/endorsed by Wizards.
Fortyfall is unofficial and not affiliated with Wizards of the Coast.
