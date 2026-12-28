import React, { useEffect, useRef, useState, useCallback, useMemo } from "react";
import type { AppSettings, FlashMessage, PresetMessage, RemoteTabState, RemoteCommandResult, PresetFireResult, BridgeMethod, QuickPreset, RemoteInfo, NdiStatus, StateSnapshot, TimerState } from "../../shared/types";
import { I18nCtx, useT, SECTION, LABEL, BTN_BASE, genId, fmtMs, parseDurationMs, msToInput } from "./ui";
import { t as i18nT, LANG_NAMES, LangCode } from "../../shared/i18n";
import { makeRemoteBridge, type PanelBridge } from "./tabBridge";
import { addMachine } from "./settingsOps";
import { flashTarget } from "./flashView";
import { FlashBar } from "./FlashBar";
import { MachineTabs, ShowPresetRow } from "./TabRows";
import { AddMachineDialog } from "./AddMachineDialog";
import { MachinesSection } from "./MachinesSection";
import { NdiSection } from "./NdiSection";
import { MacNetworkNote } from "./MacNetworkNote";
import { ShowPresetsSection } from "./ShowPresetsSection";
import callTimeIcon from "./calltime-icon.svg";

// ─── Bridge types ──────────────────────────────────────────────────────────────
interface ScreenInfo {
  id: number;
  label: string;
  bounds: { x: number; y: number; width: number; height: number };
  scaleFactor?: number;
  isPrimary: boolean;
}

declare global {
  interface Window {
    timerBridge: {
      loadSettings: () => Promise<StateSnapshot>;
      saveSettings: (s: AppSettings) => Promise<void>;
      pickLogo: () => Promise<{ dataUrl: string; path: string } | null>;
      setTimer: (opts: { durationMs: number; label: string }) => Promise<void>;
      adjustTimer: (opts: { deltaMs: number }) => Promise<void>;
      startTimer: () => Promise<void>;
      pauseTimer: () => Promise<void>;
      resetTimer: () => Promise<void>;
      triggerFlash: (p: PresetMessage) => Promise<void>;
      openOutput: (displayId?: number, width?: number, height?: number) => Promise<void>;
      listScreens: () => Promise<ScreenInfo[]>;
      listDisplays: () => Promise<ScreenInfo[]>;
      openOutputOnDisplay: (displayId: number) => Promise<void>;
      getOutputBounds: () => Promise<{ x: number; y: number; width: number; height: number }>;
      setOutputBounds: (bounds: { x: number; y: number; width: number; height: number }) => Promise<void>;
      blackoutOutput: () => Promise<boolean>;
      getRemoteInfo: () => Promise<RemoteInfo>;
      getNdiStatus: () => Promise<NdiStatus>;
      openNdiSite: () => Promise<void>;
      onNdiStatus: (cb: (status: NdiStatus) => void) => () => void;
      newMachineId: () => Promise<string>;
      onSnapshot: (cb: (snap: StateSnapshot) => void) => () => void;
      listRemoteTabs: () => Promise<RemoteTabState[]>;
      remoteCommand: (tabId: string, method: BridgeMethod, args: unknown[]) => Promise<RemoteCommandResult>;
      probeMachine: (host: string, port: number) => Promise<{ ok: boolean; message?: string }>;
      firePreset: (presetId: string) => Promise<PresetFireResult[]>;
      onRemoteTab: (cb: (tab: RemoteTabState) => void) => () => void;
    };
  }
}

// ─── Helpers ───────────────────────────────────────────────────────────────────

const DEFAULT_QUICK_PRESETS: QuickPreset[] = [
  { label: "1 min", ms: 60_000 }, { label: "2 min", ms: 120_000 },
  { label: "3 min", ms: 180_000 }, { label: "5 min", ms: 300_000 },
  { label: "10 min", ms: 600_000 }, { label: "15 min", ms: 900_000 },
  { label: "20 min", ms: 1_200_000 }, { label: "30 min", ms: 1_800_000 },
];

// Stand-in timer for a remote tab that has not sent its first state yet (its panel is not shown then).
const NO_TIMER: TimerState = { phase: "idle", durationMs: 0, remainingMs: 0, overtimeMs: 0, label: "", startedAt: null, pausedAt: null };

// ─── Style constants ───────────────────────────────────────────────────────────
const ROOT_STYLE: React.CSSProperties = {
  height: "100vh",
  display: "flex",
  flexDirection: "column",
  background: "linear-gradient(180deg,#080808,#0c0c0c)",
  color: "rgba(255,255,255,0.92)",
  fontFamily: "system-ui,-apple-system,Segoe UI,Roboto,Arial,sans-serif",
  fontSize: 14,
  overflow: "hidden",
};

// ─── Sub-components ────────────────────────────────────────────────────────────

function Divider() {
  return <div style={{ height: 1, background: "rgba(255,255,255,0.06)", margin: "0 -16px" }} />;
}

function StatusDot({ phase }: { phase: string }) {
  const t = useT();
  const color = phase === "running" ? "#2ecc71" : phase === "paused" ? "#f1c40f" : phase === "done" ? "#e74c3c" : "rgba(255,255,255,0.25)";
  const label = phase === "running" ? t("status.live") : phase === "paused" ? t("status.paused") : phase === "done" ? t("status.done") : t("status.ready");
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11, fontWeight: 900, letterSpacing: "0.06em", textTransform: "uppercase" }}>
      <div style={{
        width: 8, height: 8, borderRadius: "50%", background: color,
        boxShadow: phase === "running" ? `0 0 8px ${color}` : "none",
        animation: phase === "running" ? "dotPulse 1.2s ease-in-out infinite" : "none",
      }} />
      <span style={{ opacity: 0.7 }}>{label}</span>
    </div>
  );
}

interface PresetCardProps {
  preset: PresetMessage;
  onChange: (p: PresetMessage) => void;
  onDelete: () => void;
  onTrigger: (color: "red" | "white") => void;
  liveFlash: FlashMessage | null; // the flash this card fired, while it is on stage
  initialEditing?: boolean;
  readOnly?: boolean; // send-only: no ✎, the card can never enter edit mode
}

export function PresetCard({ preset, onChange, onDelete, onTrigger, liveFlash, initialEditing, readOnly }: PresetCardProps) {
  const t = useT();
  const isFlashing = !!liveFlash;
  const [editing, setEditing] = useState(!readOnly && (initialEditing ?? false));
  const [draft, setDraft] = useState(preset);

  const save = () => { onChange(draft); setEditing(false); };
  const cancel = () => { setDraft(preset); setEditing(false); };

  return (
    <div style={{
      borderRadius: 12, border: `1px solid ${isFlashing ? "rgba(46,204,113,0.45)" : "rgba(255,255,255,0.09)"}`,
      background: isFlashing ? "rgba(46,204,113,0.08)" : "rgba(255,255,255,0.03)",
      padding: "10px 12px", transition: "all 200ms ease",
      position: "relative", overflow: "hidden",
    }}>
      {liveFlash && <FlashBar key={liveFlash.id} flash={liveFlash} />}
      {!editing ? (
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span dir="auto" style={{ flex: 1, fontWeight: 700, fontSize: 13, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {preset.text || <span style={{ opacity: 0.4 }}>{t("preset.noText")}</span>}
          </span>
          <span style={{ fontSize: 11, opacity: 0.45, fontWeight: 700, flexShrink: 0 }}>{preset.durationSec}s</span>
          {!readOnly && <button onClick={() => setEditing(true)} style={{ ...BTN_BASE, background: "transparent", border: "none", color: "rgba(255,255,255,0.80)", padding: "4px 6px", fontSize: 18 }} title="Edit">✎</button>}
          <button onClick={() => onTrigger("white")} style={{
            ...BTN_BASE, height: 56, padding: "0 18px", fontSize: 18,
            background: "rgba(255,255,255,0.08)", border: "1px solid rgba(255,255,255,0.28)",
            color: "rgba(255,255,255,0.95)", fontWeight: 900,
          }}>⚪</button>
          <button onClick={() => onTrigger("red")} style={{
            ...BTN_BASE, height: 56, padding: "0 18px", fontSize: 18,
            background: "rgba(231,76,60,0.12)", border: "1px solid rgba(231,76,60,0.45)",
            color: "rgba(255,255,255,0.95)", fontWeight: 900,
          }}>🔴</button>
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <input
            autoFocus
            dir="auto"
            value={draft.text}
            onChange={e => setDraft(d => ({ ...d, text: e.target.value }))}
            placeholder={t("input.message.placeholder")}
            maxLength={80}
            style={{ background: "rgba(255,255,255,0.07)", border: "1px solid rgba(255,255,255,0.18)", borderRadius: 8, color: "#fff", fontSize: 15, fontWeight: 700, padding: "12px 14px", outline: "none", width: "100%" }}
          />
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <div style={{ display: "flex", gap: 6 }}>
              {(["red", "white"] as const).map(c => (
                <button key={c} onClick={() => setDraft(d => ({ ...d, color: c }))} style={{
                  ...BTN_BASE, height: 44, padding: "0 14px", fontSize: 14,
                  background: draft.color === c ? (c === "red" ? "rgba(231,76,60,0.30)" : "rgba(255,255,255,0.18)") : "rgba(255,255,255,0.05)",
                  border: `1px solid ${draft.color === c ? (c === "red" ? "rgba(231,76,60,0.60)" : "rgba(255,255,255,0.40)") : "rgba(255,255,255,0.10)"}`,
                }}>
                  {c === "red" ? t("color.red") : t("color.white")}
                </button>
              ))}
            </div>
            <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, opacity: 0.70, fontWeight: 700, marginLeft: "auto" }}>
              {t("label.seconds")}
              <input
                type="number" min={1} max={60} value={draft.durationSec}
                onChange={e => setDraft(d => ({ ...d, durationSec: Math.max(1, parseInt(e.target.value) || 5) }))}
                style={{ width: 64, height: 44, background: "rgba(255,255,255,0.07)", border: "1px solid rgba(255,255,255,0.15)", borderRadius: 8, color: "#fff", fontSize: 14, fontWeight: 700, padding: "4px 8px", outline: "none", textAlign: "center" }}
              />
            </label>
          </div>
          <div style={{ display: "flex", gap: 6 }}>
            <button onClick={save} style={{ ...BTN_BASE, flex: 1, height: 44, background: "rgba(46,204,113,0.18)", border: "1px solid rgba(46,204,113,0.45)", color: "#fff" }}>{t("btn.save")}</button>
            <button onClick={cancel} style={{ ...BTN_BASE, flex: 1, height: 44, background: "rgba(255,255,255,0.05)", border: "1px solid rgba(255,255,255,0.12)", color: "rgba(255,255,255,0.65)" }}>{t("btn.cancel")}</button>
            <button onClick={onDelete} style={{ ...BTN_BASE, height: 44, padding: "0 16px", background: "rgba(231,76,60,0.12)", border: "1px solid rgba(231,76,60,0.30)", color: "rgba(231,76,60,0.90)" }}>{t("btn.delete")}</button>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Output Mapper Modal ───────────────────────────────────────────────────────

type MapperBounds = { x: number; y: number; width: number; height: number };

function OutputMapper({ displays, initialBounds, onApply, onClose }: {
  displays: ScreenInfo[];
  initialBounds: MapperBounds;
  onApply: (b: MapperBounds) => void;
  onClose: () => void;
}) {
  const t = useT();
  const canvasRef = useRef<HTMLDivElement>(null);
  const outputRef = useRef<MapperBounds>({ ...initialBounds });
  const posXRef = useRef<HTMLInputElement>(null);
  const posYRef = useRef<HTMLInputElement>(null);
  const posWRef = useRef<HTMLInputElement>(null);
  const posHRef = useRef<HTMLInputElement>(null);
  const zoomLabelRef = useRef<HTMLSpanElement>(null);
  const onApplyRef = useRef(onApply);
  useEffect(() => { onApplyRef.current = onApply; });

  // Inject CSS for dynamically-created DOM nodes inside the canvas
  useEffect(() => {
    const style = document.createElement("style");
    style.textContent = `
      .ct-disp{position:absolute;border:1px solid #3a4050;background:repeating-linear-gradient(45deg,#141820,#141820 4px,#191d26 4px,#191d26 8px);box-sizing:border-box;pointer-events:none}
      .ct-disp.primary{border-color:#4a5168}
      .ct-disp-lbl{position:absolute;top:5px;left:7px;font-size:11px;color:rgba(255,255,255,0.38);font-family:'Courier New',monospace;pointer-events:none;letter-spacing:.04em;font-weight:600}
      .ct-rect{position:absolute;border:2px solid #00e5a0;background:rgba(0,229,160,0.16);box-sizing:border-box;cursor:move;box-shadow:0 0 0 1px rgba(0,0,0,0.4),0 4px 12px rgba(0,229,160,0.28)}
      .ct-rect::after{content:'OUTPUT';position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);font-size:11px;font-weight:800;color:#00e5a0;letter-spacing:.12em;pointer-events:none;text-shadow:0 1px 3px rgba(0,0,0,.95)}
      .ct-handle{position:absolute;width:14px;height:14px;background:#00e5a0;border:2px solid #000;box-sizing:border-box;border-radius:2px}
      .ct-handle.nw{top:-7px;left:-7px;cursor:nwse-resize}
      .ct-handle.ne{top:-7px;right:-7px;cursor:nesw-resize}
      .ct-handle.sw{bottom:-7px;left:-7px;cursor:nesw-resize}
      .ct-handle.se{bottom:-7px;right:-7px;cursor:nwse-resize}
      .ct-handle.n{top:-7px;left:50%;transform:translateX(-50%);cursor:ns-resize}
      .ct-handle.s{bottom:-7px;left:50%;transform:translateX(-50%);cursor:ns-resize}
      .ct-handle.w{left:-7px;top:50%;transform:translateY(-50%);cursor:ew-resize}
      .ct-handle.e{right:-7px;top:50%;transform:translateY(-50%);cursor:ew-resize}
    `;
    document.head.appendChild(style);
    return () => { document.head.removeChild(style); };
  }, []);

  // Mapper canvas initialisation — runs after first render
  useEffect(() => {
    const rpCanvas = canvasRef.current;
    if (!rpCanvas || displays.length === 0) return;
    outputRef.current = { ...initialBounds };

    const mapDisp = displays.map(d => ({ ...d, primary: d.isPrimary }));
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    mapDisp.forEach(d => {
      minX = Math.min(minX, d.bounds.x); minY = Math.min(minY, d.bounds.y);
      maxX = Math.max(maxX, d.bounds.x + d.bounds.width); maxY = Math.max(maxY, d.bounds.y + d.bounds.height);
    });
    const padX = Math.round((maxX - minX) * 0.12);
    const padY = Math.round((maxY - minY) * 0.15);
    const vMinX = minX - padX, vMinY = minY - padY;
    const vMaxX = maxX + padX, vMaxY = maxY + padY;
    const cw = rpCanvas.clientWidth || 400;
    const ch = rpCanvas.clientHeight || 220;
    const p = 12;
    const baseScale = Math.min((cw - p * 2) / (vMaxX - vMinX), (ch - p * 2) / (vMaxY - vMinY));
    let zoom = 1.0, panX = 0, panY = 0;

    function scale() { return baseScale * zoom; }
    function ox() { return p + (cw - p * 2 - (vMaxX - vMinX) * scale()) / 2 + panX; }
    function oy() { return p + (ch - p * 2 - (vMaxY - vMinY) * scale()) / 2 + panY; }

    function setZoomLabel() {
      if (zoomLabelRef.current) zoomLabelRef.current.textContent = `${Math.round(zoom * 100)}%`;
    }

    let rectEl: HTMLDivElement | null = null;

    function syncRect() {
      if (!rectEl) return;
      const s = scale(), ox_ = ox(), oy_ = oy();
      rectEl.style.left   = `${ox_ + (outputRef.current.x - vMinX) * s}px`;
      rectEl.style.top    = `${oy_ + (outputRef.current.y - vMinY) * s}px`;
      rectEl.style.width  = `${outputRef.current.width * s}px`;
      rectEl.style.height = `${outputRef.current.height * s}px`;
      if (posXRef.current) posXRef.current.value = String(Math.round(outputRef.current.x));
      if (posYRef.current) posYRef.current.value = String(Math.round(outputRef.current.y));
      if (posWRef.current) posWRef.current.value = String(Math.round(outputRef.current.width));
      if (posHRef.current) posHRef.current.value = String(Math.round(outputRef.current.height));
    }

    function renderCanvas() {
      const s = scale(), ox_ = ox(), oy_ = oy();
      rpCanvas.innerHTML = "";
      mapDisp.forEach((d, i) => {
        const el = document.createElement("div");
        el.className = "ct-disp" + (d.primary ? " primary" : "");
        el.style.left   = `${ox_ + (d.bounds.x - vMinX) * s}px`;
        el.style.top    = `${oy_ + (d.bounds.y - vMinY) * s}px`;
        el.style.width  = `${d.bounds.width * s}px`;
        el.style.height = `${d.bounds.height * s}px`;
        const lbl = document.createElement("div");
        lbl.className = "ct-disp-lbl";
        lbl.textContent = `${i + 1}  ${d.bounds.width}×${d.bounds.height}`;
        el.appendChild(lbl);
        rpCanvas.appendChild(el);
      });
      rectEl = document.createElement("div");
      rectEl.className = "ct-rect";
      (["nw","ne","sw","se","n","s","w","e"] as const).forEach(h => {
        const handle = document.createElement("div");
        handle.className = `ct-handle ${h}`;
        handle.dataset.handle = h;
        rectEl!.appendChild(handle);
      });
      rpCanvas.appendChild(rectEl);
      syncRect();
      attachDrag();
    }

    function push() { onApplyRef.current({ ...outputRef.current }); }

    function applyInputs() {
      const nx = parseFloat(posXRef.current?.value ?? ""); if (!isNaN(nx)) outputRef.current.x = nx;
      const ny = parseFloat(posYRef.current?.value ?? ""); if (!isNaN(ny)) outputRef.current.y = ny;
      const nw = parseFloat(posWRef.current?.value ?? ""); if (!isNaN(nw) && nw >= 50) outputRef.current.width = nw;
      const nh = parseFloat(posHRef.current?.value ?? ""); if (!isNaN(nh) && nh >= 30) outputRef.current.height = nh;
      syncRect(); push();
    }

    function attachDrag() {
      if (!rectEl) return;
      let dragging: string | null = null;
      let startMouse: { x: number; y: number } | null = null;
      let startOut: MapperBounds | null = null;
      let panning = false, panStart: { x: number; y: number } | null = null, panStartX = 0, panStartY = 0;

      rectEl.addEventListener("pointerdown", e => {
        e.preventDefault();
        const h = (e.target as HTMLElement).closest("[data-handle]") as HTMLElement | null;
        dragging = h ? h.dataset.handle! : "move";
        startMouse = { x: e.clientX, y: e.clientY };
        startOut = { ...outputRef.current };
        rectEl!.setPointerCapture(e.pointerId);
      });
      rectEl.addEventListener("pointermove", e => {
        if (!dragging || !startMouse || !startOut) return;
        const s = scale(), dx = (e.clientX - startMouse.x) / s, dy = (e.clientY - startMouse.y) / s;
        if (dragging === "move") { outputRef.current.x = startOut.x + dx; outputRef.current.y = startOut.y + dy; }
        else {
          if (dragging.includes("n")) { outputRef.current.y = startOut.y + dy; outputRef.current.height = startOut.height - dy; }
          if (dragging.includes("s")) { outputRef.current.height = startOut.height + dy; }
          if (dragging.includes("w")) { outputRef.current.x = startOut.x + dx; outputRef.current.width = startOut.width - dx; }
          if (dragging.includes("e")) { outputRef.current.width = startOut.width + dx; }
          if (outputRef.current.width < 50) outputRef.current.width = 50;
          if (outputRef.current.height < 30) outputRef.current.height = 30;
        }
        syncRect(); push();
      });
      rectEl.addEventListener("pointerup", () => { dragging = null; });

      rpCanvas.addEventListener("pointerdown", e => {
        if (e.target !== rpCanvas || (e.button !== 0 && e.button !== 1)) return;
        e.preventDefault();
        panning = true; panStart = { x: e.clientX, y: e.clientY };
        panStartX = panX; panStartY = panY;
        rpCanvas.setPointerCapture(e.pointerId);
        rpCanvas.style.cursor = "grabbing";
      });
      rpCanvas.addEventListener("pointermove", e => {
        if (!panning || !panStart) return;
        panX = panStartX + (e.clientX - panStart.x);
        panY = panStartY + (e.clientY - panStart.y);
        syncRect();
        const s = scale(), ox_ = ox(), oy_ = oy();
        rpCanvas.querySelectorAll<HTMLElement>(".ct-disp").forEach((el, i) => {
          const d = mapDisp[i]; if (!d) return;
          el.style.left = `${ox_ + (d.bounds.x - vMinX) * s}px`;
          el.style.top  = `${oy_ + (d.bounds.y - vMinY) * s}px`;
        });
      });
      rpCanvas.addEventListener("pointerup", () => { panning = false; rpCanvas.style.cursor = "crosshair"; });
    }

    rpCanvas.addEventListener("wheel", e => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
      const newZoom = Math.min(8, Math.max(0.25, zoom * factor));
      const r = rpCanvas.getBoundingClientRect();
      const mx = e.clientX - r.left, my = e.clientY - r.top;
      const oldS = scale(), newS = baseScale * newZoom;
      panX = mx - (mx - panX) * (newS / oldS);
      panY = my - (my - panY) * (newS / oldS);
      zoom = newZoom; setZoomLabel(); renderCanvas();
    }, { passive: false });

    // Expose zoom/preset controls to React button handlers via a side-channel on the element
    (rpCanvas as any).__ctrl = {
      zoomIn:  () => { zoom = Math.min(8, zoom * 1.3);    panX = 0; panY = 0; setZoomLabel(); renderCanvas(); },
      zoomOut: () => { zoom = Math.max(0.25, zoom / 1.3); panX = 0; panY = 0; setZoomLabel(); renderCanvas(); },
      zoomFit: () => { zoom = 1.0; panX = 0; panY = 0; setZoomLabel(); renderCanvas(); },
      snapTo:  (b: MapperBounds) => { outputRef.current = { ...b }; syncRect(); push(); },
      applyInputs,
    };

    setZoomLabel();
    renderCanvas();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [displays]);

  const ctrl = () => (canvasRef.current as any)?.__ctrl;
  const primary = displays.find(d => d.isPrimary) ?? displays[0];

  const IBTN: React.CSSProperties = {
    background: "rgba(255,255,255,0.06)", color: "rgba(255,255,255,0.80)",
    border: "1px solid rgba(255,255,255,0.13)", borderRadius: 6,
    padding: "4px 11px", cursor: "pointer", fontSize: 15, lineHeight: "1.4",
    fontFamily: "inherit",
  };

  return (
    <div style={{
      position: "fixed", inset: 0, zIndex: 999,
      background: "rgba(0,0,0,0.80)", backdropFilter: "blur(12px)",
      display: "flex", alignItems: "center", justifyContent: "center", padding: 20,
    }}>
      <div style={{
        width: "100%", maxWidth: 460,
        background: "rgba(22,23,28,0.97)", border: "1px solid rgba(255,255,255,0.12)",
        borderRadius: 20, padding: "16px 16px 14px",
        display: "flex", flexDirection: "column", gap: 10,
      }}>
        {/* Header */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <span style={{ fontSize: 11, fontWeight: 900, letterSpacing: "0.12em", textTransform: "uppercase", opacity: 0.40 }}>
            {t("mapper.title")}
          </span>
          <button onClick={onClose} style={{ background: "transparent", border: "none", color: "rgba(255,255,255,0.40)", fontSize: 18, cursor: "pointer", padding: "2px 4px" }}>✕</button>
        </div>

        {/* Zoom bar */}
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <button onClick={() => ctrl()?.zoomOut()} style={IBTN}>−</button>
          <span ref={zoomLabelRef} style={{ fontSize: 12, fontFamily: "'Courier New',monospace", color: "#00e5a0", fontWeight: 700, minWidth: 40, textAlign: "center" }}>100%</span>
          <button onClick={() => ctrl()?.zoomIn()}  style={IBTN}>+</button>
          <button onClick={() => ctrl()?.zoomFit()} style={{ ...IBTN, fontSize: 12, padding: "4px 12px" }}>{t("mapper.fit")}</button>
        </div>

        {/* Canvas */}
        <div ref={canvasRef} style={{
          width: "100%", height: 220, background: "#0a0b0f",
          borderRadius: 8, position: "relative", overflow: "hidden",
          userSelect: "none", cursor: "crosshair",
        }} />

        {/* Per-display fullscreen snap buttons */}
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {displays.map((d, i) => (
            <button key={d.id} style={{
              flex: 1, minWidth: 100,
              background: "rgba(255,255,255,0.05)", color: "rgba(255,255,255,0.80)",
              border: "1px solid rgba(255,255,255,0.13)", borderRadius: 7,
              padding: "7px 8px", fontSize: 12, fontWeight: 700, cursor: "pointer", fontFamily: "inherit",
            }} onClick={() => {
              ctrl()?.snapTo({ x: d.bounds.x, y: d.bounds.y, width: d.bounds.width, height: d.bounds.height });
            }}>
              {d.isPrimary ? t("mapper.thisScreen") : `${t("mapper.screen")} ${i + 1}`}
            </button>
          ))}
        </div>

        {/* X Y W H inputs */}
        <div style={{ display: "grid", gridTemplateColumns: "auto 1fr auto 1fr", gap: "5px 8px", alignItems: "center" }}>
          {([
            { label: "X", r: posXRef },
            { label: "Y", r: posYRef },
            { label: "W", r: posWRef },
            { label: "H", r: posHRef },
          ] as const).map(({ label, r }) => (
            <React.Fragment key={label}>
              <label style={{ fontSize: 11, fontWeight: 700, color: "rgba(255,255,255,0.40)", fontFamily: "'Courier New',monospace", textAlign: "right" }}>{label}</label>
              <input
                ref={r} type="number"
                onInput={() => ctrl()?.applyInputs()}
                onChange={() => ctrl()?.applyInputs()}
                onKeyDown={e => { if (e.key === "Enter") { ctrl()?.applyInputs(); (e.target as HTMLInputElement).blur(); } }}
                style={{
                  background: "rgba(255,255,255,0.07)", border: "1px solid rgba(255,255,255,0.14)",
                  color: "#fff", padding: "5px 7px", borderRadius: 5,
                  fontFamily: "'Courier New',monospace", fontSize: 13, width: "100%", boxSizing: "border-box", outline: "none",
                }}
              />
            </React.Fragment>
          ))}
        </div>

        {/* Actions */}
        <div style={{ display: "flex", gap: 8, marginTop: 2 }}>
          <button onClick={onClose} style={{
            flex: 1, height: 48, borderRadius: 12,
            border: "1px solid rgba(255,255,255,0.12)", background: "transparent",
            color: "rgba(255,255,255,0.50)", fontSize: 14, fontWeight: 800, cursor: "pointer",
          }}>{t("btn.close")}</button>
          <button onClick={() => { onApplyRef.current({ ...outputRef.current }); onClose(); }} style={{
            flex: 2, height: 48, borderRadius: 12,
            border: "1px solid rgba(0,229,160,0.45)", background: "rgba(0,229,160,0.14)",
            color: "#00e5a0", fontSize: 14, fontWeight: 900, cursor: "pointer",
          }}>{t("btn.openOutputHere")}</button>
        </div>
      </div>
    </div>
  );
}

// ─── Settings Page ─────────────────────────────────────────────────────────────

function SettingsPage({ settings, remoteTabs, onSave, onPickLogo }: {
  settings: AppSettings;
  remoteTabs: Record<string, RemoteTabState>;
  onSave: (s: AppSettings) => void;
  onPickLogo: () => void;
}) {
  const t = useT();
  const [draft, setDraft] = useState<AppSettings>(settings);
  const [newPresetMin, setNewPresetMin] = useState("5");
  const [newPresetLabel, setNewPresetLabel] = useState("");
  const [remoteInfo, setRemoteInfo] = useState<RemoteInfo | null>(null);
  const [portInput, setPortInput] = useState(String(settings.remotePort ?? 7788));
  const [ndiStatus, setNdiStatus] = useState<NdiStatus | null>(null);

  useEffect(() => { setDraft(settings); }, [settings]);

  // Remote-control status: refresh on mount and whenever the remote settings change
  useEffect(() => {
    let alive = true;
    const refresh = () => window.timerBridge.getRemoteInfo().then(info => { if (alive) setRemoteInfo(info); }).catch(() => {});
    const timer = setTimeout(refresh, 250);
    return () => { alive = false; clearTimeout(timer); };
  }, [settings.remoteEnabled, settings.remotePort]);

  // NDI output status: now, and whenever the app says it changed (on, off, a receiver joined, an error)
  useEffect(() => {
    let alive = true;
    window.timerBridge.getNdiStatus().then(s => { if (alive) setNdiStatus(s); }).catch(() => {});
    const off = window.timerBridge.onNdiStatus(s => { if (alive) setNdiStatus(s); });
    return () => { alive = false; off(); };
  }, []);

  const commitPort = () => {
    const p = parseInt(portInput);
    if (!Number.isInteger(p) || p < 1024 || p > 65535) { setPortInput(String(draft.remotePort ?? 7788)); return; }
    if (p !== (draft.remotePort ?? 7788)) save({ ...draft, remotePort: p });
  };

  const save = (updated: AppSettings) => {
    setDraft(updated);
    onSave(updated);
  };

  const addQuickPreset = () => {
    const mins = Math.max(1, parseInt(newPresetMin) || 5);
    const label = newPresetLabel.trim() || `${mins} min`;
    save({ ...draft, quickPresets: [...(draft.quickPresets ?? []), { label, ms: mins * 60_000 }] });
    setNewPresetMin("5");
    setNewPresetLabel("");
  };

  const removeQuickPreset = (i: number) => {
    save({ ...draft, quickPresets: (draft.quickPresets ?? []).filter((_, j) => j !== i) });
  };

  return (
    <div style={{ flex: 1, overflowY: "auto", padding: "14px 14px 32px", display: "flex", flexDirection: "column", gap: 14 }}>

      {/* Logo */}
      <div style={SECTION}>
        <div style={LABEL}>{t("section.logo")}</div>
        {draft.logoDataUrl ? (
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <img src={draft.logoDataUrl} alt="Logo" style={{ height: 48, width: "auto", maxWidth: 120, borderRadius: 6, objectFit: "contain", background: "rgba(255,255,255,0.05)", padding: 4 }} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 11, opacity: .5, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{draft.logoPath}</div>
            </div>
            <button onClick={onPickLogo} style={{ ...BTN_BASE, height: 44, padding: "0 14px", background: "rgba(255,255,255,0.06)", color: "rgba(255,255,255,0.80)" }}>{t("btn.changeLogo")}</button>
            <button onClick={() => save({ ...draft, logoDataUrl: null, logoPath: null })} style={{ ...BTN_BASE, height: 44, padding: "0 14px", background: "rgba(231,76,60,0.10)", border: "1px solid rgba(231,76,60,0.30)", color: "rgba(231,76,60,0.85)" }}>{t("btn.removeLogo")}</button>
          </div>
        ) : (
          <button onClick={onPickLogo} style={{ ...BTN_BASE, width: "100%", height: 52, background: "rgba(255,255,255,0.04)", border: "1px dashed rgba(255,255,255,0.18)", color: "rgba(255,255,255,0.55)", fontSize: 13, borderRadius: 10 }}>
            {t("btn.chooseLogo")}
          </button>
        )}
      </div>

      {/* Output background */}
      <div style={SECTION}>
        <div style={LABEL}>{t("section.outputBg")}</div>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <input
            type="color"
            value={draft.outputBg}
            onChange={e => save({ ...draft, outputBg: e.target.value })}
            style={{ width: 40, height: 32, border: "1px solid rgba(255,255,255,0.15)", borderRadius: 6, background: "none", cursor: "pointer", padding: 2 }}
          />
          <span style={{ fontSize: 12, opacity: .55, fontWeight: 700, fontFamily: "monospace" }}>{draft.outputBg}</span>
          <div style={{ display: "flex", gap: 5, marginLeft: "auto" }}>
            {["#000000", "#0a0a12", "#0d1a0d", "#1a0a0a"].map(c => (
              <button key={c} onClick={() => save({ ...draft, outputBg: c })} style={{
                width: 24, height: 24, borderRadius: 6, background: c, cursor: "pointer",
                border: `2px solid ${draft.outputBg === c ? "rgba(255,255,255,0.60)" : "rgba(255,255,255,0.15)"}`,
              }} />
            ))}
          </div>
        </div>
      </div>

      {/* Quick timer presets */}
      <div style={SECTION}>
        <div style={LABEL}>{t("section.quickPresets")}</div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 10, minHeight: 28 }}>
          {(draft.quickPresets ?? DEFAULT_QUICK_PRESETS).map((p, i) => (
            <div key={i} style={{
              display: "flex", alignItems: "center", gap: 4,
              background: "rgba(255,255,255,0.07)", borderRadius: 8,
              padding: "4px 6px 4px 10px", border: "1px solid rgba(255,255,255,0.12)",
            }}>
              <span style={{ fontSize: 12, fontWeight: 700 }}>{p.label}</span>
              <button onClick={() => removeQuickPreset(i)} style={{ background: "none", border: "none", color: "rgba(255,255,255,0.40)", cursor: "pointer", fontSize: 16, padding: "0 2px", lineHeight: 1 }}>×</button>
            </div>
          ))}
        </div>
        <div style={{ display: "flex", gap: 6 }}>
          <input
            type="number" min={1} max={180} value={newPresetMin}
            onChange={e => setNewPresetMin(e.target.value)}
            placeholder={t("input.minutes.placeholder")}
            style={{ width: 60, background: "rgba(255,255,255,0.06)", border: "1px solid rgba(255,255,255,0.13)", borderRadius: 8, color: "#fff", fontSize: 13, fontWeight: 700, padding: "6px 8px", outline: "none", textAlign: "center" }}
          />
          <input
            value={newPresetLabel}
            onChange={e => setNewPresetLabel(e.target.value)}
            onKeyDown={e => e.key === "Enter" && addQuickPreset()}
            placeholder={t("input.label.placeholder")}
            style={{ flex: 1, background: "rgba(255,255,255,0.06)", border: "1px solid rgba(255,255,255,0.13)", borderRadius: 8, color: "#fff", fontSize: 13, fontWeight: 700, padding: "6px 10px", outline: "none" }}
          />
          <button onClick={addQuickPreset} style={{ ...BTN_BASE, height: 44, padding: "0 14px", background: "rgba(46,204,113,0.15)", border: "1px solid rgba(46,204,113,0.35)", color: "#fff", fontSize: 14 }}>{t("btn.add")}</button>
        </div>
      </div>

      {/* Countdown behavior */}
      <div style={SECTION}>
        <div style={LABEL}>{t("section.behavior")}</div>
        <label style={{ display: "flex", alignItems: "center", gap: 12, cursor: "pointer", padding: "4px 0" }}>
          <div
            onClick={() => save({ ...draft, overtimeEnabled: !draft.overtimeEnabled })}
            style={{
              width: 42, height: 24, borderRadius: 12, position: "relative",
              background: draft.overtimeEnabled ? "rgba(46,204,113,0.50)" : "rgba(255,255,255,0.12)",
              border: `1px solid ${draft.overtimeEnabled ? "rgba(46,204,113,0.70)" : "rgba(255,255,255,0.18)"}`,
              transition: "all 200ms ease", flexShrink: 0,
            }}
          >
            <div style={{
              width: 18, height: 18, borderRadius: "50%", background: "#fff",
              position: "absolute", top: 2, transition: "left 200ms ease",
              left: draft.overtimeEnabled ? 20 : 2,
              boxShadow: "0 1px 4px rgba(0,0,0,0.40)",
            }} />
          </div>
          <div>
            <div style={{ fontWeight: 800, fontSize: 13 }}>{t("behavior.overtime.title")}</div>
            <div style={{ fontSize: 11, opacity: 0.45, marginTop: 2 }}>
              {draft.overtimeEnabled ? t("behavior.overtime.on") : t("behavior.overtime.off")}
            </div>
          </div>
        </label>

        <div style={{ height: 1, background: "rgba(255,255,255,0.07)", margin: "8px 0" }} />

        <label style={{ display: "flex", alignItems: "center", gap: 12, cursor: "pointer", padding: "4px 0" }}>
          <div
            onClick={() => save({ ...draft, showClock: !draft.showClock })}
            style={{
              width: 42, height: 24, borderRadius: 12, position: "relative",
              background: draft.showClock ? "rgba(46,204,113,0.50)" : "rgba(255,255,255,0.12)",
              border: `1px solid ${draft.showClock ? "rgba(46,204,113,0.70)" : "rgba(255,255,255,0.18)"}`,
              transition: "all 200ms ease", flexShrink: 0,
            }}
          >
            <div style={{
              width: 18, height: 18, borderRadius: "50%", background: "#fff",
              position: "absolute", top: 2, transition: "left 200ms ease",
              left: draft.showClock ? 20 : 2,
              boxShadow: "0 1px 4px rgba(0,0,0,0.40)",
            }} />
          </div>
          <div>
            <div style={{ fontWeight: 800, fontSize: 13 }}>{t("behavior.clock.title")}</div>
            <div style={{ fontSize: 11, opacity: 0.45, marginTop: 2 }}>{t("behavior.clock.hint")}</div>
          </div>
        </label>
      </div>

      {/* Remote control (Bitfocus Companion) */}
      <div style={SECTION}>
        <div style={LABEL}>{t("section.remote")}</div>
        <label style={{ display: "flex", alignItems: "center", gap: 12, cursor: "pointer", padding: "4px 0" }}>
          <div
            onClick={() => save({ ...draft, remoteEnabled: !(draft.remoteEnabled !== false) })}
            style={{
              width: 42, height: 24, borderRadius: 12, position: "relative",
              background: draft.remoteEnabled !== false ? "rgba(46,204,113,0.50)" : "rgba(255,255,255,0.12)",
              border: `1px solid ${draft.remoteEnabled !== false ? "rgba(46,204,113,0.70)" : "rgba(255,255,255,0.18)"}`,
              transition: "all 200ms ease", flexShrink: 0,
            }}
          >
            <div style={{
              width: 18, height: 18, borderRadius: "50%", background: "#fff",
              position: "absolute", top: 2, transition: "left 200ms ease",
              left: draft.remoteEnabled !== false ? 20 : 2,
              boxShadow: "0 1px 4px rgba(0,0,0,0.40)",
            }} />
          </div>
          <div>
            <div style={{ fontWeight: 800, fontSize: 13 }}>{t("remote.enable.title")}</div>
            <div style={{ fontSize: 11, opacity: 0.45, marginTop: 2 }}>{t("remote.enable.hint")}</div>
          </div>
        </label>

        <div style={{ height: 1, background: "rgba(255,255,255,0.07)", margin: "8px 0" }} />

        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, opacity: 0.70, fontWeight: 700 }}>
            {t("remote.port")}
            <input
              type="number" min={1024} max={65535} value={portInput}
              onChange={e => setPortInput(e.target.value)}
              onBlur={commitPort}
              onKeyDown={e => { if (e.key === "Enter") { commitPort(); (e.target as HTMLInputElement).blur(); } }}
              disabled={draft.remoteEnabled === false}
              style={{ width: 90, height: 40, background: "rgba(255,255,255,0.07)", border: "1px solid rgba(255,255,255,0.15)", borderRadius: 8, color: "#fff", fontSize: 14, fontWeight: 700, padding: "4px 8px", outline: "none", textAlign: "center", opacity: draft.remoteEnabled === false ? 0.5 : 1 }}
            />
          </label>
          <div style={{ fontSize: 12, fontWeight: 700, fontFamily: "monospace", display: "flex", alignItems: "center", gap: 6, minWidth: 0, flex: 1 }}>
            <span style={{
              width: 8, height: 8, borderRadius: "50%", flexShrink: 0,
              background: remoteInfo?.listening ? "#2ecc71" : remoteInfo?.error ? "#e74c3c" : "rgba(255,255,255,0.25)",
              boxShadow: remoteInfo?.listening ? "0 0 8px #2ecc71" : "none",
            }} />
            <span style={{ opacity: 0.75, overflow: "hidden", textOverflow: "ellipsis" }}>
              {remoteInfo?.listening
                ? `${t("remote.listening")} ${(remoteInfo.addresses.length ? remoteInfo.addresses : ["127.0.0.1"]).map(a => `${a}:${remoteInfo.port}`).join("  ·  ")}`
                : remoteInfo?.error
                  ? `${t("remote.error")}: ${remoteInfo.error}`
                  : t("remote.off")}
            </span>
          </div>
        </div>
        <div style={{ fontSize: 11, opacity: 0.45, marginTop: 8 }}>{t("remote.help")}</div>
        <MacNetworkNote info={remoteInfo} />
      </div>

      <NdiSection settings={draft} status={ndiStatus} onSave={save} />

      <MachinesSection settings={draft} onSave={save} />
      <ShowPresetsSection settings={draft} remoteTabs={remoteTabs} onSave={save} />

      {/* Language */}
      <div style={SECTION}>
        <div style={LABEL}>{t("section.language")}</div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
          {(Object.entries(LANG_NAMES) as [LangCode, string][]).map(([code, name]) => {
            const active = (draft.language ?? "en") === code;
            return (
              <button
                key={code}
                onClick={() => save({ ...draft, language: code })}
                style={{
                  ...BTN_BASE, height: 44, padding: "0 14px", fontSize: 13,
                  background: active ? "rgba(0,229,160,0.18)" : "rgba(255,255,255,0.05)",
                  border: `1px solid ${active ? "rgba(0,229,160,0.50)" : "rgba(255,255,255,0.10)"}`,
                  color: active ? "#00e5a0" : "rgba(255,255,255,0.70)",
                }}
              >
                {name}
              </button>
            );
          })}
        </div>
      </div>

    </div>
  );
}

// ─── Main Control App ──────────────────────────────────────────────────────────

export default function ControlApp() {
  const bridge = window.timerBridge;

  const [timer, setTimer] = useState<TimerState>({
    phase: "idle", durationMs: 300_000, remainingMs: 300_000,
    overtimeMs: 0, label: "", startedAt: null, pausedAt: null,
  });
  const [settings, setSettings] = useState<AppSettings>({
    logoDataUrl: null, logoPath: null, presets: [],
    quickPresets: DEFAULT_QUICK_PRESETS, outputBg: "#000000", overtimeEnabled: true, showClock: false,
    remoteEnabled: true, remotePort: 7788,
  });
  const [activeFlash, setActiveFlash] = useState<FlashMessage | null>(null);

  const [durationInput, setDurationInput] = useState("05:00");
  const [durationError, setDurationError] = useState(false);
  const [nowMs, setNowMs] = useState(Date.now());

  const [page, setPage] = useState<"main" | "settings">("main");
  const [showOutputPicker, setShowOutputPicker] = useState(false);
  const [displays, setDisplays] = useState<ScreenInfo[]>([]);
  const [outputBounds, setOutputBounds] = useState<MapperBounds | null>(null);
  const [isBlackout, setIsBlackout] = useState(false);

  // Multi-machine control: "local" is This PC, anything else a RemoteMachine id.
  const [selectedTab, setSelectedTab] = useState("local");
  const [remoteTabs, setRemoteTabs] = useState<Record<string, RemoteTabState>>({});
  const [missed, setMissed] = useState<Record<string, string>>({}); // machine id -> preset name
  const [toast, setToast] = useState<string | null>(null);
  const [showAddMachine, setShowAddMachine] = useState(false);
  const selectedTabRef = useRef(selectedTab);
  selectedTabRef.current = selectedTab;

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 200);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    bridge.loadSettings().then(snap => {
      setTimer(snap.timer);
      setSettings(snap.settings);
      setActiveFlash(snap.flash ?? null);
      setDurationInput(msToInput(snap.timer.durationMs));
    });
    const unsub = bridge.onSnapshot(snap => {
      setTimer(snap.timer);
      setSettings(snap.settings);
      setActiveFlash(snap.flash ?? null);
      setIsBlackout((snap as any).blackout ?? false);
      if (snap.timer.phase === "idle" && selectedTabRef.current === "local") {
        setDurationInput(msToInput(snap.timer.durationMs));
      }
    });
    return unsub;
  }, []);

  useEffect(() => {
    // Replies and pushes arrive in order, so the list overrides any older pushes received before it.
    bridge.listRemoteTabs().then(list => setRemoteTabs(prev => ({ ...prev, ...Object.fromEntries(list.map(tab => [tab.id, tab])) })));
    return bridge.onRemoteTab(tab => setRemoteTabs(prev => ({ ...prev, [tab.id]: tab })));
  }, []);

  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), 3000);
    return () => clearTimeout(id);
  }, [toast]);

  // ─── What the main page shows: This PC as today, or the selected remote machine's last snapshot ───
  const machines = settings.remoteMachines ?? [];
  const showPresets = settings.showPresets ?? [];
  const machine = machines.find(m => m.id === selectedTab); // undefined on This PC
  const remoteStatus = machine ? remoteTabs[machine.id]?.status ?? "connecting" : null;
  const remoteSnap = machine ? remoteTabs[machine.id]?.snapshot ?? null : null;
  const remoteError = machine ? remoteTabs[machine.id]?.error ?? null : null;
  // A remote tab that is not connected: its controls are disabled (never true on This PC).
  const remoteDown = !!machine && remoteStatus !== "connected";
  const view = machine
    ? {
        timer: remoteSnap?.timer ?? NO_TIMER,
        presets: remoteSnap?.settings.presets ?? [],
        quickPresets: remoteSnap?.settings.quickPresets ?? DEFAULT_QUICK_PRESETS,
        blackout: !!remoteSnap?.blackout,
        flash: remoteDown ? null : remoteSnap?.flash ?? null, // no bar for a machine we cannot see
      }
    : { timer, presets: settings.presets, quickPresets: settings.quickPresets ?? DEFAULT_QUICK_PRESETS, blackout: isBlackout, flash: activeFlash };
  // Where the live flash shows: on its card, on a quick button, or on a temporary row.
  const target = flashTarget(view.flash, view.presets.map(p => p.id));
  const machineName = machine?.name ?? "";
  // Every panel action goes through `panel`; on a remote tab it never touches this PC's settings.
  const panel: PanelBridge = useMemo(
    () => (machine ? makeRemoteBridge(machine.id, msg => setToast(`${machineName}: ${msg}`)) : bridge),
    [machine?.id, machineName],
  );

  const selectTab = (id: string) => {
    setSelectedTab(id);
    setMissed(({ [id]: _cleared, ...rest }) => rest);
    const durationMs = id === "local" ? timer.durationMs : remoteTabs[id]?.snapshot?.timer.durationMs;
    if (durationMs !== undefined) setDurationInput(msToInput(durationMs));
    setDurationError(false);
  };

  // The selected machine was removed in settings: back to This PC.
  useEffect(() => {
    if (selectedTab !== "local" && !machine) selectTab("local");
  }, [selectedTab, machine]);

  // While a remote tab is idle, follow changes to its duration (also when its first state arrives).
  const remoteIdleDurationMs = remoteSnap?.timer.phase === "idle" ? remoteSnap.timer.durationMs : null;
  useEffect(() => {
    if (remoteIdleDurationMs !== null) setDurationInput(msToInput(remoteIdleDurationMs));
  }, [remoteIdleDurationMs]);

  const firePreset = async (presetId: string) => {
    const preset = showPresets.find(p => p.id === presetId);
    if (!preset) return;
    const results = await bridge.firePreset(presetId);
    const missedNow = results.filter(r => r.machineId !== "local" && r.result !== "ok");
    if (missedNow.length) setMissed(m => ({ ...m, ...Object.fromEntries(missedNow.map(r => [r.machineId, preset.name])) }));
    // A failure (e.g. a deleted saved flash) also says why, so it is not mistaken for an offline machine.
    const failures = results.filter(r => r.result === "failed").map(r => {
      const name = r.machineId === "local" ? tr("tabs.thisPc") : machines.find(m => m.id === r.machineId)?.name ?? r.machineId;
      return `${name}: ${r.message ?? "Command failed"}`;
    });
    if (failures.length) setToast(failures.join("  ·  "));
  };

  const displayRemaining = (() => {
    if (view.timer.phase === "running" && view.timer.startedAt) {
      return Math.max(0, view.timer.durationMs - (nowMs - view.timer.startedAt));
    }
    return view.timer.remainingMs;
  })();

  const displayOvertime = (() => {
    if (view.timer.phase === "done" && view.timer.startedAt) {
      return Math.max(0, (nowMs - view.timer.startedAt) - view.timer.durationMs);
    }
    return view.timer.overtimeMs;
  })();

  const progress01 = view.timer.durationMs > 0 ? Math.min(1, Math.max(0, displayRemaining / view.timer.durationMs)) : 0;

  const handleSet = useCallback(() => {
    const ms = parseDurationMs(durationInput);
    if (!ms) { setDurationError(true); return; }
    setDurationError(false);
    panel.setTimer({ durationMs: ms, label: "" });
  }, [durationInput, panel]);

  const handleStart = useCallback(() => {
    if (view.timer.phase === "idle") {
      const ms = parseDurationMs(durationInput);
      if (!ms) { setDurationError(true); return; }
      setDurationError(false);
      panel.setTimer({ durationMs: ms, label: "" }).then(() => panel.startTimer());
    } else {
      panel.startTimer();
    }
  }, [view.timer.phase, durationInput, panel]);

  const saveSettings = useCallback((updated: AppSettings) => {
    setSettings(updated);
    bridge.saveSettings(updated);
  }, []);

  const savePresets = useCallback((presets: PresetMessage[]) => {
    saveSettings({ ...settings, presets });
  }, [settings, saveSettings]);

  const [newPresetId, setNewPresetId] = useState<string | null>(null);

  const addPreset = () => {
    const id = genId();
    setNewPresetId(id);
    savePresets([...settings.presets, { id, text: "", color: "white", durationSec: 5 }]);
  };

  const handlePickLogo = async () => {
    await bridge.pickLogo();
  };

  const handleOpenOutputPicker = async () => {
    const [list, bounds] = await Promise.all([
      bridge.listDisplays(),
      bridge.getOutputBounds(),
    ]);
    setDisplays(list);
    setOutputBounds(bounds);
    setShowOutputPicker(true);
  };

  const barColor = view.timer.phase === "done" ? "#e74c3c" : progress01 < 0.15 ? "#f1c40f" : progress01 < 0.40 ? "#e67e22" : "#2ecc71";
  const clockColor = view.timer.phase === "done" ? "rgba(231,76,60,0.95)" : progress01 < 0.15 ? "rgba(241,196,15,0.95)" : "rgba(255,255,255,0.97)";

  const tr = useCallback((key: string) => i18nT(settings.language, key), [settings.language]);

  return (
    <I18nCtx.Provider value={tr}>
    <div style={ROOT_STYLE}>
      <style>{`
        @keyframes dotPulse{0%,100%{opacity:.8;transform:scale(.95)}50%{opacity:1;transform:scale(1.15)}}
        button:hover:not(:disabled){filter:brightness(1.10)}
        button:active:not(:disabled){transform:scale(0.96);filter:brightness(0.95);transition:none}
        input::placeholder{opacity:.35}
        input:focus{outline:none;border-color:rgba(255,255,255,0.35)!important}
        ::-webkit-scrollbar{width:3px}
        ::-webkit-scrollbar-track{background:transparent}
        ::-webkit-scrollbar-thumb{background:rgba(255,255,255,0.12);border-radius:3px}
        .ct-main{flex:1;min-height:0;overflow-y:auto;padding:14px 14px 32px;display:flex;flex-direction:column;gap:14px}
        /* Wide window: timer and flash messages side by side, each scrolling on its own */
        @media (min-width:900px){
          .ct-main{flex-direction:row;align-items:flex-start;overflow:hidden;padding-bottom:14px}
          .ct-main>*{flex:1 1 0;min-width:0;max-height:100%;overflow-y:auto}
        }
        .ct-row::-webkit-scrollbar{height:3px}
      `}</style>

      {/* Top bar */}
      <div style={{
        display: "flex", alignItems: "center", justifyContent: "space-between",
        padding: "10px 14px", borderBottom: "1px solid rgba(255,255,255,0.07)",
        background: "rgba(0,0,0,0.30)", flexShrink: 0,
      }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, height: 36 }}>
          <img src={callTimeIcon} alt="" width={36} height={36} style={{ display: "block" }} />
          <svg width="60" height="36" viewBox="50 0 74 44" xmlns="http://www.w3.org/2000/svg">
            <text x="52" y="17" fontFamily="system-ui,-apple-system,sans-serif" fontSize="18" fontWeight="700" letterSpacing="-0.3" fill="white">CALL</text>
            <text x="52" y="38" fontFamily="system-ui,-apple-system,sans-serif" fontSize="18" fontWeight="300" letterSpacing="0.5" fill="white">TIME</text>
          </svg>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          {page === "main" && !remoteDown && (!machine || remoteSnap) && <StatusDot phase={view.timer.phase} />}
          {page === "main" ? (
            <>
              {!machine && (
                <button onClick={handleOpenOutputPicker} style={{ ...BTN_BASE, height: 48, padding: "0 14px", background: "rgba(255,255,255,0.06)", color: "rgba(255,255,255,0.85)" }}>
                  {tr("btn.output")}
                </button>
              )}
              {/* A remote's new blackout state arrives with its snapshot; only This PC keeps it in local state. */}
              <button
                disabled={remoteDown}
                onClick={() => panel.blackoutOutput().then(v => { if (!machine) setIsBlackout(v); })}
                style={{ ...BTN_BASE, height: 48, padding: "0 14px", background: view.blackout ? "rgba(255,60,60,0.25)" : "rgba(255,255,255,0.06)", border: `1px solid ${view.blackout ? "rgba(255,60,60,0.60)" : "rgba(255,255,255,0.14)"}`, color: view.blackout ? "#ff6060" : "rgba(255,255,255,0.75)", ...(remoteDown ? { opacity: 0.4, cursor: "default" } : {}) }}
                title="Blackout output"
              >
                {tr("btn.blackout")}
              </button>
              <button onClick={() => setPage("settings")} style={{ ...BTN_BASE, height: 48, width: 48, padding: 0, background: "rgba(255,255,255,0.06)", color: "rgba(255,255,255,0.70)", fontSize: 18 }} title="Settings">
                ⚙
              </button>
            </>
          ) : (
            <button onClick={() => setPage("main")} style={{ ...BTN_BASE, height: 48, padding: "0 18px", background: "rgba(255,255,255,0.06)", color: "rgba(255,255,255,0.85)" }}>
              {tr("btn.back")}
            </button>
          )}
        </div>
      </div>

      {/* Settings page */}
      {page === "settings" && (
        <SettingsPage
          settings={settings}
          remoteTabs={remoteTabs}
          onSave={saveSettings}
          onPickLogo={handlePickLogo}
        />
      )}

      {/* Machine tabs and show presets (main page only) */}
      {page === "main" && (
        <>
          <MachineTabs machines={machines} tabs={remoteTabs} selected={machine ? machine.id : "local"} missed={missed} onSelect={selectTab} onAdd={() => setShowAddMachine(true)} />
          <ShowPresetRow presets={showPresets} onFire={firePreset} />
        </>
      )}

      {/* Remote tab not connected: banner; the last known panel stays visible but dimmed and inert */}
      {page === "main" && remoteStatus && remoteStatus !== "connected" && (
        <div style={{
          margin: "14px 14px 0", padding: "12px 16px", borderRadius: 12, flexShrink: 0,
          textAlign: "center", fontSize: 14, fontWeight: 800,
          background: remoteStatus === "offline" ? "rgba(231,76,60,0.12)" : "rgba(255,255,255,0.05)",
          border: `1px solid ${remoteStatus === "offline" ? "rgba(231,76,60,0.45)" : "rgba(255,255,255,0.12)"}`,
          color: remoteStatus === "offline" ? "#ff8070" : "rgba(255,255,255,0.75)",
        }}>
          {tr(remoteStatus === "offline" ? "remoteTab.offline" : "remoteTab.connecting")}
          {remoteError && <div style={{ fontSize: 11, fontWeight: 700, opacity: 0.8, marginTop: 4 }}>{remoteError}</div>}
        </div>
      )}

      {/* Main page (keyed by tab so no card or edit state carries over between machines) */}
      {page === "main" && (!machine || remoteSnap) && (
        <div
          className="ct-main"
          key={machine ? machine.id : "local"}
          // React 18 has no `inert` prop: set it on the element so a dimmed panel takes no input at all.
          ref={el => { if (el) el.inert = remoteDown; }}
          style={remoteDown ? { opacity: 0.45, pointerEvents: "none" } : undefined}
        >

          {/* Timer section */}
          <div style={SECTION}>
            <div style={LABEL}>{tr("section.timer")}</div>

            {/* Clock */}
            <div style={{ textAlign: "center", margin: "4px 0 12px" }}>
              <div style={{
                fontSize: 72, fontWeight: 900, fontVariantNumeric: "tabular-nums",
                letterSpacing: "-0.02em", lineHeight: 1, color: clockColor,
                textShadow: view.timer.phase === "done" ? "0 0 40px rgba(231,76,60,0.35)" : "none",
              }}>
                {view.timer.phase === "done"
                  ? <><span style={{ fontSize: "0.55em", opacity: .7, verticalAlign: "middle", marginRight: "0.08em" }}>+</span>{fmtMs(displayOvertime)}</>
                  : fmtMs(displayRemaining)
                }
              </div>

            </div>

            {/* Progress bar */}
            <div style={{ height: 6, borderRadius: 999, background: "rgba(255,255,255,0.07)", border: "1px solid rgba(255,255,255,0.09)", overflow: "hidden", marginBottom: 14 }}>
              <div style={{ height: "100%", borderRadius: 999, background: barColor, width: `${Math.round(progress01 * 100)}%`, transition: "width 180ms linear, background 400ms ease" }} />
            </div>

            <Divider />

{/* Duration input */}
            <div style={{ marginTop: 12, display: "flex", flexDirection: "column", gap: 8 }}>
              <div>
                <div style={{ ...LABEL, marginBottom: 4 }}>{tr("label.duration")}</div>
                <input
                  value={durationInput}
                  onChange={e => { setDurationInput(e.target.value); setDurationError(false); }}
                  onBlur={handleSet}
                  onKeyDown={e => e.key === "Enter" && handleSet()}
                  placeholder={tr("input.duration.placeholder")}
                  disabled={view.timer.phase !== "idle"}
                  style={{
                    width: "100%", background: "rgba(255,255,255,0.06)", padding: "14px 16px",
                    border: `1px solid ${durationError ? "rgba(231,76,60,0.60)" : "rgba(255,255,255,0.13)"}`,
                    borderRadius: 8, color: "#fff", fontSize: 18, fontWeight: 900,
                    fontVariantNumeric: "tabular-nums", textAlign: "center",
                    opacity: view.timer.phase !== "idle" ? 0.5 : 1,
                  }}
                />
              </div>

              {/* Quick duration presets */}
              <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
                {view.quickPresets.map((p, i) => (
                  <button key={i} onClick={() => {
                    setDurationInput(msToInput(p.ms));
                    panel.setTimer({ durationMs: p.ms, label: "" });
                  }} style={{ ...BTN_BASE, height: 48, padding: "0 14px", fontSize: 14, background: "rgba(255,255,255,0.05)", color: "rgba(255,255,255,0.75)", opacity: view.timer.phase !== "idle" ? 0.45 : 1 }}>
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Main controls */}
            <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
              {(view.timer.phase === "idle" || view.timer.phase === "paused") && (
                <button onClick={handleStart} style={{ ...BTN_BASE, flex: 1, height: 64, fontSize: 18, background: "rgba(46,204,113,0.18)", border: "1px solid rgba(46,204,113,0.50)", color: "#fff" }}>
                  {view.timer.phase === "paused" ? tr("btn.resume") : tr("btn.start")}
                </button>
              )}
              {view.timer.phase === "running" && (
                <button onClick={() => panel.pauseTimer()} style={{ ...BTN_BASE, flex: 1, height: 64, fontSize: 18, background: "rgba(255,255,255,0.08)", border: "1px solid rgba(255,255,255,0.22)", color: "#fff" }}>
                  {tr("btn.pause")}
                </button>
              )}
              {view.timer.phase === "done" && (
                <button onClick={handleStart} style={{ ...BTN_BASE, flex: 1, height: 64, fontSize: 18, background: "rgba(46,204,113,0.18)", border: "1px solid rgba(46,204,113,0.50)", color: "#fff" }}>
                  {tr("btn.startNew")}
                </button>
              )}
              {view.timer.phase !== "idle" && (
                <button onClick={() => panel.resetTimer()} style={{ ...BTN_BASE, height: 64, padding: "0 22px", fontSize: 18, background: "rgba(255,255,255,0.05)", border: "1px solid rgba(255,255,255,0.12)", color: "rgba(255,255,255,0.60)" }}>
                  ↺
                </button>
              )}
            </div>

            {/* ±adjust buttons */}
            <div style={{ display: "flex", gap: 5, marginTop: 8 }}>
              {([-10, -5, -1, 1, 5, 10] as const).map(m => (
                <button
                  key={m}
                  onClick={() => panel.adjustTimer({ deltaMs: m * 60_000 })}
                  style={{
                    ...BTN_BASE, flex: 1, height: 44, fontSize: 13, padding: 0,
                    background: m < 0 ? "rgba(231,76,60,0.10)" : "rgba(46,204,113,0.10)",
                    border: `1px solid ${m < 0 ? "rgba(231,76,60,0.22)" : "rgba(46,204,113,0.22)"}`,
                    color: m < 0 ? "rgba(231,76,60,0.85)" : "rgba(46,204,113,0.85)",
                  }}
                >
                  {m > 0 ? "+" : ""}{m}m
                </button>
              ))}
            </div>
          </div>

          {/* Flash messages section */}
          <div style={SECTION}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 10 }}>
              <div style={LABEL}>{tr("section.flash")}</div>
              {!machine && (
                <button onClick={addPreset} style={{ ...BTN_BASE, height: 44, padding: "0 14px", fontSize: 13, background: "rgba(255,255,255,0.06)", color: "rgba(255,255,255,0.75)" }}>
                  {tr("btn.add")}
                </button>
              )}
            </div>

            {/* Quick full-screen flash buttons */}
            <div style={{ display: "flex", gap: 8, marginBottom: 12 }}>
              <button
                onClick={() => panel.triggerFlash({ id: "quick-white", text: "", color: "white", durationSec: 1 })}
                style={{ ...BTN_BASE, flex: 1, height: 56, fontSize: 15, background: "rgba(255,255,255,0.12)", border: "1px solid rgba(255,255,255,0.35)", color: "#000", position: "relative", overflow: "hidden" }}
              >
                {tr("btn.flashWhite")}
                {target.kind === "quick" && target.color === "white" && view.flash && <FlashBar key={view.flash.id} flash={view.flash} />}
              </button>
              <button
                onClick={() => panel.triggerFlash({ id: "quick-red", text: "", color: "red", durationSec: 1 })}
                style={{ ...BTN_BASE, flex: 1, height: 56, fontSize: 15, background: "rgba(231,76,60,0.18)", border: "1px solid rgba(231,76,60,0.50)", color: "#fff", position: "relative", overflow: "hidden" }}
              >
                {tr("btn.flashRed")}
                {target.kind === "quick" && target.color === "red" && view.flash && <FlashBar key={view.flash.id} flash={view.flash} />}
              </button>
            </div>
            {/* A live flash with no card of its own (custom text from Companion or a show preset) */}
            {target.kind === "row" && view.flash && (
              <div style={{
                position: "relative", overflow: "hidden", display: "flex", alignItems: "center", gap: 8,
                minHeight: 56, padding: "10px 12px", marginBottom: 6, borderRadius: 12,
                border: "1px solid rgba(46,204,113,0.45)", background: "rgba(46,204,113,0.08)",
              }}>
                <span dir="auto" style={{ flex: 1, fontWeight: 700, fontSize: 13, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{view.flash.text}</span>
                <span style={{ fontSize: 11, opacity: 0.45, fontWeight: 700, flexShrink: 0 }}>{view.flash.durationSec}s</span>
                <FlashBar key={view.flash.id} flash={view.flash} />
              </div>
            )}
            {view.presets.length === 0 ? (
              <div style={{ textAlign: "center", padding: "16px 0", opacity: .40, fontSize: 13 }}>
                {tr("flash.empty.text")}<br />
                <span style={{ opacity: .7 }}>{tr("flash.empty.hint")}</span>
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                {view.presets.map((p, i) => (
                  <PresetCard
                    key={p.id}
                    preset={p}
                    readOnly={!!machine}
                    liveFlash={target.kind === "card" && target.presetId === p.id ? view.flash : null}
                    initialEditing={p.id === newPresetId}
                    onChange={updated => { const list = [...settings.presets]; list[i] = updated; savePresets(list); }}
                    onDelete={() => savePresets(settings.presets.filter((_, j) => j !== i))}
                    onTrigger={(color) => panel.triggerFlash({ ...p, color })}
                  />
                ))}
              </div>
            )}
          </div>

        </div>
      )}

      {/* Output mapper modal (This PC only) */}
      {!machine && showOutputPicker && displays.length > 0 && (
        <OutputMapper
          displays={displays}
          initialBounds={outputBounds ?? (displays.find(d => d.isPrimary) ?? displays[0]).bounds}
          onApply={b => bridge.setOutputBounds(b)}
          onClose={() => setShowOutputPicker(false)}
        />
      )}

      {showAddMachine && (
        <AddMachineDialog
          onAdd={m => { saveSettings(addMachine(settings, { id: genId(), ...m })); setShowAddMachine(false); }}
          onClose={() => setShowAddMachine(false)}
        />
      )}

      {toast && (
        <div style={{
          position: "fixed", left: "50%", bottom: 20, transform: "translateX(-50%)", zIndex: 1000,
          maxWidth: "calc(100% - 32px)", padding: "12px 18px", borderRadius: 12, pointerEvents: "none",
          background: "rgba(231,76,60,0.92)", color: "#fff", fontSize: 14, fontWeight: 800,
          boxShadow: "0 6px 24px rgba(0,0,0,0.55)",
        }}>
          {toast}
        </div>
      )}
    </div>
    </I18nCtx.Provider>
  );
}
