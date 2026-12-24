import { Box } from "@zenbu-labs/pixel";
import type { Color, Root } from "@zenbu-labs/pixel";
import { useEffect, useMemo, useRef } from "react";
import { fmtPct, fmtSize, fmtUptime } from "../../core/format";
import type { HtopSnapshot } from "../../core/htop";
import { loadText, tasksText } from "../../core/plain-htop";
import type { CpuUsage } from "../../core/system";
import type { Rgb } from "../../core/types";
import { FAINT, FG, INK, LEFT_RGB, MUTED, RIGHT_RGB, T, hash, rgba } from "../app";
import { CompareCanvas, type Segment } from "../compare-canvas";
import { theme, type Theme } from "../theme";
import type { MeterSpec } from "./config";
import { CORE_GAP, coreAt, coreLayout } from "./layout";
import { Line } from "./line";

/** Sizes everything on the main screen is measured in. */
export interface Metrics {
  fs: number;
  /** One character. */
  cw: number;
  /** One line. */
  rh: number;
  /** Drawing characters instead of pixels. */
  cells: boolean;
}

const METER_ROWS = 2;

/** One dot-matrix meter, drawn with the same canvas as the comparison. It animates only while its value moves. */
function PixelDots({ root, segments, width, m }: { root: Root; segments: Segment[]; width: number; m: Metrics }) {
  const surface = useMemo(() => root.createSurface(), [root]);
  const canvas = useMemo(() => new CompareCanvas({ present: (frame) => surface.present(frame) }, METER_ROWS), [surface]);
  const cell = Math.max(4, Math.round(m.fs * 0.5));
  // Whole dots only, so every meter ends on one.
  const pixels = Math.max(1, Math.floor((width * m.cw) / cell)) * cell;
  const height = METER_ROWS * cell;
  const timer = useRef<NodeJS.Timeout>();
  const colors: Theme = theme();

  useEffect(() => {
    canvas.resize(pixels, height, cell);
    canvas.setModel({ segments, hover: null, scanning: false, clearing: null });
    let last = Date.now();
    const tick = () => {
      const now = Date.now();
      if (!canvas.step((now - last) / 1000)) clearInterval(timer.current);
      last = now;
    };
    clearInterval(timer.current);
    timer.current = setInterval(tick, 33);
    tick();
  }, [canvas, pixels, height, cell, colors, segments.map((s) => s.fraction.toFixed(4)).join()]);

  useEffect(
    () => () => {
      clearInterval(timer.current);
      surface.close();
    },
    [surface],
  );

  return <Box surface={surface} style={{ width: pixels, height, flexShrink: 0 }} />;
}

/** The same meter as characters. */
function CharacterDots({ segments, width, m }: { segments: Segment[]; width: number; m: Metrics }) {
  const line = new Line();
  let sum = 0;
  for (const segment of segments) {
    sum += segment.fraction;
    // Rounding the running total keeps the parts from adding up to more than the whole.
    const end = Math.min(width, sum > 0 ? Math.max(1, Math.round(sum * width)) : 0);
    line.add("•".repeat(Math.max(0, end - line.length)), rgba(segment.color, 1));
  }
  line.add("·".repeat(Math.max(0, width - line.length)), FAINT);
  return <Spans line={line} m={m} />;
}

export function Spans({ line, m }: { line: Line; m: Metrics }) {
  return (
    <T fs={m.fs} style={{ width: line.length * m.cw }} spans={line.spans}>
      {line.text}
    </T>
  );
}

export function DotMeter(props: { root: Root; segments: Segment[]; width: number; m: Metrics }) {
  return props.m.cells ? <CharacterDots {...props} /> : <PixelDots {...props} />;
}

/** A short run of dots inside a table row. */
export function addDots(line: Line, fraction: number, count: number, color: Rgb, seed: number) {
  const lit = fraction > 0 ? Math.max(1, Math.round(Math.min(1, fraction) * count)) : 0;
  for (let i = 0; i < lit; i++) {
    const k = hash(i + seed * 31, seed);
    line.add("•", k > 0.9 ? INK : rgba(color, 0.55 + k * 0.45));
  }
  line.add("·".repeat(count - lit), FAINT);
}

const cpuSegments = (cpu: CpuUsage): Segment[] => [
  { id: "user", color: LEFT_RGB, fraction: cpu.user / 100 },
  { id: "nice", color: theme().slate, fraction: cpu.nice / 100 },
  { id: "system", color: theme().amber, fraction: cpu.system / 100 },
];

function memorySegments({ memory }: HtopSnapshot["system"]): Segment[] {
  const part = (kb: number | undefined) => (memory.totalKb > 0 ? Math.max(0, kb ?? 0) / memory.totalKb : 0);
  const { green, amber, slate } = theme();
  const wired = part(memory.wiredKb);
  const compressed = part(memory.compressedKb);
  return [
    { id: "used", color: green, fraction: Math.max(0, part(memory.usedKb) - wired - compressed) },
    { id: "wired", color: RIGHT_RGB, fraction: wired },
    { id: "compressed", color: amber, fraction: compressed },
    { id: "buffers", color: LEFT_RGB, fraction: part(memory.buffersKb) },
    { id: "cached", color: slate, fraction: part(memory.cachedKb) },
  ];
}

/** Every core, in as many columns as fit. Falls back to the average on machines with too many. */
export function CoreMeters({ root, system, width, maxRows, m }: { root: Root; system: HtopSnapshot["system"]; width: number; maxRows: number; m: Metrics }) {
  const layout = coreLayout(system.cores.length, width, maxRows);
  if (!layout) return <LabelledMeter label="cpu" value={`${fmtPct(system.cpu.total)} of ${system.cores.length} cores`} segments={cpuSegments(system.cpu)} root={root} width={width} m={m} />;
  const label = String(system.cores.length - 1).length;
  const number = layout.compact ? 4 : 6;
  const dots = layout.width - label - number - 2;
  return (
    <Box style={{ gap: CORE_GAP * m.cw, flexShrink: 0 }}>
      {Array.from({ length: layout.columns }, (_, column) => (
        <Box key={column} style={{ flexDirection: "column", width: layout.width * m.cw, flexShrink: 0 }}>
          {Array.from({ length: layout.rows }, (_, row) => {
            const i = coreAt(layout, column, row);
            const core = system.cores[i];
            if (!core) return null;
            const total = layout.compact ? `${Math.round(core.total)}%` : fmtPct(core.total);
            return (
              <Box key={i} style={{ alignItems: "center", gap: m.cw, height: m.rh, flexShrink: 0 }}>
                <T fs={m.fs} color={MUTED} style={{ width: label * m.cw }}>{String(i).padStart(label)}</T>
                <DotMeter root={root} segments={cpuSegments(core)} width={dots} m={m} />
                <T fs={m.fs} color={core.total >= 1 ? FG : MUTED} bold={core.total >= 50} style={{ width: number * m.cw }}>{total.padStart(number)}</T>
              </Box>
            );
          })}
        </Box>
      ))}
    </Box>
  );
}

const LABEL = 7;
const VALUE = 12;

function LabelledMeter({ label, value, segments, root, width, m }: { label: string; value: string; segments: Segment[]; root: Root; width: number; m: Metrics }) {
  const room = Math.max(VALUE, value.length);
  return (
    <Box style={{ alignItems: "center", gap: m.cw, height: m.rh, flexShrink: 0 }}>
      <T fs={m.fs} color={MUTED} style={{ width: LABEL * m.cw }}>{label}</T>
      <DotMeter root={root} segments={segments} width={Math.max(4, width - LABEL - room - 2)} m={m} />
      <T fs={m.fs} style={{ width: room * m.cw }}>{value.padStart(room)}</T>
    </Box>
  );
}

function TextMeter({ label, value, color = FG, m }: { label: string; value: string; color?: Color; m: Metrics }) {
  return (
    <Box style={{ alignItems: "center", gap: m.cw, height: m.rh, flexShrink: 0 }}>
      <T fs={m.fs} color={MUTED} style={{ width: LABEL * m.cw }}>{label}</T>
      <T fs={m.fs} color={color}>{value}</T>
    </Box>
  );
}

/** One header meter. Kinds chtop has no reading for draw nothing. */
export function Meter({ spec, root, system, width, m }: { spec: MeterSpec; root: Root; system: HtopSnapshot["system"]; width: number; m: Metrics }) {
  const { memory, swap } = system;
  const measured = (label: string, value: string, segments: Segment[]) =>
    spec.style === "text" ? <TextMeter label={label} value={value} m={m} /> : <LabelledMeter label={label} value={value} segments={segments} root={root} width={width} m={m} />;
  switch (spec.type) {
    case "cpu":
      return measured("cpu", fmtPct(system.cpu.total), cpuSegments(system.cpu));
    case "memory":
      return measured("mem", `${fmtSize(memory.usedKb)}/${fmtSize(memory.totalKb)}`, memorySegments(system));
    case "swap":
      return swap.totalKb > 0
        ? measured("swap", `${fmtSize(swap.usedKb)}/${fmtSize(swap.totalKb)}`, [{ id: "swap", color: theme().red, fraction: swap.usedKb / swap.totalKb }])
        : measured("swap", "none", []);
    case "tasks":
      return <TextMeter label="tasks" value={tasksText(system.tasks)} m={m} />;
    case "load":
      return <TextMeter label="load" value={loadText(system.load)} m={m} />;
    case "uptime":
      return <TextMeter label="uptime" value={fmtUptime(system.uptimeSec)} m={m} />;
    case "clock":
      return <TextMeter label="time" value={new Date(system.at).toTimeString().slice(0, 8)} m={m} />;
    case "hostname":
      return <TextMeter label="host" value={system.hostname} m={m} />;
    default:
      return null;
  }
}
