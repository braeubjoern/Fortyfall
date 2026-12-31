# Privacy (English)

This text is about Fortyfall for phones and tablets. The app is a test version, and the text describes its current state.

## In short

The developer of Fortyfall gets no data from the app. There is no account, no advertising, no tracking and no analytics.
The app does not look for updates.

## Where your data goes

**On one device:** the game stays on this device.

**When you host a game:** other phones connect directly to yours over the local network. Everybody in the game sees the
names, avatars, life totals and the course of the game. If you turn on **Activate dashboard**, every
device in your network can watch the game. The connection is not encrypted, so host only in a network you trust.

**When you connect to a Fortyfall server:** the app connects to the address you typed, scanned or picked from the search. That server gets the name
and the avatar you choose and what you do in the game. It belongs to the person who runs it, not to the developer of
the app. In your own network the connection can be unencrypted. To an address on the internet the app connects only
with encryption (https).

**When you search for games:** only after you tap **Search the network** the app asks the devices in your own network whether they
run Fortyfall. It keeps no list of them and sends nothing about them anywhere.

**Magic cards in the app:** only when the game master starts the download does the phone load card data from Scryfall
or MTGJSON, and a card picture from Scryfall when somebody opens a card. These services see the phone's internet
address. Nothing about the game or the players is sent.

## What is stored

The app stores the saved game, your settings and the logins to your games in its own storage. For a Fortyfall server
it also stores what the pages of this server save, such as your login. It keeps the addresses of the last three servers, and you
can remove each of them. All of it is deleted with the app.

The saved game is not part of any device backup. On Android this is also true for the settings and logins, and nothing is moved
to a new device. On an iPhone or iPad, a device backup that you have turned on can contain the settings and logins.

A phone that joins your game stores a login and a few settings in its browser. They stay until the website data
of the browser is cleared.

If you join with **Remember me here**, the device that hosts the game stores a profile: name, avatar, colour, look and a random key. Your browser or app stores the same key. The host also stores the games that were won, with names, places and duration. This stays until you delete your profile on your phone, or the game master deletes profiles or games. After that, played games no longer show your name. If you join without it, there is no profile, but your name still appears in the list of played games.

## Permissions

- **Local network:** to host a game, to connect to a server or to search for games. Android asks from version 17. iOS asks when you connect or search for the first time.
- **Camera:** only to scan a QR code. It is on while the scanner is open. The app reads the code and stores no picture.
- **Internet and vibration (Android):** for the connections described above and for short signals. Android does not ask for these.

You can play on one device without allowing the local network or the camera.

## Contact

Questions about privacy or the app: [dev@bjoern.stream](mailto:dev@bjoern.stream), or an issue on
[GitHub](https://github.com/braeubjoern/Fortyfall/issues). Issues are public.
