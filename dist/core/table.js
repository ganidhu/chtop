"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.matchesText = matchesText;
exports.buildTable = buildTable;
exports.listUsers = listUsers;
const processes_1 = require("./processes");
const tree_1 = require("./tree");
function matchesText(row, filter) {
    const words = filter.toLowerCase().split("|").filter(Boolean);
    if (words.length === 0)
        return true;
    const cmd = row.cmd.toLowerCase();
    return words.some((word) => cmd.includes(word));
}
/** Filters, sorts and arranges a process table for display. */
function buildTable(all, query) {
    const app = query.app?.trim().toLowerCase();
    const matched = all.filter((row) => !(query.hideKernelThreads && row.kernel) &&
        (!query.user || row.user === query.user) &&
        (!app || (0, processes_1.matchApp)(row.cmd, app) !== null) &&
        (!query.filter || matchesText(row, query.filter)));
    const sorted = (0, processes_1.sortRows)(matched, query.sort, query.invert);
    const rows = query.tree
        ? (0, tree_1.buildTree)(sorted, { folded: query.folded, parents: new Map(all.map((row) => [row.pid, row.ppid])) })
        : sorted.map((row) => ({ row, depth: 0, prefix: "", parent: false, folded: false, hidden: 0 }));
    const sum = (key) => matched.reduce((total, row) => total + row[key], 0);
    return { rows, matched: matched.length, cpu: sum("cpu"), mem: sum("mem"), rssKb: sum("rssKb") };
}
/** Everyone who owns a process, busiest owner first. */
function listUsers(rows) {
    const counts = new Map();
    for (const row of rows)
        counts.set(row.user, (counts.get(row.user) ?? 0) + 1);
    return [...counts].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([user]) => user);
}
