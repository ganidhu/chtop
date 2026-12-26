import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import os from "node:os";

/** Cumulative CPU time since boot. The unit does not matter, only ratios do. */
export interface CpuTimes {
  user: number;
  nice: number;
  system: number;
  idle: number;
}

/** Share of one CPU's time over the last interval, 0..100. The four parts add up to 100. */
export interface CpuUsage {
  user: number;
  nice: number;
  system: number;
  idle: number;
  /** Everything but idle. */
  total: number;
}

export interface MemoryUsage {
  totalKb: number;
  /** Memory that cannot be handed out without swapping or closing something. */
  usedKb: number;
  freeKb: number;
  /** Linux only. */
  buffersKb?: number;
  /** File cache that can be dropped when memory is needed. */
  cachedKb?: number;
  /** macOS only; part of usedKb. */
  wiredKb?: number;
  /** macOS only; part of usedKb. */
  compressedKb?: number;
}

export interface SwapUsage {
  totalKb: number;
  usedKb: number;
  freeKb: number;
}

export interface TaskCounts {
  tasks: number;
  running: number;
  /** Null where the platform does not report it cheaply. */
  threads: number | null;
}

export interface SystemInfo {
  at: number;
  hostname: string;
  cpu: CpuUsage;
  cores: CpuUsage[];
  memory: MemoryUsage;
  swap: SwapUsage;
  /** 1, 5 and 15 minute load averages. */
  load: [number, number, number];
  uptimeSec: number;
  /** Counts the platform reports itself. The process table fills in the rest. */
  tasks: Partial<TaskCounts>;
}

/** Where readings come from. Tests replace it to exercise either platform anywhere. */
export interface SystemSource {
  platform: NodeJS.Platform;
  readFile(path: string): Promise<string>;
  run(command: string, args: string[]): Promise<string>;
  cpuTimes(): CpuTimes[];
  totalMemKb(): number;
  freeMemKb(): number;
  loadavg(): number[];
  uptime(): number;
  hostname(): string;
}

export const systemSource: SystemSource = {
  platform: process.platform,
  readFile: (path) => readFile(path, "utf8"),
  run: (command, args) =>
    new Promise((resolve, reject) => {
      // The C locale keeps decimal points as points.
      const env = { ...process.env, LC_ALL: "C" };
      execFile(command, args, { env, maxBuffer: 8 << 20, timeout: 5000 }, (error, stdout) => (error ? reject(error) : resolve(stdout)));
    }),
  cpuTimes: () =>
    os.cpus().map(({ times }) => ({ user: times.user, nice: times.nice, system: times.sys + times.irq, idle: times.idle })),
  totalMemKb: () => os.totalmem() / 1024,
  freeMemKb: () => os.freemem() / 1024,
  loadavg: () => os.loadavg(),
  uptime: () => os.uptime(),
  hostname: () => os.hostname(),
};

export const IDLE_CPU: CpuUsage = { user: 0, nice: 0, system: 0, idle: 100, total: 0 };

/** Per-core counters from /proc/stat. Guest time is already part of user and nice. */
export function parseProcStat(text: string): CpuTimes[] {
  const cores: CpuTimes[] = [];
  for (const line of text.split("\n")) {
    if (!/^cpu\d+\s/.test(line)) continue;
    const [user = 0, nice = 0, system = 0, idle = 0, iowait = 0, irq = 0, softirq = 0, steal = 0] = line.trim().split(/\s+/).slice(1).map(Number);
    cores.push({ user, nice, system: system + irq + softirq + steal, idle: idle + iowait });
  }
  return cores;
}

export function parseMeminfo(text: string): { memory: MemoryUsage; swap: SwapUsage } {
  const fields = new Map<string, number>();
  for (const match of text.matchAll(/^([^:\n]+):\s+(\d+)/gm)) fields.set(match[1], Number(match[2]));
  const get = (name: string) => fields.get(name) ?? 0;
  const totalKb = get("MemTotal");
  const freeKb = get("MemFree");
  const buffersKb = get("Buffers");
  // Shared memory is counted in Cached but cannot be dropped, so it counts as used.
  const cachedKb = Math.max(0, get("Cached") + get("SReclaimable") - get("Shmem"));
  const swapTotal = get("SwapTotal");
  const swapFree = get("SwapFree");
  return {
    memory: { totalKb, usedKb: Math.max(0, totalKb - freeKb - buffersKb - cachedKb), freeKb, buffersKb, cachedKb },
    swap: { totalKb: swapTotal, usedKb: Math.max(0, swapTotal - swapFree - get("SwapCached")), freeKb: swapFree },
  };
}

/** Load averages plus the kernel's own thread counts from /proc/loadavg. */
export function parseLoadavg(text: string): { load: [number, number, number]; threads: number | null } {
  const parts = text.trim().split(/\s+/);
  const threads = Number(parts[3]?.split("/")[1]);
  return {
    load: [Number(parts[0]) || 0, Number(parts[1]) || 0, Number(parts[2]) || 0],
    threads: Number.isFinite(threads) ? threads : null,
  };
}

/** macOS memory from vm_stat, split the way Activity Monitor does: app, wired and compressed are used. */
export function parseVmStat(text: string, totalKb: number): MemoryUsage {
  const pageKb = Number(text.match(/page size of (\d+) bytes/)?.[1] ?? 4096) / 1024;
  const pages = (label: string) => {
    const found = text.split("\n").find((line) => line.startsWith(`${label}:`));
    return Number(found?.slice(label.length + 1).replace(/[^\d]/g, "") || 0) * pageKb;
  };
  const wiredKb = pages("Pages wired down");
  const compressedKb = pages("Pages occupied by compressor");
  const purgeableKb = pages("Pages purgeable");
  const appKb = Math.max(0, pages("Anonymous pages") - purgeableKb);
  return {
    totalKb,
    usedKb: Math.min(totalKb, appKb + wiredKb + compressedKb),
    freeKb: pages("Pages free") + pages("Pages speculative"),
    cachedKb: pages("File-backed pages") + purgeableKb,
    wiredKb,
    compressedKb,
  };
}

/** `sysctl -n vm.swapusage`: total = 2048.00M  used = 1024.25M  free = 1023.75M */
export function parseSwapUsage(text: string): SwapUsage {
  const unit: Record<string, number> = { K: 1, M: 1024, G: 1024 * 1024 };
  const get = (name: string) => {
    const match = text.match(new RegExp(`${name}\\s*=\\s*([\\d.,]+)([KMG])`));
    return match ? Number(match[1].replace(",", ".")) * unit[match[2]] : 0;
  };
  return { totalKb: get("total"), usedKb: get("used"), freeKb: get("free") };
}

/** Task counts from the "Processes:" line of `top -l 1`. */
export function parseTopTasks(text: string): Partial<TaskCounts> {
  const line = text.match(/^Processes:.*$/m)?.[0] ?? "";
  const count = (pattern: RegExp) => {
    const match = line.match(pattern);
    return match ? Number(match[1]) : undefined;
  };
  const found: Partial<TaskCounts> = {};
  const tasks = count(/(\d+) total/);
  const running = count(/(\d+) running/);
  const threads = count(/(\d+) threads/);
  if (tasks !== undefined) found.tasks = tasks;
  if (running !== undefined) found.running = running;
  if (threads !== undefined) found.threads = threads;
  return found;
}

/** Usage between two counter readings. A core that was offline in between reads as idle. */
export function cpuUsage(before: CpuTimes | undefined, after: CpuTimes): CpuUsage {
  const delta = (key: keyof CpuTimes) => Math.max(0, after[key] - (before?.[key] ?? 0));
  const user = delta("user");
  const nice = delta("nice");
  const system = delta("system");
  const idle = delta("idle");
  const sum = user + nice + system + idle;
  if (sum <= 0) return { ...IDLE_CPU };
  const pct = (value: number) => (value / sum) * 100;
  return { user: pct(user), nice: pct(nice), system: pct(system), idle: pct(idle), total: pct(user + nice + system) };
}

export function averageUsage(cores: CpuUsage[]): CpuUsage {
  if (cores.length === 0) return { ...IDLE_CPU };
  const mean = (key: keyof CpuUsage) => cores.reduce((sum, core) => sum + core[key], 0) / cores.length;
  return { user: mean("user"), nice: mean("nice"), system: mean("system"), idle: mean("idle"), total: mean("total") };
}

/** How long `top` results are reused on macOS; it is by far the slowest reading. */
const TOP_TTL_MS = 5000;

/**
 * Reads system telemetry. CPU usage needs two readings, so the sampler keeps
 * the previous one: every sample covers the time since the last, and the first
 * covers the time since boot.
 */
export class SystemSampler {
  private previous: CpuTimes[] = [];
  private topTasks: Partial<TaskCounts> = {};
  private topAt = -Infinity;
  private topPending: Promise<void> | null = null;

  constructor(private readonly source: SystemSource = systemSource) {}

  async sample(): Promise<SystemInfo> {
    const { source } = this;
    const reading = source.platform === "linux" ? await this.readLinux() : await this.readOther();
    const cores = reading.times.map((times, i) => cpuUsage(this.previous[i], times));
    this.previous = reading.times;
    return {
      at: Date.now(),
      hostname: source.hostname(),
      cpu: averageUsage(cores),
      cores,
      memory: reading.memory,
      swap: reading.swap,
      load: reading.load,
      uptimeSec: reading.uptimeSec,
      tasks: reading.tasks,
    };
  }

  private async readLinux() {
    const { source } = this;
    const [stat, meminfo, loadavg, uptime] = await Promise.all(
      ["/proc/stat", "/proc/meminfo", "/proc/loadavg", "/proc/uptime"].map((path) => source.readFile(path).catch(() => "")),
    );
    // Sandboxes and some containers hide parts of /proc; node still knows the basics.
    const times = parseProcStat(stat);
    const { load, threads } = loadavg ? parseLoadavg(loadavg) : { load: triple(source.loadavg()), threads: null };
    return {
      times: times.length > 0 ? times : source.cpuTimes(),
      ...(meminfo ? parseMeminfo(meminfo) : this.basicMemory()),
      load,
      uptimeSec: Number.parseFloat(uptime) || source.uptime(),
      tasks: threads === null ? {} : { threads },
    };
  }

  private async readOther() {
    const { source } = this;
    const mac = source.platform === "darwin";
    const top = mac ? this.refreshTop() : undefined;
    const [vmStat, swap] = mac
      ? await Promise.all([source.run("vm_stat", []).catch(() => ""), source.run("sysctl", ["-n", "vm.swapusage"]).catch(() => "")])
      : ["", ""];
    // Only the first sample waits for top; later ones show its last answer.
    if (this.topAt === -Infinity) await top;
    const basic = this.basicMemory();
    return {
      times: source.cpuTimes(),
      memory: vmStat ? parseVmStat(vmStat, source.totalMemKb()) : basic.memory,
      swap: swap ? parseSwapUsage(swap) : basic.swap,
      load: triple(source.loadavg()),
      uptimeSec: source.uptime(),
      tasks: this.topTasks,
    };
  }

  private basicMemory(): { memory: MemoryUsage; swap: SwapUsage } {
    const totalKb = this.source.totalMemKb();
    const freeKb = this.source.freeMemKb();
    return { memory: { totalKb, usedKb: totalKb - freeKb, freeKb }, swap: { totalKb: 0, usedKb: 0, freeKb: 0 } };
  }

  private refreshTop(): Promise<void> {
    if (this.topPending) return this.topPending;
    if (Date.now() - this.topAt < TOP_TTL_MS) return Promise.resolve();
    this.topPending = this.source
      .run("top", ["-l", "1", "-n", "0", "-s", "0"])
      .then(
        (text) => void (this.topTasks = parseTopTasks(text)),
        () => undefined,
      )
      .finally(() => {
        this.topAt = Date.now();
        this.topPending = null;
      });
    return this.topPending;
  }
}

function triple(values: number[]): [number, number, number] {
  return [values[0] ?? 0, values[1] ?? 0, values[2] ?? 0];
}
