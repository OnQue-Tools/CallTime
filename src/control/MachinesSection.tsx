import React, { useEffect, useRef, useState } from "react";
import type { AppSettings, RemoteMachine } from "../../shared/types";
import { useT, SECTION, LABEL, BTN_BASE } from "./ui";
import { updateMachine, removeMachine, moveItem } from "./settingsOps";

const INPUT: React.CSSProperties = {
  height: 48, background: "rgba(255,255,255,0.07)", border: "1px solid rgba(255,255,255,0.15)",
  borderRadius: 8, color: "#fff", fontSize: 14, fontWeight: 700, padding: "4px 10px", outline: "none", minWidth: 0,
};
const ICON_BTN: React.CSSProperties = {
  ...BTN_BASE, width: 48, padding: 0, background: "rgba(255,255,255,0.06)", color: "rgba(255,255,255,0.80)",
};

function MachineRow({ machine, index, count, confirming, onPatch, onMove, onRemoveTap }: {
  machine: RemoteMachine; index: number; count: number; confirming: boolean;
  onPatch: (patch: Partial<Omit<RemoteMachine, "id">>) => void;
  onMove: (dir: -1 | 1) => void;
  onRemoveTap: () => void;
}) {
  const t = useT();
  const [name, setName] = useState(machine.name);
  const [host, setHost] = useState(machine.host);
  const [port, setPort] = useState(String(machine.port));
  useEffect(() => { setName(machine.name); }, [machine.name]);
  useEffect(() => { setHost(machine.host); }, [machine.host]);
  useEffect(() => { setPort(String(machine.port)); }, [machine.port]);

  const commitName = () => {
    const v = name.trim();
    if (!v) { setName(machine.name); return; }
    if (v !== machine.name) onPatch({ name: v });
  };
  const commitHost = () => {
    const v = host.trim();
    if (!v) { setHost(machine.host); return; }
    if (v !== machine.host) onPatch({ host: v });
  };
  const commitPort = () => {
    const p = parseInt(port);
    if (!Number.isInteger(p) || p < 1024 || p > 65535) { setPort(String(machine.port)); return; }
    if (p !== machine.port) onPatch({ port: p });
  };
  const enter = (commit: () => void) => (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") { commit(); (e.target as HTMLInputElement).blur(); }
  };

  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", padding: "8px 0", borderTop: index ? "1px solid rgba(255,255,255,0.07)" : "none" }}>
      <input value={name} onChange={e => setName(e.target.value)} onBlur={commitName} onKeyDown={enter(commitName)} maxLength={60}
        style={{ ...INPUT, flex: "1 1 140px" }} />
      <input value={host} onChange={e => setHost(e.target.value)} onBlur={commitHost} onKeyDown={enter(commitHost)} maxLength={255}
        style={{ ...INPUT, flex: "1 1 140px", fontFamily: "monospace" }} />
      <input type="number" min={1024} max={65535} value={port} onChange={e => setPort(e.target.value)} onBlur={commitPort} onKeyDown={enter(commitPort)}
        style={{ ...INPUT, width: 90, textAlign: "center" }} />
      <button disabled={index === 0} onClick={() => onMove(-1)} style={{ ...ICON_BTN, opacity: index === 0 ? 0.3 : 1 }}>↑</button>
      <button disabled={index === count - 1} onClick={() => onMove(1)} style={{ ...ICON_BTN, opacity: index === count - 1 ? 0.3 : 1 }}>↓</button>
      <button onClick={onRemoveTap} style={{
        ...BTN_BASE, height: 48, padding: "0 14px", fontSize: 13,
        background: confirming ? "rgba(231,76,60,0.35)" : "rgba(231,76,60,0.10)",
        border: "1px solid rgba(231,76,60,0.40)", color: confirming ? "#fff" : "rgba(231,76,60,0.90)",
      }}>{confirming ? t("btn.confirm") : t("btn.remove")}</button>
    </div>
  );
}

// This PC's machine id, and "New machine ID" for a PC cloned from another one's disk image (both then
// report the same id). Tap twice, like Remove.
function ThisPcId({ machineId }: { machineId?: string }) {
  const t = useT();
  const [id, setId] = useState(machineId);
  const [confirming, setConfirming] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => { setId(machineId); }, [machineId]);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const tap = async () => {
    if (!confirming) {
      setConfirming(true);
      timer.current = setTimeout(() => { timer.current = null; setConfirming(false); }, 3000);
      return;
    }
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    setConfirming(false);
    const fresh = await window.timerBridge.newMachineId();
    if (fresh) setId(fresh);
  };
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 12 }}>
      <div style={{ fontSize: 12, opacity: 0.7 }}>
        {t("machines.thisId")}: <span style={{ fontFamily: "monospace" }}>{(id || "").slice(0, 8)}…</span>
      </div>
      <button onClick={tap} style={{
        ...BTN_BASE, alignSelf: "flex-start", padding: "0 16px",
        background: confirming ? "rgba(231,76,60,0.85)" : "rgba(255,255,255,0.06)",
        color: confirming ? "#fff" : "rgba(255,255,255,0.85)",
      }}>{confirming ? t("btn.confirm") : t("machines.newId")}</button>
      <div style={{ fontSize: 12, opacity: 0.5 }}>{t("machines.newIdNote")}</div>
    </div>
  );
}

export function MachinesSection({ settings, onSave }: { settings: AppSettings; onSave: (s: AppSettings) => void }) {
  const t = useT();
  const machines = settings.remoteMachines ?? [];
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearConfirm = () => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    setConfirmId(null);
  };
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  const removeTap = (id: string) => {
    if (confirmId === id) { clearConfirm(); onSave(removeMachine(settings, id)); return; }
    if (timer.current) clearTimeout(timer.current);
    setConfirmId(id);
    timer.current = setTimeout(() => { timer.current = null; setConfirmId(null); }, 3000);
  };

  return (
    <div style={SECTION}>
      <div style={LABEL}>{t("section.machines")}</div>
      <ThisPcId machineId={(settings as AppSettings & { machineId?: string }).machineId} />
      {machines.length === 0 && <div style={{ fontSize: 12, opacity: 0.5 }}>{t("machines.empty")}</div>}
      {machines.map((m, i) => (
        // Touching any other row cancels a pending Remove confirmation.
        <div key={m.id} onPointerDownCapture={() => { if (confirmId && confirmId !== m.id) clearConfirm(); }}>
          <MachineRow
            machine={m} index={i} count={machines.length} confirming={confirmId === m.id}
            onPatch={patch => onSave(updateMachine(settings, m.id, patch))}
            onMove={dir => onSave({ ...settings, remoteMachines: moveItem(machines, i, dir) })}
            onRemoveTap={() => removeTap(m.id)}
          />
        </div>
      ))}
    </div>
  );
}
