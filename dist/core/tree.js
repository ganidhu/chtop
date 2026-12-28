"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.buildTree = buildTree;
/**
 * Arranges rows into parent-child order. Siblings keep the order they came in,
 * so sorting the table first sorts every level of the tree.
 */
function buildTree(rows, options = {}) {
    const { folded = new Set(), parents } = options;
    const present = new Set(rows.map((row) => row.pid));
    const children = new Map();
    const roots = [];
    for (const row of rows) {
        const parent = visibleParent(row, present, parents);
        if (parent === null) {
            roots.push(row);
            continue;
        }
        const siblings = children.get(parent);
        if (siblings)
            siblings.push(row);
        else
            children.set(parent, [row]);
    }
    const out = [];
    const seen = new Set();
    const visit = (start) => {
        // An explicit stack: fork chains can be deeper than the call stack.
        const stack = start.map((row) => ({ row, depth: 0, indent: "", last: true })).reverse();
        while (stack.length > 0) {
            const { row, depth, indent, last } = stack.pop();
            if (seen.has(row.pid))
                continue;
            seen.add(row.pid);
            const kids = children.get(row.pid) ?? [];
            const isFolded = kids.length > 0 && folded.has(row.pid);
            const branch = isFolded ? "+ " : "─ ";
            out.push({
                row,
                depth,
                prefix: depth === 0 ? (isFolded ? "+ " : "") : `${indent}${last ? "└" : "├"}${branch}`,
                parent: kids.length > 0,
                folded: isFolded,
                hidden: isFolded ? markBelow(row.pid, children, seen) : 0,
            });
            if (isFolded)
                continue;
            const nextIndent = depth === 0 ? "" : `${indent}${last ? "   " : "│  "}`;
            for (let i = kids.length - 1; i >= 0; i--) {
                stack.push({ row: kids[i], depth: depth + 1, indent: nextIndent, last: i === kids.length - 1 });
            }
        }
    };
    visit(roots);
    // Pids are reused, so a snapshot can in theory contain a parent loop. It has
    // no root; start from its first row instead of losing it.
    for (const row of rows)
        if (!seen.has(row.pid))
            visit([row]);
    return out;
}
function visibleParent(row, present, parents) {
    const passed = new Set([row.pid]);
    let parent = row.ppid;
    while (parent !== undefined && !passed.has(parent)) {
        if (present.has(parent))
            return parent;
        passed.add(parent);
        parent = parents?.get(parent);
    }
    return null;
}
/** Marks everything below pid as handled and returns how many rows that was. */
function markBelow(pid, children, seen) {
    let count = 0;
    const queue = [...(children.get(pid) ?? [])];
    while (queue.length > 0) {
        const row = queue.pop();
        if (seen.has(row.pid))
            continue;
        seen.add(row.pid);
        count++;
        queue.push(...(children.get(row.pid) ?? []));
    }
    return count;
}
