import { parseGetNetTCPConnectionJson, parseLsof, parseNetstat, parseSs, parseTasklistCsv } from "./parse.ts";
import type { RawListener } from "./parse.ts";

export interface RunResult {
  status: number | null;
  stdout: string;
  stderr: string;
  /** Error code such as ENOENT when the command could not be spawned. */
  error?: string;
}

export type Runner = (command: string, args: string[], options?: { timeout?: number }) => RunResult;

export interface Listener {
  pid: number | null;
  protocol: "tcp" | "udp";
  address: string;
  port: number;
  processName: string | null;
  command: string | null;
}

export interface FindDeps {
  platform: NodeJS.Platform;
  run: Runner;
}

function isListening(row: RawListener): boolean {
  if (row.protocol === "udp") return true;
  return (row.state ?? "").toUpperCase() === "LISTENING";
}

function dedupe(rows: RawListener[]): RawListener[] {
  const seen = new Set<string>();
  const out: RawListener[] = [];
  for (const row of rows) {
    const key = `${row.protocol}|${row.address}|${row.pid ?? "?"}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(row);
  }
  return out;
}

function windowsCommandLine(pid: number, run: Runner): string | null {
  const result = run(
    "powershell",
    ["-NoProfile", "-NonInteractive", "-Command", `(Get-CimInstance Win32_Process -Filter 'ProcessId=${pid}').CommandLine`],
    { timeout: 5000 },
  );
  const line = result.stdout.trim();
  return result.status === 0 && line && line !== "null" ? line : null;
}

function posixCommandLine(pid: number, run: Runner): string | null {
  const result = run("ps", ["-o", "command=", "-p", String(pid)], { timeout: 5000 });
  const line = result.stdout.trim();
  return result.status === 0 && line ? line : null;
}

function toListeners(rows: RawListener[], names: Map<number, string>, commandFor: (pid: number) => string | null): Listener[] {
  return dedupe(rows).map((row) => ({
    pid: row.pid,
    protocol: row.protocol,
    address: row.address,
    port: row.port,
    processName: row.processName ?? (row.pid === null ? null : names.get(row.pid) ?? null),
    command: row.pid === null ? null : commandFor(row.pid),
  }));
}

/** Stable order for listings: port, then protocol, then address. */
function sortListeners(listeners: Listener[]): Listener[] {
  return listeners.sort(
    (a, b) =>
      a.port - b.port ||
      a.protocol.localeCompare(b.protocol) ||
      a.address.localeCompare(b.address) ||
      (a.pid ?? -1) - (b.pid ?? -1),
  );
}

function findWindows(port: number, deps: FindDeps): Listener[] {
  const netstat = deps.run("netstat", ["-ano"]);
  const raw = netstat.status === 0 ? parseNetstat(netstat.stdout) : [];
  let rows = raw.filter(isListening);

  if (rows.length === 0 && raw.length === 0) {
    // netstat missing or unparsable (localized output): ask PowerShell instead.
    const result = deps.run(
      "powershell",
      ["-NoProfile", "-NonInteractive", "-Command", `Get-NetTCPConnection -LocalPort ${port} -State Listen -ErrorAction SilentlyContinue | Select-Object LocalAddress,LocalPort,OwningProcess | ConvertTo-Json -Compress`],
      { timeout: 15000 },
    );
    if (result.status === 0) rows = parseGetNetTCPConnectionJson(result.stdout);
    else if (netstat.status !== 0) {
      throw new Error("cannot inspect ports: 'netstat' failed and PowerShell Get-NetTCPConnection is unavailable");
    }
  }

  const names = new Map<number, string>();
  const scoped = rows.filter((row) => row.port === port);
  if (scoped.length > 0) {
    const tasklist = deps.run("tasklist", ["/FO", "CSV", "/NH"]);
    if (tasklist.status === 0) {
      for (const [pid, name] of parseTasklistCsv(tasklist.stdout)) names.set(pid, name);
    }
  }

  const commands = new Map<number, string | null>();
  const commandFor = (pid: number): string | null => {
    if (!commands.has(pid)) commands.set(pid, windowsCommandLine(pid, deps.run));
    return commands.get(pid) ?? null;
  };

  return toListeners(scoped, names, commandFor);
}

function findPosix(port: number, deps: FindDeps): Listener[] {
  const rows: RawListener[] = [];
  const tcp = deps.run("lsof", ["-nP", `-iTCP:${port}`, "-sTCP:LISTEN"]);
  const lsofAvailable = tcp.error === undefined && tcp.status !== null;
  if (tcp.status === 0) rows.push(...parseLsof(tcp.stdout));

  const udp = deps.run("lsof", ["-nP", `-iUDP:${port}`]);
  if (udp.status === 0) rows.push(...parseLsof(udp.stdout));

  if (!lsofAvailable) {
    const ss = deps.run("ss", ["-H", "-ltnup"]);
    if (ss.status === 0) {
      rows.push(...parseSs(ss.stdout));
    } else {
      throw new Error("cannot inspect ports: neither 'lsof' nor 'ss' is available");
    }
  }

  const names = new Map<number, string>();
  const commands = new Map<number, string | null>();
  const commandFor = (pid: number): string | null => {
    if (!commands.has(pid)) commands.set(pid, posixCommandLine(pid, deps.run));
    return commands.get(pid) ?? null;
  };

  return toListeners(rows, names, commandFor);
}

/**
 * List every listening TCP/UDP socket on the machine, sorted by port.
 * Command lines are left out on purpose: resolving them spawns one process per
 * PID, which is fine for a single port but far too slow for a full listing.
 */
export function findAllListeners(deps: FindDeps): Listener[] {
  return deps.platform === "win32" ? findAllWindows(deps) : findAllPosix(deps);
}

function findAllWindows(deps: FindDeps): Listener[] {
  const netstat = deps.run("netstat", ["-ano"]);
  if (netstat.status !== 0) throw new Error("cannot inspect ports: 'netstat' failed");
  const rows = parseNetstat(netstat.stdout).filter(isListening);

  if (rows.length === 0) {
    // Nothing parsed: likely localized output. Ask PowerShell for the whole table.
    const result = deps.run(
      "powershell",
      ["-NoProfile", "-NonInteractive", "-Command", "Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | Select-Object LocalAddress,LocalPort,OwningProcess | ConvertTo-Json -Compress"],
      { timeout: 30000 },
    );
    if (result.status === 0) rows.push(...parseGetNetTCPConnectionJson(result.stdout));
  }

  const names = new Map<number, string>();
  if (rows.length > 0) {
    const tasklist = deps.run("tasklist", ["/FO", "CSV", "/NH"]);
    if (tasklist.status === 0) {
      for (const [pid, name] of parseTasklistCsv(tasklist.stdout)) names.set(pid, name);
    }
  }

  return sortListeners(toListeners(rows, names, () => null));
}

function findAllPosix(deps: FindDeps): Listener[] {
  const rows: RawListener[] = [];
  const tcp = deps.run("lsof", ["-nP", "-iTCP", "-sTCP:LISTEN"]);
  const lsofAvailable = tcp.error === undefined && tcp.status !== null;
  if (tcp.status === 0) rows.push(...parseLsof(tcp.stdout));

  const udp = deps.run("lsof", ["-nP", "-iUDP"]);
  if (udp.status === 0) rows.push(...parseLsof(udp.stdout));

  if (!lsofAvailable) {
    const ss = deps.run("ss", ["-H", "-ltnup"]);
    if (ss.status === 0) rows.push(...parseSs(ss.stdout));
    else throw new Error("cannot inspect ports: neither 'lsof' nor 'ss' is available");
  }

  return sortListeners(toListeners(rows, new Map(), () => null));
}

/** Find every process bound to a TCP/UDP port using the platform's own tools. */
export function findListeners(port: number, deps: FindDeps): Listener[] {
  return deps.platform === "win32" ? findWindows(port, deps) : findPosix(port, deps);
}
