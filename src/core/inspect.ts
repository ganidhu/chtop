import { execFile } from "node:child_process";
import { readdir, readFile, readlink } from "node:fs/promises";

export type FailureReason = "permission" | "missing-binary" | "exited" | "timeout" | "unavailable";

/** Every lookup resolves to one of these; nothing in this module rejects. */
export type Lookup<D> = { ok: true; data: D; note?: string } | { ok: false; reason: FailureReason; message: string };

export interface CommandOutput {
  stdout: string;
  stderr: string;
  /** Exit status, or null when it did not run to the end. */
  exitCode: number | null;
  failure?: "missing-binary" | "timeout" | "failed";
}

/** The parts of the system this module touches, replaceable in tests. */
export interface InspectIo {
  platform: NodeJS.Platform;
  run(command: string, args: string[]): Promise<CommandOutput>;
  readFile(path: string): Promise<string>;
  readlink(path: string): Promise<string>;
  readdir(path: string): Promise<string[]>;
  /** Signal 0: throws ESRCH when gone and EPERM when owned by someone else. */
  probe(pid: number): void;
}

const COMMAND_TIMEOUT_MS = 8000;

export const systemIo: InspectIo = {
  platform: process.platform,
  run: (command, args) =>
    new Promise((resolve) => {
      execFile(command, args, { maxBuffer: 32 << 20, timeout: COMMAND_TIMEOUT_MS, env: { ...process.env, LC_ALL: "C" } }, (error, stdout, stderr) => {
        if (!error) return resolve({ stdout, stderr, exitCode: 0 });
        if (error.code === "ENOENT") return resolve({ stdout, stderr, exitCode: null, failure: "missing-binary" });
        if (typeof error.code === "number") return resolve({ stdout, stderr, exitCode: error.code });
        resolve({ stdout, stderr: stderr || error.message, exitCode: null, failure: error.killed && error.code == null ? "timeout" : "failed" });
      });
    }),
  readFile: (path) => readFile(path, "utf8"),
  readlink: (path) => readlink(path),
  readdir: (path) => readdir(path),
  probe: (pid) => void process.kill(pid, 0),
};

export interface ProcessDetails {
  pid: number;
  ppid: number;
  user: string;
  nice: number | null;
  state: string;
  elapsed: string;
  cpu: number;
  mem: number;
  rssKb: number;
  command: string;
}

export interface Ancestry {
  /** Nearest parent first, ending at PID 1 or the top of the tree. */
  chain: ProcessDetails[];
  /** False when a parent exited or was hidden before the top was reached. */
  complete: boolean;
}

export interface ProcessOverview {
  details: ProcessDetails;
  /** The full command line, never truncated. */
  command: string;
  /** Separate arguments, where the system keeps them apart (Linux). */
  argv: string[] | null;
  cwd: Lookup<string>;
  ancestry: Ancestry;
}

export interface EnvVar {
  name: string;
  value: string;
}

export interface OpenFile {
  /** A descriptor number, or an lsof label such as cwd, txt or mem. */
  fd: string;
  access: "r" | "w" | "u" | "";
  type: string;
  size: number | null;
  name: string;
}

export interface HistorySample {
  at: number;
  cpu: number;
  mem: number;
  rssKb: number;
}

const fail = (reason: FailureReason, message: string): { ok: false; reason: FailureReason; message: string } => ({ ok: false, reason, message });
const exited = (pid: number) => fail("exited", `process ${pid} is no longer running`);
const validPid = (pid: number) => Number.isInteger(pid) && pid > 0;
const invalid = (pid: number) => fail("unavailable", `${pid} is not a valid process id`);

function errorLookup(error: unknown, pid: number, what: string) {
  const code = (error as NodeJS.ErrnoException)?.code;
  if (code === "ENOENT" || code === "ESRCH") return exited(pid);
  if (code === "EACCES" || code === "EPERM") return fail("permission", `not permitted to read the ${what} of process ${pid}`);
  return fail("unavailable", `could not read the ${what}: ${error instanceof Error ? error.message : String(error)}`);
}

function commandFailure(output: CommandOutput, command: string) {
  if (output.failure === "missing-binary") return fail("missing-binary", `${command} is not installed`);
  if (output.failure === "timeout") return fail("timeout", `${command} took too long to answer`);
  if (output.failure) return fail("unavailable", output.stderr.trim() || `${command} failed`);
  return null;
}

/** Why a command gave no answer for a PID: gone, someone else's, or neither. */
function silence(io: InspectIo, pid: number, what: string) {
  try {
    io.probe(pid);
  } catch (error) {
    return errorLookup(error, pid, what);
  }
  return fail("unavailable", `the system did not report the ${what} of process ${pid}`);
}

// One -o per field: on macOS "pid=,ppid=" would be read as a single header.
const TABLE_ARGS = ["-ww", "-ax", ...["pid", "ppid", "user", "nice", "stat", "etime", "pcpu", "pmem", "rss", "command"].flatMap((field) => ["-o", `${field}=`])];

export function parseDetails(text: string): Map<number, ProcessDetails> {
  const rows = new Map<number, ProcessDetails>();
  for (const line of text.split("\n")) {
    const match = line.match(/^\s*(\d+)\s+(\d+)\s+(\S+)\s+(\S+)\s+(\S+)\s+(\S+)\s+(\S+)\s+(\S+)\s+(\d+)\s*(.*)$/);
    if (!match) continue;
    const number = (value: string) => {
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

export function ancestryOf(pid: number, table: ReadonlyMap<number, ProcessDetails>): Ancestry {
  const chain: ProcessDetails[] = [];
  const seen = new Set([pid]);
  let current = table.get(pid);
  while (current && current.pid !== 1 && current.ppid !== 0) {
    const parent = table.get(current.ppid);
    if (!parent || seen.has(parent.pid)) return { chain, complete: false };
    seen.add(parent.pid);
    chain.push(parent);
    current = parent;
  }
  return { chain, complete: current !== undefined };
}

export async function readOverview(pid: number, io: InspectIo = systemIo): Promise<Lookup<ProcessOverview>> {
  if (!validPid(pid)) return invalid(pid);
  const [table, argv, cwd] = await Promise.all([io.run("ps", TABLE_ARGS), readArgv(pid, io), readCwd(pid, io)]);
  const failed = commandFailure(table, "ps");
  if (failed) return failed;
  const rows = parseDetails(table.stdout);
  if (rows.size === 0) return fail("unavailable", table.stderr.trim() || "ps returned no processes");
  const details = rows.get(pid);
  if (!details) return exited(pid);
  return { ok: true, data: { details, command: argv?.join(" ") || details.command, argv, cwd, ancestry: ancestryOf(pid, rows) } };
}

async function readArgv(pid: number, io: InspectIo): Promise<string[] | null> {
  if (io.platform !== "linux") return null;
  try {
    const text = await io.readFile(`/proc/${pid}/cmdline`);
    // Kernel threads have an empty command line.
    return text ? text.replace(/\0+$/, "").split("\0") : null;
  } catch {
    return null;
  }
}

export async function readCwd(pid: number, io: InspectIo = systemIo): Promise<Lookup<string>> {
  if (!validPid(pid)) return invalid(pid);
  if (io.platform === "linux") {
    try {
      return { ok: true, data: await io.readlink(`/proc/${pid}/cwd`) };
    } catch (error) {
      return errorLookup(error, pid, "working directory");
    }
  }
  const output = await io.run("lsof", ["-n", "-P", "-w", "-a", "-d", "cwd", "-p", String(pid), "-F", "fn"]);
  const failed = commandFailure(output, "lsof");
  if (failed) return failed;
  const found = parseLsof(output.stdout).find((file) => file.fd === "cwd" && file.name);
  return found ? { ok: true, data: found.name } : silence(io, pid, "working directory");
}

/** NUL separated NAME=value entries, as in /proc/<pid>/environ. */
export function parseEnviron(text: string): EnvVar[] {
  return text
    .split("\0")
    .filter((entry) => entry.indexOf("=") > 0)
    .map(splitVar);
}

/**
 * The environment part of BSD ps -E output. ps joins entries with spaces, so a
 * value holding " NAME=" is read as two variables; ps offers no way to tell.
 */
export function parsePsEnviron(text: string): EnvVar[] {
  return text
    .trim()
    .split(/\s+(?=[A-Za-z_][A-Za-z0-9_.]*=)/)
    .filter((entry) => /^[A-Za-z_][A-Za-z0-9_.]*=/.test(entry))
    .map(splitVar);
}

function splitVar(entry: string): EnvVar {
  const at = entry.indexOf("=");
  return { name: entry.slice(0, at), value: entry.slice(at + 1) };
}

const byName = (a: EnvVar, b: EnvVar) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);

export async function readEnvironment(pid: number, io: InspectIo = systemIo): Promise<Lookup<EnvVar[]>> {
  if (!validPid(pid)) return invalid(pid);
  if (io.platform === "linux") {
    try {
      return { ok: true, data: parseEnviron(await io.readFile(`/proc/${pid}/environ`)).sort(byName) };
    } catch (error) {
      return errorLookup(error, pid, "environment");
    }
  }
  const base = ["-ww", "-o", "command=", "-p", String(pid)];
  const [plain, full] = await Promise.all([io.run("ps", base), io.run("ps", ["-E", ...base])]);
  const failed = commandFailure(plain, "ps") ?? commandFailure(full, "ps");
  if (failed) return failed;
  const command = plain.stdout.trim();
  const withEnv = full.stdout.trim();
  if (!command || !withEnv) return silence(io, pid, "environment");
  if (!withEnv.startsWith(command)) return fail("unavailable", "the command line changed while it was being read, try again");
  const vars = parsePsEnviron(withEnv.slice(command.length)).sort(byName);
  // macOS drops the environment silently for other users and protected apps.
  if (vars.length === 0) return fail("permission", `macOS did not share the environment of process ${pid}`);
  return { ok: true, data: vars, note: "values containing NAME= may be split" };
}

/** Field output of lsof -F: one field per line, each file starting at its f line. */
export function parseLsof(text: string): OpenFile[] {
  const files: OpenFile[] = [];
  let file: OpenFile | undefined;
  for (const line of text.split("\n")) {
    const value = line.slice(1);
    if (line[0] === "p") file = undefined;
    else if (line[0] === "f") files.push((file = { fd: value.trim(), access: "", type: "", size: null, name: "" }));
    else if (!file) continue;
    else if (line[0] === "a") file.access = value === "r" || value === "w" || value === "u" ? value : "";
    else if (line[0] === "t") file.type = value;
    else if (line[0] === "s") file.size = /^\d+$/.test(value) ? Number(value) : null;
    else if (line[0] === "P") file.type = value;
    else if (line[0] === "n") file.name = value;
  }
  return files;
}

export async function readOpenFiles(pid: number, io: InspectIo = systemIo): Promise<Lookup<OpenFile[]>> {
  if (!validPid(pid)) return invalid(pid);
  const output = await io.run("lsof", ["-n", "-P", "-w", "-p", String(pid), "-F", "fatsPn"]);
  if (output.failure === "missing-binary" && io.platform === "linux") return readProcFds(pid, io);
  const failed = commandFailure(output, "lsof");
  if (failed) return failed;
  const files = parseLsof(output.stdout);
  // lsof exits 1 for partial answers too, so the rows decide, not the status.
  if (files.length === 0) return silence(io, pid, "open files");
  const readable = files.filter((file) => !/permission denied/i.test(file.name));
  if (readable.length === 0) return fail("permission", `not permitted to read the open files of process ${pid}`);
  const hidden = files.length - readable.length;
  return { ok: true, data: readable, ...(hidden > 0 ? { note: `${hidden} hidden by permissions` } : {}) };
}

/** Without lsof, Linux still lists descriptors and what they point at. */
async function readProcFds(pid: number, io: InspectIo): Promise<Lookup<OpenFile[]>> {
  const dir = `/proc/${pid}/fd`;
  let fds: string[];
  try {
    fds = await io.readdir(dir);
  } catch (error) {
    return errorLookup(error, pid, "open files");
  }
  const files = await Promise.all(
    fds.map(async (fd): Promise<OpenFile | null> => {
      try {
        const name = await io.readlink(`${dir}/${fd}`);
        const type = name.match(/^(socket|pipe|anon_inode):/)?.[1] ?? (name.startsWith("/dev/") ? "device" : "file");
        return { fd, access: "", type, size: null, name };
      } catch {
        // Closed between listing and reading.
        return null;
      }
    }),
  );
  return {
    ok: true,
    data: files.filter((file) => file !== null).sort((a, b) => Number(a.fd) - Number(b.fd)),
    note: "lsof is not installed, showing descriptors only",
  };
}

/** One CPU and memory reading for a single PID. */
export async function samplePid(pid: number, io: InspectIo = systemIo): Promise<Lookup<HistorySample>> {
  if (!validPid(pid)) return invalid(pid);
  const output = await io.run("ps", ["-o", "pcpu=", "-o", "pmem=", "-o", "rss=", "-p", String(pid)]);
  const failed = commandFailure(output, "ps");
  if (failed) return failed;
  const values = output.stdout.trim().split(/\s+/).map(Number);
  if (values.length !== 3 || !values.every(Number.isFinite)) return exited(pid);
  return { ok: true, data: { at: Date.now(), cpu: values[0], mem: values[1], rssKb: values[2] } };
}

export const HISTORY_CAPACITY = 120;

export function appendSample(samples: readonly HistorySample[], sample: HistorySample, capacity = HISTORY_CAPACITY): HistorySample[] {
  return [...samples, sample].slice(-capacity);
}

export interface HistoryInput {
  pid: number;
  cpu: number;
  mem: number;
  rssKb: number;
  /** When given, a changed command means the PID was reused and starts over. */
  cmd?: string;
}

/** Timelines for every process, fed from each table refresh. */
export class ProcessHistory {
  private readonly entries = new Map<number, { cmd?: string; samples: HistorySample[]; seenAt: number }>();

  constructor(
    private readonly capacity = HISTORY_CAPACITY,
    /** How long an exited process stays readable. */
    private readonly retainMs = 60_000,
  ) {}

  record(rows: readonly HistoryInput[], at = Date.now()): void {
    for (const row of rows) {
      const known = this.entries.get(row.pid);
      const samples = known && known.cmd === row.cmd ? known.samples : [];
      this.entries.set(row.pid, { cmd: row.cmd, seenAt: at, samples: appendSample(samples, { at, cpu: row.cpu, mem: row.mem, rssKb: row.rssKb }, this.capacity) });
    }
    for (const [pid, entry] of this.entries) if (at - entry.seenAt > this.retainMs) this.entries.delete(pid);
  }

  /** Oldest first. The array changes identity only when a sample is added. */
  get(pid: number): readonly HistorySample[] {
    return this.entries.get(pid)?.samples ?? NONE;
  }
}

const NONE: readonly HistorySample[] = [];

/** What InspectModal reads from; the default talks to the live system. */
export interface Inspector {
  overview(pid: number): Promise<Lookup<ProcessOverview>>;
  environment(pid: number): Promise<Lookup<EnvVar[]>>;
  openFiles(pid: number): Promise<Lookup<OpenFile[]>>;
  sample(pid: number): Promise<Lookup<HistorySample>>;
}

export function createInspector(io: InspectIo = systemIo): Inspector {
  return {
    overview: (pid) => readOverview(pid, io),
    environment: (pid) => readEnvironment(pid, io),
    openFiles: (pid) => readOpenFiles(pid, io),
    sample: (pid) => samplePid(pid, io),
  };
}
