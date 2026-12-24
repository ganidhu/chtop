import { closeSync, fsyncSync, mkdirSync, openSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

export const COLUMN_IDS = ["pid", "ppid", "user", "priority", "nice", "virt", "res", "shr", "state", "cpu", "mem", "time", "threads", "started", "command"] as const;
export type ColumnId = (typeof COLUMN_IDS)[number];

export const METER_TYPES = ["cpus", "cpu", "memory", "swap", "tasks", "load", "uptime", "clock", "hostname", "battery", "disk", "network"] as const;
export type MeterType = (typeof METER_TYPES)[number];

export const METER_STYLES = ["dots", "bar", "graph", "text"] as const;
export type MeterStyle = (typeof METER_STYLES)[number];

export const THEME_MODES = ["auto", "light", "dark"] as const;
export type ThemeMode = (typeof THEME_MODES)[number];

export const ACCENTS = ["cyan", "green", "amber", "red", "mono"] as const;
export type Accent = (typeof ACCENTS)[number];

export interface ColumnConfig {
  id: ColumnId;
  visible: boolean;
}

export interface MeterConfig {
  type: MeterType;
  style: MeterStyle;
}

export type MeterSide = "left" | "right";

export interface DisplayConfig {
  treeView: boolean;
  hideKernelThreads: boolean;
  hideUserlandThreads: boolean;
  showThreadNames: boolean;
  showProgramPath: boolean;
  highlightBasename: boolean;
  highlightLargeNumbers: boolean;
  highlightThreads: boolean;
  highlightNewProcesses: boolean;
  shadowOtherUsers: boolean;
}

export interface ChtopConfig {
  version: 1;
  /** Every known column in table order; hidden ones keep their place. */
  columns: ColumnConfig[];
  meters: Record<MeterSide, MeterConfig[]>;
  display: DisplayConfig;
  sort: { column: ColumnId; descending: boolean };
  theme: { mode: ThemeMode; accent: Accent };
  refreshMs: number;
}

export const REFRESH_MIN_MS = 200;
export const REFRESH_MAX_MS = 60_000;
const MAX_METERS_PER_SIDE = 12;

const HIDDEN_BY_DEFAULT: ReadonlySet<ColumnId> = new Set(["ppid", "threads", "started"]);

/** A fresh copy each call, so callers may change it freely. */
export function defaultConfig(): ChtopConfig {
  return {
    version: 1,
    columns: COLUMN_IDS.map((id) => ({ id, visible: !HIDDEN_BY_DEFAULT.has(id) })),
    meters: {
      left: [
        { type: "cpus", style: "dots" },
        { type: "memory", style: "dots" },
        { type: "swap", style: "dots" },
      ],
      right: [
        { type: "tasks", style: "text" },
        { type: "load", style: "text" },
        { type: "uptime", style: "text" },
      ],
    },
    display: {
      treeView: false,
      hideKernelThreads: true,
      hideUserlandThreads: false,
      showThreadNames: false,
      showProgramPath: true,
      highlightBasename: true,
      highlightLargeNumbers: true,
      highlightThreads: true,
      highlightNewProcesses: false,
      shadowOtherUsers: false,
    },
    sort: { column: "cpu", descending: true },
    theme: { mode: "auto", accent: "cyan" },
    refreshMs: 1000,
  };
}

export function visibleColumns(config: ChtopConfig): ColumnId[] {
  return config.columns.filter((column) => column.visible).map((column) => column.id);
}

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);

export interface SanitizeResult {
  config: ChtopConfig;
  /** What was wrong in the input, one short line each. Absent keys are not issues. */
  issues: string[];
}

/** Turns any JSON value into a usable config, keeping every valid setting. */
export function sanitizeConfig(raw: unknown): SanitizeResult {
  const config = defaultConfig();
  const issues: string[] = [];
  if (!isObject(raw)) return { config, issues: ["config is not a JSON object"] };

  const oneOf = <V extends string>(value: unknown, allowed: readonly V[], fallback: V, at: string): V => {
    if (value === undefined) return fallback;
    if (allowed.includes(value as V)) return value as V;
    issues.push(`${at} has an unknown value`);
    return fallback;
  };
  const bool = (value: unknown, fallback: boolean, at: string): boolean => {
    if (value === undefined) return fallback;
    if (typeof value === "boolean") return value;
    issues.push(`${at} should be true or false`);
    return fallback;
  };
  const section = (key: string): Json => {
    const value = raw[key];
    if (value === undefined) return {};
    if (isObject(value)) return value;
    issues.push(`${key} should be an object`);
    return {};
  };

  if (Array.isArray(raw.columns)) {
    const seen = new Set<ColumnId>();
    const columns: ColumnConfig[] = [];
    raw.columns.forEach((entry: unknown, index) => {
      const id = isObject(entry) ? entry.id : undefined;
      if (!COLUMN_IDS.includes(id as ColumnId)) issues.push(`columns[${index}] is not a known column`);
      else if (seen.has(id as ColumnId)) issues.push(`columns[${index}] repeats ${String(id)}`);
      else {
        seen.add(id as ColumnId);
        columns.push({ id: id as ColumnId, visible: bool((entry as Json).visible, true, `columns[${index}].visible`) });
      }
    });
    if (columns.length > 0) {
      for (const id of COLUMN_IDS) if (!seen.has(id)) columns.push({ id, visible: false });
      config.columns = columns;
    }
  } else if (raw.columns !== undefined) issues.push("columns should be a list");
  if (!config.columns.some((column) => column.visible)) {
    issues.push("no column was visible, showing command");
    config.columns = config.columns.map((column) => (column.id === "command" ? { ...column, visible: true } : column));
  }

  const meters = section("meters");
  for (const side of ["left", "right"] as const) {
    const list = meters[side];
    if (list === undefined) continue;
    if (!Array.isArray(list)) {
      issues.push(`meters.${side} should be a list`);
      continue;
    }
    const kept: MeterConfig[] = [];
    list.forEach((entry: unknown, index) => {
      const at = `meters.${side}[${index}]`;
      if (!isObject(entry) || !METER_TYPES.includes(entry.type as MeterType)) issues.push(`${at} is not a known meter`);
      else if (kept.length >= MAX_METERS_PER_SIDE) issues.push(`${at} is over the limit of ${MAX_METERS_PER_SIDE}`);
      else kept.push({ type: entry.type as MeterType, style: oneOf(entry.style, METER_STYLES, "text", `${at}.style`) });
    });
    config.meters[side] = kept;
  }

  const display = section("display");
  for (const key of Object.keys(config.display) as (keyof DisplayConfig)[]) {
    config.display[key] = bool(display[key], config.display[key], `display.${key}`);
  }

  const sort = section("sort");
  config.sort.column = oneOf(sort.column, COLUMN_IDS, config.sort.column, "sort.column");
  config.sort.descending = bool(sort.descending, config.sort.descending, "sort.descending");

  const theme = section("theme");
  config.theme.mode = oneOf(theme.mode, THEME_MODES, config.theme.mode, "theme.mode");
  config.theme.accent = oneOf(theme.accent, ACCENTS, config.theme.accent, "theme.accent");

  if (raw.refreshMs !== undefined) {
    if (typeof raw.refreshMs === "number" && Number.isFinite(raw.refreshMs)) {
      config.refreshMs = clampRefresh(raw.refreshMs);
      if (config.refreshMs !== raw.refreshMs) issues.push(`refreshMs was moved into ${REFRESH_MIN_MS} to ${REFRESH_MAX_MS}`);
    } else issues.push("refreshMs should be a number");
  }
  return { config, issues };
}

export function clampRefresh(ms: number): number {
  return Math.max(REFRESH_MIN_MS, Math.min(REFRESH_MAX_MS, Math.round(ms)));
}

export function defaultConfigPath(home: string = os.homedir()): string {
  return path.join(home, ".config", "chtop", "config.json");
}

export interface LoadResult extends SanitizeResult {
  path: string;
  source: "file" | "defaults";
  /** Set when the file exists but could not be read or parsed. */
  error?: string;
}

/** Reads the config. A missing or broken file yields defaults and is never thrown or changed. */
export function loadConfig(file: string = defaultConfigPath()): LoadResult {
  const defaults = { path: file, source: "defaults" as const, config: defaultConfig(), issues: [] };
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return defaults;
    return { ...defaults, error: messageOf(error) };
  }
  try {
    return { path: file, source: "file", ...sanitizeConfig(JSON.parse(text.replace(/^\uFEFF/, ""))) };
  } catch (error) {
    return { ...defaults, error: `not valid JSON: ${messageOf(error)}` };
  }
}

export type SaveResult = { ok: true; path: string } | { ok: false; path: string; code: string; message: string };

/** Writes beside the target and renames over it, so a crash never leaves half a file. */
export function saveConfig(config: ChtopConfig, file: string = defaultConfigPath()): SaveResult {
  let temp: string | undefined;
  try {
    mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    const target = resolveLink(file);
    const name = `${target}.${process.pid}.${Date.now().toString(36)}.tmp`;
    const fd = openSync(name, "wx", 0o600);
    temp = name;
    try {
      writeFileSync(fd, `${JSON.stringify(sanitizeConfig(config).config, null, 2)}\n`);
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    renameSync(name, target);
    return { ok: true, path: file };
  } catch (error) {
    if (temp) {
      try {
        rmSync(temp, { force: true });
      } catch {
        // The original failure is the one worth reporting.
      }
    }
    return { ok: false, path: file, code: (error as NodeJS.ErrnoException).code ?? "UNKNOWN", message: messageOf(error) };
  }
}

/** A config symlinked from a dotfiles repo keeps its link. */
function resolveLink(file: string): string {
  try {
    return realpathSync(file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return file;
    throw error;
  }
}

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** Moves one item by delta places; out of range moves return the same list. */
export function moveItem<V>(list: readonly V[], index: number, delta: number): V[] {
  const to = index + delta;
  const next = [...list];
  if (index < 0 || index >= list.length || to < 0 || to >= list.length) return next;
  const [item] = next.splice(index, 1);
  next.splice(to, 0, item);
  return next;
}

/** Shows or hides a column. The last visible column stays visible. */
export function toggleColumn(config: ChtopConfig, id: ColumnId): ChtopConfig {
  const visible = visibleColumns(config);
  if (visible.length === 1 && visible[0] === id) return config;
  return { ...config, columns: config.columns.map((column) => (column.id === id ? { ...column, visible: !column.visible } : column)) };
}

export function moveColumn(config: ChtopConfig, id: ColumnId, delta: number): ChtopConfig {
  const index = config.columns.findIndex((column) => column.id === id);
  return { ...config, columns: moveItem(config.columns, index, delta) };
}

export function setMeters(config: ChtopConfig, side: MeterSide, meters: MeterConfig[]): ChtopConfig {
  return { ...config, meters: { ...config.meters, [side]: meters.slice(0, MAX_METERS_PER_SIDE) } };
}

export function canAddMeter(config: ChtopConfig, side: MeterSide): boolean {
  return config.meters[side].length < MAX_METERS_PER_SIDE;
}
