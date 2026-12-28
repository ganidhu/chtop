"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DemoSampler = exports.HtopSampler = void 0;
exports.countTasks = countTasks;
exports.sampleOnce = sampleOnce;
const demo_1 = require("./demo");
const processes_1 = require("./processes");
const system_1 = require("./system");
/** Completes the platform's own counts from the process table. Kernel threads are not tasks. */
function countTasks(rows, reported = {}) {
    const programs = rows.filter((row) => !row.kernel);
    const counted = programs.some((row) => row.threads !== null);
    return {
        tasks: programs.length,
        running: rows.filter((row) => row.state === "R").length,
        threads: counted ? programs.reduce((sum, row) => sum + (row.threads ?? 0), 0) : (reported.threads ?? null),
    };
}
class HtopSampler {
    system = new system_1.SystemSampler();
    processes = new processes_1.ProcessSampler();
    async sample() {
        const [system, table] = await Promise.all([this.system.sample(), this.processes.sample()]);
        return { at: table.at, system: { ...system, tasks: countTasks(table.rows, system.tasks) }, rows: table.rows, error: table.error };
    }
}
exports.HtopSampler = HtopSampler;
/** Made-up data. Live views move with the clock; snapshots are always the same. */
class DemoSampler {
    app;
    now;
    constructor(app, now = () => demo_1.DEMO_EPOCH) {
        this.app = app;
        this.now = now;
    }
    async sample() {
        const { system, rows, at } = (0, demo_1.demoHtop)(this.now(), this.app);
        return { at, system: { ...system, tasks: countTasks(rows, system.tasks) }, rows };
    }
}
exports.DemoSampler = DemoSampler;
/** CPU usage needs two readings; this is how far apart a one-off snapshot takes them. */
const SNAPSHOT_GAP_MS = 500;
/** One snapshot whose CPU figures cover the last moment rather than the time since boot. */
async function sampleOnce(source, gapMs = SNAPSHOT_GAP_MS) {
    await source.sample();
    await new Promise((resolve) => setTimeout(resolve, gapMs));
    return source.sample();
}
