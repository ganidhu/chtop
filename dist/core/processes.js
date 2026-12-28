"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ProcessSampler = exports.PROCESS_SORT_KEYS = void 0;
exports.executablePart = executablePart;
exports.attribution = attribution;
exports.parseProcessTable = parseProcessTable;
exports.sampleCompare = sampleCompare;
exports.emptyGroup = emptyGroup;
exports.matchApp = matchApp;
exports.groupProcesses = groupProcesses;
exports.sortProcs = sortProcs;
exports.combinedUsage = combinedUsage;
exports.verdict = verdict;
exports.processTableArgs = processTableArgs;
exports.parseDuration = parseDuration;
exports.parseProcessRows = parseProcessRows;
exports.parsePidStat = parsePidStat;
exports.recentCpu = recentCpu;
exports.sortRows = sortRows;
const node_child_process_1 = require("node:child_process");
const promises_1 = require("node:fs/promises");
const PS_ARGS = ["-axo", "pid,pcpu,pmem,rss,command"];
function ps() {
    return new Promise((resolve, reject) => {
        (0, node_child_process_1.execFile)("ps", PS_ARGS, { maxBuffer: 8 << 20 }, (error, stdout, stderr) => {
            if (error)
                reject(new Error(stderr.trim() || error.message));
            else
                resolve(stdout);
        });
    });
}
/**
 * The part of a command line that can own a process match. Flags are ignored:
 * Electron and browser helpers often name-drop other products in their flags.
 */
function executablePart(cmd) {
    const beforeFlags = cmd.split(/\s+-\S/, 1)[0] ?? cmd;
    const beforeUrl = beforeFlags.split(/\s+(?=[A-Za-z][A-Za-z0-9+.-]*:\/\/)/, 1)[0] ?? beforeFlags;
    return beforeUrl.replace(/\/+$/, "").trim();
}
/** How a command line is attributed to an app. */
function attribution(cmd) {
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
function parseProcessTable(text) {
    const rows = [];
    for (const line of text.split("\n").slice(1)) {
        const match = line.match(/^\s*(\d+)\s+(\S+)\s+(\S+)\s+(\d+)\s+(.+)$/);
        if (!match)
            continue;
        const [, pidText, cpuText, memText, rssText, cmd] = match;
        const pid = Number.parseInt(pidText, 10);
        const cpu = Number.parseFloat(cpuText);
        const mem = Number.parseFloat(memText);
        const rssKb = Number.parseInt(rssText, 10);
        if (!Number.isFinite(pid) || !Number.isFinite(cpu) || !Number.isFinite(mem) || !Number.isFinite(rssKb))
            continue;
        const found = attribution(cmd);
        rows.push({ pid, cpu, mem, rssKb, cmd, name: found.display });
    }
    return rows;
}
/** One process-table snapshot, grouped by two app queries. */
async function sampleCompare(leftQuery, rightQuery) {
    try {
        const table = parseProcessTable(await ps());
        return { at: Date.now(), groups: [groupProcesses(table, leftQuery), groupProcesses(table, rightQuery)] };
    }
    catch (error) {
        return {
            at: Date.now(),
            error: error instanceof Error ? error.message : String(error),
            groups: [emptyGroup(leftQuery), emptyGroup(rightQuery)],
        };
    }
}
function emptyGroup(query) {
    return { query, procs: [], cpu: 0, mem: 0, rssKb: 0 };
}
/** Attribution of a command line when it belongs to the app named by needle, which must be lowercase. */
function matchApp(cmd, needle) {
    // A shell or Python invocation for chtop contains the queries in its own
    // argv, so counting it makes every app look busier than it is.
    if (cmd.toLowerCase().includes("chtop"))
        return null;
    const found = attribution(cmd);
    return found.hay.includes(needle) ? found : null;
}
function groupProcesses(rows, query, selfPids = new Set([process.pid, process.ppid])) {
    const needle = query.trim().toLowerCase();
    const group = emptyGroup(query);
    if (!needle)
        return group;
    for (const row of rows) {
        if (selfPids.has(row.pid))
            continue;
        const found = matchApp(row.cmd, needle);
        if (!found)
            continue;
        group.cpu += row.cpu;
        group.mem += row.mem;
        group.rssKb += row.rssKb;
        group.procs.push({ ...row, name: found.display });
    }
    return group;
}
function sortProcs(procs, key) {
    const value = key === "rss" ? "rssKb" : key;
    return [...procs].sort((a, b) => b[value] - a[value]);
}
function combinedUsage(left, right) {
    const unique = new Map();
    for (const proc of [...left.procs, ...right.procs]) {
        if (!unique.has(proc.pid))
            unique.set(proc.pid, proc);
    }
    let cpu = 0;
    for (const proc of unique.values())
        cpu += proc.cpu;
    return { cpu, procs: unique.size };
}
function verdict(left, right) {
    const a = left.cpu;
    const b = right.cpu;
    const ca = left.procs.length;
    const cb = right.procs.length;
    const na = left.query;
    const nb = right.query;
    if (ca === 0 && cb === 0)
        return "neither app is running";
    if (ca === 0)
        return `${na} is not running · ${nb} has ${cb} ${cb === 1 ? "process" : "processes"}`;
    if (cb === 0)
        return `${nb} is not running · ${na} has ${ca} ${ca === 1 ? "process" : "processes"}`;
    if (Math.abs(a - b) < 0.05) {
        if (a < 0.05)
            return `both idle · ${ca} vs ${cb} processes`;
        return `${na} and ${nb} are tied on CPU`;
    }
    if (a > b) {
        if (b < 0.05)
            return `${na} is active at ${a.toFixed(1)}% CPU · ${nb} is idle`;
        return `${na} uses ${(a / Math.max(b, 0.01)).toFixed(1)}× the CPU of ${nb}`;
    }
    if (a < 0.05)
        return `${nb} is active at ${b.toFixed(1)}% CPU · ${na} is idle`;
    return `${nb} uses ${(b / Math.max(a, 0.01)).toFixed(1)}× the CPU of ${na}`;
}
exports.PROCESS_SORT_KEYS = [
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
function processTableArgs(platform) {
    // procps cuts long user names to a number unless told the width, and its
    // "priority" is not the kernel priority htop shows.
    const columns = platform === "linux" ? [...ROW_COLUMNS.map((c) => (c === "user" ? "user:32" : c === "pri" ? "priority" : c)), "nlwp"] : ROW_COLUMNS;
    return ["-axww", ...[...columns, platform === "linux" ? "args" : "command"].flatMap((column) => ["-o", `${column}=`])];
}
/** ps durations to seconds: [[DD-]HH:]MM:SS, with hundredths for CPU time on macOS. */
function parseDuration(text) {
    const [days, clock] = text.includes("-") ? text.split("-", 2) : ["0", text];
    const seconds = clock.split(":").reduce((sum, part) => sum * 60 + (Number.parseFloat(part.replace(",", ".")) || 0), 0);
    return Number(days) * 86400 + seconds;
}
/** A process picks its own command line; escape sequences in it must not reach the terminal. */
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/g;
/** Parses the output of processTableArgs. */
function parseProcessRows(text, platform, at = Date.now()) {
    const fixed = ROW_COLUMNS.length + (platform === "linux" ? 1 : 0);
    const pattern = new RegExp(`^\\s*${"(\\S+)\\s+".repeat(fixed)}(.+)$`);
    const integer = (value) => (/^-?\d+$/.test(value) ? Number(value) : null);
    const decimal = (value) => Number.parseFloat(value.replace(",", ".")) || 0;
    const rows = [];
    for (const line of text.split("\n")) {
        const match = line.match(pattern);
        if (!match)
            continue;
        const [pid, ppid, user, pri, ni, vsz, rss, stat, cpu, mem, time, elapsed] = match.slice(1);
        const id = integer(pid);
        if (id === null)
            continue;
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
/** The fields of /proc/<pid>/stat that ps rounds away. The name in parentheses may itself contain spaces and parentheses. */
function parsePidStat(text) {
    const fields = text.slice(text.lastIndexOf(")") + 2).split(" ");
    const ticks = Number(fields[11]) + Number(fields[12]);
    const startTicks = Number(fields[19]);
    return Number.isFinite(ticks) && Number.isFinite(startTicks) ? { ticks, startTicks } : null;
}
/** Userspace always sees 100 ticks per second on the architectures chtop runs on. */
const TICKS_PER_SECOND = 100;
/**
 * Samples the full process table. On macOS ps already reports recent CPU
 * usage. On Linux it reports the average over a process's whole life, so the
 * sampler works out recent usage from /proc between two samples; the first
 * sample shows the ps figure.
 */
class ProcessSampler {
    platform;
    previous = new Map();
    previousAt = 0;
    constructor(platform = process.platform) {
        this.platform = platform;
    }
    async sample() {
        try {
            const { text, pid } = await processTable(this.platform);
            const at = Date.now();
            // The ps that took the snapshot is always in it, and always gone by now.
            const rows = parseProcessRows(text, this.platform, at).filter((row) => row.pid !== pid);
            if (this.platform === "linux")
                await this.enrich(rows);
            return { at, rows };
        }
        catch (error) {
            return { at: Date.now(), rows: [], error: error instanceof Error ? error.message : String(error) };
        }
    }
    async enrich(rows) {
        const visible = new Set(await (0, promises_1.readdir)("/proc").catch(() => []));
        const at = performance.now();
        const elapsed = this.previousAt > 0 ? (at - this.previousAt) / 1000 : 0;
        const current = new Map();
        await Promise.all(rows.map(async (row) => {
            if (!visible.has(String(row.pid)))
                return;
            const [stat, statm] = await Promise.all([
                (0, promises_1.readFile)(`/proc/${row.pid}/stat`, "utf8").catch(() => ""),
                (0, promises_1.readFile)(`/proc/${row.pid}/statm`, "utf8").catch(() => ""),
            ]);
            // statm counts pages, whose size varies; the resident size ps gave in KB sets the scale.
            const [, resident, shared] = statm.split(" ").map(Number);
            if (Number.isFinite(shared))
                row.shrKb = resident > 0 ? Math.round((shared / resident) * row.rssKb) : 0;
            const now = stat ? parsePidStat(stat) : null;
            if (!now)
                return;
            current.set(row.pid, now);
            row.timeSec = now.ticks / TICKS_PER_SECOND;
            row.startTicks = now.startTicks;
            if (elapsed > 0)
                row.cpu = recentCpu(this.previous.get(row.pid), now, elapsed);
        }));
        this.previous = current;
        this.previousAt = at;
    }
}
exports.ProcessSampler = ProcessSampler;
/** CPU percent over an interval. A process that is new, or reuses a pid, spent all its time inside it. */
function recentCpu(before, now, elapsedSec) {
    const base = before && before.startTicks === now.startTicks ? before.ticks : 0;
    return (Math.max(0, now.ticks - base) / TICKS_PER_SECOND / elapsedSec) * 100;
}
function processTable(platform) {
    return new Promise((resolve, reject) => {
        const env = { ...process.env, LC_ALL: "C" };
        const child = (0, node_child_process_1.execFile)("ps", processTableArgs(platform), { env, maxBuffer: 64 << 20 }, (error, stdout, stderr) => {
            if (error)
                reject(new Error(stderr.trim() || error.message));
            else
                resolve({ text: stdout, pid: child.pid });
        });
    });
}
const SORT_VALUES = {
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
const DESCENDING = new Set(["cpu", "mem", "time", "virt", "res", "shr", "threads"]);
/** Sorted copy of rows. Ties go to the lower pid, so rows do not trade places between samples. */
function sortRows(rows, key, invert = false) {
    const value = SORT_VALUES[key];
    const direction = DESCENDING.has(key) !== invert ? -1 : 1;
    return [...rows].sort((a, b) => {
        const x = value(a);
        const y = value(b);
        if (x === y)
            return a.pid - b.pid;
        return (x < y ? -1 : 1) * direction;
    });
}
