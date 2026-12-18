import { fmtPct, fmtRss } from "./format";
import { sortProcs, verdict, type CompareSnapshot, type SortKey } from "./processes";

export function snapshotText(snapshot: CompareSnapshot, sort: SortKey = "cpu", top = 12): string {
  const lines: string[] = [];
  for (const group of snapshot.groups) {
    lines.push(`== ${group.query} ==`);
    lines.push(
      `  procs: ${group.procs.length}  CPU: ${fmtPct(group.cpu)}  MEM: ${fmtPct(group.mem)}  RSS: ${fmtRss(group.rssKb)}`,
    );
    for (const row of sortProcs(group.procs, sort).slice(0, top)) {
      lines.push(`  ${String(row.pid).padStart(7)}  ${row.cpu.toFixed(1).padStart(5)}%  ${row.mem.toFixed(1).padStart(5)}%  ${row.name}`);
    }
    if (group.procs.length === 0) lines.push("  (no matching processes)");
  }
  if (snapshot.error) lines.push(`ps failed: ${snapshot.error}`);
  lines.push(`-- ${verdict(snapshot.groups[0], snapshot.groups[1])} --`);
  return lines.join("\n") + "\n";
}

export function snapshotJson(snapshot: CompareSnapshot, sort: SortKey = "cpu", top = 12): string {
  const [left, right] = snapshot.groups;
  return (
    JSON.stringify(
      {
        at: new Date(snapshot.at).toISOString(),
        verdict: verdict(left, right),
        error: snapshot.error,
        apps: snapshot.groups.map((group) => ({
          query: group.query,
          processes: group.procs.length,
          cpu: group.cpu,
          mem: group.mem,
          rssKb: group.rssKb,
          top: sortProcs(group.procs, sort)
            .slice(0, top)
            .map((row) => ({ pid: row.pid, cpu: row.cpu, mem: row.mem, rssKb: row.rssKb, name: row.name })),
        })),
      },
      null,
      2,
    ) + "\n"
  );
}
