import { parseShell, SHELLS } from "./completions.ts";
import type { Shell } from "./completions.ts";

export interface Options {
  port: number;
  json: boolean;
  mode: "prompt" | "dry-run" | "force";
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
  portkill <port> [--json] [--dry-run | --force]
  portkill completions <shell>

Arguments:
  <port>        TCP/UDP port to free (1-65535)
  <shell>       bash, zsh, fish or powershell (pwsh is an alias)

Options:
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
PIDs 4 and below (System, init, kernel threads) are never killed.

Exit codes: 0 the port is free, 1 the port is still in use, 2 usage or
inspection error.`;

export function parseArgs(argv: string[]): Options {
  const options: Options = { port: -1, json: false, mode: "prompt", help: false, completions: null };
  const positional: string[] = [];

  for (const arg of argv) {
    if (arg === "--json") {
      options.json = true;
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

  if (positional.length === 0) throw new UsageError("missing <port>");
  if (positional.length > 1) throw new UsageError(`unexpected argument: ${positional[1]}`);

  const raw = positional[0];
  const port = Number(raw);
  if (!/^\d+$/.test(raw) || !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new UsageError(`invalid port: ${raw} (expected an integer from 1 to 65535)`);
  }
  options.port = port;
  return options;
}
