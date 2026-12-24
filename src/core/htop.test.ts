import assert from "node:assert/strict";
import test from "node:test";
import { COLUMNS, cell, defaultColumns, fitColumns } from "./columns";
import { commandParts, fitCommand } from "./command";
import { DEMO_EPOCH, demoHtop } from "./demo";
import { fmtCpuTime, fmtSize, fmtUptime } from "./format";
import { countTasks, DemoSampler } from "./htop";
import { htopJson, htopText, textDots } from "./plain-htop";
import { buildTable, listUsers, matchesText } from "./table";

const query = { sort: "cpu" } as const;

test("demo data is a pure function of the moment", () => {
  assert.deepEqual(demoHtop(DEMO_EPOCH), demoHtop(DEMO_EPOCH));
  assert.notDeepEqual(demoHtop(DEMO_EPOCH + 5000).rows, demoHtop(DEMO_EPOCH).rows);
});

test("demo data is consistent: unique pids, known parents, sane totals", () => {
  for (let i = 0; i < 20; i++) {
    const { rows, system } = demoHtop(DEMO_EPOCH + i * 7919_000);
    const pids = new Set(rows.map((row) => row.pid));
    assert.equal(pids.size, rows.length);
    assert.ok(rows.every((row) => row.ppid === 0 || pids.has(row.ppid)));
    assert.ok(system.cores.every((core) => core.total >= 0 && core.total <= 100));
    assert.ok(system.memory.freeKb > 0 && system.swap.usedKb < system.swap.totalKb);
  }
});

test("demo data invents processes for an app it does not know", () => {
  assert.equal(buildTable(demoHtop(DEMO_EPOCH, "zed").rows, { ...query, app: "zed" }).matched, 4);
  assert.equal(demoHtop(DEMO_EPOCH, "safari").rows.length, demoHtop(DEMO_EPOCH).rows.length);
});

test("the table filters by app, user and text together", () => {
  const { rows } = demoHtop(DEMO_EPOCH);
  const all = buildTable(rows, query);
  assert.equal(all.matched, rows.length);
  assert.ok(all.rows[0].row.cpu >= all.rows[1].row.cpu);
  const chrome = buildTable(rows, { ...query, app: "chrome", user: "demo", filter: "renderer|gpu" });
  assert.equal(chrome.matched, 4);
  assert.equal(buildTable(rows, { ...query, app: "chrome", user: "root" }).matched, 0);
});

test("tree view keeps filtered rows under their nearest visible ancestor", () => {
  const { rows } = demoHtop(DEMO_EPOCH);
  const view = buildTable(rows, { ...query, tree: true, filter: "cargo|terminal|rustc" });
  assert.deepEqual(view.rows.map((line) => line.depth), [0, 1, 2, 2]);
});

test("folded rows still count as matched", () => {
  const { rows } = demoHtop(DEMO_EPOCH);
  const view = buildTable(rows, { ...query, tree: true, folded: new Set([1]) });
  assert.equal(view.rows.length, 1);
  assert.equal(view.matched, rows.length);
});

test("text filters are case-insensitive and empty ones match everything", () => {
  const row = demoHtop(DEMO_EPOCH).rows[0];
  assert.equal(matchesText(row, "LAUNCHD"), true);
  assert.equal(matchesText(row, "|"), true);
  assert.equal(matchesText(row, "nope"), false);
});

test("users are listed by how much they run", () => {
  assert.equal(listUsers(demoHtop(DEMO_EPOCH).rows)[0], "demo");
});

test("task counts leave out kernel threads", () => {
  const [row] = demoHtop(DEMO_EPOCH).rows;
  assert.deepEqual(countTasks([{ ...row, state: "R", threads: 4 }, { ...row, kernel: true }]), { tasks: 1, running: 1, threads: 4 });
  assert.equal(countTasks([{ ...row, threads: null }], { threads: 900 }).threads, 900);
});

test("columns are dropped until the command fits, but never the sorted one", () => {
  const all = defaultColumns("linux");
  assert.deepEqual(fitColumns(all, 200), all);
  const narrow = fitColumns(all, 60);
  assert.ok(narrow.includes("command") && narrow.includes("cpu") && !narrow.includes("shr"));
  assert.ok(fitColumns(all, 60, "shr").includes("shr"));
  assert.ok(!defaultColumns("darwin").includes("shr"));
});

test("cells are padded and cut to the column width", () => {
  assert.equal(cell(COLUMNS.pid, "42"), "     42");
  assert.equal(cell(COLUMNS.user, "a-very-long-user"), "a-very-lo…");
});

test("sizes, CPU times and uptimes stay short", () => {
  assert.deepEqual([0, 9999, 10240, 1048576, 412 * 1048576, 3 * 1073741824].map(fmtSize), ["0K", "9999K", "10.0M", "1.0G", "412G", "3.0T"]);
  assert.deepEqual([59.999, 62.34, 18000 + 753, 90000].map(fmtCpuTime), ["1:00.00", "1:02.34", "5h12:33", "1d01h"]);
  assert.deepEqual([60, 86400 + 3660].map(fmtUptime), ["00:01", "1 day 01:01"]);
});

test("commands split into directory, name and arguments", () => {
  assert.deepEqual(commandParts("/usr/bin/node /srv/app/index.js --port 1"), ["/usr/bin/", "node", " /srv/app/index.js --port 1"]);
  assert.deepEqual(commandParts("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome --x"), ["/Applications/Google Chrome.app/Contents/MacOS/", "Google Chrome", " --x"]);
  assert.deepEqual(commandParts("vim src/a.ts"), ["", "vim", " src/a.ts"]);
  assert.deepEqual(commandParts("[kworker/0:1-events]"), ["", "[kworker/0:1-events]", ""]);
  assert.deepEqual(fitCommand(["/very/long/directory/", "tool", " -x"], 12), ["…/", "tool", " -x"]);
});

test("text dots light up in proportion, and always for something above zero", () => {
  assert.equal(textDots(0.5, 4), "••··");
  assert.equal(textDots(0.001, 4), "•···");
  assert.equal(textDots(0, 4), "····");
  assert.equal(textDots(3, 4), "••••");
});

test("the text snapshot lists meters, the table and a summary", async () => {
  const snapshot = await new DemoSampler(undefined).sample();
  const lines = htopText(snapshot, { query, top: 3, width: 100, columns: defaultColumns("linux") }).trimEnd().split("\n");
  assert.ok(lines.every((line) => line.length <= 100));
  assert.ok(lines.some((line) => line.includes(" mem ") && line.includes("tasks")));
  assert.equal(lines.filter((line) => /^\s+\d+  \w/.test(line)).length, 3);
  assert.match(lines.at(-1)!, /47 processes .* 44 more/);
  assert.equal(htopText(snapshot, { query: { ...query, app: "nope" }, top: 3 }).includes("(no matching processes)"), true);
});

test("the JSON snapshot carries system readings and ranked rows", async () => {
  const snapshot = await new DemoSampler("safari").sample();
  const parsed = JSON.parse(htopJson(snapshot, { query: { sort: "mem", app: "safari", tree: true }, top: 2 }));
  assert.equal(parsed.system.cores.length, 10);
  assert.equal(parsed.system.tasks.tasks, 47);
  assert.equal(parsed.matched.processes, 4);
  assert.equal(parsed.processes.length, 2);
  assert.equal(parsed.processes[1].depth, 1);
  assert.equal(parsed.query.app, "safari");
});
