import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { formatListJson, formatListText } from "../src/format.ts";
import type { Listener } from "../src/find.ts";

function listener(overrides: Partial<Listener> = {}): Listener {
  return { pid: 4242, protocol: "tcp", address: "0.0.0.0:3000", port: 3000, processName: "node.exe", command: null, ...overrides };
}

describe("formatListText", () => {
  it("says so when nothing is listening", () => {
    assert.equal(formatListText([]), "No listening ports found.");
  });

  it("prints an aligned table with a header", () => {
    const lines = formatListText([listener(), listener({ pid: 812, address: "127.0.0.1:5432", port: 5432, processName: "postgres.exe" })]).split("\n");
    assert.equal(lines[0], "Listening ports (2 sockets):");
    assert.match(lines[1], /^PORT\s+PROTO\s+ADDRESS\s+PID\s+PROCESS$/);
    assert.match(lines[2], /^3000\s+tcp\s+0\.0\.0\.0:3000\s+4242\s+node\.exe$/);
    assert.match(lines[3], /^5432\s+tcp\s+127\.0\.0\.1:5432\s+812\s+postgres\.exe$/);
    // Columns line up between the header and the rows.
    assert.equal(lines[1].indexOf("PROTO"), lines[2].indexOf("tcp"));
    assert.equal(lines[1].indexOf("ADDRESS"), lines[2].indexOf("0.0.0.0:3000"));
    assert.equal(lines[1].indexOf("PID"), lines[2].indexOf("4242"));
  });

  it("uses singular wording and placeholders for unknown pid and process", () => {
    const lines = formatListText([listener({ pid: null, processName: null })]).split("\n");
    assert.equal(lines[0], "Listening ports (1 socket):");
    assert.match(lines[2], /\?\s+unknown$/);
  });
});

describe("formatListJson", () => {
  it("serializes the platform and listeners", () => {
    const report = JSON.parse(formatListJson({ platform: "win32", listeners: [listener()] }));
    assert.equal(report.platform, "win32");
    assert.equal(report.listeners[0].port, 3000);
    assert.equal(report.listeners[0].processName, "node.exe");
  });
});
