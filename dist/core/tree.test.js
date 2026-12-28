"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const strict_1 = __importDefault(require("node:assert/strict"));
const node_test_1 = __importDefault(require("node:test"));
const tree_1 = require("./tree");
const node = (pid, ppid) => ({ pid, ppid });
const draw = (rows, options) => (0, tree_1.buildTree)(rows, options).map((line) => `${line.prefix}${line.row.pid}`);
const FAMILY = [node(1, 0), node(10, 1), node(11, 10), node(12, 10), node(20, 1), node(21, 20)];
(0, node_test_1.default)("draws branches with the right glyphs", () => {
    strict_1.default.deepEqual(draw(FAMILY), ["1", "├─ 10", "│  ├─ 11", "│  └─ 12", "└─ 20", "   └─ 21"]);
});
(0, node_test_1.default)("keeps the given order within every group of siblings", () => {
    strict_1.default.deepEqual(draw([...FAMILY].reverse()), ["1", "├─ 20", "│  └─ 21", "└─ 10", "   ├─ 12", "   └─ 11"]);
});
(0, node_test_1.default)("folding hides everything below and counts it", () => {
    const lines = (0, tree_1.buildTree)(FAMILY, { folded: new Set([10]) });
    strict_1.default.deepEqual(lines.map((line) => line.row.pid), [1, 10, 20, 21]);
    strict_1.default.equal(lines[1].prefix, "├+ ");
    strict_1.default.equal(lines[1].folded, true);
    strict_1.default.equal(lines[1].hidden, 2);
});
(0, node_test_1.default)("folding a root counts nested children, and folding a leaf does nothing", () => {
    const root = (0, tree_1.buildTree)(FAMILY, { folded: new Set([1]) });
    strict_1.default.equal(root.length, 1);
    strict_1.default.equal(root[0].hidden, 5);
    strict_1.default.equal(root[0].prefix, "+ ");
    const leaf = (0, tree_1.buildTree)(FAMILY, { folded: new Set([21]) });
    strict_1.default.equal(leaf.length, FAMILY.length);
    strict_1.default.equal(leaf.at(-1)?.folded, false);
});
(0, node_test_1.default)("rows without a visible parent are roots", () => {
    strict_1.default.deepEqual(draw([node(5, 4), node(6, 5), node(9, 8)]), ["5", "└─ 6", "9"]);
});
(0, node_test_1.default)("filtered-out parents are skipped over to the nearest visible ancestor", () => {
    const parents = new Map(FAMILY.map((row) => [row.pid, row.ppid]));
    strict_1.default.deepEqual(draw([node(1, 0), node(11, 10), node(21, 20)], { parents }), ["1", "├─ 11", "└─ 21"]);
});
(0, node_test_1.default)("a process that is its own parent, and a parent loop, still show once", () => {
    strict_1.default.deepEqual(draw([node(0, 0), node(1, 0)]), ["0", "└─ 1"]);
    const loop = (0, tree_1.buildTree)([node(7, 8), node(8, 7)]);
    strict_1.default.deepEqual(loop.map((line) => line.row.pid).sort(), [7, 8]);
});
(0, node_test_1.default)("very deep chains do not overflow the stack", () => {
    const chain = Array.from({ length: 5000 }, (_, i) => node(i + 1, i));
    strict_1.default.equal((0, tree_1.buildTree)(chain).at(-1)?.depth, 4999);
});
