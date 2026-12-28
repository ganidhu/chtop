"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const strict_1 = __importDefault(require("node:assert/strict"));
const node_test_1 = __importDefault(require("node:test"));
const plain_1 = require("./plain");
(0, node_test_1.default)("JSON snapshots sort and limit top processes", () => {
    const snapshot = {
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
    const parsed = JSON.parse((0, plain_1.snapshotJson)(snapshot, "rss", 1));
    strict_1.default.equal(parsed.apps[0].top.length, 1);
    strict_1.default.equal(parsed.apps[0].top[0].pid, 2);
});
