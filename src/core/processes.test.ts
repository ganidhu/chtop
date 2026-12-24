import assert from "node:assert/strict";
import test from "node:test";
import {
  attribution,
  combinedUsage,
  groupProcesses,
  matchApp,
  parseDuration,
  parsePidStat,
  parseProcessRows,
  parseProcessTable,
  processTableArgs,
  ProcessSampler,
  recentCpu,
  sortRows,
  verdict,
  type Proc,
} from "./processes";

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

const LINUX_ROWS = `      1       0 root                              20   0  22568 13140 Ss    0.1  0.0 01:02:03  3-02:00:00    1 /sbin/init splash
      2       0 root                              20   0      0     0 S     0.0  0.0 00:00:00  3-02:00:00    1 [kthreadd]
     77       2 root                             -51   - 0     0 S     0.0  0.0 00:00:09  3-02:00:00    1 [irq/9-acpi]
   4242       1 a.user                            30  10 900000 50000 Rl   12.5  1.5 00:10:00       10:30   12 /opt/google/chrome/chrome --type=renderer --a b
`;

const MAC_ROWS = `    1     0 root              31  0 410000000  24000 Ss     0.4  0.1 120:15.50 06-04:12:00 /sbin/launchd
  665     1 demo              47  0 410700000 532000 S      5.5  1.6   5:20.17    04:12:00 /Applications/Google Chrome.app/Contents/MacOS/Google Chrome
`;

test("full table rows are read on Linux", () => {
  const at = Date.UTC(2026, 0, 5);
  const rows = parseProcessRows(LINUX_ROWS, "linux", at);
  assert.equal(rows.length, 4);
  const [init, kthreadd, irq, chrome] = rows;
  assert.equal(init.kernel, false);
  assert.equal(init.timeSec, 3723);
  assert.equal(kthreadd.kernel, true);
  assert.equal(irq.ni, null);
  assert.equal(irq.name, "[irq/9-acpi]");
  assert.deepEqual(
    { ...chrome, name: undefined },
    {
      pid: 4242,
      ppid: 1,
      user: "a.user",
      pri: 30,
      ni: 10,
      virtKb: 900000,
      rssKb: 50000,
      shrKb: null,
      state: "R",
      cpu: 12.5,
      mem: 1.5,
      timeSec: 600,
      startedAt: at - 630000,
      threads: 12,
      kernel: false,
      cmd: "/opt/google/chrome/chrome --type=renderer --a b",
      name: undefined,
    },
  );
});

test("full table rows are read on macOS, where ps has no thread count", () => {
  const rows = parseProcessRows(MAC_ROWS, "darwin");
  assert.equal(rows.length, 2);
  assert.equal(rows[0].timeSec, 7215.5);
  assert.equal(rows[0].threads, null);
  assert.equal(rows[1].name, "Google Chrome");
  assert.equal(rows[1].cmd.endsWith("/Google Chrome"), true);
});

test("a command line cannot smuggle escape sequences into the terminal", () => {
  const rows = parseProcessRows(MAC_ROWS.replace("/sbin/launchd", "/sbin/x\u001b[2Jy\u009bz"), "darwin");
  assert.equal(rows[0].cmd, "/sbin/x?[2Jy?z");
});

test("ps durations cover minutes, hours, days and hundredths", () => {
  assert.equal(parseDuration("00:42"), 42);
  assert.equal(parseDuration("01:02:03"), 3723);
  assert.equal(parseDuration("2-01:00:00"), 176400);
  assert.equal(parseDuration("5:20.17"), 320.17);
});

test("ps gets one headerless column per option", () => {
  for (const platform of ["linux", "darwin"] as const) {
    const args = processTableArgs(platform);
    assert.equal(args[0], "-axww");
    assert.ok(args.slice(1).every((arg, i) => (i % 2 === 0 ? arg === "-o" : /^[a-z:0-9]+=$/.test(arg))));
  }
  assert.ok(!processTableArgs("darwin").includes("nlwp="));
});

test("/proc stat survives spaces and parentheses in the name", () => {
  const stat = "42 (a) b (c) S 1 42 42 0 -1 4194304 1 2 3 4 150 50 0 0 20 0 1 0 98765 1000 20";
  assert.deepEqual(parsePidStat(stat), { ticks: 200, startTicks: 98765 });
  assert.equal(parsePidStat("garbage"), null);
});

test("recent CPU is measured between samples and restarts with a reused pid", () => {
  const now = { ticks: 300, startTicks: 10 };
  assert.equal(recentCpu({ ticks: 200, startTicks: 10 }, now, 2), 50);
  assert.equal(recentCpu({ ticks: 9000, startTicks: 5 }, now, 6), 50);
  assert.equal(recentCpu(undefined, now, 6), 50);
});

test("rows sort by usage first, by id naturally, and ties stay put", () => {
  const [, , , chrome] = parseProcessRows(LINUX_ROWS, "linux");
  const row = (pid: number, cpu: number, user: string) => ({ ...chrome, pid, cpu, user });
  const rows = [row(3, 1, "b"), row(1, 5, "a"), row(2, 1, "C")];
  const pids = (key: Parameters<typeof sortRows>[1], invert?: boolean) => sortRows(rows, key, invert).map((r) => r.pid);
  assert.deepEqual(pids("cpu"), [1, 2, 3]);
  assert.deepEqual(pids("cpu", true), [2, 3, 1]);
  assert.deepEqual(pids("pid"), [1, 2, 3]);
  assert.deepEqual(pids("user"), [1, 3, 2]);
  assert.deepEqual(pids("user", true), [2, 3, 1]);
});

test("app matching ignores chtop's own command lines", () => {
  assert.equal(matchApp("node /x/chtop safari", "safari"), null);
  assert.equal(matchApp("/Applications/Safari.app/Contents/MacOS/Safari", "safari")?.display, "Safari");
});

test("this machine's process table contains this process", async () => {
  const sampler = new ProcessSampler();
  const { rows, error } = await sampler.sample();
  assert.equal(error, undefined);
  const me = rows.find((row) => row.pid === process.pid);
  assert.ok(me && me.rssKb > 0 && me.ppid > 0);
  assert.equal(rows.some((row) => /^ps -axww/.test(row.cmd) && row.ppid === process.pid), false);
  if (process.platform === "linux") assert.ok(me.shrKb! > 0 && me.startTicks! > 0);
});
