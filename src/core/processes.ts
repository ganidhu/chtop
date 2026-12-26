import { execFile } from "node:child_process";
import { readdir, readFile } from "node:fs/promises";

export interface Proc {
  pid: number;
  cpu: number;
  mem: number;
  rssKb: number;
  name: string;
  cmd: string;
}

export interface Group {
  query: string;
  procs: Proc[];
  cpu: number;
  mem: number;
  rssKb: number;
}

export interface CompareSnapshot {
  at: number;
  groups: [Group, Group];
  error?: string;
}

export type SortKey = "cpu" | "mem" | "rss";

const PS_ARGS = ["-axo", "pid,pcpu,pmem,rss,command"];

function ps(): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile("ps", PS_ARGS, { maxBuffer: 8 << 20 }, (error, stdout, stderr) => {
      if (error) reject(new Error(stderr.trim() || error.message));
      else resolve(stdout);
    });
  });
}

/**
 * The part of a command line that can own a process match. Flags are ignored:
 * Electron and browser helpers often name-drop other products in their flags.
 */
export function executablePart(cmd: string): string {
  const beforeFlags = cmd.split(/\s+-\S/, 1)[0] ?? cmd;
  const beforeUrl = beforeFlags.split(/\s+(?=[A-Za-z][A-Za-z0-9+.-]*:\/\/)/, 1)[0] ?? beforeFlags;
  return beforeUrl.replace(/\/+$/, "").trim();
}

export interface Attribution {
  hay: string;
  display: string;
  bundled: boolean;
}

/** How a command line is attributed to an app. */
export function attribution(cmd: string): Attribution {
  const apps = [...cmd.matchAll(/\/([^/]+?)\.app(?=\/|$)/gi)].map((match) => match[1]);
  if (apps.length > 0) {
    // Matching searches every bundle in the chain, so a helper nested inside
    // Foo.app still belongs to Foo. The row itself shows the innermost bundle.
    return { hay: apps.join(" ").toLowerCase(), display: apps[apps.length - 1], bundled: true };
  }
  const exe = executablePart(cmd);
  return {
    hay: exe.toLowerCase(),
    display: exe.split("/").filter(Boolean).pop()?.slice(0, 64) || cmd.slice(0, 64),
    bundled: false,
  };
}

export function parseProcessTable(text: string): Proc[] {
  const rows: Proc[] = [];
  for (const line of text.split("\n").slice(1)) {
    const match = line.match(/^\s*(\d+)\s+(\S+)\s+(\S+)\s+(\d+)\s+(.+)$/);
    if (!match) continue;
    const [, pidText, cpuText, memText, rssText, cmd] = match;
    const pid = Number.parseInt(pidText, 10);
    const cpu = Number.parseFloat(cpuText);
    const mem = Number.parseFloat(memText);
    const rssKb = Number.parseInt(rssText, 10);
    if (!Number.isFinite(pid) || !Number.isFinite(cpu) || !Number.isFinite(mem) || !Number.isFinite(rssKb)) continue;
    const found = attribution(cmd);
    rows.push({ pid, cpu, mem, rssKb, cmd, name: found.display });
  }
  return rows;
}

/** One process-table snapshot, grouped by two app queries. */
export async function sampleCompare(leftQuery: string, rightQuery: string): Promise<CompareSnapshot> {
  try {
    const table = parseProcessTable(await ps());
    return { at: Date.now(), groups: [groupProcesses(table, leftQuery), groupProcesses(table, rightQuery)] };
  } catch (error) {
    return {
      at: Date.now(),
      error: error instanceof Error ? error.message : String(error),
      groups: [emptyGroup(leftQuery), emptyGroup(rightQuery)],
    };
  }
}

export function emptyGroup(query: string): Group {
  return { query, procs: [], cpu: 0, mem: 0, rssKb: 0 };
}

/** Attribution of a command line when it belongs to the app named by needle, which must be lowercase. */
export function matchApp(cmd: string, needle: string): Attribution | null {
  // A shell or Python invocation for chtop contains the queries in its own
  // argv, so counting it makes every app look busier than it is.
  if (cmd.toLowerCase().includes("chtop")) return null;
  const found = attribution(cmd);
  return found.hay.includes(needle) ? found : null;
}

export function groupProcesses(rows: Proc[], query: string, selfPids: ReadonlySet<number> = new Set([process.pid, process.ppid])): Group {
  const needle = query.trim().toLowerCase();
  const group = emptyGroup(query);
  if (!needle) return group;
  for (const row of rows) {
    if (selfPids.has(row.pid)) continue;
    const found = matchApp(row.cmd, needle);
    if (!found) continue;
    group.cpu += row.cpu;
    group.mem += row.mem;
    group.rssKb += row.rssKb;
    group.procs.push({ ...row, name: found.display });
  }
  return group;
}

export function sortProcs(procs: Proc[], key: SortKey): Proc[] {
  const value = key === "rss" ? "rssKb" : key;
  return [...procs].sort((a, b) => b[value] - a[value]);
}

export function combinedUsage(left: Group, right: Group): { cpu: number; procs: number } {
  const unique = new Map<number, Proc>();
  for (const proc of [...left.procs, ...right.procs]) {
    if (!unique.has(proc.pid)) unique.set(proc.pid, proc);
  }
  let cpu = 0;
  for (const proc of unique.values()) cpu += proc.cpu;
  return { cpu, procs: unique.size };
}

export function verdict(left: Group, right: Group): string {
  const a = left.cpu;
  const b = right.cpu;
  const ca = left.procs.length;
  const cb = right.procs.length;
  const na = left.query;
  const nb = right.query;
  if (ca === 0 && cb === 0) return "neither app is running";
  if (ca === 0) return `${na} is not running · ${nb} has ${cb} ${cb === 1 ? "process" : "processes"}`;
  if (cb === 0) return `${nb} is not running · ${na} has ${ca} ${ca === 1 ? "process" : "processes"}`;
  if (Math.abs(a - b) < 0.05) {
    if (a < 0.05) return `both idle · ${ca} vs ${cb} processes`;
    return `${na} and ${nb} are tied on CPU`;
  }
  if (a > b) {
    if (b < 0.05) return `${na} is active at ${a.toFixed(1)}% CPU · ${nb} is idle`;
    return `${na} uses ${(a / Math.max(b, 0.01)).toFixed(1)}× the CPU of ${nb}`;
  }
  if (a < 0.05) return `${nb} is active at ${b.toFixed(1)}% CPU · ${na} is idle`;
  return `${nb} uses ${(b / Math.max(a, 0.01)).toFixed(1)}× the CPU of ${na}`;
}

// ---- the full process table ----------------------------------------------

/** One row of the full table. Extends Proc, so rows also work with the compare helpers. */
export interface ProcessRow extends Proc {
  ppid: number;
  user: string;
  /** Kernel priority; null where a realtime class hides it. */
  pri: number | null;
  ni: number | null;
  virtKb: number;
  /** Shared memory; null on macOS, where ps does not report it. */
  shrKb: number | null;
  /** One letter, as in ps: R running, S sleeping, D or U waiting on the disk, T stopped, Z zombie, I idle. */
  state: string;
  /** CPU time used so far. */
  timeSec: number;
  /** Start time in milliseconds, to the second. */
  startedAt: number;
  /** Null where ps does not report it. */
  threads: number | null;
  /** A Linux kernel thread rather than a program. */
  kernel: boolean;
  /** Start time in clock ticks since boot, to tell a reused pid apart. Linux only. */
  startTicks?: number;
}

export type ProcessSortKey = "pid" | "ppid" | "user" | "priority" | "nice" | "virt" | "res" | "shr" | "state" | "cpu" | "mem" | "time" | "threads" | "started" | "command";

export const PROCESS_SORT_KEYS: readonly ProcessSortKey[] = [
  "cpu",
  "mem",
  "time",
  "res",
  "virt",
  "shr",
  "pid",
  "ppid",
  "user",
  "priority",
  "nice",
  "state",
  "threads",
  "started",
  "command",
];

const ROW_COLUMNS = ["pid", "ppid", "user", "pri", "nice", "vsz", "rss", "stat", "pcpu", "pmem", "time", "etime"];

/** ps arguments for the full table. Each column gets its own -o, the only headerless form both platforms take. */
export function processTableArgs(platform: NodeJS.Platform): string[] {
  // procps cuts long user names to a number unless told the width, and its
  // "priority" is not the kernel priority htop shows.
  const columns = platform === "linux" ? [...ROW_COLUMNS.map((c) => (c === "user" ? "user:32" : c === "pri" ? "priority" : c)), "nlwp"] : ROW_COLUMNS;
  return ["-axww", ...[...columns, platform === "linux" ? "args" : "command"].flatMap((column) => ["-o", `${column}=`])];
}

/** ps durations to seconds: [[DD-]HH:]MM:SS, with hundredths for CPU time on macOS. */
export function parseDuration(text: string): number {
  const [days, clock] = text.includes("-") ? text.split("-", 2) : ["0", text];
  const seconds = clock.split(":").reduce((sum, part) => sum * 60 + (Number.parseFloat(part.replace(",", ".")) || 0), 0);
  return Number(days) * 86400 + seconds;
}

/** A process picks its own command line; escape sequences in it must not reach the terminal. */
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/g;

/** Parses the output of processTableArgs. */
export function parseProcessRows(text: string, platform: NodeJS.Platform, at = Date.now()): ProcessRow[] {
  const fixed = ROW_COLUMNS.length + (platform === "linux" ? 1 : 0);
  const pattern = new RegExp(`^\\s*${"(\\S+)\\s+".repeat(fixed)}(.+)$`);
  const integer = (value: string) => (/^-?\d+$/.test(value) ? Number(value) : null);
  const decimal = (value: string) => Number.parseFloat(value.replace(",", ".")) || 0;
  const rows: ProcessRow[] = [];
  for (const line of text.split("\n")) {
    const match = line.match(pattern);
    if (!match) continue;
    const [pid, ppid, user, pri, ni, vsz, rss, stat, cpu, mem, time, elapsed] = match.slice(1);
    const id = integer(pid);
    if (id === null) continue;
    const cmd = match[fixed + 1].trimEnd().replace(CONTROL, "?");
    const parent = integer(ppid) ?? 0;
    const bracketed = /^\[.*\]$/.test(cmd);
    rows.push({
      pid: id,
      ppid: parent,
      user,
      pri: integer(pri),
      ni: integer(ni),
      virtKb: integer(vsz) ?? 0,
      rssKb: integer(rss) ?? 0,
      shrKb: null,
      state: stat[0],
      cpu: decimal(cpu),
      mem: decimal(mem),
      timeSec: parseDuration(time),
      startedAt: (Math.floor(at / 1000) - parseDuration(elapsed)) * 1000,
      threads: platform === "linux" ? integer(match[fixed]) : null,
      kernel: platform === "linux" && bracketed && integer(vsz) === 0,
      cmd,
      // Kernel thread names may contain slashes that are not paths.
      name: bracketed ? cmd : attribution(cmd).display,
    });
  }
  return rows;
}

export interface ProcStat {
  /** User plus system time in clock ticks. */
  ticks: number;
  startTicks: number;
}

/** The fields of /proc/<pid>/stat that ps rounds away. The name in parentheses may itself contain spaces and parentheses. */
export function parsePidStat(text: string): ProcStat | null {
  const fields = text.slice(text.lastIndexOf(")") + 2).split(" ");
  const ticks = Number(fields[11]) + Number(fields[12]);
  const startTicks = Number(fields[19]);
  return Number.isFinite(ticks) && Number.isFinite(startTicks) ? { ticks, startTicks } : null;
}

/** Userspace always sees 100 ticks per second on the architectures chtop runs on. */
const TICKS_PER_SECOND = 100;

export interface TableSample {
  at: number;
  rows: ProcessRow[];
  error?: string;
}

/**
 * Samples the full process table. On macOS ps already reports recent CPU
 * usage. On Linux it reports the average over a process's whole life, so the
 * sampler works out recent usage from /proc between two samples; the first
 * sample shows the ps figure.
 */
export class ProcessSampler {
  private previous = new Map<number, ProcStat>();
  private previousAt = 0;

  constructor(private readonly platform: NodeJS.Platform = process.platform) {}

  async sample(): Promise<TableSample> {
    try {
      const { text, pid } = await processTable(this.platform);
      const at = Date.now();
      // The ps that took the snapshot is always in it, and always gone by now.
      const rows = parseProcessRows(text, this.platform, at).filter((row) => row.pid !== pid);
      if (this.platform === "linux") await this.enrich(rows);
      return { at, rows };
    } catch (error) {
      return { at: Date.now(), rows: [], error: error instanceof Error ? error.message : String(error) };
    }
  }

  private async enrich(rows: ProcessRow[]) {
    const visible = new Set(await readdir("/proc").catch(() => []));
    const at = performance.now();
    const elapsed = this.previousAt > 0 ? (at - this.previousAt) / 1000 : 0;
    const current = new Map<number, ProcStat>();
    await Promise.all(
      rows.map(async (row) => {
        if (!visible.has(String(row.pid))) return;
        const [stat, statm] = await Promise.all([
          readFile(`/proc/${row.pid}/stat`, "utf8").catch(() => ""),
          readFile(`/proc/${row.pid}/statm`, "utf8").catch(() => ""),
        ]);
        // statm counts pages, whose size varies; the resident size ps gave in KB sets the scale.
        const [, resident, shared] = statm.split(" ").map(Number);
        if (Number.isFinite(shared)) row.shrKb = resident > 0 ? Math.round((shared / resident) * row.rssKb) : 0;
        const now = stat ? parsePidStat(stat) : null;
        if (!now) return;
        current.set(row.pid, now);
        row.timeSec = now.ticks / TICKS_PER_SECOND;
        row.startTicks = now.startTicks;
        if (elapsed > 0) row.cpu = recentCpu(this.previous.get(row.pid), now, elapsed);
      }),
    );
    this.previous = current;
    this.previousAt = at;
  }
}

/** CPU percent over an interval. A process that is new, or reuses a pid, spent all its time inside it. */
export function recentCpu(before: ProcStat | undefined, now: ProcStat, elapsedSec: number): number {
  const base = before && before.startTicks === now.startTicks ? before.ticks : 0;
  return (Math.max(0, now.ticks - base) / TICKS_PER_SECOND / elapsedSec) * 100;
}

function processTable(platform: NodeJS.Platform): Promise<{ text: string; pid: number | undefined }> {
  return new Promise((resolve, reject) => {
    const env = { ...process.env, LC_ALL: "C" };
    const child = execFile("ps", processTableArgs(platform), { env, maxBuffer: 64 << 20 }, (error, stdout, stderr) => {
      if (error) reject(new Error(stderr.trim() || error.message));
      else resolve({ text: stdout, pid: child.pid });
    });
  });
}

const SORT_VALUES: Record<ProcessSortKey, (row: ProcessRow) => number | string> = {
  pid: (row) => row.pid,
  ppid: (row) => row.ppid,
  user: (row) => row.user.toLowerCase(),
  // Realtime processes have no number and come before every priority.
  priority: (row) => row.pri ?? -Infinity,
  nice: (row) => row.ni ?? -Infinity,
  virt: (row) => row.virtKb,
  res: (row) => row.rssKb,
  shr: (row) => row.shrKb ?? -1,
  state: (row) => row.state,
  cpu: (row) => row.cpu,
  // MEM% is resident memory over a constant, rounded so far that small processes tie.
  mem: (row) => row.rssKb,
  threads: (row) => row.threads ?? 0,
  time: (row) => row.timeSec,
  started: (row) => row.startedAt,
  command: (row) => row.cmd.toLowerCase(),
};

/** Usage columns read best with the largest first, names and ids in natural order. */
const DESCENDING: ReadonlySet<ProcessSortKey> = new Set(["cpu", "mem", "time", "virt", "res", "shr", "threads"]);

/** Sorted copy of rows. Ties go to the lower pid, so rows do not trade places between samples. */
export function sortRows(rows: readonly ProcessRow[], key: ProcessSortKey, invert = false): ProcessRow[] {
  const value = SORT_VALUES[key];
  const direction = DESCENDING.has(key) !== invert ? -1 : 1;
  return [...rows].sort((a, b) => {
    const x = value(a);
    const y = value(b);
    if (x === y) return a.pid - b.pid;
    return (x < y ? -1 : 1) * direction;
  });
}
