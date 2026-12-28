"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const jsx_runtime_1 = require("react/jsx-runtime");
// These sit in src/ui because the test script only looks one folder deep in dist.
const strict_1 = __importDefault(require("node:assert/strict"));
const node_test_1 = __importDefault(require("node:test"));
const core_1 = require("@zenbu-labs/pixel/core");
const config_1 = require("../core/config");
const modals_1 = require("./htop/modals");
const SetupModal_1 = require("./htop/modals/SetupModal");
const InspectModal_1 = require("./htop/modals/InspectModal");
const shared_1 = require("./htop/modals/shared");
const NO_MODS = { shift: false, alt: false, ctrl: false, super: false };
const keyEvent = (key, patch = {}) => ({ key, kind: "press", text: [...key].length === 1 ? key : undefined, mods: NO_MODS, ...patch });
/** Renders through pixel's real reconciler into an engine that only keeps the tree. */
function mount(t, element) {
    const nodes = new Map([[0, { props: {}, children: [] }]]);
    let emit = (_event) => { };
    const detach = (id) => {
        for (const node of nodes.values())
            node.children = node.children.filter((child) => child !== id);
    };
    const engine = {
        info: () => JSON.stringify({ width: 1000, height: 700, cellWidth: 10, cellHeight: 20, basePx: 20, device: {}, kittyKeyboard: true, hosted: false, colors: { foreground: null, background: null, palette: [] } }),
        applyOps(json) {
            const { view, ops } = JSON.parse(json);
            if (view !== 0)
                return;
            for (const op of ops) {
                if (op.op === "create")
                    nodes.set(op.id, { props: op.props, children: [] });
                else if (op.op === "update")
                    nodes.get(op.id).props = op.props;
                else if (op.op === "remove")
                    detach(op.id);
                else if (op.op === "forget")
                    nodes.delete(op.id);
                else if (op.op === "clear")
                    nodes.get(op.id).children = [];
                else if (op.op === "insertBefore") {
                    detach(op.child);
                    const siblings = nodes.get(op.parent).children;
                    siblings.splice(op.before === null ? siblings.length : siblings.indexOf(op.before), 0, op.child);
                }
            }
        },
        setKeyEventTypes() { },
        start(callback) {
            emit = (event) => callback(null, JSON.stringify(event));
        },
        stop() { },
        surfaceStats: () => "{}",
    };
    const root = (0, core_1.createRoot)({ engine, onKey: (event) => void (0, modals_1.dispatchModalKey)(event) });
    const read = (id) => {
        const node = nodes.get(id);
        return (node.props.text ?? "") + node.children.map(read).join(" ");
    };
    const text = () => read(0).replace(/ +/g, " ");
    const until = async (pattern) => {
        for (let i = 0; i < 100 && !pattern.test(text()); i++)
            await new Promise((resolve) => setTimeout(resolve, 5));
        strict_1.default.match(text(), pattern);
    };
    t.after(() => {
        root.render(null);
        root.stop();
    });
    root.flushSync(() => root.render(element));
    return {
        text,
        until,
        render: (next) => root.flushSync(() => root.render(next)),
        press: (...keys) => {
            for (const key of keys)
                emit({ type: "key", ...(typeof key === "string" ? keyEvent(key) : key) });
        },
        /** Clicks the innermost clickable node whose own text contains the label. */
        click: (label) => {
            const hit = [...nodes].filter(([id, node]) => id !== 0 && node.props.clickable && read(id).includes(label)).sort((a, b) => read(a[0]).length - read(b[0]).length)[0];
            strict_1.default.ok(hit, `nothing clickable says ${label}`);
            emit({ type: "click", node: hit[0], x: 0, y: 0 });
        },
    };
}
const counter = () => {
    const fn = () => void fn.calls++;
    fn.calls = 0;
    return fn;
};
(0, node_test_1.default)("shared helpers read keys, move cursors and keep text on one row", () => {
    strict_1.default.equal((0, shared_1.keyOf)(keyEvent("/", { text: "?", mods: { ...NO_MODS, shift: true } })), "?");
    strict_1.default.equal((0, shared_1.keyOf)(keyEvent("g", { text: undefined, mods: { ...NO_MODS, shift: true } })), "G");
    strict_1.default.equal((0, shared_1.keyOf)(keyEvent(" ")), "space");
    strict_1.default.equal((0, shared_1.moveCursor)("up", 0, 5, 3), 0);
    strict_1.default.equal((0, shared_1.moveCursor)("pagedown", 1, 5, 3), 4);
    strict_1.default.equal((0, shared_1.moveCursor)("down", 0, 0, 3), 0);
    strict_1.default.equal((0, shared_1.moveCursor)("x", 0, 5, 3), null);
    strict_1.default.deepEqual([0, 5, 9].map((cursor) => (0, shared_1.windowStart)(cursor, 10, 4)), [0, 3, 6]);
    strict_1.default.equal((0, shared_1.windowStart)(1, 2, 10), 0);
    strict_1.default.equal((0, shared_1.printable)("a\nb\x1b[31m"), "a↵b·[31m");
    strict_1.default.deepEqual((0, shared_1.wrapText)("abcde", 2), ["ab", "cd", "e"]);
    strict_1.default.deepEqual((0, shared_1.wrapText)("", 2), [""]);
});
(0, node_test_1.default)("open modals take every key except ctrl-c, and release them on close", (t) => {
    strict_1.default.equal((0, modals_1.dispatchModalKey)(keyEvent("q")), false);
    const view = mount(t, (0, jsx_runtime_1.jsx)(modals_1.HelpModal, { fs: 17, onClose: () => { } }));
    strict_1.default.equal((0, modals_1.isModalOpen)(), true);
    strict_1.default.equal((0, modals_1.dispatchModalKey)(keyEvent("z")), true);
    strict_1.default.equal((0, modals_1.dispatchModalKey)(keyEvent("c", { mods: { ...NO_MODS, ctrl: true } })), false);
    view.render((0, jsx_runtime_1.jsx)(jsx_runtime_1.Fragment, {}));
    strict_1.default.equal((0, modals_1.isModalOpen)(), false);
});
(0, node_test_1.default)("help lists every binding and scrolls to the last one", (t) => {
    const view = mount(t, (0, jsx_runtime_1.jsx)(modals_1.HelpModal, { fs: 17, onClose: () => { } }));
    strict_1.default.match(view.text(), /select a process/);
    const seen = new Set();
    for (let i = 0; i < 80; i++) {
        const text = view.text();
        for (const section of modals_1.HELP_SECTIONS)
            for (const entry of section.entries)
                if (text.includes(entry.action))
                    seen.add(entry.action);
        view.press("down");
    }
    strict_1.default.equal(seen.size, modals_1.HELP_SECTIONS.flatMap((section) => section.entries).length);
    strict_1.default.match(view.text(), /f10 q quit/);
});
(0, node_test_1.default)("help closes on each dismissal key", (t) => {
    for (const key of ["escape", "q", "?", "f1", "h"]) {
        const close = counter();
        const view = mount(t, (0, jsx_runtime_1.jsx)(modals_1.HelpModal, { fs: 17, onClose: close }));
        view.press(keyEvent(key, { kind: "release" }));
        strict_1.default.equal(close.calls, 0);
        view.press(key);
        strict_1.default.equal(close.calls, 1, key);
        view.render((0, jsx_runtime_1.jsx)(jsx_runtime_1.Fragment, {}));
    }
});
const targets = [
    { pid: 41, name: "alpha" },
    { pid: 42, name: "beta" },
];
function sender() {
    const sent = [];
    const send = (pids, signal) => {
        sent.push([pids, signal]);
        const succeeded = pids.filter((pid) => pid !== 42).map((pid) => ({ pid, ok: true }));
        const failed = pids.filter((pid) => pid === 42).map((pid) => ({ pid, ok: false, code: "EPERM", message: "not permitted" }));
        return { results: [...succeeded, ...failed], succeeded, failed };
    };
    return { sent, send };
}
(0, node_test_1.default)("a destructive batch is sent only on an explicit y, then reports each PID", (t) => {
    const { sent, send } = sender();
    const close = counter();
    const view = mount(t, (0, jsx_runtime_1.jsx)(modals_1.SignalModal, { fs: 17, targets: targets, send: send, onClose: close }));
    view.press("down", "enter");
    strict_1.default.match(view.text(), /send SIGKILL to 2 processes\?/);
    strict_1.default.match(view.text(), /unsaved work will be lost/);
    view.press("enter", keyEvent("y", { kind: "repeat" }));
    strict_1.default.deepEqual(sent, []);
    view.press("n");
    strict_1.default.match(view.text(), /SIGTERM/);
    view.press("enter", "y");
    strict_1.default.deepEqual(sent, [[[41, 42], "SIGKILL"]]);
    strict_1.default.match(view.text(), /1 failed/);
    strict_1.default.match(view.text(), /42 beta EPERM not permitted.*41 alpha sent/);
    view.press("y", "escape");
    strict_1.default.equal(sent.length, 1);
    strict_1.default.equal(close.calls, 1);
});
(0, node_test_1.default)("a harmless signal to one process can be confirmed with enter, but not by holding it", (t) => {
    const { sent, send } = sender();
    const view = mount(t, (0, jsx_runtime_1.jsx)(modals_1.SignalModal, { fs: 17, targets: [targets[0]], initialSignal: "SIGCONT", send: send, onClose: () => { } }));
    view.press("enter", keyEvent("enter", { kind: "repeat" }));
    strict_1.default.deepEqual(sent, []);
    view.press("enter");
    strict_1.default.deepEqual(sent, [[[41], "SIGCONT"]]);
});
(0, node_test_1.default)("signals can be picked by number and by click, and need a target", async (t) => {
    const { sent, send } = sender();
    const view = mount(t, (0, jsx_runtime_1.jsx)(modals_1.SignalModal, { fs: 17, targets: [targets[0]], send: send, onClose: () => { } }));
    view.press("1", "5", "enter");
    strict_1.default.match(view.text(), /send SIGTERM/);
    view.press("escape");
    view.click("SIGINT");
    await view.until(/send SIGINT/);
    view.click("send");
    strict_1.default.deepEqual(sent, [[[41], "SIGINT"]]);
    view.render((0, jsx_runtime_1.jsx)(modals_1.SignalModal, { fs: 17, targets: [], send: send, onClose: () => { } }, "none"));
    view.press("enter", "y");
    strict_1.default.equal(sent.length, 1);
});
(0, node_test_1.default)("killing PID 1 or chtop itself is called out", (t) => {
    const view = mount(t, (0, jsx_runtime_1.jsx)(modals_1.SignalModal, { fs: 17, targets: [{ pid: 1, name: "init" }, { pid: process.pid, name: "chtop" }], send: () => strict_1.default.fail("sent"), onClose: () => { } }));
    view.press("enter");
    strict_1.default.match(view.text(), /PID 1 runs the whole system/);
    strict_1.default.match(view.text(), /includes chtop itself/);
});
(0, node_test_1.default)("renice steps within range, applies to the batch and shows failures", (t) => {
    const applied = [];
    const view = mount(t, (0, jsx_runtime_1.jsx)(modals_1.ReniceModal, { fs: 17, targets: targets, onClose: () => { }, read: (pids) => {
            const succeeded = pids.map((pid) => ({ pid, ok: true, nice: 5 }));
            return { results: succeeded, succeeded, failed: [] };
        }, apply: (pids, nice) => {
            applied.push([pids, nice]);
            const succeeded = [{ pid: 41, ok: true, previous: 5, nice }];
            const failed = [{ pid: 42, ok: false, code: "EACCES", message: "needs root" }];
            return { results: [...succeeded, ...failed], succeeded, failed };
        } }));
    strict_1.default.match(view.text(), /nice 5 /);
    view.press(">", ">", ">", ">");
    strict_1.default.match(view.text(), /5 → 19/);
    view.press("0", "left", "-", "f8");
    strict_1.default.match(view.text(), /5 → -1/);
    view.press("enter", keyEvent("enter", { kind: "repeat" }));
    strict_1.default.deepEqual(applied, [[[41, 42], -1]]);
    strict_1.default.match(view.text(), /1 failed/);
    strict_1.default.match(view.text(), /5 → -1.*EACCES needs root/);
});
(0, node_test_1.default)("renice closes on enter once everything succeeded", (t) => {
    const close = counter();
    const result = { results: [{ pid: 41, ok: true, previous: 0, nice: 1 }], succeeded: [{ pid: 41, ok: true, previous: 0, nice: 1 }], failed: [] };
    const view = mount(t, (0, jsx_runtime_1.jsx)(modals_1.ReniceModal, { fs: 17, targets: [targets[0]], onClose: close, read: () => ({ results: [], succeeded: [], failed: [] }), apply: () => result }));
    strict_1.default.match(view.text(), /nice value unreadable/);
    view.press("right", "enter");
    strict_1.default.match(view.text(), /applied/);
    view.press("enter");
    strict_1.default.equal(close.calls, 1);
});
const inspector = (patch = {}) => {
    const row = { user: "me", nice: 0, state: "S", elapsed: "01:00", mem: 1, rssKb: 2048 };
    return {
        overview: async (pid) => ({
            ok: true,
            data: {
                details: { ...row, pid, ppid: 7, cpu: 12.5, command: "node server.js" },
                command: "node server.js",
                argv: ["node", "server.js"],
                cwd: { ok: false, reason: "permission", message: "not permitted to read the cwd" },
                ancestry: { complete: true, chain: [{ ...row, pid: 7, ppid: 1, cpu: 0, command: "zsh" }, { ...row, pid: 1, ppid: 0, cpu: 0, command: "launchd" }] },
            },
        }),
        environment: async () => ({ ok: true, data: [{ name: "HOME", value: "/Users/me" }, { name: "QUERY", value: "q" }] }),
        openFiles: async () => ({ ok: true, data: [{ fd: "3", access: "u", type: "REG", size: 4096, name: "/tmp/data.db" }], note: "2 hidden by permissions" }),
        sample: async () => ({ ok: true, data: { at: Date.now(), cpu: 33, mem: 4, rssKb: 100 } }),
        ...patch,
    };
};
(0, node_test_1.default)("inspect shows the overview, its ancestry top down and sampled history", async (t) => {
    const view = mount(t, (0, jsx_runtime_1.jsx)(modals_1.InspectModal, { fs: 17, pid: 60, inspector: inspector(), onClose: () => { } }));
    await view.until(/command node server\.js/);
    strict_1.default.match(view.text(), /not permitted to read the cwd/);
    view.press("end");
    strict_1.default.match(view.text(), /1 launchd.*7 zsh.*60 node server\.js/);
    await view.until(/33\.0%/);
});
(0, node_test_1.default)("inspect filters as you type, including keys that are shortcuts elsewhere", async (t) => {
    const close = counter();
    const view = mount(t, (0, jsx_runtime_1.jsx)(modals_1.InspectModal, { fs: 17, pid: 60, initialView: "env", history: [], inspector: inspector(), onClose: close }));
    await view.until(/HOME/);
    view.press("/", "q", "e", "e", "backspace");
    strict_1.default.match(view.text(), /\/qe/);
    strict_1.default.match(view.text(), /no matching variables/);
    view.press("backspace");
    strict_1.default.match(view.text(), /QUERY/);
    strict_1.default.doesNotMatch(view.text(), /HOME/);
    view.press("enter", "escape");
    strict_1.default.match(view.text(), /HOME/);
    strict_1.default.equal(close.calls, 0);
    view.press("escape");
    strict_1.default.equal(close.calls, 1);
});
(0, node_test_1.default)("inspect switches views by key and click, and refreshes", async (t) => {
    let reads = 0;
    const source = inspector();
    const openFiles = (pid) => (reads++, source.openFiles(pid));
    const view = mount(t, (0, jsx_runtime_1.jsx)(modals_1.InspectModal, { fs: 17, pid: 60, history: [], inspector: { ...source, openFiles }, onClose: () => { } }));
    view.press("l");
    await view.until(/3 u reg 4K \/tmp\/data\.db/);
    strict_1.default.match(view.text(), /2 hidden by permissions/);
    view.press("r");
    await view.until(/data\.db/);
    strict_1.default.equal(reads, 2);
    view.click("environment");
    await view.until(/HOME/);
    view.press("tab");
    await view.until(/data\.db/);
});
(0, node_test_1.default)("inspect explains failures, even from an inspector that throws", async (t) => {
    const view = mount(t, (0, jsx_runtime_1.jsx)(modals_1.InspectModal, { fs: 17, pid: 60, initialView: "env", inspector: inspector({
            environment: async () => ({ ok: false, reason: "permission", message: "not permitted here" }),
            openFiles: async () => {
                throw new Error("boom");
            },
            sample: async () => ({ ok: false, reason: "exited", message: "gone" }),
        }), onClose: () => { } }));
    await view.until(/not permitted here/);
    await view.until(/exited/);
    view.press("l");
    await view.until(/boom/);
});
(0, node_test_1.default)("inspect ignores answers for a PID it no longer shows", async (t) => {
    let release = () => { };
    const slow = new Promise((resolve) => (release = resolve));
    const source = inspector({
        environment: async (pid) => {
            if (pid === 60)
                await slow;
            return { ok: true, data: [{ name: "PID", value: String(pid) }] };
        },
    });
    const modal = (pid) => (0, jsx_runtime_1.jsx)(modals_1.InspectModal, { fs: 17, pid: pid, initialView: "env", history: [], inspector: source, onClose: () => { } });
    const view = mount(t, modal(60));
    view.render(modal(61));
    await view.until(/PID=61/);
    release();
    await new Promise((resolve) => setTimeout(resolve, 20));
    strict_1.default.match(view.text(), /PID=61/);
});
(0, node_test_1.default)("history columns are right aligned and never hide a small value", () => {
    strict_1.default.deepEqual((0, InspectModal_1.historyColumns)([0, 0.1, 50, 100, 400], 7, 4, 100), [0, 0, 0, 1, 2, 4, 4]);
    strict_1.default.deepEqual((0, InspectModal_1.historyColumns)([1, 2, 3], 2, 3, 3), [2, 3]);
    strict_1.default.deepEqual([null, 12, 4096, 5 << 20].map(InspectModal_1.fmtBytes), ["", "12B", "4K", "5120K"]);
});
function setup(t, options = {}) {
    const previews = [];
    const writes = [];
    const close = counter();
    const view = mount(t, (0, jsx_runtime_1.jsx)(modals_1.SetupModal, { fs: 17, config: (0, config_1.defaultConfig)(), path: "/tmp/chtop.json", initialSection: options.section, onClose: close, onChange: (config) => previews.push(config), save: (config, path) => {
            if (options.fail)
                return { ok: false, path, code: "EACCES", message: "permission denied" };
            writes.push([config, path]);
            return { ok: true, path };
        } }));
    return { view, previews, writes, close };
}
(0, node_test_1.default)("setup toggles and reorders columns, then saves", (t) => {
    const { view, previews, writes, close } = setup(t);
    view.press("space", "]", keyEvent("down", { mods: { ...NO_MODS, shift: true } }));
    strict_1.default.match(view.text(), /unsaved/);
    view.press("s");
    strict_1.default.equal(writes[0][1], "/tmp/chtop.json");
    strict_1.default.deepEqual(writes[0][0].columns.slice(0, 3), [{ id: "ppid", visible: false }, { id: "user", visible: true }, { id: "pid", visible: false }]);
    strict_1.default.equal(previews.length, 3);
    strict_1.default.match(view.text(), /saved to \/tmp\/chtop\.json/);
    view.press("escape");
    strict_1.default.equal(close.calls, 1);
});
(0, node_test_1.default)("setup asks before dropping edits, and discard restores the preview", (t) => {
    const { view, previews, writes, close } = setup(t);
    view.press("space", "escape");
    strict_1.default.equal(close.calls, 0);
    strict_1.default.match(view.text(), /save your changes\?/);
    view.press("escape");
    strict_1.default.match(view.text(), /unsaved/);
    view.press("q", "d");
    strict_1.default.equal(close.calls, 1);
    strict_1.default.deepEqual(previews[previews.length - 1], (0, config_1.defaultConfig)());
    strict_1.default.equal(writes.length, 0);
});
(0, node_test_1.default)("a failed save keeps setup open and says why", (t) => {
    const { view, close } = setup(t, { fail: true });
    view.press("space", "escape", "s");
    strict_1.default.equal(close.calls, 0);
    strict_1.default.match(view.text(), /not saved: permission denied/);
    strict_1.default.match(view.text(), /unsaved/);
});
(0, node_test_1.default)("setup resets to defaults without writing until saved", (t) => {
    const { view, previews, writes } = setup(t, { section: "display" });
    view.press("space", "down", "enter", "R");
    strict_1.default.deepEqual(previews[previews.length - 1], (0, config_1.defaultConfig)());
    strict_1.default.equal(writes.length, 0);
    strict_1.default.match(view.text(), /defaults restored/);
});
(0, node_test_1.default)("setup keeps one column visible", (t) => {
    const { view, previews } = setup(t);
    for (let i = 0; i < (0, config_1.defaultConfig)().columns.length; i++) {
        if ((0, config_1.defaultConfig)().columns[i].visible)
            view.press("space");
        view.press("down");
    }
    strict_1.default.deepEqual((0, config_1.visibleColumns)(previews[previews.length - 1]), ["command"]);
    strict_1.default.match(view.text(), /at least one column/);
});
(0, node_test_1.default)("setup edits meters from the keyboard", (t) => {
    const { view, previews } = setup(t, { section: "meters" });
    view.press("space", "right", "]", "m");
    const { meters } = previews[previews.length - 1];
    strict_1.default.deepEqual(meters.left.map((meter) => meter.type), ["memory", "swap"]);
    strict_1.default.deepEqual(meters.right[3], { type: "cpu", style: "bar" });
    view.press("d", "a");
    strict_1.default.equal(previews[previews.length - 1].meters.right.length, 4);
});
(0, node_test_1.default)("meter edits keep the cursor on the meter and respect the edges", () => {
    const config = (0, config_1.defaultConfig)();
    const at = (cursor, next) => (0, SetupModal_1.meterRows)(next)[cursor];
    const moved = (0, SetupModal_1.editMeters)(config, 0, "side");
    strict_1.default.deepEqual(at(moved.cursor, moved.config), { side: "right", index: 3, meter: { type: "cpus", style: "dots" } });
    const back = (0, SetupModal_1.editMeters)(moved.config, moved.cursor, "side");
    strict_1.default.deepEqual(at(back.cursor, back.config), { side: "left", index: 2, meter: { type: "cpus", style: "dots" } });
    strict_1.default.equal((0, SetupModal_1.editMeters)(config, 0, "up").config, config);
    strict_1.default.equal((0, SetupModal_1.editMeters)(config, 3, "remove").config, config);
    let full = { config, cursor: 0 };
    for (let i = 0; i < 20; i++)
        full = (0, SetupModal_1.editMeters)(full.config, 0, "add");
    strict_1.default.equal(full.config.meters.left.length, 12);
});
(0, node_test_1.default)("display settings cycle both ways and refresh steps reverse cleanly", () => {
    const config = (0, config_1.defaultConfig)();
    for (const row of (0, SetupModal_1.displayRows)(config)) {
        const forward = row.change(config, 1);
        strict_1.default.notDeepEqual(forward, config, row.id);
        strict_1.default.deepEqual(row.change(forward, -1), config, row.id);
    }
    for (const ms of [200, 900, 1000, 9500, 10_000, 15_000])
        strict_1.default.equal((0, SetupModal_1.stepRefresh)((0, SetupModal_1.stepRefresh)(ms, 1), -1), ms);
    strict_1.default.equal((0, SetupModal_1.stepRefresh)(200, -1), 200);
});
