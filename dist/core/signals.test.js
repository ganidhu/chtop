"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const strict_1 = __importDefault(require("node:assert/strict"));
const node_child_process_1 = require("node:child_process");
const node_events_1 = require("node:events");
const node_os_1 = __importDefault(require("node:os"));
const node_test_1 = __importDefault(require("node:test"));
const signals_1 = require("./signals");
const errno = (code) => Object.assign(new Error(code), { code });
async function sleeper() {
    const child = (0, node_child_process_1.spawn)("sleep", ["30"], { stdio: "ignore" });
    await (0, node_events_1.once)(child, "spawn");
    return child;
}
(0, node_test_1.default)("the catalog uses this platform's numbers and covers the standard signals", () => {
    for (const signal of signals_1.SIGNALS)
        strict_1.default.equal(signal.number, node_os_1.default.constants.signals[signal.name]);
    for (const name of ["SIGTERM", "SIGKILL", "SIGHUP", "SIGINT", "SIGSTOP", "SIGCONT", "SIGQUIT", "SIGUSR1", "SIGUSR2"])
        strict_1.default.ok((0, signals_1.findSignal)(name), name);
    strict_1.default.equal(new Set(signals_1.SIGNALS.map((signal) => signal.name)).size, signals_1.SIGNALS.length);
    strict_1.default.equal((0, signals_1.findSignal)("9")?.name, "SIGKILL");
    strict_1.default.equal((0, signals_1.findSignal)("term")?.name, "SIGTERM");
    strict_1.default.equal((0, signals_1.findSignal)("999"), undefined);
});
(0, node_test_1.default)("a batch reports each PID and sends to duplicates once", () => {
    const sent = [];
    const result = (0, signals_1.sendSignal)([10, 11, 12, 10], "SIGTERM", (pid) => {
        if (pid === 11)
            throw errno("EPERM");
        if (pid === 12)
            throw errno("ESRCH");
        sent.push(pid);
    });
    strict_1.default.deepEqual(sent, [10]);
    strict_1.default.deepEqual(result.succeeded, [{ pid: 10, ok: true }]);
    strict_1.default.deepEqual(result.failed.map((entry) => [entry.pid, entry.code]), [[11, "EPERM"], [12, "ESRCH"]]);
    strict_1.default.match(result.failed[0].message, /not permitted/);
});
(0, node_test_1.default)("group and malformed PIDs never reach kill", () => {
    const result = (0, signals_1.sendSignal)([0, -1, 1.5, Number.NaN, 2 ** 40], "SIGKILL", () => strict_1.default.fail("kill was called"));
    strict_1.default.equal(result.failed.length, 5);
    strict_1.default.ok(result.failed.every((entry) => entry.code === "EBADPID"));
});
(0, node_test_1.default)("a real process is signalled, and its exit is reported afterwards", async () => {
    const child = await sleeper();
    const exit = (0, node_events_1.once)(child, "exit");
    strict_1.default.equal((0, signals_1.sendSignal)([child.pid], "SIGTERM").succeeded.length, 1);
    strict_1.default.equal((await exit)[1], "SIGTERM");
    strict_1.default.equal((0, signals_1.sendSignal)([child.pid], "SIGTERM").failed[0].code, "ESRCH");
});
(0, node_test_1.default)("nice values stay whole and in range", () => {
    strict_1.default.deepEqual([-99, -20, 3.4, 19, 50, Number.NaN].map(signals_1.clampNice), [-20, -20, 3, 19, 19, 0]);
});
(0, node_test_1.default)("renice changes a real process and reads the value back", async () => {
    const child = await sleeper();
    try {
        const before = (0, signals_1.readNice)([child.pid]).succeeded[0].nice;
        const target = Math.min(19, before + 5);
        strict_1.default.deepEqual((0, signals_1.renice)([child.pid], target).results, [{ pid: child.pid, ok: true, previous: before, nice: target }]);
    }
    finally {
        child.kill("SIGKILL");
    }
});
(0, node_test_1.default)("renice keeps going past failures and unwraps system error codes", () => {
    const values = new Map([[1, 0], [2, 0], [3, 0]]);
    const result = (0, signals_1.renice)([1, 2, 3], -40, {
        get: (pid) => values.get(pid) ?? 0,
        set: (pid, nice) => {
            if (pid === 2)
                throw Object.assign(new Error("A system error occurred"), { code: "ERR_SYSTEM_ERROR", info: { code: "EACCES" } });
            values.set(pid, nice);
        },
    });
    strict_1.default.deepEqual(result.succeeded.map((entry) => [entry.pid, entry.nice]), [[1, -20], [3, -20]]);
    strict_1.default.equal(result.failed[0].code, "EACCES");
    strict_1.default.match(result.failed[0].message, /root/);
});
