import React from "react";

// One line, cut with "…" on the text's own side (the end of a Hebrew name is on the left).
export const ONE_LINE: React.CSSProperties = {
  whiteSpace: "nowrap",
  overflow: "hidden",
  textOverflow: "ellipsis",
  maxWidth: "90vw",
};

// The label under the clock (e.g. the speaker's name). It may be Hebrew: dir="auto" takes the
// direction from the text itself, and bidi isolation keeps it from reordering anything around it.
export function TimerLabel({ label }: { label: string }) {
  return (
    <div dir="auto" style={{
      ...ONE_LINE,
      unicodeBidi: "isolate",
      fontSize: "clamp(18px, 2.5vw, 40px)",
      fontWeight: 700,
      color: "rgba(255,255,255,0.55)",
      letterSpacing: "0.02em",
    }}>
      {label}
    </div>
  );
}
