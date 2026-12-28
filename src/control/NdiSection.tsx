import React from "react";
import type { AppSettings, NdiStatus } from "../../shared/types";
import { useT, SECTION, LABEL } from "./ui";

const FRAME_RATES = [25, 30, 50, 60];
const SEP = "  ·  ";

// One line: what is going out and who takes it, or why it isn't going out. "" before the app has answered.
export function ndiLine(status: NdiStatus | null, t: (key: string) => string): string {
  if (!status) return "";
  if (!status.on) return t("ndi.off");
  if (!status.sending) return status.error ? `${t("ndi.error")}: ${status.error}` : t("ndi.off");
  const who = status.receivers === 0 ? t("ndi.receivers.none")
    : status.receivers === 1 ? t("ndi.receivers.one")
    : t("ndi.receivers.many").replace("{n}", String(status.receivers));
  // the source name is Latin: keep it whole and left to right inside a Hebrew line
  const source = isRtl(t) ? `\u2066${status.source}\u2069` : status.source;
  const parts = [`${t("ndi.sending")} ${source}`, `${status.width}×${status.height}`, `${status.fps} fps`, who];
  if (status.error) parts.push(status.error);
  return parts.join(SEP);
}

// Hebrew is the one right-to-left language here; its wording for this key starts with a Hebrew letter.
function isRtl(t: (key: string) => string): boolean {
  return /^[\u0590-\u05ff]/.test(t("ndi.sending"));
}

export function NdiSection({ settings, status, onSave }: {
  settings: AppSettings;
  status: NdiStatus | null;
  onSave: (s: AppSettings) => void;
}) {
  const t = useT();
  const on = settings.ndiEnabled === true;
  const fps = FRAME_RATES.includes(Number(settings.ndiFps)) ? Number(settings.ndiFps) : 25;
  const line = ndiLine(status, t);
  const sending = !!status?.sending;
  const failed = !!status?.error;

  // Not built for this system (Linux): say where it is, and offer no switch to a thing that cannot start.
  if (status?.unsupported) {
    return (
      <div style={SECTION}>
        <div style={LABEL}>{t("section.ndi")}</div>
        <div style={{ fontSize: 12, opacity: 0.6 }}>{t("ndi.unsupported")}</div>
      </div>
    );
  }

  return (
    <div style={SECTION}>
      <div style={LABEL}>{t("section.ndi")}</div>
      <label style={{ display: "flex", alignItems: "center", gap: 12, cursor: "pointer", padding: "4px 0" }}>
        <div
          role="switch" aria-checked={on} aria-label={t("ndi.enable.title")}
          onClick={() => onSave({ ...settings, ndiEnabled: !on })}
          style={{
            width: 42, height: 24, borderRadius: 12, position: "relative",
            background: on ? "rgba(46,204,113,0.50)" : "rgba(255,255,255,0.12)",
            border: `1px solid ${on ? "rgba(46,204,113,0.70)" : "rgba(255,255,255,0.18)"}`,
            transition: "all 200ms ease", flexShrink: 0,
          }}
        >
          <div style={{
            width: 18, height: 18, borderRadius: "50%", background: "#fff",
            position: "absolute", top: 2, transition: "left 200ms ease",
            left: on ? 20 : 2,
            boxShadow: "0 1px 4px rgba(0,0,0,0.40)",
          }} />
        </div>
        <div>
          <div style={{ fontWeight: 800, fontSize: 13 }}>{t("ndi.enable.title")}</div>
          <div style={{ fontSize: 11, opacity: 0.45, marginTop: 2 }}>{t("ndi.enable.hint")}</div>
        </div>
      </label>

      <div style={{ height: 1, background: "rgba(255,255,255,0.07)", margin: "8px 0" }} />

      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, opacity: 0.70, fontWeight: 700 }}>
          {t("ndi.fps")}
          <select
            value={fps}
            onChange={(e) => onSave({ ...settings, ndiFps: Number(e.target.value) })}
            style={{ height: 40, background: "#1c1c1f", border: "1px solid rgba(255,255,255,0.15)", borderRadius: 8, color: "#fff", fontSize: 14, fontWeight: 700, padding: "4px 8px", outline: "none" }}
          >
            {FRAME_RATES.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
        </label>
        <div style={{ fontSize: 12, fontWeight: 700, display: "flex", alignItems: "center", gap: 6, minWidth: 0, flex: 1 }}>
          <span style={{
            width: 8, height: 8, borderRadius: "50%", flexShrink: 0,
            background: sending && !failed ? "#2ecc71" : failed ? "#e74c3c" : "rgba(255,255,255,0.25)",
            boxShadow: sending && !failed ? "0 0 8px #2ecc71" : "none",
          }} />
          <span style={{ opacity: 0.75, overflow: "hidden", textOverflow: "ellipsis" }}>{line}</span>
        </div>
      </div>
      <div style={{ fontSize: 11, opacity: 0.45, marginTop: 8 }}>{t(status?.mac ? "ndi.help.mac" : "ndi.help")}</div>
      <div style={{ fontSize: 10, opacity: 0.35, marginTop: 6 }}>
        {t("ndi.trademark")}{" "}
        <a dir="ltr" href="https://ndi.video" style={{ color: "inherit" }}
          onClick={(e) => { e.preventDefault(); window.timerBridge.openNdiSite(); }}>ndi.video</a>
      </div>
    </div>
  );
}
