# Phone app

Fortyfall is also an app for Android and iOS. It needs no server, no computer and no account. If you have a Fortyfall
server at home, the app can join its games, too. The app is not released yet. To try it, build it yourself:
[mobile/README.md](../mobile/README.md).

On this page: [start a game](#start-a-game), [join a game](#join-a-game), [during the game](#during-the-game),
[leave and continue](#leave-and-continue), [other phones cannot connect](#when-other-phones-cannot-connect),
[differences to the server version](#differences-to-the-server-version), [supported devices](#supported-devices),
[privacy](#privacy)

## Start a game

The start screen has two groups:

- **One phone for everybody**: **Quickplay** and **On this device**. Both work in airplane mode.
- **Everyone with their own phone**: **Join a game** and **Host a game**.

There is room for 4 players on a phone, and for 8 on a screen whose shorter side is 600 px or more, such as a tablet.

A new game takes the language of your phone, English or German. **Settings** at the bottom of the start screen has two
tabs: **System** for the language, the look, the animations and the vibration, and **Ruleset** for the
[rules](usage.md#ruleset) of your next games. Quickplay uses the defaults of its game mode. In a game both tabs are under **Settings**, too. What a browser
calls the console is **Settings** in the app.

The status bar is hidden during a game. Swipe from the top edge to see it for a moment. The table then goes up to the top
edge, around the camera or the Dynamic Island. To keep the status bar, turn off **Hide the status bar in a game** in the
settings of the start screen. **Keep screen on** is there, too, and during a game under **Settings → System**. While you
host a game for other phones the screen always stays on.

**Vibration** turns off the buzz of the app's buttons. It has no effect on a server you joined. **Reset everything**
deletes the saved game and its players. The settings stay.

### Quickplay

For a game on one device without any setup. Tap **Quickplay** and the game starts, with random names and avatars and the
default rules. The line below the button shows the number of players and the game mode. Tap it to change them.
The mode you choose is also used for the next game you start here or host.

Two-Headed Giant needs 4, 6 or 8 players. The app puts them in teams.

### On this device

For a game on one device where everybody picks a name, an avatar and a colour.

1. Tap **On this device**.
2. Type a name, pick an avatar and tap **Join**.
3. Tap **+ Add another player on this device** for each other player.
4. Tap **Start game** in the middle. **As set in the settings** uses your [ruleset](usage.md#ruleset), or pick a game mode.

The screen shows one panel per player. You can also start the game under **Settings** in the [menu](#during-the-game).

### Host a game

Everybody uses their own phone, up to 8 players. Only your phone needs the app. The others need a browser and the same
Wi-Fi network.

1. Tap **Host a game**. **Settings** opens with a QR code and an address. **Share address** sends the address to somebody.
2. The others scan the code with their camera, or type the address in their browser. With the app they can use
   [Join a game](#join-a-game).
3. They type a name and tap **Join**. If you play too, tap **Join yourself** below the code. **QR code and start** leads back.
4. When everybody is in, tap **Start game** below the code. If you play too, your own seat opens. Nobody can join after that until you go back to the lobby.

**Keep the app open.** The other phones need it. The screen stays on while you host, so plug your phone in for a long
evening. If you switch to another app or lock the phone, the others can lose the connection. Nothing is lost: open
Fortyfall again and they come back by themselves.

## Join a game

For a game on a Fortyfall server ([Setup](setup.md)), or on another phone that hosts. Your phone must be in the same Wi-Fi.

1. Tap **Join a game**.
2. Choose one of three ways:
   - Tap **Scan QR code** and point the camera at the code on the TV, in the console or on the phone that hosts.
   - Tap **Search the network**, then the game in the list. The search takes up to half a minute.
   - Type the address and tap **Connect**, for example `fortyfall.local` or the IP address of the server.
3. The page of the server opens. Type a name, pick an avatar and tap **Join**.

About the address:

- Without a port the app uses 3000. Type another one behind the address, such as `fortyfall.local:3001`.
- An own domain needs https. You can leave out `https://`, the app adds it. A certificate that the phone does not trust is
  refused.

The [menu](#during-the-game) works here, too. On a server it has **My seat**, **Dashboard**, **Settings** and **Leave**.
**Settings** needs the PIN of the game master. On a phone that hosts there are only **My seat** and **Leave**.

**Leave** keeps your seat. The start screen then shows **Join again** with the name of the server, and one tap takes you
back. Under **Join a game** the app lists the last three servers. **✕** removes one from the list.

### When the server does not answer

- **"… does not answer"**: check that the server is running and that your phone is in the same Wi-Fi, not in a guest
  network. Then tap **Try again**. **Other address** leads back to the address.
- **The search finds nothing:** some networks keep their devices apart, and the search only looks at ports 3000 to 3009 of
  your own network. Scan the QR code or type the address.
- **A name such as `fortyfall.local` does not work on every phone.** Scan the QR code or type the IP address. The console
  shows it under **Connect devices**.
- **Local network:** iOS and Android 17 or newer ask whether the app may use it. If you said no, tap **Open system
  settings**, allow it and try again.
- **Firewall:** if no phone can connect, see [Setup → Network](setup.md#network).
- **"Something answers …, but it is not Fortyfall"**: the address or the port belongs to another device or program.
- **The camera is not allowed:** type the address, or tap **Open system settings** and allow the camera.

## During the game

The page fills the whole screen, also in landscape. **Menu** at the top left opens the menu. A swipe up from the bottom edge does the
same, where the page does not scroll. On the table and on a player's page in a running game the button only has its symbol. On the table it is in the middle,
where the panels meet, with the dice beside it.

| Entry | Opens |
|---|---|
| **Table** or **Play** | The life totals. **Table** is for a game on one device, **Play** for a game you host. |
| **Dashboard** | All players at a glance, only for a game you host. |
| **Settings** | The settings and tools of the game master. |
| **Leave** | Asks first, then saves the game and goes back to the start screen. |

Life, commander damage, counters, dice and attacks work as in the server version, see [Usage](usage.md). The tabs of
**Settings** are those of the [console](usage.md#game-master-console-admin).

## Leave and continue

- When a game is won, the winner and the statistics open. **Play again** starts the next one if you
  host or everybody plays on this phone. **Main menu** goes straight to the start screen. If you host and
  other phones are connected, the app asks first.
- The app saves the game while you play, and again when you leave it or switch to another app.
- **Continue game** on the start screen opens the saved game. The line below it names the players.
- There is one saved game. If you start a new one, the app asks before it deletes the old one. Joining a server does not
  touch it.
- A saved game usually survives an update of the app. If a new version cannot read it, the app says so before it
  starts a new one.
- If hosting is not possible when you continue, the app offers to go on with this device only.

## When other phones cannot connect

This is about a game that you host.

- **Same network:** all phones must be in the same Wi-Fi. A guest network often keeps phones apart, so use the main one.
- **No Wi-Fi:** turn on the hotspot of the phone that hosts. The others join the hotspot and scan the QR code as usual.
- **Permission on Android 17 or newer:** the app asks for the local network when you host. If you said no, allow it for
  Fortyfall in the system settings and try again. Older Android versions and iOS do not need this to host.
- **"Ports 3000 to 3009 are all in use":** the app uses one of the ports 3000 to 3009. Close other apps and try again.
- **"Other phones can no longer join":** the connection was interrupted. Tap **Start again**. If the address has changed,
  the others scan the new QR code.

Fortyfall is made for your own network. Do not make it reachable from the internet.

## Differences to the server version

Compared with a [server](setup.md), in a game that runs in the app:

- Other phones can open the player page and the about page, not the dashboard or the console.
- **Settings** needs no PIN.
- There is no address such as `fortyfall.local`. The others use the address under **Settings**.
- **Settings** has no action log, no network settings and no update check.

## Supported devices

- Android 8 or newer, with Android System WebView 111 or newer. If the WebView is too old, the app tells you to update it.
- iPhone and iPad with iOS 16.4 or newer.

## Privacy

The app has no account, no advertising and no tracking, and the developer gets no data. The camera is used only to scan
the QR code. More in the [privacy text](privacy.en.md).
