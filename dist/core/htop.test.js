"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const strict_1 = __importDefault(require("node:assert/strict"));
const node_test_1 = __importDefault(require("node:test"));
const columns_1 = require("./columns");
const command_1 = require("./command");
const demo_1 = require("./demo");
const format_1 = require("./format");
const htop_1 = require("./htop");
const plain_htop_1 = require("./plain-htop");
const table_1 = require("./table");
const query = { sort: "cpu" };
(0, node_test_1.default)("demo data is a pure function of the moment", () => {
    strict_1.default.deepEqual((0, demo_1.demoHtop)(demo_1.DEMO_EPOCH), (0, demo_1.demoHtop)(demo_1.DEMO_EPOCH));
    strict_1.default.notDeepEqual((0, demo_1.demoHtop)(demo_1.DEMO_EPOCH + 5000).rows, (0, demo_1.demoHtop)(demo_1.DEMO_EPOCH).rows);
});
(0, node_test_1.default)("demo data is consistent: unique pids, known parents, sane totals", () => {
    for (let i = 0; i < 20; i++) {
        const { rows, system } = (0, demo_1.demoHtop)(demo_1.DEMO_EPOCH + i * 7919_000);
        const pids = new Set(rows.map((row) => row.pid));
        strict_1.default.equal(pids.size, rows.length);
        strict_1.default.ok(rows.every((row) => row.ppid === 0 || pids.has(row.ppid)));
        strict_1.default.ok(system.cores.every((core) => core.total >= 0 && core.total <= 100));
        strict_1.default.ok(system.memory.freeKb > 0 && system.swap.usedKb < system.swap.totalKb);
    }
});
(0, node_test_1.default)("demo data invents processes for an app it does not know", () => {
    strict_1.default.equal((0, table_1.buildTable)((0, demo_1.demoHtop)(demo_1.DEMO_EPOCH, "zed").rows, { ...query, app: "zed" }).matched, 4);
    strict_1.default.equal((0, demo_1.demoHtop)(demo_1.DEMO_EPOCH, "safari").rows.length, (0, demo_1.demoHtop)(demo_1.DEMO_EPOCH).rows.length);
});
(0, node_test_1.default)("the table filters by app, user and text together", () => {
    const { rows } = (0, demo_1.demoHtop)(demo_1.DEMO_EPOCH);
    const all = (0, table_1.buildTable)(rows, query);
    strict_1.default.equal(all.matched, rows.length);
    strict_1.default.ok(all.rows[0].row.cpu >= all.rows[1].row.cpu);
    const chrome = (0, table_1.buildTable)(rows, { ...query, app: "chrome", user: "demo", filter: "renderer|gpu" });
    strict_1.default.equal(chrome.matched, 4);
    strict_1.default.equal((0, table_1.buildTable)(rows, { ...query, app: "chrome", user: "root" }).matched, 0);
});
(0, node_test_1.default)("tree view keeps filtered rows under their nearest visible ancestor", () => {
    const { rows } = (0, demo_1.demoHtop)(demo_1.DEMO_EPOCH);
    const view = (0, table_1.buildTable)(rows, { ...query, tree: true, filter: "cargo|terminal|rustc" });
    strict_1.default.deepEqual(view.rows.map((line) => line.depth), [0, 1, 2, 2]);
});
(0, node_test_1.default)("folded rows still count as matched", () => {
    const { rows } = (0, demo_1.demoHtop)(demo_1.DEMO_EPOCH);
    const view = (0, table_1.buildTable)(rows, { ...query, tree: true, folded: new Set([1]) });
    strict_1.default.equal(view.rows.length, 1);
    strict_1.default.equal(view.matched, rows.length);
});
(0, node_test_1.default)("text filters are case-insensitive and empty ones match everything", () => {
    const row = (0, demo_1.demoHtop)(demo_1.DEMO_EPOCH).rows[0];
    strict_1.default.equal((0, table_1.matchesText)(row, "LAUNCHD"), true);
    strict_1.default.equal((0, table_1.matchesText)(row, "|"), true);
    strict_1.default.equal((0, table_1.matchesText)(row, "nope"), false);
});
(0, node_test_1.default)("users are listed by how much they run", () => {
    strict_1.default.equal((0, table_1.listUsers)((0, demo_1.demoHtop)(demo_1.DEMO_EPOCH).rows)[0], "demo");
});
(0, node_test_1.default)("task counts leave out kernel threads", () => {
    const [row] = (0, demo_1.demoHtop)(demo_1.DEMO_EPOCH).rows;
    strict_1.default.deepEqual((0, htop_1.countTasks)([{ ...row, state: "R", threads: 4 }, { ...row, kernel: true }]), { tasks: 1, running: 1, threads: 4 });
    strict_1.default.equal((0, htop_1.countTasks)([{ ...row, threads: null }], { threads: 900 }).threads, 900);
});
(0, node_test_1.default)("columns are dropped until the command fits, but never the sorted one", () => {
    const all = (0, columns_1.defaultColumns)("linux");
    strict_1.default.deepEqual((0, columns_1.fitColumns)(all, 200), all);
    const narrow = (0, columns_1.fitColumns)(all, 60);
    strict_1.default.ok(narrow.includes("command") && narrow.includes("cpu") && !narrow.includes("shr"));
    strict_1.default.ok((0, columns_1.fitColumns)(all, 60, "shr").includes("shr"));
    strict_1.default.ok(!(0, columns_1.defaultColumns)("darwin").includes("shr"));
});
(0, node_test_1.default)("cells are padded and cut to the column width", () => {
    strict_1.default.equal((0, columns_1.cell)(columns_1.COLUMNS.pid, "42"), "     42");
    strict_1.default.equal((0, columns_1.cell)(columns_1.COLUMNS.user, "a-very-long-user"), "a-very-lo…");
});
(0, node_test_1.default)("sizes, CPU times and uptimes stay short", () => {
    strict_1.default.deepEqual([0, 9999, 10240, 1048576, 412 * 1048576, 3 * 1073741824].map(format_1.fmtSize), ["0K", "9999K", "10.0M", "1.0G", "412G", "3.0T"]);
    strict_1.default.deepEqual([59.999, 62.34, 18000 + 753, 90000].map(format_1.fmtCpuTime), ["1:00.00", "1:02.34", "5h12:33", "1d01h"]);
    strict_1.default.deepEqual([60, 86400 + 3660].map(format_1.fmtUptime), ["00:01", "1 day 01:01"]);
});
(0, node_test_1.default)("commands split into directory, name and arguments", () => {
    strict_1.default.deepEqual((0, command_1.commandParts)("/usr/bin/node /srv/app/index.js --port 1"), ["/usr/bin/", "node", " /srv/app/index.js --port 1"]);
    strict_1.default.deepEqual((0, command_1.commandParts)("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome --x"), ["/Applications/Google Chrome.app/Contents/MacOS/", "Google Chrome", " --x"]);
    strict_1.default.deepEqual((0, command_1.commandParts)("vim src/a.ts"), ["", "vim", " src/a.ts"]);
    strict_1.default.deepEqual((0, command_1.commandParts)("[kworker/0:1-events]"), ["", "[kworker/0:1-events]", ""]);
    strict_1.default.deepEqual((0, command_1.fitCommand)(["/very/long/directory/", "tool", " -x"], 12), ["…/", "tool", " -x"]);
});
(0, node_test_1.default)("text dots light up in proportion, and always for something above zero", () => {
    strict_1.default.equal((0, plain_htop_1.textDots)(0.5, 4), "••··");
    strict_1.default.equal((0, plain_htop_1.textDots)(0.001, 4), "•···");
    strict_1.default.equal((0, plain_htop_1.textDots)(0, 4), "····");
    strict_1.default.equal((0, plain_htop_1.textDots)(3, 4), "••••");
});
(0, node_test_1.default)("the text snapshot lists meters, the table and a summary", async () => {
    const snapshot = await new htop_1.DemoSampler(undefined).sample();
    const lines = (0, plain_htop_1.htopText)(snapshot, { query, top: 3, width: 100, columns: (0, columns_1.defaultColumns)("linux") }).trimEnd().split("\n");
    strict_1.default.ok(lines.every((line) => line.length <= 100));
    strict_1.default.ok(lines.some((line) => line.includes(" mem ") && line.includes("tasks")));
    strict_1.default.equal(lines.filter((line) => /^\s+\d+  \w/.test(line)).length, 3);
    strict_1.default.match(lines.at(-1), /47 processes .* 44 more/);
    strict_1.default.equal((0, plain_htop_1.htopText)(snapshot, { query: { ...query, app: "nope" }, top: 3 }).includes("(no matching processes)"), true);
});
(0, node_test_1.default)("the JSON snapshot carries system readings and ranked rows", async () => {
    const snapshot = await new htop_1.DemoSampler("safari").sample();
    const parsed = JSON.parse((0, plain_htop_1.htopJson)(snapshot, { query: { sort: "mem", app: "safari", tree: true }, top: 2 }));
    strict_1.default.equal(parsed.system.cores.length, 10);
    strict_1.default.equal(parsed.system.tasks.tasks, 47);
    strict_1.default.equal(parsed.matched.processes, 4);
    strict_1.default.equal(parsed.processes.length, 2);
    strict_1.default.equal(parsed.processes[1].depth, 1);
    strict_1.default.equal(parsed.query.app, "safari");
});
