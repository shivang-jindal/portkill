export type Protocol = "tcp" | "udp";

export interface RawListener {
  protocol: Protocol;
  address: string;
  port: number;
  pid: number | null;
  state?: string;
  processName?: string;
}

/** Extract the port from an address such as 0.0.0.0:3000 or [::1]:8080. */
export function portOf(address: string): number | null {
  const match = /:(\d+)$/.exec(address.trim());
  if (!match) return null;
  const port = Number(match[1]);
  return Number.isInteger(port) && port >= 0 && port <= 65535 ? port : null;
}

/**
 * Parse `netstat -ano` output (Windows) for TCP and UDP rows.
 * Header, blank and non-TCP/UDP lines are ignored.
 */
export function parseNetstat(text: string): RawListener[] {
  const out: RawListener[] = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const parts = line.split(/\s+/);
    const proto = (parts[0] ?? "").toLowerCase();
    const family = proto.startsWith("tcp") ? "tcp" : proto.startsWith("udp") ? "udp" : null;
    if (!family) continue;
    const local = parts[1];
    if (!local) continue;
    const port = portOf(local);
    if (port === null) continue;

    if (family === "tcp") {
      // TCP  local  foreign  state  pid
      if (parts.length < 5) continue;
      const pid = Number(parts[4]);
      if (!Number.isInteger(pid)) continue;
      out.push({ protocol: "tcp", address: local, port, pid, state: parts[3]?.toUpperCase() });
    } else {
      // UDP  local  foreign  pid
      if (parts.length < 4) continue;
      const pid = Number(parts[3]);
      if (!Number.isInteger(pid)) continue;
      out.push({ protocol: "udp", address: local, port, pid });
    }
  }
  return out;
}

/**
 * Parse `lsof -nP -iTCP:<port> -sTCP:LISTEN` style output.
 * COMMAND PID USER FD TYPE DEVICE SIZE/OFF NODE NAME
 */
export function parseLsof(text: string): RawListener[] {
  const out: RawListener[] = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("COMMAND")) continue;
    const parts = line.split(/\s+/);
    if (parts.length < 9) continue;
    const pid = Number(parts[1]);
    if (!Number.isInteger(pid)) continue;
    const addressIndex = parts.findIndex((part) => !part.startsWith("(") && /:\d+$/.test(part));
    if (addressIndex < 0) continue;
    const address = parts[addressIndex];
    const port = portOf(address);
    if (port === null) continue;
    // The NAME column starts with the protocol, e.g. "TCP *:3000 (LISTEN)".
    const protocol = (parts[addressIndex - 1] ?? "").toUpperCase() === "UDP" ? "udp" : "tcp";
    out.push({ protocol, address, port, pid, processName: parts[0] });
  }
  return out;
}

/**
 * Parse `ss -ltnup` (or -ltnp / -lunp) output.
 * LISTEN 0 511 0.0.0.0:3000 0.0.0.0:* users:(("node",pid=1234,fd=20))
 * The PID is only present when ss runs with enough privileges.
 */
export function parseSs(text: string): RawListener[] {
  const out: RawListener[] = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("State")) continue;
    const parts = line.split(/\s+/);
    if (parts.length < 5) continue;
    const state = parts[0];
    const local = parts[3];
    if (!local) continue;
    const port = portOf(local);
    if (port === null) continue;
    const rest = parts.slice(4).join(" ");
    const pidMatch = /pid=(\d+)/.exec(rest);
    const nameMatch = /users:\(\("([^"]+)"/.exec(rest);
    const protocol: Protocol = state.toUpperCase().startsWith("UNCONN") ? "udp" : "tcp";
    out.push({
      protocol,
      address: local,
      port,
      pid: pidMatch ? Number(pidMatch[1]) : null,
      processName: nameMatch ? nameMatch[1] : undefined,
    });
  }
  return out;
}

/** Parse `tasklist /FO CSV /NH` output into PID -> image name. */
export function parseTasklistCsv(text: string): Map<number, string> {
  const names = new Map<number, string>();
  for (const rawLine of text.split(/\r?\n/)) {
    const match = /^"([^"]*)","(\d+)"/.exec(rawLine.trim());
    if (!match) continue;
    names.set(Number(match[2]), match[1]);
  }
  return names;
}

/** Parse PowerShell `Get-NetTCPConnection | Select-Object LocalAddress,LocalPort,OwningProcess | ConvertTo-Json`. */
export function parseGetNetTCPConnectionJson(text: string): RawListener[] {
  const trimmed = text.trim();
  if (!trimmed || trimmed === "null") return [];
  let data: unknown;
  try {
    data = JSON.parse(trimmed);
  } catch {
    return [];
  }
  const rows = Array.isArray(data) ? data : [data];
  const out: RawListener[] = [];
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const record = row as Record<string, unknown>;
    const host = String(record.LocalAddress ?? "");
    const port = Number(record.LocalPort);
    const pid = Number(record.OwningProcess);
    if (!Number.isInteger(port) || !Number.isInteger(pid)) continue;
    out.push({ protocol: "tcp", address: formatAddress(host, port), port, pid });
  }
  return out;
}

/** Join a host and port the way netstat/ss print them. */
export function formatAddress(host: string, port: number): string {
  if (!host) return `*:${port}`;
  return host.includes(":") ? `[${host}]:${port}` : `${host}:${port}`;
}
