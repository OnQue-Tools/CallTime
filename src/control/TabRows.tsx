import React from "react";
import type { RemoteMachine, RemoteStatus, RemoteTabState, ShowPreset } from "../../shared/types";
import { useT, LABEL, BTN_BASE } from "./ui";

// One line under the top bar; scrolls sideways when full (the `ct-row` class thins its scrollbar).
const ROW: React.CSSProperties = {
  display: "flex", alignItems: "center", gap: 6,
  padding: "6px 14px", overflowX: "auto", overflowY: "hidden", whiteSpace: "nowrap",
  borderBottom: "1px solid rgba(255,255,255,0.07)", background: "rgba(0,0,0,0.20)", flexShrink: 0,
};

const ITEM: React.CSSProperties = { ...BTN_BASE, height: 48, padding: "0 14px", fontSize: 14, flexShrink: 0 };

const DOT_COLOR: Record<RemoteStatus, string> = {
  connected: "#2ecc71",
  connecting: "rgba(255,255,255,0.25)",
  offline: "#e74c3c",
};

function TabButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button onClick={onClick} style={{
      ...ITEM,
      background: active ? "rgba(0,229,160,0.18)" : "rgba(255,255,255,0.05)",
      border: `1px solid ${active ? "rgba(0,229,160,0.50)" : "rgba(255,255,255,0.10)"}`,
      color: active ? "#00e5a0" : "rgba(255,255,255,0.75)",
    }}>
      {children}
    </button>
  );
}

export function MachineTabs({ machines, tabs, selected, missed, onSelect, onAdd }: {
  machines: RemoteMachine[];
  tabs: Record<string, RemoteTabState>;
  selected: string;
  missed: Record<string, string>;
  onSelect: (id: string) => void;
  onAdd: () => void;
}) {
  const t = useT();
  return (
    <div className="ct-row" style={ROW}>
      <TabButton active={selected === "local"} onClick={() => onSelect("local")}>{t("tabs.thisPc")}</TabButton>
      {machines.map(m => {
        const status = tabs[m.id]?.status ?? "connecting";
        return (
          <TabButton key={m.id} active={selected === m.id} onClick={() => onSelect(m.id)}>
            <span style={{
              width: 8, height: 8, borderRadius: "50%", flexShrink: 0, background: DOT_COLOR[status],
              boxShadow: status === "connected" ? `0 0 8px ${DOT_COLOR.connected}` : "none",
            }} />
            {m.name}
            {missed[m.id] && (
              <span style={{
                fontSize: 11, fontWeight: 900, color: "#fff", background: "rgba(231,76,60,0.85)",
                borderRadius: 999, padding: "3px 8px", marginLeft: 2,
              }}>
                {t("tabs.missed")}: {missed[m.id]}
              </span>
            )}
          </TabButton>
        );
      })}
      <button onClick={onAdd} title={t("machine.add.title")} style={{
        ...ITEM, width: 48, padding: 0, fontSize: 22, marginLeft: "auto",
        background: "rgba(255,255,255,0.06)", color: "rgba(255,255,255,0.75)",
      }}>
        +
      </button>
    </div>
  );
}

export function ShowPresetRow({ presets, onFire }: { presets: ShowPreset[]; onFire: (id: string) => void }) {
  const t = useT();
  if (presets.length === 0) return null;
  return (
    <div className="ct-row" style={ROW}>
      <span style={{ ...LABEL, marginBottom: 0, flexShrink: 0, marginRight: 4 }}>{t("presets.row")}</span>
      {presets.map(p => (
        // A tapped button keeps focus, so a stray Space/Enter would re-fire the preset on every
        // machine: keyboard clicks (detail 0) are ignored and the button lets go of focus.
        <button key={p.id} onClick={e => {
          if (e.detail === 0) return;
          onFire(p.id);
          e.currentTarget.blur();
        }} style={{
          ...ITEM, background: "rgba(255,255,255,0.07)", border: "1px solid rgba(255,255,255,0.20)",
          color: "rgba(255,255,255,0.92)",
        }}>
          {p.name}
        </button>
      ))}
    </div>
  );
}
