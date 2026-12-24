// Interface language adapted from govijr/fix-storage (MIT): one monospace
// face, color and weight for hierarchy, no panels, dot-matrix meters.
import { Box, Text, useRect, useTerminalColors } from "@zenbu-labs/pixel";
import type { Color, NodeHandle, Root, Style, TextSpan } from "@zenbu-labs/pixel";
import { useEffect, useMemo, useRef, useSyncExternalStore, type ReactNode } from "react";
import { ago, fmtPct, fmtRss, plural } from "../core/format";
import { combinedUsage, sortProcs, verdict, type CompareSnapshot, type Group, type Proc } from "../core/processes";
import type { Rgb } from "../core/types";
import { BAR_ROWS, CompareCanvas, HEADROOM_ROWS, type CompareModel } from "./compare-canvas";
import type { CompareStore, UiState } from "./store";
import { setTheme, theme, themeFrom, type Theme } from "./theme";

export let BG: Rgb = [0, 0, 0];
export let FG: Color = "#e6e6e6";
export let MUTED: Color = "#8c8c8c";
export let FAINT: Color = "#4f4f4f";
export let SOFT: Color = "#b5b5b5";
export let PANEL: Color = "#1c1c1c";
export let TRACK: Color = "#141414";
export let INK: Color = "#ffffff";
export let RED: Color = "#f87171";
export let GREEN: Color = "#4ade80";
export let AMBER: Color = "#fbbf24";

export const LEFT_RGB: Rgb = [34, 211, 238];
export const RIGHT_RGB: Rgb = [74, 222, 128];
export let LEFT: Color = "#22d3ee";
export let RIGHT: Color = "#4ade80";

export function applyTheme(t: Theme) {
  setTheme(t);
  const c = (rgb: Rgb): Color => rgba(rgb, 1);
  BG = t.bg;
  FG = c(t.fg);
  MUTED = c(t.muted);
  FAINT = c(t.faint);
  SOFT = c(t.soft);
  PANEL = c(t.panel);
  TRACK = c(t.track);
  INK = c(t.ink);
  RED = c(t.red);
  GREEN = c(t.green);
  AMBER = c(t.amber);
  LEFT = c(LEFT_RGB);
  RIGHT = c(RIGHT_RGB);
}

export const rgba = (c: Rgb, a: number): Color => [c[0], c[1], c[2], Math.round(Math.max(0, Math.min(1, a)) * 255)] as unknown as Color;
export const ch = (fs: number, n: number) => fs * 0.6 * n;

interface Ctx {
  state: UiState;
  store: CompareStore;
  fs: number;
}

export function T({
  children,
  fs,
  color = FG,
  bold,
  style,
  spans,
  onClick,
}: {
  children: ReactNode;
  fs: number;
  color?: Color;
  bold?: boolean;
  style?: Style;
  spans?: TextSpan[];
  onClick?: () => void;
}) {
  return (
    <Text
      spans={spans}
      style={{
        fontFamily: "monospace",
        fontSize: fs,
        color,
        fontWeight: bold ? 700 : 400,
        selectable: false,
        wrap: false,
        flexShrink: 0,
        ...(onClick ? { pointerShape: "pointer", hoverColor: FG } : {}),
        ...style,
      }}
      onClick={onClick}
    >
      {children}
    </Text>
  );
}

export function Hint({ k, label, fs, color = MUTED, keyColor = FG, onClick }: { k: string; label: string; fs: number; color?: Color; keyColor?: Color; onClick?: () => void }) {
  return (
    <Box style={{ flexShrink: 0, pointerShape: onClick ? "pointer" : "default" }} onClick={onClick}>
      <T fs={fs} color={keyColor} bold>
        {k}
      </T>
      <T fs={fs} color={color} style={onClick ? { hoverColor: FG } : undefined}>
        {" " + label}
      </T>
    </Box>
  );
}

export function hash(a: number, b: number): number {
  let h = Math.imul(a + 374761393, 668265263) ^ Math.imul(b + 1274126177, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 3266489917);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function Dots({ fraction, color, count, fs, seed, rows = 1, dim = false }: { fraction: number; color: Rgb; count: number; fs: number; seed: number; rows?: number; dim?: boolean }) {
  const dot = Math.max(2, Math.round(fs * 0.26));
  const gap = Math.max(1, Math.round(fs * 0.14));
  const lit = fraction > 0 ? Math.max(1, Math.round(Math.min(1, fraction) * count)) : 0;
  return (
    <Box style={{ flexDirection: "column", gap, flexShrink: 0, justifyContent: "center" }}>
      {Array.from({ length: rows }, (_, r) => (
        <Box key={r} style={{ gap }}>
          {Array.from({ length: count }, (_, i) => {
            const on = i < lit;
            const k = hash(i + seed * 31, r + seed);
            const fill: Color = !on ? PANEL : k > 0.9 && !dim ? INK : rgba(color, dim ? 0.35 : 0.55 + k * 0.45);
            return <Box key={i} style={{ width: dot, height: dot, cornerRadius: dot / 2, background: fill }} />;
          })}
        </Box>
      ))}
    </Box>
  );
}

function ordered(snapshot: CompareSnapshot | null, swapped: boolean): [Group, Group] {
  if (!snapshot) {
    return [
      { query: "", procs: [], cpu: 0, mem: 0, rssKb: 0 },
      { query: "", procs: [], cpu: 0, mem: 0, rssKb: 0 },
    ];
  }
  return swapped ? [snapshot.groups[1], snapshot.groups[0]] : snapshot.groups;
}

function meterModel(state: UiState): CompareModel {
  const [left, right] = ordered(state.snapshot, state.swapped);
  const total = left.cpu + right.cpu;
  return {
    segments: [
      { id: "left", color: LEFT_RGB, fraction: total > 0 ? left.cpu / total : 0 },
      { id: "right", color: RIGHT_RGB, fraction: total > 0 ? right.cpu / total : 0 },
    ],
    hover: null,
    scanning: state.loading,
    clearing: null,
  };
}

function CellCompareMeter({ state, fs }: { state: UiState; fs: number }) {
  const [left, right] = ordered(state.snapshot, state.swapped);
  const total = left.cpu + right.cpu;
  const lf = total > 0 ? left.cpu / total : 0;
  const rf = total > 0 ? right.cpu / total : 0;
  const rest = Math.max(0, 1 - lf - rf);
  return (
    <Box style={{ width: "100%", height: fs * 3.2, flexShrink: 0, alignItems: "center" }}>
      {lf > 0 ? <Box style={{ flexGrow: lf, flexBasis: 0, height: fs * 0.45, background: rgba(LEFT_RGB, 0.9) }} /> : null}
      {rf > 0 ? <Box style={{ flexGrow: rf, flexBasis: 0, height: fs * 0.45, background: rgba(RIGHT_RGB, 0.9) }} /> : null}
      {total <= 0 || rest > 0 ? <Box style={{ flexGrow: Math.max(rest, total <= 0 ? 1 : 0), flexBasis: 0, height: fs * 0.45, background: TRACK }} /> : null}
    </Box>
  );
}

function CompareMeter({ root, store, fs }: { root: Root; store: CompareStore; fs: number }) {
  const ref = useRef<NodeHandle>(null);
  const rect = useRect(ref);
  const surface = useMemo(() => root.createSurface(), [root]);
  const canvas = useMemo(() => new CompareCanvas({ present: (frame) => surface.present(frame) }), [surface]);
  const cell = Math.max(4, Math.round(fs * 0.62));
  const height = (BAR_ROWS + HEADROOM_ROWS) * cell;

  useEffect(() => {
    if (rect) canvas.resize(rect.width, rect.height, cell);
  }, [canvas, rect?.width, rect?.height, cell]);

  useEffect(() => {
    let last = Date.now();
    let idle = 0;
    let previous: UiState | undefined;
    let previousTheme: Theme | undefined;
    let moving = true;
    const tick = (now: number) => {
      const state = store.get();
      if (!moving && state === previous && previousTheme === theme()) return;
      previous = state;
      previousTheme = theme();
      canvas.setModel(meterModel(state));
      moving = canvas.step((now - last) / 1000);
      last = now;
      idle = moving ? 0 : 3;
    };
    const timer = setInterval(() => {
      if (idle > 0 && --idle > 0) return;
      tick(Date.now());
    }, 33);
    return () => clearInterval(timer);
  }, [canvas, store, rect?.width, rect?.height, cell]);

  useEffect(() => () => surface.close(), [surface]);

  return <Box ref={ref} surface={surface} style={{ width: "100%", height, flexShrink: 0 }} />;
}

function Header({ state, fs }: Ctx) {
  const [left, right] = ordered(state.snapshot, state.swapped);
  const combined = combinedUsage(left, right);
  return (
    <Box style={{ justifyContent: "space-between", gap: fs * 2, flexShrink: 0 }}>
      <Box style={{ flexShrink: 0 }}>
        <T fs={fs} bold>chtop</T>
        <T fs={fs} color={FAINT} style={{ margin: { left: ch(fs, 2) } }}>compare</T>
        <T fs={fs} color={LEFT} bold style={{ margin: { left: ch(fs, 2) } }}>{left.query || "…"}</T>
        <T fs={fs} color={FAINT} style={{ margin: { left: ch(fs, 1), right: ch(fs, 1) } }}>vs</T>
        <T fs={fs} color={RIGHT} bold>{right.query || "…"}</T>
      </Box>
      <Box style={{ flexShrink: 1, minWidth: 0, justifyContent: "end" }}>
        <T fs={fs} color={state.paused ? AMBER : state.loading ? MUTED : GREEN}>{state.paused ? "paused" : state.loading ? "sampling" : "live"}</T>
        <T fs={fs} color={FAINT} style={{ margin: { left: ch(fs, 2) } }}>
          {`${fmtPct(combined.cpu)} combined · ${plural(combined.procs, "process", "processes")}`}
        </T>
      </Box>
    </Box>
  );
}

function Summary({ state, fs }: Ctx) {
  const [left, right] = ordered(state.snapshot, state.swapped);
  const cpuMax = Math.max(left.cpu, right.cpu, 0.01);
  return (
    <Box style={{ justifyContent: "space-between", flexShrink: 0, gap: fs * 2 }}>
      <Box style={{ flexShrink: 0, alignItems: "center", gap: fs }}>
        <T fs={fs} color={LEFT}>■</T>
        <T fs={fs} bold>{fmtPct(left.cpu)}</T>
        <T fs={fs} color={MUTED}>cpu</T>
        <T fs={fs}>{fmtRss(left.rssKb)}</T>
        <Dots fraction={left.cpu / cpuMax} color={LEFT_RGB} count={12} fs={fs} seed={11} />
      </Box>
      <T fs={fs} color={MUTED} style={{ flexShrink: 1, ellipsis: true }}>{state.snapshot ? verdict(left, right) : "matching processes…"}</T>
      <Box style={{ flexShrink: 0, alignItems: "center", gap: fs }}>
        <Dots fraction={right.cpu / cpuMax} color={RIGHT_RGB} count={12} fs={fs} seed={23} />
        <T fs={fs} bold>{fmtPct(right.cpu)}</T>
        <T fs={fs} color={MUTED}>cpu</T>
        <T fs={fs}>{fmtRss(right.rssKb)}</T>
        <T fs={fs} color={RIGHT}>■</T>
      </Box>
    </Box>
  );
}

function ProcessLine({ row, index, color, fs, maxCpu }: { row: Proc; index: number; color: Rgb; fs: number; maxCpu: number }) {
  return (
    <Box style={{ alignItems: "center", gap: ch(fs, 2), height: fs * 1.55, flexShrink: 0 }}>
      <T fs={fs} color={FAINT} style={{ width: ch(fs, 9), justifyContent: "end" }}>{String(row.pid).padStart(7)}</T>
      <T fs={fs} color={row.cpu >= 1 ? FG : MUTED} bold={row.cpu >= 5} style={{ width: ch(fs, 8), justifyContent: "end" }}>{row.cpu.toFixed(1).padStart(5) + "%"}</T>
      <T fs={fs} color={MUTED} style={{ width: ch(fs, 8), justifyContent: "end" }}>{row.mem.toFixed(1).padStart(5) + "%"}</T>
      <T fs={fs} color={MUTED} style={{ width: ch(fs, 9), justifyContent: "end" }}>{fmtRss(row.rssKb).padStart(6)}</T>
      <T fs={fs} color={SOFT} style={{ flexGrow: 1, flexShrink: 1, minWidth: 0, ellipsis: true }}>{row.name}</T>
      <Dots fraction={row.cpu / Math.max(maxCpu, 0.01)} color={color} count={8} fs={fs} seed={index + row.pid} dim={row.cpu < 0.05} />
    </Box>
  );
}

function AppColumn({ group, other, color, state, fs, side }: { group: Group; other: Group; color: Rgb; state: UiState; fs: number; side: "left" | "right" }) {
  const ref = useRef<NodeHandle>(null);
  const rect = useRect(ref);
  const rowHeight = fs * 1.55;
  const reserved = fs * 10;
  const fit = rect ? Math.max(0, Math.min(state.top, Math.floor((rect.height - reserved) / rowHeight))) : Math.min(state.top, 12);
  const sorted = sortProcs(group.procs, state.sort);
  const rows = sorted.slice(0, sorted.length > 0 ? Math.max(1, fit) : 0);
  const maxCpu = Math.max(0.01, ...group.procs.map((row) => row.cpu));
  const totalCpu = group.cpu + other.cpu;
  const totalMem = group.mem + other.mem;
  return (
    <Box
      ref={ref}
      style={{
        flexDirection: "column",
        flexGrow: 1,
        flexBasis: 0,
        minWidth: 0,
        flexShrink: 1,
        background: PANEL,
        cornerRadius: fs * 0.55,
        border: { width: 1, color: TRACK },
        padding: { left: fs * 1.1, right: fs * 1.1, top: fs * 0.65, bottom: fs * 0.75 },
      }}
    >
      <Box style={{ alignItems: "center", gap: fs, height: fs * 1.8, flexShrink: 0 }}>
        <T fs={fs} color={color}>■</T>
        <T fs={fs} bold color={FG} style={{ flexShrink: 1, ellipsis: true, minWidth: 0 }}>{group.query}</T>
        <T fs={fs} color={FAINT}>{plural(group.procs.length, "process", "processes")}</T>
      </Box>
      <Box style={{ flexShrink: 0, margin: { bottom: fs * 0.5 } }}>
        <T fs={fs} bold>{fmtPct(group.cpu)}</T>
        <T fs={fs} color={MUTED} style={{ margin: { left: ch(fs, 1), right: ch(fs, 1) } }}>cpu ·</T>
        <T fs={fs}>{fmtPct(group.mem)}</T>
        <T fs={fs} color={MUTED} style={{ margin: { left: ch(fs, 1), right: ch(fs, 1) } }}>mem ·</T>
        <T fs={fs}>{fmtRss(group.rssKb)}</T>
      </Box>
      <Box style={{ flexShrink: 0, margin: { bottom: fs * 0.35 }, gap: ch(fs, 2) }}>
        <T fs={fs} color={FAINT} style={{ width: ch(fs, 9), justifyContent: "end" }}>pid</T>
        <T fs={fs} color={FAINT} style={{ width: ch(fs, 8), justifyContent: "end" }}>cpu</T>
        <T fs={fs} color={FAINT} style={{ width: ch(fs, 8), justifyContent: "end" }}>mem</T>
        <T fs={fs} color={FAINT} style={{ width: ch(fs, 9), justifyContent: "end" }}>rss</T>
        <T fs={fs} color={FAINT} style={{ margin: { left: ch(fs, 1) } }}>process</T>
      </Box>
      {rows.map((row, index) => (
        <ProcessLine key={row.pid} row={row} index={index} color={color} fs={fs} maxCpu={maxCpu} />
      ))}
      {rows.length === 0 ? <T fs={fs} color={FAINT} style={{ height: fs * 1.6 }}>no matching processes</T> : null}
      {sorted.length > rows.length && rows.length > 0 ? <T fs={fs} color={FAINT} style={{ height: fs * 1.45 }}>{`+${sorted.length - rows.length} more`}</T> : null}
      <Box style={{ flexGrow: 1 }} />
      <Box style={{ flexDirection: "column", gap: fs * 0.25, flexShrink: 0, margin: { top: fs * 0.5 } }}>
        <Box style={{ alignItems: "center", gap: fs }}>
          <T fs={fs} color={MUTED} style={{ width: ch(fs, 7) }}>share</T>
          <Dots fraction={totalCpu > 0 ? group.cpu / totalCpu : 0} color={color} count={22} fs={fs} seed={side === "left" ? 41 : 43} rows={2} />
          <T fs={fs} color={FAINT}>{totalCpu > 0 ? `${Math.round((group.cpu / totalCpu) * 100)}% cpu` : "idle"}</T>
        </Box>
        <Box style={{ alignItems: "center", gap: fs }}>
          <T fs={fs} color={MUTED} style={{ width: ch(fs, 7) }}>mem</T>
          <Dots fraction={totalMem > 0 ? group.mem / totalMem : 0} color={color} count={22} fs={fs} seed={side === "left" ? 47 : 53} />
          <T fs={fs} color={FAINT}>{totalMem > 0 ? `${Math.round((group.mem / totalMem) * 100)}% of pair` : "none"}</T>
        </Box>
      </Box>
    </Box>
  );
}

function SplitDots({ left, right, fs, label }: { left: Group; right: Group; fs: number; label: "cpu" | "mem" }) {
  const lv = label === "cpu" ? left.cpu : left.mem;
  const rv = label === "cpu" ? right.cpu : right.mem;
  const total = lv + rv;
  const count = 42;
  const cut = total > 0 ? Math.max(1, Math.round((lv / total) * count)) : 0;
  const dot = Math.max(2, Math.round(fs * 0.26));
  const gap = Math.max(1, Math.round(fs * 0.14));
  return (
    <Box style={{ alignItems: "center", gap: fs, flexShrink: 0 }}>
      <T fs={fs} color={MUTED} style={{ width: ch(fs, 5) }}>{label}</T>
      <T fs={fs} color={LEFT} style={{ width: ch(fs, 9), justifyContent: "end" }}>{fmtPct(lv).padStart(6)}</T>
      <Box style={{ gap, flexShrink: 0 }}>
        {Array.from({ length: count }, (_, i) => {
          const color = i < cut ? LEFT_RGB : RIGHT_RGB;
          const k = hash(i, label === "cpu" ? 7 : 11);
          const fill: Color = total <= 0 ? PANEL : k > 0.92 ? INK : rgba(color, 0.55 + k * 0.45);
          return <Box key={i} style={{ width: dot, height: dot, cornerRadius: dot / 2, background: fill }} />;
        })}
      </Box>
      <T fs={fs} color={RIGHT} style={{ width: ch(fs, 9) }}>{fmtPct(rv).padStart(6)}</T>
      <T fs={fs} color={FAINT}>{total <= 0 ? "both idle" : `${Math.round((lv / total) * 100)}:${Math.round((rv / total) * 100)}`}</T>
    </Box>
  );
}

function BottomCompare({ state, fs }: Ctx) {
  const [left, right] = ordered(state.snapshot, state.swapped);
  return (
    <Box style={{ flexDirection: "column", gap: fs * 0.35, flexShrink: 0, margin: { top: fs * 0.35 } }}>
      <SplitDots left={left} right={right} fs={fs} label="cpu" />
      <SplitDots left={left} right={right} fs={fs} label="mem" />
    </Box>
  );
}

function Footer({ state, store, fs, quit }: Ctx & { quit: () => void }) {
  return (
    <Box style={{ justifyContent: "space-between", gap: fs * 2, flexShrink: 0, margin: { top: fs * 0.4 } }}>
      <T fs={fs} color={FAINT}>
        {`sort ${state.sort} · ${state.updatedAt ? ago(Date.now() - state.updatedAt) : "waiting"}${state.paused ? " · paused" : ""}`}
      </T>
      <Box style={{ gap: ch(fs, 3), flexShrink: 0 }}>
        <Hint fs={fs} k="q" label="quit" onClick={quit} />
        <Hint fs={fs} k="s" label="sort" onClick={() => store.toggleSort()} />
        <Hint fs={fs} k="x" label="swap" onClick={() => store.swap()} />
        <Hint fs={fs} k="space" label="pause" onClick={() => store.togglePaused()} />
        <Hint fs={fs} k="r" label="refresh" onClick={() => void store.refresh(true)} />
      </Box>
    </Box>
  );
}

export function App({ root, store, forceTheme, quit }: { root: Root; store: CompareStore; forceTheme?: "light" | "dark"; quit: () => void }) {
  const colors = useTerminalColors();
  const themeValue = useMemo(() => themeFrom(colors, forceTheme), [colors, forceTheme]);
  applyTheme(themeValue);
  const state = useSyncExternalStore((listener) => store.subscribe(listener), () => store.get());
  const info = root.info;
  const cells = info.renderer === "cells";
  const fs = Math.round(info.basePx * 0.85);
  const [left, right] = ordered(state.snapshot, state.swapped);
  const ctx = { state, store, fs };

  return (
    <Box
      style={{
        flexDirection: "column",
        width: "100%",
        height: "100%",
        padding: { left: fs * 1.4, right: fs * 1.4, top: fs, bottom: fs * 0.9 },
        gap: fs * 0.7,
        background: rgba(BG, 1),
      }}
    >
      <Header {...ctx} />
      {cells ? <CellCompareMeter state={state} fs={fs} /> : <CompareMeter root={root} store={store} fs={fs} />}
      <Summary {...ctx} />
      <Box style={{ flexGrow: 1, flexShrink: 1, gap: fs * 1.4 }}>
        <AppColumn group={left} other={right} color={LEFT_RGB} state={state} fs={fs} side="left" />
        <AppColumn group={right} other={left} color={RIGHT_RGB} state={state} fs={fs} side="right" />
      </Box>
      <BottomCompare {...ctx} />
      <Footer {...ctx} quit={quit} />
    </Box>
  );
}
