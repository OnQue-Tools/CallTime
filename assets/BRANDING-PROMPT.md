# CallTime — Logo & Branding Implementation Prompt

## What to do

Rename the app from "OnQue Stage Timer" to **CallTime** and wire in the logo assets.

---

## 1. Copy assets into the project

Copy all files from this folder into `assets/` at the root of the project:

```
assets/
  logo-icon.svg       ← standalone clock mark (square, dark bg)
  logo-lockup.svg     ← icon + CALL TIME wordmark (dark bg)
  logo-header.svg     ← small inline mark for the app header (no bg, transparent)
  icon.icns           ← macOS app icon
  icon.ico            ← Windows app icon
  icon.png            ← Linux app icon (512px)
  icon-16.png
  icon-32.png
  icon-48.png
  icon-64.png
  icon-128.png
  icon-256.png
  icon-512.png
  icon-1024.png
```

---

## 2. package.json

Update these fields:

```json
{
  "name": "calltime",
  "description": "CallTime — stage countdown timer for live events",
  "build": {
    "appId": "io.onque.calltime",
    "productName": "CallTime",
    "mac": { "icon": "assets/icon.icns" },
    "win": { "icon": "assets/icon.ico" },
    "linux": { "icon": "assets/icon.png" }
  }
}
```

---

## 3. electron/main.js

Replace the two window titles:

```js
// Control window
title: "CallTime — Control"

// Output window  
title: "CallTime — Output"
```

Also rename the settings file so it doesn't conflict with the old one:
```js
const DATA_PATH = path.join(app.getPath("userData"), "calltime-settings.json");
```

---

## 4. HTML entry points

In both `src/control/index.html` and `src/output/index.html`:

```html
<title>CallTime</title>
```

---

## 5. ControlApp.tsx — replace the header wordmark

Find the top bar `<div>` that currently renders the "OnQue" + "Stage Timer" text and replace it with the inline SVG logo.

Replace this block:
```tsx
<div style={{ display:"flex", flexDirection:"column", gap:2 }}>
  <span style={{ fontSize:11, fontWeight:900, letterSpacing:"0.10em", textTransform:"uppercase", opacity:0.40 }}>OnQue</span>
  <span style={{ fontSize:15, fontWeight:900, letterSpacing:"0.02em" }}>Stage Timer</span>
</div>
```

With this inline SVG (the header mark — transparent bg, scales to fit):
```tsx
<svg width="120" height="36" viewBox="0 0 200 44" xmlns="http://www.w3.org/2000/svg">
  {/* White half of clock */}
  <path d="M22 2 A20 20 0 0 1 22 42" fill="none" stroke="white" strokeWidth="4" strokeLinecap="butt"/>
  {/* Red half of clock */}
  <path d="M22 42 A20 20 0 0 1 22 2" fill="none" stroke="#E24B4A" strokeWidth="4" strokeLinecap="butt"/>
  {/* Clock hand */}
  <line x1="22" y1="22" x2="22" y2="8" stroke="white" strokeWidth="2.5" strokeLinecap="round"/>
  <circle cx="22" cy="22" r="3" fill="white"/>
  {/* CALL bold */}
  <text x="52" y="17" fontFamily="system-ui,-apple-system,sans-serif" fontSize="18" fontWeight="700" letterSpacing="-0.3" fill="white">CALL</text>
  {/* TIME light */}
  <text x="52" y="38" fontFamily="system-ui,-apple-system,sans-serif" fontSize="18" fontWeight="300" letterSpacing="0.5" fill="white">TIME</text>
</svg>
```

---

## Logo files reference

| File | Use |
|---|---|
| `logo-header.svg` | App header (inline SVG as above, or `<img src>`) |
| `logo-icon.svg` | Standalone mark — splash screen, about dialog, dock icon fallback |
| `logo-lockup.svg` | Marketing, README, about window |
| `icon.icns` | electron-builder macOS |
| `icon.ico` | electron-builder Windows |
| `icon.png` | electron-builder Linux |
| `icon-{n}.png` | Any place needing a specific pixel size |

---

## Brand colors

| Token | Value | Use |
|---|---|---|
| Red | `#E24B4A` | Overtime arc, flash messages, accents |
| White | `#FFFFFF` | Countdown arc, primary text on dark |
| Dark bg | `#0d0d0d` | App background, icon background |

These are already used throughout the app — no other changes needed to colors.
