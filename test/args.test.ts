import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseArgs, UsageError } from "../src/args.ts";

describe("parseArgs", () => {
  it("parses a bare port", () => {
    assert.deepEqual(parseArgs(["3000"]), { port: 3000, json: false, mode: "prompt", help: false, completions: null });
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
