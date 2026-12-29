# Protocol between a page and the game host

The game host (`mobile/host/`) runs on the phone that hosts the game. The pages talk to it with JSON arrays, one
array per message. On other phones these are WebSocket text messages on the path `/ws`. Inside the app they are plain
function calls (`window.parent.FortyfallHost.connect()`). The arrays are the same. The host side is
`mobile/host/hub.js`, the page side `mobile/client/socket.io.js`.

## Messages

| Direction | Message | Meaning |
|---|---|---|
| host to page | `["c", connId]` | Always the first message: the connection is accepted. `connId` is a string. |
| host to page | `["e", event, data]` | An event. `data` is `null` when there is none. |
| host to page | `["a", ackId, payload]` | The answer to an event, at most one per event. `payload` is `null` when there is none. |
| host to page | `["p"]` | The answer to a ping. |
| page to host | `["e", event, data, ackId]` | An event. `data` may be `null`. `ackId` is a whole number from 1 when the page wants an answer, otherwise `null`. |
| page to host | `["p"]` | A ping. |

An array from the page must have exactly the items shown. `["p", 1]` and `["e", "player:hello", null]` are not valid.

## Events

The events and their data are those of the server, see [Events](../docs/development.md#events). An answer is
`{ "ok": true, … }` or `{ "error": "err.code", "params": … }`. The app differs here:

| Event | In the app |
|---|---|
| `player:quick` | Does not exist. The start screen of the app sends `admin:quick` (`format`, `count`). |
| `admin:auth` | A page inside the app gets `{ "ok": true }` with any PIN that is not empty. Another phone always gets `{ "ok": false }`. |
| `admin:setupPin`, `admin:changePin` | `err.pinEnv` for the console in the app, `err.noAdmin` for everybody else. |
| `admin:log` | An empty log: `{ "ok": true, "text": "", "file": "", "cut": false }`. |
| `admin:claimCode` | `{ "ok": true, "url", "svg", "minutes": 10 }`. Errors: `err.noAdmin`, `err.playerNotFound`, and `err.notPossible` while no other phone can join. |
| `admin:settings` | The network name, the own address and the update check are ignored. |

The `state` event has the field `app: true`. The fields about the server's name, address, updates and PIN are there with
fixed values, because the console expects them.

## Errors and closing

- An event nobody handles is ignored and gets no answer.
- When the handler of an event fails, the page gets `{ "error": "err.invalid" }`. The connection stays open.
- The host closes the connection when a message is too large, is not valid JSON or is not one of the arrays above.
  This includes an event name that is not a string and an `ackId` that is neither `null` nor a whole number from 1.

## Limits

| What | Limit | Beyond it |
|---|---|---|
| Size of a message from a page | 65536 bytes of UTF-8 | The connection is closed. |
| Events of one connection | 20 per second, pings do not count | The event is dropped without an answer. |
| Connections from other phones | 32, pages inside the app do not count | The connection is closed before any message. |
| Messages that arrive while a connection is still being set up | 200 | The connection is closed. |

## What the page does

- It sends a ping every 5 seconds. After 12 seconds without any message it treats the connection as lost.
- It waits 5 seconds for `["c", connId]`.
- It reconnects after 0.5, 1, 2 and 3 seconds, then every 3 seconds.
- When the page becomes visible again and the last message is older than 5 seconds, it sends a ping and waits 3 seconds
  for a message.
- While it is offline it keeps up to 100 events and sends them after the next `["c", connId]`. When there are more, the
  oldest are dropped. Answers that were still open when the connection broke never come.

## The network part

The network part (LanHost) serves the pages to other phones and carries their messages. There are three:
`lanserver-android/`, `lanserver-ios/`, and `dev/lanhost.mjs` in Node.js for development. A LanHost knows nothing of the
content of the messages. It passes text on, and the host decides. All three follow the rules below.
`node mobile/conformance/run.mjs --url http://<ip>:<port>` checks a running one from outside (the game must be in the
lobby) and prints one line per rule.

### Pages

- GET and HEAD serve the files of the build's `lan/` folder and the routes under `lan` in `routes.json`. HEAD has no body.
- `/` redirects to `/play` with 302. Every other path gets 404. `/api/join-info` and `/healthz` do not exist here.
- Any other method gets 405 with `Allow: GET, HEAD`.
- Paths that try to leave the folder (`../`, `%2e%2e`, `%2f`, a backslash, a null byte, a double slash) get 404 or 400,
  never a file.
- Every answer to a page request has the Content-Security-Policy, X-Content-Type-Options, X-Frame-Options and
  Referrer-Policy of `server/http.js`.
- Files have `Cache-Control: no-cache`, fonts `public, max-age=2592000, immutable`.

### Host and Origin

- The Host header must be an IP address, `localhost` or a name ending in `.local`, with or without a port. Any other
  name gets 403. A missing Host header gets 400 or 403. This is true for pages and for `/ws`.
- A WebSocket needs an Origin header with the same host and port as the Host header, otherwise 403.

### WebSocket

- The only path is `/ws`. An upgrade on another path never succeeds.
- With 32 phones connected, the next one gets 503. A broken handshake gets 400 and does not use up a place.
- Messages keep their order in both directions.

| The LanHost closes when | Code |
|---|---|
| a message is binary | 1003 |
| a message is larger than 65536 bytes | 1009 |
| the client breaks the WebSocket protocol | 1002 |
| the client does not read and more than 256 messages wait for it | the connection is cut |

A client that does not read must not slow down the others.

The native LanHosts have a few more limits: text that is not valid UTF-8 closes with 1007, a message in more than 1024
fragments with 1009. They take 128 TCP connections at once, 16 KiB for the head of a request and 10 seconds to receive it.

### Between the LanHost and the app

The app calls the LanHost through the `LanHost` plugin. `shell/native.js` describes the calls and events.

| Call | Meaning |
|---|---|
| `start({ port, root })` | Serves the folder `root` and answers `{ port, addresses }`. Fails with the code `PERMISSION`, `NETWORK` or `PORT`. |
| `stop()` | Ends all connections and stops serving. |
| `send({ ids, text })` | Sends one text to several connections. |
| `close({ id })` | Closes one connection. |
| `keepAwake({ on })` | Keeps the screen on. |

| Event | Meaning |
|---|---|
| `open` `{ id }` | A phone has connected. |
| `message` `{ id, text }` | A message from this phone. |
| `close` `{ id }` | The connection has ended. |
| `stopped` `{ reason, message }` | The LanHost stopped without being asked. With the reason `system` the app starts it again when it is visible, with any other reason it shows a notice. |

### A LanHost in another language

`node mobile/conformance/bridge.mjs -- <program> [args]` runs the same checks against a command line program, with the
real game host behind it. The program gets `--port 0 --root <lan folder>` and speaks JSON, one object per line.

| Program writes to stdout | |
|---|---|
| `{"ev":"ready","port":n}` | once, within 60 seconds |
| `{"ev":"open","id":"…"}` | a client has connected |
| `{"ev":"message","id":"…","text":"…"}` | a message from it |
| `{"ev":"close","id":"…"}` | it is gone |

| Program reads from stdin | |
|---|---|
| `{"op":"send","id":"…","text":"…"}` | send this text |
| `{"op":"close","id":"…"}` | close this connection |
| `{"op":"stop"}` | end with exit code 0, within 10 seconds |

Everything else the program has to say goes to stderr.
