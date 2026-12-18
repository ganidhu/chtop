import type { CompareSnapshot, Group, Proc } from "./processes";

function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return (h >>> 0) / 4294967296;
}

function wave(seed: string, at: number, speed: number, base: number, spread: number): number {
  const phase = hash(seed) * Math.PI * 2;
  return Math.max(0, base + Math.sin(at / 1000 * speed + phase) * spread + Math.sin(at / 7300 * speed + phase * 2) * spread * 0.35);
}

function proc(pid: number, name: string, cpu: number, mem: number, rssMb: number): Proc {
  return { pid, cpu, mem, rssKb: rssMb * 1024, name, cmd: `/Applications/${name}.app/Contents/MacOS/${name}` };
}

function group(query: string, at: number, cpuBase: number, memBase: number, procsBase: number): Group {
  const cpuTotal = wave(`${query}:cpu`, at, 0.8, cpuBase, cpuBase * 0.42);
  const memTotal = wave(`${query}:mem`, at, 0.31, memBase, memBase * 0.12);
  const count = Math.max(2, Math.round(procsBase + Math.sin(at / 9000 + hash(query) * 7) * 2));
  const weights = Array.from({ length: count }, (_, i) => 0.25 + hash(`${query}:weight:${i}`));
  const weightTotal = weights.reduce((sum, weight) => sum + weight, 0);
  const rows: Proc[] = [];
  for (let i = 0; i < count; i++) {
    const share = weights[i] / weightTotal;
    const kind = i === 0 ? query : i === 1 ? `${query} Daemon` : `${query} Helper ${i}`;
    rows.push(proc(31000 + Math.floor(hash(query) * 20000) + i, kind, cpuTotal * share, memTotal * share, 40 + hash(kind) * 420));
  }
  return {
    query,
    procs: rows,
    cpu: rows.reduce((sum, row) => sum + row.cpu, 0),
    mem: rows.reduce((sum, row) => sum + row.mem, 0),
    rssKb: rows.reduce((sum, row) => sum + row.rssKb, 0),
  };
}

/** Deterministic-looking live data for trying the interface without reading ps. */
export function demoCompare(left: string, right: string, at = Date.now()): CompareSnapshot {
  return {
    at,
    groups: [group(left, at, 18.4, 8.6, 24), group(right, at, 5.9, 3.1, 17)],
  };
}
