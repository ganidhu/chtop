import type { HtopOptions } from "../../cli";
import { DemoSampler, HtopSampler, type HtopSnapshot, type HtopSource } from "../../core/htop";
import type { ProcessRow, ProcessSortKey } from "../../core/processes";
import { buildTable, listUsers, matchesText, type TableView } from "../../core/table";
import { viewConfig, type HtopViewConfig } from "./config";
import type { NoticeTone, OverlayKind } from "./hooks";

/** A question answered in the footer, while the table stays visible. */
export type Prompt =
  | { kind: "search" | "filter"; text: string; /** Restored when cancelled. */ before: string }
  | { kind: "choose"; what: "sort" | "user"; choices: readonly string[]; index: number }
  | { kind: "kill"; target: ProcessRow };

export interface HtopState {
  snapshot: HtopSnapshot | null;
  loading: boolean;
  paused: boolean;
  updatedAt: number | null;
  config: HtopViewConfig;
  sort: ProcessSortKey;
  invert: boolean;
  tree: boolean;
  folded: ReadonlySet<number>;
  app?: string;
  user?: string;
  filter: string;
  search: string;
  /** Pid the cursor follows, or null to stay on the first row. */
  selected: number | null;
  /** Row the cursor is on. */
  cursor: number;
  /** First visible row, and how many fit. */
  top: number;
  page: number;
  /** Characters the command column is scrolled sideways. */
  shift: number;
  prompt: Prompt | null;
  overlay: { kind: OverlayKind; targets: readonly ProcessRow[] } | null;
  notice: { text: string; tone: NoticeTone } | null;
}

export type KillFn = (pid: number, signal: NodeJS.Signals) => void;

export interface StoreParts {
  source?: HtopSource;
  kill?: KillFn;
  onSample?: (snapshot: HtopSnapshot) => void;
}

/** Linux first shows CPU averaged over each process's life; a quick second sample corrects it. */
const SECOND_SAMPLE_MS = 500;
const SHIFT_STEP = 8;

/** The first choice in the user list. */
export const EVERYONE = "everyone";

export class HtopStore {
  private state: HtopState;
  private table: TableView = { rows: [], matched: 0, cpu: 0, mem: 0, rssKb: 0 };
  private listeners = new Set<() => void>();
  private timer: NodeJS.Timeout | undefined;
  private running = false;
  private pending: Promise<void> | null = null;
  private readonly source: HtopSource;
  private readonly kill: KillFn;
  private readonly onSample: StoreParts["onSample"];

  constructor(
    readonly options: HtopOptions,
    parts: StoreParts = {},
  ) {
    this.source = parts.source ?? (options.demo ? new DemoSampler(options.app, Date.now) : new HtopSampler());
    this.kill = parts.kill ?? ((pid, signal) => void process.kill(pid, signal));
    this.onSample = parts.onSample;
    this.state = {
      snapshot: null,
      loading: true,
      paused: false,
      updatedAt: null,
      config: viewConfig(options),
      sort: options.sort,
      invert: false,
      tree: options.tree,
      folded: new Set(),
      app: options.app,
      user: options.user,
      filter: "",
      search: "",
      selected: null,
      cursor: 0,
      top: 0,
      page: 20,
      shift: 0,
      prompt: null,
      overlay: null,
      notice: null,
    };
  }

  get(): HtopState {
    return this.state;
  }

  /** The rows the current state shows. */
  view(): TableView {
    return this.table;
  }

  current(): ProcessRow | null {
    return this.table.rows[this.state.cursor]?.row ?? null;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private set(patch: Partial<HtopState>) {
    const before = this.state;
    const next = { ...before, ...patch };
    const reshaped =
      next.snapshot !== before.snapshot ||
      next.sort !== before.sort ||
      next.invert !== before.invert ||
      next.tree !== before.tree ||
      next.folded !== before.folded ||
      next.app !== before.app ||
      next.user !== before.user ||
      next.filter !== before.filter ||
      next.config.hideKernelThreads !== before.config.hideKernelThreads;
    if (reshaped) {
      this.table = buildTable(next.snapshot?.rows ?? [], { ...next, hideKernelThreads: next.config.hideKernelThreads });
    }
    if (reshaped || next.selected !== before.selected) {
      const at = next.selected === null ? 0 : this.table.rows.findIndex(({ row }) => row.pid === next.selected);
      if (at >= 0) next.cursor = at;
      else {
        // The process is gone or filtered out: stay on the same line.
        next.cursor = Math.max(0, Math.min(next.cursor, this.table.rows.length - 1));
        next.selected = this.table.rows[next.cursor]?.row.pid ?? null;
      }
    }
    // Scroll just far enough to keep the cursor visible, without empty space at the end.
    next.top = Math.min(next.top, next.cursor, Math.max(0, this.table.rows.length - next.page));
    next.top = Math.max(0, next.top, next.cursor - next.page + 1);
    this.state = next;
    for (const listener of this.listeners) listener();
  }

  /** Takes a sample now, or waits for the one already under way. */
  refresh(): Promise<void> {
    this.pending ??= this.takeSample().finally(() => (this.pending = null));
    return this.pending;
  }

  private async takeSample() {
    try {
      const snapshot = await this.source.sample();
      this.onSample?.(snapshot);
      this.set({ snapshot, loading: false, updatedAt: Date.now() });
    } catch (error) {
      this.notify(error instanceof Error ? error.message : String(error), "bad");
    }
  }

  start() {
    if (this.running) return;
    this.running = true;
    const loop = async (delay: number) => {
      if (!this.running) return;
      if (!this.state.paused) await this.refresh();
      if (!this.running) return;
      this.timer = setTimeout(() => void loop(0), delay || Math.max(200, this.state.config.refreshMs));
      this.timer.unref();
    };
    void loop(SECOND_SAMPLE_MS);
  }

  stop() {
    this.running = false;
    if (this.timer) clearTimeout(this.timer);
  }

  // ---- moving around -----------------------------------------------------

  /** Called by the view when its height changes. */
  setPage(rows: number) {
    if (rows > 0 && rows !== this.state.page) this.set({ page: rows });
  }

  moveTo(index: number) {
    const last = this.table.rows.length - 1;
    if (last < 0) return;
    const cursor = Math.max(0, Math.min(last, index));
    // The first row means "stay on top", so the busiest process stays in view.
    if (cursor === 0) this.set({ selected: null, cursor, notice: null });
    else this.set({ selected: this.table.rows[cursor].row.pid, notice: null });
  }

  moveBy(rows: number) {
    this.moveTo(this.state.cursor + rows);
  }

  select(pid: number) {
    this.set({ selected: pid, notice: null });
  }

  scrollSideways(direction: 1 | -1) {
    this.set({ shift: Math.max(0, this.state.shift + direction * SHIFT_STEP) });
  }

  // ---- what the table shows ----------------------------------------------

  setSort(sort: ProcessSortKey, invert = false) {
    this.set({ sort, invert });
  }

  /** Sorts by a column, or turns the order around when it is already sorted by it. */
  clickSort(sort: ProcessSortKey) {
    this.setSort(sort, sort === this.state.sort ? !this.state.invert : false);
  }

  invertSort() {
    this.set({ invert: !this.state.invert });
  }

  toggleTree() {
    this.set({ tree: !this.state.tree });
  }

  /** Folds or unfolds the selected process. Folding one without children folds its parent. */
  fold(want: "fold" | "unfold" | "toggle") {
    const { tree, cursor, folded } = this.state;
    if (!tree) return;
    let at = cursor;
    if (want === "fold" && this.table.rows[at] && !this.table.rows[at].parent) {
      const { depth } = this.table.rows[at];
      while (at > 0 && this.table.rows[at].depth >= depth) at--;
    }
    const line = this.table.rows[at];
    if (!line?.parent) return;
    const next = new Set(folded);
    if (want === "unfold" || (want === "toggle" && line.folded)) next.delete(line.row.pid);
    else next.add(line.row.pid);
    this.set({ folded: next, selected: line.row.pid });
  }

  /** Folds every branch below the top level, or unfolds everything when something is folded. */
  foldAll() {
    if (!this.state.tree) return;
    if (this.table.rows.some((line) => line.folded)) return this.set({ folded: new Set() });
    this.set({ folded: new Set(this.table.rows.filter((line) => line.parent && line.depth > 0).map((line) => line.row.pid)) });
  }

  togglePaused() {
    this.set({ paused: !this.state.paused });
  }

  setUser(user: string | undefined) {
    this.set({ user });
  }

  setFilter(filter: string) {
    this.set({ filter });
  }

  /** Applies settings, for example from a setup screen. */
  configure(patch: Partial<HtopViewConfig>) {
    this.set({ config: { ...this.state.config, ...patch } });
  }

  notify(text: string, tone: NoticeTone = "info") {
    this.set({ notice: { text, tone } });
  }

  // ---- overlays ----------------------------------------------------------

  openOverlay(kind: OverlayKind) {
    const target = this.current();
    this.set({ overlay: { kind, targets: target ? [target] : [] }, prompt: null, notice: null });
  }

  closeOverlay() {
    this.set({ overlay: null });
  }

  // ---- footer prompts ----------------------------------------------------

  openText(kind: "search" | "filter") {
    const before = this.state[kind];
    // Search starts afresh, as in htop; a filter is there to be refined.
    this.set({ prompt: { kind, text: kind === "filter" ? before : "", before }, notice: null });
  }

  openSort() {
    const choices = this.state.config.columns;
    this.set({ prompt: { kind: "choose", what: "sort", choices, index: Math.max(0, choices.indexOf(this.state.sort)) }, notice: null });
  }

  openUser() {
    const choices = [EVERYONE, ...listUsers(this.state.snapshot?.rows ?? [])];
    this.set({ prompt: { kind: "choose", what: "user", choices, index: this.state.user ? Math.max(0, choices.indexOf(this.state.user)) : 0 }, notice: null });
  }

  /** Moves to another choice and applies it at once. */
  choose(step: number) {
    const { prompt } = this.state;
    if (prompt?.kind !== "choose") return;
    const index = (prompt.index + step + prompt.choices.length) % prompt.choices.length;
    const choice = prompt.choices[index];
    this.set({ prompt: { ...prompt, index } });
    if (prompt.what === "sort") this.setSort(choice as ProcessSortKey);
    else this.setUser(index === 0 ? undefined : choice);
  }

  type(text: string) {
    const { prompt } = this.state;
    if (prompt?.kind !== "search" && prompt?.kind !== "filter") return;
    this.set({ prompt: { ...prompt, text } });
    if (prompt.kind === "filter") this.setFilter(text);
    else {
      this.set({ search: text });
      // Stay put while the current row still matches the longer text.
      const row = this.current();
      if (text && !(row && matchesText(row, text))) this.findNext();
    }
  }

  /** Jumps to the next row matching the search, wrapping around. */
  findNext(direction: 1 | -1 = 1) {
    const { search, cursor } = this.state;
    const { rows } = this.table;
    if (!search) return;
    for (let i = 1; i <= rows.length; i++) {
      const at = (cursor + direction * i + rows.length * 2) % rows.length;
      if (!matchesText(rows[at].row, search)) continue;
      return this.moveTo(at);
    }
    this.notify(`nothing matches ${search}`);
  }

  acceptPrompt() {
    this.set({ prompt: null });
  }

  cancelPrompt() {
    const { prompt } = this.state;
    if (prompt?.kind === "search") this.set({ search: prompt.before });
    if (prompt?.kind === "filter") this.set({ filter: "" });
    this.set({ prompt: null });
  }

  // ---- quick kill --------------------------------------------------------

  askKill() {
    const target = this.current();
    if (!target) return this.notify("no process selected");
    if (target.pid <= 1) return this.notify(`${target.pid} ${target.name} keeps the system running, so chtop leaves it alone`, "bad");
    this.set({ prompt: { kind: "kill", target }, notice: null });
  }

  /** Signals the process the confirmation named, provided the pid still belongs to it. */
  async confirmKill(signal: NodeJS.Signals) {
    const { prompt } = this.state;
    if (prompt?.kind !== "kill") return;
    const { target } = prompt;
    const label = `${target.pid} ${target.name}`;
    this.set({ prompt: null });
    if (this.options.demo) return this.notify(`demo data: ${signal} was not sent to ${label}`);
    // The table may be paused or a second old, so look again before signalling.
    await this.pending;
    await this.refresh();
    const now = this.state.snapshot?.rows.find((row) => row.pid === target.pid);
    if (!now || !sameProcess(now, target)) return this.notify(`${label} has already exited`);
    try {
      this.kill(target.pid, signal);
      this.notify(`sent ${signal} to ${label}`, "good");
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === "ESRCH") this.notify(`${label} has already exited`);
      else if (code === "EPERM") this.notify(`no permission to signal ${label}, owned by ${target.user}`, "bad");
      else this.notify(`could not signal ${label}: ${error instanceof Error ? error.message : String(error)}`, "bad");
    }
    await this.refresh();
  }
}

/** Whether two rows with the same pid are one process and not a reused pid. */
function sameProcess(a: ProcessRow, b: ProcessRow): boolean {
  if (a.startTicks !== undefined && b.startTicks !== undefined) return a.startTicks === b.startTicks;
  // ps rounds elapsed time, so the start can wobble by a second or so.
  return Math.abs(a.startedAt - b.startedAt) <= 2000;
}
