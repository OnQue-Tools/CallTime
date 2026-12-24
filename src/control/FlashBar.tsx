import React, { useEffect, useState } from "react";
import type { FlashMessage } from "../../shared/types";
import { flashProgress } from "./flashView";

// A thin bar along the bottom edge of its parent (which must be position: relative), draining
// while the flash is on stage, the same direction as the bar on the stage output. It draws nothing
// once the time is up, so it can never outlive the flash if the clearing snapshot arrives late.
export function FlashBar({ flash }: { flash: FlashMessage }) {
  const [progress, setProgress] = useState(() => flashProgress(flash, Date.now()));

  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const p = flashProgress(flash, Date.now());
      setProgress(p);
      if (p > 0) raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [flash.id, flash.triggeredAt, flash.durationSec]);

  if (progress <= 0) return null;

  return (
    <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: 3, background: "rgba(255,255,255,0.10)", pointerEvents: "none" }}>
      <div style={{
        height: "100%",
        width: `${(progress * 100).toFixed(2)}%`,
        background: flash.color === "red" ? "#e74c3c" : "rgba(255,255,255,0.85)",
      }} />
    </div>
  );
}
