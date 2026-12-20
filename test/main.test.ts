import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { main } from "../src/main.ts";
import type { MainDeps } from "../src/main.ts";
import type { RunResult, Runner } from "../src/find.ts";

interface Harness {
  deps: Partial<MainDeps>;
  out: string[];
  err: string[];
  calls: string[][];
  occupied: () => boolean;
}

function harness(overrides: Partial<MainDeps> = {}): Harness {
  const out: string[] = [];
  const err: string[] = [];
  const calls: string[][] = [];
  let occupied = true;

  const run: Runner = (command, args): RunResult => {
    calls.push([command, ...args]);
    if (command === "netstat") {
      return { status: 0, stdout: occupied ? "  TCP    0.0.0.0:3000    0.0.0.0:0    LISTENING    4242\r\n" : "", stderr: "" };
    }
    if (command === "tasklist") return { status: 0, stdout: '"node.exe","4242","Console","1","10,000 K"\r\n', stderr: "" };
    if (command === "powershell") return { status: 0, stdout: "node C:\\app\\server.js\r\n", stderr: "" };
    if (command === "taskkill") {
      occupied = false;
      return { status: 0, stdout: "SUCCESS: The process with PID 4242 has been terminated.", stderr: "" };
    }
    return { status: null, stdout: "", stderr: "", error: "ENOENT" };
  };

  const deps: Partial<MainDeps> = {
    platform: "win32",
    run,
    selfPid: 999_999,
    isTTY: false,
    confirm: async () => true,
    wait: async () => {},
    isAlive: () => true,
    signal: () => {},
    log: (line) => out.push(line),
    error: (line) => err.push(line),
    ...overrides,
  };
  return { deps, out, err, calls, occupied: () => occupied };
}

describe("main", () => {
  it("reports a free port and exits 0", async () => {
    const h = harness();
    const empty = (): RunResult => ({ status: 0, stdout: "", stderr: "" });
    const code = await main(["3001"], { ...h.deps, run: empty });
    assert.equal(code, 0);
    assert.match(h.out.join("\n"), /Port 3001 is free/);
  });

  it("dry-runs by default when there is no TTY and does not kill", async () => {
    const h = harness();
    const code = await main(["3000"], h.deps);
    assert.equal(code, 1);
    assert.ok(h.calls.every((call) => call[0] !== "taskkill"));
    assert.match(h.out.join("\n"), /Would kill PID 4242/);
    assert.match(h.out.join("\n"), /Dry run/);
    assert.match(h.err.join("\n"), /no terminal for confirmation/);
  });

  it("kills with --force and verifies the port is free", async () => {
    const h = harness();
    const code = await main(["3000", "--force"], h.deps);
    assert.equal(code, 0);
    assert.ok(h.calls.some((call) => call[0] === "taskkill" && call.includes("/F")));
    assert.match(h.out.join("\n"), /Killed PID 4242/);
    assert.match(h.out.join("\n"), /Port 3000 is now free/);
  });

  it("does not kill in explicit --dry-run even with a TTY", async () => {
    const h = harness({ isTTY: true });
    const code = await main(["3000", "--dry-run"], h.deps);
    assert.equal(code, 1);
    assert.ok(h.calls.every((call) => call[0] !== "taskkill"));
  });

  it("asks before killing in a TTY and honours a no", async () => {
    const h = harness({ isTTY: true, confirm: async () => false });
    const code = await main(["3000"], h.deps);
    assert.equal(code, 1);
    assert.ok(h.calls.every((call) => call[0] !== "taskkill"));
    assert.match(h.out.join("\n"), /Kept PID 4242/);
  });

  it("kills after a yes in a TTY", async () => {
    const h = harness({ isTTY: true, confirm: async () => true });
    const code = await main(["3000"], h.deps);
    assert.equal(code, 0);
    assert.ok(h.calls.some((call) => call[0] === "taskkill"));
  });

  it("emits valid JSON with listeners and actions", async () => {
    const h = harness();
    const code = await main(["3000", "--json"], h.deps);
    assert.equal(code, 1);
    const report = JSON.parse(h.out.join("\n"));
    assert.equal(report.port, 3000);
    assert.equal(report.mode, "dry-run");
    assert.equal(report.listeners[0].pid, 4242);
    assert.equal(report.listeners[0].processName, "node.exe");
    assert.equal(report.actions[0].action, "would-kill");
    assert.equal(report.portFree, false);
  });

  it("never kills system PIDs", async () => {
    const run: Runner = (command) => {
      if (command === "netstat") return { status: 0, stdout: "  TCP    0.0.0.0:3000    0.0.0.0:0    LISTENING    4\r\n", stderr: "" };
      return { status: 0, stdout: "", stderr: "" };
    };
    const h = harness({ run });
    const code = await main(["3000", "--force"], h.deps);
    assert.equal(code, 1);
    assert.ok(h.calls.every((call) => call[0] !== "taskkill"));
    assert.match(h.out.join("\n"), /system process/);
  });

  it("reports a failed kill and exits 1", async () => {
    const h = harness();
    const base = h.deps.run as Runner;
    const run: Runner = (command, args, options) => {
      if (command === "taskkill") return { status: 1, stdout: "", stderr: "ERROR: Access is denied." };
      return base(command, args, options);
    };
    const code = await main(["3000", "--force"], { ...h.deps, run });
    assert.equal(code, 1);
    assert.match(h.out.join("\n"), /Could not kill PID 4242/);
  });

  it("exits 2 when no inspection tool is available", async () => {
    const h = harness();
    const run: Runner = () => ({ status: null, stdout: "", stderr: "", error: "ENOENT" });
    const code = await main(["3000"], { ...h.deps, run });
    assert.equal(code, 2);
    assert.match(h.err.join("\n"), /cannot inspect ports/);
  });

  it("exits 2 on usage errors", async () => {
    const h = harness();
    assert.equal(await main(["nope"], h.deps), 2);
    assert.match(h.err.join("\n"), /invalid port/);
    assert.equal(await main(["--bogus"], h.deps), 2);
    assert.match(h.err.join("\n"), /unknown option/);
  });

  it("lists every listening port with --list and kills nothing", async () => {
    const h = harness();
    const calls: string[][] = [];
    const run: Runner = (command, args) => {
      calls.push([command, ...args]);
      if (command === "netstat") {
        return {
          status: 0,
          stdout: [
            "  TCP    0.0.0.0:3000    0.0.0.0:0    LISTENING    4242",
            "  TCP    127.0.0.1:5432  0.0.0.0:0    LISTENING    812",
          ].join("\r\n"),
          stderr: "",
        };
      }
      if (command === "tasklist") {
        return { status: 0, stdout: '"node.exe","4242","Console","1","10,000 K"\r\n"postgres.exe","812","Services","0","5,000 K"\r\n', stderr: "" };
      }
      return { status: 0, stdout: "", stderr: "" };
    };

    const code = await main(["--list"], { ...h.deps, run });
    assert.equal(code, 0);
    const text = h.out.join("\n");
    assert.match(text, /Listening ports \(2 sockets\)/);
    assert.match(text, /3000\s+tcp\s+0\.0\.0\.0:3000\s+4242\s+node\.exe/);
    assert.match(text, /5432\s+tcp\s+127\.0\.0\.1:5432\s+812\s+postgres\.exe/);
    assert.ok(calls.every((call) => call[0] !== "taskkill"));
  });

  it("emits --list as JSON", async () => {
    const h = harness();
    const code = await main(["--list", "--json"], h.deps);
    assert.equal(code, 0);
    const report = JSON.parse(h.out.join("\n"));
    assert.equal(report.platform, "win32");
    assert.equal(report.listeners[0].port, 3000);
    assert.equal(report.listeners[0].processName, "node.exe");
  });

  it("uses SIGKILL from --signal on the first attempt", async () => {
    const h = harness();
    const code = await main(["3000", "--force", "--signal", "SIGKILL"], h.deps);
    assert.equal(code, 0);
    const kill = h.calls.find((call) => call[0] === "taskkill");
    assert.ok(kill?.includes("/F"));
  });

  it("prints help and exits 0", async () => {
    const h = harness();
    assert.equal(await main(["--help"], h.deps), 0);
    assert.match(h.out.join("\n"), /Usage:/);
  });

  it("prints a completion script and exits 0", async () => {
    const h = harness();
    assert.equal(await main(["completions", "fish"], h.deps), 0);
    assert.match(h.out.join("\n"), /complete -c portkill/);
  });

  it("exits 2 for an unknown completion shell", async () => {
    const h = harness();
    assert.equal(await main(["completions", "tcsh"], h.deps), 2);
    assert.match(h.err.join("\n"), /unknown shell: tcsh/);
  });
});
