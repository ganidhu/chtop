import { Box } from "@zenbu-labs/pixel/core";
import { useEffect, useMemo, type ReactNode } from "react";
import { fmtPct, fmtRss } from "../../../core/format";
import { appendSample, createInspector, type EnvVar, type HistorySample, type Inspector, type Lookup, type OpenFile, type ProcessOverview } from "../../../core/inspect";
import type { Rgb } from "../../../core/types";
import { theme } from "../../theme";
import { accentRgb, ch, DotGrid, Hint, keyOf, ModalFrame, moveCursor, palette, position, printable, rowHeight, Rows, T, Tabs, useCapacity, useLive, useModalKeys, wrapText, type ModalProps } from "./shared";

export type InspectView = "overview" | "env" | "files";

export interface InspectModalProps extends ModalProps {
  pid: number;
  name?: string;
  /** Open on "env" for the e key and "files" for the l key. */
  initialView?: InspectView;
  /** Oldest first, for example ProcessHistory.get(pid). Without it the modal samples the process itself. */
  history?: readonly HistorySample[];
  sampleMs?: number;
  /** Replaces live system reads, for demo mode and tests. Keep the identity stable. */
  inspector?: Inspector;
}

const VIEWS = [
  { id: "overview", label: "overview", k: "o" },
  { id: "env", label: "environment", k: "e" },
  { id: "files", label: "open files", k: "l" },
] as const satisfies readonly { id: InspectView; label: string; k: string }[];

const systemInspector = createInspector();

const matches = (query: string, ...fields: string[]) => {
  const needle = query.trim().toLowerCase();
  return !needle || fields.some((field) => field.toLowerCase().includes(needle));
};

export function filterEnv(vars: readonly EnvVar[], query: string): EnvVar[] {
  return vars.filter((entry) => matches(query, entry.name, entry.value));
}

export function filterFiles(files: readonly OpenFile[], query: string): OpenFile[] {
  return files.filter((file) => matches(query, file.fd, file.type, file.name));
}

export function fmtBytes(bytes: number | null): string {
  if (bytes === null) return "";
  if (bytes < 1024) return `${bytes}B`;
  return bytes < 1024 * 1024 ? `${Math.round(bytes / 1024)}K` : fmtRss(bytes / 1024);
}

/** Heights 0 to rows for the newest samples, right aligned and scaled to max. */
export function historyColumns(values: readonly number[], columns: number, rows: number, max: number): number[] {
  const recent = values.slice(-columns).map((value) => (value > 0 ? Math.max(1, Math.round(Math.min(1, value / max) * rows)) : 0));
  return [...Array<number>(columns - recent.length).fill(0), ...recent];
}

type Loaded<D> = Lookup<D> | null;

/** A changed pid starts the inspector over. */
export function InspectModal(props: InspectModalProps) {
  return <Inspect key={props.pid} {...props} />;
}

function Inspect({ pid, name, fs, onClose, initialView = "overview", history, sampleMs = 1000, inspector = systemInspector }: InspectModalProps) {
  const colors = palette();
  const { fg, soft, muted, faint, red, amber, accent } = colors;
  const { ref, rows, columns } = useCapacity(fs);
  const [view, setView, getView] = useLive<InspectView>(initialView);
  const [cursor, setCursor, getCursor] = useLive(0);
  const [query, setQuery, getQuery] = useLive("");
  const [editing, setEditing, getEditing] = useLive(false);
  const [revision, setRevision, getRevision] = useLive(0);
  const [overview, setOverview] = useLive<Loaded<ProcessOverview>>(null);
  const [env, setEnv] = useLive<Loaded<EnvVar[]>>(null);
  const [files, setFiles] = useLive<Loaded<OpenFile[]>>(null);
  const [sampled, setSampled, getSampled] = useLive<readonly HistorySample[]>([]);
  const [gone, setGone] = useLive(false);

  useEffect(() => {
    let live = true;
    const load = <D,>(lookup: Promise<Lookup<D>>, set: (value: Loaded<D>) => void) => {
      set(null);
      lookup.then(
        (value) => live && set(value),
        (error: unknown) => live && set({ ok: false, reason: "unavailable", message: error instanceof Error ? error.message : String(error) }),
      );
    };
    if (view === "overview") load(inspector.overview(pid), setOverview);
    else if (view === "env") load(inspector.environment(pid), setEnv);
    else load(inspector.openFiles(pid), setFiles);
    return () => {
      live = false;
    };
  }, [pid, view, revision, inspector]);

  const selfSampling = history === undefined;
  useEffect(() => {
    if (!selfSampling) return;
    let live = true;
    let timer: NodeJS.Timeout | undefined;
    const tick = async () => {
      const sample = await inspector.sample(pid).catch(() => null);
      if (!live) return;
      if (sample?.ok) setSampled(appendSample(getSampled(), sample.data));
      else if (sample?.reason === "exited") return setGone(true);
      timer = setTimeout(() => void tick(), Math.max(200, sampleMs));
      timer.unref();
    };
    void tick();
    return () => {
      live = false;
      if (timer) clearTimeout(timer);
    };
  }, [pid, selfSampling, sampleMs, inspector]);

  const samples = history ?? sampled;
  const vars = useMemo(() => (env?.ok ? filterEnv(env.data, query) : []), [env, query]);
  const open = useMemo(() => (files?.ok ? filterFiles(files.data, query) : []), [files, query]);
  const lines = overview?.ok ? overviewLines(overview.data, samples, columns, fs, colors) : [];
  const lookup = view === "overview" ? overview : view === "env" ? env : files;
  const total = view === "env" ? (env?.ok ? env.data.length : 0) : view === "files" ? (files?.ok ? files.data.length : 0) : 0;

  // The selected value is shown in full below the list.
  const detailRows = view === "overview" ? 0 : Math.min(4, Math.max(0, Math.floor(rows / 3)));
  const listRows = Math.max(1, rows - (detailRows > 0 ? detailRows + 1 : 0) - (view === "overview" ? 0 : 1));
  const count = view === "overview" ? Math.max(1, lines.length - rows + 1) : view === "env" ? vars.length : open.length;
  const at = Math.max(0, Math.min(cursor, count - 1));

  const show = (next: InspectView) => {
    if (next === getView()) return;
    setView(next);
    setCursor(0);
    setQuery("");
    setEditing(false);
  };
  const filter = (next: string) => {
    setQuery(next);
    setCursor(0);
  };
  const refresh = () => setRevision(getRevision() + 1);

  useModalKeys((event) => {
    const key = keyOf(event);
    if (getEditing()) {
      if (key === "escape") {
        filter("");
        setEditing(false);
      } else if (key === "enter") setEditing(false);
      else if (key === "backspace") filter([...getQuery()].slice(0, -1).join(""));
      else if (key === "space") filter(getQuery() + " ");
      else if ([...key].length === 1) filter(getQuery() + key);
      else {
        const next = moveCursor(key, at, count, listRows);
        if (next !== null) setCursor(next);
      }
      return;
    }
    if (key === "escape" && getQuery()) return filter("");
    if (key === "escape" || key === "q") return onClose();
    const tab = VIEWS.find((entry) => entry.k === key);
    if (tab) return show(tab.id);
    if (key === "tab" || key === "right" || key === "left") {
      const step = key === "left" || event.mods.shift ? VIEWS.length - 1 : 1;
      return show(VIEWS[(VIEWS.findIndex((entry) => entry.id === getView()) + step) % VIEWS.length].id);
    }
    if (key === "r") return refresh();
    if ((key === "/" || key === "f3" || key === "f4") && getView() !== "overview") return setEditing(true);
    const next = moveCursor(key, Math.max(0, Math.min(getCursor(), count - 1)), count, view === "overview" ? rows : listRows);
    if (next !== null) setCursor(next);
  });

  const detail = view === "env" ? (vars[at] ? `${vars[at].name}=${vars[at].value}` : "") : view === "files" ? (open[at]?.name ?? "") : "";
  const detailLines = wrapText(detail, columns);
  const clipped = detailLines.length > detailRows;
  const note = lookup?.ok ? lookup.note : undefined;
  const title = name ?? (overview?.ok ? (overview.data.argv?.[0] ?? overview.data.details.command).split("/").pop() : undefined);

  return (
    <ModalFrame
      title="inspect"
      subtitle={title ? `${title} ${pid}` : String(pid)}
      status={gone || (lookup && !lookup.ok && lookup.reason === "exited") ? "exited" : lookup ? (view === "overview" ? undefined : position(at, count)) : "reading"}
      statusColor={gone ? amber : undefined}
      fs={fs}
      tabs={<Tabs tabs={VIEWS} active={view} fs={fs} onSelect={show} />}
      footer={
        <>
          <Hint fs={fs} k="esc" label={query || editing ? "clear filter" : "close"} onClick={query || editing ? () => (filter(""), setEditing(false)) : onClose} />
          <Hint fs={fs} k="tab" label="next view" />
          {view === "overview" ? null : <Hint fs={fs} k="/" label="filter" onClick={() => setEditing(true)} />}
          <Hint fs={fs} k="↑↓" label={view === "overview" ? "scroll" : "move"} />
          <Hint fs={fs} k="r" label="refresh" onClick={refresh} />
        </>
      }
    >
      <Box
        ref={ref}
        style={{ flexDirection: "column", flexGrow: 1, flexBasis: 0 }}
        onWheel={view === "overview" ? (event) => event.deltaY !== 0 && setCursor(Math.max(0, Math.min(count - 1, at + (event.deltaY > 0 ? 1 : -1)))) : undefined}
      >
        {!lookup ? <T fs={fs} color={faint}>reading…</T> : null}
        {lookup && !lookup.ok ? <T fs={fs} color={lookup.reason === "permission" ? amber : red}>{lookup.message}</T> : null}
        {view === "overview" ? lines.slice(at, at + rows) : null}
        {lookup?.ok && view !== "overview" ? (
          <>
            <Box style={{ height: rowHeight(fs), flexShrink: 0 }}>
              {editing || query ? <T fs={fs} color={accent}>{"/" + query + (editing ? "▏" : "")}</T> : <T fs={fs} color={faint}>{`${total} ${view === "env" ? "variables" : "entries"}${note ? ` · ${note}` : ""}`}</T>}
            </Box>
            <Box style={{ flexDirection: "column", height: rowHeight(fs) * listRows, flexShrink: 0 }}>
              {view === "env" ? (
                <Rows
                  items={vars}
                  cursor={at}
                  rows={listRows}
                  fs={fs}
                  empty={query ? "no matching variables" : "this process has no environment"}
                  onSelect={setCursor}
                  onMove={setCursor}
                  render={(entry, _index, selected) => (
                    <>
                      <T fs={fs} color={selected ? fg : soft} bold={selected} style={{ width: ch(fs, 32), ellipsis: true }}>{printable(entry.name)}</T>
                      <T fs={fs} color={muted} style={{ flexShrink: 1, ellipsis: true, margin: { left: ch(fs, 2) } }}>{printable(entry.value.slice(0, columns))}</T>
                    </>
                  )}
                />
              ) : (
                <Rows
                  items={open}
                  cursor={at}
                  rows={listRows}
                  fs={fs}
                  empty={query ? "no matching files" : "no open files"}
                  onSelect={setCursor}
                  onMove={setCursor}
                  render={(file, _index, selected) => (
                    <>
                      <T fs={fs} color={faint} style={{ width: ch(fs, 8) }}>{file.fd + (file.access ? " " + file.access : "")}</T>
                      <T fs={fs} color={muted} style={{ width: ch(fs, 11), ellipsis: true }}>{file.type.toLowerCase()}</T>
                      <T fs={fs} color={muted} style={{ width: ch(fs, 8) }}>{fmtBytes(file.size).padStart(6)}</T>
                      <T fs={fs} color={selected ? fg : soft} style={{ flexShrink: 1, ellipsis: { at: "middle" } }}>{printable(file.name)}</T>
                    </>
                  )}
                />
              )}
            </Box>
            {detail && detailRows > 0 ? (
              <Box style={{ flexDirection: "column", flexShrink: 0, margin: { top: rowHeight(fs) * 0.5 } }}>
                {detailLines.slice(0, detailRows).map((line, index) => (
                  <T key={index} fs={fs} color={soft} style={{ height: rowHeight(fs) }}>{clipped && index === detailRows - 1 ? line.slice(0, -1) + "…" : line}</T>
                ))}
              </Box>
            ) : null}
          </>
        ) : null}
      </Box>
    </ModalFrame>
  );
}

const LABEL = 11;

/** One node per text row, so the overview scrolls a row at a time. */
function overviewLines({ details, command, cwd, ancestry }: ProcessOverview, samples: readonly HistorySample[], columns: number, fs: number, colors: ReturnType<typeof palette>): ReactNode[] {
  const { fg, soft, muted, faint, amber, accent } = colors;
  const lines: ReactNode[] = [];
  const row = (label: string, content: ReactNode) =>
    lines.push(
      <Box key={lines.length} style={{ alignItems: "center", height: rowHeight(fs), flexShrink: 0 }}>
        <T fs={fs} color={muted} style={{ width: ch(fs, LABEL) }}>{label}</T>
        {content}
      </Box>,
    );
  const gap = () => lines.push(<Box key={lines.length} style={{ height: rowHeight(fs), flexShrink: 0 }} />);

  row("usage", (
    <>
      <T fs={fs} bold>{fmtPct(details.cpu)}</T>
      <T fs={fs} color={muted}>{` cpu   ${fmtPct(details.mem)} mem   ${fmtRss(details.rssKb)} rss`}</T>
    </>
  ));
  row("status", <T fs={fs} color={soft}>{`${details.state}   nice ${details.nice ?? "none"}   up ${details.elapsed}   user ${details.user}`}</T>);
  wrapText(command, columns - LABEL - 1).forEach((line, index) => row(index === 0 ? "command" : "", <T fs={fs} color={fg}>{line}</T>));
  row("cwd", <T fs={fs} color={cwd.ok ? soft : amber} style={{ flexShrink: 1, ellipsis: true }}>{cwd.ok ? printable(cwd.data) : cwd.message}</T>);
  gap();

  row("history", <T fs={fs} color={faint}>{samples.length > 1 ? `last ${span(samples)}` : "collecting samples"}</T>);
  const dots = Math.max(10, Math.min(60, Math.floor((columns - LABEL - 14) / 0.75)));
  // CPU can pass 100% on several cores, so the scale grows with the peak.
  const cpuPeak = Math.max(100, ...samples.map((sample) => sample.cpu));
  const memPeak = Math.max(1, ...samples.map((sample) => sample.mem));
  const latest = samples[samples.length - 1];
  const chart = (label: string, values: number[], peak: number, color: Rgb, seed: number, text: string) => {
    const heights = historyColumns(values, dots, 3, peak);
    row(label, (
      <Box style={{ alignItems: "center", gap: ch(fs, 2), flexShrink: 0 }}>
        <DotGrid columns={dots} rows={3} color={color} fs={fs} seed={seed} lit={(column, level) => level < heights[column]} />
        <T fs={fs} color={soft}>{text}</T>
      </Box>
    ));
  };
  chart("cpu", samples.map((sample) => sample.cpu), cpuPeak, accentRgb(), 5, latest ? fmtPct(latest.cpu) : "");
  chart("mem", samples.map((sample) => sample.mem), memPeak, theme().green, 9, latest ? fmtPct(latest.mem) : "");
  gap();

  row("parents", <T fs={fs} color={faint}>{ancestry.chain.length === 0 ? "none" : ancestry.complete ? `${ancestry.chain.length} up to pid ${ancestry.chain[ancestry.chain.length - 1].pid}` : "incomplete, a parent is hidden or gone"}</T>);
  // Oldest first, so the tree reads downward to this process.
  [...ancestry.chain].reverse().concat(details).forEach((entry, depth, all) => {
    const self = depth === all.length - 1;
    row("", (
      <>
        <T fs={fs} color={faint}>{(depth > 0 ? "  ".repeat(Math.min(depth, 12) - 1) + "└ " : "") + entry.pid}</T>
        <T fs={fs} color={self ? accent : soft} bold={self} style={{ flexShrink: 1, ellipsis: true, margin: { left: ch(fs, 2) } }}>{printable(entry.command.slice(0, columns))}</T>
      </>
    ));
  });
  return lines;
}

function span(samples: readonly HistorySample[]): string {
  const seconds = Math.round((samples[samples.length - 1].at - samples[0].at) / 1000);
  return seconds < 120 ? `${seconds}s` : `${Math.round(seconds / 60)}m`;
}
