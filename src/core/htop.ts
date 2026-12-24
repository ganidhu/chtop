import { DEMO_EPOCH, demoHtop } from "./demo";
import { ProcessSampler, type ProcessRow } from "./processes";
import { SystemSampler, type SystemInfo, type TaskCounts } from "./system";

/** Everything the full view shows for one moment. */
export interface HtopSnapshot {
  at: number;
  system: SystemInfo & { tasks: TaskCounts };
  rows: ProcessRow[];
  error?: string;
}

/** Completes the platform's own counts from the process table. Kernel threads are not tasks. */
export function countTasks(rows: readonly ProcessRow[], reported: Partial<TaskCounts> = {}): TaskCounts {
  const programs = rows.filter((row) => !row.kernel);
  const counted = programs.some((row) => row.threads !== null);
  return {
    tasks: programs.length,
    running: rows.filter((row) => row.state === "R").length,
    threads: counted ? programs.reduce((sum, row) => sum + (row.threads ?? 0), 0) : (reported.threads ?? null),
  };
}

export interface HtopSource {
  sample(): Promise<HtopSnapshot>;
}

export class HtopSampler implements HtopSource {
  private readonly system = new SystemSampler();
  private readonly processes = new ProcessSampler();

  async sample(): Promise<HtopSnapshot> {
    const [system, table] = await Promise.all([this.system.sample(), this.processes.sample()]);
    return { at: table.at, system: { ...system, tasks: countTasks(table.rows, system.tasks) }, rows: table.rows, error: table.error };
  }
}

/** Made-up data. Live views move with the clock; snapshots are always the same. */
export class DemoSampler implements HtopSource {
  constructor(
    private readonly app: string | undefined,
    private readonly now: () => number = () => DEMO_EPOCH,
  ) {}

  async sample(): Promise<HtopSnapshot> {
    const { system, rows, at } = demoHtop(this.now(), this.app);
    return { at, system: { ...system, tasks: countTasks(rows, system.tasks) }, rows };
  }
}

/** CPU usage needs two readings; this is how far apart a one-off snapshot takes them. */
const SNAPSHOT_GAP_MS = 500;

/** One snapshot whose CPU figures cover the last moment rather than the time since boot. */
export async function sampleOnce(source: HtopSource, gapMs = SNAPSHOT_GAP_MS): Promise<HtopSnapshot> {
  await source.sample();
  await new Promise((resolve) => setTimeout(resolve, gapMs));
  return source.sample();
}
