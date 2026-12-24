import { Box } from "@zenbu-labs/pixel/core";
import {
  ACCENTS,
  canAddMeter,
  clampRefresh,
  COLUMN_IDS,
  defaultConfig,
  defaultConfigPath,
  METER_STYLES,
  METER_TYPES,
  moveColumn,
  moveItem,
  saveConfig,
  setMeters,
  THEME_MODES,
  toggleColumn,
  visibleColumns,
  type ChtopConfig,
  type ColumnId,
  type DisplayConfig,
  type MeterConfig,
  type MeterSide,
  type MeterType,
  type SaveResult,
} from "../../../core/config";
import { ch, Hint, keyOf, ModalFrame, moveCursor, palette, position, Rows, T, Tabs, useCapacity, useLive, useModalKeys, type ModalProps } from "./shared";

export type SetupSection = "columns" | "meters" | "display";

export interface SetupModalProps extends ModalProps {
  /** The config in effect when the modal opens. Edits stay in the modal until saved. */
  config: ChtopConfig;
  /** Where saving writes; ~/.config/chtop/config.json by default. */
  path?: string;
  initialSection?: SetupSection;
  /** Called on every edit for live preview, and with the original config on discard. */
  onChange?: (config: ChtopConfig) => void;
  /** Called after the file is written. */
  onSaved?: (config: ChtopConfig) => void;
  /** Problems found while loading, from loadConfig. */
  issues?: readonly string[];
  /** Replaces the file write, for demo mode and tests. */
  save?: (config: ChtopConfig, path: string) => SaveResult;
}

const SECTIONS = [
  { id: "columns", label: "columns" },
  { id: "meters", label: "meters" },
  { id: "display", label: "display" },
] as const satisfies readonly { id: SetupSection; label: string }[];

const COLUMN_LABELS: Record<ColumnId, string> = {
  pid: "process id",
  ppid: "parent process id",
  user: "owner",
  priority: "kernel priority",
  nice: "nice value",
  virt: "virtual memory",
  res: "resident memory",
  shr: "shared memory",
  state: "process state",
  cpu: "CPU percent",
  mem: "memory percent",
  time: "CPU time used",
  threads: "thread count",
  started: "start time",
  command: "command line",
};

const METER_LABELS: Record<MeterType, string> = {
  cpus: "every CPU core",
  cpu: "CPU average",
  memory: "memory",
  swap: "swap",
  tasks: "tasks and threads",
  load: "load average",
  uptime: "uptime",
  clock: "clock",
  hostname: "host name",
  battery: "battery",
  disk: "disk IO",
  network: "network IO",
};

const TOGGLES: [key: keyof DisplayConfig, label: string][] = [
  ["treeView", "tree view"],
  ["hideKernelThreads", "hide kernel threads"],
  ["hideUserlandThreads", "hide user threads"],
  ["showThreadNames", "show thread names"],
  ["showProgramPath", "show program path"],
  ["highlightBasename", "highlight program name"],
  ["highlightLargeNumbers", "highlight large numbers"],
  ["highlightThreads", "highlight threads"],
  ["highlightNewProcesses", "highlight new processes"],
  ["shadowOtherUsers", "dim other users' processes"],
];

export interface SetupRow {
  id: string;
  label: string;
  value: string;
  on?: boolean;
  /** Steps the setting; a toggle ignores the direction. */
  change: (config: ChtopConfig, step: 1 | -1) => ChtopConfig;
}

const cycle = <V,>(list: readonly V[], value: V, step: number): V => list[(list.indexOf(value) + step + list.length) % list.length];

/** Refresh steps grow with the interval: 200ms to 1s by 100ms, then by 500ms, then by 5s. */
export function stepRefresh(ms: number, step: 1 | -1): number {
  const edge = step > 0 ? ms : ms - 1;
  return clampRefresh(ms + step * (edge < 1000 ? 100 : edge < 10_000 ? 500 : 5000));
}

export function displayRows(config: ChtopConfig): SetupRow[] {
  return [
    ...TOGGLES.map(([key, label]): SetupRow => ({
      id: key,
      label,
      value: config.display[key] ? "on" : "off",
      on: config.display[key],
      change: (from) => ({ ...from, display: { ...from.display, [key]: !from.display[key] } }),
    })),
    { id: "sort", label: "sort by", value: config.sort.column, change: (from, step) => ({ ...from, sort: { ...from.sort, column: cycle(COLUMN_IDS, from.sort.column, step) } }) },
    { id: "order", label: "sort order", value: config.sort.descending ? "largest first" : "smallest first", change: (from) => ({ ...from, sort: { ...from.sort, descending: !from.sort.descending } }) },
    { id: "theme", label: "theme", value: config.theme.mode === "auto" ? "follow terminal" : config.theme.mode, change: (from, step) => ({ ...from, theme: { ...from.theme, mode: cycle(THEME_MODES, from.theme.mode, step) } }) },
    { id: "accent", label: "accent color", value: config.theme.accent, change: (from, step) => ({ ...from, theme: { ...from.theme, accent: cycle(ACCENTS, from.theme.accent, step) } }) },
    { id: "refresh", label: "refresh every", value: `${config.refreshMs / 1000}s`, change: (from, step) => ({ ...from, refreshMs: stepRefresh(from.refreshMs, step) }) },
  ];
}

/** A meter, or the add line that ends each side. */
export interface MeterRow {
  side: MeterSide;
  index: number;
  meter: MeterConfig | null;
}

export function meterRows(config: ChtopConfig): MeterRow[] {
  return (["left", "right"] as const).flatMap((side) => [...config.meters[side].map((meter, index): MeterRow => ({ side, index, meter })), { side, index: config.meters[side].length, meter: null }]);
}

/** One edit to the selected meter row, with the cursor following the meter. */
export function editMeters(config: ChtopConfig, cursor: number, action: "add" | "remove" | "up" | "down" | "side" | "type" | "type-back" | "style"): { config: ChtopConfig; cursor: number } {
  const row = meterRows(config)[cursor];
  const same = { config, cursor };
  if (!row) return same;
  const { side, index, meter } = row;
  const list = config.meters[side];
  const cursorOf = (next: ChtopConfig, at: MeterSide, position: number) => (at === "left" ? position : next.meters.left.length + 1 + position);
  if (action === "add") {
    if (!canAddMeter(config, side)) return same;
    const used = [...config.meters.left, ...config.meters.right].map((entry) => entry.type);
    const type = METER_TYPES.find((entry) => !used.includes(entry)) ?? "cpu";
    const next = setMeters(config, side, [...list.slice(0, index), { type, style: "text" }, ...list.slice(index)]);
    return { config: next, cursor };
  }
  if (!meter) return same;
  const replace = (value: MeterConfig) => ({ config: setMeters(config, side, list.map((entry, i) => (i === index ? value : entry))), cursor });
  switch (action) {
    case "remove":
      return { config: setMeters(config, side, list.filter((_, i) => i !== index)), cursor };
    case "up":
    case "down": {
      const to = index + (action === "up" ? -1 : 1);
      if (to < 0 || to >= list.length) return same;
      return { config: setMeters(config, side, moveItem(list, index, to - index)), cursor: cursor + to - index };
    }
    case "side": {
      const other: MeterSide = side === "left" ? "right" : "left";
      if (!canAddMeter(config, other)) return same;
      const removed = setMeters(config, side, list.filter((_, i) => i !== index));
      const next = setMeters(removed, other, [...removed.meters[other], meter]);
      return { config: next, cursor: cursorOf(next, other, next.meters[other].length - 1) };
    }
    case "type":
      return replace({ ...meter, type: cycle(METER_TYPES, meter.type, 1) });
    case "type-back":
      return replace({ ...meter, type: cycle(METER_TYPES, meter.type, -1) });
    case "style":
      return replace({ ...meter, style: cycle(METER_STYLES, meter.style, 1) });
  }
}

type Notice = { text: string; tone: "good" | "bad" | "ask" } | null;

const same = (a: ChtopConfig, b: ChtopConfig) => JSON.stringify(a) === JSON.stringify(b);

export function SetupModal({ config, fs, onClose, path = defaultConfigPath(), initialSection = "columns", onChange, onSaved, issues = [], save = saveConfig }: SetupModalProps) {
  const { fg, soft, muted, faint, red, green, amber, accent } = palette();
  const { ref, rows } = useCapacity(fs);
  const [saved, setSaved, getSaved] = useLive(config);
  const [draft, setDraft, getDraft] = useLive(config);
  const [section, setSection, getSection] = useLive<SetupSection>(initialSection);
  const [cursor, setCursor, getCursor] = useLive(0);
  const [leaving, setLeaving, getLeaving] = useLive(false);
  const [notice, setNotice] = useLive<Notice>(issues.length > 0 ? { text: `ignored in the config file: ${issues[0]}${issues.length > 1 ? `, and ${issues.length - 1} more` : ""}`, tone: "ask" } : null);

  const countOf = (from: ChtopConfig, at: SetupSection) => (at === "columns" ? from.columns.length : at === "meters" ? meterRows(from).length : displayRows(from).length);
  const edit = (next: ChtopConfig, at = getCursor()) => {
    setCursor(at);
    if (same(next, getDraft())) return;
    setDraft(next);
    setNotice(null);
    onChange?.(next);
  };
  const show = (next: SetupSection) => {
    setSection(next);
    setCursor(0);
  };
  const write = (): boolean => {
    const result = save(getDraft(), path);
    if (!result.ok) {
      setNotice({ text: `not saved: ${result.message}`, tone: "bad" });
      return false;
    }
    setSaved(getDraft());
    setNotice({ text: `saved to ${result.path}`, tone: "good" });
    onSaved?.(getDraft());
    return true;
  };
  const leave = () => (same(getDraft(), getSaved()) ? onClose() : setLeaving(true));
  const discard = () => {
    onChange?.(getSaved());
    onClose();
  };
  const reset = () => {
    edit(defaultConfig(), 0);
    setNotice({ text: "defaults restored, save to keep them", tone: "ask" });
  };
  const activate = (index: number, step: 1 | -1 = 1) => {
    const from = getDraft();
    const at = getSection();
    if (at === "columns") {
      const column = from.columns[index];
      const next = toggleColumn(from, column.id);
      edit(next, index);
      if (next === from) setNotice({ text: "at least one column has to stay visible", tone: "bad" });
    } else if (at === "meters") {
      const next = editMeters(from, index, meterRows(from)[index]?.meter ? "style" : "add");
      edit(next.config, next.cursor);
    } else edit(displayRows(from)[index].change(from, step), index);
  };
  const move = (delta: 1 | -1) => {
    const from = getDraft();
    const index = getCursor();
    if (getSection() === "columns") {
      const to = index + delta;
      if (to >= 0 && to < from.columns.length) edit(moveColumn(from, from.columns[index].id, delta), to);
    } else if (getSection() === "meters") {
      const next = editMeters(from, index, delta < 0 ? "up" : "down");
      edit(next.config, next.cursor);
    }
  };

  useModalKeys((event) => {
    const key = keyOf(event);
    if (getLeaving()) {
      if (key === "s") return write() ? onClose() : setLeaving(false);
      if (key === "d") return discard();
      if (key === "escape" || key === "n") setLeaving(false);
      return;
    }
    const at = getSection();
    if (key === "escape" || key === "q") return leave();
    if (key === "s" || key === "f10") return void write();
    if (key === "R") return reset();
    if (key === "tab") return show(cycle(SECTIONS.map((entry) => entry.id), at, event.mods.shift ? -1 : 1));
    if (key === "space" || key === "enter") return activate(getCursor());
    if ((key === "up" && event.mods.shift) || key === "[" || key === "f7") return move(-1);
    if ((key === "down" && event.mods.shift) || key === "]" || key === "f8") return move(1);
    if (key === "left" || key === "right" || key === "-" || key === "+" || key === "=") {
      const step = key === "left" || key === "-" ? -1 : 1;
      if (at === "display") return activate(getCursor(), step);
      if (at === "meters") return edit(editMeters(getDraft(), getCursor(), step > 0 ? "type" : "type-back").config);
      return show(cycle(SECTIONS.map((entry) => entry.id), at, step));
    }
    if (at === "meters") {
      const action = ({ a: "add", d: "remove", delete: "remove", m: "side" } as const)[key];
      if (action) {
        const next = editMeters(getDraft(), getCursor(), action);
        return edit(next.config, next.cursor);
      }
    }
    const next = moveCursor(key, getCursor(), countOf(getDraft(), at), rows);
    if (next !== null) setCursor(next);
  });

  const dirty = !same(draft, saved);
  const listing = { cursor, rows: Math.max(1, rows), fs, onSelect: activate, onMove: setCursor };
  const mark = (on: boolean) => <T fs={fs} color={on ? accent : faint} style={{ width: ch(fs, 3) }}>{on ? "●" : "○"}</T>;

  return (
    <ModalFrame
      title="setup"
      fs={fs}
      status={dirty ? "unsaved" : position(cursor, countOf(draft, section))}
      statusColor={dirty ? amber : undefined}
      tabs={<Tabs tabs={SECTIONS} active={section} fs={fs} onSelect={show} />}
      footer={
        leaving ? (
          <>
            <T fs={fs} color={amber}>save your changes?</T>
            <Hint fs={fs} k="s" label="save" onClick={() => (write() ? onClose() : setLeaving(false))} />
            <Hint fs={fs} k="d" label="discard" onClick={discard} />
            <Hint fs={fs} k="esc" label="keep editing" onClick={() => setLeaving(false)} />
          </>
        ) : (
          <>
            <Hint fs={fs} k="esc" label="close" onClick={leave} />
            <Hint fs={fs} k="tab" label="section" />
            <Hint fs={fs} k="space" label={section === "columns" ? "show or hide" : section === "meters" ? "style" : "change"} onClick={() => activate(cursor)} />
            {section === "display" ? null : <Hint fs={fs} k="[ ]" label="reorder" />}
            {section === "meters" ? <Hint fs={fs} k="←→" label="type" /> : null}
            {section === "meters" ? <Hint fs={fs} k="a" label="add" /> : null}
            {section === "meters" ? <Hint fs={fs} k="d" label="remove" /> : null}
            {section === "meters" ? <Hint fs={fs} k="m" label="other side" /> : null}
            <Hint fs={fs} k="s" label="save" onClick={() => void write()} />
            <Hint fs={fs} k="R" label="defaults" onClick={reset} />
          </>
        )
      }
    >
      <Box ref={ref} style={{ flexDirection: "column", flexGrow: 1, flexBasis: 0 }}>
        {section === "columns" ? (
          <Rows
            {...listing}
            items={draft.columns}
            empty="no columns"
            render={(column, _index, selected) => (
              <>
                {mark(column.visible)}
                <T fs={fs} color={column.visible ? fg : muted} bold={selected} style={{ width: ch(fs, 14) }}>{column.id}</T>
                <T fs={fs} color={muted}>{COLUMN_LABELS[column.id]}</T>
              </>
            )}
          />
        ) : null}
        {section === "meters" ? (
          <Rows
            {...listing}
            items={meterRows(draft)}
            empty="no meters"
            render={(row, _index, selected) => (
              <>
                <T fs={fs} color={faint} style={{ width: ch(fs, 8) }}>{row.index === 0 ? row.side : ""}</T>
                {row.meter ? <T fs={fs} color={selected ? fg : soft} bold={selected} style={{ width: ch(fs, 26) }}>{METER_LABELS[row.meter.type]}</T> : <T fs={fs} color={selected ? fg : faint}>+ add a meter</T>}
                {row.meter ? <T fs={fs} color={muted}>{row.meter.style}</T> : null}
              </>
            )}
          />
        ) : null}
        {section === "display" ? (
          <Rows
            {...listing}
            items={displayRows(draft)}
            empty="no options"
            render={(row, _index, selected) => (
              <>
                {row.on === undefined ? <T fs={fs} style={{ width: ch(fs, 3) }}> </T> : mark(row.on)}
                <T fs={fs} color={selected ? fg : soft} bold={selected} style={{ width: ch(fs, 36) }}>{row.label}</T>
                <T fs={fs} color={row.on === false ? faint : muted}>{row.value}</T>
              </>
            )}
          />
        ) : null}
      </Box>
      <T fs={fs} color={notice ? { good: green, bad: red, ask: amber }[notice.tone] : faint} style={{ flexShrink: 0, ellipsis: true }}>
        {notice?.text ?? (section === "columns" ? `${visibleColumns(draft).length} of ${draft.columns.length} shown, top to bottom is left to right` : " ")}
      </T>
    </ModalFrame>
  );
}
