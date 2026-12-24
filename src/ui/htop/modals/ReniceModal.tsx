import { Box } from "@zenbu-labs/pixel/core";
import { plural } from "../../../core/format";
import type { Rgb } from "../../../core/types";
import { clampNice, NICE_MAX, NICE_MIN, readNice, renice, type BatchResult, type NiceSuccess, type PidFailure, type ReniceSuccess } from "../../../core/signals";
import { theme } from "../../theme";
import { accentRgb, ch, describeTargets, DotGrid, Hint, keyOf, ModalFrame, moveCursor, palette, printable, Rows, T, useCapacity, useLive, useModalKeys, type ModalProps, type ProcessTarget } from "./shared";

export interface ReniceModalProps extends ModalProps {
  /** One process, or every tagged one. */
  targets: readonly ProcessTarget[];
  /** Starting value; the first readable target's current value by default. */
  initialNice?: number;
  /** Replace the real system calls, for demo mode and tests. */
  read?: (pids: number[]) => BatchResult<NiceSuccess>;
  apply?: (pids: number[], nice: number) => BatchResult<ReniceSuccess>;
  onApplied?: (nice: number, result: BatchResult<ReniceSuccess>) => void;
}

const STEPS: Record<string, number> = { right: 1, "+": 1, "=": 1, f8: 1, left: -1, "-": -1, f7: -1, ">": 5, "<": -5 };

/** The value after a key, or null when the key does not adjust it. */
export function adjustNice(key: string, nice: number): number | null {
  if (key === "0") return 0;
  return key in STEPS ? clampNice(nice + STEPS[key]) : null;
}

export function niceMeaning(nice: number): string {
  if (nice === 0) return "normal priority";
  if (nice < 0) return nice <= -10 ? "much higher priority" : "higher priority";
  return nice >= 10 ? "runs mostly when the system is idle" : "lower priority";
}

const pidsOf = (targets: readonly ProcessTarget[]) => targets.map((target) => target.pid);
const niceOf = (result: BatchResult<NiceSuccess>) => new Map(result.succeeded.map((entry) => [entry.pid, entry.nice]));

export function ReniceModal({ targets, fs, onClose, initialNice, read = readNice, apply = renice, onApplied }: ReniceModalProps) {
  const { fg, soft, muted, faint, red, green, amber } = palette();
  const { ref, rows } = useCapacity(fs);
  const [current, setCurrent] = useLive(() => niceOf(read(pidsOf(targets))));
  const [nice, setNice, getNice] = useLive(() => clampNice(initialNice ?? [...current.values()][0] ?? 0));
  const [result, setResult, getResult] = useLive<BatchResult<ReniceSuccess> | null>(null);
  const [cursor, setCursor, getCursor] = useLive(0);

  const change = (value: number) => {
    setNice(clampNice(value));
    setResult(null);
  };
  const commit = () => {
    if (targets.length === 0) return;
    if (getResult()?.failed.length === 0) return onClose();
    const value = getNice();
    const next = apply(pidsOf(targets), value);
    setResult(next);
    setCurrent(new Map([...current, ...next.succeeded.map((entry) => [entry.pid, entry.nice] as const)]));
    onApplied?.(value, next);
  };

  useModalKeys((event) => {
    const key = keyOf(event);
    if (key === "escape" || key === "q") return onClose();
    if (key === "enter") return event.kind === "press" ? commit() : undefined;
    const adjusted = adjustNice(key, getNice());
    if (adjusted !== null) return change(adjusted);
    const next = moveCursor(key, getCursor(), targets.length, rows);
    if (next !== null) setCursor(next);
  });

  const outcomes = new Map(result?.results.map((entry) => [entry.pid, entry]));
  const raises = [...current.values()].some((value) => nice < value);
  const failed = result?.failed.length ?? 0;
  const color: Rgb = nice < 0 ? theme().amber : accentRgb();
  const outcomeOf = (target: ProcessTarget): PidFailure | ReniceSuccess | undefined => outcomes.get(target.pid);

  return (
    <ModalFrame
      title="renice"
      subtitle={describeTargets(targets)}
      fs={fs}
      status={targets.length === 0 ? "no process selected" : result ? (failed > 0 ? `${failed} failed` : "applied") : undefined}
      statusColor={failed > 0 ? red : result ? green : muted}
      footer={
        <>
          <Hint fs={fs} k="enter" label={result ? (failed > 0 ? "retry" : "close") : "apply"} onClick={commit} />
          <Hint fs={fs} k="←→" label="adjust" />
          <Hint fs={fs} k="< >" label="by five" />
          <Hint fs={fs} k="0" label="normal" onClick={() => change(0)} />
          <Hint fs={fs} k="esc" label={result ? "close" : "cancel"} onClick={onClose} />
        </>
      }
    >
      <Box style={{ alignItems: "center", gap: ch(fs, 2), flexShrink: 0 }}>
        <T fs={fs} color={muted}>nice</T>
        <T fs={fs} bold style={{ width: ch(fs, 4) }}>{String(nice).padStart(3)}</T>
        <T fs={fs} color={faint}>{String(NICE_MIN)}</T>
        <DotGrid columns={NICE_MAX - NICE_MIN + 1} rows={2} color={color} fs={fs} seed={17} lit={(column) => column <= nice - NICE_MIN} />
        <T fs={fs} color={faint}>{String(NICE_MAX)}</T>
      </Box>
      <T fs={fs} color={muted} style={{ margin: { top: fs * 0.5 } }}>{niceMeaning(nice)}</T>
      <T fs={fs} color={amber} style={{ margin: { top: fs * 0.25, bottom: fs * 0.7 } }}>{raises && !result && process.getuid?.() !== 0 ? "lowering a nice value usually needs root" : " "}</T>
      <Box ref={ref} style={{ flexDirection: "column", flexGrow: 1, flexBasis: 0 }}>
        <Rows
          items={targets}
          cursor={cursor}
          rows={rows}
          fs={fs}
          empty="select a process first"
          onMove={setCursor}
          render={(target, _index, selected) => {
            const outcome = outcomeOf(target);
            const now = current.get(target.pid);
            const text = outcome ? (outcome.ok ? `${outcome.previous} → ${outcome.nice}` : `${outcome.code} ${outcome.message}`) : now === undefined ? "nice value unreadable" : now === nice ? `${now}` : `${now} → ${nice}`;
            return (
              <>
                <T fs={fs} color={faint} style={{ width: ch(fs, 10) }}>{String(target.pid)}</T>
                <T fs={fs} color={selected ? fg : soft} style={{ width: ch(fs, 24), ellipsis: true }}>{printable(target.name)}</T>
                <T fs={fs} color={outcome ? (outcome.ok ? green : red) : muted} style={{ flexShrink: 1, ellipsis: true, margin: { left: ch(fs, 2) } }}>{text}</T>
              </>
            );
          }}
        />
      </Box>
      {targets.length > 1 ? <T fs={fs} color={faint}>{`sets the same value on all ${plural(targets.length, "process", "processes")}`}</T> : null}
    </ModalFrame>
  );
}
