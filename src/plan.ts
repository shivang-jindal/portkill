import type { Listener } from "./find.ts";

export interface Target {
  pid: number;
  allowed: boolean;
  reason: string | null;
}

/**
 * Decide which PIDs may be killed. One entry per PID even when the process
 * holds several sockets. PIDs below 4 are kernel/system processes on every
 * supported platform, and killing ourselves is never useful.
 */
export function planTargets(listeners: Listener[], selfPid: number): Target[] {
  const targets = new Map<number, Target>();
  for (const listener of listeners) {
    const pid = listener.pid;
    if (pid === null || targets.has(pid)) continue;
    if (!Number.isInteger(pid) || pid <= 4) {
      targets.set(pid, { pid, allowed: false, reason: "PID 4 or below is a system process" });
    } else if (pid === selfPid) {
      targets.set(pid, { pid, allowed: false, reason: "that is the portkill process itself" });
    } else {
      targets.set(pid, { pid, allowed: true, reason: null });
    }
  }
  return [...targets.values()];
}
