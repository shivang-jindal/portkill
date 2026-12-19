import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { planTargets } from "../src/plan.ts";
import type { Listener } from "../src/find.ts";

function listener(pid: number | null, address = "0.0.0.0:3000"): Listener {
  return { pid, protocol: "tcp", address, port: 3000, processName: "node", command: null };
}

describe("planTargets", () => {
  it("allows an ordinary process", () => {
    assert.deepEqual(planTargets([listener(4242)], 1), [{ pid: 4242, allowed: true, reason: null }]);
  });

  it("refuses system PIDs (4 and below)", () => {
    const targets = planTargets([listener(0), listener(4), listener(5)], 1);
    assert.deepEqual(targets.map((target) => [target.pid, target.allowed]), [[0, false], [4, false], [5, true]]);
  });

  it("refuses to kill the portkill process itself", () => {
    const targets = planTargets([listener(process.pid)], process.pid);
    assert.equal(targets[0].allowed, false);
    assert.match(targets[0].reason ?? "", /itself/);
  });

  it("deduplicates a PID that holds several sockets", () => {
    const targets = planTargets([listener(4242, "0.0.0.0:3000"), listener(4242, "[::]:3000")], 1);
    assert.equal(targets.length, 1);
  });

  it("skips listeners with an unknown PID", () => {
    assert.deepEqual(planTargets([listener(null)], 1), []);
  });
});
