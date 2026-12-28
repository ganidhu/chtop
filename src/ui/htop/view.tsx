// The full process view, in the same interface language as the comparison.
import { Box, useRect, useTerminalColors } from "@zenbu-labs/pixel";
import type { NodeHandle, Root } from "@zenbu-labs/pixel";
import { memo, useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { cell, COLUMN_GAP, COLUMNS, fitColumns, type ColumnId } from "../../core/columns";
import { commandParts, fitCommand } from "../../core/command";
import { ago, fmtPct, fmtSize, plural } from "../../core/format";
import type { ProcessRow } from "../../core/processes";
import type { TreeRow } from "../../core/tree";
import { AMBER, applyTheme, BG, FAINT, FG, GREEN, Hint, LEFT, LEFT_RGB, MUTED, PANEL, RED, rgba, SOFT, T } from "../app";
import { theme, themeFrom, type Theme } from "../theme";
import type { HtopHooks, OverlayProps } from "./hooks";
import { openOverlay } from "./keys";
import { visibleChoices } from "./layout";
import { Line } from "./line";
import { LoadingScreen } from "./loading";
import { addDots, CoreMeters, Meter, Spans, type Metrics } from "./meters";
import type { HtopState, HtopStore, Prompt } from "./store";

interface Ctx {
  root: Root;
  state: HtopState;
  store: HtopStore;
  hooks: HtopHooks;
  m: Metrics;
  /** Characters per line, inside the padding. */
  width: number;
  /** Lines on the whole screen. */
  height: number;
  quit: () => void;
}

/** Room for the cursor mark before the first column. */
const GUTTER = 2;
/** Dots that show a row's share of the busiest process, after its CPU figure. */
const ROW_DOTS = 6;
const ROW_DOTS_FROM = 110;

function TitleBar({ state, store, m }: Ctx) {
  const { snapshot, app } = state;
  const view = store.view();
  const facts = !snapshot
    ? "reading processes…"
    : app
      ? `${plural(view.matched, "process", "processes")} · ${fmtPct(view.cpu)} cpu · ${fmtPct(view.mem)} mem · ${fmtSize(view.rssKb)}`
      : `${fmtPct(snapshot.system.cpu.total)} cpu · ${plural(view.matched, "process", "processes")}`;
  return (
    <Box style={{ justifyContent: "space-between", gap: m.cw * 3, height: m.rh, flexShrink: 0 }}>
      <Box style={{ flexShrink: 0, gap: m.cw * 2 }}>
        <T fs={m.fs} bold>gtop</T>
        {app ? <T fs={m.fs} color={LEFT} bold>{app}</T> : <T fs={m.fs} color={FAINT}>{snapshot?.system.hostname ?? ""}</T>}
      </Box>
      <Box style={{ flexShrink: 1, minWidth: 0, justifyContent: "end", gap: m.cw * 2 }}>
        <T fs={m.fs} color={state.paused ? AMBER : state.loading ? MUTED : GREEN}>{state.paused ? "paused" : state.loading ? "sampling" : "live"}</T>
        <T fs={m.fs} color={FAINT}>{facts}</T>
      </Box>
    </Box>
  );
}

const SIDE_GAP = 4;

function Meters({ root, state, m, width, height }: Ctx) {
  if (!state.snapshot) return null;
  const { system } = state.snapshot;
  const { left, right } = state.config.meters;
  const all = [...left, ...right];
  const cpus = all.find((spec) => spec.type === "cpus");
  const sides = [left, right].map((side) => side.filter((spec) => spec.type !== "cpus"));
  // Two sides need room for both; otherwise they stack.
  const beside = width >= 76 && sides.every((side) => side.length > 0);
  const sideWidth = beside ? Math.floor((width - SIDE_GAP) / 2) : width;
  return (
    <Box style={{ flexDirection: "column", flexShrink: 0 }}>
      {cpus ? <CoreMeters root={root} system={system} width={width} maxRows={Math.max(1, Math.min(8, Math.floor(height / 4)))} m={m} /> : null}
      <Box style={{ flexDirection: beside ? "row" : "column", gap: beside ? SIDE_GAP * m.cw : 0, flexShrink: 0 }}>
        {sides.map((side, i) => (
          <Box key={i} style={{ flexDirection: "column", width: sideWidth * m.cw, flexShrink: 0 }}>
            {side.map((spec, j) => (
              <Meter key={`${spec.type}${j}`} spec={spec} root={root} system={system} width={sideWidth} m={m} />
            ))}
          </Box>
        ))}
      </Box>
    </Box>
  );
}

function TableHead({ columns, dots, state, store, m }: Ctx & { columns: ColumnId[]; dots: boolean }) {
  return (
    <Box style={{ height: m.rh, flexShrink: 0, gap: COLUMN_GAP * m.cw, padding: { left: GUTTER * m.cw } }}>
      {columns.map((id) => {
        const column = COLUMNS[id];
        const sorted = state.sort === id;
        const wide = column.width + (id === "cpu" && dots ? ROW_DOTS + 1 : 0);
        return (
          <T
            key={id}
            fs={m.fs}
            color={sorted ? FG : FAINT}
            bold={sorted}
            style={wide > 0 ? { width: wide * m.cw } : {}}
            onClick={() => store.clickSort(id)}
          >
            {cell(column, column.title)}
          </T>
        );
      })}
    </Box>
  );
}

function addCommand(line: Line, { row, prefix, folded, hidden }: TreeRow<ProcessRow>, state: HtopState, room: number, dim: boolean) {
  const { showProgramPath, highlightBasename } = state.config;
  const whole = commandParts(row.cmd);
  // Scrolling sideways is for reading the full text, so nothing is shortened then.
  const [path, name, args] = state.shift > 0 ? whole : fitCommand(whole, room - prefix.length);
  const busy = row.cpu >= 1;
  const parts: [string, ReturnType<typeof rgba>, boolean][] = [
    [showProgramPath ? path : "", FAINT, false],
    [name, dim ? MUTED : busy ? FG : SOFT, highlightBasename && busy && !dim],
    [args, dim ? FAINT : MUTED, false],
  ];
  if (folded) parts.push([` +${hidden}`, AMBER, false]);
  line.add(prefix.slice(0, room), FAINT);
  let skip = state.shift;
  let left = room - Math.min(prefix.length, room);
  const total = parts.reduce((sum, [text]) => sum + text.length, 0) - state.shift;
  for (const [text, color, bold] of parts) {
    const from = text.slice(skip);
    skip = Math.max(0, skip - text.length);
    if (!from || left <= 0) continue;
    const cut = from.length >= left && total > room - prefix.length ? `${from.slice(0, left - 1)}…` : from.slice(0, left);
    line.add(cut, color, bold);
    left -= cut.length;
  }
}

function rowLine(entry: TreeRow<ProcessRow>, columns: ColumnId[], width: number, state: HtopState, chosen: boolean, dots: number, me: string | undefined): Line {
  const { row } = entry;
  const line = new Line();
  const dim = state.config.shadowOtherUsers && row.user !== me;
  line.add(chosen ? "› " : "  ", LEFT, true);
  columns.forEach((id, i) => {
    if (i > 0) line.add(" ".repeat(COLUMN_GAP), FAINT);
    if (id === "command" && i === columns.length - 1) return addCommand(line, entry, state, width - line.length, dim);
    const column = { ...COLUMNS[id], width: COLUMNS[id].width || 24 };
    const text = cell(column, column.text(row));
    switch (id) {
      case "cpu":
        line.add(text, dim ? MUTED : row.cpu >= 1 ? FG : MUTED, row.cpu >= 5 && !dim);
        if (dots > 0) addDots(line.add(" ", FAINT), row.cpu < 0.05 ? 0 : row.cpu / dots, ROW_DOTS, LEFT_RGB, row.pid);
        break;
      case "pid":
      case "ppid":
        line.add(text, FAINT);
        break;
      case "state":
        line.add(text, row.state === "R" ? GREEN : row.state === "D" || row.state === "U" ? AMBER : row.state === "Z" ? RED : FAINT);
        break;
      case "nice":
        line.add(text, row.ni === null || row.ni === 0 ? FAINT : row.ni < 0 ? RED : GREEN);
        break;
      case "priority":
        line.add(text, FAINT);
        break;
      case "user":
        line.add(text, row.user === me && !dim ? SOFT : MUTED);
        break;
      default:
        line.add(text, state.sort === id && !dim ? FG : MUTED);
    }
  });
  return line;
}

const Row = memo(
  function Row({ line, chosen, m, onClick }: { line: Line; chosen: boolean; m: Metrics; onClick: () => void; colors: Theme }) {
    return (
      <Box style={{ height: m.rh, flexShrink: 0, alignItems: "center", ...(chosen ? { background: PANEL } : {}) }} onClick={onClick}>
        <Spans line={line} m={m} />
      </Box>
    );
  },
  // Most rows are identical from one sample to the next.
  (a, b) =>
    a.chosen === b.chosen &&
    a.colors === b.colors &&
    a.m.fs === b.m.fs &&
    a.m.cw === b.m.cw &&
    a.line.text === b.line.text &&
    a.line.spans.length === b.line.spans.length &&
    a.line.spans.every((span, i) => span.end === b.line.spans[i].end && String(span.color) === String(b.line.spans[i].color) && span.bold === b.line.spans[i].bold),
);

function ProcessTable(ctx: Ctx) {
  const { state, store, m, width } = ctx;
  const ref = useRef<NodeHandle>(null);
  const rect = useRect(ref);
  const page = rect ? Math.floor((rect.height + 0.5) / m.rh) : 0;
  useEffect(() => store.setPage(page), [store, page]);

  const { rows } = store.view();
  const dots = width >= ROW_DOTS_FROM && state.config.columns.includes("cpu");
  const columns = fitColumns(state.config.columns, width - GUTTER - (dots ? ROW_DOTS + 1 : 0), state.sort);
  // A quiet system should look quiet, so the scale never starts below ten percent.
  const busiest = dots ? rows.reduce((max, { row }) => Math.max(max, row.cpu), 10) : 0;
  const me = useMemo(ownName, []);
  const visible = rows.slice(state.top, state.top + state.page);
  return (
    <Box style={{ flexDirection: "column", flexGrow: 1, flexBasis: 0, minWidth: 0, flexShrink: 1, margin: { top: m.cells ? m.rh : m.rh * 0.5 } }}>
      <TableHead {...ctx} columns={columns} dots={dots} />
      <Box
        ref={ref}
        style={{ flexDirection: "column", flexGrow: 1, flexBasis: 0, flexShrink: 1, overflow: "hidden" }}
        onWheel={(event) => store.moveBy(Math.sign(event.deltaY) * 3)}
      >
        {visible.map((entry, i) => {
          const chosen = state.top + i === state.cursor;
          return (
            <Row
              key={entry.row.pid}
              line={rowLine(entry, columns, width, state, chosen, busiest, me)}
              chosen={chosen}
              m={m}
              colors={theme()}
              onClick={() => store.select(entry.row.pid)}
            />
          );
        })}
        {state.snapshot && rows.length === 0 ? (
          <T fs={m.fs} color={state.snapshot.error ? RED : FAINT} style={{ margin: { left: GUTTER * m.cw } }}>
            {state.snapshot.error ? `ps failed: ${state.snapshot.error}` : "no matching processes"}
          </T>
        ) : null}
      </Box>
    </Box>
  );
}

function ownName(): string | undefined {
  return process.env.USER ?? process.env.LOGNAME;
}

function PromptLine({ prompt, store, m, width }: Ctx & { prompt: Prompt }) {
  const line = new Line();
  let hints: [string, string, () => void][];
  if (prompt.kind === "kill") {
    const { pid, name, user } = prompt.target;
    line.add("end ", RED, true).add(`${pid} `, MUTED).add(name.slice(0, 32), FG, true).add(` owned by ${user}?`, MUTED);
    hints = [
      ["y", "terminate", () => void store.confirmKill("SIGTERM")],
      ["K", "force", () => void store.confirmKill("SIGKILL")],
      ["n", "cancel", () => store.cancelPrompt()],
    ];
  } else if (prompt.kind === "choose") {
    const label = prompt.what === "sort" ? "sort by" : "user";
    line.add(label, MUTED);
    const names = prompt.what === "sort" ? prompt.choices.map((id) => COLUMNS[id as ColumnId].title) : prompt.choices;
    const { start, end } = visibleChoices(names, prompt.index, Math.max(12, width - label.length - 34));
    if (start > 0) line.add("  …", FAINT);
    for (let i = start; i < end; i++) line.add("  ", MUTED).add(names[i], i === prompt.index ? LEFT : MUTED, i === prompt.index);
    if (end < names.length) line.add("  …", FAINT);
    hints = [
      ["← →", "choose", () => store.choose(1)],
      ["enter", "done", () => store.acceptPrompt()],
    ];
  } else {
    line.add(`${prompt.kind} `, MUTED).add(prompt.text, FG, true).add("▏", LEFT);
    if (prompt.kind === "filter" && prompt.text) line.add(` ${plural(store.view().matched, "process", "processes")}`, FAINT);
    hints = [
      ...(prompt.kind === "search" ? ([["f3", "next", () => store.findNext()]] as typeof hints) : []),
      ["enter", "keep", () => store.acceptPrompt()],
      ["esc", "clear", () => store.cancelPrompt()],
    ];
  }
  return (
    <FooterLine m={m}>
      <Spans line={line} m={m} />
      <Box style={{ gap: m.cw * 3, flexShrink: 0 }}>
        {hints.map(([k, label, act]) => (
          <Hint key={k} fs={m.fs} k={k} label={label} onClick={act} />
        ))}
      </Box>
    </FooterLine>
  );
}

function FooterLine({ m, children }: { m: Metrics; children: React.ReactNode }) {
  return <Box style={{ justifyContent: "space-between", gap: m.cw * 3, height: m.rh, flexShrink: 0, margin: { top: m.cells ? 0 : m.rh * 0.25 } }}>{children}</Box>;
}

function Footer(ctx: Ctx) {
  const { state, store, hooks, m, width, quit } = ctx;
  if (state.prompt) return <PromptLine {...ctx} prompt={state.prompt} />;
  const line = new Line();
  if (state.notice) {
    line.add(state.notice.text, state.notice.tone === "bad" ? RED : state.notice.tone === "good" ? GREEN : SOFT);
  } else {
    const { rows } = store.view();
    const last = Math.min(rows.length, state.top + state.page);
    line.add(rows.length > state.page ? `${state.top + 1}-${last} of ${rows.length}` : String(rows.length), FAINT);
    line.add(` · ${COLUMNS[state.sort].title}${state.invert ? " inverted" : ""}`, FAINT);
    if (state.user) line.add(` · user ${state.user}`, MUTED);
    if (state.filter) line.add(` · filter ${state.filter}`, MUTED);
    if (state.paused && state.updatedAt) line.add(` · ${ago(Date.now() - state.updatedAt)}`, FAINT);
  }
  const hints: [string, string, () => void][] = [
    ["?", "keys", () => openOverlay({ store, hooks }, "help")],
    ["q", "quit", quit],
    ["/", "search", () => store.openText("search")],
    ["\\", "filter", () => store.openText("filter")],
    ["s", "sort", () => store.openSort()],
    ["t", state.tree ? "list" : "tree", () => store.toggleTree()],
    ["k", "kill", () => openOverlay({ store, hooks }, "signal")],
    ["u", "user", () => store.openUser()],
    ["space", state.paused ? "resume" : "pause", () => store.togglePaused()],
  ];
  // Keep hints whole: the least needed ones give way on a narrow screen.
  let room = width - line.length - 3;
  const shown = hints.filter(([k, label]) => (room -= k.length + label.length + 4) >= -3);
  return (
    <FooterLine m={m}>
      <Spans line={line} m={m} />
      <Box style={{ gap: m.cw * 3, flexShrink: 0 }}>
        {shown.map(([k, label, act]) => (
          <Hint key={k} fs={m.fs} k={k} label={label} onClick={act} />
        ))}
      </Box>
    </FooterLine>
  );
}

const KEYS: [keys: string, what: string][] = [
  ["↑ ↓  pgup pgdn  home end", "move through the table"],
  ["← →", "scroll long commands"],
  ["/  f3   n", "search, next match"],
  ["\\  f4", "filter by command"],
  ["u", "only one user"],
  ["s  f6", "choose what to sort by"],
  ["P  M  T  N", "sort by cpu, memory, time, pid"],
  ["I", "turn the order around"],
  ["t  f5", "tree or list"],
  ["enter  +  -  *", "fold and unfold in the tree, * for all"],
  ["space", "pause"],
  ["r", "refresh now"],
  ["k  f9", "end the selected process"],
  ["i", "inspect the selected process"],
  ["f7 f8", "change its priority"],
  ["S  f2", "setup"],
  ["q  f10", "quit"],
];

/** Stands in until a help overlay is plugged in, and lists only what works. */
function BuiltInHelp({ hooks, m, onClose }: { hooks: HtopHooks; m: Metrics; onClose: () => void }) {
  const missing = { i: "inspect", "f7 f8": "renice", "S  f2": "setup" } as const;
  const keys = KEYS.filter(([key]) => !(key in missing) || hooks.slots?.[missing[key as keyof typeof missing]]);
  return (
    <Box style={{ flexDirection: "column", width: "100%", height: "100%" }}>
      <Box style={{ height: m.rh * 2, gap: m.cw * 2, flexShrink: 0 }}>
        <T fs={m.fs} bold>gtop</T>
        <T fs={m.fs} color={FAINT}>Ganidhu's htop · graphical top</T>
        <T fs={m.fs} color={FAINT}>keys</T>
      </Box>
      {keys.map(([key, what]) => (
        <Box key={key} style={{ height: m.rh, flexShrink: 0 }}>
          <T fs={m.fs} bold style={{ width: m.cw * 28 }}>{key}</T>
          <T fs={m.fs} color={MUTED}>{what}</T>
        </Box>
      ))}
      <Box style={{ flexGrow: 1 }} />
      <Hint fs={m.fs} k="esc" label="back" onClick={onClose} />
    </Box>
  );
}

function Overlay({ root, state, store, hooks, m }: Ctx) {
  if (!state.overlay) return null;
  const { kind, targets } = state.overlay;
  const Slot = hooks.slots?.[kind];
  const onClose = () => store.closeOverlay();
  const props: OverlayProps = { fs: m.fs, onClose, root, store, snapshot: state.snapshot, target: targets[0] ?? null, targets, notify: (text, tone) => store.notify(text, tone) };
  return Slot ? <Slot {...props} /> : <BuiltInHelp hooks={hooks} m={m} onClose={onClose} />;
}

export function HtopApp({ root, store, hooks, quit }: { root: Root; store: HtopStore; hooks: HtopHooks; quit: () => void }) {
  const colors = useTerminalColors();
  const state = useSyncExternalStore((listener) => store.subscribe(listener), () => store.get());
  const themeValue = useMemo(() => themeFrom(colors, state.config.theme), [colors, state.config.theme]);
  applyTheme(themeValue);
  const { info } = root;
  const cells = info.renderer === "cells";
  const fs = Math.round(info.basePx * 0.85);
  const m: Metrics = { fs, cells, cw: cells ? info.cellWidth : fs * 0.6, rh: cells ? info.cellHeight : Math.round(fs * 1.55) };
  const pad = cells ? { left: m.cw * 2, right: m.cw * 2, top: 0, bottom: 0 } : { left: fs * 1.4, right: fs * 1.4, top: fs, bottom: fs * 0.9 };
  const width = Math.max(20, Math.floor((info.width - pad.left - pad.right) / m.cw));
  const ctx: Ctx = { root, state, store, hooks, m, width, height: Math.floor(info.height / m.rh), quit };

  // An overlay replaces the screen instead of covering it, so nothing behind it can be clicked.
  return (
    <Box
      style={{
        flexDirection: "column",
        width: "100%",
        height: "100%",
        padding: pad,
        gap: cells ? 0 : fs * 0.4,
        background: rgba(BG, 1),
      }}
    >
      {state.overlay ? (
        <Overlay {...ctx} />
      ) : !state.snapshot ? (
        <LoadingScreen m={m} width={width} height={ctx.height} />
      ) : (
        <>
          <TitleBar {...ctx} />
          <Meters {...ctx} />
          <ProcessTable {...ctx} />
          <Footer {...ctx} />
        </>
      )}
    </Box>
  );
}
