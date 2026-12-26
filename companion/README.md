# CallTime module for Bitfocus Companion

Control CallTime from a Stream Deck with [Bitfocus Companion](https://bitfocus.io/companion): start,
pause and reset the timer, set and adjust the time, flash messages, blackout, and the time and progress
colour on a button.

- **File:** [`onque-calltime-1.0.0.tgz`](https://github.com/OnQue-Tools/CallTime/raw/main/companion/onque-calltime-1.0.0.tgz) (module 1.0.0)
- **For:** CallTime 1.4.2 and Companion 4.3 or newer
- **SHA-256:** `b0013c1226b32d7808ef92d623aa9806daae3f71de5091eef67f11cd2e425777`

## Import it in Companion

1. Download `onque-calltime-1.0.0.tgz`. Leave it as it is, do not unpack it.
2. In Companion, open **Modules**, click **Import module package** and pick the file.
3. Open **Connections** and add **OnQue CallTime**. Enter CallTime's IP address (`127.0.0.1` when
   Companion runs on the same computer) and the port (`7788`).

In CallTime, open **Settings** and make sure the **Remote Control (Bitfocus Companion)** switch is on.
The address and port to enter are shown there.

The connection turns green once it is talking to CallTime. Ready-made buttons are under **Presets**,
and the connection's help page in Companion lists every action, feedback and variable.

## Source

The module's source and licence (MIT) are at
[OnQue-Tools/companion-module-onque-calltime](https://github.com/OnQue-Tools/companion-module-onque-calltime).
