"use strict";
// The NDI runtime, called through koffi. The runtime (Processing.NDI.Lib.x64.dll, NDI 6) ships with the app,
// so nothing has to be installed on the PC. Only what a video sender needs is declared here.
// Layout and constants are from the NDI SDK headers (Processing.NDI.structs.h, Processing.NDI.Send.h).
const path = require("path");
const fs = require("fs");

const FOURCC_BGRX = 0x58524742; // 'B','G','R','X': four bytes a pixel, the fourth ignored (no transparency)
const FRAME_PROGRESSIVE = 1;    // NDIlib_frame_format_type_progressive
const TIMECODE_SYNTHESIZE = 0x7fffffffffffffffn; // NDIlib_send_timecode_synthesize (INT64_MAX): NDI makes it

// NDIlib_video_frame_v2_t on a 64-bit system. The test checks koffi agrees.
const FRAME_LAYOUT = {
  size: 72,
  xres: 0, yres: 4, FourCC: 8, frame_rate_N: 12, frame_rate_D: 16, picture_aspect_ratio: 20, frame_format_type: 24,
  timecode: 32, p_data: 40, line_stride_in_bytes: 48, p_metadata: 56, timestamp: 64,
};

function ndiRuntimeFile(dir) {
  if (process.platform !== "win32" || process.arch !== "x64") throw new Error("NDI output works on 64-bit Windows only for now");
  return path.join(dir, "Processing.NDI.Lib.x64.dll");
}

// The frame as NDI wants it described. `address` is where the BGRX bytes are (koffi.address(buffer)).
function frameFor({ width, height, fps }, address) {
  return {
    xres: width,
    yres: height,
    FourCC: FOURCC_BGRX,
    frame_rate_N: fps * 1000,
    frame_rate_D: 1000,
    picture_aspect_ratio: width / height,
    frame_format_type: FRAME_PROGRESSIVE,
    timecode: TIMECODE_SYNTHESIZE,
    p_data: address,
    line_stride_in_bytes: width * 4,
    p_metadata: null,
    timestamp: 0n,
  };
}

function types(koffi) {
  // koffi keeps type names for the life of the process: define once
  if (!types.made) {
    types.made = {
      CreateSettings: koffi.struct("NDIlib_send_create_t", {
        p_ndi_name: "const char *",
        p_groups: "const char *",
        clock_video: "bool",
        clock_audio: "bool",
      }),
      VideoFrame: koffi.struct("NDIlib_video_frame_v2_t", {
        xres: "int",
        yres: "int",
        FourCC: "int",
        frame_rate_N: "int",
        frame_rate_D: "int",
        picture_aspect_ratio: "float",
        frame_format_type: "int",
        timecode: "int64_t",
        p_data: "uint8_t *",
        line_stride_in_bytes: "int", // a union with data_size_in_bytes in the header; same place, same size
        p_metadata: "const char *",
        timestamp: "int64_t",
      }),
    };
  }
  return types.made;
}

let loaded = null; // { koffi, fns } once the runtime is in memory; it stays for the life of the app

function load(dir) {
  if (loaded) return loaded;
  const file = ndiRuntimeFile(dir);
  if (!fs.existsSync(file)) throw new Error(`The NDI runtime is missing (${file}). Reinstall CallTime to put it back.`);
  let koffi;
  try { koffi = require("koffi"); } catch (e) { throw new Error(`NDI can't be used on this computer: ${(e && e.message) || e}`); }
  types(koffi);
  let lib;
  try { lib = koffi.load(file); } catch (e) { throw new Error(`The NDI runtime could not be loaded: ${(e && e.message) || e}`); }
  const fns = {
    initialize: lib.func("bool NDIlib_initialize()"),
    version: lib.func("const char *NDIlib_version()"),
    sendCreate: lib.func("void *NDIlib_send_create(const NDIlib_send_create_t *settings)"),
    sendDestroy: lib.func("void NDIlib_send_destroy(void *instance)"),
    sendVideo: lib.func("void NDIlib_send_send_video_v2(void *instance, const NDIlib_video_frame_v2_t *frame)"),
    connections: lib.func("int NDIlib_send_get_no_connections(void *instance, uint32_t timeout_in_ms)"),
  };
  const ok = !!fns.initialize();
  loaded = { koffi, fns, ok, version: String(fns.version() || "") };
  return loaded;
}

// Which NDI this is, and whether this processor can run it. Puts nothing on the network.
function describeRuntime(dir) {
  const { ok, version } = load(dir);
  return { ok, version };
}
describeRuntime.types = types;

// An NDI source on the network. `name` is the part after the PC's name: "HALL-A (CallTime)".
//   send({data,width,height,fps}) → Promise: the frame goes out on a worker thread, so the timer never waits for
//   the network; `data` must stay untouched until the promise settles (the caller keeps it, see ndi-output.js)
function openNdiSender(name, dir) {
  const { koffi, fns, ok } = load(dir);
  if (!ok) throw new Error("This computer's processor can't run NDI");
  // clock_video off: frames are paced by ndi-output.js's own timer, and a send never blocks to wait for its slot
  const instance = fns.sendCreate({ p_ndi_name: name, p_groups: null, clock_video: false, clock_audio: false });
  if (!instance) throw new Error("NDI could not start the source");
  let open = true;
  return {
    send({ data, width, height, fps }) {
      return new Promise((resolve, reject) => {
        if (!open) { reject(new Error("The NDI source is closed")); return; }
        if (!Buffer.isBuffer(data) || data.length < width * height * 4) { reject(new Error("The frame is smaller than its size says")); return; }
        const frame = frameFor({ width, height, fps }, koffi.address(data));
        fns.sendVideo.async(instance, frame, (err) => {
          void data; // held until here so its bytes stay put while the runtime reads them
          if (err) reject(err); else resolve();
        });
      });
    },
    receiverCount() { return open ? fns.connections(instance, 0) : 0; },
    close() {
      if (!open) return;
      open = false;
      fns.sendDestroy(instance);
    },
  };
}

module.exports = { openNdiSender, describeRuntime, ndiRuntimeFile, frameFor, FRAME_LAYOUT };
