import assert from "node:assert/strict";
import test from "node:test";
import { snapshotJson } from "./plain";
import type { CompareSnapshot } from "./processes";

test("JSON snapshots sort and limit top processes", () => {
  const snapshot: CompareSnapshot = {
    at: 0,
    groups: [
      {
        query: "a",
        procs: [
          { pid: 1, cpu: 10, mem: 1, rssKb: 100, name: "busy", cmd: "a" },
          { pid: 2, cpu: 1, mem: 1, rssKb: 900, name: "large", cmd: "a" },
        ],
        cpu: 11,
        mem: 2,
        rssKb: 1000,
      },
      { query: "b", procs: [], cpu: 0, mem: 0, rssKb: 0 },
    ],
  };
  const parsed = JSON.parse(snapshotJson(snapshot, "rss", 1));
  assert.equal(parsed.apps[0].top.length, 1);
  assert.equal(parsed.apps[0].top[0].pid, 2);
});
