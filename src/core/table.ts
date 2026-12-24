import { matchApp, sortRows, type ProcessRow, type ProcessSortKey } from "./processes";
import { buildTree, type TreeRow } from "./tree";

/** What the process table should show, and in which order. */
export interface TableQuery {
  sort: ProcessSortKey;
  invert?: boolean;
  tree?: boolean;
  folded?: ReadonlySet<number>;
  /** Only processes attributed to this app, matched the way compare matches. */
  app?: string;
  user?: string;
  /** Only commands containing this text. "a|b" matches either, as in htop. */
  filter?: string;
  hideKernelThreads?: boolean;
}

export interface TableView {
  rows: TreeRow<ProcessRow>[];
  /** Processes that passed the filters, including folded ones. */
  matched: number;
  cpu: number;
  mem: number;
  rssKb: number;
}

export function matchesText(row: ProcessRow, filter: string): boolean {
  const words = filter.toLowerCase().split("|").filter(Boolean);
  if (words.length === 0) return true;
  const cmd = row.cmd.toLowerCase();
  return words.some((word) => cmd.includes(word));
}

/** Filters, sorts and arranges a process table for display. */
export function buildTable(all: readonly ProcessRow[], query: TableQuery): TableView {
  const app = query.app?.trim().toLowerCase();
  const matched = all.filter(
    (row) =>
      !(query.hideKernelThreads && row.kernel) &&
      (!query.user || row.user === query.user) &&
      (!app || matchApp(row.cmd, app) !== null) &&
      (!query.filter || matchesText(row, query.filter)),
  );
  const sorted = sortRows(matched, query.sort, query.invert);
  const rows = query.tree
    ? buildTree(sorted, { folded: query.folded, parents: new Map(all.map((row) => [row.pid, row.ppid])) })
    : sorted.map((row) => ({ row, depth: 0, prefix: "", parent: false, folded: false, hidden: 0 }));
  const sum = (key: "cpu" | "mem" | "rssKb") => matched.reduce((total, row) => total + row[key], 0);
  return { rows, matched: matched.length, cpu: sum("cpu"), mem: sum("mem"), rssKb: sum("rssKb") };
}

/** Everyone who owns a process, busiest owner first. */
export function listUsers(rows: readonly ProcessRow[]): string[] {
  const counts = new Map<string, number>();
  for (const row of rows) counts.set(row.user, (counts.get(row.user) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([user]) => user);
}
