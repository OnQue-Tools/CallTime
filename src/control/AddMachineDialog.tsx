import React, { useEffect, useState } from "react";
import { useT, LABEL, BTN_BASE } from "./ui";

const PROBE_DEBOUNCE_MS = 600;
const DEFAULT_PORT = "7788";

const INPUT: React.CSSProperties = {
  width: "100%", height: 48, boxSizing: "border-box",
  background: "rgba(255,255,255,0.07)", border: "1px solid rgba(255,255,255,0.15)", borderRadius: 8,
  color: "#fff", fontSize: 15, fontWeight: 700, padding: "0 12px", outline: "none",
};

type Check = "idle" | "checking" | "ok" | "fail";

export function AddMachineDialog({ onAdd, onClose }: {
  onAdd: (m: { name: string; host: string; port: number }) => void;
  onClose: () => void;
}) {
  const t = useT();
  const [name, setName] = useState("");
  const [host, setHost] = useState("");
  const [port, setPort] = useState(DEFAULT_PORT);
  const [check, setCheck] = useState<Check>("idle");
  const [failMessage, setFailMessage] = useState<string | null>(null); // the probe's reason, if it gave one

  const hostT = host.trim();
  const portNum = Number(port);
  const portOk = Number.isInteger(portNum) && portNum >= 1024 && portNum <= 65535;
  const canAdd = name.trim() !== "" && hostT !== "" && portOk;

  // Probe the address 600 ms after the last edit; a stale answer for an older address is dropped.
  useEffect(() => {
    setFailMessage(null);
    if (!hostT || !portOk) { setCheck("idle"); return; }
    setCheck("checking");
    let alive = true;
    const timer = setTimeout(() => {
      window.timerBridge.probeMachine(hostT, portNum)
        .then(r => { if (alive) { setCheck(r.ok ? "ok" : "fail"); setFailMessage(r.ok ? null : r.message ?? null); } })
        .catch(() => { if (alive) setCheck("fail"); });
    }, PROBE_DEBOUNCE_MS);
    return () => { alive = false; clearTimeout(timer); };
  }, [hostT, portNum, portOk]);

  const checkColor = check === "ok" ? "#2ecc71" : check === "fail" ? "#e74c3c" : "rgba(255,255,255,0.25)";
  const checkText = check === "ok" ? t("machine.check.ok") : check === "fail" ? t("machine.check.fail") : t("machine.check.checking");

  return (
    <div style={{
      position: "fixed", inset: 0, zIndex: 999,
      background: "rgba(0,0,0,0.80)", backdropFilter: "blur(12px)",
      display: "flex", alignItems: "center", justifyContent: "center", padding: 20,
    }}>
      <div style={{
        width: "100%", maxWidth: 420,
        background: "rgba(22,23,28,0.97)", border: "1px solid rgba(255,255,255,0.12)",
        borderRadius: 20, padding: "16px 16px 14px",
        display: "flex", flexDirection: "column", gap: 12,
      }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <span style={{ fontSize: 11, fontWeight: 900, letterSpacing: "0.12em", textTransform: "uppercase", opacity: 0.40 }}>
            {t("machine.add.title")}
          </span>
          <button onClick={onClose} style={{ background: "transparent", border: "none", color: "rgba(255,255,255,0.40)", fontSize: 18, cursor: "pointer", padding: "2px 4px" }}>✕</button>
        </div>

        <label>
          <div style={LABEL}>{t("machine.name")}</div>
          <input autoFocus value={name} onChange={e => setName(e.target.value)} maxLength={40} style={INPUT} />
        </label>

        <div style={{ display: "flex", gap: 8 }}>
          <label style={{ flex: 1, minWidth: 0 }}>
            <div style={LABEL}>{t("machine.host")}</div>
            <input value={host} onChange={e => setHost(e.target.value)} placeholder="192.168.1.20" spellCheck={false} style={INPUT} />
          </label>
          <label style={{ width: 100, flexShrink: 0 }}>
            <div style={LABEL}>{t("machine.port")}</div>
            <input
              type="number" min={1024} max={65535} value={port}
              onChange={e => setPort(e.target.value)}
              style={{ ...INPUT, textAlign: "center", borderColor: portOk ? "rgba(255,255,255,0.15)" : "rgba(231,76,60,0.60)" }}
            />
          </label>
        </div>

        <div style={{ minHeight: 20, display: "flex", alignItems: "center", gap: 8, fontSize: 12, fontWeight: 800 }}>
          {check !== "idle" && (
            <>
              <span style={{ width: 8, height: 8, borderRadius: "50%", flexShrink: 0, background: checkColor, boxShadow: check === "ok" ? `0 0 8px ${checkColor}` : "none" }} />
              <span style={{ opacity: 0.75 }}>{checkText}</span>
            </>
          )}
        </div>
        {/* Why the probe failed (e.g. "Connection refused"), unless it just repeats the line above */}
        {check === "fail" && failMessage && failMessage !== checkText && (
          <div style={{ marginTop: -8, paddingLeft: 16, fontSize: 11, fontWeight: 700, opacity: 0.55 }}>{failMessage}</div>
        )}

        <div style={{ display: "flex", gap: 8 }}>
          <button onClick={onClose} style={{ ...BTN_BASE, flex: 1, height: 48, background: "transparent", border: "1px solid rgba(255,255,255,0.12)", color: "rgba(255,255,255,0.55)" }}>
            {t("btn.cancel")}
          </button>
          <button
            disabled={!canAdd}
            onClick={() => onAdd({ name: name.trim(), host: hostT, port: portNum })}
            style={{
              ...BTN_BASE, flex: 2, height: 48,
              background: "rgba(46,204,113,0.18)", border: "1px solid rgba(46,204,113,0.50)", color: "#fff",
              opacity: canAdd ? 1 : 0.40, cursor: canAdd ? "pointer" : "default",
            }}
          >
            {t("btn.addMachine")}
          </button>
        </div>
      </div>
    </div>
  );
}
