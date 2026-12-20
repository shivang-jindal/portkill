import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { killTarget } from "../src/kill.ts";
import type { KillContext } from "../src/kill.ts";
import type { RunResult } from "../src/find.ts";

function context(overrides: Partial<KillContext> = {}): KillContext {
  return {
    platform: "linux",
    run: () => ({ status: 0, stdout: "", stderr: "" }),
    wait: async () => {},
    isAlive: () => false,
    signal: () => {},
    ...overrides,
  };
}

describe("killTarget", () => {
  it("refuses system PIDs below 4 without touching anything", async () => {
    let touched = false;
    const result = await killTarget(4, true, context({ signal: () => (touched = true) }));
    assert.equal(result.ok, false);
    assert.match(result.detail, /refusing/);
    assert.equal(touched, false);
  });

  it("uses taskkill /T without /F on Windows when not forced", async () => {
    const calls: string[][] = [];
    const run = (command: string, args: string[]): RunResult => {
      calls.push([command, ...args]);
      return { status: 0, stdout: "", stderr: "" };
    };
    const result = await killTarget(4242, false, context({ platform: "win32", run }));
    assert.equal(result.ok, true);
    assert.deepEqual(calls, [["taskkill", "/PID", "4242", "/T"]]);
  });

  it("adds /F on Windows when forced", async () => {
    const calls: string[][] = [];
    const run = (command: string, args: string[]): RunResult => {
      calls.push([command, ...args]);
      return { status: 0, stdout: "", stderr: "" };
    };
    await killTarget(4242, true, context({ platform: "win32", run }));
    assert.deepEqual(calls, [["taskkill", "/PID", "4242", "/T", "/F"]]);
  });

  it("explains a failed Windows kill and suggests --force", async () => {
    const run = (): RunResult => ({ status: 1, stdout: "", stderr: "ERROR: The process could not be terminated." });
    const result = await killTarget(4242, false, context({ platform: "win32", run }));
    assert.equal(result.ok, false);
    assert.match(result.detail, /could not be terminated/);
    assert.match(result.detail, /--force/);
  });

  it("sends SIGTERM and succeeds once the process is gone", async () => {
    const signals: string[] = [];
    let alive = true;
    const result = await killTarget(4242, false, context({
      signal: (_pid, signal) => signals.push(signal),
      isAlive: () => alive,
      wait: async () => {
        alive = false;
      },
    }));
    assert.deepEqual(signals, ["SIGTERM"]);
    assert.equal(result.ok, true);
    assert.match(result.detail, /SIGTERM/);
  });

  it("does not escalate to SIGKILL without --force", async () => {
    const signals: string[] = [];
    const result = await killTarget(4242, false, context({
      signal: (_pid, signal) => signals.push(signal),
      isAlive: () => true,
      wait: async () => {},
    }));
    assert.deepEqual(signals, ["SIGTERM"]);
    assert.equal(result.ok, false);
    assert.match(result.detail, /--force/);
  });

  it("escalates to SIGKILL with --force", async () => {
    const signals: string[] = [];
    let alive = true;
    const result = await killTarget(4242, true, context({
      signal: (_pid, signal) => {
        signals.push(signal);
        if (signal === "SIGKILL") alive = false;
      },
      isAlive: () => alive,
      wait: async () => {},
    }));
    assert.deepEqual(signals, ["SIGTERM", "SIGKILL"]);
    assert.equal(result.ok, true);
  });

  it("sends only SIGKILL when --signal SIGKILL is chosen", async () => {
    const signals: string[] = [];
    let alive = true;
    const result = await killTarget(4242, false, context({
      signal: (_pid, signal) => {
        signals.push(signal);
        if (signal === "SIGKILL") alive = false;
      },
      isAlive: () => alive,
      wait: async () => {},
    }), "SIGKILL");
    assert.deepEqual(signals, ["SIGKILL"]);
    assert.equal(result.ok, true);
    assert.match(result.detail, /SIGKILL/);
  });

  it("uses taskkill /F on Windows for SIGKILL even without --force", async () => {
    const calls: string[][] = [];
    const run = (command: string, args: string[]): RunResult => {
      calls.push([command, ...args]);
      return { status: 0, stdout: "", stderr: "" };
    };
    await killTarget(4242, false, context({ platform: "win32", run }), "SIGKILL");
    assert.deepEqual(calls, [["taskkill", "/PID", "4242", "/T", "/F"]]);
  });

  it("reports a process that vanished before SIGKILL as already gone", async () => {
    const result = await killTarget(4242, false, context({
      signal: () => {
        const error = new Error("no such process") as NodeJS.ErrnoException;
        error.code = "ESRCH";
        throw error;
      },
    }), "SIGKILL");
    assert.equal(result.ok, true);
    assert.match(result.detail, /already gone/);
  });

  it("treats ESRCH as already gone", async () => {
    const result = await killTarget(4242, false, context({
      signal: () => {
        const error = new Error("no such process") as NodeJS.ErrnoException;
        error.code = "ESRCH";
        throw error;
      },
    }));
    assert.equal(result.ok, true);
    assert.match(result.detail, /already gone/);
  });

  it("reports EPERM instead of pretending to succeed", async () => {
    const result = await killTarget(4242, false, context({
      signal: () => {
        const error = new Error("permission denied") as NodeJS.ErrnoException;
        error.code = "EPERM";
        throw error;
      },
    }));
    assert.equal(result.ok, false);
    assert.match(result.detail, /EPERM/);
  });
});
