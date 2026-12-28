"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DEMO_EPOCH = void 0;
exports.demoCompare = demoCompare;
exports.demoHtop = demoHtop;
const processes_1 = require("./processes");
const system_1 = require("./system");
function hash(text) {
    let h = 2166136261;
    for (let i = 0; i < text.length; i++)
        h = Math.imul(h ^ text.charCodeAt(i), 16777619);
    return (h >>> 0) / 4294967296;
}
function wave(seed, at, speed, base, spread) {
    const phase = hash(seed) * Math.PI * 2;
    return Math.max(0, base + Math.sin(at / 1000 * speed + phase) * spread + Math.sin(at / 7300 * speed + phase * 2) * spread * 0.35);
}
function proc(pid, name, cpu, mem, rssMb) {
    return { pid, cpu, mem, rssKb: rssMb * 1024, name, cmd: `/Applications/${name}.app/Contents/MacOS/${name}` };
}
function group(query, at, cpuBase, memBase, procsBase) {
    const cpuTotal = wave(`${query}:cpu`, at, 0.8, cpuBase, cpuBase * 0.42);
    const memTotal = wave(`${query}:mem`, at, 0.31, memBase, memBase * 0.12);
    const count = Math.max(2, Math.round(procsBase + Math.sin(at / 9000 + hash(query) * 7) * 2));
    const weights = Array.from({ length: count }, (_, i) => 0.25 + hash(`${query}:weight:${i}`));
    const weightTotal = weights.reduce((sum, weight) => sum + weight, 0);
    const rows = [];
    for (let i = 0; i < count; i++) {
        const share = weights[i] / weightTotal;
        const kind = i === 0 ? query : i === 1 ? `${query} Daemon` : `${query} Helper ${i}`;
        rows.push(proc(31000 + Math.floor(hash(query) * 20000) + i, kind, cpuTotal * share, memTotal * share, 40 + hash(kind) * 420));
    }
    return {
        query,
        procs: rows,
        cpu: rows.reduce((sum, row) => sum + row.cpu, 0),
        mem: rows.reduce((sum, row) => sum + row.mem, 0),
        rssKb: rows.reduce((sum, row) => sum + row.rssKb, 0),
    };
}
/** Deterministic-looking live data for trying the interface without reading ps. */
function demoCompare(left, right, at = Date.now()) {
    return {
        at,
        groups: [group(left, at, 18.4, 8.6, 24), group(right, at, 5.9, 3.1, 17)],
    };
}
// ---- a whole made-up system ----------------------------------------------
/** The moment demo snapshots show, so the same command always prints the same text. */
exports.DEMO_EPOCH = Date.UTC(2026, 0, 5, 9, 41);
const DEMO_CORES = 10;
const DEMO_MEMORY_KB = 32 * 1024 * 1024;
const DEMO_SWAP_KB = 4 * 1024 * 1024;
const app = (name, cpu, mb, helpers = []) => ({
    cmd: `/Applications/${name}.app/Contents/MacOS/${name}`,
    cpu,
    mb,
    threads: 34,
    children: helpers.map(([helper, helperCpu, helperMb], i) => ({
        cmd: `/Applications/${name}.app/Contents/Frameworks/${name} ${helper}.app/Contents/MacOS/${name} ${helper} --type=${helper.toLowerCase()} --client-id=${i + 4}`,
        cpu: helperCpu,
        mb: helperMb,
        threads: 18,
    })),
});
const DEMO_PROCESSES = {
    cmd: "/sbin/launchd",
    user: "root",
    cpu: 0.6,
    mb: 24,
    children: [
        { cmd: "/usr/libexec/logd", user: "root", cpu: 1.2, mb: 38 },
        { cmd: "/usr/sbin/syslogd", user: "root", cpu: 0.1, mb: 4 },
        { cmd: "/usr/libexec/opendirectoryd", user: "root", cpu: 0.7, mb: 21 },
        { cmd: "/usr/sbin/mDNSResponder", user: "network", cpu: 0.3, mb: 12 },
        { cmd: "/usr/sbin/coreaudiod", user: "audio", cpu: 2.4, mb: 31, ni: -10 },
        { cmd: "/usr/sbin/WindowServer -daemon", user: "display", cpu: 17, mb: 412, ni: -10, threads: 22 },
        {
            cmd: "/usr/libexec/backupd",
            user: "root",
            cpu: 3.1,
            mb: 88,
            ni: 10,
            children: [{ cmd: "/usr/libexec/backupd-helper --scan /Volumes/Archive", user: "root", cpu: 1.4, mb: 19, ni: 10 }],
        },
        {
            cmd: "/usr/sbin/sshd -D",
            user: "root",
            mb: 6,
            children: [{ cmd: "sshd: demo@ttys004", mb: 7, children: [{ cmd: "-zsh", mb: 5, children: [{ cmd: "tail -f /var/log/system.log", mb: 2 }] }] }],
        },
        app("Safari", 9, 520, [["Web Content", 14, 640], ["Networking", 1.8, 74], ["Graphics", 4.6, 190]]),
        app("Google Chrome", 12, 610, [["Helper (GPU)", 8.5, 330], ["Helper (Renderer)", 31, 890], ["Helper (Renderer)", 5.2, 410], ["Helper (Renderer)", 0.4, 220], ["Helper", 1.1, 96]]),
        app("Aside", 6, 280, [["Helper (GPU)", 3.2, 170], ["Helper (Renderer)", 11, 460]]),
        app("Rex", 3, 190, [["Helper", 2.1, 140]]),
        app("Music", 2.2, 260),
        app("Notes", 0.2, 130),
        {
            ...app("Terminal", 2.8, 150),
            children: [
                {
                    cmd: "-zsh",
                    mb: 6,
                    children: [
                        {
                            cmd: "node /Users/demo/site/node_modules/.bin/vite dev --port 5173",
                            cpu: 7.4,
                            mb: 310,
                            threads: 15,
                            children: [{ cmd: "/Users/demo/site/node_modules/esbuild/bin/esbuild --service --ping", cpu: 2.6, mb: 62, threads: 12 }],
                        },
                    ],
                },
                {
                    cmd: "-zsh",
                    mb: 6,
                    children: [
                        {
                            cmd: "cargo build --release",
                            cpu: 4,
                            mb: 84,
                            children: [
                                { cmd: "rustc --crate-name render --edition=2021 src/lib.rs -C opt-level=3", cpu: 97, mb: 780, threads: 11 },
                                { cmd: "rustc --crate-name parser --edition=2021 src/lib.rs -C opt-level=3", cpu: 88, mb: 540, threads: 11 },
                            ],
                        },
                    ],
                },
                { cmd: "-zsh", mb: 6, children: [{ cmd: "vim README.md", cpu: 0.1, mb: 14 }] },
            ],
        },
        {
            cmd: "/opt/local/bin/postgres -D /opt/local/var/postgres",
            user: "postgres",
            cpu: 0.3,
            mb: 46,
            children: [
                { cmd: "postgres: checkpointer", user: "postgres", mb: 12 },
                { cmd: "postgres: walwriter", user: "postgres", cpu: 0.1, mb: 9 },
                { cmd: "postgres: demo site 127.0.0.1(52114) idle", user: "postgres", cpu: 0.8, mb: 28 },
            ],
        },
        { cmd: "/usr/libexec/trustd --agent", mb: 17, cpu: 0.2 },
        { cmd: "/usr/sbin/distnoted agent", mb: 8, cpu: 0.4 },
        { cmd: "/usr/bin/indexer --background", user: "search", cpu: 5.5, mb: 210, ni: 15 },
    ],
};
/**
 * A made-up system, as a pure function of the moment asked for. An app the
 * demo does not know gets a few processes of its own, so any name works.
 */
function demoHtop(at, query) {
    const uptimeSec = 6 * 86400 + 4 * 3600 + 12 * 60 + ((at - exports.DEMO_EPOCH) / 1000) % 864000;
    const rows = [];
    let index = 0;
    const add = (spec, ppid) => {
        const seed = `${spec.cmd}:${index}`;
        const pid = ppid === 0 ? 1 : 180 + index * 37 + Math.floor(hash(seed) * 30);
        index++;
        const base = spec.cpu ?? 0;
        const cpu = Math.round(wave(seed, at, 0.9, base, base * 0.35) * 10) / 10;
        const rssKb = Math.round(wave(`${seed}:mem`, at, 0.2, spec.mb ?? 4, (spec.mb ?? 4) * 0.04) * 1024);
        const ni = spec.ni ?? 0;
        rows.push({
            pid,
            ppid,
            user: spec.user ?? "demo",
            pri: 20 + ni,
            ni,
            virtKb: rssKb * 3 + Math.round(hash(seed) * 4e6),
            rssKb,
            shrKb: Math.round(rssKb * (0.15 + hash(`${seed}:shr`) * 0.3)),
            state: cpu > 20 ? "R" : "S",
            cpu,
            mem: Math.round((rssKb / DEMO_MEMORY_KB) * 1000) / 10,
            timeSec: Math.max(0, (base / 100) * uptimeSec * 0.05 + hash(`${seed}:time`) * 40),
            startedAt: Math.floor((exports.DEMO_EPOCH - hash(`${seed}:start`) * 5 * 86400000) / 1000) * 1000,
            threads: spec.threads ?? 3,
            kernel: false,
            cmd: spec.cmd,
            name: (0, processes_1.attribution)(spec.cmd).display,
        });
        for (const child of spec.children ?? [])
            add(child, pid);
    };
    add(DEMO_PROCESSES, 0);
    const needle = query?.trim().toLowerCase();
    if (query && needle && !rows.some((row) => (0, processes_1.matchApp)(row.cmd, needle))) {
        add(app(query.trim(), 7, 240, [["Helper (GPU)", 3.5, 160], ["Helper (Renderer)", 12, 380], ["Helper", 0.8, 70]]), 1);
    }
    // The cores add up to what the processes use, spread unevenly.
    const busy = rows.reduce((sum, row) => sum + row.cpu, 0);
    const weights = Array.from({ length: DEMO_CORES }, (_, i) => wave(`core:${i}`, at, 0.7, 1 - i * 0.055, 0.3));
    const weightTotal = weights.reduce((sum, weight) => sum + weight, 0);
    const cores = weights.map((weight, i) => {
        const total = Math.min(100, (busy * weight) / weightTotal);
        const system = total * (0.18 + hash(`core:${i}:sys`) * 0.14);
        const nice = total * (i % 4 === 3 ? 0.12 : 0.02);
        return { user: total - system - nice, nice, system, idle: 100 - total, total };
    });
    const usedKb = rows.reduce((sum, row) => sum + row.rssKb, 0) + 3.2 * 1024 * 1024;
    const cachedKb = 9.4 * 1024 * 1024;
    const buffersKb = 0.6 * 1024 * 1024;
    const swapUsed = Math.round(wave("swap", at, 0.1, 0.22, 0.02) * DEMO_SWAP_KB);
    const load = busy / 100;
    return {
        at,
        rows,
        system: {
            at,
            hostname: "demo",
            cpu: (0, system_1.averageUsage)(cores),
            cores,
            memory: { totalKb: DEMO_MEMORY_KB, usedKb, buffersKb, cachedKb, freeKb: DEMO_MEMORY_KB - usedKb - buffersKb - cachedKb },
            swap: { totalKb: DEMO_SWAP_KB, usedKb: swapUsed, freeKb: DEMO_SWAP_KB - swapUsed },
            load: [load, load * 0.87, load * 0.71],
            uptimeSec,
            tasks: {},
        },
    };
}
