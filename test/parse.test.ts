import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  formatAddress,
  parseGetNetTCPConnectionJson,
  parseLsof,
  parseNetstat,
  parseSs,
  parseTasklistCsv,
  portOf,
} from "../src/parse.ts";

const NETSTAT = `
Active Connections

  Proto  Local Address          Foreign Address        State           PID
  TCP    0.0.0.0:135            0.0.0.0:0              LISTENING       1000
  TCP    0.0.0.0:3000           0.0.0.0:0              LISTENING       4242
  TCP    127.0.0.1:3000         127.0.0.1:51234        ESTABLISHED     4242
  TCP    [::]:3000              [::]:0                 LISTENING       4242
  TCP    [::1]:3000            [::]:0                 LISTENING       5555
  UDP    0.0.0.0:3000           *:*                                    6666
  TCP    0.0.0.0:8080           0.0.0.0:0              LISTENING       7777
`;

describe("portOf", () => {
  it("reads IPv4 and IPv6 addresses", () => {
    assert.equal(portOf("0.0.0.0:3000"), 3000);
    assert.equal(portOf("[::1]:8080"), 8080);
    assert.equal(portOf("*:5432"), 5432);
  });

  it("returns null when there is no port", () => {
    assert.equal(portOf("localhost"), null);
    assert.equal(portOf("0.0.0.0:99999"), null);
  });
});

describe("parseNetstat", () => {
  it("extracts TCP and UDP rows with PIDs", () => {
    const rows = parseNetstat(NETSTAT);
    const port3000 = rows.filter((row) => row.port === 3000);
    assert.equal(port3000.length, 5);
    assert.ok(port3000.some((row) => row.protocol === "tcp" && row.pid === 4242 && row.state === "LISTENING"));
    assert.ok(port3000.some((row) => row.protocol === "udp" && row.pid === 6666));
  });

  it("keeps the ESTABLISHED state so callers can filter it out", () => {
    const rows = parseNetstat(NETSTAT).filter((row) => row.state === "ESTABLISHED");
    assert.equal(rows.length, 1);
    assert.equal(rows[0].pid, 4242);
  });

  it("ignores headers, blank lines and garbage", () => {
    const rows = parseNetstat("Active Connections\n\n  Proto  Local\n  TCP nonsense\n  TCP    0.0.0.0:80  0.0.0.0:0  LISTENING  4\n");
    assert.equal(rows.length, 1);
    assert.equal(rows[0].pid, 4);
  });

  it("handles CRLF output", () => {
    const rows = parseNetstat("  TCP    0.0.0.0:3000    0.0.0.0:0    LISTENING    99\r\n");
    assert.equal(rows.length, 1);
    assert.equal(rows[0].pid, 99);
  });

  it("accepts tcp6 style protocol names", () => {
    const rows = parseNetstat("tcp6  [::]:443  [::]:0  LISTEN 12");
    assert.equal(rows.length, 1);
    assert.equal(rows[0].protocol, "tcp");
  });
});

describe("parseLsof", () => {
  it("reads pid, command and address", () => {
    const text = [
      "COMMAND   PID  USER   FD   TYPE  DEVICE SIZE/OFF NODE NAME",
      "node    4242 shiva   20u  IPv6 0x1234      0t0  TCP *:3000 (LISTEN)",
      "node    4242 shiva   21u  IPv4 0x5678      0t0  TCP 127.0.0.1:3000 (LISTEN)",
    ].join("\n");
    const rows = parseLsof(text);
    assert.equal(rows.length, 2);
    assert.deepEqual(rows.map((row) => row.pid), [4242, 4242]);
    assert.deepEqual(rows.map((row) => row.address), ["*:3000", "127.0.0.1:3000"]);
    assert.equal(rows[0].processName, "node");
  });

  it("marks UDP rows from the NAME column as udp", () => {
    const rows = parseLsof("mdnsd  77  shiva  5u  IPv4 0x5678  0t0  UDP *:5353");
    assert.equal(rows.length, 1);
    assert.equal(rows[0].protocol, "udp");
  });

  it("ignores lines that are too short or lack a port", () => {
    assert.deepEqual(parseLsof("COMMAND PID USER\nnode 1 shiva"), []);
  });
});

describe("parseSs", () => {
  it("reads a listening socket with a visible process", () => {
    const rows = parseSs('LISTEN 0 511 0.0.0.0:3000 0.0.0.0:* users:(("node",pid=4242,fd=20))');
    assert.equal(rows.length, 1);
    assert.equal(rows[0].pid, 4242);
    assert.equal(rows[0].processName, "node");
    assert.equal(rows[0].port, 3000);
  });

  it("reports a null pid when permissions hide the process", () => {
    const rows = parseSs("LISTEN 0 511 127.0.0.1:5432 0.0.0.0:*");
    assert.equal(rows.length, 1);
    assert.equal(rows[0].pid, null);
  });

  it("marks UNCONN rows as UDP", () => {
    const rows = parseSs('UNCONN 0 0 0.0.0.0:5353 0.0.0.0:* users:(("mdns",pid=77,fd=5))');
    assert.equal(rows[0].protocol, "udp");
    assert.equal(rows[0].pid, 77);
  });

  it("skips the header and IPv6 addresses", () => {
    const rows = parseSs("State Recv-Q Send-Q Local Address:Port Peer Address:Port Process\nLISTEN 0 511 [::1]:8080 [::]:*");
    assert.equal(rows.length, 1);
    assert.equal(rows[0].address, "[::1]:8080");
  });
});

describe("parseTasklistCsv", () => {
  it("maps PIDs to image names", () => {
    const names = parseTasklistCsv('"node.exe","4242","Console","1","120,000 K"\r\n"svchost.exe","900","Services","0","5,000 K"\r\n');
    assert.equal(names.get(4242), "node.exe");
    assert.equal(names.get(900), "svchost.exe");
  });

  it("ignores informational lines", () => {
    assert.equal(parseTasklistCsv("INFO: No tasks are running which match the specified criteria.").size, 0);
  });
});

describe("parseGetNetTCPConnectionJson", () => {
  it("parses a single object", () => {
    const rows = parseGetNetTCPConnectionJson('{"LocalAddress":"0.0.0.0","LocalPort":3000,"OwningProcess":4242}');
    assert.deepEqual(rows, [{ protocol: "tcp", address: "0.0.0.0:3000", port: 3000, pid: 4242 }]);
  });

  it("parses an array and brackets IPv6", () => {
    const rows = parseGetNetTCPConnectionJson('[{"LocalAddress":"::","LocalPort":80,"OwningProcess":4},{"LocalAddress":"127.0.0.1","LocalPort":80,"OwningProcess":8}]');
    assert.equal(rows.length, 2);
    assert.equal(rows[0].address, "[::]:80");
  });

  it("returns an empty list for empty or null output", () => {
    assert.deepEqual(parseGetNetTCPConnectionJson(""), []);
    assert.deepEqual(parseGetNetTCPConnectionJson("null"), []);
  });
});

describe("formatAddress", () => {
  it("brackets IPv6 and wildcards empty hosts", () => {
    assert.equal(formatAddress("127.0.0.1", 80), "127.0.0.1:80");
    assert.equal(formatAddress("::1", 80), "[::1]:80");
    assert.equal(formatAddress("", 80), "*:80");
  });
});
