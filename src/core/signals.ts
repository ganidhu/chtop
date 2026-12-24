import os from "node:os";

export type SignalName = NodeJS.Signals;

export interface SignalInfo {
  name: SignalName;
  /** The number on this platform; SIGUSR1 is 10 on Linux and 30 on macOS. */
  number: number;
  description: string;
  /** Ends or freezes the process by default, so the UI asks for an explicit yes. */
  destructive: boolean;
}

const CATALOG: [name: SignalName, description: string, destructive: boolean][] = [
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
export const SIGNALS: readonly SignalInfo[] = CATALOG.flatMap(([name, description, destructive]) => {
  const number = os.constants.signals[name];
  return number === undefined ? [] : [{ name, number, description, destructive }];
});

export function findSignal(nameOrNumber: string | number): SignalInfo | undefined {
  const text = String(nameOrNumber).trim().toUpperCase();
  if (/^\d+$/.test(text)) return SIGNALS.find((signal) => signal.number === Number(text));
  return SIGNALS.find((signal) => signal.name === text || signal.name === `SIG${text}`);
}

export interface PidSuccess {
  pid: number;
  ok: true;
}

export interface PidFailure {
  pid: number;
  ok: false;
  /** An errno name such as EPERM or ESRCH. */
  code: string;
  message: string;
}

export type PidResult<S extends PidSuccess = PidSuccess> = S | PidFailure;

export interface BatchResult<S extends PidSuccess = PidSuccess> {
  /** One entry per distinct PID, in the order given. */
  results: PidResult<S>[];
  succeeded: S[];
  failed: PidFailure[];
}

function describe(code: string, fallback: string): string {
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

function failure(pid: number, error: unknown): PidFailure {
  const err = error as NodeJS.ErrnoException & { info?: { code?: string } };
  // os.setPriority wraps errno in a SystemError and keeps the real code in info.
  const code = err?.info?.code ?? err?.code ?? "UNKNOWN";
  return { pid, ok: false, code, message: describe(code, error instanceof Error ? error.message : String(error)) };
}

function batch<S extends PidSuccess>(pids: readonly number[], run: (pid: number) => S): BatchResult<S> {
  const results = [...new Set(pids)].map((pid): PidResult<S> => {
    // 0 and negative PIDs address whole process groups, never a single row.
    if (!Number.isInteger(pid) || pid <= 0 || pid > 0x7fffffff) return { pid, ok: false, code: "EBADPID", message: "not a valid process id" };
    try {
      return run(pid);
    } catch (error) {
      return failure(pid, error);
    }
  });
  return {
    results,
    succeeded: results.filter((result): result is S => result.ok),
    failed: results.filter((result): result is PidFailure => !result.ok),
  };
}

export type KillFn = (pid: number, signal: SignalName) => unknown;

/** Sends one signal to each PID. Failures are reported per PID and never thrown. */
export function sendSignal(pids: readonly number[], signal: SignalName, kill: KillFn = (pid, name) => process.kill(pid, name)): BatchResult {
  return batch(pids, (pid) => {
    kill(pid, signal);
    return { pid, ok: true };
  });
}

export const NICE_MIN = -20;
export const NICE_MAX = 19;

export function clampNice(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(NICE_MIN, Math.min(NICE_MAX, Math.round(value))) || 0;
}

export interface PriorityApi {
  get(pid: number): number;
  set(pid: number, nice: number): void;
}

const systemPriority: PriorityApi = {
  get: (pid) => os.getPriority(pid),
  set: (pid, nice) => os.setPriority(pid, nice),
};

export interface NiceSuccess extends PidSuccess {
  nice: number;
}

export interface ReniceSuccess extends PidSuccess {
  previous: number;
  /** Read back after the change, since the system may clamp it. */
  nice: number;
}

export function readNice(pids: readonly number[], api: PriorityApi = systemPriority): BatchResult<NiceSuccess> {
  return batch(pids, (pid) => ({ pid, ok: true, nice: api.get(pid) }));
}

/** Sets an absolute nice value on each PID. Failures are reported per PID and never thrown. */
export function renice(pids: readonly number[], nice: number, api: PriorityApi = systemPriority): BatchResult<ReniceSuccess> {
  const value = clampNice(nice);
  return batch(pids, (pid) => {
    const previous = api.get(pid);
    api.set(pid, value);
    return { pid, ok: true, previous, nice: api.get(pid) };
  });
}
