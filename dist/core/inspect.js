"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ProcessHistory = exports.HISTORY_CAPACITY = exports.systemIo = void 0;
exports.parseDetails = parseDetails;
exports.ancestryOf = ancestryOf;
exports.readOverview = readOverview;
exports.readCwd = readCwd;
exports.parseEnviron = parseEnviron;
exports.parsePsEnviron = parsePsEnviron;
exports.readEnvironment = readEnvironment;
exports.parseLsof = parseLsof;
exports.readOpenFiles = readOpenFiles;
exports.samplePid = samplePid;
exports.appendSample = appendSample;
exports.createInspector = createInspector;
const node_child_process_1 = require("node:child_process");
const promises_1 = require("node:fs/promises");
const COMMAND_TIMEOUT_MS = 8000;
exports.systemIo = {
    platform: process.platform,
    run: (command, args) => new Promise((resolve) => {
        (0, node_child_process_1.execFile)(command, args, { maxBuffer: 32 << 20, timeout: COMMAND_TIMEOUT_MS, env: { ...process.env, LC_ALL: "C" } }, (error, stdout, stderr) => {
            if (!error)
                return resolve({ stdout, stderr, exitCode: 0 });
            if (error.code === "ENOENT")
                return resolve({ stdout, stderr, exitCode: null, failure: "missing-binary" });
            if (typeof error.code === "number")
                return resolve({ stdout, stderr, exitCode: error.code });
            resolve({ stdout, stderr: stderr || error.message, exitCode: null, failure: error.killed && error.code == null ? "timeout" : "failed" });
        });
    }),
    readFile: (path) => (0, promises_1.readFile)(path, "utf8"),
    readlink: (path) => (0, promises_1.readlink)(path),
    readdir: (path) => (0, promises_1.readdir)(path),
    probe: (pid) => void process.kill(pid, 0),
};
const fail = (reason, message) => ({ ok: false, reason, message });
const exited = (pid) => fail("exited", `process ${pid} is no longer running`);
const validPid = (pid) => Number.isInteger(pid) && pid > 0;
const invalid = (pid) => fail("unavailable", `${pid} is not a valid process id`);
function errorLookup(error, pid, what) {
    const code = error?.code;
    if (code === "ENOENT" || code === "ESRCH")
        return exited(pid);
    if (code === "EACCES" || code === "EPERM")
        return fail("permission", `not permitted to read the ${what} of process ${pid}`);
    return fail("unavailable", `could not read the ${what}: ${error instanceof Error ? error.message : String(error)}`);
}
function commandFailure(output, command) {
    if (output.failure === "missing-binary")
        return fail("missing-binary", `${command} is not installed`);
    if (output.failure === "timeout")
        return fail("timeout", `${command} took too long to answer`);
    if (output.failure)
        return fail("unavailable", output.stderr.trim() || `${command} failed`);
    return null;
}
/** Why a command gave no answer for a PID: gone, someone else's, or neither. */
function silence(io, pid, what) {
    try {
        io.probe(pid);
    }
    catch (error) {
        return errorLookup(error, pid, what);
    }
    return fail("unavailable", `the system did not report the ${what} of process ${pid}`);
}
// One -o per field: on macOS "pid=,ppid=" would be read as a single header.
const TABLE_ARGS = ["-ww", "-ax", ...["pid", "ppid", "user", "nice", "stat", "etime", "pcpu", "pmem", "rss", "command"].flatMap((field) => ["-o", `${field}=`])];
function parseDetails(text) {
    const rows = new Map();
    for (const line of text.split("\n")) {
        const match = line.match(/^\s*(\d+)\s+(\d+)\s+(\S+)\s+(\S+)\s+(\S+)\s+(\S+)\s+(\S+)\s+(\S+)\s+(\d+)\s*(.*)$/);
        if (!match)
            continue;
        const number = (value) => {
            const parsed = Number(value);
            return Number.isFinite(parsed) ? parsed : 0;
        };
        const pid = Number(match[1]);
        rows.set(pid, {
            pid,
            ppid: Number(match[2]),
            user: match[3],
            nice: /^-?\d+$/.test(match[4]) ? Number(match[4]) : null,
            state: match[5],
            elapsed: match[6],
            cpu: number(match[7]),
            mem: number(match[8]),
            rssKb: Number(match[9]),
            command: match[10].trimEnd(),
        });
    }
    return rows;
}
function ancestryOf(pid, table) {
    const chain = [];
    const seen = new Set([pid]);
    let current = table.get(pid);
    while (current && current.pid !== 1 && current.ppid !== 0) {
        const parent = table.get(current.ppid);
        if (!parent || seen.has(parent.pid))
            return { chain, complete: false };
        seen.add(parent.pid);
        chain.push(parent);
        current = parent;
    }
    return { chain, complete: current !== undefined };
}
async function readOverview(pid, io = exports.systemIo) {
    if (!validPid(pid))
        return invalid(pid);
    const [table, argv, cwd] = await Promise.all([io.run("ps", TABLE_ARGS), readArgv(pid, io), readCwd(pid, io)]);
    const failed = commandFailure(table, "ps");
    if (failed)
        return failed;
    const rows = parseDetails(table.stdout);
    if (rows.size === 0)
        return fail("unavailable", table.stderr.trim() || "ps returned no processes");
    const details = rows.get(pid);
    if (!details)
        return exited(pid);
    return { ok: true, data: { details, command: argv?.join(" ") || details.command, argv, cwd, ancestry: ancestryOf(pid, rows) } };
}
async function readArgv(pid, io) {
    if (io.platform !== "linux")
        return null;
    try {
        const text = await io.readFile(`/proc/${pid}/cmdline`);
        // Kernel threads have an empty command line.
        return text ? text.replace(/\0+$/, "").split("\0") : null;
    }
    catch {
        return null;
    }
}
async function readCwd(pid, io = exports.systemIo) {
    if (!validPid(pid))
        return invalid(pid);
    if (io.platform === "linux") {
        try {
            return { ok: true, data: await io.readlink(`/proc/${pid}/cwd`) };
        }
        catch (error) {
            return errorLookup(error, pid, "working directory");
        }
    }
    const output = await io.run("lsof", ["-n", "-P", "-w", "-a", "-d", "cwd", "-p", String(pid), "-F", "fn"]);
    const failed = commandFailure(output, "lsof");
    if (failed)
        return failed;
    const found = parseLsof(output.stdout).find((file) => file.fd === "cwd" && file.name);
    return found ? { ok: true, data: found.name } : silence(io, pid, "working directory");
}
/** NUL separated NAME=value entries, as in /proc/<pid>/environ. */
function parseEnviron(text) {
    return text
        .split("\0")
        .filter((entry) => entry.indexOf("=") > 0)
        .map(splitVar);
}
/**
 * The environment part of BSD ps -E output. ps joins entries with spaces, so a
 * value holding " NAME=" is read as two variables; ps offers no way to tell.
 */
function parsePsEnviron(text) {
    return text
        .trim()
        .split(/\s+(?=[A-Za-z_][A-Za-z0-9_.]*=)/)
        .filter((entry) => /^[A-Za-z_][A-Za-z0-9_.]*=/.test(entry))
        .map(splitVar);
}
function splitVar(entry) {
    const at = entry.indexOf("=");
    return { name: entry.slice(0, at), value: entry.slice(at + 1) };
}
const byName = (a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
async function readEnvironment(pid, io = exports.systemIo) {
    if (!validPid(pid))
        return invalid(pid);
    if (io.platform === "linux") {
        try {
            return { ok: true, data: parseEnviron(await io.readFile(`/proc/${pid}/environ`)).sort(byName) };
        }
        catch (error) {
            return errorLookup(error, pid, "environment");
        }
    }
    const base = ["-ww", "-o", "command=", "-p", String(pid)];
    const [plain, full] = await Promise.all([io.run("ps", base), io.run("ps", ["-E", ...base])]);
    const failed = commandFailure(plain, "ps") ?? commandFailure(full, "ps");
    if (failed)
        return failed;
    const command = plain.stdout.trim();
    const withEnv = full.stdout.trim();
    if (!command || !withEnv)
        return silence(io, pid, "environment");
    if (!withEnv.startsWith(command))
        return fail("unavailable", "the command line changed while it was being read, try again");
    const vars = parsePsEnviron(withEnv.slice(command.length)).sort(byName);
    // macOS drops the environment silently for other users and protected apps.
    if (vars.length === 0)
        return fail("permission", `macOS did not share the environment of process ${pid}`);
    return { ok: true, data: vars, note: "values containing NAME= may be split" };
}
/** Field output of lsof -F: one field per line, each file starting at its f line. */
function parseLsof(text) {
    const files = [];
    let file;
    for (const line of text.split("\n")) {
        const value = line.slice(1);
        if (line[0] === "p")
            file = undefined;
        else if (line[0] === "f")
            files.push((file = { fd: value.trim(), access: "", type: "", size: null, name: "" }));
        else if (!file)
            continue;
        else if (line[0] === "a")
            file.access = value === "r" || value === "w" || value === "u" ? value : "";
        else if (line[0] === "t")
            file.type = value;
        else if (line[0] === "s")
            file.size = /^\d+$/.test(value) ? Number(value) : null;
        else if (line[0] === "P")
            file.type = value;
        else if (line[0] === "n")
            file.name = value;
    }
    return files;
}
async function readOpenFiles(pid, io = exports.systemIo) {
    if (!validPid(pid))
        return invalid(pid);
    const output = await io.run("lsof", ["-n", "-P", "-w", "-p", String(pid), "-F", "fatsPn"]);
    if (output.failure === "missing-binary" && io.platform === "linux")
        return readProcFds(pid, io);
    const failed = commandFailure(output, "lsof");
    if (failed)
        return failed;
    const files = parseLsof(output.stdout);
    // lsof exits 1 for partial answers too, so the rows decide, not the status.
    if (files.length === 0)
        return silence(io, pid, "open files");
    const readable = files.filter((file) => !/permission denied/i.test(file.name));
    if (readable.length === 0)
        return fail("permission", `not permitted to read the open files of process ${pid}`);
    const hidden = files.length - readable.length;
    return { ok: true, data: readable, ...(hidden > 0 ? { note: `${hidden} hidden by permissions` } : {}) };
}
/** Without lsof, Linux still lists descriptors and what they point at. */
async function readProcFds(pid, io) {
    const dir = `/proc/${pid}/fd`;
    let fds;
    try {
        fds = await io.readdir(dir);
    }
    catch (error) {
        return errorLookup(error, pid, "open files");
    }
    const files = await Promise.all(fds.map(async (fd) => {
        try {
            const name = await io.readlink(`${dir}/${fd}`);
            const type = name.match(/^(socket|pipe|anon_inode):/)?.[1] ?? (name.startsWith("/dev/") ? "device" : "file");
            return { fd, access: "", type, size: null, name };
        }
        catch {
            // Closed between listing and reading.
            return null;
        }
    }));
    return {
        ok: true,
        data: files.filter((file) => file !== null).sort((a, b) => Number(a.fd) - Number(b.fd)),
        note: "lsof is not installed, showing descriptors only",
    };
}
/** One CPU and memory reading for a single PID. */
async function samplePid(pid, io = exports.systemIo) {
    if (!validPid(pid))
        return invalid(pid);
    const output = await io.run("ps", ["-o", "pcpu=", "-o", "pmem=", "-o", "rss=", "-p", String(pid)]);
    const failed = commandFailure(output, "ps");
    if (failed)
        return failed;
    const values = output.stdout.trim().split(/\s+/).map(Number);
    if (values.length !== 3 || !values.every(Number.isFinite))
        return exited(pid);
    return { ok: true, data: { at: Date.now(), cpu: values[0], mem: values[1], rssKb: values[2] } };
}
exports.HISTORY_CAPACITY = 120;
function appendSample(samples, sample, capacity = exports.HISTORY_CAPACITY) {
    return [...samples, sample].slice(-capacity);
}
/** Timelines for every process, fed from each table refresh. */
class ProcessHistory {
    capacity;
    retainMs;
    entries = new Map();
    constructor(capacity = exports.HISTORY_CAPACITY, 
    /** How long an exited process stays readable. */
    retainMs = 60_000) {
        this.capacity = capacity;
        this.retainMs = retainMs;
    }
    record(rows, at = Date.now()) {
        for (const row of rows) {
            const known = this.entries.get(row.pid);
            const samples = known && known.cmd === row.cmd ? known.samples : [];
            this.entries.set(row.pid, { cmd: row.cmd, seenAt: at, samples: appendSample(samples, { at, cpu: row.cpu, mem: row.mem, rssKb: row.rssKb }, this.capacity) });
        }
        for (const [pid, entry] of this.entries)
            if (at - entry.seenAt > this.retainMs)
                this.entries.delete(pid);
    }
    /** Oldest first. The array changes identity only when a sample is added. */
    get(pid) {
        return this.entries.get(pid)?.samples ?? NONE;
    }
}
exports.ProcessHistory = ProcessHistory;
const NONE = [];
function createInspector(io = exports.systemIo) {
    return {
        overview: (pid) => readOverview(pid, io),
        environment: (pid) => readEnvironment(pid, io),
        openFiles: (pid) => readOpenFiles(pid, io),
        sample: (pid) => samplePid(pid, io),
    };
}
