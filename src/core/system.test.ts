import assert from "node:assert/strict";
import test from "node:test";
import {
  averageUsage,
  cpuUsage,
  parseLoadavg,
  parseMeminfo,
  parseProcStat,
  parseSwapUsage,
  parseTopTasks,
  parseVmStat,
  SystemSampler,
  systemSource,
  type SystemSource,
} from "./system";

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
function fake(platform: NodeJS.Platform, files: Record<string, string>, commands: Record<string, string>, patch: Partial<SystemSource> = {}): SystemSource {
  const find = (table: Record<string, string>, key: string) => (key in table ? Promise.resolve(table[key]) : Promise.reject(new Error(`no ${key}`)));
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

test("/proc/stat gives one entry per core and skips the total", () => {
  const cores = parseProcStat("cpu  9 9 9 9 9 9 9 9\ncpu0 100 5 40 800 20 3 2 1 50 0\ncpu1 1 0 1 8\nintr 5\n");
  assert.deepEqual(cores, [
    { user: 100, nice: 5, system: 46, idle: 820 },
    { user: 1, nice: 0, system: 1, idle: 8 },
  ]);
});

test("CPU usage covers the time between two readings and adds up to 100", () => {
  const usage = cpuUsage({ user: 100, nice: 0, system: 50, idle: 850 }, { user: 130, nice: 10, system: 60, idle: 900 });
  assert.deepEqual(usage, { user: 30, nice: 10, system: 10, idle: 50, total: 50 });
});

test("CPU usage is idle when no time passed and never negative when counters go back", () => {
  const times = { user: 5, nice: 5, system: 5, idle: 5 };
  assert.equal(cpuUsage(times, times).idle, 100);
  assert.equal(cpuUsage({ ...times, user: 50 }, { ...times, idle: 15 }).user, 0);
});

test("average usage is the mean of the cores", () => {
  const busy = cpuUsage(undefined, { user: 1, nice: 0, system: 0, idle: 0 });
  const idle = cpuUsage(undefined, { user: 0, nice: 0, system: 0, idle: 1 });
  assert.equal(averageUsage([busy, idle]).total, 50);
  assert.equal(averageUsage([]).idle, 100);
});

test("meminfo counts shared memory as used and file cache as free to take", () => {
  const { memory, swap } = parseMeminfo(MEMINFO);
  assert.equal(memory.cachedKb, 5500000);
  assert.equal(memory.usedKb, 6000000);
  assert.equal(memory.usedKb + memory.freeKb + memory.buffersKb! + memory.cachedKb!, memory.totalKb);
  assert.deepEqual(swap, { totalKb: 2000000, usedKb: 490000, freeKb: 1500000 });
});

test("loadavg gives the averages and the kernel's thread count", () => {
  assert.deepEqual(parseLoadavg("0.26 0.43 0.53 2/1187 234297\n"), { load: [0.26, 0.43, 0.53], threads: 1187 });
});

test("vm_stat memory follows the page size and Activity Monitor's split", () => {
  const memory = parseVmStat(VM_STAT, 32 * 1024 * 1024);
  assert.equal(memory.wiredKb, 1600000);
  assert.equal(memory.compressedKb, 3200000);
  assert.equal(memory.usedKb, (400000 + 100000 + 200000) * 16);
  assert.equal(memory.freeKb, 12000 * 16);
  assert.equal(memory.cachedKb, 155000 * 16);
});

test("swap usage reads every unit and decimal commas", () => {
  assert.deepEqual(parseSwapUsage("total = 2048.00M  used = 1024.50M  free = 1023.50M  (encrypted)"), {
    totalKb: 2048 * 1024,
    usedKb: 1024.5 * 1024,
    freeKb: 1023.5 * 1024,
  });
  assert.equal(parseSwapUsage("total = 1,50G  used = 0,00M  free = 1,50G").totalKb, 1.5 * 1024 * 1024);
});

test("top's process line gives task counts", () => {
  const text = "Processes: 612 total, 3 running, 609 sleeping, 3127 threads \n2026/01/05 09:41:00\n";
  assert.deepEqual(parseTopTasks(text), { tasks: 612, running: 3, threads: 3127 });
  assert.deepEqual(parseTopTasks("nothing here"), {});
});

test("the Linux sampler reports usage since its previous sample", async () => {
  const files: Record<string, string> = {
    "/proc/stat": "cpu0 100 0 100 800\ncpu1 0 0 0 1000\n",
    "/proc/meminfo": MEMINFO,
    "/proc/loadavg": "1.00 2.00 3.00 1/42 99",
    "/proc/uptime": "5000.25 9000.00",
  };
  const sampler = new SystemSampler(fake("linux", files, {}));
  const first = await sampler.sample();
  assert.equal(first.cores.length, 2);
  assert.equal(first.cores[0].total, 20);
  files["/proc/stat"] = "cpu0 190 0 100 810\ncpu1 0 0 0 1100\n";
  const second = await sampler.sample();
  assert.equal(second.cores[0].user, 90);
  assert.equal(second.cpu.total, 45);
  assert.equal(second.uptimeSec, 5000.25);
  assert.equal(second.tasks.threads, 42);
});

test("the Linux sampler falls back to node when /proc is hidden", async () => {
  const info = await new SystemSampler(fake("linux", {}, {})).sample();
  assert.equal(info.cores.length, 1);
  assert.equal(info.memory.totalKb, 33554432);
  assert.deepEqual(info.load, [3, 2, 1]);
  assert.equal(info.uptimeSec, 1234);
});

test("the macOS sampler combines vm_stat, sysctl and top, and reuses slow top results", async () => {
  let tops = 0;
  const commands = { vm_stat: VM_STAT, sysctl: "total = 1.00G  used = 512.00M  free = 512.00M", top: "Processes: 9 total, 2 running, 7 sleeping, 40 threads" };
  const source = fake("darwin", {}, commands);
  const run = source.run;
  source.run = (command, args) => {
    if (command === "top") tops++;
    return run(command, args);
  };
  const sampler = new SystemSampler(source);
  const info = await sampler.sample();
  assert.equal(info.memory.wiredKb, 1600000);
  assert.equal(info.swap.usedKb, 512 * 1024);
  assert.deepEqual(info.tasks, { tasks: 9, running: 2, threads: 40 });
  await sampler.sample();
  assert.equal(tops, 1);
});

test("the macOS sampler survives missing commands", async () => {
  const info = await new SystemSampler(fake("darwin", {}, {})).sample();
  assert.equal(info.memory.usedKb, 33554432 - 1000000);
  assert.equal(info.swap.totalKb, 0);
  assert.deepEqual(info.tasks, {});
});

test("this machine can be sampled", async () => {
  const info = await new SystemSampler(systemSource).sample();
  assert.ok(info.cores.length > 0);
  assert.ok(info.memory.totalKb > 0 && info.memory.usedKb > 0 && info.memory.usedKb <= info.memory.totalKb);
  assert.ok(info.uptimeSec > 0);
});
