import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { parsePidStat, type ProcessRow } from "../../core/processes";
import type { HtopOptions } from "../../cli";
import { loadConfig, visibleColumns, type ChtopConfig } from "../../core/config";
import {
  readNice,
  renice,
  sendSignal,
  type BatchResult,
  type NiceSuccess,
  type PidFailure,
  type PidSuccess,
  type PidResult,
  type PriorityApi,
  type ReniceSuccess,
  type SignalName,
} from "../../core/signals";
import type { HtopHooks, OverlayProps } from "./hooks";
import { dispatchModalKey, HelpModal, InspectModal, ReniceModal, setModalAccent, SetupModal, SignalModal, type HelpSection } from "./modals";
import type { HtopStore } from "./store";

/** The settings the setup overlay edits. Read once, when it is first needed. */
let config: ChtopConfig | undefined;
export const currentConfig = () => (config ??= loadConfig().config);

/** Sorted largest first by default, the same columns as core/processes. */
const DESCENDING: ReadonlySet<string> = new Set(["cpu", "mem", "time", "virt", "res", "shr", "threads"]);

/** Shows a saved or edited config on the main screen. */
export function applyConfig(store: HtopStore, next: ChtopConfig) {
  config = next;
  store.configure({
    columns: visibleColumns(next),
    meters: next.meters,
    hideKernelThreads: next.display.hideKernelThreads,
    showProgramPath: next.display.showProgramPath,
    highlightBasename: next.display.highlightBasename,
    shadowOtherUsers: next.display.shadowOtherUsers,
    theme: next.theme.mode === "auto" ? undefined : next.theme.mode,
    refreshMs: next.refreshMs,
  });
  setModalAccent(next.theme.accent);
  store.setSort(next.sort.column, next.sort.descending === !DESCENDING.has(next.sort.column));
  if (store.get().tree !== next.display.treeView) store.toggleTree();
}

/**
 * Loads the saved config into the screen at startup. Anything named on the
 * command line (--sort, --tree, --interval, --theme) wins over the saved value.
 */
export function applyStartupConfig(store: HtopStore, saved: ChtopConfig, options: HtopOptions) {
  applyConfig(store, saved);
  const given = new Set(options.given ?? []);
  if (given.has("sort")) store.setSort(options.sort, false);
  if (given.has("tree") && !store.get().tree) store.toggleTree();
  if (given.has("interval")) store.configure({ refreshMs: options.interval * 1000 });
  if (given.has("theme")) store.configure({ theme: options.theme });
}

const section = (title: string, ...entries: [keys: string, action: string][]): HelpSection => ({
  title,
  entries: entries.map(([keys, action]) => ({ keys, action })),
});

/** The keys the main screen and its overlays really handle. */
export const CHTOP_HELP: readonly HelpSection[] = [
  section(
    "move",
    ["↑ ↓ j", "select a process"],
    ["pgup pgdn", "move one page"],
    ["home g", "first process"],
    ["end G", "last process"],
    ["← →", "scroll long commands sideways"],
  ),
  section(
    "find",
    ["f3 /", "search by command, as you type"],
    ["n", "next match, shift-f3 previous while searching"],
    ["f4 \\", "filter by command"],
    ["u", "show one user's processes"],
    ["esc", "clear the filter, then the user, then quit"],
  ),
  section(
    "sort",
    ["s", "next sort column"],
    ["f6 > <", "choose the sort column"],
    ["P", "sort by CPU"],
    ["M", "sort by memory"],
    ["T", "sort by time"],
    ["N", "sort by PID"],
    ["I", "reverse the order"],
  ),
  section(
    "view",
    ["f5 t", "tree or list"],
    ["enter + = -", "fold or unfold a branch in the tree"],
    ["*", "fold or unfold every branch"],
    ["space", "pause or resume updates"],
    ["r", "refresh now"],
  ),
  section(
    "act on the selected process",
    ["f9 k", "send a signal"],
    ["f7 f8", "change its priority (nice value)"],
    ["i", "inspect it: overview, environment, open files"],
    ["enter", "inspect it, when not in the tree"],
  ),
  section("app", ["f1 h ?", "this help"], ["f2 S", "setup"], ["f10 q", "quit"], ["ctrl-c", "quit"]),
];

// ---- safe signals and renice ------------------------------------------------

/** What identifies the process behind a pid right now. */
export type Identity = { alive: true; startTicks?: number; startedAt?: number } | { alive: false };

export type Identify = (pid: number) => Identity;

/** When the system booted, from /proc/stat; used to turn start ticks into a clock time. */
function bootTimeMs(): number {
  const btime = /^btime (\d+)$/m.exec(readFileSync("/proc/stat", "utf8"));
  return btime ? Number(btime[1]) * 1000 : Number.NaN;
}

/** Looks the pid up again, so a pid reused since the table was drawn is noticed. */
export const identifyProcess: Identify = (pid) => {
  if (process.platform === "linux") {
    try {
      const stat = parsePidStat(readFileSync(`/proc/${pid}/stat`, "utf8"));
      return stat ? { alive: true, startTicks: stat.startTicks, startedAt: bootTimeMs() + (stat.startTicks * 1000) / 100 } : { alive: false };
    } catch {
      return { alive: false };
    }
  }
  const ps = spawnSync("ps", ["-o", "lstart=", "-p", String(pid)], { encoding: "utf8", env: { ...process.env, LC_ALL: "C" } });
  const started = Date.parse(ps.stdout?.trim() ?? "");
  if (ps.status !== 0 || !Number.isFinite(started)) return { alive: false };
  return { alive: true, startedAt: started };
};

/** Whether two rows with the same pid are one process and not a reused pid. */
function sameProcess(now: Identity & { alive: true }, then: ProcessRow): boolean {
  if (now.startTicks !== undefined && then.startTicks !== undefined) return now.startTicks === then.startTicks;
  // ps rounds elapsed time, so the start can wobble by a second or so.
  if (now.startedAt !== undefined) return Math.abs(now.startedAt - then.startedAt) <= 2000;
  return true;
}

const failed = (pid: number, code: string, message: string): PidFailure => ({ pid, ok: false, code, message });

function batchOf<S extends PidSuccess = PidSuccess>(results: PidResult<S>[]): BatchResult<S> {
  return {
    results,
    succeeded: results.filter((result): result is S => result.ok),
    failed: results.filter((result): result is PidFailure => !result.ok),
  };
}

export interface GuardOptions {
  demo: boolean;
  identify?: Identify;
}

/**
 * Checks each pid before acting: refuses PID 1 and below, pids that were not
 * selected, and pids that now belong to another process or have exited.
 * Returns the refusal for a pid, or null when it is safe to act.
 */
export function guardTargets(targets: readonly ProcessRow[], identify: Identify = identifyProcess) {
  const byPid = new Map(targets.map((target) => [target.pid, target]));
  return (pid: number): PidFailure | null => {
    const target = byPid.get(pid);
    if (!target) return failed(pid, "EUNKNOWN", "was not selected, nothing done");
    const label = `${pid} ${target.name}`;
    if (pid <= 1) return failed(pid, "EPERM", `${label} keeps the system running, so chtop leaves it alone`);
    const now = identify(pid);
    if (!now.alive || !sameProcess(now, target)) return failed(pid, "ESRCH", `${label} has already exited, nothing done`);
    return null;
  };
}

/** A send for SignalModal that re-checks every pid, and never signals in demo mode. */
export function safeSend(targets: readonly ProcessRow[], { demo, identify }: GuardOptions, send: typeof sendSignal = sendSignal) {
  return (pids: number[], signal: SignalName): BatchResult => {
    if (demo) return batchOf(pids.map((pid) => failed(pid, "DEMO", `demo data: ${signal} was not sent`)));
    const check = guardTargets(targets, identify);
    const results: PidResult[] = [];
    for (const pid of new Set(pids)) {
      const refusal = check(pid);
      results.push(refusal ?? send([pid], signal).results[0]);
    }
    return batchOf(results);
  };
}

/** An apply for ReniceModal with the same checks, and a no-op in demo mode. */
export function safeApply(targets: readonly ProcessRow[], { demo, identify }: GuardOptions, apply: typeof renice = renice) {
  return (pids: number[], nice: number): BatchResult<ReniceSuccess> => {
    if (demo) return batchOf<ReniceSuccess>(pids.map((pid) => failed(pid, "DEMO", "demo data: the nice value was not changed")));
    const check = guardTargets(targets, identify);
    const results: PidResult<ReniceSuccess>[] = [];
    for (const pid of new Set(pids)) {
      const refusal = check(pid);
      results.push(refusal ?? apply([pid], nice).results[0]);
    }
    return batchOf(results);
  };
}

/** Demo pids are made up but may belong to real processes, so the demo never reads them. */
const DEMO_PRIORITY: PriorityApi = { get: () => 0, set: () => undefined };

const asRows = (targets: OverlayProps["targets"]) => targets as readonly ProcessRow[];

/** Overlays and hooks the app ships with. Each one added here replaces a built-in fallback. */
export const extensions: HtopHooks = {
  onKey: dispatchModalKey,
  slots: {
    help: ({ fs, onClose }: OverlayProps) => <HelpModal fs={fs} onClose={onClose} sections={CHTOP_HELP} />,
    setup: ({ fs, onClose, store }: OverlayProps) => (
      <SetupModal
        fs={fs}
        onClose={onClose}
        config={currentConfig()}
        onChange={(next) => applyConfig(store, next)}
        onSaved={(next) => applyConfig(store, next)}
      />
    ),
    inspect: ({ fs, onClose, target }: OverlayProps) => (target ? <InspectModal fs={fs} onClose={onClose} pid={target.pid} name={target.name} /> : null),
    signal: ({ fs, onClose, targets, store }: OverlayProps) => (
      <SignalModal
        fs={fs}
        onClose={onClose}
        targets={targets}
        onSent={() => void store.refresh()}
        send={safeSend(asRows(targets), { demo: store.options.demo })}
      />
    ),
    renice: ({ fs, onClose, targets, store }: OverlayProps) => (
      <ReniceModal
        fs={fs}
        onClose={onClose}
        targets={targets}
        onApplied={() => void store.refresh()}
        apply={safeApply(asRows(targets), { demo: store.options.demo })}
        {...(store.options.demo ? { read: (pids: number[]) => readNice(pids, DEMO_PRIORITY) } : {})}
      />
    ),
  },
};
