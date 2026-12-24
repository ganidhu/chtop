import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { realpathSync } from "node:fs";
import os from "node:os";
import test from "node:test";
import { ancestryOf, createInspector, parseDetails, parseEnviron, parseLsof, parsePsEnviron, ProcessHistory, readCwd, readEnvironment, readOpenFiles, readOverview, samplePid, type CommandOutput, type InspectIo } from "./inspect";

const errno = (code: string) => Object.assign(new Error(code), { code });
const out = (stdout: string, exitCode = 0): CommandOutput => ({ stdout, stderr: "", exitCode });
const missing: CommandOutput = { stdout: "", stderr: "", exitCode: null, failure: "missing-binary" };

function fakeIo(patch: Partial<InspectIo>): InspectIo {
  const refuse = async () => {
    throw errno("ENOENT");
  };
  return { platform: "darwin", run: async () => out("", 1), readFile: refuse, readlink: refuse, readdir: refuse, probe: () => {}, ...patch };
}

const TABLE = `    1     0 root   0 Ss   10-01:00:00  0.1  0.2  9000 /sbin/launchd
   50     1 me     0 S       02:00:00  1.0  0.5  8000 /bin/zsh -l
   60    50 me     - R+         00:10 12.5  2.0 90000 node  server.js --port 80
   70    65 me     5 S          00:10  0.0  0.0   100 orphan
   80    81 me     0 S          00:10  0.0  0.0   100 loop a
   81    80 me     0 S          00:10  0.0  0.0   100 loop b
`;

test("the ps table keeps spacing in commands and unusual nice values", () => {
  const rows = parseDetails(TABLE);
  assert.equal(rows.size, 6);
  assert.equal(rows.get(60)?.command, "node  server.js --port 80");
  assert.equal(rows.get(60)?.nice, null);
  assert.equal(rows.get(60)?.cpu, 12.5);
});

test("ancestry runs from the nearest parent to PID 1 and survives gaps and loops", () => {
  const rows = parseDetails(TABLE);
  assert.deepEqual(ancestryOf(60, rows).chain.map((entry) => entry.pid), [50, 1]);
  assert.equal(ancestryOf(60, rows).complete, true);
  assert.deepEqual(ancestryOf(1, rows), { chain: [], complete: true });
  assert.deepEqual(ancestryOf(70, rows), { chain: [], complete: false });
  assert.deepEqual(ancestryOf(80, rows).chain.map((entry) => entry.pid), [81]);
  assert.equal(ancestryOf(80, rows).complete, false);
});

test("macOS overview reads cwd from lsof and passes one ps field per -o", async () => {
  const calls: string[][] = [];
  const io = fakeIo({
    run: async (command, args) => {
      calls.push([command, ...args]);
      return command === "ps" ? out(TABLE) : out("p60\nfcwd\nn/Users/me/my app\n");
    },
  });
  const result = await readOverview(60, io);
  assert.ok(result.ok);
  assert.deepEqual(result.data.cwd, { ok: true, data: "/Users/me/my app" });
  assert.equal(result.data.argv, null);
  assert.ok(calls.flat().every((arg) => !/=,/.test(arg)));
  const gone = await readOverview(999, io);
  assert.equal(!gone.ok && gone.reason, "exited");
});

test("environment parsers keep equals signs and spaces inside values", () => {
  assert.deepEqual(parseEnviron("A=1\0B=x=y z\0EMPTY=\0junk\0"), [{ name: "A", value: "1" }, { name: "B", value: "x=y z" }, { name: "EMPTY", value: "" }]);
  assert.deepEqual(parsePsEnviron(" PATH=/bin:/usr/bin NAME=two words LAST=1"), [{ name: "PATH", value: "/bin:/usr/bin" }, { name: "NAME", value: "two words" }, { name: "LAST", value: "1" }]);
});

test("macOS environment is what ps -E adds after the command line", async () => {
  const io = fakeIo({ run: async (_command, args) => out(args.includes("-E") ? "node a.js X=argument HOME=/Users/me\n" : "node a.js X=argument\n") });
  const result = await readEnvironment(60, io);
  assert.deepEqual(result.ok && result.data, [{ name: "HOME", value: "/Users/me" }]);
  const hidden = await readEnvironment(60, fakeIo({ run: async () => out("/usr/libexec/secd\n") }));
  assert.equal(!hidden.ok && hidden.reason, "permission");
});

test("lsof fields become files, with the protocol as a socket's type", () => {
  assert.deepEqual(parseLsof("p60\nfcwd\na \ntDIR\ns640\nn/tmp\nf3\nau\ntIPv4\nPTCP\nn*:80\n"), [
    { fd: "cwd", access: "", type: "DIR", size: 640, name: "/tmp" },
    { fd: "3", access: "u", type: "TCP", size: null, name: "*:80" },
  ]);
});

test("open files keep partial answers and explain empty ones", async () => {
  const partial = await readOpenFiles(60, fakeIo({ run: async () => out("p60\nf1\nn/dev/null\nftxt\nn/proc/60/exe (readlink: Permission denied)\n", 1) }));
  assert.ok(partial.ok);
  assert.equal(partial.data.length, 1);
  assert.match(partial.note ?? "", /1 hidden/);
  const reasonFor = async (io: Partial<InspectIo>) => {
    const result = await readOpenFiles(60, fakeIo(io));
    return result.ok ? "ok" : result.reason;
  };
  const probe = (code: string) => () => {
    throw errno(code);
  };
  assert.equal(await reasonFor({ probe: probe("ESRCH") }), "exited");
  assert.equal(await reasonFor({ probe: probe("EPERM") }), "permission");
  assert.equal(await reasonFor({ run: async () => missing }), "missing-binary");
  assert.equal(await reasonFor({ run: async () => ({ ...missing, failure: "timeout" }) }), "timeout");
  assert.equal(await reasonFor({ run: async () => out("p60\nfcwd\nn/proc/60/cwd (readlink: Permission denied)\n", 1) }), "permission");
});

test("Linux without lsof falls back to /proc and skips closed descriptors", async () => {
  const io = fakeIo({
    platform: "linux",
    run: async () => missing,
    readdir: async () => ["10", "2", "3"],
    readlink: async (file) => {
      if (file.endsWith("/3")) throw errno("ENOENT");
      return file.endsWith("/2") ? "/dev/null" : "socket:[99]";
    },
  });
  const result = await readOpenFiles(60, io);
  assert.ok(result.ok);
  assert.deepEqual(result.data.map((file) => [file.fd, file.type]), [["2", "device"], ["10", "socket"]]);
  assert.match(result.note ?? "", /lsof is not installed/);
});

test("Linux permission errors are reported as such", async () => {
  const denied = async () => {
    throw errno("EACCES");
  };
  const io = fakeIo({ platform: "linux", readFile: denied, readlink: denied, readdir: denied, run: async () => missing });
  for (const result of await Promise.all([readEnvironment(1, io), readCwd(1, io), readOpenFiles(1, io)])) assert.equal(!result.ok && result.reason, "permission");
});

test("invalid PIDs are refused before anything runs", async () => {
  const inspector = createInspector(fakeIo({ run: async () => assert.fail("ran a command") }));
  for (const pid of [0, -1, 1.5]) {
    for (const result of await Promise.all([inspector.overview(pid), inspector.environment(pid), inspector.openFiles(pid), inspector.sample(pid)])) assert.equal(result.ok, false);
  }
});

test("a live process can be inspected, and is reported as exited once gone", async () => {
  const cwd = realpathSync(os.tmpdir());
  const child = spawn("sleep", ["30"], { cwd, stdio: "ignore", env: { PATH: process.env.PATH, CHTOP_TEST: "a b=c" } });
  await once(child, "spawn");
  const pid = child.pid as number;
  try {
    const overview = await readOverview(pid);
    assert.ok(overview.ok);
    assert.equal(overview.data.command, "sleep 30");
    assert.equal(overview.data.ancestry.chain[0].pid, process.pid);
    if (process.platform === "linux") {
      assert.deepEqual(overview.data.cwd, { ok: true, data: cwd });
      const env = await readEnvironment(pid);
      assert.equal(env.ok && env.data.find((entry) => entry.name === "CHTOP_TEST")?.value, "a b=c");
      const files = await readOpenFiles(pid);
      assert.ok(files.ok && files.data.some((file) => file.name === "/dev/null"));
    }
    assert.equal((await samplePid(pid)).ok, true);
  } finally {
    const exit = once(child, "exit");
    child.kill("SIGKILL");
    await exit;
  }
  for (const result of await Promise.all([readOverview(pid), samplePid(pid)])) assert.equal(!result.ok && result.reason, "exited");
});

test("history is bounded, restarts on PID reuse and forgets exited processes", () => {
  const history = new ProcessHistory(3, 1000);
  const row = { pid: 5, cpu: 1, mem: 2, rssKb: 3, cmd: "a" };
  for (let at = 0; at < 5; at++) history.record([{ ...row, cpu: at }], at);
  assert.deepEqual(history.get(5).map((sample) => sample.cpu), [2, 3, 4]);
  history.record([{ ...row, cmd: "b" }], 5);
  assert.equal(history.get(5).length, 1);
  history.record([], 900);
  assert.equal(history.get(5).length, 1);
  history.record([], 2000);
  assert.deepEqual(history.get(5), []);
});
