"use strict";
// A hand-run check, not part of `npm test`: does a picture sent through CallTime's own NDI sender
// (electron/ndi-lib.js) arrive in an NDI receiver on this same computer?
//
//   node scripts/ndi-loopback.js        (on a Mac:  ./mac_build.sh ndi  from the PC)
//
// It puts an NDI source named "<COMPUTER> (CallTime loopback check)" on the network for a few seconds,
// finds it, receives one frame and compares its size and colour. It opens no window.
// Exit code 0: the picture arrived. 1: it did not, with the step that failed.
const path = require("path");
const os = require("os");
const koffi = require("koffi");
const { openNdiSender, ndiRuntimeFile, describeRuntime } = require("../electron/ndi-lib");

const NAME = "CallTime loopback check";
const W = 320, H = 180, FPS = 25;
const COLOUR = { b: 40, g: 200, r: 90 };
const FIND_MS = 15000, FRAME_MS = 15000;
const TOLERANCE = 12; // NDI compresses the picture: the colour comes back close, not identical

const call = (fn, ...args) => new Promise((resolve, reject) => fn.async(...args, (err, res) => (err ? reject(err) : resolve(res))));

async function main() {
  const dir = path.join(__dirname, "..", "vendor", "ndi");
  const file = ndiRuntimeFile(dir);
  console.log(`runtime   ${file}`);
  console.log(`version   ${describeRuntime(dir).version}`);

  const sender = openNdiSender(NAME, dir);
  const data = Buffer.alloc(W * H * 4);
  for (let i = 0; i < data.length; i += 4) { data[i] = COLOUR.b; data[i + 1] = COLOUR.g; data[i + 2] = COLOUR.r; data[i + 3] = 255; }
  let sent = 0, busy = false;
  const pump = setInterval(() => {
    if (busy) return;
    busy = true;
    sender.send({ data, width: W, height: H, fps: FPS }).then(() => { sent += 1; }, (e) => console.log(`send failed: ${e.message}`)).finally(() => { busy = false; });
  }, 1000 / FPS);

  const lib = koffi.load(file);
  const Source = koffi.struct("LoopSource", { p_ndi_name: "const char *", p_url_address: "const char *" });
  koffi.struct("LoopFindCreate", { show_local_sources: "bool", p_groups: "const char *", p_extra_ips: "const char *" });
  koffi.struct("LoopRecvCreate", {
    source_to_connect_to: Source, color_format: "int", bandwidth: "int", allow_video_fields: "bool", p_ndi_recv_name: "const char *",
  });
  koffi.struct("LoopFrame", {
    xres: "int", yres: "int", FourCC: "int", frame_rate_N: "int", frame_rate_D: "int", picture_aspect_ratio: "float",
    frame_format_type: "int", timecode: "int64_t", p_data: "void *", line_stride_in_bytes: "int", p_metadata: "const char *",
    timestamp: "int64_t",
  });
  const findCreate = lib.func("void *NDIlib_find_create_v2(const LoopFindCreate *settings)");
  const findWait = lib.func("bool NDIlib_find_wait_for_sources(void *instance, uint32_t ms)");
  const findSources = lib.func("void *NDIlib_find_get_current_sources(void *instance, _Out_ uint32_t *count)");
  const findDestroy = lib.func("void NDIlib_find_destroy(void *instance)");
  const recvCreate = lib.func("void *NDIlib_recv_create_v3(const LoopRecvCreate *settings)");
  const recvCapture = lib.func("int NDIlib_recv_capture_v2(void *instance, _Out_ LoopFrame *video, void *audio, void *meta, uint32_t ms)");
  const recvFree = lib.func("void NDIlib_recv_free_video_v2(void *instance, const LoopFrame *video)");
  const recvDestroy = lib.func("void NDIlib_recv_destroy(void *instance)");

  let finder = null, receiver = null, failed = null;
  try {
    finder = findCreate({ show_local_sources: true, p_groups: null, p_extra_ips: null });
    if (!finder) throw new Error("NDI could not start looking for sources");
    let found = null;
    for (const until = Date.now() + FIND_MS; !found && Date.now() < until;) {
      await call(findWait, finder, 1000);
      const count = [0];
      const list = findSources(finder, count);
      const sources = count[0] ? koffi.decode(list, koffi.array(Source, count[0])) : [];
      found = sources.find((s) => String(s.p_ndi_name).endsWith(`(${NAME})`)) || null;
    }
    if (!found) throw new Error(`the source was not found on this computer within ${FIND_MS / 1000} s`);
    console.log(`found     ${found.p_ndi_name}   at ${found.p_url_address}`);
    console.log(`CallTime would show   ${os.hostname().toUpperCase()} (${NAME})`);

    // colour format 0: BGRX/BGRA, bandwidth 100: the full picture
    receiver = recvCreate({ source_to_connect_to: found, color_format: 0, bandwidth: 100, allow_video_fields: false, p_ndi_recv_name: "CallTime loopback receiver" });
    if (!receiver) throw new Error("NDI could not start a receiver");
    let frame = null;
    for (const until = Date.now() + FRAME_MS; !frame && Date.now() < until;) {
      const got = {};
      const kind = await call(recvCapture, receiver, got, null, null, 1000);
      if (kind === 1) frame = got; // NDIlib_frame_type_video
    }
    if (!frame) throw new Error(`no picture arrived within ${FRAME_MS / 1000} s (frames sent: ${sent})`);
    const at = Math.floor(frame.yres / 2) * frame.line_stride_in_bytes + Math.floor(frame.xres / 2) * 4;
    const px = Array.from(koffi.decode(frame.p_data, at, koffi.array("uint8_t", 4)));
    const fourcc = Buffer.from([frame.FourCC & 255, (frame.FourCC >> 8) & 255, (frame.FourCC >> 16) & 255, (frame.FourCC >> 24) & 255]).toString("latin1");
    console.log(`received  ${frame.xres}x${frame.yres} ${fourcc} ${frame.frame_rate_N}/${frame.frame_rate_D} fps, middle pixel B,G,R = ${px.slice(0, 3).join(",")} (sent ${COLOUR.b},${COLOUR.g},${COLOUR.r})`);
    console.log(`receivers the sender counts: ${sender.receiverCount()}   frames sent: ${sent}`);
    recvFree(receiver, frame);
    if (frame.xres !== W || frame.yres !== H) throw new Error("the picture arrived with another size");
    const off = Math.max(Math.abs(px[0] - COLOUR.b), Math.abs(px[1] - COLOUR.g), Math.abs(px[2] - COLOUR.r));
    if (off > TOLERANCE) throw new Error(`the colour is off by ${off}`);
  } catch (e) {
    failed = e;
  } finally {
    clearInterval(pump);
    if (receiver) recvDestroy(receiver);
    if (finder) findDestroy(finder);
    await new Promise((r) => setTimeout(r, 200)); // a frame may still be on its way
    sender.close();
  }
  if (failed) { console.log(`FAILED    ${failed.message}`); process.exit(1); }
  console.log("OK        the picture CallTime sent arrived in an NDI receiver on this computer");
}

main().catch((e) => { console.log(`FAILED    ${(e && e.message) || e}`); process.exit(1); });
