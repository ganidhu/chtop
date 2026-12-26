import { cell, COLUMN_GAP, COLUMNS, defaultColumns, fitColumns, type ColumnId } from "./columns";
import { commandParts, fitCommand } from "./command";
import { fmtPct, fmtSize, fmtUptime, plural } from "./format";
import type { HtopSnapshot } from "./htop";
import { buildTable, type TableQuery } from "./table";

export interface PlainOptions {
  query: TableQuery;
  top: number;
  /** Characters per line. Without it, as when piped, commands are printed in full. */
  width?: number;
  columns?: ColumnId[];
}

/** A row of lit and unlit dots, the character form of the dot-matrix meters. */
export function textDots(fraction: number, count: number): string {
  const lit = fraction > 0 ? Math.max(1, Math.round(Math.min(1, fraction) * count)) : 0;
  return "•".repeat(lit) + "·".repeat(count - lit);
}

/** "57 · 512 threads · 3 running" */
export function tasksText({ tasks, threads, running }: HtopSnapshot["system"]["tasks"]): string {
  return [String(tasks), threads === null ? null : plural(threads, "thread"), `${running} running`].filter(Boolean).join(" · ");
}

export function loadText(load: [number, number, number]): string {
  return load.map((value) => value.toFixed(2)).join(" ");
}

/** One text snapshot of the full view. */
export function htopText(snapshot: HtopSnapshot, { query, top, width: limit, columns = defaultColumns() }: PlainOptions): string {
  const { system } = snapshot;
  const width = limit ?? 100;
  const lines: string[] = [];
  const half = Math.floor((width - 4) / 2);
  const dots = Math.max(8, half - 17);

  const cores = system.cores.map((core, i) => `${String(i).padStart(4)} ${textDots(core.total / 100, dots)} ${fmtPct(core.total).padStart(6)}`);
  // Like htop, the first half of the cores on the left and the rest beside them.
  const rows = Math.ceil(cores.length / 2);
  for (let i = 0; i < rows; i++) lines.push([cores[i], cores[i + rows]].filter(Boolean).join("    "));
  const meter = (label: string, used: number, total: number) =>
    `${label.padStart(4)} ${textDots(total > 0 ? used / total : 0, dots)} ${fmtSize(used)}/${fmtSize(total)}`;
  const left = [meter("mem", system.memory.usedKb, system.memory.totalKb), meter("swap", system.swap.usedKb, system.swap.totalKb), ""];
  const right = [`tasks  ${tasksText(system.tasks)}`, `load   ${loadText(system.load)}`, `uptime ${fmtUptime(system.uptimeSec)}`];
  right.forEach((text, i) => lines.push(`${left[i].padEnd(half + 4)}${text}`));
  lines.push("");

  const view = buildTable(snapshot.rows, query);
  const shown = fitColumns(columns, width, query.sort);
  const gap = " ".repeat(COLUMN_GAP);
  lines.push(shown.map((id) => cell(COLUMNS[id], COLUMNS[id].title)).join(gap));
  for (const { row, prefix } of view.rows.slice(0, top)) {
    let line = "";
    for (const id of shown) {
      if (line) line += gap;
      if (id !== "command") line += cell(COLUMNS[id], COLUMNS[id].text(row));
      else line += prefix + (limit ? fitCommand(commandParts(row.cmd), limit - line.length - prefix.length).join("") : row.cmd);
    }
    lines.push(limit && line.length > limit ? `${line.slice(0, limit - 1)}…` : line.trimEnd());
  }
  if (view.rows.length === 0) lines.push("(no matching processes)");
  if (snapshot.error) lines.push(`ps failed: ${snapshot.error}`);
  const more = view.rows.length - Math.min(top, view.rows.length);
  const scope = query.app ? `${query.app}: ` : "";
  lines.push(
    `-- ${scope}${plural(view.matched, "process", "processes")} · ${fmtPct(view.cpu)} cpu · ${fmtPct(view.mem)} mem · ${fmtSize(view.rssKb)}${more > 0 ? ` · ${more} more, see --top` : ""} --`,
  );
  return lines.join("\n") + "\n";
}

/** One JSON snapshot of the full view. */
export function htopJson(snapshot: HtopSnapshot, { query, top }: PlainOptions): string {
  const view = buildTable(snapshot.rows, query);
  const { at, ...system } = snapshot.system;
  return (
    JSON.stringify(
      {
        at: new Date(at).toISOString(),
        error: snapshot.error,
        system,
        query: { app: query.app, user: query.user, sort: query.sort, tree: query.tree ?? false },
        matched: { processes: view.matched, cpu: view.cpu, mem: view.mem, rssKb: view.rssKb },
        processes: view.rows.slice(0, top).map(({ row: { startedAt, startTicks, ...row }, depth }) => ({
          ...row,
          startedAt: new Date(startedAt).toISOString(),
          ...(query.tree ? { depth } : {}),
        })),
      },
      null,
      2,
    ) + "\n"
  );
}
