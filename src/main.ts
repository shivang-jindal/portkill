import { spawnSync } from "node:child_process";
import { createInterface } from "node:readline/promises";
import { HELP, parseArgs, UsageError } from "./args.ts";
import { completion } from "./completions.ts";
import { findAllListeners, findListeners } from "./find.ts";
import type { FindDeps, Listener, RunResult, Runner } from "./find.ts";
import { planTargets } from "./plan.ts";
import { killTarget } from "./kill.ts";
import type { KillContext } from "./kill.ts";
import { formatJson, formatListJson, formatListText, formatText } from "./format.ts";
import type { Action, Report } from "./format.ts";

export interface MainDeps extends FindDeps {
  selfPid: number;
  isTTY: boolean;
  confirm: (question: string) => Promise<boolean>;
  wait: (ms: number) => Promise<void>;
  isAlive: (pid: number) => boolean;
  signal: (pid: number, signal: NodeJS.Signals) => void;
  log: (line: string) => void;
  error: (line: string) => void;
}

export function defaultRun(command: string, args: string[], options?: { timeout?: number }): RunResult {
  const result = spawnSync(command, args, {
    encoding: "utf8",
    windowsHide: true,
    timeout: options?.timeout ?? 15000,
    maxBuffer: 16 * 1024 * 1024,
  });
  return {
    status: result.status,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
    error: result.error ? (result.error as NodeJS.ErrnoException).code ?? result.error.message : undefined,
  };
}

function defaultIsAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

async function askYesNo(question: string): Promise<boolean> {
  const rl = createInterface({ input: process.stdin, output: process.stderr });
  try {
    const answer = await rl.question(question);
    return /^y(es)?$/i.test(answer.trim());
  } finally {
    rl.close();
  }
}

function defaultDeps(): MainDeps {
  return {
    platform: process.platform,
    run: defaultRun,
    selfPid: process.pid,
    isTTY: Boolean(process.stdin.isTTY && process.stdout.isTTY),
    confirm: askYesNo,
    wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    isAlive: defaultIsAlive,
    signal: (pid, signal) => process.kill(pid, signal),
    log: (line) => console.log(line),
    error: (line) => console.error(line),
  };
}

function listenerName(listeners: Listener[], pid: number): string {
  return listeners.find((listener) => listener.pid === pid)?.processName ?? "unknown process";
}

export async function main(argv: string[], overrides: Partial<MainDeps> = {}): Promise<number> {
  const deps: MainDeps = { ...defaultDeps(), ...overrides };

  let options;
  try {
    options = parseArgs(argv);
  } catch (error) {
    if (error instanceof UsageError) {
      deps.error(`portkill: ${error.message}`);
      deps.error("Try 'portkill --help'.");
      return 2;
    }
    throw error;
  }

  if (options.help) {
    deps.log(HELP);
    return 0;
  }

  if (options.completions) {
    deps.log(completion(options.completions));
    return 0;
  }

  if (options.list) {
    let listeners: Listener[];
    try {
      listeners = findAllListeners(deps);
    } catch (error) {
      deps.error(`portkill: ${(error as Error).message}`);
      return 2;
    }
    deps.log(options.json ? formatListJson({ platform: deps.platform, listeners }) : formatListText(listeners));
    return 0;
  }

  let listeners: Listener[];
  try {
    listeners = findListeners(options.port, deps);
  } catch (error) {
    deps.error(`portkill: ${(error as Error).message}`);
    return 2;
  }

  const mode: Report["mode"] =
    options.mode === "force" ? "force" : options.mode === "dry-run" ? "dry-run" : deps.isTTY && !options.json ? "prompt" : "dry-run";

  const targets = planTargets(listeners, deps.selfPid);
  const actions: Action[] = [];

  for (const listener of listeners) {
    if (listener.pid === null) {
      actions.push({ pid: null, action: "refused", detail: `Cannot kill ${listener.address}: the owning PID is not visible (rerun with sudo or as administrator).` });
    }
  }

  if (mode === "dry-run") {
    for (const target of targets) {
      if (!target.allowed) {
        actions.push({ pid: target.pid, action: "refused", detail: `Would not kill PID ${target.pid}: ${target.reason}.` });
      } else {
        actions.push({ pid: target.pid, action: "would-kill", detail: `Would kill PID ${target.pid} (${listenerName(listeners, target.pid)}).` });
      }
    }
    if (options.mode === "prompt" && listeners.length > 0 && !deps.isTTY && !options.json) {
      deps.error("portkill: no terminal for confirmation, so this is a dry run. Use --force to kill.");
    }
  } else {
    for (const target of targets) {
      if (!target.allowed) {
        actions.push({ pid: target.pid, action: "refused", detail: `Not killing PID ${target.pid}: ${target.reason}.` });
        continue;
      }
      if (mode === "prompt") {
        const yes = await deps.confirm(`Kill PID ${target.pid} (${listenerName(listeners, target.pid)})? [y/N] `);
        if (!yes) {
          actions.push({ pid: target.pid, action: "declined", detail: `Kept PID ${target.pid}.` });
          continue;
        }
      }
      const context: KillContext = {
        platform: deps.platform,
        run: deps.run,
        wait: deps.wait,
        isAlive: deps.isAlive,
        signal: deps.signal,
      };
      const result = await killTarget(target.pid, options.mode === "force", context, options.signal);
      actions.push({ pid: target.pid, action: result.ok ? "killed" : "failed", detail: result.detail });
    }
  }

  let portFree = listeners.length === 0;
  if (actions.some((action) => action.action === "killed")) {
    try {
      portFree = findListeners(options.port, deps).length === 0;
    } catch {
      // Verification is best effort; the kill result is already reported.
    }
  }

  const report: Report = { port: options.port, platform: deps.platform, mode, listeners, actions, portFree };
  deps.log(options.json ? formatJson(report) : formatText(report));
  return portFree ? 0 : 1;
}
