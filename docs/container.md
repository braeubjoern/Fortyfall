# Container

Runs Fortyfall permanently on a server, NAS or Raspberry Pi in your local network (amd64 and arm64).
Local network only, see [Setup → Security](setup.md#security).

## Start

```bash
mkdir fortyfall && cd fortyfall
curl -O https://raw.githubusercontent.com/braeubjoern/Fortyfall/main/compose.yaml
echo "ADMIN_PIN=your-pin" > .env
docker compose up -d
```

Then open `http://<server address>:3000/admin`.

`compose.yaml` pulls the published image and keeps the game state in the volume `fortyfall-data`. The
container then runs as user `node`, without root, with a read-only file system and without extra rights.
In a clone of the repository, `docker compose up -d --build` builds the image itself.

Without compose:

```bash
docker run -d --name fortyfall --restart unless-stopped -p 3000:3000 \
  -e ADMIN_PIN=your-pin -v fortyfall-data:/data ghcr.io/braeubjoern/fortyfall:latest
```

## Settings

All variables of [Setup → Settings](setup.md#settings) work. To set one, add it under `environment:` in
`compose.yaml` and run `docker compose up -d` again. In a container these differ:

| Variable | Note |
|----------|------|
| `ADMIN_PIN` | **Required.** The PIN cannot be set in the console, because the container sees every browser as remote. `compose.yaml` refuses to start without it. Alternative: `INITIAL_PIN` sets only the first PIN, which can then be changed in the console (remove the `ADMIN_PIN` line from `compose.yaml`). |
| `PUBLIC_URL` | Without it, QR codes use the address the console was opened with. Open the console via the server address, not `localhost`. |
| `PORT` | Port inside the container. Change the published port in `ports:` instead. |
| `GAMEMODES_DIR` | Own game modes: mount a folder (e.g. `./gamemodes:/gamemodes:ro`) and set `GAMEMODES_DIR=/gamemodes`. Without it the modes in the image are used. |
| `MDNS_NAME` | Off by default (`0` in the Dockerfile), because it only works with host networking, see below. While it is `0`, the console cannot turn it on. |
| `CARDS_SOURCE`, `CARDS_MTGJSON_SOURCE`, `CARDS_HOSTS` | Other card download addresses and extra hosts. They win over `/data/card-sources.json`, see [Setup → Card sources](setup.md#card-sources). Restart the container after a change. |

The image contains only the dependency files the server uses (see
[Development](development.md#shipped-files-and-licenses)). State and PIN are stored in the volume at
`/data`. The container saves the state at once on `docker stop` and offers a health check at `/healthz`.

## Local name (`fortyfall.local`)

mDNS does not leave Docker's default bridge network. For `http://fortyfall.local:3000` the container
needs the host's network (Linux only, not Docker Desktop on macOS/Windows):

```yaml
services:
  fortyfall:
    network_mode: host      # instead of ports:
    environment:
      MDNS_NAME: fortyfall
```

With `MDNS_NAME` set, the console can change the name (kept in `/data`). It can also be set when building
your own image: `docker build --build-arg MDNS_NAME=fortyfall .`.

If the server itself runs Avahi (most Linux distributions, many NAS), the simpler way is to let Avahi
publish the name: `avahi-publish -a -R fortyfall.local <server IP>`, or name the server `fortyfall`.

## Update and backup

```bash
docker compose pull && docker compose up -d        # update
docker compose cp fortyfall:/data ./backup         # back up the game, players, history and PIN
docker compose logs -f                            # action log live (also in /data/logs)
```

After a restart or an update the console offers to continue the saved game, see [Setup](setup.md#data-and-restart).
