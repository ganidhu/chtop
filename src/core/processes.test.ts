import assert from "node:assert/strict";
import test from "node:test";
import { attribution, combinedUsage, groupProcesses, parseProcessTable, verdict, type Proc } from "./processes";

const table = `    PID %CPU %MEM   RSS COMMAND
  101  4.2  1.5 102400 /Applications/Google Chrome.app/Contents/MacOS/Google Chrome --type=renderer
  102  0.1  0.2  20480 /Applications/Google Chrome.app/Contents/Frameworks/Helper.app/Contents/MacOS/Helper --user-agent-product=Safari/17
  103  2.0  0.5  51200 /usr/bin/safari --some-flag Chrome/999
`;

test("process table keeps the complete command line", () => {
  const rows = parseProcessTable(table);
  assert.equal(rows.length, 3);
  assert.equal(rows[0].cmd.endsWith("--type=renderer"), true);
  assert.equal(rows[0].pid, 101);
  assert.equal(rows[0].rssKb, 102400);
});

test("bundle chains match outer apps while helpers show their inner bundle", () => {
  const found = attribution("/Applications/Foo.app/Contents/Frameworks/Foo Helper.app/Contents/MacOS/Foo Helper --x");
  assert.equal(found.hay.includes("foo"), true);
  assert.equal(found.hay.includes("foo helper"), true);
  assert.equal(found.display, "Foo Helper");
});

test("matching ignores product names in flags outside app bundles", () => {
  const rows = parseProcessTable(table);
  const chrome = groupProcesses(rows, "chrome", new Set());
  const safari = groupProcesses(rows, "safari", new Set());
  assert.equal(chrome.procs.length, 2);
  assert.equal(safari.procs.length, 1);
  assert.equal(safari.procs[0].pid, 103);
});

test("groups aggregate process resources and skip chtop command lines", () => {
  const rows: Proc[] = [
    { pid: 1, cpu: 1.5, mem: 0.5, rssKb: 1000, name: "a", cmd: "/opt/a/bin/a" },
    { pid: 2, cpu: 2.5, mem: 1.5, rssKb: 2000, name: "a helper", cmd: "/opt/a/bin/a-helper" },
    { pid: 3, cpu: 99, mem: 99, rssKb: 999, name: "shell", cmd: "sh -c chtop a vs b" },
  ];
  const group = groupProcesses(rows, "a", new Set());
  assert.equal(group.procs.length, 2);
  assert.equal(group.cpu, 4);
  assert.equal(group.mem, 2);
  assert.equal(group.rssKb, 3000);
});

test("verdict explains missing and dominant apps", () => {
  const a = { query: "a", procs: [], cpu: 0, mem: 0, rssKb: 0 };
  const b = { query: "b", procs: [{ pid: 1, cpu: 1, mem: 1, rssKb: 1, name: "b", cmd: "b" }], cpu: 1, mem: 1, rssKb: 1 };
  assert.match(verdict(a, b), /a is not running/);
  const c = { ...b, query: "c", cpu: 3 };
  assert.match(verdict(c, b), /3\.0×/);
});

test("combined usage counts overlapping processes once", () => {
  const shared = { pid: 9, cpu: 4, mem: 1, rssKb: 100, name: "shared", cmd: "shared" };
  const left = { query: "a", procs: [shared], cpu: 4, mem: 1, rssKb: 100 };
  const right = { query: "b", procs: [shared], cpu: 4, mem: 1, rssKb: 100 };
  assert.deepEqual(combinedUsage(left, right), { cpu: 4, procs: 1 });
});
