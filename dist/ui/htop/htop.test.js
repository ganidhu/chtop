"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const strict_1 = __importDefault(require("node:assert/strict"));
const node_test_1 = __importDefault(require("node:test"));
const demo_1 = require("../../core/demo");
const htop_1 = require("../../core/htop");
const keys_1 = require("./keys");
const layout_1 = require("./layout");
const line_1 = require("./line");
const store_1 = require("./store");
class FakeSource {
    rows = (0, demo_1.demoHtop)(demo_1.DEMO_EPOCH).rows;
    async sample() {
        const { system } = (0, demo_1.demoHtop)(demo_1.DEMO_EPOCH);
        return { at: demo_1.DEMO_EPOCH, rows: this.rows, system: { ...system, tasks: (0, htop_1.countTasks)(this.rows) } };
    }
}
const OPTIONS = { mode: "tui", demo: false, interval: 1, sort: "cpu", tree: false, top: 24 };
async function setup({ options = {}, hooks = {}, kill } = {}) {
    const source = new FakeSource();
    const sent = [];
    const store = new store_1.HtopStore({ ...OPTIONS, ...options }, { source, kill: kill ?? ((pid, signal) => void sent.push(`${signal} ${pid}`)) });
    await store.refresh();
    store.setPage(10);
    let quits = 0;
    const press = (...keys) => {
        for (const key of keys) {
            const ctrl = key.startsWith("ctrl-");
            const name = ctrl ? key.slice(5) : key;
            const event = {
                key: name,
                kind: "press",
                text: name.length === 1 && !ctrl ? name : undefined,
                mods: { shift: false, alt: false, ctrl, super: false },
            };
            (0, keys_1.handleKey)(event, { store, hooks, quit: () => void quits++ });
        }
    };
    const settled = () => new Promise((resolve) => setTimeout(resolve, 5));
    return { source, store, sent, press, settled, quits: () => quits };
}
const pids = (store) => store.view().rows.map(({ row }) => row.pid);
(0, node_test_1.default)("sort keys choose a column, and I turns it around", async () => {
    const { store, press } = await setup();
    const byCpu = pids(store);
    press("I");
    strict_1.default.equal(store.current()?.pid, store.view().rows[0].row.pid);
    strict_1.default.notDeepEqual(pids(store), byCpu);
    press("M");
    strict_1.default.equal(store.get().sort, "mem");
    strict_1.default.equal(store.get().invert, false);
    press("T");
    strict_1.default.equal(store.get().sort, "time");
    press("N");
    strict_1.default.equal(store.current()?.pid, 1);
    press("P");
    strict_1.default.deepEqual(pids(store), byCpu);
});
(0, node_test_1.default)("s steps through the shown columns and closes on another key", async () => {
    const { store, press } = await setup();
    press("s");
    strict_1.default.equal(store.get().sort, "mem");
    press("s", "left", "left");
    strict_1.default.equal(store.get().sort, "cpu");
    press("t");
    strict_1.default.equal(store.get().prompt, null);
    strict_1.default.equal(store.get().tree, true);
});
(0, node_test_1.default)("the cursor scrolls the page and follows its process", async () => {
    const { source, store, press } = await setup();
    press("down", "down");
    const pid = store.current().pid;
    source.rows = source.rows.map((row) => (row.pid === pid ? { ...row, cpu: 0 } : row));
    await store.refresh();
    strict_1.default.equal(store.current()?.pid, pid);
    const { cursor, top, page } = store.get();
    strict_1.default.ok(cursor > 2 && cursor >= top && cursor < top + page);
    press("end");
    strict_1.default.equal(store.get().top, store.view().rows.length - 10);
    press("home");
    strict_1.default.equal(store.get().top, 0);
});
(0, node_test_1.default)("the first row stays on top until the cursor moves", async () => {
    const { source, store } = await setup();
    source.rows = source.rows.map((row) => (row.pid === 1 ? { ...row, cpu: 900 } : row));
    await store.refresh();
    strict_1.default.equal(store.current()?.pid, 1);
});
(0, node_test_1.default)("the cursor keeps its line when its process exits", async () => {
    const { source, store, press } = await setup();
    press("down", "down");
    const pid = store.current().pid;
    source.rows = source.rows.filter((row) => row.pid !== pid);
    await store.refresh();
    strict_1.default.equal(store.get().cursor, 2);
    strict_1.default.notEqual(store.current()?.pid, pid);
});
(0, node_test_1.default)("search jumps as it is typed, n continues, escape forgets it", async () => {
    const { store, press } = await setup();
    press("/", ..."rustc");
    const first = store.current();
    strict_1.default.match(first.cmd, /^rustc/);
    press("enter", "n");
    strict_1.default.match(store.current().cmd, /^rustc/);
    strict_1.default.notEqual(store.current().pid, first.pid);
    strict_1.default.equal(store.view().rows.length, 47);
    press("/", "x", "escape");
    strict_1.default.equal(store.get().search, "rustc");
});
(0, node_test_1.default)("letters typed into a prompt are not commands", async () => {
    const { store, press, quits } = await setup();
    press("\\", ..."qk t");
    strict_1.default.equal(quits(), 0);
    strict_1.default.equal(store.get().filter, "qk t");
    press("backspace", "backspace", "backspace", "backspace", ..."chrome", "enter");
    strict_1.default.equal(store.view().matched, 6);
    press("escape");
    strict_1.default.equal(store.view().matched, 47);
    press("escape");
    strict_1.default.equal(quits(), 1);
});
(0, node_test_1.default)("u picks a user, starting from everyone", async () => {
    const { store, press } = await setup();
    press("u");
    const { prompt } = store.get();
    strict_1.default.ok(prompt?.kind === "choose" && prompt.choices[0] === store_1.EVERYONE);
    press("u", "u");
    strict_1.default.equal(store.get().user, "root");
    strict_1.default.ok(store.view().rows.every(({ row }) => row.user === "root"));
    press("left", "left", "enter");
    strict_1.default.equal(store.get().user, undefined);
});
(0, node_test_1.default)("tree branches fold from the parent or from inside, and all at once", async () => {
    const { store, press } = await setup({ options: { tree: true, app: "chrome" } });
    strict_1.default.equal(store.view().rows.length, 6);
    press("down", "-");
    strict_1.default.equal(store.view().rows.length, 1);
    strict_1.default.equal(store.view().rows[0].hidden, 5);
    press("+");
    strict_1.default.equal(store.view().rows.length, 6);
    press("enter");
    strict_1.default.equal(store.view().rows.length, 1);
    press("*");
    strict_1.default.equal(store.view().rows.length, 6);
});
(0, node_test_1.default)("killing asks first, and enter is not a yes", async () => {
    const { store, sent, press, settled } = await setup();
    press("k", "enter");
    strict_1.default.equal(store.get().prompt?.kind, "kill");
    press("n");
    strict_1.default.equal(store.get().prompt, null);
    const { pid } = store.current();
    press("f9", "y");
    await settled();
    press("k", "K");
    await settled();
    strict_1.default.deepEqual(sent, [`SIGTERM ${pid}`, `SIGKILL ${pid}`]);
});
(0, node_test_1.default)("a confirmed kill never lands on a different process", async () => {
    const { source, store, sent, press, settled } = await setup();
    const { pid } = store.current();
    press("k");
    source.rows = source.rows.map((row) => (row.pid === pid ? { ...row, startedAt: row.startedAt + 60000 } : row));
    press("y");
    await settled();
    source.rows = source.rows.filter((row) => row.pid !== pid);
    strict_1.default.deepEqual(sent, []);
    strict_1.default.match(store.get().notice?.text ?? "", /already exited/);
});
(0, node_test_1.default)("killing refuses pid 1, explains missing permission, and is off in the demo", async () => {
    const denied = await setup({
        kill: () => {
            throw Object.assign(new Error("denied"), { code: "EPERM" });
        },
    });
    denied.press("N", "k");
    strict_1.default.equal(denied.store.get().prompt, null);
    denied.press("P", "k", "y");
    await denied.settled();
    strict_1.default.match(denied.store.get().notice?.text ?? "", /no permission/);
    const demo = await setup({ options: { demo: true } });
    demo.press("k", "y");
    await demo.settled();
    strict_1.default.deepEqual(demo.sent, []);
});
(0, node_test_1.default)("slots replace the built-in actions and get a fixed target", async () => {
    const Slot = () => null;
    const { store, press, quits } = await setup({ hooks: { slots: { signal: Slot, inspect: Slot } } });
    const pid = store.current().pid;
    press("k");
    strict_1.default.equal(store.get().overlay?.kind, "signal");
    strict_1.default.equal(store.get().prompt, null);
    press("down");
    strict_1.default.equal(store.get().overlay?.targets[0].pid, pid);
    press("q");
    strict_1.default.equal(store.get().overlay, null);
    strict_1.default.equal(quits(), 0);
    press("enter");
    strict_1.default.equal(store.get().overlay?.kind, "inspect");
    press("escape", "f7");
    strict_1.default.equal(store.get().overlay, null);
    strict_1.default.match(store.get().notice?.text ?? "", /renice/);
});
(0, node_test_1.default)("an onKey hook sees keys first, but ctrl-c always quits", async () => {
    const seen = [];
    const { store, press, quits } = await setup({ hooks: { onKey: (event) => seen.push(event.key) > 0 } });
    press("t", "q", "ctrl-c");
    strict_1.default.deepEqual(seen, ["t", "q"]);
    strict_1.default.equal(store.get().tree, false);
    strict_1.default.equal(quits(), 1);
});
(0, node_test_1.default)("settings apply at once", async () => {
    const { source, store } = await setup();
    source.rows = [...source.rows, { ...source.rows[0], pid: 2, kernel: true }];
    await store.refresh();
    strict_1.default.equal(store.view().matched, 47);
    store.configure({ hideKernelThreads: false, columns: ["pid", "command"] });
    strict_1.default.equal(store.view().matched, 48);
    strict_1.default.deepEqual(store.get().config.columns, ["pid", "command"]);
});
(0, node_test_1.default)("pausing stops the loop but not a manual refresh", async () => {
    const { source, store, press, settled } = await setup();
    press("space");
    source.rows = source.rows.slice(0, 5);
    press("r");
    await settled();
    strict_1.default.equal(store.get().paused, true);
    strict_1.default.equal(store.view().matched, 5);
});
(0, node_test_1.default)("core meters use few rows, then more columns, then only the average", () => {
    strict_1.default.equal((0, layout_1.coreLayout)(1, 120, 8)?.columns, 1);
    strict_1.default.deepEqual((0, layout_1.coreLayout)(8, 120, 8), { columns: 2, rows: 4, width: 58, compact: false });
    for (const cores of [2, 6, 10, 16, 24, 32, 64]) {
        const layout = (0, layout_1.coreLayout)(cores, 160, 8);
        strict_1.default.ok(layout.rows <= 8 && layout.columns * (layout.width + 3) - 3 <= 160, String(cores));
        const shown = Array.from({ length: layout.columns }, (_, c) => Array.from({ length: layout.rows }, (_, r) => (0, layout_1.coreAt)(layout, c, r))).flat();
        strict_1.default.equal(shown.filter((i) => i < cores).length, cores);
    }
    strict_1.default.equal((0, layout_1.coreLayout)(256, 80, 6), null);
});
(0, node_test_1.default)("long choice lists show a window around the current one", () => {
    const choices = Array.from({ length: 30 }, (_, i) => `user${String(i).padStart(2, "0")}`);
    for (const index of [0, 15, 29]) {
        const { start, end } = (0, layout_1.visibleChoices)(choices, index, 40);
        strict_1.default.ok(start <= index && index < end);
        strict_1.default.equal(end - start, 5);
    }
});
(0, node_test_1.default)("line spans are counted in bytes, which is what the renderer expects", () => {
    const line = new line_1.Line().add("├─ ", "#fff").add("ok", "#000", true);
    strict_1.default.equal(line.length, 5);
    strict_1.default.deepEqual(line.spans.map(({ start, end }) => [start, end]), [[0, 7], [7, 9]]);
});
