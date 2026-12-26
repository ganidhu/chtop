import { fmtCpuTime, fmtSize, fmtStarted } from "./format";
import type { ProcessRow, ProcessSortKey } from "./processes";

/** Every column can be sorted by, so a column is named by its sort key. */
export type ColumnId = ProcessSortKey;

export interface Column {
  id: ColumnId;
  title: string;
  /** Characters. The command column takes what is left. */
  width: number;
  align: "left" | "right";
  text(row: ProcessRow): string;
}

const none = "-";

export const COLUMNS: Record<ColumnId, Column> = {
  pid: { id: "pid", title: "pid", width: 7, align: "right", text: (row) => String(row.pid) },
  ppid: { id: "ppid", title: "ppid", width: 7, align: "right", text: (row) => String(row.ppid) },
  user: { id: "user", title: "user", width: 10, align: "left", text: (row) => row.user },
  priority: { id: "priority", title: "pri", width: 3, align: "right", text: (row) => (row.pri === null || row.pri <= -100 ? "rt" : String(row.pri)) },
  nice: { id: "nice", title: "ni", width: 3, align: "right", text: (row) => (row.ni === null ? none : String(row.ni)) },
  virt: { id: "virt", title: "virt", width: 5, align: "right", text: (row) => fmtSize(row.virtKb) },
  res: { id: "res", title: "res", width: 5, align: "right", text: (row) => fmtSize(row.rssKb) },
  shr: { id: "shr", title: "shr", width: 5, align: "right", text: (row) => (row.shrKb === null ? none : fmtSize(row.shrKb)) },
  state: { id: "state", title: "s", width: 1, align: "left", text: (row) => row.state },
  cpu: { id: "cpu", title: "cpu%", width: 5, align: "right", text: (row) => row.cpu.toFixed(1) },
  mem: { id: "mem", title: "mem%", width: 4, align: "right", text: (row) => row.mem.toFixed(1) },
  time: { id: "time", title: "time+", width: 8, align: "right", text: (row) => fmtCpuTime(row.timeSec) },
  threads: { id: "threads", title: "thr", width: 4, align: "right", text: (row) => (row.threads === null ? none : String(row.threads)) },
  started: { id: "started", title: "start", width: 5, align: "right", text: (row) => fmtStarted(row.startedAt) },
  command: { id: "command", title: "command", width: 0, align: "left", text: (row) => row.cmd },
};

/** htop's own column order. macOS has no shared memory figure, so it goes without that column. */
export function defaultColumns(platform: NodeJS.Platform = process.platform): ColumnId[] {
  const all: ColumnId[] = ["pid", "user", "priority", "nice", "virt", "res", "shr", "state", "cpu", "mem", "time", "command"];
  return platform === "darwin" ? all.filter((id) => id !== "shr") : all;
}

/** Characters between columns. */
export const COLUMN_GAP = 2;

/** What to give up first when the terminal is narrow. */
const DROP_ORDER: ColumnId[] = ["threads", "started", "ppid", "shr", "priority", "nice", "virt", "time", "state", "user", "res", "mem"];

/** Drops the least important columns until the command column has room to be useful. */
export function fitColumns(ids: readonly ColumnId[], width: number, keep?: ColumnId, minCommand = 24): ColumnId[] {
  const kept = [...ids];
  const used = () => kept.reduce((sum, id) => sum + COLUMNS[id].width + COLUMN_GAP, 0);
  for (const id of DROP_ORDER) {
    if (used() + minCommand <= width) break;
    const at = kept.indexOf(id);
    // The sorted column stays, or the order of the rows would look random.
    if (at >= 0 && id !== keep) kept.splice(at, 1);
  }
  return kept;
}

/** A column's text for one row, cut and padded to the column's width. */
export function cell(column: Column, text: string): string {
  if (column.width === 0) return text;
  const cut = text.length > column.width ? `${text.slice(0, column.width - 1)}…` : text;
  return column.align === "right" ? cut.padStart(column.width) : cut.padEnd(column.width);
}
