"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const strict_1 = __importDefault(require("node:assert/strict"));
const node_test_1 = __importDefault(require("node:test"));
const system_1 = require("./system");
const MEMINFO = `MemTotal:       16000000 kB
MemFree:         4000000 kB
MemAvailable:   11000000 kB
Buffers:          500000 kB
Cached:          6000000 kB
SwapCached:        10000 kB
Shmem:            700000 kB
SReclaimable:     200000 kB
SwapTotal:       2000000 kB
SwapFree:        1500000 kB
`;
const VM_STAT = `Mach Virtual Memory Statistics: (page size of 16384 bytes)
Pages free:                               10000.
Pages active:                            300000.
Pages inactive:                          290000.
Pages speculative:                         2000.
Pages throttled:                              0.
Pages wired down:                        100000.
Pages purgeable:                           5000.
"Translation faults":                 987654321.
File-backed pages:                       150000.
Anonymous pages:                         405000.
Pages stored in compressor:              600000.
Pages occupied by compressor:            200000.
`;
/** A source that answers from tables and fails for anything else, like a missing file or command. */
function fake(platform, files, commands, patch = {}) {
    const find = (table, key) => (key in table ? Promise.resolve(table[key]) : Promise.reject(new Error(`no ${key}`)));
    return {
        platform,
        readFile: (path) => find(files, path),
        run: (command) => find(commands, command),
        cpuTimes: () => [{ user: 10, nice: 0, system: 10, idle: 80 }],
        totalMemKb: () => 33554432,
        freeMemKb: () => 1000000,
        loadavg: () => [3, 2, 1],
        uptime: () => 1234,
        hostname: () => "box",
        ...patch,
    };
}
(0, node_test_1.default)("/proc/stat gives one entry per core and skips the total", () => {
    const cores = (0, system_1.parseProcStat)("cpu  9 9 9 9 9 9 9 9\ncpu0 100 5 40 800 20 3 2 1 50 0\ncpu1 1 0 1 8\nintr 5\n");
    strict_1.default.deepEqual(cores, [
        { user: 100, nice: 5, system: 46, idle: 820 },
        { user: 1, nice: 0, system: 1, idle: 8 },
    ]);
});
(0, node_test_1.default)("CPU usage covers the time between two readings and adds up to 100", () => {
    const usage = (0, system_1.cpuUsage)({ user: 100, nice: 0, system: 50, idle: 850 }, { user: 130, nice: 10, system: 60, idle: 900 });
    strict_1.default.deepEqual(usage, { user: 30, nice: 10, system: 10, idle: 50, total: 50 });
});
(0, node_test_1.default)("CPU usage is idle when no time passed and never negative when counters go back", () => {
    const times = { user: 5, nice: 5, system: 5, idle: 5 };
    strict_1.default.equal((0, system_1.cpuUsage)(times, times).idle, 100);
    strict_1.default.equal((0, system_1.cpuUsage)({ ...times, user: 50 }, { ...times, idle: 15 }).user, 0);
});
(0, node_test_1.default)("average usage is the mean of the cores", () => {
    const busy = (0, system_1.cpuUsage)(undefined, { user: 1, nice: 0, system: 0, idle: 0 });
    const idle = (0, system_1.cpuUsage)(undefined, { user: 0, nice: 0, system: 0, idle: 1 });
    strict_1.default.equal((0, system_1.averageUsage)([busy, idle]).total, 50);
    strict_1.default.equal((0, system_1.averageUsage)([]).idle, 100);
});
(0, node_test_1.default)("meminfo counts shared memory as used and file cache as free to take", () => {
    const { memory, swap } = (0, system_1.parseMeminfo)(MEMINFO);
    strict_1.default.equal(memory.cachedKb, 5500000);
    strict_1.default.equal(memory.usedKb, 6000000);
    strict_1.default.equal(memory.usedKb + memory.freeKb + memory.buffersKb + memory.cachedKb, memory.totalKb);
    strict_1.default.deepEqual(swap, { totalKb: 2000000, usedKb: 490000, freeKb: 1500000 });
});
(0, node_test_1.default)("loadavg gives the averages and the kernel's thread count", () => {
    strict_1.default.deepEqual((0, system_1.parseLoadavg)("0.26 0.43 0.53 2/1187 234297\n"), { load: [0.26, 0.43, 0.53], threads: 1187 });
});
(0, node_test_1.default)("vm_stat memory follows the page size and Activity Monitor's split", () => {
    const memory = (0, system_1.parseVmStat)(VM_STAT, 32 * 1024 * 1024);
    strict_1.default.equal(memory.wiredKb, 1600000);
    strict_1.default.equal(memory.compressedKb, 3200000);
    strict_1.default.equal(memory.usedKb, (400000 + 100000 + 200000) * 16);
    strict_1.default.equal(memory.freeKb, 12000 * 16);
    strict_1.default.equal(memory.cachedKb, 155000 * 16);
});
(0, node_test_1.default)("swap usage reads every unit and decimal commas", () => {
    strict_1.default.deepEqual((0, system_1.parseSwapUsage)("total = 2048.00M  used = 1024.50M  free = 1023.50M  (encrypted)"), {
        totalKb: 2048 * 1024,
        usedKb: 1024.5 * 1024,
        freeKb: 1023.5 * 1024,
    });
    strict_1.default.equal((0, system_1.parseSwapUsage)("total = 1,50G  used = 0,00M  free = 1,50G").totalKb, 1.5 * 1024 * 1024);
});
(0, node_test_1.default)("top's process line gives task counts", () => {
    const text = "Processes: 612 total, 3 running, 609 sleeping, 3127 threads \n2026/01/05 09:41:00\n";
    strict_1.default.deepEqual((0, system_1.parseTopTasks)(text), { tasks: 612, running: 3, threads: 3127 });
    strict_1.default.deepEqual((0, system_1.parseTopTasks)("nothing here"), {});
});
(0, node_test_1.default)("the Linux sampler reports usage since its previous sample", async () => {
    const files = {
        "/proc/stat": "cpu0 100 0 100 800\ncpu1 0 0 0 1000\n",
        "/proc/meminfo": MEMINFO,
        "/proc/loadavg": "1.00 2.00 3.00 1/42 99",
        "/proc/uptime": "5000.25 9000.00",
    };
    const sampler = new system_1.SystemSampler(fake("linux", files, {}));
    const first = await sampler.sample();
    strict_1.default.equal(first.cores.length, 2);
    strict_1.default.equal(first.cores[0].total, 20);
    files["/proc/stat"] = "cpu0 190 0 100 810\ncpu1 0 0 0 1100\n";
    const second = await sampler.sample();
    strict_1.default.equal(second.cores[0].user, 90);
    strict_1.default.equal(second.cpu.total, 45);
    strict_1.default.equal(second.uptimeSec, 5000.25);
    strict_1.default.equal(second.tasks.threads, 42);
});
(0, node_test_1.default)("the Linux sampler falls back to node when /proc is hidden", async () => {
    const info = await new system_1.SystemSampler(fake("linux", {}, {})).sample();
    strict_1.default.equal(info.cores.length, 1);
    strict_1.default.equal(info.memory.totalKb, 33554432);
    strict_1.default.deepEqual(info.load, [3, 2, 1]);
    strict_1.default.equal(info.uptimeSec, 1234);
});
(0, node_test_1.default)("the macOS sampler combines vm_stat, sysctl and top, and reuses slow top results", async () => {
    let tops = 0;
    const commands = { vm_stat: VM_STAT, sysctl: "total = 1.00G  used = 512.00M  free = 512.00M", top: "Processes: 9 total, 2 running, 7 sleeping, 40 threads" };
    const source = fake("darwin", {}, commands);
    const run = source.run;
    source.run = (command, args) => {
        if (command === "top")
            tops++;
        return run(command, args);
    };
    const sampler = new system_1.SystemSampler(source);
    const info = await sampler.sample();
    strict_1.default.equal(info.memory.wiredKb, 1600000);
    strict_1.default.equal(info.swap.usedKb, 512 * 1024);
    strict_1.default.deepEqual(info.tasks, { tasks: 9, running: 2, threads: 40 });
    await sampler.sample();
    strict_1.default.equal(tops, 1);
});
(0, node_test_1.default)("the macOS sampler survives missing commands", async () => {
    const info = await new system_1.SystemSampler(fake("darwin", {}, {})).sample();
    strict_1.default.equal(info.memory.usedKb, 33554432 - 1000000);
    strict_1.default.equal(info.swap.totalKb, 0);
    strict_1.default.deepEqual(info.tasks, {});
});
(0, node_test_1.default)("this machine can be sampled", async () => {
    const info = await new system_1.SystemSampler(system_1.systemSource).sample();
    strict_1.default.ok(info.cores.length > 0);
    strict_1.default.ok(info.memory.totalKb > 0 && info.memory.usedKb > 0 && info.memory.usedKb <= info.memory.totalKb);
    strict_1.default.ok(info.uptimeSec > 0);
});
