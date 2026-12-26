// These sit in src/ui because the test script only looks one folder deep in dist.
import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { createRoot, type EngineKeyEvent, type NativeEngine } from "@zenbu-labs/pixel/core";
import type { ReactElement } from "react";
import { defaultConfig, visibleColumns, type ChtopConfig } from "../core/config";
import type { Inspector } from "../core/inspect";
import type { BatchResult, ReniceSuccess, SignalName } from "../core/signals";
import { dispatchModalKey, HELP_SECTIONS, HelpModal, InspectModal, isModalOpen, ReniceModal, SetupModal, SignalModal } from "./htop/modals";
import { displayRows, editMeters, meterRows, stepRefresh } from "./htop/modals/SetupModal";
import { fmtBytes, historyColumns } from "./htop/modals/InspectModal";
import { keyOf, moveCursor, printable, windowStart, wrapText } from "./htop/modals/shared";

const NO_MODS = { shift: false, alt: false, ctrl: false, super: false };
const keyEvent = (key: string, patch: Partial<EngineKeyEvent> = {}): EngineKeyEvent => ({ key, kind: "press", text: [...key].length === 1 ? key : undefined, mods: NO_MODS, ...patch });

interface Node {
  props: { text?: string; clickable?: boolean };
  children: number[];
}

/** Renders through pixel's real reconciler into an engine that only keeps the tree. */
function mount(t: TestContext, element: ReactElement) {
  const nodes = new Map<number, Node>([[0, { props: {}, children: [] }]]);
  let emit = (_event: object) => {};
  const detach = (id: number) => {
    for (const node of nodes.values()) node.children = node.children.filter((child) => child !== id);
  };
  const engine = {
    info: () => JSON.stringify({ width: 1000, height: 700, cellWidth: 10, cellHeight: 20, basePx: 20, device: {}, kittyKeyboard: true, hosted: false, colors: { foreground: null, background: null, palette: [] } }),
    applyOps(json: string) {
      const { view, ops } = JSON.parse(json);
      if (view !== 0) return;
      for (const op of ops) {
        if (op.op === "create") nodes.set(op.id, { props: op.props, children: [] });
        else if (op.op === "update") nodes.get(op.id)!.props = op.props;
        else if (op.op === "remove") detach(op.id);
        else if (op.op === "forget") nodes.delete(op.id);
        else if (op.op === "clear") nodes.get(op.id)!.children = [];
        else if (op.op === "insertBefore") {
          detach(op.child);
          const siblings = nodes.get(op.parent)!.children;
          siblings.splice(op.before === null ? siblings.length : siblings.indexOf(op.before), 0, op.child);
        }
      }
    },
    setKeyEventTypes() {},
    start(callback: (error: unknown, event: string) => void) {
      emit = (event) => callback(null, JSON.stringify(event));
    },
    stop() {},
    surfaceStats: () => "{}",
  } as unknown as NativeEngine;
  const root = createRoot({ engine, onKey: (event) => void dispatchModalKey(event) });
  const read = (id: number): string => {
    const node = nodes.get(id)!;
    return (node.props.text ?? "") + node.children.map(read).join(" ");
  };
  const text = () => read(0).replace(/ +/g, " ");
  const until = async (pattern: RegExp) => {
    for (let i = 0; i < 100 && !pattern.test(text()); i++) await new Promise((resolve) => setTimeout(resolve, 5));
    assert.match(text(), pattern);
  };
  t.after(() => {
    root.render(null);
    root.stop();
  });
  root.flushSync(() => root.render(element));
  return {
    text,
    until,
    render: (next: ReactElement) => root.flushSync(() => root.render(next)),
    press: (...keys: (string | EngineKeyEvent)[]) => {
      for (const key of keys) emit({ type: "key", ...(typeof key === "string" ? keyEvent(key) : key) });
    },
    /** Clicks the innermost clickable node whose own text contains the label. */
    click: (label: string) => {
      const hit = [...nodes].filter(([id, node]) => id !== 0 && node.props.clickable && read(id).includes(label)).sort((a, b) => read(a[0]).length - read(b[0]).length)[0];
      assert.ok(hit, `nothing clickable says ${label}`);
      emit({ type: "click", node: hit[0], x: 0, y: 0 });
    },
  };
}

const counter = () => {
  const fn = () => void fn.calls++;
  fn.calls = 0;
  return fn;
};

test("shared helpers read keys, move cursors and keep text on one row", () => {
  assert.equal(keyOf(keyEvent("/", { text: "?", mods: { ...NO_MODS, shift: true } })), "?");
  assert.equal(keyOf(keyEvent("g", { text: undefined, mods: { ...NO_MODS, shift: true } })), "G");
  assert.equal(keyOf(keyEvent(" ")), "space");
  assert.equal(moveCursor("up", 0, 5, 3), 0);
  assert.equal(moveCursor("pagedown", 1, 5, 3), 4);
  assert.equal(moveCursor("down", 0, 0, 3), 0);
  assert.equal(moveCursor("x", 0, 5, 3), null);
  assert.deepEqual([0, 5, 9].map((cursor) => windowStart(cursor, 10, 4)), [0, 3, 6]);
  assert.equal(windowStart(1, 2, 10), 0);
  assert.equal(printable("a\nb\x1b[31m"), "a↵b·[31m");
  assert.deepEqual(wrapText("abcde", 2), ["ab", "cd", "e"]);
  assert.deepEqual(wrapText("", 2), [""]);
});

test("open modals take every key except ctrl-c, and release them on close", (t) => {
  assert.equal(dispatchModalKey(keyEvent("q")), false);
  const view = mount(t, <HelpModal fs={17} onClose={() => {}} />);
  assert.equal(isModalOpen(), true);
  assert.equal(dispatchModalKey(keyEvent("z")), true);
  assert.equal(dispatchModalKey(keyEvent("c", { mods: { ...NO_MODS, ctrl: true } })), false);
  view.render(<></>);
  assert.equal(isModalOpen(), false);
});

test("help lists every binding and scrolls to the last one", (t) => {
  const view = mount(t, <HelpModal fs={17} onClose={() => {}} />);
  assert.match(view.text(), /select a process/);
  const seen = new Set<string>();
  for (let i = 0; i < 80; i++) {
    const text = view.text();
    for (const section of HELP_SECTIONS) for (const entry of section.entries) if (text.includes(entry.action)) seen.add(entry.action);
    view.press("down");
  }
  assert.equal(seen.size, HELP_SECTIONS.flatMap((section) => section.entries).length);
  assert.match(view.text(), /f10 q quit/);
});

test("help closes on each dismissal key", (t) => {
  for (const key of ["escape", "q", "?", "f1", "h"]) {
    const close = counter();
    const view = mount(t, <HelpModal fs={17} onClose={close} />);
    view.press(keyEvent(key, { kind: "release" }));
    assert.equal(close.calls, 0);
    view.press(key);
    assert.equal(close.calls, 1, key);
    view.render(<></>);
  }
});

const targets = [
  { pid: 41, name: "alpha" },
  { pid: 42, name: "beta" },
];

function sender() {
  const sent: [number[], SignalName][] = [];
  const send = (pids: number[], signal: SignalName): BatchResult => {
    sent.push([pids, signal]);
    const succeeded = pids.filter((pid) => pid !== 42).map((pid) => ({ pid, ok: true as const }));
    const failed = pids.filter((pid) => pid === 42).map((pid) => ({ pid, ok: false as const, code: "EPERM", message: "not permitted" }));
    return { results: [...succeeded, ...failed], succeeded, failed };
  };
  return { sent, send };
}

test("a destructive batch is sent only on an explicit y, then reports each PID", (t) => {
  const { sent, send } = sender();
  const close = counter();
  const view = mount(t, <SignalModal fs={17} targets={targets} send={send} onClose={close} />);
  view.press("down", "enter");
  assert.match(view.text(), /send SIGKILL to 2 processes\?/);
  assert.match(view.text(), /unsaved work will be lost/);
  view.press("enter", keyEvent("y", { kind: "repeat" }));
  assert.deepEqual(sent, []);
  view.press("n");
  assert.match(view.text(), /SIGTERM/);
  view.press("enter", "y");
  assert.deepEqual(sent, [[[41, 42], "SIGKILL"]]);
  assert.match(view.text(), /1 failed/);
  assert.match(view.text(), /42 beta EPERM not permitted.*41 alpha sent/);
  view.press("y", "escape");
  assert.equal(sent.length, 1);
  assert.equal(close.calls, 1);
});

test("a harmless signal to one process can be confirmed with enter, but not by holding it", (t) => {
  const { sent, send } = sender();
  const view = mount(t, <SignalModal fs={17} targets={[targets[0]]} initialSignal="SIGCONT" send={send} onClose={() => {}} />);
  view.press("enter", keyEvent("enter", { kind: "repeat" }));
  assert.deepEqual(sent, []);
  view.press("enter");
  assert.deepEqual(sent, [[[41], "SIGCONT"]]);
});

test("signals can be picked by number and by click, and need a target", async (t) => {
  const { sent, send } = sender();
  const view = mount(t, <SignalModal fs={17} targets={[targets[0]]} send={send} onClose={() => {}} />);
  view.press("1", "5", "enter");
  assert.match(view.text(), /send SIGTERM/);
  view.press("escape");
  view.click("SIGINT");
  await view.until(/send SIGINT/);
  view.click("send");
  assert.deepEqual(sent, [[[41], "SIGINT"]]);
  view.render(<SignalModal key="none" fs={17} targets={[]} send={send} onClose={() => {}} />);
  view.press("enter", "y");
  assert.equal(sent.length, 1);
});

test("killing PID 1 or chtop itself is called out", (t) => {
  const view = mount(t, <SignalModal fs={17} targets={[{ pid: 1, name: "init" }, { pid: process.pid, name: "chtop" }]} send={() => assert.fail("sent")} onClose={() => {}} />);
  view.press("enter");
  assert.match(view.text(), /PID 1 runs the whole system/);
  assert.match(view.text(), /includes chtop itself/);
});

test("renice steps within range, applies to the batch and shows failures", (t) => {
  const applied: [number[], number][] = [];
  const view = mount(
    t,
    <ReniceModal
      fs={17}
      targets={targets}
      onClose={() => {}}
      read={(pids) => {
        const succeeded = pids.map((pid) => ({ pid, ok: true as const, nice: 5 }));
        return { results: succeeded, succeeded, failed: [] };
      }}
      apply={(pids, nice): BatchResult<ReniceSuccess> => {
        applied.push([pids, nice]);
        const succeeded = [{ pid: 41, ok: true as const, previous: 5, nice }];
        const failed = [{ pid: 42, ok: false as const, code: "EACCES", message: "needs root" }];
        return { results: [...succeeded, ...failed], succeeded, failed };
      }}
    />,
  );
  assert.match(view.text(), /nice 5 /);
  view.press(">", ">", ">", ">");
  assert.match(view.text(), /5 → 19/);
  view.press("0", "left", "-", "f8");
  assert.match(view.text(), /5 → -1/);
  view.press("enter", keyEvent("enter", { kind: "repeat" }));
  assert.deepEqual(applied, [[[41, 42], -1]]);
  assert.match(view.text(), /1 failed/);
  assert.match(view.text(), /5 → -1.*EACCES needs root/);
});

test("renice closes on enter once everything succeeded", (t) => {
  const close = counter();
  const result = { results: [{ pid: 41, ok: true as const, previous: 0, nice: 1 }], succeeded: [{ pid: 41, ok: true as const, previous: 0, nice: 1 }], failed: [] };
  const view = mount(t, <ReniceModal fs={17} targets={[targets[0]]} onClose={close} read={() => ({ results: [], succeeded: [], failed: [] })} apply={() => result} />);
  assert.match(view.text(), /nice value unreadable/);
  view.press("right", "enter");
  assert.match(view.text(), /applied/);
  view.press("enter");
  assert.equal(close.calls, 1);
});

const inspector = (patch: Partial<Inspector> = {}): Inspector => {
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

test("inspect shows the overview, its ancestry top down and sampled history", async (t) => {
  const view = mount(t, <InspectModal fs={17} pid={60} inspector={inspector()} onClose={() => {}} />);
  await view.until(/command node server\.js/);
  assert.match(view.text(), /not permitted to read the cwd/);
  view.press("end");
  assert.match(view.text(), /1 launchd.*7 zsh.*60 node server\.js/);
  await view.until(/33\.0%/);
});

test("inspect filters as you type, including keys that are shortcuts elsewhere", async (t) => {
  const close = counter();
  const view = mount(t, <InspectModal fs={17} pid={60} initialView="env" history={[]} inspector={inspector()} onClose={close} />);
  await view.until(/HOME/);
  view.press("/", "q", "e", "e", "backspace");
  assert.match(view.text(), /\/qe/);
  assert.match(view.text(), /no matching variables/);
  view.press("backspace");
  assert.match(view.text(), /QUERY/);
  assert.doesNotMatch(view.text(), /HOME/);
  view.press("enter", "escape");
  assert.match(view.text(), /HOME/);
  assert.equal(close.calls, 0);
  view.press("escape");
  assert.equal(close.calls, 1);
});

test("inspect switches views by key and click, and refreshes", async (t) => {
  let reads = 0;
  const source = inspector();
  const openFiles: Inspector["openFiles"] = (pid) => (reads++, source.openFiles(pid));
  const view = mount(t, <InspectModal fs={17} pid={60} history={[]} inspector={{ ...source, openFiles }} onClose={() => {}} />);
  view.press("l");
  await view.until(/3 u reg 4K \/tmp\/data\.db/);
  assert.match(view.text(), /2 hidden by permissions/);
  view.press("r");
  await view.until(/data\.db/);
  assert.equal(reads, 2);
  view.click("environment");
  await view.until(/HOME/);
  view.press("tab");
  await view.until(/data\.db/);
});

test("inspect explains failures, even from an inspector that throws", async (t) => {
  const view = mount(
    t,
    <InspectModal
      fs={17}
      pid={60}
      initialView="env"
      inspector={inspector({
        environment: async () => ({ ok: false, reason: "permission", message: "not permitted here" }),
        openFiles: async () => {
          throw new Error("boom");
        },
        sample: async () => ({ ok: false, reason: "exited", message: "gone" }),
      })}
      onClose={() => {}}
    />,
  );
  await view.until(/not permitted here/);
  await view.until(/exited/);
  view.press("l");
  await view.until(/boom/);
});

test("inspect ignores answers for a PID it no longer shows", async (t) => {
  let release = () => {};
  const slow = new Promise<void>((resolve) => (release = resolve));
  const source = inspector({
    environment: async (pid) => {
      if (pid === 60) await slow;
      return { ok: true, data: [{ name: "PID", value: String(pid) }] };
    },
  });
  const modal = (pid: number) => <InspectModal fs={17} pid={pid} initialView="env" history={[]} inspector={source} onClose={() => {}} />;
  const view = mount(t, modal(60));
  view.render(modal(61));
  await view.until(/PID=61/);
  release();
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.match(view.text(), /PID=61/);
});

test("history columns are right aligned and never hide a small value", () => {
  assert.deepEqual(historyColumns([0, 0.1, 50, 100, 400], 7, 4, 100), [0, 0, 0, 1, 2, 4, 4]);
  assert.deepEqual(historyColumns([1, 2, 3], 2, 3, 3), [2, 3]);
  assert.deepEqual([null, 12, 4096, 5 << 20].map(fmtBytes), ["", "12B", "4K", "5120K"]);
});

function setup(t: TestContext, options: { fail?: boolean; section?: "columns" | "meters" | "display" } = {}) {
  const previews: ChtopConfig[] = [];
  const writes: [ChtopConfig, string][] = [];
  const close = counter();
  const view = mount(
    t,
    <SetupModal
      fs={17}
      config={defaultConfig()}
      path="/tmp/chtop.json"
      initialSection={options.section}
      onClose={close}
      onChange={(config) => previews.push(config)}
      save={(config, path) => {
        if (options.fail) return { ok: false, path, code: "EACCES", message: "permission denied" };
        writes.push([config, path]);
        return { ok: true, path };
      }}
    />,
  );
  return { view, previews, writes, close };
}

test("setup toggles and reorders columns, then saves", (t) => {
  const { view, previews, writes, close } = setup(t);
  view.press("space", "]", keyEvent("down", { mods: { ...NO_MODS, shift: true } }));
  assert.match(view.text(), /unsaved/);
  view.press("s");
  assert.equal(writes[0][1], "/tmp/chtop.json");
  assert.deepEqual(writes[0][0].columns.slice(0, 3), [{ id: "ppid", visible: false }, { id: "user", visible: true }, { id: "pid", visible: false }]);
  assert.equal(previews.length, 3);
  assert.match(view.text(), /saved to \/tmp\/chtop\.json/);
  view.press("escape");
  assert.equal(close.calls, 1);
});

test("setup asks before dropping edits, and discard restores the preview", (t) => {
  const { view, previews, writes, close } = setup(t);
  view.press("space", "escape");
  assert.equal(close.calls, 0);
  assert.match(view.text(), /save your changes\?/);
  view.press("escape");
  assert.match(view.text(), /unsaved/);
  view.press("q", "d");
  assert.equal(close.calls, 1);
  assert.deepEqual(previews[previews.length - 1], defaultConfig());
  assert.equal(writes.length, 0);
});

test("a failed save keeps setup open and says why", (t) => {
  const { view, close } = setup(t, { fail: true });
  view.press("space", "escape", "s");
  assert.equal(close.calls, 0);
  assert.match(view.text(), /not saved: permission denied/);
  assert.match(view.text(), /unsaved/);
});

test("setup resets to defaults without writing until saved", (t) => {
  const { view, previews, writes } = setup(t, { section: "display" });
  view.press("space", "down", "enter", "R");
  assert.deepEqual(previews[previews.length - 1], defaultConfig());
  assert.equal(writes.length, 0);
  assert.match(view.text(), /defaults restored/);
});

test("setup keeps one column visible", (t) => {
  const { view, previews } = setup(t);
  for (let i = 0; i < defaultConfig().columns.length; i++) {
    if (defaultConfig().columns[i].visible) view.press("space");
    view.press("down");
  }
  assert.deepEqual(visibleColumns(previews[previews.length - 1]), ["command"]);
  assert.match(view.text(), /at least one column/);
});

test("setup edits meters from the keyboard", (t) => {
  const { view, previews } = setup(t, { section: "meters" });
  view.press("space", "right", "]", "m");
  const { meters } = previews[previews.length - 1];
  assert.deepEqual(meters.left.map((meter) => meter.type), ["memory", "swap"]);
  assert.deepEqual(meters.right[3], { type: "cpu", style: "bar" });
  view.press("d", "a");
  assert.equal(previews[previews.length - 1].meters.right.length, 4);
});

test("meter edits keep the cursor on the meter and respect the edges", () => {
  const config = defaultConfig();
  const at = (cursor: number, next: ChtopConfig) => meterRows(next)[cursor];
  const moved = editMeters(config, 0, "side");
  assert.deepEqual(at(moved.cursor, moved.config), { side: "right", index: 3, meter: { type: "cpus", style: "dots" } });
  const back = editMeters(moved.config, moved.cursor, "side");
  assert.deepEqual(at(back.cursor, back.config), { side: "left", index: 2, meter: { type: "cpus", style: "dots" } });
  assert.equal(editMeters(config, 0, "up").config, config);
  assert.equal(editMeters(config, 3, "remove").config, config);
  let full = { config, cursor: 0 };
  for (let i = 0; i < 20; i++) full = editMeters(full.config, 0, "add");
  assert.equal(full.config.meters.left.length, 12);
});

test("display settings cycle both ways and refresh steps reverse cleanly", () => {
  const config = defaultConfig();
  for (const row of displayRows(config)) {
    const forward = row.change(config, 1);
    assert.notDeepEqual(forward, config, row.id);
    assert.deepEqual(row.change(forward, -1), config, row.id);
  }
  for (const ms of [200, 900, 1000, 9500, 10_000, 15_000]) assert.equal(stepRefresh(stepRefresh(ms, 1), -1), ms);
  assert.equal(stepRefresh(200, -1), 200);
});
