"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.snapshotText = snapshotText;
exports.snapshotJson = snapshotJson;
const format_1 = require("./format");
const processes_1 = require("./processes");
function snapshotText(snapshot, sort = "cpu", top = 12) {
    const lines = [];
    for (const group of snapshot.groups) {
        lines.push(`== ${group.query} ==`);
        lines.push(`  procs: ${group.procs.length}  CPU: ${(0, format_1.fmtPct)(group.cpu)}  MEM: ${(0, format_1.fmtPct)(group.mem)}  RSS: ${(0, format_1.fmtRss)(group.rssKb)}`);
        for (const row of (0, processes_1.sortProcs)(group.procs, sort).slice(0, top)) {
            lines.push(`  ${String(row.pid).padStart(7)}  ${row.cpu.toFixed(1).padStart(5)}%  ${row.mem.toFixed(1).padStart(5)}%  ${row.name}`);
        }
        if (group.procs.length === 0)
            lines.push("  (no matching processes)");
    }
    if (snapshot.error)
        lines.push(`ps failed: ${snapshot.error}`);
    lines.push(`-- ${(0, processes_1.verdict)(snapshot.groups[0], snapshot.groups[1])} --`);
    return lines.join("\n") + "\n";
}
function snapshotJson(snapshot, sort = "cpu", top = 12) {
    const [left, right] = snapshot.groups;
    return (JSON.stringify({
        at: new Date(snapshot.at).toISOString(),
        verdict: (0, processes_1.verdict)(left, right),
        error: snapshot.error,
        apps: snapshot.groups.map((group) => ({
            query: group.query,
            processes: group.procs.length,
            cpu: group.cpu,
            mem: group.mem,
            rssKb: group.rssKb,
            top: (0, processes_1.sortProcs)(group.procs, sort)
                .slice(0, top)
                .map((row) => ({ pid: row.pid, cpu: row.cpu, mem: row.mem, rssKb: row.rssKb, name: row.name })),
        })),
    }, null, 2) + "\n");
}
