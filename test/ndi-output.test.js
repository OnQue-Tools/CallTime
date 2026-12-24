// NDI output: the stage picture sent to the network as an NDI source, with no stage screen needed.
// The manager under test owns the life of two things it is handed: an NDI sender (the NDI runtime) and a
// hidden view that draws the stage picture and reports each drawn frame. Both are stand-ins here.
const test = require("node:test");
const assert = require("node:assert/strict");
const { createNdiOutput, NDI_SIZE, NDI_FRAME_RATES, ndiFrameRate, viewSizeFor } = require("../electron/ndi-output");

// A stand-in for the rest of the app: fake clock, fake NDI runtime, fake hidden view.
function rig({ openFails = null, receivers = 1 } = {}) {
  const log = [];
  let clock = 0;
  const timers = new Map();
  let nextTimer = 1;
  const senders = [];
  const views = [];
  const changes = [];
  const out = createNdiOutput({
    openSender(name) {
      log.push(`open sender ${name}`);
      if (openFails) throw new Error(openFails);
      const sender = {
        name, sent: [], closed: false, pending: [], receivers, failNext: null,
        send(frame) {
          assert.equal(sender.closed, false, "a frame was sent to a closed sender");
          assert.equal(sender.pending.length, 0, "two frames were sent at once");
          sender.sent.push(frame);
          return new Promise((resolve, reject) => {
            sender.pending.push(() => {
              sender.pending.length = 0;
              if (sender.failNext) { const m = sender.failNext; sender.failNext = null; reject(new Error(m)); } else resolve();
            });
          });
        },
        receiverCount() { return sender.receivers; },
        close() { assert.equal(sender.pending.length, 0, "closed while a frame was still being sent"); sender.closed = true; log.push("close sender"); },
      };
      senders.push(sender);
      return sender;
    },
    createView(opts) {
      log.push(`open view ${opts.width}x${opts.height}@${opts.fps}`);
      const view = { opts, closed: false, fps: opts.fps, close() { view.closed = true; log.push("close view"); }, setFrameRate(fps) { view.fps = fps; } };
      views.push(view);
      return view;
    },
    setInterval(fn, ms) { const id = nextTimer++; timers.set(id, { fn, ms }); return id; },
    clearInterval(id) { timers.delete(id); },
    onChange(status) { changes.push(status); },
    now: () => clock,
  });
  // every timer with that period fires once, and that much time has passed
  const tick = (ms) => { clock += ms; for (const t of [...timers.values()]) if (t.ms === ms) t.fn(); };
  const settle = async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r)); };
  return { out, log, timers, senders, views, changes, tick, settle, wait: (ms) => { clock += ms; } };
}

const frame = (fill, width = 1920, height = 1080) => ({ data: Buffer.alloc(16, fill), width, height });

test("off until it is switched on: no sender, no hidden view, nothing running", () => {
  const r = rig();
  assert.deepEqual(r.out.status(), { on: false, sending: false, name: "CallTime", width: 1920, height: 1080, fps: 25, receivers: 0, error: null });
  r.out.apply({ ndiEnabled: false });
  assert.deepEqual(r.log, []);
  assert.equal(r.timers.size, 0);
});

test("switched on: an NDI source called CallTime, drawn at 1920x1080, 25 frames a second", () => {
  const r = rig();
  r.out.apply({ ndiEnabled: true });
  assert.deepEqual(r.log, ["open sender CallTime", "open view 1920x1080@25"]);
  assert.deepEqual(NDI_SIZE, { width: 1920, height: 1080 });
  assert.deepEqual(r.out.status(), { on: true, sending: true, name: "CallTime", width: 1920, height: 1080, fps: 25, receivers: 1, error: null });
  // applying the same settings again (every settings save does) starts nothing twice
  r.out.apply({ ndiEnabled: true });
  assert.equal(r.senders.length, 1);
  assert.equal(r.views.length, 1);
});

test("each drawn frame goes out, with its size and the frame rate", async () => {
  const r = rig();
  r.out.apply({ ndiEnabled: true, ndiFps: 30 });
  const first = frame(1);
  r.views[0].opts.onFrame(first);
  r.tick(1000 / 30);
  assert.equal(r.senders[0].sent.length, 1);
  assert.deepEqual(r.senders[0].sent[0], { data: first.data, width: 1920, height: 1080, fps: 30 });
});

test("a still picture keeps going out at the frame rate (a mixer must not see the source freeze or drop)", async () => {
  const r = rig();
  r.out.apply({ ndiEnabled: true });
  r.tick(40);
  assert.equal(r.senders[0].sent.length, 0, "nothing to send before the first drawn frame");
  const only = frame(7);
  r.views[0].opts.onFrame(only);
  for (let i = 0; i < 3; i++) { r.tick(40); r.senders[0].pending[0](); await r.settle(); }
  assert.equal(r.senders[0].sent.length, 3);
  assert.ok(r.senders[0].sent.every((f) => f.data === only.data));
});

test("a slow network never queues frames: while one is going out the next tick is skipped, then the newest goes", async () => {
  const r = rig();
  r.out.apply({ ndiEnabled: true });
  const a = frame(1), b = frame(2), c = frame(3);
  r.views[0].opts.onFrame(a);
  r.tick(40);
  r.views[0].opts.onFrame(b);
  r.tick(40);
  r.views[0].opts.onFrame(c);
  r.tick(40);
  assert.equal(r.senders[0].sent.length, 1, "still busy with the first");
  r.senders[0].pending[0]();
  await r.settle();
  r.tick(40);
  assert.equal(r.senders[0].sent.length, 2);
  assert.equal(r.senders[0].sent[1].data, c.data, "the frame in between was dropped");
});

test("nobody receiving: one frame a second keeps the source fresh, without the work of the full frame rate", async () => {
  const r = rig({ receivers: 0 });
  r.out.apply({ ndiEnabled: true });
  r.views[0].opts.onFrame(frame(1));
  const go = async () => { r.tick(40); if (r.senders[0].pending.length) { r.senders[0].pending[0](); await r.settle(); } };
  await go();
  assert.equal(r.senders[0].sent.length, 1, "the first frame goes at once: a mixer that connects sees a picture");
  for (let i = 0; i < 20; i++) await go(); // 800 ms more
  assert.equal(r.senders[0].sent.length, 1);
  for (let i = 0; i < 5; i++) await go(); // past one second
  assert.equal(r.senders[0].sent.length, 2);
  // someone connects: the full frame rate from the next check on
  r.senders[0].receivers = 1;
  r.tick(1000);
  const before = r.senders[0].sent.length;
  for (let i = 0; i < 5; i++) await go();
  assert.equal(r.senders[0].sent.length, before + 5);
});

test("switched off: the view closes at once, the sender only after the frame on its way is out", async () => {
  const r = rig();
  r.out.apply({ ndiEnabled: true });
  r.views[0].opts.onFrame(frame(1));
  r.tick(40);
  r.out.apply({ ndiEnabled: false });
  assert.equal(r.views[0].closed, true);
  assert.equal(r.senders[0].closed, false, "the NDI runtime is still using that frame");
  assert.equal(r.timers.size, 0);
  assert.equal(r.out.status().on, false);
  r.senders[0].pending[0]();
  await r.settle();
  assert.equal(r.senders[0].closed, true);
  // a frame the view drew late is ignored
  r.views[0].opts.onFrame(frame(2));
  assert.equal(r.senders[0].sent.length, 1);
});

test("off and straight on again makes a fresh sender and view", async () => {
  const r = rig();
  r.out.apply({ ndiEnabled: true });
  r.out.apply({ ndiEnabled: false });
  r.out.apply({ ndiEnabled: true });
  assert.equal(r.senders.length, 2);
  assert.equal(r.senders[0].closed, true);
  assert.equal(r.views.length, 2);
  assert.equal(r.out.status().sending, true);
});

test("NDI missing on this computer: it says why, opens no view, and tries again when switched on again", () => {
  const r = rig({ openFails: "The NDI runtime could not be loaded" });
  r.out.apply({ ndiEnabled: true });
  assert.deepEqual(r.log, ["open sender CallTime"]);
  assert.deepEqual(r.out.status(), { on: true, sending: false, name: "CallTime", width: 1920, height: 1080, fps: 25, receivers: 0, error: "The NDI runtime could not be loaded" });
  assert.equal(r.timers.size, 0);
  r.out.apply({ ndiEnabled: true }); // a settings save for something else does not hammer the runtime
  assert.equal(r.log.length, 1);
  r.out.apply({ ndiEnabled: false });
  assert.equal(r.out.status().error, null);
  r.out.apply({ ndiEnabled: true });
  assert.equal(r.log.length, 2);
});

test("a frame that fails to send is reported and the next ones still go", async () => {
  const r = rig();
  r.out.apply({ ndiEnabled: true });
  r.views[0].opts.onFrame(frame(1));
  r.senders[0].failNext = "send failed";
  r.tick(40);
  r.senders[0].pending[0]();
  await r.settle();
  assert.equal(r.out.status().error, "send failed");
  assert.equal(r.out.status().sending, true);
  r.tick(40);
  r.senders[0].pending[0]();
  await r.settle();
  assert.equal(r.senders[0].sent.length, 2);
  assert.equal(r.out.status().error, null, "cleared by the next frame that went out");
});

test("the frame rate can change while it runs, without dropping the source", () => {
  const r = rig();
  r.out.apply({ ndiEnabled: true, ndiFps: 25 });
  r.out.apply({ ndiEnabled: true, ndiFps: 50 });
  assert.equal(r.senders.length, 1, "same sender: receivers stay connected");
  assert.equal(r.views.length, 1);
  assert.equal(r.views[0].fps, 50);
  assert.deepEqual([...r.timers.values()].map((t) => t.ms).sort((a, b) => a - b), [20, 1000]);
  assert.equal(r.out.status().fps, 50);
});

test("only the frame rates a mixer expects; anything else is 25", () => {
  assert.deepEqual(NDI_FRAME_RATES, [25, 30, 50, 60]);
  assert.equal(ndiFrameRate(30), 30);
  assert.equal(ndiFrameRate("50"), 50);
  for (const bad of [undefined, null, 0, 24, 1000, "fast", NaN]) assert.equal(ndiFrameRate(bad), 25);
});

test("it counts who is receiving, and tells the window when that changes", () => {
  const r = rig({ receivers: 0 });
  r.out.apply({ ndiEnabled: true });
  assert.equal(r.out.status().receivers, 0);
  const before = r.changes.length;
  r.senders[0].receivers = 2;
  r.tick(1000);
  assert.equal(r.out.status().receivers, 2);
  assert.equal(r.changes.length, before + 1);
  assert.equal(r.changes[r.changes.length - 1].receivers, 2);
  r.tick(1000);
  assert.equal(r.changes.length, before + 1, "no news, no message");
});

test("the window hears about on, off and errors", () => {
  const r = rig();
  r.out.apply({ ndiEnabled: true });
  r.out.apply({ ndiEnabled: false });
  assert.deepEqual(r.changes.map((s) => [s.on, s.sending]), [[true, true], [false, false]]);
});

test("stop (the app is quitting) closes everything, whatever the settings say", async () => {
  const r = rig();
  r.out.apply({ ndiEnabled: true });
  r.out.stop();
  assert.equal(r.views[0].closed, true);
  assert.equal(r.senders[0].closed, true);
  assert.equal(r.timers.size, 0);
});

test("a screen scaled to 150% draws the hidden view too big: the view is made smaller so the picture is 1920x1080 again", () => {
  // asked for 1920x1080, drew 2880x1620 → ask for 1280x720
  assert.deepEqual(viewSizeFor({ width: 1920, height: 1080 }, { width: 2880, height: 1620 }, { width: 1920, height: 1080 }), { width: 1280, height: 720 });
  // 125%
  assert.deepEqual(viewSizeFor({ width: 1920, height: 1080 }, { width: 2400, height: 1350 }, { width: 1920, height: 1080 }), { width: 1536, height: 864 });
  // already right: leave it
  assert.equal(viewSizeFor({ width: 1920, height: 1080 }, { width: 1920, height: 1080 }, { width: 1920, height: 1080 }), null);
  assert.equal(viewSizeFor({ width: 1920, height: 1080 }, { width: 1920, height: 1080 }, { width: 1280, height: 720 }), null);
  // nonsense in: leave it
  assert.equal(viewSizeFor({ width: 1920, height: 1080 }, { width: 0, height: 0 }, { width: 1920, height: 1080 }), null);
});
