// These sit in src/ui because the test script only looks one folder deep in dist.
import assert from "node:assert/strict";
import test from "node:test";
import { route, type HtopOptions } from "../cli";
import { defaultConfig, type ChtopConfig } from "../core/config";
import { DEMO_EPOCH, demoHtop } from "../core/demo";
import { countTasks, type HtopSnapshot, type HtopSource } from "../core/htop";
import type { ProcessRow } from "../core/processes";
import type { BatchResult, ReniceSuccess, SignalName } from "../core/signals";
import { applyStartupConfig, CHTOP_HELP, extensions, type Identity, safeApply, safeSend } from "./htop/extensions";
import { HtopStore } from "./htop/store";

class FakeSource implements HtopSource {
  rows: ProcessRow[] = demoHtop(DEMO_EPOCH).rows;
  async sample(): Promise<HtopSnapshot> {
    const { system } = demoHtop(DEMO_EPOCH);
    return { at: DEMO_EPOCH, rows: this.rows, system: { ...system, tasks: countTasks(this.rows) } };
  }
}

const parse = (argv: string[]): HtopOptions => route(argv).htop!;

function storeFor(argv: string[]) {
  const options = parse(argv);
  return { options, store: new HtopStore(options, { source: new FakeSource() }) };
}

function saved(): ChtopConfig {
  const config = defaultConfig();
  config.sort = { column: "mem", descending: true };
  config.display.treeView = true;
  config.refreshMs = 3000;
  config.theme.mode = "light";
  config.columns = config.columns.map((column) => (column.id === "pid" ? { ...column, visible: false } : column));
  return config;
}

test("the command line records which options were named", () => {
  assert.equal(parse([]).given, undefined);
  assert.deepEqual(parse(["--sort", "time", "--tree", "--interval=2", "-u", "root", "--top", "5", "--theme", "dark"]).given, ["sort", "tree", "interval", "user", "top", "theme"]);
  assert.deepEqual(parse(["--sort=pid"]).given, ["sort"]);
});

test("startup applies the saved config over the defaults", () => {
  const { options, store } = storeFor([]);
  applyStartupConfig(store, saved(), options);
  const state = store.get();
  assert.equal(state.sort, "mem");
  assert.equal(state.invert, false);
  assert.equal(state.tree, true);
  assert.equal(state.config.refreshMs, 3000);
  assert.equal(state.config.theme, "light");
  assert.equal(state.config.columns.includes("pid"), false);
});

test("a saved sort direction is kept for columns that read best smallest first", () => {
  const { options, store } = storeFor([]);
  const config = saved();
  config.sort = { column: "pid", descending: true };
  applyStartupConfig(store, config, options);
  assert.equal(store.get().sort, "pid");
  assert.equal(store.get().invert, true);
  config.sort = { column: "cpu", descending: false };
  applyStartupConfig(store, config, options);
  assert.equal(store.get().invert, true);
});

test("defaults apply when there is no saved config", () => {
  const { options, store } = storeFor([]);
  applyStartupConfig(store, defaultConfig(), options);
  const state = store.get();
  assert.equal(state.sort, "cpu");
  assert.equal(state.tree, false);
  assert.equal(state.config.refreshMs, 1000);
  assert.equal(state.config.theme, undefined);
});

test("options named on the command line win over the saved config", () => {
  const { options, store } = storeFor(["--sort", "pid", "--interval", "5", "--theme", "dark", "--user", "root"]);
  applyStartupConfig(store, saved(), options);
  const state = store.get();
  assert.equal(state.sort, "pid");
  assert.equal(state.invert, false);
  assert.equal(state.config.refreshMs, 5000);
  assert.equal(state.config.theme, "dark");
  assert.equal(state.user, "root");
  // Not named on the command line, so the saved value stays.
  assert.equal(state.tree, true);
});

test("--tree on the command line keeps the tree when the saved config is a list", () => {
  const { options, store } = storeFor(["--tree"]);
  const config = saved();
  config.display.treeView = false;
  applyStartupConfig(store, config, options);
  assert.equal(store.get().tree, true);
});

test("the help overlay lists only keys that work", () => {
  const text = CHTOP_HELP.flatMap((part) => part.entries.map((entry) => `${entry.keys} ${entry.action}`)).join("\n");
  assert.match(text, /space pause or resume/);
  for (const unsupported of [/ctrl-a/, /ctrl-e/, /\btag/, /\bF\b/, /\bH\b/, /\bZ\b/, /\bK\b/, /affinity/, /strace|system calls/, /0-9/]) {
    assert.doesNotMatch(text, unsupported);
  }
  const slot = extensions.slots?.help;
  assert.ok(slot);
});

function row(pid: number, extra: Partial<ProcessRow> = {}): ProcessRow {
  return { ...demoHtop(DEMO_EPOCH).rows[0], pid, name: `p${pid}`, startedAt: 1_000_000, startTicks: 500, ...extra };
}

test("signals re-check the pid, refuse pid 1 and unknown pids, and report each outcome", () => {
  const sent: string[] = [];
  const send = (pids: readonly number[], signal: SignalName): BatchResult => {
    for (const pid of pids) sent.push(`${signal} ${pid}`);
    return { results: pids.map((pid) => ({ pid, ok: true as const })), succeeded: pids.map((pid) => ({ pid, ok: true as const })), failed: [] };
  };
  const identities = new Map<number, Identity>([
    [10, { alive: true, startTicks: 500 }],
    [11, { alive: true, startTicks: 999 }],
    [12, { alive: false }],
    [1, { alive: true, startTicks: 1 }],
  ]);
  const targets = [row(10), row(11), row(12), row(1, { startTicks: 1 })];
  const result = safeSend(targets, { demo: false, identify: (pid) => identities.get(pid) ?? { alive: false } }, send)([10, 11, 12, 1, 77], "SIGTERM");
  assert.deepEqual(sent, ["SIGTERM 10"]);
  assert.deepEqual(result.succeeded.map((entry) => entry.pid), [10]);
  const codes = Object.fromEntries(result.failed.map((entry) => [entry.pid, entry.code]));
  assert.deepEqual(codes, { 11: "ESRCH", 12: "ESRCH", 1: "EPERM", 77: "EUNKNOWN" });
  assert.match(result.failed.find((entry) => entry.pid === 11)!.message, /already exited/);
});

test("without start ticks, a start time that moved by more than two seconds means a reused pid", () => {
  const sent: number[] = [];
  const send = (pids: readonly number[]): BatchResult => {
    sent.push(...pids);
    return { results: pids.map((pid) => ({ pid, ok: true as const })), succeeded: pids.map((pid) => ({ pid, ok: true as const })), failed: [] };
  };
  const targets = [row(20, { startTicks: undefined }), row(21, { startTicks: undefined })];
  const identify = (pid: number): Identity => ({ alive: true, startedAt: pid === 20 ? 1_001_000 : 1_010_000 });
  const result = safeSend(targets, { demo: false, identify }, send)([20, 21], "SIGKILL");
  assert.deepEqual(sent, [20]);
  assert.equal(result.failed[0].pid, 21);
});

test("signals and renice are no-ops with a clear message in demo mode", () => {
  let touched = 0;
  const send = (pids: readonly number[]): BatchResult => {
    touched++;
    return { results: [], succeeded: [], failed: [] };
  };
  const apply = (pids: readonly number[]): BatchResult<ReniceSuccess> => {
    touched++;
    return { results: [], succeeded: [], failed: [] };
  };
  const identify = (): Identity => {
    touched++;
    return { alive: true };
  };
  const signals = safeSend([row(10)], { demo: true, identify }, send)([10], "SIGTERM");
  assert.equal(signals.succeeded.length, 0);
  assert.match(signals.failed[0].message, /demo data: SIGTERM was not sent/);
  const nice = safeApply([row(10)], { demo: true, identify }, apply)([10], 5);
  assert.equal(nice.succeeded.length, 0);
  assert.match(nice.failed[0].message, /demo data: the nice value was not changed/);
  assert.equal(touched, 0);
});

test("renice re-checks the pid and refuses pid 1", () => {
  const changed: number[] = [];
  const apply = (pids: readonly number[], nice: number): BatchResult<ReniceSuccess> => {
    changed.push(...pids);
    const ok = pids.map((pid) => ({ pid, ok: true as const, previous: 0, nice }));
    return { results: ok, succeeded: ok, failed: [] };
  };
  const identify = (pid: number): Identity => ({ alive: true, startTicks: pid === 11 ? 1 : 500 });
  const result = safeApply([row(10), row(11), row(1)], { demo: false, identify }, apply)([10, 11, 1], 5);
  assert.deepEqual(changed, [10]);
  assert.deepEqual(result.failed.map((entry) => entry.pid), [11, 1]);
});
