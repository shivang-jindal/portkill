import type { Listener } from "./find.ts";

export interface Action {
  pid: number | null;
  action: "would-kill" | "killed" | "declined" | "refused" | "failed";
  detail: string;
}

export interface Report {
  port: number;
  platform: string;
  mode: "dry-run" | "prompt" | "force";
  listeners: Listener[];
  actions: Action[];
  portFree: boolean;
}

export function formatText(report: Report): string {
  const lines: string[] = [];
  const count = report.listeners.length;

  if (count === 0) {
    lines.push(`Port ${report.port} is free.`);
  } else {
    lines.push(`Port ${report.port} is in use by ${count} listener${count === 1 ? "" : "s"}:`);
    for (const listener of report.listeners) {
      const name = listener.processName ?? "unknown process";
      const pid = listener.pid === null ? "PID unknown" : `PID ${listener.pid}`;
      lines.push(`  ${pid}  ${name}  ${listener.protocol}  ${listener.address}`);
      if (listener.command) lines.push(`    command: ${listener.command}`);
    }
  }

  for (const action of report.actions) lines.push(action.detail);

  if (report.mode === "dry-run" && count > 0 && report.actions.some((action) => action.action === "would-kill")) {
    lines.push("Dry run: nothing was killed. Rerun with --force to kill.");
  }
  if (count > 0 && report.portFree) lines.push(`Port ${report.port} is now free.`);
  if (count > 0 && !report.portFree && report.mode !== "dry-run") lines.push(`Port ${report.port} is still in use.`);

  return lines.join("\n");
}

export function formatJson(report: Report): string {
  return JSON.stringify(report, null, 2);
}

export interface ListReport {
  platform: string;
  listeners: Listener[];
}

/** One aligned table row per listening socket, sorted by the caller. */
export function formatListText(listeners: Listener[]): string {
  if (listeners.length === 0) return "No listening ports found.";
  const header = ["PORT", "PROTO", "ADDRESS", "PID", "PROCESS"];
  const rows = listeners.map((listener) => [
    String(listener.port),
    listener.protocol,
    listener.address,
    listener.pid === null ? "?" : String(listener.pid),
    listener.processName ?? "unknown",
  ]);
  const widths = header.map((cell, i) => Math.max(cell.length, ...rows.map((row) => row[i].length)));
  const line = (cells: string[]): string =>
    cells.map((cell, i) => (i === cells.length - 1 ? cell : cell.padEnd(widths[i]))).join("  ");
  const count = `${listeners.length} socket${listeners.length === 1 ? "" : "s"}`;
  return [`Listening ports (${count}):`, line(header), ...rows.map(line)].join("\n");
}

export function formatListJson(report: ListReport): string {
  return JSON.stringify(report, null, 2);
}
