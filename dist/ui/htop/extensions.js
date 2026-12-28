"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.extensions = exports.identifyProcess = exports.CHTOP_HELP = exports.currentConfig = void 0;
exports.applyConfig = applyConfig;
exports.applyStartupConfig = applyStartupConfig;
exports.guardTargets = guardTargets;
exports.safeSend = safeSend;
exports.safeApply = safeApply;
const jsx_runtime_1 = require("react/jsx-runtime");
const node_fs_1 = require("node:fs");
const node_child_process_1 = require("node:child_process");
const processes_1 = require("../../core/processes");
const config_1 = require("../../core/config");
const signals_1 = require("../../core/signals");
const modals_1 = require("./modals");
/** The settings the setup overlay edits. Read once, when it is first needed. */
let config;
const currentConfig = () => (config ??= (0, config_1.loadConfig)().config);
exports.currentConfig = currentConfig;
/** Sorted largest first by default, the same columns as core/processes. */
const DESCENDING = new Set(["cpu", "mem", "time", "virt", "res", "shr", "threads"]);
/** Shows a saved or edited config on the main screen. */
function applyConfig(store, next) {
    config = next;
    store.configure({
        columns: (0, config_1.visibleColumns)(next),
        meters: next.meters,
        hideKernelThreads: next.display.hideKernelThreads,
        showProgramPath: next.display.showProgramPath,
        highlightBasename: next.display.highlightBasename,
        shadowOtherUsers: next.display.shadowOtherUsers,
        theme: next.theme.mode === "auto" ? undefined : next.theme.mode,
        refreshMs: next.refreshMs,
    });
    (0, modals_1.setModalAccent)(next.theme.accent);
    store.setSort(next.sort.column, next.sort.descending === !DESCENDING.has(next.sort.column));
    if (store.get().tree !== next.display.treeView)
        store.toggleTree();
}
/**
 * Loads the saved config into the screen at startup. Anything named on the
 * command line (--sort, --tree, --interval, --theme) wins over the saved value.
 */
function applyStartupConfig(store, saved, options) {
    applyConfig(store, saved);
    const given = new Set(options.given ?? []);
    if (given.has("sort"))
        store.setSort(options.sort, false);
    if (given.has("tree") && !store.get().tree)
        store.toggleTree();
    if (given.has("interval"))
        store.configure({ refreshMs: options.interval * 1000 });
    if (given.has("theme"))
        store.configure({ theme: options.theme });
}
const section = (title, ...entries) => ({
    title,
    entries: entries.map(([keys, action]) => ({ keys, action })),
});
/** The keys the main screen and its overlays really handle. */
exports.CHTOP_HELP = [
    section("move", ["↑ ↓ j", "select a process"], ["pgup pgdn", "move one page"], ["home g", "first process"], ["end G", "last process"], ["← →", "scroll long commands sideways"]),
    section("find", ["f3 /", "search by command, as you type"], ["n", "next match, shift-f3 previous while searching"], ["f4 \\", "filter by command"], ["u", "show one user's processes"], ["esc", "clear the filter, then the user, then quit"]),
    section("sort", ["s", "next sort column"], ["f6 > <", "choose the sort column"], ["P", "sort by CPU"], ["M", "sort by memory"], ["T", "sort by time"], ["N", "sort by PID"], ["I", "reverse the order"]),
    section("view", ["f5 t", "tree or list"], ["enter + = -", "fold or unfold a branch in the tree"], ["*", "fold or unfold every branch"], ["space", "pause or resume updates"], ["r", "refresh now"]),
    section("act on the selected process", ["f9 k", "send a signal"], ["f7 f8", "change its priority (nice value)"], ["i", "inspect it: overview, environment, open files"], ["enter", "inspect it, when not in the tree"]),
    section("app", ["f1 h ?", "this help"], ["f2 S", "setup"], ["f10 q", "quit"], ["ctrl-c", "quit"]),
];
/** When the system booted, from /proc/stat; used to turn start ticks into a clock time. */
function bootTimeMs() {
    const btime = /^btime (\d+)$/m.exec((0, node_fs_1.readFileSync)("/proc/stat", "utf8"));
    return btime ? Number(btime[1]) * 1000 : Number.NaN;
}
/** Looks the pid up again, so a pid reused since the table was drawn is noticed. */
const identifyProcess = (pid) => {
    if (process.platform === "linux") {
        try {
            const stat = (0, processes_1.parsePidStat)((0, node_fs_1.readFileSync)(`/proc/${pid}/stat`, "utf8"));
            return stat ? { alive: true, startTicks: stat.startTicks, startedAt: bootTimeMs() + (stat.startTicks * 1000) / 100 } : { alive: false };
        }
        catch {
            return { alive: false };
        }
    }
    const ps = (0, node_child_process_1.spawnSync)("ps", ["-o", "lstart=", "-p", String(pid)], { encoding: "utf8", env: { ...process.env, LC_ALL: "C" } });
    const started = Date.parse(ps.stdout?.trim() ?? "");
    if (ps.status !== 0 || !Number.isFinite(started))
        return { alive: false };
    return { alive: true, startedAt: started };
};
exports.identifyProcess = identifyProcess;
/** Whether two rows with the same pid are one process and not a reused pid. */
function sameProcess(now, then) {
    if (now.startTicks !== undefined && then.startTicks !== undefined)
        return now.startTicks === then.startTicks;
    // ps rounds elapsed time, so the start can wobble by a second or so.
    if (now.startedAt !== undefined)
        return Math.abs(now.startedAt - then.startedAt) <= 2000;
    return true;
}
const failed = (pid, code, message) => ({ pid, ok: false, code, message });
function batchOf(results) {
    return {
        results,
        succeeded: results.filter((result) => result.ok),
        failed: results.filter((result) => !result.ok),
    };
}
/**
 * Checks each pid before acting: refuses PID 1 and below, pids that were not
 * selected, and pids that now belong to another process or have exited.
 * Returns the refusal for a pid, or null when it is safe to act.
 */
function guardTargets(targets, identify = exports.identifyProcess) {
    const byPid = new Map(targets.map((target) => [target.pid, target]));
    return (pid) => {
        const target = byPid.get(pid);
        if (!target)
            return failed(pid, "EUNKNOWN", "was not selected, nothing done");
        const label = `${pid} ${target.name}`;
        if (pid <= 1)
            return failed(pid, "EPERM", `${label} keeps the system running, so chtop leaves it alone`);
        const now = identify(pid);
        if (!now.alive || !sameProcess(now, target))
            return failed(pid, "ESRCH", `${label} has already exited, nothing done`);
        return null;
    };
}
/** A send for SignalModal that re-checks every pid, and never signals in demo mode. */
function safeSend(targets, { demo, identify }, send = signals_1.sendSignal) {
    return (pids, signal) => {
        if (demo)
            return batchOf(pids.map((pid) => failed(pid, "DEMO", `demo data: ${signal} was not sent`)));
        const check = guardTargets(targets, identify);
        const results = [];
        for (const pid of new Set(pids)) {
            const refusal = check(pid);
            results.push(refusal ?? send([pid], signal).results[0]);
        }
        return batchOf(results);
    };
}
/** An apply for ReniceModal with the same checks, and a no-op in demo mode. */
function safeApply(targets, { demo, identify }, apply = signals_1.renice) {
    return (pids, nice) => {
        if (demo)
            return batchOf(pids.map((pid) => failed(pid, "DEMO", "demo data: the nice value was not changed")));
        const check = guardTargets(targets, identify);
        const results = [];
        for (const pid of new Set(pids)) {
            const refusal = check(pid);
            results.push(refusal ?? apply([pid], nice).results[0]);
        }
        return batchOf(results);
    };
}
/** Demo pids are made up but may belong to real processes, so the demo never reads them. */
const DEMO_PRIORITY = { get: () => 0, set: () => undefined };
const asRows = (targets) => targets;
/** Overlays and hooks the app ships with. Each one added here replaces a built-in fallback. */
exports.extensions = {
    onKey: modals_1.dispatchModalKey,
    slots: {
        help: ({ fs, onClose }) => (0, jsx_runtime_1.jsx)(modals_1.HelpModal, { fs: fs, onClose: onClose, sections: exports.CHTOP_HELP }),
        setup: ({ fs, onClose, store }) => ((0, jsx_runtime_1.jsx)(modals_1.SetupModal, { fs: fs, onClose: onClose, config: (0, exports.currentConfig)(), onChange: (next) => applyConfig(store, next), onSaved: (next) => applyConfig(store, next) })),
        inspect: ({ fs, onClose, target }) => (target ? (0, jsx_runtime_1.jsx)(modals_1.InspectModal, { fs: fs, onClose: onClose, pid: target.pid, name: target.name }) : null),
        signal: ({ fs, onClose, targets, store }) => ((0, jsx_runtime_1.jsx)(modals_1.SignalModal, { fs: fs, onClose: onClose, targets: targets, onSent: () => void store.refresh(), send: safeSend(asRows(targets), { demo: store.options.demo }) })),
        renice: ({ fs, onClose, targets, store }) => ((0, jsx_runtime_1.jsx)(modals_1.ReniceModal, { fs: fs, onClose: onClose, targets: targets, onApplied: () => void store.refresh(), apply: safeApply(asRows(targets), { demo: store.options.demo }), ...(store.options.demo ? { read: (pids) => (0, signals_1.readNice)(pids, DEMO_PRIORITY) } : {}) })),
    },
};
