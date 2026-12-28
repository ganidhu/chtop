"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.textDots = textDots;
exports.tasksText = tasksText;
exports.loadText = loadText;
exports.htopText = htopText;
exports.htopJson = htopJson;
const columns_1 = require("./columns");
const command_1 = require("./command");
const format_1 = require("./format");
const table_1 = require("./table");
/** A row of lit and unlit dots, the character form of the dot-matrix meters. */
function textDots(fraction, count) {
    const lit = fraction > 0 ? Math.max(1, Math.round(Math.min(1, fraction) * count)) : 0;
    return "•".repeat(lit) + "·".repeat(count - lit);
}
/** "57 · 512 threads · 3 running" */
function tasksText({ tasks, threads, running }) {
    return [String(tasks), threads === null ? null : (0, format_1.plural)(threads, "thread"), `${running} running`].filter(Boolean).join(" · ");
}
function loadText(load) {
    return load.map((value) => value.toFixed(2)).join(" ");
}
/** One text snapshot of the full view. */
function htopText(snapshot, { query, top, width: limit, columns = (0, columns_1.defaultColumns)() }) {
    const { system } = snapshot;
    const width = limit ?? 100;
    const lines = [];
    const half = Math.floor((width - 4) / 2);
    const dots = Math.max(8, half - 17);
    const cores = system.cores.map((core, i) => `${String(i).padStart(4)} ${textDots(core.total / 100, dots)} ${(0, format_1.fmtPct)(core.total).padStart(6)}`);
    // Like htop, the first half of the cores on the left and the rest beside them.
    const rows = Math.ceil(cores.length / 2);
    for (let i = 0; i < rows; i++)
        lines.push([cores[i], cores[i + rows]].filter(Boolean).join("    "));
    const meter = (label, used, total) => `${label.padStart(4)} ${textDots(total > 0 ? used / total : 0, dots)} ${(0, format_1.fmtSize)(used)}/${(0, format_1.fmtSize)(total)}`;
    const left = [meter("mem", system.memory.usedKb, system.memory.totalKb), meter("swap", system.swap.usedKb, system.swap.totalKb), ""];
    const right = [`tasks  ${tasksText(system.tasks)}`, `load   ${loadText(system.load)}`, `uptime ${(0, format_1.fmtUptime)(system.uptimeSec)}`];
    right.forEach((text, i) => lines.push(`${left[i].padEnd(half + 4)}${text}`));
    lines.push("");
    const view = (0, table_1.buildTable)(snapshot.rows, query);
    const shown = (0, columns_1.fitColumns)(columns, width, query.sort);
    const gap = " ".repeat(columns_1.COLUMN_GAP);
    lines.push(shown.map((id) => (0, columns_1.cell)(columns_1.COLUMNS[id], columns_1.COLUMNS[id].title)).join(gap));
    for (const { row, prefix } of view.rows.slice(0, top)) {
        let line = "";
        for (const id of shown) {
            if (line)
                line += gap;
            if (id !== "command")
                line += (0, columns_1.cell)(columns_1.COLUMNS[id], columns_1.COLUMNS[id].text(row));
            else
                line += prefix + (limit ? (0, command_1.fitCommand)((0, command_1.commandParts)(row.cmd), limit - line.length - prefix.length).join("") : row.cmd);
        }
        lines.push(limit && line.length > limit ? `${line.slice(0, limit - 1)}…` : line.trimEnd());
    }
    if (view.rows.length === 0)
        lines.push("(no matching processes)");
    if (snapshot.error)
        lines.push(`ps failed: ${snapshot.error}`);
    const more = view.rows.length - Math.min(top, view.rows.length);
    const scope = query.app ? `${query.app}: ` : "";
    lines.push(`-- ${scope}${(0, format_1.plural)(view.matched, "process", "processes")} · ${(0, format_1.fmtPct)(view.cpu)} cpu · ${(0, format_1.fmtPct)(view.mem)} mem · ${(0, format_1.fmtSize)(view.rssKb)}${more > 0 ? ` · ${more} more, see --top` : ""} --`);
    return lines.join("\n") + "\n";
}
/** One JSON snapshot of the full view. */
function htopJson(snapshot, { query, top }) {
    const view = (0, table_1.buildTable)(snapshot.rows, query);
    const { at, ...system } = snapshot.system;
    return (JSON.stringify({
        at: new Date(at).toISOString(),
        error: snapshot.error,
        system,
        query: { app: query.app, user: query.user, sort: query.sort, tree: query.tree ?? false },
        matched: { processes: view.matched, cpu: view.cpu, mem: view.mem, rssKb: view.rssKb },
        processes: view.rows.slice(0, top).map(({ row: { startedAt, startTicks, ...row }, depth }) => ({
            ...row,
            startedAt: new Date(startedAt).toISOString(),
            ...(query.tree ? { depth } : {}),
        })),
    }, null, 2) + "\n");
}
