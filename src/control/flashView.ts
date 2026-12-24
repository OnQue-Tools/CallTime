import type { FlashMessage } from "../../shared/types";

// Where the control window shows a live flash: on the card that fired it, on a quick button, or
// (when there is neither) on a temporary row at the top of the message list.
export type FlashTarget =
  | { kind: "none" }
  | { kind: "card"; presetId: string }
  | { kind: "quick"; color: "white" | "red" }
  | { kind: "row" };

export function flashTarget(flash: FlashMessage | null, cardIds: string[]): FlashTarget {
  if (!flash) return { kind: "none" };
  if (flash.presetId != null && cardIds.includes(flash.presetId)) return { kind: "card", presetId: flash.presetId };
  // A flash with no text is a full-screen flash: it belongs to the quick button of its colour,
  // wherever it was fired from (this PC, another machine's tab, Companion).
  if (!flash.text) return { kind: "quick", color: flash.color };
  return { kind: "row" };
}

// 1 when the flash has just started, 0 when its time is up.
export function flashProgress(flash: FlashMessage, nowMs: number): number {
  const durationMs = (Number(flash.durationSec) || 0) * 1000;
  if (durationMs <= 0) return 0;
  return Math.min(1, Math.max(0, 1 - (nowMs - flash.triggeredAt) / durationMs));
}
