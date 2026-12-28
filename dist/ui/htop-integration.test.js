"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
// These sit in src/ui because the test script only looks one folder deep in dist.
const strict_1 = __importDefault(require("node:assert/strict"));
const node_test_1 = __importDefault(require("node:test"));
const cli_1 = require("../cli");
const config_1 = require("../core/config");
const demo_1 = require("../core/demo");
const htop_1 = require("../core/htop");
const extensions_1 = require("./htop/extensions");
const store_1 = require("./htop/store");
class FakeSource {
    rows = (0, demo_1.demoHtop)(demo_1.DEMO_EPOCH).rows;
    async sample() {
        const { system } = (0, demo_1.demoHtop)(demo_1.DEMO_EPOCH);
        return { at: demo_1.DEMO_EPOCH, rows: this.rows, system: { ...system, tasks: (0, htop_1.countTasks)(this.rows) } };
    }
}
const parse = (argv) => (0, cli_1.route)(argv).htop;
function storeFor(argv) {
    const options = parse(argv);
    return { options, store: new store_1.HtopStore(options, { source: new FakeSource() }) };
}
function saved() {
    const config = (0, config_1.defaultConfig)();
    config.sort = { column: "mem", descending: true };
    config.display.treeView = true;
    config.refreshMs = 3000;
    config.theme.mode = "light";
    config.columns = config.columns.map((column) => (column.id === "pid" ? { ...column, visible: false } : column));
    return config;
}
(0, node_test_1.default)("the command line records which options were named", () => {
    strict_1.default.equal(parse([]).given, undefined);
    strict_1.default.deepEqual(parse(["--sort", "time", "--tree", "--interval=2", "-u", "root", "--top", "5", "--theme", "dark"]).given, ["sort", "tree", "interval", "user", "top", "theme"]);
    strict_1.default.deepEqual(parse(["--sort=pid"]).given, ["sort"]);
});
(0, node_test_1.default)("startup applies the saved config over the defaults", () => {
    const { options, store } = storeFor([]);
    (0, extensions_1.applyStartupConfig)(store, saved(), options);
    const state = store.get();
    strict_1.default.equal(state.sort, "mem");
    strict_1.default.equal(state.invert, false);
    strict_1.default.equal(state.tree, true);
    strict_1.default.equal(state.config.refreshMs, 3000);
    strict_1.default.equal(state.config.theme, "light");
    strict_1.default.equal(state.config.columns.includes("pid"), false);
});
(0, node_test_1.default)("a saved sort direction is kept for columns that read best smallest first", () => {
    const { options, store } = storeFor([]);
    const config = saved();
    config.sort = { column: "pid", descending: true };
    (0, extensions_1.applyStartupConfig)(store, config, options);
    strict_1.default.equal(store.get().sort, "pid");
    strict_1.default.equal(store.get().invert, true);
    config.sort = { column: "cpu", descending: false };
    (0, extensions_1.applyStartupConfig)(store, config, options);
    strict_1.default.equal(store.get().invert, true);
});
(0, node_test_1.default)("defaults apply when there is no saved config", () => {
    const { options, store } = storeFor([]);
    (0, extensions_1.applyStartupConfig)(store, (0, config_1.defaultConfig)(), options);
    const state = store.get();
    strict_1.default.equal(state.sort, "cpu");
    strict_1.default.equal(state.tree, false);
    strict_1.default.equal(state.config.refreshMs, 1000);
    strict_1.default.equal(state.config.theme, undefined);
});
(0, node_test_1.default)("options named on the command line win over the saved config", () => {
    const { options, store } = storeFor(["--sort", "pid", "--interval", "5", "--theme", "dark", "--user", "root"]);
    (0, extensions_1.applyStartupConfig)(store, saved(), options);
    const state = store.get();
    strict_1.default.equal(state.sort, "pid");
    strict_1.default.equal(state.invert, false);
    strict_1.default.equal(state.config.refreshMs, 5000);
    strict_1.default.equal(state.config.theme, "dark");
    strict_1.default.equal(state.user, "root");
    // Not named on the command line, so the saved value stays.
    strict_1.default.equal(state.tree, true);
});
(0, node_test_1.default)("--tree on the command line keeps the tree when the saved config is a list", () => {
    const { options, store } = storeFor(["--tree"]);
    const config = saved();
    config.display.treeView = false;
    (0, extensions_1.applyStartupConfig)(store, config, options);
    strict_1.default.equal(store.get().tree, true);
});
(0, node_test_1.default)("the help overlay lists only keys that work", () => {
    const text = extensions_1.CHTOP_HELP.flatMap((part) => part.entries.map((entry) => `${entry.keys} ${entry.action}`)).join("\n");
    strict_1.default.match(text, /space pause or resume/);
    for (const unsupported of [/ctrl-a/, /ctrl-e/, /\btag/, /\bF\b/, /\bH\b/, /\bZ\b/, /\bK\b/, /affinity/, /strace|system calls/, /0-9/]) {
        strict_1.default.doesNotMatch(text, unsupported);
    }
    const slot = extensions_1.extensions.slots?.help;
    strict_1.default.ok(slot);
});
function row(pid, extra = {}) {
    return { ...(0, demo_1.demoHtop)(demo_1.DEMO_EPOCH).rows[0], pid, name: `p${pid}`, startedAt: 1_000_000, startTicks: 500, ...extra };
}
(0, node_test_1.default)("signals re-check the pid, refuse pid 1 and unknown pids, and report each outcome", () => {
    const sent = [];
    const send = (pids, signal) => {
        for (const pid of pids)
            sent.push(`${signal} ${pid}`);
        return { results: pids.map((pid) => ({ pid, ok: true })), succeeded: pids.map((pid) => ({ pid, ok: true })), failed: [] };
    };
    const identities = new Map([
        [10, { alive: true, startTicks: 500 }],
        [11, { alive: true, startTicks: 999 }],
        [12, { alive: false }],
        [1, { alive: true, startTicks: 1 }],
    ]);
    const targets = [row(10), row(11), row(12), row(1, { startTicks: 1 })];
    const result = (0, extensions_1.safeSend)(targets, { demo: false, identify: (pid) => identities.get(pid) ?? { alive: false } }, send)([10, 11, 12, 1, 77], "SIGTERM");
    strict_1.default.deepEqual(sent, ["SIGTERM 10"]);
    strict_1.default.deepEqual(result.succeeded.map((entry) => entry.pid), [10]);
    const codes = Object.fromEntries(result.failed.map((entry) => [entry.pid, entry.code]));
    strict_1.default.deepEqual(codes, { 11: "ESRCH", 12: "ESRCH", 1: "EPERM", 77: "EUNKNOWN" });
    strict_1.default.match(result.failed.find((entry) => entry.pid === 11).message, /already exited/);
});
(0, node_test_1.default)("without start ticks, a start time that moved by more than two seconds means a reused pid", () => {
    const sent = [];
    const send = (pids) => {
        sent.push(...pids);
        return { results: pids.map((pid) => ({ pid, ok: true })), succeeded: pids.map((pid) => ({ pid, ok: true })), failed: [] };
    };
    const targets = [row(20, { startTicks: undefined }), row(21, { startTicks: undefined })];
    const identify = (pid) => ({ alive: true, startedAt: pid === 20 ? 1_001_000 : 1_010_000 });
    const result = (0, extensions_1.safeSend)(targets, { demo: false, identify }, send)([20, 21], "SIGKILL");
    strict_1.default.deepEqual(sent, [20]);
    strict_1.default.equal(result.failed[0].pid, 21);
});
(0, node_test_1.default)("signals and renice are no-ops with a clear message in demo mode", () => {
    let touched = 0;
    const send = (pids) => {
        touched++;
        return { results: [], succeeded: [], failed: [] };
    };
    const apply = (pids) => {
        touched++;
        return { results: [], succeeded: [], failed: [] };
    };
    const identify = () => {
        touched++;
        return { alive: true };
    };
    const signals = (0, extensions_1.safeSend)([row(10)], { demo: true, identify }, send)([10], "SIGTERM");
    strict_1.default.equal(signals.succeeded.length, 0);
    strict_1.default.match(signals.failed[0].message, /demo data: SIGTERM was not sent/);
    const nice = (0, extensions_1.safeApply)([row(10)], { demo: true, identify }, apply)([10], 5);
    strict_1.default.equal(nice.succeeded.length, 0);
    strict_1.default.match(nice.failed[0].message, /demo data: the nice value was not changed/);
    strict_1.default.equal(touched, 0);
});
(0, node_test_1.default)("renice re-checks the pid and refuses pid 1", () => {
    const changed = [];
    const apply = (pids, nice) => {
        changed.push(...pids);
        const ok = pids.map((pid) => ({ pid, ok: true, previous: 0, nice }));
        return { results: ok, succeeded: ok, failed: [] };
    };
    const identify = (pid) => ({ alive: true, startTicks: pid === 11 ? 1 : 500 });
    const result = (0, extensions_1.safeApply)([row(10), row(11), row(1)], { demo: false, identify }, apply)([10, 11, 1], 5);
    strict_1.default.deepEqual(changed, [10]);
    strict_1.default.deepEqual(result.failed.map((entry) => entry.pid), [11, 1]);
});
