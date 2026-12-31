# Setup

Settings, network and security of the server. How to start it: [README](../README.md#run-from-source),
[desktop app](desktop.md), [Android TV app](android-tv.md) or [container](container.md).

On this page: [start and update](#start-and-update), [admin PIN](#admin-pin), [settings](#settings),
[game modes](#game-modes), [network](#network), [local name](#local-name-fortyfalllocal),
[HTTPS](#https-with-your-own-domain), [data and restart](#data-and-restart), [updates](#updates),
[action log](#action-log), [security](#security)

## Start and update

`npm start` prints the addresses and opens the console in the default browser. Ctrl+C stops the server.
To update, run `git pull && npm install` and restart. `npm install` is the only step that needs internet.

## Admin PIN

- On first start the console asks for a PIN (at least 4 characters). It can only be set on the server
  computer itself (`http://localhost:…`).
- The PIN is stored as a salted scrypt hash in `admin.json` next to the game state.
- Change it in the console under *System → Change PIN*. Other logged-in consoles are logged out.
- Forgot it: delete `admin.json` and restart.
- `ADMIN_PIN` sets a fixed PIN. Setup, *Change PIN* and `admin.json` are then ignored.
- After 5 wrong PINs from one address, logins from it are blocked for 30 s, doubling up to 15 min.

## Settings

| Variable | Default | Meaning |
|----------|---------|---------|
| `PORT` | `3000` | Server port |
| `ADMIN_PIN` | – | Fixed admin PIN |
| `INITIAL_PIN` | – | First PIN, stored (hashed) only while none is set, and changeable in the console. Used by the Android TV app |
| `PUBLIC_URL` | – | Address for QR codes and links, e.g. `http://192.168.1.20:3000`, if the detected one is wrong. An own address set in the console wins |
| `ALLOWED_HOSTS` | – | More names the server may be reached by, comma-separated: `game.example.net` or `.myhome` (every name ending in `.myhome`). Needed only for names outside the local network endings, see [Security](#security). The first own domain also becomes the address in QR codes and links, see [HTTPS](#https-with-your-own-domain) |
| `TRUSTED_PROXIES` | – | Only for several reverse proxies in a row, see [Without the console](#without-the-console). One proxy is recognised by itself |
| `STATE_FILE` | `data/state.json` | Game state |
| `PIN_FILE` | `admin.json` next to `STATE_FILE` | PIN hash |
| `LOG_DIR` | `logs/` next to `STATE_FILE` | Action log |
| `OPEN_BROWSER` | on | `0` = don't open the console on start |
| `UPDATE_CHECK` | on | `0` = never look for a newer version, see [Updates](#updates) |
| `MDNS_NAME` | `fortyfall` (off in a container) | Local name `http://<name>.local:<port>`. `0` = off, and in a container the console then cannot turn it on. Otherwise the console wins. See [Local name](#local-name-fortyfalllocal) |
| `GAMEMODES_DIR` | `gamemodes/` | Folder with the game modes, see [Game modes](#game-modes) |
| `CARDS_SOURCE` | `https://api.scryfall.com/bulk-data` | Other address of the Scryfall bulk list. Wins over `scryfall` in `card-sources.json`, see [Card sources](#card-sources) |
| `CARDS_MTGJSON_SOURCE` | `https://mtgjson.com/api/v5/AtomicCards.json.gz` | Other address of the MTGJSON file. Wins over `mtgjson` in `card-sources.json`, see [Card sources](#card-sources) |
| `CARDS_HOSTS` | – | More host names card files and pictures may come from, comma-separated. Wins over `hosts` in `card-sources.json`, see [Card sources](#card-sources) |

## Game modes

The formats in the console are JSON files in `gamemodes/`, one per mode, read at start. Change or add
a file and restart the server. The fields and rules are in [gamemodes/README.md](../gamemodes/README.md).

## Network

Server, TV and phones must be on the same network, not a guest Wi-Fi. The QR code uses the address of
the network interface with the default route. VM bridges, Docker and VPN interfaces are skipped.

If phones cannot load the page while the computer can:

1. Check the address in the QR code. If it is wrong, set the own address in the console or `PUBLIC_URL`.
2. Allow incoming connections on the port:
   - Ubuntu/Mint/Debian (ufw): `sudo ufw allow 3000/tcp`
   - Fedora (firewalld): `sudo firewall-cmd --add-port=3000/tcp --permanent && sudo firewall-cmd --reload`
   - macOS/Windows: allow Node.js or Fortyfall when asked.

The console shows the same help under **Problems?**.

### Local name (`fortyfall.local`)

Besides the IP address, the server is reachable as **`http://fortyfall.local:3000`** (`/play` for
phones, `/dash` for the TV). The server answers the name queries itself (multicast DNS, also called
Bonjour or Zeroconf), so the router needs no setup. The console shows this address beside the QR code.
The QR code takes the address the page was opened with. It keeps the IP only if the page was opened with the IP or on the server itself (localhost), so open the page with the IP if older Android phones are at the table.

- It works on iPhone/iPad, macOS, Windows 10/11, Linux with Avahi (usually preinstalled) and Android 12
  or newer. Older Android devices may not resolve `.local` names: use the QR code or the IP there.
- It needs UDP port 5353 in the firewall, e.g. `sudo ufw allow 5353/udp` or
  `sudo firewall-cmd --add-service=mdns --permanent && sudo firewall-cmd --reload`. Some routers
  block it in guest networks or with client isolation.
- If another device already uses the name, such as a second Fortyfall server, the server takes the
  next free one (`fortyfall-2.local`, …) and shows it in the console. The server that had the name first
  keeps it.
- The server also announces itself as the service `_fortyfall._tcp` (DNS-SD, with port and version), so
  the TV app finds it without an address. `/healthz` answers
  with the version, the name (the own address, if one is set) and `kind`: `docker`, `desktop`, `tv` or `server`.
- On macOS the server only sees the answers of other devices with the permission *Privacy & Security →
  Local Network*, for the Fortyfall app or for Terminal.
- **Change the name** in the console under *System → Network name*, or turn it off there. It takes effect
  at once and is kept across restarts and updates. `MDNS_NAME` only sets the default. In a container
  `MDNS_NAME=0` also locks the switch in the console.
- The port stays part of the address. Without it (`http://fortyfall.local`) only with `PORT=80`, which
  needs admin rights on Linux and macOS.
- mDNS only works for names ending in `.local`. For another name, use the router: many routers know
  their devices by host name (Fritz!Box: name the server computer `fortyfall`, then
  `http://fortyfall.fritz.box:3000`), or add a local DNS entry (Fritz!Box, Pi-hole, OpenWrt).

### HTTPS with your own domain

Fortyfall itself speaks plain http. With a reverse proxy **in the local network** (Caddy, nginx,
Traefik, Nginx Proxy Manager …) it is reachable as `https://game.example.net`, for example. Browsers
then allow what needs https, such as installing the phone page as an app in Chrome.

1. Let the domain point to the **local** address of the proxy, in the router, Pi-hole or your DNS
   (`game.example.net` → `192.168.1.10`). Do not open a port on the router.
2. Give the proxy a certificate the phones trust. Without access from the internet, Let's Encrypt
   issues one with the DNS challenge.
3. Pass requests on to Fortyfall, with WebSockets and the original host name. Caddy:

   ```
   game.example.net {
     tls /certs/game.pem /certs/game.key
     reverse_proxy 192.168.1.20:3000
   }
   ```

   nginx, in the `server` block with the certificate:

   ```
   location / {
     proxy_pass http://192.168.1.20:3000;
     proxy_http_version 1.1;
     proxy_set_header Host $http_host;
     proxy_set_header Upgrade $http_upgrade;
     proxy_set_header Connection "upgrade";
     proxy_set_header X-Forwarded-For $remote_addr;
   }
   ```

4. Open the console as before, by IP address, and enter `https://game.example.net` under
   *System → Own address (HTTPS)*.
5. Open the console once at `https://game.example.net` and log in. This shows that the domain and the
   certificate work. Fortyfall also recognises the proxy, and wrong PINs then count per device.

From then on the QR codes (also the one for a new device) and all links use this address. The IP
address and the local name keep working, so you can correct a wrong entry.

- Without `https://` in front, https is meant. For a domain without https write
  `http://game.example.net:3000`. A port is possible (`https://game.example.net:8443`), a path is not.
- A phone that joined under the old address counts as a new device under the new one. Set the address
  before the players join, or use **New device** in the console.
- Until the first login through the proxy, 5 wrong PINs block the login for everybody behind it for a
  while. If the proxy gets another address, log in through it again. The proxy must set
  `X-Forwarded-For` itself, as in the examples above.

#### Without the console

The address can also come from the [settings](#settings) at the start:

- `PUBLIC_URL=https://game.example.net` or `ALLOWED_HOSTS=game.example.net`. The address in the console
  wins over `PUBLIC_URL`, and that over `ALLOWED_HOSTS`. An empty field goes back to them.
- In `ALLOWED_HOSTS` only an own domain changes the QR code. IP addresses, local names such as
  `fortyfall.fritz.box` and endings such as `.myhome` do not.
- With an https address in one of them, the first PIN cannot be set in the console. Start the server
  once with `INITIAL_PIN`, or use `ADMIN_PIN`.
- `TRUSTED_PROXIES` (addresses or networks, comma-separated, e.g. `192.168.1.10,172.30.0.0/16`) is only
  needed for several proxies in a row. Enter their addresses as Fortyfall sees them (the IP in front of
  `fwd` in the log), not a network that contains the phones: they could then make up their address.

## Data and restart

| File | Contents |
|------|----------|
| `data/state.json` | Players, points, settings, table, turns (also the players' login tokens) |
| `data/archive.json` | Saved players and played games (also the secret keys of the players) |
| `data/archive.json.before-import` | Copy of it from before the latest import. To go back, stop the server and rename it to `archive.json` |
| `data/admin.json` | PIN hash |
| `data/proxy.json` | Address of the recognised reverse proxy |
| `data/cards/` | Downloaded Magic cards and the pictures viewed so far |
| `data/card-sources.json` | Addresses the card downloads come from (empty = built-in), see [Card sources](#card-sources) |

The state, archive, PIN, proxy and card-sources files are written with owner-only permissions. Back up by copying `data/`.

After a restart with saved players, the console asks: **restore last session** (everyone back in
their seat) or **start new session** (players join again). Settings are kept either way.

**After an update** the console asks the same, as long as the new version can read the saved game. If it cannot, a
new session starts: settings and table shape are kept, players join again.
Open pages notice the new version on their next connection, fetch their files again and reload once.

### Updates

At the start and then once a day the server asks GitHub for the latest release. If there is a newer
version, the console shows it under **Game**, except during a game. Nothing is downloaded or installed.
GitHub sees the IP address of your network, no game data is sent. Without internet nothing happens.

Turn it off in the console under *System → Look for updates*, or with `UPDATE_CHECK=0`.

### Card sources

Downloading cards contacts Scryfall from the server: `api.scryfall.com` and `data.scryfall.io` only when
the game master downloads cards, and `cards.scryfall.io` when somebody looks at a card for the first time.
`mtgjson.com` is contacted only when the game master chooses MTGJSON or **Both** as the card source.
With **Both**, the server downloads from Scryfall and MTGJSON and joins them by card.
The players' devices never contact Scryfall or MTGJSON; only the server does.

The `cards/` folder holds the downloaded cards with texts and rulings (about 80 MB on disk, about 100 MB
with **Both**) and the card pictures. A picture is loaded the first time somebody views the card and is then kept, up to 200 MB in all.
The folder can be deleted to remove the card search; download the cards again under **System → Magic cards**
whenever you want them back.

Whoever runs the server can say where the card downloads come from, in `data/card-sources.json`
(next to `state.json`; `/data/card-sources.json` in a container). The file is created with empty
values at the first start. Empty means the built-in address, so a later version can still change it.
`scryfall` is the address of the Scryfall bulk list, `mtgjson` the address of the MTGJSON file, and
`hosts` more host names that card files and pictures may come from (needed when an address points
to files on another server). For example:

```
{
  "scryfall": "https://mirror.example.com/bulk-data",
  "mtgjson": "",
  "hosts": ["files.example.com"]
}
```

Only https addresses are accepted (`http://127.0.0.1` for a local test), with no login in the
address. The `CARDS_SOURCE`, `CARDS_MTGJSON_SOURCE` and `CARDS_HOSTS` variables win over the file.
Restart the server after a change. Only enter addresses you trust: the server downloads and uses
what they serve. The replacement must have the same file format as the original (a Scryfall
bulk-data list for `scryfall`, the MTGJSON AtomicCards file for `mtgjson`).

## Action log

Every action of every device is printed in the server console and written to `data/logs/fortyfall.log`:
time, IP address, who (player with name and id, `admin`, `dashboard` or `guest`), event, its data,
the result and, for life changes, the new life total. Connects are logged with the client's version
and the server's, and so are disconnects. The server logs its start and every new or restored session
with its version and the Node.js version. In the console, **View log** under **System** shows the last
200 KB of the current file.

```
2026-12-13T19:00:01.004Z server started, new session (server v0.4.5, Node v24.12.0)
2026-12-13T19:03:58.120Z 192.168.1.23 connected (client v0.4.5, server v0.4.5; Mozilla/5.0 (iPhone; …)
2026-12-13T19:04:12.331Z 192.168.1.23 player "Anna" (dc3b84b7) player:life {"delta":-5} → ok → life 35
2026-12-13T19:04:15.902Z 192.168.1.10 admin admin:kick {"id":"a81f02c4 \"Ben\""} → ok
```

- PINs, login tokens and reconnect codes are replaced by `***`.
- At 5 MB the file is renamed to `fortyfall.1.log` and older ones move up. At most 10 files exist
  (`fortyfall.log` … `fortyfall.9.log`), so the log never takes more than 50 MB. The oldest is deleted.
- The files are owner-only. They contain IP addresses and player names, so keep them local.

## Security

**Fortyfall should only run in a local network** that you trust, at home or at the club. Do not make it
reachable from the internet: no port forwarding, no proxy that is reachable from outside, no public
server. A reverse proxy for [HTTPS](#https-with-your-own-domain) belongs in the local network, too. Keep
the network itself trusted: no guest Wi-Fi shared with strangers, and a PIN that is not easy to guess.

Anyone who can reach the server can join as a player before the start. Game master actions need the
PIN. Built-in protection against mistakes and misbehaving devices in the local network:

- Only addresses of the local network are answered: IP addresses, `localhost`, names without a dot
  (e.g. `fortyfall` from the router), names ending in `.local`, `.lan`, `.home`, `.home.arpa`,
  `.internal`, `.localdomain` or `.fritz.box`, the computer's own name, the own address from the
  console, `PUBLIC_URL` and `ALLOWED_HOSTS`. Other names get `403`: a web page on the internet that
  points its own domain at the server (DNS rebinding) cannot reach it through a visitor's browser. The
  server output names each refused address once.
- PIN attempts are rate-limited per address, see [Admin PIN](#admin-pin).
- Sockets are only accepted from the app's own origin or the own address, so other web pages cannot
  connect through a visitor's browser.
- The first PIN can only be set on the server itself.
- The server sends a Content Security Policy that allows scripts only from the app, and it sends `nosniff` and no framing.
- The server accepts at most 20 socket events per second per connection, and it accepts messages up to 64 KB. Invalid input is
  rejected without stopping the server.
