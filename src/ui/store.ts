import type { CliOptions } from "../cli";
import { demoCompare } from "../core/demo";
import { sampleCompare, type CompareSnapshot, type SortKey } from "../core/processes";

export interface UiState {
  snapshot: CompareSnapshot | null;
  loading: boolean;
  paused: boolean;
  sort: SortKey;
  swapped: boolean;
  top: number;
  updatedAt: number | null;
}

const initial = (options: CliOptions): UiState => ({
  snapshot: null,
  loading: true,
  paused: false,
  sort: options.sort,
  swapped: false,
  top: options.top,
  updatedAt: null,
});

export class CompareStore {
  private state: UiState;
  private listeners = new Set<() => void>();
  private timer: NodeJS.Timeout | undefined;
  private running = false;
  private inFlight = false;

  constructor(private readonly options: CliOptions) {
    this.state = initial(options);
  }

  get(): UiState {
    return this.state;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private set(patch: Partial<UiState>) {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) listener();
  }

  async refresh(force = false) {
    if (this.inFlight && !force) return;
    if (this.inFlight) return;
    this.inFlight = true;
    try {
      const snapshot = this.options.demo
        ? demoCompare(this.options.left, this.options.right)
        : await sampleCompare(this.options.left, this.options.right);
      this.set({ snapshot, loading: false, updatedAt: Date.now() });
    } finally {
      this.inFlight = false;
    }
  }

  start() {
    if (this.running) return;
    this.running = true;
    void this.refresh();
    const loop = () => {
      if (!this.running) return;
      if (!this.state.paused) void this.refresh();
      this.timer = setTimeout(loop, Math.max(200, this.options.interval * 1000));
      this.timer.unref();
    };
    this.timer = setTimeout(loop, Math.max(200, this.options.interval * 1000));
    this.timer.unref();
  }

  stop() {
    this.running = false;
    if (this.timer) clearTimeout(this.timer);
  }

  toggleSort() {
    const order: SortKey[] = ["cpu", "mem", "rss"];
    this.set({ sort: order[(order.indexOf(this.state.sort) + 1) % order.length] });
  }

  togglePaused() {
    this.set({ paused: !this.state.paused });
  }

  swap() {
    this.set({ swapped: !this.state.swapped });
  }
}
