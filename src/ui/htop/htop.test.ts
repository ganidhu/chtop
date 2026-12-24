import assert from "node:assert/strict";
import test from "node:test";
import type { EngineKeyEvent } from "@zenbu-labs/pixel";
import type { HtopOptions } from "../../cli";
import { DEMO_EPOCH, demoHtop } from "../../core/demo";
import { countTasks, type HtopSnapshot, type HtopSource } from "../../core/htop";
import type { ProcessRow } from "../../core/processes";
import type { HtopHooks } from "./hooks";
import { handleKey } from "./keys";
import { coreAt, coreLayout, visibleChoices } from "./layout";
import { Line } from "./line";
import { EVERYONE, HtopStore, type KillFn } from "./store";

class FakeSource implements HtopSource {
  rows: ProcessRow[] = demoHtop(DEMO_EPOCH).rows;

  async sample(): Promise<HtopSnapshot> {
    const { system } = demoHtop(DEMO_EPOCH);
    return { at: DEMO_EPOCH, rows: this.rows, system: { ...system, tasks: countTasks(this.rows) } };
  }
}

const OPTIONS: HtopOptions = { mode: "tui", demo: false, interval: 1, sort: "cpu", tree: false, top: 24 };

async function setup({ options = {}, hooks = {}, kill }: { options?: Partial<HtopOptions>; hooks?: HtopHooks; kill?: KillFn } = {}) {
  const source = new FakeSource();
  const sent: string[] = [];
  const store = new HtopStore({ ...OPTIONS, ...options }, { source, kill: kill ?? ((pid, signal) => void sent.push(`${signal} ${pid}`)) });
  await store.refresh();
  store.setPage(10);
  let quits = 0;
  const press = (...keys: string[]) => {
    for (const key of keys) {
      const ctrl = key.startsWith("ctrl-");
      const name = ctrl ? key.slice(5) : key;
      const event: EngineKeyEvent = {
        key: name,
        kind: "press",
        text: name.length === 1 && !ctrl ? name : undefined,
        mods: { shift: false, alt: false, ctrl, super: false },
      };
      handleKey(event, { store, hooks, quit: () => void quits++ });
    }
  };
  const settled = () => new Promise((resolve) => setTimeout(resolve, 5));
  return { source, store, sent, press, settled, quits: () => quits };
}

const pids = (store: HtopStore) => store.view().rows.map(({ row }) => row.pid);

test("sort keys choose a column, and I turns it around", async () => {
  const { store, press } = await setup();
  const byCpu = pids(store);
  press("I");
  assert.equal(store.current()?.pid, store.view().rows[0].row.pid);
  assert.notDeepEqual(pids(store), byCpu);
  press("M");
  assert.equal(store.get().sort, "mem");
  assert.equal(store.get().invert, false);
  press("T");
  assert.equal(store.get().sort, "time");
  press("N");
  assert.equal(store.current()?.pid, 1);
  press("P");
  assert.deepEqual(pids(store), byCpu);
});

test("s steps through the shown columns and closes on another key", async () => {
  const { store, press } = await setup();
  press("s");
  assert.equal(store.get().sort, "mem");
  press("s", "left", "left");
  assert.equal(store.get().sort, "cpu");
  press("t");
  assert.equal(store.get().prompt, null);
  assert.equal(store.get().tree, true);
});

test("the cursor scrolls the page and follows its process", async () => {
  const { source, store, press } = await setup();
  press("down", "down");
  const pid = store.current()!.pid;
  source.rows = source.rows.map((row) => (row.pid === pid ? { ...row, cpu: 0 } : row));
  await store.refresh();
  assert.equal(store.current()?.pid, pid);
  const { cursor, top, page } = store.get();
  assert.ok(cursor > 2 && cursor >= top && cursor < top + page);
  press("end");
  assert.equal(store.get().top, store.view().rows.length - 10);
  press("home");
  assert.equal(store.get().top, 0);
});

test("the first row stays on top until the cursor moves", async () => {
  const { source, store } = await setup();
  source.rows = source.rows.map((row) => (row.pid === 1 ? { ...row, cpu: 900 } : row));
  await store.refresh();
  assert.equal(store.current()?.pid, 1);
});

test("the cursor keeps its line when its process exits", async () => {
  const { source, store, press } = await setup();
  press("down", "down");
  const pid = store.current()!.pid;
  source.rows = source.rows.filter((row) => row.pid !== pid);
  await store.refresh();
  assert.equal(store.get().cursor, 2);
  assert.notEqual(store.current()?.pid, pid);
});

test("search jumps as it is typed, n continues, escape forgets it", async () => {
  const { store, press } = await setup();
  press("/", ..."rustc");
  const first = store.current()!;
  assert.match(first.cmd, /^rustc/);
  press("enter", "n");
  assert.match(store.current()!.cmd, /^rustc/);
  assert.notEqual(store.current()!.pid, first.pid);
  assert.equal(store.view().rows.length, 47);
  press("/", "x", "escape");
  assert.equal(store.get().search, "rustc");
});

test("letters typed into a prompt are not commands", async () => {
  const { store, press, quits } = await setup();
  press("\\", ..."qk t");
  assert.equal(quits(), 0);
  assert.equal(store.get().filter, "qk t");
  press("backspace", "backspace", "backspace", "backspace", ..."chrome", "enter");
  assert.equal(store.view().matched, 6);
  press("escape");
  assert.equal(store.view().matched, 47);
  press("escape");
  assert.equal(quits(), 1);
});

test("u picks a user, starting from everyone", async () => {
  const { store, press } = await setup();
  press("u");
  const { prompt } = store.get();
  assert.ok(prompt?.kind === "choose" && prompt.choices[0] === EVERYONE);
  press("u", "u");
  assert.equal(store.get().user, "root");
  assert.ok(store.view().rows.every(({ row }) => row.user === "root"));
  press("left", "left", "enter");
  assert.equal(store.get().user, undefined);
});

test("tree branches fold from the parent or from inside, and all at once", async () => {
  const { store, press } = await setup({ options: { tree: true, app: "chrome" } });
  assert.equal(store.view().rows.length, 6);
  press("down", "-");
  assert.equal(store.view().rows.length, 1);
  assert.equal(store.view().rows[0].hidden, 5);
  press("+");
  assert.equal(store.view().rows.length, 6);
  press("enter");
  assert.equal(store.view().rows.length, 1);
  press("*");
  assert.equal(store.view().rows.length, 6);
});

test("killing asks first, and enter is not a yes", async () => {
  const { store, sent, press, settled } = await setup();
  press("k", "enter");
  assert.equal(store.get().prompt?.kind, "kill");
  press("n");
  assert.equal(store.get().prompt, null);
  const { pid } = store.current()!;
  press("f9", "y");
  await settled();
  press("k", "K");
  await settled();
  assert.deepEqual(sent, [`SIGTERM ${pid}`, `SIGKILL ${pid}`]);
});

test("a confirmed kill never lands on a different process", async () => {
  const { source, store, sent, press, settled } = await setup();
  const { pid } = store.current()!;
  press("k");
  source.rows = source.rows.map((row) => (row.pid === pid ? { ...row, startedAt: row.startedAt + 60000 } : row));
  press("y");
  await settled();
  source.rows = source.rows.filter((row) => row.pid !== pid);
  assert.deepEqual(sent, []);
  assert.match(store.get().notice?.text ?? "", /already exited/);
});

test("killing refuses pid 1, explains missing permission, and is off in the demo", async () => {
  const denied = await setup({
    kill: () => {
      throw Object.assign(new Error("denied"), { code: "EPERM" });
    },
  });
  denied.press("N", "k");
  assert.equal(denied.store.get().prompt, null);
  denied.press("P", "k", "y");
  await denied.settled();
  assert.match(denied.store.get().notice?.text ?? "", /no permission/);
  const demo = await setup({ options: { demo: true } });
  demo.press("k", "y");
  await demo.settled();
  assert.deepEqual(demo.sent, []);
});

test("slots replace the built-in actions and get a fixed target", async () => {
  const Slot = () => null;
  const { store, press, quits } = await setup({ hooks: { slots: { signal: Slot, inspect: Slot } } });
  const pid = store.current()!.pid;
  press("k");
  assert.equal(store.get().overlay?.kind, "signal");
  assert.equal(store.get().prompt, null);
  press("down");
  assert.equal(store.get().overlay?.targets[0].pid, pid);
  press("q");
  assert.equal(store.get().overlay, null);
  assert.equal(quits(), 0);
  press("enter");
  assert.equal(store.get().overlay?.kind, "inspect");
  press("escape", "f7");
  assert.equal(store.get().overlay, null);
  assert.match(store.get().notice?.text ?? "", /renice/);
});

test("an onKey hook sees keys first, but ctrl-c always quits", async () => {
  const seen: string[] = [];
  const { store, press, quits } = await setup({ hooks: { onKey: (event) => seen.push(event.key) > 0 } });
  press("t", "q", "ctrl-c");
  assert.deepEqual(seen, ["t", "q"]);
  assert.equal(store.get().tree, false);
  assert.equal(quits(), 1);
});

test("settings apply at once", async () => {
  const { source, store } = await setup();
  source.rows = [...source.rows, { ...source.rows[0], pid: 2, kernel: true }];
  await store.refresh();
  assert.equal(store.view().matched, 47);
  store.configure({ hideKernelThreads: false, columns: ["pid", "command"] });
  assert.equal(store.view().matched, 48);
  assert.deepEqual(store.get().config.columns, ["pid", "command"]);
});

test("pausing stops the loop but not a manual refresh", async () => {
  const { source, store, press, settled } = await setup();
  press("space");
  source.rows = source.rows.slice(0, 5);
  press("r");
  await settled();
  assert.equal(store.get().paused, true);
  assert.equal(store.view().matched, 5);
});

test("core meters use few rows, then more columns, then only the average", () => {
  assert.equal(coreLayout(1, 120, 8)?.columns, 1);
  assert.deepEqual(coreLayout(8, 120, 8), { columns: 2, rows: 4, width: 58, compact: false });
  for (const cores of [2, 6, 10, 16, 24, 32, 64]) {
    const layout = coreLayout(cores, 160, 8)!;
    assert.ok(layout.rows <= 8 && layout.columns * (layout.width + 3) - 3 <= 160, String(cores));
    const shown = Array.from({ length: layout.columns }, (_, c) => Array.from({ length: layout.rows }, (_, r) => coreAt(layout, c, r))).flat();
    assert.equal(shown.filter((i) => i < cores).length, cores);
  }
  assert.equal(coreLayout(256, 80, 6), null);
});

test("long choice lists show a window around the current one", () => {
  const choices = Array.from({ length: 30 }, (_, i) => `user${String(i).padStart(2, "0")}`);
  for (const index of [0, 15, 29]) {
    const { start, end } = visibleChoices(choices, index, 40);
    assert.ok(start <= index && index < end);
    assert.equal(end - start, 5);
  }
});

test("line spans are counted in bytes, which is what the renderer expects", () => {
  const line = new Line().add("├─ ", "#fff").add("ok", "#000", true);
  assert.equal(line.length, 5);
  assert.deepEqual(line.spans.map(({ start, end }) => [start, end]), [[0, 7], [7, 9]]);
});
