import React, { useContext, createContext } from "react";

// ─── i18n context ─────────────────────────────────────────────────────────────
export const I18nCtx = createContext<(key: string) => string>((k) => k);
export const useT = () => useContext(I18nCtx);


// ─── Helpers ───

export function parseDurationMs(input: string): number | null {
  const t = input.trim();
  const colon = t.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (colon) {
    const [, a, b, c] = colon;
    return c !== undefined
      ? (parseInt(a) * 3600 + parseInt(b) * 60 + parseInt(c)) * 1000
      : (parseInt(a) * 60 + parseInt(b)) * 1000;
  }
  const plain = t.match(/^(\d+)$/);
  if (plain) return parseInt(plain[1]) * 60 * 1000;
  const hms = t.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/i);
  if (hms && t.length > 0) {
    const total = ((parseInt(hms[1] || "0") * 3600) + (parseInt(hms[2] || "0") * 60) + parseInt(hms[3] || "0")) * 1000;
    if (total > 0) return total;
  }
  return null;
}

export function fmtMs(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return "--:--";
  const total = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function genId() { return `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`; }

export function msToInput(ms: number): string {
  const m = Math.floor(ms / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export const SECTION: React.CSSProperties = {
  borderRadius: 14,
  border: "1px solid rgba(255,255,255,0.09)",
  background: "linear-gradient(165deg,#1c1c1f,#141416)",
  boxShadow: "0 1px 0 rgba(255,255,255,0.07) inset, 0 4px 14px rgba(0,0,0,0.55)",
  padding: "14px 16px",
};

export const LABEL: React.CSSProperties = {
  fontSize: 10, fontWeight: 900, letterSpacing: "0.12em",
  textTransform: "uppercase", opacity: 0.45, marginBottom: 8,
};

export const BTN_BASE: React.CSSProperties = {
  border: "1px solid rgba(255,255,255,0.14)",
  borderRadius: 14, cursor: "pointer",
  fontWeight: 800, fontSize: 15,
  minHeight: 48,
  transition: "all 120ms ease",
  display: "inline-flex", alignItems: "center", justifyContent: "center",
  gap: 6,
};

