"use strict";
// NDI output: the stage picture as an NDI source on the network, with or without a stage screen open.
// Pure (no electron, no NDI): main.js hands in the two things this owns the life of.
//   openSender(name)  → { send({data,width,height,fps}) → Promise, receiverCount() → number, close() }
//                       throws with a message a person can read when NDI can't be used on this computer
//   createView({width,height,fps,onFrame}) → { close(), setFrameRate(fps) }
//                       a hidden copy of the stage output; calls onFrame({data,width,height}) for each drawn frame
// One frame is on its way at a time. The runtime reads the frame's bytes on another thread while it sends,
// so the sender is closed only after that frame is out.
// While nobody is receiving, one frame a second goes out: the runtime keeps the last frame for whoever
// connects next, so it must not be stale, but compressing 25 a second for nobody is wasted work.

const NDI_NAME = "CallTime"; // NDI shows it as "PC-NAME (CallTime)"
const NDI_SIZE = { width: 1920, height: 1080 };
const NDI_FRAME_RATES = [25, 30, 50, 60];
const DEFAULT_FPS = 25;
const RECEIVERS_EVERY_MS = 1000;
const IDLE_FRAME_EVERY_MS = 1000;

function ndiFrameRate(value) {
  const n = Number(value);
  return NDI_FRAME_RATES.includes(n) ? n : DEFAULT_FPS;
}

// The hidden view is sized in the screen's own units, so on a screen scaled to 150% a 1920x1080 view draws
// 2880x1620 pixels. Returns the view size that makes the drawn picture `want`, or null to leave it alone.
function viewSizeFor(want, drawn, view) {
  if (!(drawn.width > 0 && drawn.height > 0)) return null;
  if (drawn.width === want.width && drawn.height === want.height) return null;
  const scale = drawn.width / view.width;
  if (!(scale > 0)) return null;
  const size = { width: Math.round(want.width / scale), height: Math.round(want.height / scale) };
  return size.width === view.width && size.height === view.height ? null : size;
}

function createNdiOutput({ openSender, createView, setInterval: every = setInterval, clearInterval: cancel = clearInterval, onChange = () => {}, now = Date.now }) {
  let on = false;
  let fps = DEFAULT_FPS;
  let error = null;
  let receivers = 0;
  let run = null; // { sender, view, latest, busy, closing, frameTimer, receiverTimer }

  function status() {
    return { on, sending: !!run, name: NDI_NAME, width: NDI_SIZE.width, height: NDI_SIZE.height, fps, receivers, error };
  }
  const changed = () => onChange(status());

  function sendLatest(r) {
    if (r.busy || r.closing || !r.latest) return;
    if (receivers === 0 && r.lastSentAt !== null && now() - r.lastSentAt < IDLE_FRAME_EVERY_MS) return;
    r.busy = true;
    r.lastSentAt = now();
    const frame = r.latest;
    let sent;
    try { sent = r.sender.send({ data: frame.data, width: frame.width, height: frame.height, fps }); } catch (e) { sent = Promise.reject(e); }
    Promise.resolve(sent).then(
      () => { if (error && run === r) { error = null; changed(); } },
      (e) => { if (run === r) { error = String((e && e.message) || e); changed(); } },
    ).then(() => {
      r.busy = false;
      if (r.closing) r.sender.close();
    });
  }

  function startFrames(r) {
    if (r.frameTimer != null) cancel(r.frameTimer);
    r.frameTimer = every(() => sendLatest(r), 1000 / fps);
  }

  function start() {
    let sender;
    try {
      sender = openSender(NDI_NAME);
    } catch (e) {
      error = String((e && e.message) || e);
      return;
    }
    const r = { sender, view: null, latest: null, busy: false, closing: false, lastSentAt: null, frameTimer: null, receiverTimer: null };
    const countReceivers = () => { try { return Number(sender.receiverCount()) || 0; } catch { return 0; } };
    receivers = countReceivers();
    r.view = createView({ width: NDI_SIZE.width, height: NDI_SIZE.height, fps, onFrame: (frame) => { if (!r.closing) r.latest = frame; } });
    startFrames(r);
    r.receiverTimer = every(() => {
      const n = countReceivers();
      if (n !== receivers) { receivers = n; changed(); }
    }, RECEIVERS_EVERY_MS);
    run = r;
    error = null;
  }

  function end() {
    const r = run;
    if (!r) return;
    run = null;
    r.closing = true;
    r.latest = null;
    cancel(r.frameTimer);
    cancel(r.receiverTimer);
    try { r.view.close(); } catch {}
    if (!r.busy) r.sender.close(); // otherwise sendLatest closes it when the frame on its way is out
    receivers = 0;
  }

  // Called with the app's settings at start and after every settings save.
  function apply(settings) {
    const wantOn = !!(settings && settings.ndiEnabled);
    const wantFps = ndiFrameRate(settings && settings.ndiFps);
    const before = JSON.stringify(status());
    if (!wantOn) {
      on = false;
      error = null;
      end();
    } else {
      const fpsChanged = wantFps !== fps;
      fps = wantFps;
      if (!on) { on = true; start(); }
      else if (run && fpsChanged) { run.view.setFrameRate(fps); startFrames(run); }
    }
    fps = wantFps;
    if (JSON.stringify(status()) !== before) changed();
  }

  // The app is quitting: let go of the runtime now. A frame still on its way keeps its bytes until it is out.
  function stop() {
    const r = run;
    on = false;
    end();
    if (r && r.busy) { /* closed by sendLatest when the frame is out */ }
  }

  return { apply, status, stop };
}

module.exports = { createNdiOutput, NDI_NAME, NDI_SIZE, NDI_FRAME_RATES, ndiFrameRate, viewSizeFor };
