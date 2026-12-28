"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const strict_1 = __importDefault(require("node:assert/strict"));
const node_child_process_1 = require("node:child_process");
const node_events_1 = require("node:events");
const node_fs_1 = require("node:fs");
const node_os_1 = __importDefault(require("node:os"));
const node_test_1 = __importDefault(require("node:test"));
const inspect_1 = require("./inspect");
const errno = (code) => Object.assign(new Error(code), { code });
const out = (stdout, exitCode = 0) => ({ stdout, stderr: "", exitCode });
const missing = { stdout: "", stderr: "", exitCode: null, failure: "missing-binary" };
function fakeIo(patch) {
    const refuse = async () => {
        throw errno("ENOENT");
    };
    return { platform: "darwin", run: async () => out("", 1), readFile: refuse, readlink: refuse, readdir: refuse, probe: () => { }, ...patch };
}
const TABLE = `    1     0 root   0 Ss   10-01:00:00  0.1  0.2  9000 /sbin/launchd
   50     1 me     0 S       02:00:00  1.0  0.5  8000 /bin/zsh -l
   60    50 me     - R+         00:10 12.5  2.0 90000 node  server.js --port 80
   70    65 me     5 S          00:10  0.0  0.0   100 orphan
   80    81 me     0 S          00:10  0.0  0.0   100 loop a
   81    80 me     0 S          00:10  0.0  0.0   100 loop b
`;
(0, node_test_1.default)("the ps table keeps spacing in commands and unusual nice values", () => {
    const rows = (0, inspect_1.parseDetails)(TABLE);
    strict_1.default.equal(rows.size, 6);
    strict_1.default.equal(rows.get(60)?.command, "node  server.js --port 80");
    strict_1.default.equal(rows.get(60)?.nice, null);
    strict_1.default.equal(rows.get(60)?.cpu, 12.5);
});
(0, node_test_1.default)("ancestry runs from the nearest parent to PID 1 and survives gaps and loops", () => {
    const rows = (0, inspect_1.parseDetails)(TABLE);
    strict_1.default.deepEqual((0, inspect_1.ancestryOf)(60, rows).chain.map((entry) => entry.pid), [50, 1]);
    strict_1.default.equal((0, inspect_1.ancestryOf)(60, rows).complete, true);
    strict_1.default.deepEqual((0, inspect_1.ancestryOf)(1, rows), { chain: [], complete: true });
    strict_1.default.deepEqual((0, inspect_1.ancestryOf)(70, rows), { chain: [], complete: false });
    strict_1.default.deepEqual((0, inspect_1.ancestryOf)(80, rows).chain.map((entry) => entry.pid), [81]);
    strict_1.default.equal((0, inspect_1.ancestryOf)(80, rows).complete, false);
});
(0, node_test_1.default)("macOS overview reads cwd from lsof and passes one ps field per -o", async () => {
    const calls = [];
    const io = fakeIo({
        run: async (command, args) => {
            calls.push([command, ...args]);
            return command === "ps" ? out(TABLE) : out("p60\nfcwd\nn/Users/me/my app\n");
        },
    });
    const result = await (0, inspect_1.readOverview)(60, io);
    strict_1.default.ok(result.ok);
    strict_1.default.deepEqual(result.data.cwd, { ok: true, data: "/Users/me/my app" });
    strict_1.default.equal(result.data.argv, null);
    strict_1.default.ok(calls.flat().every((arg) => !/=,/.test(arg)));
    const gone = await (0, inspect_1.readOverview)(999, io);
    strict_1.default.equal(!gone.ok && gone.reason, "exited");
});
(0, node_test_1.default)("environment parsers keep equals signs and spaces inside values", () => {
    strict_1.default.deepEqual((0, inspect_1.parseEnviron)("A=1\0B=x=y z\0EMPTY=\0junk\0"), [{ name: "A", value: "1" }, { name: "B", value: "x=y z" }, { name: "EMPTY", value: "" }]);
    strict_1.default.deepEqual((0, inspect_1.parsePsEnviron)(" PATH=/bin:/usr/bin NAME=two words LAST=1"), [{ name: "PATH", value: "/bin:/usr/bin" }, { name: "NAME", value: "two words" }, { name: "LAST", value: "1" }]);
});
(0, node_test_1.default)("macOS environment is what ps -E adds after the command line", async () => {
    const io = fakeIo({ run: async (_command, args) => out(args.includes("-E") ? "node a.js X=argument HOME=/Users/me\n" : "node a.js X=argument\n") });
    const result = await (0, inspect_1.readEnvironment)(60, io);
    strict_1.default.deepEqual(result.ok && result.data, [{ name: "HOME", value: "/Users/me" }]);
    const hidden = await (0, inspect_1.readEnvironment)(60, fakeIo({ run: async () => out("/usr/libexec/secd\n") }));
    strict_1.default.equal(!hidden.ok && hidden.reason, "permission");
});
(0, node_test_1.default)("lsof fields become files, with the protocol as a socket's type", () => {
    strict_1.default.deepEqual((0, inspect_1.parseLsof)("p60\nfcwd\na \ntDIR\ns640\nn/tmp\nf3\nau\ntIPv4\nPTCP\nn*:80\n"), [
        { fd: "cwd", access: "", type: "DIR", size: 640, name: "/tmp" },
        { fd: "3", access: "u", type: "TCP", size: null, name: "*:80" },
    ]);
});
(0, node_test_1.default)("open files keep partial answers and explain empty ones", async () => {
    const partial = await (0, inspect_1.readOpenFiles)(60, fakeIo({ run: async () => out("p60\nf1\nn/dev/null\nftxt\nn/proc/60/exe (readlink: Permission denied)\n", 1) }));
    strict_1.default.ok(partial.ok);
    strict_1.default.equal(partial.data.length, 1);
    strict_1.default.match(partial.note ?? "", /1 hidden/);
    const reasonFor = async (io) => {
        const result = await (0, inspect_1.readOpenFiles)(60, fakeIo(io));
        return result.ok ? "ok" : result.reason;
    };
    const probe = (code) => () => {
        throw errno(code);
    };
    strict_1.default.equal(await reasonFor({ probe: probe("ESRCH") }), "exited");
    strict_1.default.equal(await reasonFor({ probe: probe("EPERM") }), "permission");
    strict_1.default.equal(await reasonFor({ run: async () => missing }), "missing-binary");
    strict_1.default.equal(await reasonFor({ run: async () => ({ ...missing, failure: "timeout" }) }), "timeout");
    strict_1.default.equal(await reasonFor({ run: async () => out("p60\nfcwd\nn/proc/60/cwd (readlink: Permission denied)\n", 1) }), "permission");
});
(0, node_test_1.default)("Linux without lsof falls back to /proc and skips closed descriptors", async () => {
    const io = fakeIo({
        platform: "linux",
        run: async () => missing,
        readdir: async () => ["10", "2", "3"],
        readlink: async (file) => {
            if (file.endsWith("/3"))
                throw errno("ENOENT");
            return file.endsWith("/2") ? "/dev/null" : "socket:[99]";
        },
    });
    const result = await (0, inspect_1.readOpenFiles)(60, io);
    strict_1.default.ok(result.ok);
    strict_1.default.deepEqual(result.data.map((file) => [file.fd, file.type]), [["2", "device"], ["10", "socket"]]);
    strict_1.default.match(result.note ?? "", /lsof is not installed/);
});
(0, node_test_1.default)("Linux permission errors are reported as such", async () => {
    const denied = async () => {
        throw errno("EACCES");
    };
    const io = fakeIo({ platform: "linux", readFile: denied, readlink: denied, readdir: denied, run: async () => missing });
    for (const result of await Promise.all([(0, inspect_1.readEnvironment)(1, io), (0, inspect_1.readCwd)(1, io), (0, inspect_1.readOpenFiles)(1, io)]))
        strict_1.default.equal(!result.ok && result.reason, "permission");
});
(0, node_test_1.default)("invalid PIDs are refused before anything runs", async () => {
    const inspector = (0, inspect_1.createInspector)(fakeIo({ run: async () => strict_1.default.fail("ran a command") }));
    for (const pid of [0, -1, 1.5]) {
        for (const result of await Promise.all([inspector.overview(pid), inspector.environment(pid), inspector.openFiles(pid), inspector.sample(pid)]))
            strict_1.default.equal(result.ok, false);
    }
});
(0, node_test_1.default)("a live process can be inspected, and is reported as exited once gone", async () => {
    const cwd = (0, node_fs_1.realpathSync)(node_os_1.default.tmpdir());
    const child = (0, node_child_process_1.spawn)("sleep", ["30"], { cwd, stdio: "ignore", env: { PATH: process.env.PATH, CHTOP_TEST: "a b=c" } });
    await (0, node_events_1.once)(child, "spawn");
    const pid = child.pid;
    try {
        const overview = await (0, inspect_1.readOverview)(pid);
        strict_1.default.ok(overview.ok);
        strict_1.default.equal(overview.data.command, "sleep 30");
        strict_1.default.equal(overview.data.ancestry.chain[0].pid, process.pid);
        if (process.platform === "linux") {
            strict_1.default.deepEqual(overview.data.cwd, { ok: true, data: cwd });
            const env = await (0, inspect_1.readEnvironment)(pid);
            strict_1.default.equal(env.ok && env.data.find((entry) => entry.name === "CHTOP_TEST")?.value, "a b=c");
            const files = await (0, inspect_1.readOpenFiles)(pid);
            strict_1.default.ok(files.ok && files.data.some((file) => file.name === "/dev/null"));
        }
        strict_1.default.equal((await (0, inspect_1.samplePid)(pid)).ok, true);
    }
    finally {
        const exit = (0, node_events_1.once)(child, "exit");
        child.kill("SIGKILL");
        await exit;
    }
    for (const result of await Promise.all([(0, inspect_1.readOverview)(pid), (0, inspect_1.samplePid)(pid)]))
        strict_1.default.equal(!result.ok && result.reason, "exited");
});
(0, node_test_1.default)("history is bounded, restarts on PID reuse and forgets exited processes", () => {
    const history = new inspect_1.ProcessHistory(3, 1000);
    const row = { pid: 5, cpu: 1, mem: 2, rssKb: 3, cmd: "a" };
    for (let at = 0; at < 5; at++)
        history.record([{ ...row, cpu: at }], at);
    strict_1.default.deepEqual(history.get(5).map((sample) => sample.cpu), [2, 3, 4]);
    history.record([{ ...row, cmd: "b" }], 5);
    strict_1.default.equal(history.get(5).length, 1);
    history.record([], 900);
    strict_1.default.equal(history.get(5).length, 1);
    history.record([], 2000);
    strict_1.default.deepEqual(history.get(5), []);
});
