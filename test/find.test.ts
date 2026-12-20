import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { findAllListeners } from "../src/find.ts";
import type { RunResult, Runner } from "../src/find.ts";

const missing = (): RunResult => ({ status: null, stdout: "", stderr: "", error: "ENOENT" });

describe("findAllListeners", () => {
  it("lists every listening Windows socket once, sorted by port, skipping ESTABLISHED", () => {
    const calls: string[] = [];
    const run: Runner = (command) => {
      calls.push(command);
      if (command === "netstat") {
        return {
          status: 0,
          stdout: [
            "  TCP    0.0.0.0:3000    0.0.0.0:0    LISTENING    4242",
            "  TCP    0.0.0.0:80      0.0.0.0:0    LISTENING    4",
            "  TCP    127.0.0.1:3000  127.0.0.1:5555  ESTABLISHED  4242",
            "  TCP    0.0.0.0:3000    0.0.0.0:0    LISTENING    4242",
            "  UDP    0.0.0.0:5353    *:*                        777",
          ].join("\r\n"),
          stderr: "",
        };
      }
      if (command === "tasklist") {
        return { status: 0, stdout: '"node.exe","4242","Console","1","10,000 K"\r\n"System","4","Services","0","1 K"\r\n', stderr: "" };
      }
      return missing();
    };

    const listeners = findAllListeners({ platform: "win32", run });
    assert.deepEqual(
      listeners.map((listener) => [listener.port, listener.protocol, listener.pid, listener.processName]),
      [
        [80, "tcp", 4, "System"],
        [3000, "tcp", 4242, "node.exe"],
        [5353, "udp", 777, null],
      ],
    );
    // Command lines are deliberately not resolved for a full listing.
    assert.ok(!calls.includes("powershell"));
  });

  it("falls back to Get-NetTCPConnection when netstat output parses to nothing", () => {
    const run: Runner = (command) => {
      if (command === "netstat") return { status: 0, stdout: "impossible to read", stderr: "" };
      if (command === "powershell") return { status: 0, stdout: '[{"LocalAddress":"0.0.0.0","LocalPort":8080,"OwningProcess":123}]', stderr: "" };
      if (command === "tasklist") return { status: 0, stdout: '"node.exe","123","Console","1","1 K"\r\n', stderr: "" };
      return missing();
    };
    const listeners = findAllListeners({ platform: "win32", run });
    assert.equal(listeners.length, 1);
    assert.equal(listeners[0].port, 8080);
    assert.equal(listeners[0].processName, "node.exe");
  });

  it("throws when netstat itself fails", () => {
    assert.throws(() => findAllListeners({ platform: "win32", run: missing }), /cannot inspect ports/);
  });

  it("merges lsof TCP and UDP output on POSIX", () => {
    const run: Runner = (command, args) => {
      if (command === "lsof" && args.includes("-iTCP")) {
        return {
          status: 0,
          stdout: [
            "COMMAND   PID  USER   FD   TYPE  DEVICE SIZE/OFF NODE NAME",
            "node    4242 shiva   20u  IPv6 0x1234      0t0  TCP *:3000 (LISTEN)",
          ].join("\n"),
          stderr: "",
        };
      }
      if (command === "lsof" && args.includes("-iUDP")) {
        return {
          status: 0,
          stdout: [
            "COMMAND   PID  USER   FD   TYPE  DEVICE SIZE/OFF NODE NAME",
            "mdnsd    77 shiva    5u  IPv4 0x5678      0t0  UDP *:5353",
          ].join("\n"),
          stderr: "",
        };
      }
      return missing();
    };

    const listeners = findAllListeners({ platform: "linux", run });
    assert.deepEqual(
      listeners.map((listener) => [listener.port, listener.protocol, listener.pid, listener.processName]),
      [
        [3000, "tcp", 4242, "node"],
        [5353, "udp", 77, "mdnsd"],
      ],
    );
  });

  it("falls back to ss when lsof is unavailable", () => {
    const run: Runner = (command) => {
      if (command === "ss") {
        return {
          status: 0,
          stdout: [
            'LISTEN 0 511 0.0.0.0:3000 0.0.0.0:* users:(("node",pid=4242,fd=20))',
            'UNCONN 0 0 0.0.0.0:5353 0.0.0.0:* users:(("mdns",pid=77,fd=5))',
          ].join("\n"),
          stderr: "",
        };
      }
      return missing();
    };
    const listeners = findAllListeners({ platform: "darwin", run });
    assert.deepEqual(listeners.map((listener) => listener.port), [3000, 5353]);
  });

  it("throws when neither lsof nor ss exists", () => {
    assert.throws(() => findAllListeners({ platform: "linux", run: missing }), /neither 'lsof' nor 'ss'/);
  });
});
