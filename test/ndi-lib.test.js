// The NDI runtime (Processing.NDI.Lib.x64.dll, shipped in vendor\ndi) as CallTime calls it.
// Nothing here creates an NDI source: no test puts anything on the network.
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const os = require("node:os");
const { ndiRuntimeFile, frameFor, FRAME_LAYOUT, describeRuntime, openNdiSender } = require("../electron/ndi-lib");

const vendor = path.join(__dirname, "..", "vendor", "ndi");
const windows64 = process.platform === "win32" && process.arch === "x64";
// The runtime is NDI's own file and is not in the public repository: see "NDI output" in the README.
const haveRuntime = windows64 && fs.existsSync(path.join(vendor, "Processing.NDI.Lib.x64.dll"));
const noRuntime = !haveRuntime && "the NDI runtime is not in vendor\\ndi (see the README)";

test("the runtime and its licence text are in vendor\\ndi, where the installer takes them from", { skip: noRuntime }, () => {
  assert.equal(ndiRuntimeFile(vendor), path.join(vendor, "Processing.NDI.Lib.x64.dll"));
  assert.ok(fs.statSync(ndiRuntimeFile(vendor)).size > 10_000_000);
  assert.match(fs.readFileSync(path.join(vendor, "Processing.NDI.Lib.Licenses.txt"), "utf8"), /should be included with all distribution/);
});

test("the installer ships the runtime outside the app archive, with koffi's native part", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "package.json"), "utf8"));
  assert.deepEqual(pkg.build.extraResources, [{ from: "vendor/ndi", to: "ndi" }]);
  assert.ok(pkg.dependencies.koffi, "koffi is a runtime dependency");
  assert.ok(pkg.build.asarUnpack.some((p) => p.includes("koffi")), "native code can't load from inside the archive");
});

test("a frame is described to NDI as the SDK's NDIlib_video_frame_v2_t lays it out", () => {
  // 64-bit layout from Processing.NDI.structs.h: ints and a float, then 8-byte fields on 8-byte boundaries
  assert.deepEqual(FRAME_LAYOUT, {
    size: 72,
    xres: 0, yres: 4, FourCC: 8, frame_rate_N: 12, frame_rate_D: 16, picture_aspect_ratio: 20, frame_format_type: 24,
    timecode: 32, p_data: 40, line_stride_in_bytes: 48, p_metadata: 56, timestamp: 64,
  });
  const frame = frameFor({ width: 1920, height: 1080, fps: 25 }, 0x1122334455n);
  assert.equal(frame.xres, 1920);
  assert.equal(frame.yres, 1080);
  assert.equal(frame.FourCC, 0x58524742, "BGRX: four bytes a pixel, no transparency");
  assert.equal(Buffer.from([0x42, 0x47, 0x52, 0x58]).toString("latin1"), "BGRX");
  assert.deepEqual([frame.frame_rate_N, frame.frame_rate_D], [25000, 1000]);
  assert.equal(frame.picture_aspect_ratio, 1920 / 1080);
  assert.equal(frame.frame_format_type, 1, "progressive");
  assert.equal(frame.timecode, 0x7fffffffffffffffn, "NDI makes the timecode");
  assert.equal(frame.p_data, 0x1122334455n);
  assert.equal(frame.line_stride_in_bytes, 1920 * 4);
  assert.equal(frame.p_metadata, null);
});

test("koffi lays the frame out the same way (it is what actually builds the bytes)", { skip: !windows64 }, () => {
  const koffi = require("koffi");
  const { VideoFrame } = describeRuntime.types(koffi);
  assert.equal(koffi.sizeof(VideoFrame), FRAME_LAYOUT.size);
  for (const [field, offset] of Object.entries(FRAME_LAYOUT)) {
    if (field !== "size") assert.equal(koffi.offsetof(VideoFrame, field), offset, field);
  }
});

test("no runtime where it should be: a reason a person can act on, not a crash", () => {
  const empty = fs.mkdtempSync(path.join(os.tmpdir(), "ct-ndi-"));
  assert.throws(() => openNdiSender("CallTime", empty), /NDI runtime is missing.*reinstall CallTime/i);
});

test("the shipped runtime loads and says which NDI it is", { skip: noRuntime }, () => {
  const info = describeRuntime(vendor);
  assert.match(info.version, /NDI/i);
  assert.equal(info.ok, true, "this processor can run NDI");
});
