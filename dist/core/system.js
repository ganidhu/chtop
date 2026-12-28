"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.SystemSampler = exports.IDLE_CPU = exports.systemSource = void 0;
exports.parseProcStat = parseProcStat;
exports.parseMeminfo = parseMeminfo;
exports.parseLoadavg = parseLoadavg;
exports.parseVmStat = parseVmStat;
exports.parseSwapUsage = parseSwapUsage;
exports.parseTopTasks = parseTopTasks;
exports.cpuUsage = cpuUsage;
exports.averageUsage = averageUsage;
const node_child_process_1 = require("node:child_process");
const promises_1 = require("node:fs/promises");
const node_os_1 = __importDefault(require("node:os"));
exports.systemSource = {
    platform: process.platform,
    readFile: (path) => (0, promises_1.readFile)(path, "utf8"),
    run: (command, args) => new Promise((resolve, reject) => {
        // The C locale keeps decimal points as points.
        const env = { ...process.env, LC_ALL: "C" };
        (0, node_child_process_1.execFile)(command, args, { env, maxBuffer: 8 << 20, timeout: 5000 }, (error, stdout) => (error ? reject(error) : resolve(stdout)));
    }),
    cpuTimes: () => node_os_1.default.cpus().map(({ times }) => ({ user: times.user, nice: times.nice, system: times.sys + times.irq, idle: times.idle })),
    totalMemKb: () => node_os_1.default.totalmem() / 1024,
    freeMemKb: () => node_os_1.default.freemem() / 1024,
    loadavg: () => node_os_1.default.loadavg(),
    uptime: () => node_os_1.default.uptime(),
    hostname: () => node_os_1.default.hostname(),
};
exports.IDLE_CPU = { user: 0, nice: 0, system: 0, idle: 100, total: 0 };
/** Per-core counters from /proc/stat. Guest time is already part of user and nice. */
function parseProcStat(text) {
    const cores = [];
    for (const line of text.split("\n")) {
        if (!/^cpu\d+\s/.test(line))
            continue;
        const [user = 0, nice = 0, system = 0, idle = 0, iowait = 0, irq = 0, softirq = 0, steal = 0] = line.trim().split(/\s+/).slice(1).map(Number);
        cores.push({ user, nice, system: system + irq + softirq + steal, idle: idle + iowait });
    }
    return cores;
}
function parseMeminfo(text) {
    const fields = new Map();
    for (const match of text.matchAll(/^([^:\n]+):\s+(\d+)/gm))
        fields.set(match[1], Number(match[2]));
    const get = (name) => fields.get(name) ?? 0;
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
function parseLoadavg(text) {
    const parts = text.trim().split(/\s+/);
    const threads = Number(parts[3]?.split("/")[1]);
    return {
        load: [Number(parts[0]) || 0, Number(parts[1]) || 0, Number(parts[2]) || 0],
        threads: Number.isFinite(threads) ? threads : null,
    };
}
/** macOS memory from vm_stat, split the way Activity Monitor does: app, wired and compressed are used. */
function parseVmStat(text, totalKb) {
    const pageKb = Number(text.match(/page size of (\d+) bytes/)?.[1] ?? 4096) / 1024;
    const pages = (label) => {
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
function parseSwapUsage(text) {
    const unit = { K: 1, M: 1024, G: 1024 * 1024 };
    const get = (name) => {
        const match = text.match(new RegExp(`${name}\\s*=\\s*([\\d.,]+)([KMG])`));
        return match ? Number(match[1].replace(",", ".")) * unit[match[2]] : 0;
    };
    return { totalKb: get("total"), usedKb: get("used"), freeKb: get("free") };
}
/** Task counts from the "Processes:" line of `top -l 1`. */
function parseTopTasks(text) {
    const line = text.match(/^Processes:.*$/m)?.[0] ?? "";
    const count = (pattern) => {
        const match = line.match(pattern);
        return match ? Number(match[1]) : undefined;
    };
    const found = {};
    const tasks = count(/(\d+) total/);
    const running = count(/(\d+) running/);
    const threads = count(/(\d+) threads/);
    if (tasks !== undefined)
        found.tasks = tasks;
    if (running !== undefined)
        found.running = running;
    if (threads !== undefined)
        found.threads = threads;
    return found;
}
/** Usage between two counter readings. A core that was offline in between reads as idle. */
function cpuUsage(before, after) {
    const delta = (key) => Math.max(0, after[key] - (before?.[key] ?? 0));
    const user = delta("user");
    const nice = delta("nice");
    const system = delta("system");
    const idle = delta("idle");
    const sum = user + nice + system + idle;
    if (sum <= 0)
        return { ...exports.IDLE_CPU };
    const pct = (value) => (value / sum) * 100;
    return { user: pct(user), nice: pct(nice), system: pct(system), idle: pct(idle), total: pct(user + nice + system) };
}
function averageUsage(cores) {
    if (cores.length === 0)
        return { ...exports.IDLE_CPU };
    const mean = (key) => cores.reduce((sum, core) => sum + core[key], 0) / cores.length;
    return { user: mean("user"), nice: mean("nice"), system: mean("system"), idle: mean("idle"), total: mean("total") };
}
/** How long `top` results are reused on macOS; it is by far the slowest reading. */
const TOP_TTL_MS = 5000;
/**
 * Reads system telemetry. CPU usage needs two readings, so the sampler keeps
 * the previous one: every sample covers the time since the last, and the first
 * covers the time since boot.
 */
class SystemSampler {
    source;
    previous = [];
    topTasks = {};
    topAt = -Infinity;
    topPending = null;
    constructor(source = exports.systemSource) {
        this.source = source;
    }
    async sample() {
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
    async readLinux() {
        const { source } = this;
        const [stat, meminfo, loadavg, uptime] = await Promise.all(["/proc/stat", "/proc/meminfo", "/proc/loadavg", "/proc/uptime"].map((path) => source.readFile(path).catch(() => "")));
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
    async readOther() {
        const { source } = this;
        const mac = source.platform === "darwin";
        const top = mac ? this.refreshTop() : undefined;
        const [vmStat, swap] = mac
            ? await Promise.all([source.run("vm_stat", []).catch(() => ""), source.run("sysctl", ["-n", "vm.swapusage"]).catch(() => "")])
            : ["", ""];
        // Only the first sample waits for top; later ones show its last answer.
        if (this.topAt === -Infinity)
            await top;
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
    basicMemory() {
        const totalKb = this.source.totalMemKb();
        const freeKb = this.source.freeMemKb();
        return { memory: { totalKb, usedKb: totalKb - freeKb, freeKb }, swap: { totalKb: 0, usedKb: 0, freeKb: 0 } };
    }
    refreshTop() {
        if (this.topPending)
            return this.topPending;
        if (Date.now() - this.topAt < TOP_TTL_MS)
            return Promise.resolve();
        this.topPending = this.source
            .run("top", ["-l", "1", "-n", "0", "-s", "0"])
            .then((text) => void (this.topTasks = parseTopTasks(text)), () => undefined)
            .finally(() => {
            this.topAt = Date.now();
            this.topPending = null;
        });
        return this.topPending;
    }
}
exports.SystemSampler = SystemSampler;
function triple(values) {
    return [values[0] ?? 0, values[1] ?? 0, values[2] ?? 0];
}
