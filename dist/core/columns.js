"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.COLUMN_GAP = exports.COLUMNS = void 0;
exports.defaultColumns = defaultColumns;
exports.fitColumns = fitColumns;
exports.cell = cell;
const format_1 = require("./format");
const none = "-";
exports.COLUMNS = {
    pid: { id: "pid", title: "pid", width: 7, align: "right", text: (row) => String(row.pid) },
    ppid: { id: "ppid", title: "ppid", width: 7, align: "right", text: (row) => String(row.ppid) },
    user: { id: "user", title: "user", width: 10, align: "left", text: (row) => row.user },
    priority: { id: "priority", title: "pri", width: 3, align: "right", text: (row) => (row.pri === null || row.pri <= -100 ? "rt" : String(row.pri)) },
    nice: { id: "nice", title: "ni", width: 3, align: "right", text: (row) => (row.ni === null ? none : String(row.ni)) },
    virt: { id: "virt", title: "virt", width: 5, align: "right", text: (row) => (0, format_1.fmtSize)(row.virtKb) },
    res: { id: "res", title: "res", width: 5, align: "right", text: (row) => (0, format_1.fmtSize)(row.rssKb) },
    shr: { id: "shr", title: "shr", width: 5, align: "right", text: (row) => (row.shrKb === null ? none : (0, format_1.fmtSize)(row.shrKb)) },
    state: { id: "state", title: "s", width: 1, align: "left", text: (row) => row.state },
    cpu: { id: "cpu", title: "cpu%", width: 5, align: "right", text: (row) => row.cpu.toFixed(1) },
    mem: { id: "mem", title: "mem%", width: 4, align: "right", text: (row) => row.mem.toFixed(1) },
    time: { id: "time", title: "time+", width: 8, align: "right", text: (row) => (0, format_1.fmtCpuTime)(row.timeSec) },
    threads: { id: "threads", title: "thr", width: 4, align: "right", text: (row) => (row.threads === null ? none : String(row.threads)) },
    started: { id: "started", title: "start", width: 5, align: "right", text: (row) => (0, format_1.fmtStarted)(row.startedAt) },
    command: { id: "command", title: "command", width: 0, align: "left", text: (row) => row.cmd },
};
/** htop's own column order. macOS has no shared memory figure, so it goes without that column. */
function defaultColumns(platform = process.platform) {
    const all = ["pid", "user", "priority", "nice", "virt", "res", "shr", "state", "cpu", "mem", "time", "command"];
    return platform === "darwin" ? all.filter((id) => id !== "shr") : all;
}
/** Characters between columns. */
exports.COLUMN_GAP = 2;
/** What to give up first when the terminal is narrow. */
const DROP_ORDER = ["threads", "started", "ppid", "shr", "priority", "nice", "virt", "time", "state", "user", "res", "mem"];
/** Drops the least important columns until the command column has room to be useful. */
function fitColumns(ids, width, keep, minCommand = 24) {
    const kept = [...ids];
    const used = () => kept.reduce((sum, id) => sum + exports.COLUMNS[id].width + exports.COLUMN_GAP, 0);
    for (const id of DROP_ORDER) {
        if (used() + minCommand <= width)
            break;
        const at = kept.indexOf(id);
        // The sorted column stays, or the order of the rows would look random.
        if (at >= 0 && id !== keep)
            kept.splice(at, 1);
    }
    return kept;
}
/** A column's text for one row, cut and padded to the column's width. */
function cell(column, text) {
    if (column.width === 0)
        return text;
    const cut = text.length > column.width ? `${text.slice(0, column.width - 1)}…` : text;
    return column.align === "right" ? cut.padStart(column.width) : cut.padEnd(column.width);
}
