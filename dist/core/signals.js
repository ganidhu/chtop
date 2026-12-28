"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.NICE_MAX = exports.NICE_MIN = exports.SIGNALS = void 0;
exports.findSignal = findSignal;
exports.sendSignal = sendSignal;
exports.clampNice = clampNice;
exports.readNice = readNice;
exports.renice = renice;
const node_os_1 = __importDefault(require("node:os"));
const CATALOG = [
    ["SIGTERM", "ask the process to exit cleanly", true],
    ["SIGKILL", "end it now, no cleanup, cannot be caught", true],
    ["SIGINT", "interrupt, same as ctrl-c", true],
    ["SIGHUP", "terminal hangup, many daemons reload", true],
    ["SIGQUIT", "quit and dump core", true],
    ["SIGSTOP", "freeze it, cannot be caught", true],
    ["SIGCONT", "resume a stopped process", false],
    ["SIGTSTP", "stop from the terminal, same as ctrl-z", true],
    ["SIGUSR1", "application defined 1, fatal if unhandled", true],
    ["SIGUSR2", "application defined 2, fatal if unhandled", true],
    ["SIGABRT", "abort and dump core", true],
    ["SIGALRM", "alarm timer expired", true],
    ["SIGPIPE", "write to a closed pipe", true],
    ["SIGCHLD", "child stopped or exited", false],
    ["SIGTTIN", "background read from the terminal", true],
    ["SIGTTOU", "background write to the terminal", true],
    ["SIGURG", "urgent data on a socket", false],
    ["SIGWINCH", "terminal window changed size", false],
    ["SIGIO", "input or output is possible", true],
    ["SIGXCPU", "CPU time limit exceeded", true],
    ["SIGXFSZ", "file size limit exceeded", true],
    ["SIGVTALRM", "virtual timer expired", true],
    ["SIGPROF", "profiling timer expired", true],
    ["SIGTRAP", "trace or breakpoint trap", true],
    ["SIGILL", "illegal instruction", true],
    ["SIGFPE", "arithmetic error", true],
    ["SIGBUS", "bad memory alignment or mapping", true],
    ["SIGSEGV", "invalid memory access", true],
    ["SIGSYS", "bad system call", true],
];
/** Every signal this platform supports, most used first. */
exports.SIGNALS = CATALOG.flatMap(([name, description, destructive]) => {
    const number = node_os_1.default.constants.signals[name];
    return number === undefined ? [] : [{ name, number, description, destructive }];
});
function findSignal(nameOrNumber) {
    const text = String(nameOrNumber).trim().toUpperCase();
    if (/^\d+$/.test(text))
        return exports.SIGNALS.find((signal) => signal.number === Number(text));
    return exports.SIGNALS.find((signal) => signal.name === text || signal.name === `SIG${text}`);
}
function describe(code, fallback) {
    switch (code) {
        case "EPERM":
            return "not permitted, the process belongs to another user or is protected";
        case "EACCES":
            return "not permitted, lowering a nice value needs root";
        case "ESRCH":
            return "no such process, it already exited";
        case "EINVAL":
            return "not supported on this system";
        default:
            return fallback;
    }
}
function failure(pid, error) {
    const err = error;
    // os.setPriority wraps errno in a SystemError and keeps the real code in info.
    const code = err?.info?.code ?? err?.code ?? "UNKNOWN";
    return { pid, ok: false, code, message: describe(code, error instanceof Error ? error.message : String(error)) };
}
function batch(pids, run) {
    const results = [...new Set(pids)].map((pid) => {
        // 0 and negative PIDs address whole process groups, never a single row.
        if (!Number.isInteger(pid) || pid <= 0 || pid > 0x7fffffff)
            return { pid, ok: false, code: "EBADPID", message: "not a valid process id" };
        try {
            return run(pid);
        }
        catch (error) {
            return failure(pid, error);
        }
    });
    return {
        results,
        succeeded: results.filter((result) => result.ok),
        failed: results.filter((result) => !result.ok),
    };
}
/** Sends one signal to each PID. Failures are reported per PID and never thrown. */
function sendSignal(pids, signal, kill = (pid, name) => process.kill(pid, name)) {
    return batch(pids, (pid) => {
        kill(pid, signal);
        return { pid, ok: true };
    });
}
exports.NICE_MIN = -20;
exports.NICE_MAX = 19;
function clampNice(value) {
    if (!Number.isFinite(value))
        return 0;
    return Math.max(exports.NICE_MIN, Math.min(exports.NICE_MAX, Math.round(value))) || 0;
}
const systemPriority = {
    get: (pid) => node_os_1.default.getPriority(pid),
    set: (pid, nice) => node_os_1.default.setPriority(pid, nice),
};
function readNice(pids, api = systemPriority) {
    return batch(pids, (pid) => ({ pid, ok: true, nice: api.get(pid) }));
}
/** Sets an absolute nice value on each PID. Failures are reported per PID and never thrown. */
function renice(pids, nice, api = systemPriority) {
    const value = clampNice(nice);
    return batch(pids, (pid) => {
        const previous = api.get(pid);
        api.set(pid, value);
        return { pid, ok: true, previous, nice: api.get(pid) };
    });
}
