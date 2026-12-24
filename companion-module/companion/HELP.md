## OnQue CallTime

Controls the **OnQue CallTime** stage countdown timer over the network.

### Setup

1. In CallTime, open **Settings** (⚙). Under **Remote Control (Bitfocus Companion)** make sure the switch is on
   and note the IP address and port shown (default port **7788**).
2. In Companion, add an **OnQue CallTime** connection and enter that IP address and port.
   If Companion runs on the same computer as CallTime, use `127.0.0.1`.
3. The connection turns green once it is talking to CallTime.

### Actions

- **Start / Resume**, **Pause**, **Start / Pause (toggle)**, **Reset**
- **Set duration** — `MM:SS`, `H:MM:SS`, `5m30s` or a number of minutes; optionally start right away
- **Adjust time** — add or remove seconds while the timer is idle, running or paused
- **Flash message** — show one of the flash messages configured in CallTime
- **Flash custom text** — show any text in white or red for a number of seconds
- **Quick flash** — a one-second full-screen white or red flash
- **Blackout** — turn the output black (on / off / toggle)

### Feedbacks

- **Timer phase** — idle, running, paused or finished (overtime)
- **Time remaining below** — true once the remaining time is at or under a threshold
- **Timer finished** — the countdown has reached zero
- **Progress colour** — colours the button like CallTime's progress bar (green → orange → yellow → red)
- **Flash message showing** — a flash message (any, or a specific one) is on the output
- **Blackout active**

### Variables

`$(calltime:time)` shows the remaining time, or `+MM:SS` once the timer is in overtime. Other variables give the
remaining, duration and overtime values in seconds, the phase, the blackout state, the flash text and the text of
each configured flash message. See the **Variables** tab of the connection for the full list.

### Presets

Ready-made buttons for start/pause, reset, ±1 / ±5 minutes, every quick duration configured in CallTime, every
flash message configured in CallTime, quick white/red flashes and blackout.

### Protocol

The module talks to CallTime over TCP using newline-delimited JSON. Any other software can use the same port — send
`{"cmd":"status"}` to get the current state, `{"cmd":"start"}`, `{"cmd":"set","duration":"05:00"}`,
`{"cmd":"flash","text":"Wrap up","color":"red","seconds":5}` and so on.
