import React, { useEffect, useState, useRef } from "react";
import type { AppSettings, FlashMessage, StateSnapshot, TimerState } from "../../shared/types";
import { TimerLabel, ONE_LINE } from "./TimerLabel";

declare global {
  interface Window {
    timerBridge: {
      loadSettings: () => Promise<StateSnapshot>;
      onSnapshot: (cb: (snap: StateSnapshot) => void) => () => void;
    };
  }
}

function fmtMs(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return "--:--";
  const total = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

// ─── Flash overlay ────────────────────────────────────────────────────────────

export function FlashOverlay({ flash, topOffset = "0" }: { flash: FlashMessage; topOffset?: string }) {
  const [visible, setVisible] = useState(true);
  const [progress, setProgress] = useState(1);
  const startRef = useRef(flash.triggeredAt);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    setVisible(true);
    setProgress(1);
    startRef.current = flash.triggeredAt;

    const durationMs = flash.durationSec * 1000;

    const tick = () => {
      const elapsed = Date.now() - startRef.current;
      const p = Math.max(0, 1 - elapsed / durationMs);
      setProgress(p);
      if (p > 0) {
        rafRef.current = requestAnimationFrame(tick);
      } else {
        setVisible(false);
      }
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => { if (rafRef.current) cancelAnimationFrame(rafRef.current); };
  }, [flash.id]);

  if (!visible) return null;

  const isRed = flash.color === "red";
  const isFullFlash = !flash.text;

  return (
    <div style={{
      position: "fixed",
      top: isFullFlash ? 0 : topOffset,
      left: 0, right: 0,
      bottom: isFullFlash ? 0 : "auto",
      zIndex: 200,
      display: "flex", flexDirection: "column",
      background: isRed
        ? (isFullFlash ? `rgba(200,0,0,${0.92 * progress})` : "rgba(160,0,0,0.88)")
        : (isFullFlash ? `rgba(255,255,255,${0.97 * progress})` : "rgba(255,255,255,0.92)"),
      boxShadow: isFullFlash ? "none" : "0 8px 40px rgba(0,0,0,0.60)",
      animation: isFullFlash ? "none" : "flashBannerIn 180ms ease forwards",
      justifyContent: "flex-end",
    }}>
      {/* Message text — only when text is present. It may be Hebrew: dir="auto" takes the direction
          from the text, so "עוד 5 דקות!" keeps its "!" at the end and its number in place. */}
      {!isFullFlash && (
        <div dir="auto" style={{
          fontSize: "clamp(60px, 10vw, 160px)",
          fontWeight: 900,
          fontFamily: "system-ui,-apple-system,Segoe UI,Roboto,Arial,sans-serif",
          color: isRed ? "#ffffff" : "#000000",
          textAlign: "center",
          lineHeight: 1.15,
          letterSpacing: "-0.01em",
          padding: "clamp(16px,2.5vh,40px) 5vw clamp(12px,2vh,32px)",
          textShadow: isRed ? "0 2px 20px rgba(0,0,0,0.35)" : "none",
        }}>
          {flash.text}
        </div>
      )}

      {/* Progress bar at bottom of banner */}
      <div style={{
        height: isFullFlash ? "clamp(6px,1vh,12px)" : "clamp(4px,0.6vh,8px)",
        background: isRed ? "rgba(255,255,255,0.18)" : "rgba(0,0,0,0.10)",
      }}>
        <div style={{
          height: "100%",
          width: `${Math.round(progress * 100)}%`,
          background: isRed ? "rgba(255,255,255,0.65)" : "rgba(0,0,0,0.30)",
          transition: "width 80ms linear",
        }} />
      </div>
    </div>
  );
}

// ─── Main Output App ──────────────────────────────────────────────────────────

export default function OutputApp() {
  const bridge = window.timerBridge;

  const [timer, setTimer] = useState<TimerState>({
    phase: "idle", durationMs: 300_000, remainingMs: 300_000,
    overtimeMs: 0, label: "", startedAt: null, pausedAt: null,
  });
  const [settings, setSettings] = useState<AppSettings>({
    logoDataUrl: null, logoPath: null, presets: [], outputBg: "#000000", showClock: false,
  });
  const [flash, setFlash] = useState<FlashMessage | null>(null);
  const [blackout, setBlackout] = useState(false);
  const [nowMs, setNowMs] = useState(Date.now());
  const [systemTime, setSystemTime] = useState(() => new Date());

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 100);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    const id = setInterval(() => setSystemTime(new Date()), 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    bridge.loadSettings().then(snap => {
      setTimer(snap.timer);
      setSettings(snap.settings);
      setFlash(snap.flash);
    });
    const unsub = bridge.onSnapshot(snap => {
      setTimer(snap.timer);
      setSettings(snap.settings);
      setFlash(snap.flash);
      setBlackout((snap as any).blackout ?? false);
    });
    return unsub;
  }, []);

  // Live remaining
  const displayRemaining = (() => {
    if (timer.phase === "running" && timer.startedAt) {
      return Math.max(0, timer.durationMs - (nowMs - timer.startedAt));
    }
    return timer.remainingMs;
  })();

  const displayOvertime = (() => {
    if (timer.phase === "done" && timer.startedAt) {
      return Math.max(0, (nowMs - timer.startedAt) - timer.durationMs);
    }
    return timer.overtimeMs;
  })();

  const isOvertime = timer.phase === "done";
  const progress01 = timer.durationMs > 0 ? Math.min(1, Math.max(0, displayRemaining / timer.durationMs)) : 0;

  const clockColor = isOvertime
    ? "#e74c3c"
    : progress01 < 0.15 ? "#f1c40f"
    : progress01 < 0.40 ? "#f39c12"
    : "#ffffff";

  const barColor = isOvertime
    ? "#e74c3c"
    : progress01 < 0.15 ? "#f1c40f"
    : progress01 < 0.40 ? "#e67e22"
    : "#2ecc71";

  const bg = settings.outputBg || "#000000";

  return (
    <div style={{
      width: "100vw", height: "100vh",
      background: bg,
      display: "flex", flexDirection: "column",
      alignItems: "center", justifyContent: "center",
      overflow: "hidden",
      position: "relative",
      fontFamily: "system-ui,-apple-system,Segoe UI,Roboto,Arial,sans-serif",
    }}>
      <style>{`
        @keyframes flashBannerIn { from{opacity:0;transform:translateY(-100%)} to{opacity:1;transform:translateY(0)} }
        @keyframes overtimePulse { 0%,100%{opacity:.88} 50%{opacity:1} }
        @keyframes pausedBlink { 0%,100%{opacity:.60} 50%{opacity:.95} }
        @keyframes fadeIn { from{opacity:0;transform:translateY(-8px)} to{opacity:1;transform:translateY(0)} }
      `}</style>

      {/* Logo — top center */}
      {settings.logoDataUrl && (
        <div style={{
          position: "absolute", top: "4vh", left: 0, right: 0,
          display: "flex", justifyContent: "center",
          animation: "fadeIn 400ms ease forwards",
        }}>
          <img
            src={settings.logoDataUrl}
            alt="Logo"
            style={{
              maxHeight: "10vh", maxWidth: "40vw",
              objectFit: "contain", display: "block",
              filter: "drop-shadow(0 2px 12px rgba(0,0,0,0.60))",
            }}
          />
        </div>
      )}

      {/* Center content */}
      <div style={{
        display: "flex", flexDirection: "column",
        alignItems: "center", gap: "2vh",
        width: "100%", padding: "0 5vw",
        marginTop: settings.logoDataUrl ? "8vh" : 0,
      }}>

        {/* Phase label (shows timer.label while running, which may be Hebrew) */}
        <div dir="auto" style={{
          ...ONE_LINE,
          unicodeBidi: "isolate",
          fontSize: "clamp(12px, 1.6vw, 22px)",
          fontWeight: 900, letterSpacing: "0.14em",
          textTransform: "uppercase",
          color: "rgba(255,255,255,0.40)",
          height: "1.8em",
        }}>
          {timer.phase === "idle" && "Ready"}
          {timer.phase === "running" && (timer.label || "Countdown")}
          {timer.phase === "paused" && "Paused"}
          {timer.phase === "done" && "Overtime"}
        </div>

        {/* System clock */}
        {settings.showClock && (
          <div style={{
            fontSize: "clamp(60px, 10vw, 160px)",
            fontWeight: 300,
            fontVariantNumeric: "tabular-nums",
            letterSpacing: "0.04em",
            lineHeight: 1,
            color: "rgba(255,255,255,0.55)",
            marginBottom: "-1vh",
          }}>
            {systemTime.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false })}
          </div>
        )}

        {/* Big clock */}
        <div style={{
          fontSize: "50vh",
          fontWeight: 900,
          fontVariantNumeric: "tabular-nums",
          letterSpacing: "-0.03em",
          lineHeight: 1,
          color: clockColor,
          transition: "color 500ms ease",
          textShadow: isOvertime
            ? "0 0 80px rgba(231,76,60,0.45), 0 20px 60px rgba(0,0,0,0.70)"
            : "0 20px 60px rgba(0,0,0,0.65)",
          animation: isOvertime ? "overtimePulse 1s ease-in-out infinite" : timer.phase === "paused" ? "pausedBlink 1.8s ease-in-out infinite" : "none",
        }}>
          {isOvertime
            ? <><span style={{ fontSize: "0.4em", opacity: 0.75, verticalAlign: "middle", marginRight: "0.12em" }}>+</span>{fmtMs(displayOvertime)}</>
            : fmtMs(displayRemaining)
          }
        </div>

        {/* Label under clock (when running and label set) */}
        {timer.label && (timer.phase === "running" || timer.phase === "paused") && (
          <TimerLabel label={timer.label} />
        )}

        {/* Progress bar */}
        {timer.phase !== "idle" && (
          <div style={{
            width: "min(900px, 80vw)", height: "clamp(6px,0.8vh,14px)",
            borderRadius: 999,
            background: "rgba(255,255,255,0.08)",
            border: "1px solid rgba(255,255,255,0.10)",
            overflow: "hidden",
            marginTop: "1vh",
          }}>
            <div style={{
              height: "100%", borderRadius: 999,
              background: barColor,
              width: `${Math.round(progress01 * 100)}%`,
              transition: timer.phase === "running" ? "width 100ms linear, background 400ms ease" : "background 400ms ease",
            }} />
          </div>
        )}

        {/* Idle state hint */}
        {timer.phase === "idle" && (
          <div style={{
            fontSize: "clamp(14px, 1.8vw, 24px)",
            color: "rgba(255,255,255,0.18)",
            fontWeight: 700,
            marginTop: "2vh",
          }}>
            Waiting for operator…
          </div>
        )}
      </div>

      {/* Flash overlay — positioned below logo if present */}
      {flash && <FlashOverlay key={flash.id} flash={flash} topOffset={settings.logoDataUrl ? "14vh" : "0"} />}

      {/* Blackout overlay — sits above everything */}
      {blackout && (
        <div style={{
          position: "fixed", inset: 0, zIndex: 500,
          background: "#000000",
        }} />
      )}
    </div>
  );
}
