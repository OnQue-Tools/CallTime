# companion-module-onque-calltime

> **Looking for the module to install?** It is in [`../companion`](../companion). This folder is the copy
> kept next to CallTime's source. The packaged module, 1.0.0, is built from
> [OnQue-Tools/companion-module-onque-calltime](https://github.com/OnQue-Tools/companion-module-onque-calltime).

[Bitfocus Companion](https://bitfocus.io/companion) module for the **OnQue CallTime** stage timer in this repository.

CallTime exposes a small TCP API (newline-delimited JSON, default port 7788, see `electron/main.js`). This module
connects to it and provides actions, feedbacks, variables and presets for Stream Deck and other Companion surfaces.
User documentation lives in [companion/HELP.md](companion/HELP.md).

## Protocol

Every line is one JSON object.

CallTime → client (on connect and whenever anything changes):

```json
{"type":"state","timer":{"phase":"running","durationMs":300000,"remainingMs":123400,"overtimeMs":0,"label":"ד״ר כהן"},
 "flash":null,"blackout":false,
 "presets":[{"id":"…","text":"Wrap up","color":"red","durationSec":5}],
 "quickPresets":[{"label":"5 min","ms":300000}],"overtimeEnabled":true,
 "machine":{"id":"3f1c7a52-…","name":"STAGE-PC"}}
```

`timer.label` is the text shown under the clock (`""` when none; may be Hebrew). `machine` identifies this
CallTime: `id` is generated once and saved in its settings file, `name` is `machineName` from that file if set,
else the PC's host name. Both were added for OnQue Room Control; clients should ignore fields they do not know
(this module does).

Client → CallTime (answered with `{"type":"ok"}` or `{"type":"error","message":"…"}`):

| Command | Fields |
| --- | --- |
| `{"cmd":"status"}` | — (answered with a `state` line) |
| `{"cmd":"start"}` / `"pause"` / `"toggle"` / `"reset"` | — |
| `{"cmd":"set"}` | `duration`: `"05:00"`, `"1:05:00"`, `"5m30s"`, `"7"` (minutes) or `seconds`: number; optional `start: true`; optional `label` (text under the clock) |
| `{"cmd":"adjust"}` | `seconds` and/or `minutes` (negative to remove time) |
| `{"cmd":"flash"}` | `text`, `color` (`"white"` / `"red"`), `seconds` |
| `{"cmd":"flashPreset"}` | `id` or 1-based `index` of a flash message; optional `color` override |
| `{"cmd":"blackout"}` | `state`: `true` / `false` / `"toggle"` (default toggle) |

### Discovery beacon (UDP 8761)

CallTime also announces itself every 3 s with a send-only UDP datagram to port 8761 (255.255.255.255 and each
local /24 broadcast), so OnQue Room Control can find it:

```json
{"ct":1,"id":"3f1c7a52-…","name":"STAGE-PC","remote":true,"port":7788,"v":"1.1.2"}
```

`remote` is the Remote Control switch in Settings; `port` is present only while the TCP server is listening (so
"switch off" and "port in use" both show as no `port`). `id`/`name` match the state line's `machine`. CallTime
never listens on 8761, and SlideQueue's discovery on the same port ignores these datagrams (no `"sq"` key).

## Remote control / Bitfocus Companion

CallTime listens on TCP port **7788** (configurable under Settings → Remote Control) and speaks newline-delimited
JSON, so Stream Decks and other tools can start/pause/reset the timer, set or adjust the time, flash messages and
blackout the output. A ready-made [Bitfocus Companion](https://bitfocus.io/companion) module lives in
[`companion-module/`](companion-module/README.md), which also documents the protocol.

## Development

Requires Node 22 or newer.

```bash
cd companion-module
npm install
npm test            # smoke test of the definitions and protocol parsing (no Companion needed)
```

To run it inside Companion without packaging: in the Companion launcher, set **Developer modules path** to a folder
that contains this `companion-module` directory (after `npm install`), then add the connection in the web UI.

## Packaging for distribution

`companion-module-build` (from `@companion-module/tools`) needs Yarn 4:

```bash
corepack enable
yarn install
yarn package        # writes pkg/ and onque-calltime-1.0.0.tgz
```

The `.tgz` can be imported in Companion under **Modules → Import module**.
