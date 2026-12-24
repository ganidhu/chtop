// The fix-storage look for full-screen overlays: one monospace face, color and
// weight for hierarchy, no panels or borders, dot-matrix meters, sparse hints.
// pixel/core holds the same components as the main entry without loading Electron,
// so the modals also render under plain node in tests.
import { Box, Text, useRect } from "@zenbu-labs/pixel/core";
import type { Color, EngineKeyEvent, NodeHandle, Style } from "@zenbu-labs/pixel/core";
import { useCallback, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { Accent } from "../../../core/config";
import type { Rgb } from "../../../core/types";
import { theme } from "../../theme";

const CYAN: Rgb = [34, 211, 238];
let accent: Accent = "cyan";

/** Follows the theme.accent setting; call it where the root applies its theme. */
export function setModalAccent(next: Accent): void {
  accent = next;
}

export function accentRgb(): Rgb {
  const t = theme();
  return accent === "cyan" ? CYAN : accent === "mono" ? t.fg : t[accent];
}

export const rgba = (c: Rgb, a: number): Color => [c[0], c[1], c[2], Math.round(Math.max(0, Math.min(1, a)) * 255)];
export const ch = (fs: number, n: number) => fs * 0.6 * n;
export const rowHeight = (fs: number) => fs * 1.55;

/** Read during render, after the app root has applied its theme. */
export function palette() {
  const t = theme();
  return {
    bg: rgba(t.bg, 1),
    fg: rgba(t.fg, 1),
    muted: rgba(t.muted, 1),
    faint: rgba(t.faint, 1),
    soft: rgba(t.soft, 1),
    panel: rgba(t.panel, 1),
    ink: rgba(t.ink, 1),
    red: rgba(t.red, 1),
    green: rgba(t.green, 1),
    amber: rgba(t.amber, 1),
    accent: rgba(accentRgb(), 1),
  };
}

export interface ModalProps {
  /** Font size in pixels, the same value the main screen uses. */
  fs: number;
  onClose: () => void;
}

export interface ProcessTarget {
  pid: number;
  name: string;
}

export type ModalKeyHandler = (event: EngineKeyEvent) => void;

const open: { current: ModalKeyHandler }[] = [];

/**
 * Call this first in the root's onKey. The top modal takes every key while one
 * is open, so the screen behind it never reacts; ctrl-c still reaches the app.
 */
export function dispatchModalKey(event: EngineKeyEvent): boolean {
  const top = open[open.length - 1];
  if (!top) return false;
  const { ctrl, alt, super: meta } = event.mods;
  if (ctrl && event.key === "c") return false;
  if (event.kind !== "release" && !ctrl && !alt && !meta) top.current(event);
  return true;
}

export const isModalOpen = (): boolean => open.length > 0;

export function useModalKeys(handler: ModalKeyHandler): void {
  const ref = useRef(handler);
  ref.current = handler;
  useLayoutEffect(() => {
    open.push(ref);
    return () => void open.splice(open.indexOf(ref), 1);
  }, []);
}

/** The character a key types, or its name: "?" rather than shift with "/". */
export function keyOf(event: EngineKeyEvent): string {
  if (event.key === "space" || event.key === " ") return "space";
  if (event.text && [...event.text].length === 1 && event.text >= " " && event.text !== "\x7f") return event.text;
  return event.key.length === 1 && event.mods.shift ? event.key.toUpperCase() : event.key;
}

/** State whose latest value is readable at once, for keys that arrive before a render. */
export function useLive<S>(initial: S | (() => S)): [value: S, set: (next: S) => void, get: () => S] {
  const [value, setValue] = useState(initial);
  const ref = useRef(value);
  const set = useCallback((next: S) => {
    ref.current = next;
    setValue(() => next);
  }, []);
  const get = useCallback(() => ref.current, []);
  return [value, set, get];
}

/** The new cursor for a movement key, or null when the key does not move. */
export function moveCursor(key: string, cursor: number, count: number, page: number): number | null {
  const to = (next: number) => Math.max(0, Math.min(count - 1, next));
  switch (key) {
    case "up":
    case "k":
      return to(cursor - 1);
    case "down":
    case "j":
      return to(cursor + 1);
    case "pageup":
      return to(cursor - page);
    case "pagedown":
      return to(cursor + page);
    case "home":
    case "g":
      return to(0);
    case "end":
    case "G":
      return to(count - 1);
  }
  return null;
}

/** First visible row that keeps the cursor near the middle. */
export function windowStart(cursor: number, count: number, rows: number): number {
  return Math.max(0, Math.min(count - rows, cursor - Math.floor(rows / 2)));
}

/** Control characters would break the row, so they show as symbols. */
export function printable(text: string): string {
  return text.replace(/\r?\n/g, "↵").replace(/\t/g, " ").replace(/[\x00-\x1f\x7f-\x9f]/g, "·");
}

export function wrapText(text: string, width: number): string[] {
  const chars = [...printable(text)];
  const size = Math.max(1, Math.floor(width));
  const lines: string[] = [];
  for (let i = 0; i < chars.length; i += size) lines.push(chars.slice(i, i + size).join(""));
  return lines.length > 0 ? lines : [""];
}

export function T({ children, fs, color, bold, style, onClick }: { children: ReactNode; fs: number; color?: Color; bold?: boolean; style?: Style; onClick?: () => void }) {
  const { fg } = palette();
  return (
    <Text
      style={{
        fontFamily: "monospace",
        fontSize: fs,
        color: color ?? fg,
        fontWeight: bold ? 700 : 400,
        selectable: false,
        wrap: false,
        flexShrink: 0,
        ...(onClick ? { pointerShape: "pointer", hoverColor: fg } : {}),
        ...style,
      }}
      onClick={onClick}
    >
      {children}
    </Text>
  );
}

export function Hint({ k, label, fs, onClick }: { k: string; label: string; fs: number; onClick?: () => void }) {
  const { fg, muted } = palette();
  return (
    <Box style={{ flexShrink: 0, pointerShape: onClick ? "pointer" : "default" }} onClick={onClick}>
      <T fs={fs} bold>
        {k}
      </T>
      <T fs={fs} color={muted} style={onClick ? { hoverColor: fg } : undefined}>
        {" " + label}
      </T>
    </Box>
  );
}

function hash(a: number, b: number): number {
  let h = Math.imul(a + 374761393, 668265263) ^ Math.imul(b + 1274126177, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 3266489917);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** A dot matrix; lit decides each dot by column and by row from the bottom. */
export function DotGrid({ columns, rows, color, fs, seed, lit }: { columns: number; rows: number; color: Rgb; fs: number; seed: number; lit: (column: number, row: number) => boolean }) {
  const { panel, ink } = palette();
  const dot = Math.max(2, Math.round(fs * 0.26));
  const gap = Math.max(1, Math.round(fs * 0.14));
  return (
    <Box style={{ flexDirection: "column", gap, flexShrink: 0, justifyContent: "center" }}>
      {Array.from({ length: rows }, (_, r) => (
        <Box key={r} style={{ gap }}>
          {Array.from({ length: columns }, (_, i) => {
            const k = hash(i + seed * 31, r + seed);
            const fill = !lit(i, rows - 1 - r) ? panel : k > 0.9 ? ink : rgba(color, 0.55 + k * 0.45);
            return <Box key={i} style={{ width: dot, height: dot, cornerRadius: dot / 2, background: fill }} />;
          })}
        </Box>
      ))}
    </Box>
  );
}

export function Tabs<V extends string>({ tabs, active, fs, onSelect }: { tabs: readonly { id: V; label: string; k?: string }[]; active: V; fs: number; onSelect: (id: V) => void }) {
  const { fg, muted, accent } = palette();
  return (
    <Box style={{ gap: ch(fs, 3), flexShrink: 0 }}>
      {tabs.map((tab) => (
        <Box key={tab.id} style={{ flexShrink: 0, pointerShape: "pointer" }} onClick={() => onSelect(tab.id)}>
          <T fs={fs} color={tab.id === active ? accent : muted} bold={tab.id === active} style={{ hoverColor: fg }}>
            {tab.label}
          </T>
          {tab.k ? <T fs={fs} color={muted}>{" " + tab.k}</T> : null}
        </Box>
      ))}
    </Box>
  );
}

const FALLBACK_ROWS = 16;
const FALLBACK_COLUMNS = 80;

/** How many text rows and characters fit in a measured box. */
export function useCapacity(fs: number) {
  const ref = useRef<NodeHandle>(null);
  const rect = useRect(ref);
  return {
    ref,
    rows: rect && rect.height > 0 ? Math.max(1, Math.floor(rect.height / rowHeight(fs))) : FALLBACK_ROWS,
    columns: rect && rect.width > 0 ? Math.max(20, Math.floor(rect.width / ch(fs, 1))) : FALLBACK_COLUMNS,
  };
}

/** The visible slice of a list, with the selected row marked. */
export function Rows<V>({
  items,
  cursor,
  rows,
  fs,
  empty,
  onSelect,
  onMove,
  render,
}: {
  items: readonly V[];
  /** The selected row, kept in view. */
  cursor: number;
  rows: number;
  fs: number;
  empty: string;
  onSelect?: (index: number) => void;
  onMove?: (index: number) => void;
  render: (item: V, index: number, selected: boolean) => ReactNode;
}) {
  const { faint, accent } = palette();
  const start = windowStart(cursor, items.length, rows);
  if (items.length === 0) return <T fs={fs} color={faint}>{empty}</T>;
  return (
    <Box
      style={{ flexDirection: "column", flexShrink: 0 }}
      onWheel={onMove ? (event) => event.deltaY !== 0 && onMove(Math.max(0, Math.min(items.length - 1, cursor + (event.deltaY > 0 ? 1 : -1)))) : undefined}
    >
      {items.slice(start, start + rows).map((item, offset) => {
        const index = start + offset;
        const selected = index === cursor;
        return (
          <Box key={index} style={{ alignItems: "center", height: rowHeight(fs), flexShrink: 0, pointerShape: onSelect ? "pointer" : "default" }} onClick={onSelect ? () => onSelect(index) : undefined}>
            <T fs={fs} color={accent} style={{ width: ch(fs, 2) }}>{selected ? "›" : " "}</T>
            {render(item, index, selected)}
          </Box>
        );
      })}
    </Box>
  );
}

export function position(cursor: number, count: number): string {
  return count > 0 ? `${cursor + 1} of ${count}` : "";
}

/** The full-screen surface every modal sits on. Its parent must fill the screen. */
export function ModalFrame({ title, subtitle, status, statusColor, fs, tabs, children, footer }: { title: string; subtitle?: string; status?: string; statusColor?: Color; fs: number; tabs?: ReactNode; children: ReactNode; footer: ReactNode }) {
  const { bg, muted, faint } = palette();
  return (
    <Box
      modal
      style={{
        position: "absolute",
        inset: { left: 0, right: 0, top: 0, bottom: 0 },
        flexDirection: "column",
        padding: { left: fs * 1.4, right: fs * 1.4, top: fs, bottom: fs * 0.9 },
        gap: fs * 0.7,
        background: bg,
      }}
    >
      <Box style={{ justifyContent: "space-between", gap: fs * 2, flexShrink: 0 }}>
        <Box style={{ flexShrink: 1, minWidth: 0 }}>
          <T fs={fs} bold>chtop</T>
          <T fs={fs} color={faint} style={{ margin: { left: ch(fs, 2) } }}>{title}</T>
          {subtitle ? <T fs={fs} bold style={{ margin: { left: ch(fs, 2) }, flexShrink: 1, ellipsis: true }}>{printable(subtitle)}</T> : null}
        </Box>
        {status ? <T fs={fs} color={statusColor ?? muted}>{status}</T> : null}
      </Box>
      {tabs}
      <Box style={{ flexDirection: "column", flexGrow: 1, flexShrink: 1, flexBasis: 0, overflow: "hidden" }}>{children}</Box>
      <Box style={{ gap: ch(fs, 3), flexShrink: 0 }}>{footer}</Box>
    </Box>
  );
}

export function describeTargets(targets: readonly ProcessTarget[]): string {
  if (targets.length === 1) return `${targets[0].name} ${targets[0].pid}`;
  return `${targets.length} processes`;
}

/** Per-PID outcomes, failures first because they need attention. */
export function sortOutcomes<V extends { ok: boolean }>(results: readonly V[]): V[] {
  return [...results].sort((a, b) => Number(a.ok) - Number(b.ok));
}
