import React, { useEffect, useRef, useState } from "react";
import type { AppSettings, PresetLine, PresetMessage, RemoteTabState, ShowPreset } from "../../shared/types";
import { useT, SECTION, LABEL, BTN_BASE, genId, parseDurationMs, msToInput } from "./ui";
import { moveItem, isLineEmpty, normalizeLine } from "./settingsOps";

const INPUT: React.CSSProperties = {
  height: 48, background: "rgba(255,255,255,0.07)", border: "1px solid rgba(255,255,255,0.15)",
  borderRadius: 8, color: "#fff", fontSize: 14, fontWeight: 700, padding: "4px 10px", outline: "none", minWidth: 0,
};
const ICON_BTN: React.CSSProperties = {
  ...BTN_BASE, width: 48, padding: 0, background: "rgba(255,255,255,0.06)", color: "rgba(255,255,255,0.80)",
};
const ROW_LABEL: React.CSSProperties = { width: 78, fontSize: 12, fontWeight: 800, opacity: 0.6, flexShrink: 0 };

// ─── Small segmented control ──────────────────────────────────────────────────

// A tap on the segment that is already active does nothing (it must not reset that row).
function Seg<T extends string>({ value, options, onChange }: {
  value: T; options: { value: T; label: string }[]; onChange: (v: T) => void;
}) {
  return (
    <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
      {options.map(o => {
        const active = o.value === value;
        return (
          <button key={o.value} onClick={() => { if (o.value !== value) onChange(o.value); }} style={{
            ...BTN_BASE, height: 48, padding: "0 12px", fontSize: 13,
            background: active ? "rgba(0,229,160,0.18)" : "rgba(255,255,255,0.05)",
            border: active ? "1px solid rgba(0,229,160,0.50)" : "1px solid rgba(255,255,255,0.12)",
            color: active ? "#00e5a0" : "rgba(255,255,255,0.70)",
          }}>{o.label}</button>
        );
      })}
    </div>
  );
}

// ─── Time text <-> value ──────────────────────────────────────────────────────

type TimeMode = "none" | "set" | "adjust";

/** "set": parseDurationMs. "adjust": optional +/- then anything parseDurationMs accepts. null = invalid. */
function parseTime(mode: "set" | "adjust", text: string): number | null {
  const s = text.trim();
  if (mode === "set") return parseDurationMs(s);
  const m = s.match(/^([+-])?\s*(.*)$/);
  const ms = m ? parseDurationMs(m[2]) : null;
  if (ms === null) return null;
  return m![1] === "-" ? -ms : ms;
}

function timeToText(time: PresetLine["time"]): string {
  if (!time) return "";
  return time.mode === "set" ? msToInput(time.ms) : `${time.ms < 0 ? "-" : "+"}${msToInput(Math.abs(time.ms))}`;
}

// ─── One machine's four optional rows ─────────────────────────────────────────

export function LineEditor({ line, flashOptions, onChange }: {
  line: PresetLine;
  flashOptions: PresetMessage[] | null; // null = machine offline, custom only
  onChange: (line: PresetLine) => void;
}) {
  const t = useT();
  const [timeMode, setTimeMode] = useState<TimeMode>(line.time?.mode ?? "none");
  const [timeText, setTimeText] = useState(timeToText(line.time));
  const [secondsText, setSecondsText] = useState(line.flash?.kind === "custom" ? String(line.flash.seconds) : "10");

  const emit = (patch: Partial<PresetLine>) => {
    const next: PresetLine = { ...line, ...patch };
    (Object.keys(next) as (keyof PresetLine)[]).forEach(k => { if (next[k] === undefined) delete next[k]; });
    onChange(next);
  };

  const timeInvalid = timeMode !== "none" && timeText.trim() !== "" && parseTime(timeMode, timeText) === null;
  const applyTime = (mode: TimeMode, text: string) => {
    if (mode === "none") { emit({ time: undefined }); return; }
    const ms = text.trim() === "" ? null : parseTime(mode, text);
    emit({ time: ms === null ? undefined : { mode, ms } }); // an invalid row is not saved
  };

  const timer = line.timer ?? "none";
  const blackout = line.blackout ?? "none";
  const flashKind = line.flash?.kind ?? "none";
  const none = t("line.none");
  const saved = line.flash?.kind === "saved" ? line.flash : null;
  const optionIds = (flashOptions ?? []).map(m => m.id);
  const savedMissing = saved && !optionIds.includes(saved.presetId);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      {/* Time */}
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <div style={ROW_LABEL}>{t("line.time")}</div>
        <Seg<TimeMode> value={timeMode} onChange={m => { setTimeMode(m); setTimeText(""); applyTime(m, ""); }}
          options={[{ value: "none", label: none }, { value: "set", label: t("line.time.set") }, { value: "adjust", label: t("line.time.adjust") }]} />
        {timeMode !== "none" && (
          <input value={timeText} placeholder={timeMode === "set" ? "20:00" : "-2 / +1:30"}
            onChange={e => { setTimeText(e.target.value); applyTime(timeMode, e.target.value); }}
            style={{ ...INPUT, width: 120, textAlign: "center", borderColor: timeInvalid ? "#e74c3c" : "rgba(255,255,255,0.15)", background: timeInvalid ? "rgba(231,76,60,0.15)" : INPUT.background as string }} />
        )}
      </div>

      {/* Timer */}
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <div style={ROW_LABEL}>{t("line.timer")}</div>
        <Seg value={timer} onChange={v => emit({ timer: v === "none" ? undefined : v })}
          options={[{ value: "none", label: none }, { value: "start", label: t("line.start") }, { value: "pause", label: t("line.pause") }, { value: "reset", label: t("line.reset") }]} />
      </div>

      {/* Flash */}
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <div style={ROW_LABEL}>{t("line.flash")}</div>
        <Seg<"none" | "saved" | "custom"> value={flashKind}
          onChange={k => {
            if (k === "none") emit({ flash: undefined });
            else if (k === "custom") emit({ flash: { kind: "custom", text: "", color: "white", seconds: parseInt(secondsText) || 10 } });
            else {
              const first = (flashOptions ?? [])[0];
              emit({ flash: first ? { kind: "saved", presetId: first.id, color: first.color, label: first.text } : undefined });
            }
          }}
          options={[
            { value: "none", label: none },
            ...((flashOptions && (flashOptions.length > 0 || saved)) ? [{ value: "saved" as const, label: t("line.flash.saved") }] : []),
            { value: "custom", label: t("line.flash.custom") },
          ]} />
        {flashOptions === null && <div style={{ fontSize: 11, opacity: 0.5, flexBasis: "100%" }}>{t("line.offlineHint")}</div>}
      </div>
      {saved && (
        <div style={{ display: "flex", paddingLeft: 86 }}>
          <select value={saved.presetId}
            onChange={e => {
              const m = (flashOptions ?? []).find(x => x.id === e.target.value);
              if (m) emit({ flash: { kind: "saved", presetId: m.id, color: m.color, label: m.text } });
            }}
            style={{ ...INPUT, flex: 1 }}>
            {savedMissing && <option value={saved.presetId}>{saved.label}</option>}
            {(flashOptions ?? []).map(m => <option key={m.id} value={m.id}>{m.text}</option>)}
          </select>
        </div>
      )}
      {line.flash?.kind === "custom" && (() => {
        const f = line.flash;
        return (
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", paddingLeft: 86 }}>
            <input dir="auto" value={f.text} maxLength={200} onChange={e => emit({ flash: { ...f, text: e.target.value } })} style={{ ...INPUT, flex: "1 1 180px" }} />
            <Seg<"white" | "red"> value={f.color} onChange={c => emit({ flash: { ...f, color: c } })}
              options={[{ value: "white", label: "⚪" }, { value: "red", label: "🔴" }]} />
            <input type="number" min={1} max={600} value={secondsText}
              onChange={e => { setSecondsText(e.target.value); emit({ flash: { ...f, seconds: parseInt(e.target.value) || 1 } }); }}
              style={{ ...INPUT, width: 80, textAlign: "center" }} />
            <span style={{ fontSize: 12, opacity: 0.6 }}>s</span>
          </div>
        );
      })()}

      {/* Blackout */}
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <div style={ROW_LABEL}>{t("line.blackout")}</div>
        <Seg value={blackout} onChange={v => emit({ blackout: v === "none" ? undefined : v })}
          options={[{ value: "none", label: none }, { value: "on", label: t("line.on") }, { value: "off", label: t("line.off") }, { value: "toggle", label: t("line.toggle") }]} />
      </div>
    </div>
  );
}

// ─── Preset editor ────────────────────────────────────────────────────────────

function PresetEditor({ preset, settings, remoteTabs, onSave, onCancel }: {
  preset: ShowPreset; settings: AppSettings; remoteTabs: Record<string, RemoteTabState>;
  onSave: (p: ShowPreset) => void; onCancel: () => void;
}) {
  const t = useT();
  const [name, setName] = useState(preset.name);
  const [lines, setLines] = useState<Record<string, PresetLine>>(preset.lines);

  const targets = [
    { key: "local", title: t("tabs.thisPc"), flash: settings.presets as PresetMessage[] | null },
    ...(settings.remoteMachines ?? []).map(m => ({
      key: m.id, title: m.name, flash: (remoteTabs[m.id]?.snapshot?.settings.presets ?? null) as PresetMessage[] | null,
    })),
  ];

  const save = () => {
    const out: Record<string, PresetLine> = {};
    for (const tg of targets) {
      const l = lines[tg.key];
      if (!l) continue;
      const n = normalizeLine(l);
      if (!isLineEmpty(n)) out[tg.key] = n;
    }
    onSave({ ...preset, name: name.trim() || preset.name, lines: out });
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <input value={name} placeholder={t("showPresets.name")} maxLength={60} onChange={e => setName(e.target.value)} style={{ ...INPUT, fontSize: 16 }} />
      {targets.map(tg => (
        <div key={tg.key} style={{ border: "1px solid rgba(255,255,255,0.09)", borderRadius: 10, padding: "10px 12px", background: "rgba(255,255,255,0.03)" }}>
          <div style={{ fontSize: 13, fontWeight: 900, marginBottom: 8 }}>{tg.title}</div>
          <LineEditor line={lines[tg.key] ?? {}} flashOptions={tg.flash} onChange={l => setLines(prev => ({ ...prev, [tg.key]: l }))} />
        </div>
      ))}
      <div style={{ display: "flex", gap: 8 }}>
        <button onClick={save} style={{ ...BTN_BASE, flex: 1, height: 52, background: "rgba(0,229,160,0.18)", border: "1px solid rgba(0,229,160,0.50)", color: "#00e5a0" }}>{t("btn.save")}</button>
        <button onClick={onCancel} style={{ ...BTN_BASE, height: 52, padding: "0 18px", background: "rgba(255,255,255,0.06)", color: "rgba(255,255,255,0.80)" }}>{t("btn.cancel")}</button>
      </div>
    </div>
  );
}

// ─── Section ──────────────────────────────────────────────────────────────────

export function ShowPresetsSection({ settings, remoteTabs, onSave }: {
  settings: AppSettings; remoteTabs: Record<string, RemoteTabState>; onSave: (s: AppSettings) => void;
}) {
  const t = useT();
  const presets = settings.showPresets ?? [];
  const [editingId, setEditingId] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearConfirm = () => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    setConfirmId(null);
  };
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  const removeTap = (id: string) => {
    if (confirmId === id) {
      clearConfirm();
      if (editingId === id) setEditingId(null);
      onSave({ ...settings, showPresets: presets.filter(p => p.id !== id) });
      return;
    }
    if (timer.current) clearTimeout(timer.current);
    setConfirmId(id);
    timer.current = setTimeout(() => { timer.current = null; setConfirmId(null); }, 3000);
  };

  const addPreset = () => {
    const p: ShowPreset = { id: genId(), name: `Preset ${presets.length + 1}`, lines: {} };
    onSave({ ...settings, showPresets: [...presets, p] });
    setEditingId(p.id);
  };

  const savePreset = (p: ShowPreset) => {
    const list = presets.some(x => x.id === p.id) ? presets.map(x => (x.id === p.id ? p : x)) : [...presets, p];
    onSave({ ...settings, showPresets: list });
    setEditingId(null);
  };

  return (
    <div style={SECTION}>
      <div style={LABEL}>{t("section.showPresets")}</div>
      {presets.length === 0 && <div style={{ fontSize: 12, opacity: 0.5, marginBottom: 8 }}>{t("showPresets.empty")}</div>}
      {presets.map((p, i) => (
        // Touching any other row cancels a pending Remove confirmation.
        <div key={p.id} onPointerDownCapture={() => { if (confirmId && confirmId !== p.id) clearConfirm(); }}
          style={{ borderTop: i ? "1px solid rgba(255,255,255,0.07)" : "none", padding: "8px 0" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <div style={{ flex: 1, minWidth: 0, fontSize: 14, fontWeight: 800, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.name}</div>
            <button onClick={() => setEditingId(editingId === p.id ? null : p.id)} style={{ ...ICON_BTN, background: editingId === p.id ? "rgba(0,229,160,0.18)" : ICON_BTN.background }}>✎</button>
            <button disabled={i === 0} onClick={() => onSave({ ...settings, showPresets: moveItem(presets, i, -1) })} style={{ ...ICON_BTN, opacity: i === 0 ? 0.3 : 1 }}>↑</button>
            <button disabled={i === presets.length - 1} onClick={() => onSave({ ...settings, showPresets: moveItem(presets, i, 1) })} style={{ ...ICON_BTN, opacity: i === presets.length - 1 ? 0.3 : 1 }}>↓</button>
            <button onClick={() => removeTap(p.id)} style={{
              ...BTN_BASE, height: 48, padding: "0 14px", fontSize: 13,
              background: confirmId === p.id ? "rgba(231,76,60,0.35)" : "rgba(231,76,60,0.10)",
              border: "1px solid rgba(231,76,60,0.40)", color: confirmId === p.id ? "#fff" : "rgba(231,76,60,0.90)",
            }}>{confirmId === p.id ? t("btn.confirm") : t("btn.remove")}</button>
          </div>
          {editingId === p.id && (
            <div style={{ marginTop: 10 }}>
              <PresetEditor preset={p} settings={settings} remoteTabs={remoteTabs} onSave={savePreset} onCancel={() => setEditingId(null)} />
            </div>
          )}
        </div>
      ))}
      <button onClick={addPreset} style={{ ...BTN_BASE, width: "100%", height: 52, marginTop: 8, background: "rgba(255,255,255,0.04)", border: "1px dashed rgba(255,255,255,0.18)", color: "rgba(255,255,255,0.65)", fontSize: 13 }}>
        {t("showPresets.add")}
      </button>
    </div>
  );
}
