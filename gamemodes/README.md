# Game modes

One JSON file per game mode. The file name (without `.json`) is the mode's id, which the saved
game state refers to: keep it when you change a mode. The server reads this folder at start.

```json
{
  "name": "Commander (EDH)",
  "game": "mtg",
  "life": 40,
  "sharedLife": false,
  "order": 10
}
```

A mode with a goal and without Magic parts:

```json
{
  "name": "Lorcana",
  "game": "other",
  "life": 0,
  "goal": 20,
  "steps": [1, null],
  "parts": { "cmd": false, "tax": false, "poison": false, "monarch": false, "initiative": false, "blessing": false, "attack": false, "drain": false },
  "order": 100
}
```

| Field | Required | Meaning |
|---|---|---|
| `name` | yes | Shown in the console and on the dashboard |
| `game` | no | Which group the mode is listed under: `mtg` Magic, `other` Other games. Without it: Your own |
| `life` | yes | Starting life, 0–9999. Below 1 needs a `goal` |
| `sharedLife` | no | `true`: team mates share one life total. Default `false` |
| `goal` | no | `null` or 1–9999: the first player (team with shared life) at this score or more wins. With a goal nobody is out at 0 life and life cannot go below 0. Default `null` |
| `steps` | no | The amounts of the life buttons, `[a, b]`, each 1–99, `0` or `null` for no such button. Both off means `[1, null]`; equal values count once. Default `[1, 5]` |
| `cmdLethal` | no | Damage from one commander that puts a player out, 1–99. Default 21 |
| `parts` | no | Which parts of a game are on, each `true`/`false`, default `true`: `cmd` (commander damage, partner), `tax`, `poison`, `monarch`, `initiative`, `blessing` (City's blessing), `counters` (own counters), `attack`, `drain` (Damage each opponent), `dice`, `concede`; default `false`: `energy`, `experience`, `dayNight`, `storm`, `planechase` (Planechase, a shared pile of planes; Magic only, needs the downloaded Magic cards). A part that is off is not shown, its events are refused and it does not count for elimination |
| `opts` | no | Further rules: `poisonOut` (1–99, default 10) and `poisonTeam` (1–99, default 15), poison counters that put a player or a team with shared life out; `taxStep` (1–20, default 2); `belowZero` (default `true`), life can go below 0; `confirmOut` (default `false`), a player is out only after confirming it; `matchTime` (0–600 minutes, default 0 = no limit); `bestOf` (1, 3 or 5, default 1) |
| `order` | no | Position in the list, smallest first. Default: after the others, by name |

Id: lowercase letters, digits and `-` only (not `custom`, not `own-<number>`: those are the game master's own modes, saved under **Ruleset**, at most 20). A file that is not valid is skipped with a warning
in the server output. "Custom life total" is always offered and needs no file.

To keep your own modes across updates, put them in a folder of your own and set `GAMEMODES_DIR`
(in a container: mount it, see [container.md](../docs/container.md#settings)).
