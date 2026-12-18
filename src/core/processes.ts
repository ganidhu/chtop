import { execFile } from "node:child_process";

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

export function groupProcesses(rows: Proc[], query: string, selfPids: ReadonlySet<number> = new Set([process.pid, process.ppid])): Group {
  const needle = query.trim().toLowerCase();
  const group = emptyGroup(query);
  if (!needle) return group;
  for (const row of rows) {
    if (selfPids.has(row.pid)) continue;
    const lower = row.cmd.toLowerCase();
    // A shell or Python invocation for chtop contains both queries in its own
    // argv, so counting it makes every comparison look busier than it is.
    if (lower.includes("chtop")) continue;
    const found = attribution(row.cmd);
    if (!found.hay.includes(needle)) continue;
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
