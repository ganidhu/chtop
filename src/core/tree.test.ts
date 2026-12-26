import assert from "node:assert/strict";
import test from "node:test";
import { buildTree, type TreeNode, type TreeOptions } from "./tree";

const node = (pid: number, ppid: number): TreeNode => ({ pid, ppid });
const draw = (rows: TreeNode[], options?: TreeOptions) => buildTree(rows, options).map((line) => `${line.prefix}${line.row.pid}`);

const FAMILY = [node(1, 0), node(10, 1), node(11, 10), node(12, 10), node(20, 1), node(21, 20)];

test("draws branches with the right glyphs", () => {
  assert.deepEqual(draw(FAMILY), ["1", "├─ 10", "│  ├─ 11", "│  └─ 12", "└─ 20", "   └─ 21"]);
});

test("keeps the given order within every group of siblings", () => {
  assert.deepEqual(draw([...FAMILY].reverse()), ["1", "├─ 20", "│  └─ 21", "└─ 10", "   ├─ 12", "   └─ 11"]);
});

test("folding hides everything below and counts it", () => {
  const lines = buildTree(FAMILY, { folded: new Set([10]) });
  assert.deepEqual(lines.map((line) => line.row.pid), [1, 10, 20, 21]);
  assert.equal(lines[1].prefix, "├+ ");
  assert.equal(lines[1].folded, true);
  assert.equal(lines[1].hidden, 2);
});

test("folding a root counts nested children, and folding a leaf does nothing", () => {
  const root = buildTree(FAMILY, { folded: new Set([1]) });
  assert.equal(root.length, 1);
  assert.equal(root[0].hidden, 5);
  assert.equal(root[0].prefix, "+ ");
  const leaf = buildTree(FAMILY, { folded: new Set([21]) });
  assert.equal(leaf.length, FAMILY.length);
  assert.equal(leaf.at(-1)?.folded, false);
});

test("rows without a visible parent are roots", () => {
  assert.deepEqual(draw([node(5, 4), node(6, 5), node(9, 8)]), ["5", "└─ 6", "9"]);
});

test("filtered-out parents are skipped over to the nearest visible ancestor", () => {
  const parents = new Map(FAMILY.map((row) => [row.pid, row.ppid]));
  assert.deepEqual(draw([node(1, 0), node(11, 10), node(21, 20)], { parents }), ["1", "├─ 11", "└─ 21"]);
});

test("a process that is its own parent, and a parent loop, still show once", () => {
  assert.deepEqual(draw([node(0, 0), node(1, 0)]), ["0", "└─ 1"]);
  const loop = buildTree([node(7, 8), node(8, 7)]);
  assert.deepEqual(loop.map((line) => line.row.pid).sort(), [7, 8]);
});

test("very deep chains do not overflow the stack", () => {
  const chain = Array.from({ length: 5000 }, (_, i) => node(i + 1, i));
  assert.equal(buildTree(chain).at(-1)?.depth, 4999);
});
