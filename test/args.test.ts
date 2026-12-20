import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseArgs, parseSignal, UsageError } from "../src/args.ts";

describe("parseArgs", () => {
  it("parses a bare port", () => {
    assert.deepEqual(parseArgs(["3000"]), {
      port: 3000,
      json: false,
      mode: "prompt",
      signal: "SIGTERM",
      list: false,
      help: false,
      completions: null,
    });
  });

  it("parses --json with --force", () => {
    const options = parseArgs(["8080", "--json", "--force"]);
    assert.equal(options.port, 8080);
    assert.equal(options.json, true);
    assert.equal(options.mode, "force");
  });

  it("accepts -f as an alias for --force", () => {
    assert.equal(parseArgs(["80", "-f"]).mode, "force");
  });

  it("rejects --dry-run together with --force in either order", () => {
    assert.throws(() => parseArgs(["3000", "--dry-run", "--force"]), UsageError);
    assert.throws(() => parseArgs(["3000", "--force", "--dry-run"]), UsageError);
  });

  it("requires a port", () => {
    assert.throws(() => parseArgs([]), /missing <port>/);
  });

  it("rejects extra positionals", () => {
    assert.throws(() => parseArgs(["3000", "4000"]), /unexpected argument: 4000/);
  });

  it("rejects non-numeric ports", () => {
    assert.throws(() => parseArgs(["abc"]), /invalid port/);
    assert.throws(() => parseArgs(["30.5"]), /invalid port/);
  });

  it("rejects out-of-range ports", () => {
    assert.throws(() => parseArgs(["0"]), /invalid port/);
    assert.throws(() => parseArgs(["65536"]), /invalid port/);
    assert.throws(() => parseArgs(["-1"]), UsageError);
  });

  it("accepts the boundary ports 1 and 65535", () => {
    assert.equal(parseArgs(["1"]).port, 1);
    assert.equal(parseArgs(["65535"]).port, 65535);
  });

  it("parses --list without a port", () => {
    const options = parseArgs(["--list", "--json"]);
    assert.equal(options.list, true);
    assert.equal(options.json, true);
    assert.equal(options.port, -1);
  });

  it("rejects --list combined with a port, --force or --signal", () => {
    assert.throws(() => parseArgs(["--list", "3000"]), /takes no <port>/);
    assert.throws(() => parseArgs(["--list", "--force"]), /cannot be combined with --force/);
    assert.throws(() => parseArgs(["--list", "--signal", "SIGKILL"]), /cannot be combined with --signal/);
  });

  it("parses --signal with the canonical names and short aliases", () => {
    assert.equal(parseArgs(["3000", "--signal", "SIGKILL"]).signal, "SIGKILL");
    assert.equal(parseArgs(["3000", "--signal", "SIGTERM"]).signal, "SIGTERM");
    assert.equal(parseArgs(["3000", "--signal", "kill"]).signal, "SIGKILL");
    assert.equal(parseArgs(["3000", "--signal", "term"]).signal, "SIGTERM");
  });

  it("rejects a missing or unknown --signal value", () => {
    assert.throws(() => parseArgs(["3000", "--signal"]), /--signal needs a value/);
    assert.throws(() => parseArgs(["3000", "--signal", "SIGHUP"]), /unknown signal: SIGHUP/);
  });

  it("rejects unknown flags", () => {
    assert.throws(() => parseArgs(["3000", "--yolo"]), /unknown option: --yolo/);
  });

  it("lets --help through without a port", () => {
    assert.equal(parseArgs(["--help"]).help, true);
  });

  it("parses the completions subcommand for every shell", () => {
    for (const shell of ["bash", "zsh", "fish", "powershell"]) {
      assert.equal(parseArgs(["completions", shell]).completions, shell);
    }
    assert.equal(parseArgs(["completions", "pwsh"]).completions, "powershell");
  });

  it("rejects a missing or unknown completion shell", () => {
    assert.throws(() => parseArgs(["completions"]), /missing <shell>/);
    assert.throws(() => parseArgs(["completions", "tcsh"]), /unknown shell: tcsh/);
    assert.throws(() => parseArgs(["completions", "bash", "3000"]), /unexpected argument: 3000/);
  });
});

describe("parseSignal", () => {
  it("accepts long names, short aliases and numbers", () => {
    assert.equal(parseSignal("SIGTERM"), "SIGTERM");
    assert.equal(parseSignal("kill"), "SIGKILL");
    assert.equal(parseSignal("15"), "SIGTERM");
    assert.equal(parseSignal("9"), "SIGKILL");
  });

  it("returns null for anything else", () => {
    assert.equal(parseSignal("SIGHUP"), null);
    assert.equal(parseSignal(""), null);
  });
});
