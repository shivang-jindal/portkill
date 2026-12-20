import type { Runner } from "./find.ts";
import type { Signal } from "./args.ts";

export interface KillResult {
  ok: boolean;
  detail: string;
}

export interface KillContext {
  platform: NodeJS.Platform;
  run: Runner;
  wait: (ms: number) => Promise<void>;
  isAlive: (pid: number) => boolean;
  signal: (pid: number, signal: NodeJS.Signals) => void;
}

const TERM_POLLS = 12;
const KILL_POLLS = 4;
const POLL_MS = 250;

/** Send one signal, mapping "the process is already gone" to success. */
function signalOnce(pid: number, signal: NodeJS.Signals, ctx: KillContext): KillResult | null {
  try {
    ctx.signal(pid, signal);
    return null;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ESRCH") return { ok: true, detail: `PID ${pid} was already gone.` };
    return { ok: false, detail: `Could not signal PID ${pid}: ${code ?? String(error)}` };
  }
}

/**
 * Kill one PID. Windows uses taskkill; POSIX sends SIGTERM, waits, and only
 * escalates to SIGKILL when `force` is set. `preferred` picks the first
 * signal: SIGKILL skips the graceful step entirely (taskkill /F on Windows).
 */
export async function killTarget(pid: number, force: boolean, ctx: KillContext, preferred: Signal = "SIGTERM"): Promise<KillResult> {
  if (!Number.isInteger(pid) || pid <= 4) {
    return { ok: false, detail: `refusing to kill PID ${pid}: system process` };
  }

  if (ctx.platform === "win32") {
    const hard = force || preferred === "SIGKILL";
    const args = ["/PID", String(pid), "/T"];
    if (hard) args.push("/F");
    const result = ctx.run("taskkill", args);
    if (result.status === 0) return { ok: true, detail: `Killed PID ${pid}.` };
    const message = (result.stderr || result.stdout).trim() || `taskkill exited with ${result.status ?? result.error ?? "an error"}`;
    const hint = hard ? "" : " (try --force)";
    return { ok: false, detail: `Could not kill PID ${pid}: ${message}${hint}` };
  }

  if (preferred === "SIGKILL") {
    const failure = signalOnce(pid, "SIGKILL", ctx);
    if (failure) return failure;
    for (let i = 0; i < KILL_POLLS && ctx.isAlive(pid); i++) await ctx.wait(POLL_MS);
    return ctx.isAlive(pid) ? { ok: false, detail: `PID ${pid} survived SIGKILL.` } : { ok: true, detail: `Killed PID ${pid} (SIGKILL).` };
  }

  const failure = signalOnce(pid, "SIGTERM", ctx);
  if (failure) return failure;

  for (let i = 0; i < TERM_POLLS && ctx.isAlive(pid); i++) await ctx.wait(POLL_MS);
  if (!ctx.isAlive(pid)) return { ok: true, detail: `Terminated PID ${pid} (SIGTERM).` };
  if (!force) return { ok: false, detail: `PID ${pid} ignored SIGTERM; rerun with --force to send SIGKILL.` };

  try {
    ctx.signal(pid, "SIGKILL");
  } catch {
    // Already gone between the check and the signal.
  }
  for (let i = 0; i < KILL_POLLS && ctx.isAlive(pid); i++) await ctx.wait(POLL_MS);
  return ctx.isAlive(pid) ? { ok: false, detail: `PID ${pid} survived SIGKILL.` } : { ok: true, detail: `Killed PID ${pid} (SIGKILL).` };
}
