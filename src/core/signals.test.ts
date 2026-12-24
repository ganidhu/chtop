import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import os from "node:os";
import test from "node:test";
import { clampNice, findSignal, readNice, renice, sendSignal, SIGNALS } from "./signals";

const errno = (code: string) => Object.assign(new Error(code), { code });

async function sleeper(): Promise<ChildProcess & { pid: number }> {
  const child = spawn("sleep", ["30"], { stdio: "ignore" });
  await once(child, "spawn");
  return child as ChildProcess & { pid: number };
}

test("the catalog uses this platform's numbers and covers the standard signals", () => {
  for (const signal of SIGNALS) assert.equal(signal.number, os.constants.signals[signal.name]);
  for (const name of ["SIGTERM", "SIGKILL", "SIGHUP", "SIGINT", "SIGSTOP", "SIGCONT", "SIGQUIT", "SIGUSR1", "SIGUSR2"]) assert.ok(findSignal(name), name);
  assert.equal(new Set(SIGNALS.map((signal) => signal.name)).size, SIGNALS.length);
  assert.equal(findSignal("9")?.name, "SIGKILL");
  assert.equal(findSignal("term")?.name, "SIGTERM");
  assert.equal(findSignal("999"), undefined);
});

test("a batch reports each PID and sends to duplicates once", () => {
  const sent: number[] = [];
  const result = sendSignal([10, 11, 12, 10], "SIGTERM", (pid) => {
    if (pid === 11) throw errno("EPERM");
    if (pid === 12) throw errno("ESRCH");
    sent.push(pid);
  });
  assert.deepEqual(sent, [10]);
  assert.deepEqual(result.succeeded, [{ pid: 10, ok: true }]);
  assert.deepEqual(result.failed.map((entry) => [entry.pid, entry.code]), [[11, "EPERM"], [12, "ESRCH"]]);
  assert.match(result.failed[0].message, /not permitted/);
});

test("group and malformed PIDs never reach kill", () => {
  const result = sendSignal([0, -1, 1.5, Number.NaN, 2 ** 40], "SIGKILL", () => assert.fail("kill was called"));
  assert.equal(result.failed.length, 5);
  assert.ok(result.failed.every((entry) => entry.code === "EBADPID"));
});

test("a real process is signalled, and its exit is reported afterwards", async () => {
  const child = await sleeper();
  const exit = once(child, "exit");
  assert.equal(sendSignal([child.pid], "SIGTERM").succeeded.length, 1);
  assert.equal((await exit)[1], "SIGTERM");
  assert.equal(sendSignal([child.pid], "SIGTERM").failed[0].code, "ESRCH");
});

test("nice values stay whole and in range", () => {
  assert.deepEqual([-99, -20, 3.4, 19, 50, Number.NaN].map(clampNice), [-20, -20, 3, 19, 19, 0]);
});

test("renice changes a real process and reads the value back", async () => {
  const child = await sleeper();
  try {
    const before = readNice([child.pid]).succeeded[0].nice;
    const target = Math.min(19, before + 5);
    assert.deepEqual(renice([child.pid], target).results, [{ pid: child.pid, ok: true, previous: before, nice: target }]);
  } finally {
    child.kill("SIGKILL");
  }
});

test("renice keeps going past failures and unwraps system error codes", () => {
  const values = new Map([[1, 0], [2, 0], [3, 0]]);
  const result = renice([1, 2, 3], -40, {
    get: (pid) => values.get(pid) ?? 0,
    set: (pid, nice) => {
      if (pid === 2) throw Object.assign(new Error("A system error occurred"), { code: "ERR_SYSTEM_ERROR", info: { code: "EACCES" } });
      values.set(pid, nice);
    },
  });
  assert.deepEqual(result.succeeded.map((entry) => [entry.pid, entry.nice]), [[1, -20], [3, -20]]);
  assert.equal(result.failed[0].code, "EACCES");
  assert.match(result.failed[0].message, /root/);
});
