"use strict";
// The hidden stage view behind the NDI output: the output page drawn off screen (never shown, no taskbar
// button), each drawn frame handed on as BGRA bytes. The page is the same one the stage screen shows, so it
// follows the timer, messages and blackout by itself once it gets the app's state.
const { viewSizeFor } = require("./ndi-output");

// BrowserWindow is passed in (electron's), so this file loads without electron.
//   url, preload   the output page and the app's preload script
//   onFrame({data,width,height})   every drawn frame; data is a fresh Buffer each time
//   onWindow(win|null)             the window, so the app can send it state; null when it has closed
//   onLoaded()                     the page is ready for its first state
function createNdiView({ BrowserWindow, url, preload, width, height, fps, onFrame, onWindow = () => {}, onLoaded = () => {} }) {
  const want = { width, height };
  const win = new BrowserWindow({
    width, height, show: false, frame: false, useContentSize: true, skipTaskbar: true,
    title: "CallTime — NDI",
    backgroundColor: "#000000",
    webPreferences: {
      preload,
      contextIsolation: true,
      nodeIntegration: false,
      offscreen: true,
      backgroundThrottling: false,
    },
  });
  onWindow(win);
  let view = { width, height };
  win.webContents.setFrameRate(fps);
  win.webContents.on("paint", (_event, _dirty, image) => {
    const data = image.toBitmap(); // BGRA; a copy, so it stays valid while the NDI runtime sends it
    const size = image.getSize();
    if (!(size.width > 0 && size.height > 0)) return;
    // on a screen scaled to 125% or 150% the bitmap has more pixels than the size says
    const scale = Math.sqrt(data.length / 4 / (size.width * size.height)) || 1;
    const drawn = { width: Math.round(size.width * scale), height: Math.round(size.height * scale) };
    if (drawn.width * drawn.height * 4 !== data.length) return;
    const resize = viewSizeFor(want, drawn, view);
    if (resize) { view = resize; win.setContentSize(resize.width, resize.height); return; }
    onFrame({ data, width: drawn.width, height: drawn.height });
  });
  win.webContents.once("did-finish-load", onLoaded);
  win.loadURL(url);
  win.on("closed", () => onWindow(null));
  return {
    close() { if (!win.isDestroyed()) win.destroy(); },
    setFrameRate(rate) { if (!win.isDestroyed()) win.webContents.setFrameRate(rate); },
  };
}

module.exports = { createNdiView };
