import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { completion, parseShell, SHELLS } from "../src/completions.ts";

const FLAGS = ["--list", "--signal", "--json", "--dry-run", "--force", "-f", "--help", "-h"];

describe("completion", () => {
  it("covers every shell", () => {
    assert.deepEqual([...SHELLS], ["bash", "zsh", "fish", "powershell"]);
    for (const shell of SHELLS) assert.match(completion(shell), /portkill/);
  });

  it("mentions every flag in every shell script", () => {
    for (const shell of SHELLS) {
      const script = completion(shell);
      if (shell === "fish") {
        for (const name of ["list", "signal", "json", "dry-run", "force", "help"]) {
          assert.ok(script.includes(`-l ${name}`), `fish script is missing -l ${name}`);
        }
        assert.ok(script.includes("-s f"), "fish script is missing -s f");
        assert.ok(script.includes("-s h"), "fish script is missing -s h");
        continue;
      }
      for (const flag of FLAGS) {
        assert.ok(script.includes(flag), `${shell} script is missing ${flag}`);
      }
    }
  });

  it("offers the completions subcommand and its shells", () => {
    for (const shell of SHELLS) {
      const script = completion(shell);
      assert.match(script, /completions/, `${shell} script is missing the completions subcommand`);
      for (const target of SHELLS) assert.ok(script.includes(target), `${shell} script is missing ${target}`);
    }
  });

  it("emits the registration hook each shell needs", () => {
    assert.match(completion("bash"), /complete -o default -F _portkill portkill/);
    assert.match(completion("zsh"), /^#compdef portkill/);
    assert.match(completion("fish"), /complete -c portkill/);
    assert.match(completion("powershell"), /Register-ArgumentCompleter -Native -CommandName portkill/);
  });
});

describe("parseShell", () => {
  it("accepts the canonical names and the pwsh alias", () => {
    assert.equal(parseShell("bash"), "bash");
    assert.equal(parseShell("powershell"), "powershell");
    assert.equal(parseShell("pwsh"), "powershell");
  });

  it("rejects anything else", () => {
    assert.equal(parseShell("tcsh"), null);
    assert.equal(parseShell(""), null);
  });
});
