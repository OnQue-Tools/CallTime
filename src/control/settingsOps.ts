import type { AppSettings, PresetLine, RemoteMachine } from "../../shared/types";

export function addMachine(s: AppSettings, m: RemoteMachine): AppSettings {
  return { ...s, remoteMachines: [...(s.remoteMachines ?? []), m] };
}

export function updateMachine(s: AppSettings, id: string, patch: Partial<Omit<RemoteMachine, "id">>): AppSettings {
  return { ...s, remoteMachines: (s.remoteMachines ?? []).map((m) => (m.id === id ? { ...m, ...patch } : m)) };
}

export function removeMachine(s: AppSettings, id: string): AppSettings {
  return {
    ...s,
    remoteMachines: (s.remoteMachines ?? []).filter((m) => m.id !== id),
    showPresets: (s.showPresets ?? []).map((p) => {
      const lines = { ...p.lines };
      delete lines[id];
      return { ...p, lines };
    }),
  };
}

export function moveItem<T>(list: T[], index: number, dir: -1 | 1): T[] {
  const to = index + dir;
  if (index < 0 || index >= list.length || to < 0 || to >= list.length) return list.slice();
  const out = list.slice();
  [out[index], out[to]] = [out[to], out[index]];
  return out;
}

export function isLineEmpty(line?: PresetLine): boolean {
  return !line || (!line.time && !line.timer && !line.flash && !line.blackout);
}

export function normalizeLine(line: PresetLine): PresetLine {
  const out: PresetLine = { ...line };
  if (out.time) {
    const ms = Math.round(out.time.ms / 1000) * 1000;
    if (!Number.isFinite(ms) || ms === 0 || (out.time.mode === "set" && ms < 0)) delete out.time;
    else out.time = { mode: out.time.mode, ms };
  }
  if (out.flash && out.flash.kind === "custom") {
    const secs = Math.round(out.flash.seconds);
    out.flash = {
      ...out.flash,
      text: out.flash.text.slice(0, 200),
      seconds: Number.isFinite(secs) ? Math.min(600, Math.max(1, secs)) : 1,
    };
  }
  return out;
}
