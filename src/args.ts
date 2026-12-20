import { parseShell, SHELLS } from "./completions.ts";
import type { Shell } from "./completions.ts";

export type Signal = "SIGTERM" | "SIGKILL";

export interface Options {
  port: number;
  json: boolean;
  mode: "prompt" | "dry-run" | "force";
  signal: Signal;
  list: boolean;
  help: boolean;
  completions: Shell | null;
}

export class UsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UsageError";
  }
}

export const HELP = `portkill - free the port that is in use

Usage:
  portkill <port> [--json] [--dry-run | --force] [--signal SIGTERM|SIGKILL]
  portkill --list [--json]
  portkill completions <shell>

Arguments:
  <port>        TCP/UDP port to free (1-65535)
  <shell>       bash, zsh, fish or powershell (pwsh is an alias)

Options:
  --list        List every listening port with its process (no <port> needed)
  --signal <s>  Signal to send first: SIGTERM (default, graceful) or SIGKILL
  --dry-run     Only report what is listening; never kill
  --force, -f   Kill listeners without asking for confirmation
  --json        Print a machine-readable report
  --help, -h    Show this help

Shell completions:
  portkill completions bash       > /etc/bash_completion.d/portkill
  portkill completions zsh        > "\${fpath[1]}/_portkill"
  portkill completions fish       > ~/.config/fish/completions/portkill.fish
  portkill completions powershell # add to your $PROFILE

Without --force, portkill asks before killing when run in a terminal. In
scripts and pipes (no TTY) it only reports, so nothing dies by accident.
--signal SIGKILL skips the graceful step and kills immediately (on Windows
that means taskkill /F). PIDs 4 and below (System, init, kernel threads) are
never killed.

Exit codes: 0 the port is free (or --list succeeded), 1 the port is still in
use, 2 usage or inspection error.`;

/** Accepts SIGTERM/SIGKILL and the short TERM/KILL aliases, case-insensitively. */
export function parseSignal(raw: string): Signal | null {
  const name = raw.toUpperCase();
  if (name === "SIGTERM" || name === "TERM" || name === "15") return "SIGTERM";
  if (name === "SIGKILL" || name === "KILL" || name === "9") return "SIGKILL";
  return null;
}

export function parseArgs(argv: string[]): Options {
  const options: Options = { port: -1, json: false, mode: "prompt", signal: "SIGTERM", list: false, help: false, completions: null };
  const positional: string[] = [];
  let signalGiven = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--json") {
      options.json = true;
    } else if (arg === "--list") {
      options.list = true;
    } else if (arg === "--signal") {
      const raw = argv[++i];
      if (raw === undefined) throw new UsageError("--signal needs a value: SIGTERM or SIGKILL");
      const signal = parseSignal(raw);
      if (!signal) throw new UsageError(`unknown signal: ${raw} (expected SIGTERM or SIGKILL)`);
      options.signal = signal;
      signalGiven = true;
    } else if (arg === "--dry-run") {
      if (options.mode === "force") throw new UsageError("--dry-run and --force cannot be combined");
      options.mode = "dry-run";
    } else if (arg === "--force" || arg === "-f") {
      if (options.mode === "dry-run") throw new UsageError("--dry-run and --force cannot be combined");
      options.mode = "force";
    } else if (arg === "--help" || arg === "-h") {
      options.help = true;
    } else if (arg.startsWith("-")) {
      throw new UsageError(`unknown option: ${arg}`);
    } else {
      positional.push(arg);
    }
  }

  if (options.help) return options;

  if (positional[0] === "completions") {
    if (positional.length > 2) throw new UsageError(`unexpected argument: ${positional[2]}`);
    const raw = positional[1];
    if (raw === undefined) throw new UsageError(`missing <shell> (one of: ${SHELLS.join(", ")})`);
    const shell = parseShell(raw);
    if (!shell) throw new UsageError(`unknown shell: ${raw} (expected one of: ${SHELLS.join(", ")})`);
    options.completions = shell;
    return options;
  }

  if (options.list) {
    if (positional.length > 0) throw new UsageError(`--list takes no <port>, got: ${positional[0]}`);
    if (options.mode === "force") throw new UsageError("--list cannot be combined with --force (nothing is killed)");
    if (signalGiven) throw new UsageError("--list cannot be combined with --signal (nothing is killed)");
    return options;
  }

  if (positional.length === 0) throw new UsageError("missing <port> (or use --list)");
  if (positional.length > 1) throw new UsageError(`unexpected argument: ${positional[1]}`);

  const raw = positional[0];
  const port = Number(raw);
  if (!/^\d+$/.test(raw) || !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new UsageError(`invalid port: ${raw} (expected an integer from 1 to 65535)`);
  }
  options.port = port;
  return options;
}
