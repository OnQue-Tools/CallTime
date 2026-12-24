import type { BridgeMethod } from "../../shared/types";

export type PanelBridge = Pick<Window["timerBridge"], BridgeMethod>;

export function makeRemoteBridge(tabId: string, onError: (message: string) => void): PanelBridge {
  const call = async (method: BridgeMethod, arg?: unknown) => {
    try {
      const r = await window.timerBridge.remoteCommand(tabId, method, arg === undefined ? [] : [arg]);
      if (!r.ok) onError(r.message ?? "Command failed");
      return r;
    } catch (e) {
      onError(e instanceof Error ? e.message : "Command failed");
      return { ok: false } as { ok: boolean; value?: unknown };
    }
  };
  return {
    setTimer: async (opts) => { await call("setTimer", opts); },
    startTimer: async () => { await call("startTimer"); },
    pauseTimer: async () => { await call("pauseTimer"); },
    resetTimer: async () => { await call("resetTimer"); },
    adjustTimer: async (opts) => { await call("adjustTimer", opts); },
    triggerFlash: async (p) => { await call("triggerFlash", p); },
    blackoutOutput: async () => Boolean((await call("blackoutOutput")).value),
  };
}
