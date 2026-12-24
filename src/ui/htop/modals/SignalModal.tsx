import { Box } from "@zenbu-labs/pixel/core";
import { useRef } from "react";
import { plural } from "../../../core/format";
import { findSignal, sendSignal, SIGNALS, type BatchResult, type SignalInfo, type SignalName } from "../../../core/signals";
import { ch, describeTargets, Hint, keyOf, ModalFrame, moveCursor, palette, position, printable, rowHeight, Rows, sortOutcomes, T, useCapacity, useLive, useModalKeys, type ModalProps, type ProcessTarget } from "./shared";

export interface SignalModalProps extends ModalProps {
  /** One process, or every tagged one. */
  targets: readonly ProcessTarget[];
  initialSignal?: SignalName;
  /** Replaces the real kill call, for demo mode and tests. */
  send?: (pids: number[], signal: SignalName) => BatchResult;
  onSent?: (signal: SignalInfo, result: BatchResult) => void;
}

/** Destructive signals and batches need an explicit y; Enter alone is too easy to hold down. */
export function needsExplicitYes(signal: SignalInfo, targets: readonly ProcessTarget[]): boolean {
  return signal.destructive || targets.length > 1;
}

export function signalWarnings(signal: SignalInfo, targets: readonly ProcessTarget[]): string[] {
  if (!signal.destructive) return [];
  const pids = targets.map((target) => target.pid);
  return [
    ...(pids.includes(1) ? ["PID 1 runs the whole system"] : []),
    ...(pids.includes(process.pid) ? ["this includes chtop itself"] : []),
    ...(signal.name === "SIGKILL" ? ["unsaved work will be lost"] : []),
  ];
}

type Stage = { at: "pick" } | { at: "confirm" } | { at: "done"; result: BatchResult; cursor: number };

export function SignalModal({ targets, fs, onClose, initialSignal = "SIGTERM", send = sendSignal, onSent }: SignalModalProps) {
  const { fg, soft, muted, faint, red, green, amber } = palette();
  const { ref, rows } = useCapacity(fs);
  const [cursor, setCursor, getCursor] = useLive(() => Math.max(0, SIGNALS.findIndex((signal) => signal.name === initialSignal)));
  const [stage, setStage, getStage] = useLive<Stage>({ at: "pick" });
  const digits = useRef({ text: "", at: 0 });
  const signal = SIGNALS[cursor];
  const names = new Map(targets.map((target) => [target.pid, target.name]));

  const choose = (index: number) => {
    if (targets.length === 0) return;
    setCursor(index);
    setStage({ at: "confirm" });
  };
  const confirm = () => {
    if (getStage().at !== "confirm") return;
    const chosen = SIGNALS[getCursor()];
    const result = send(targets.map((target) => target.pid), chosen.name);
    setStage({ at: "done", result, cursor: 0 });
    onSent?.(chosen, result);
  };
  const jump = (digit: string) => {
    const now = Date.now();
    const text = now - digits.current.at < 1000 ? digits.current.text + digit : digit;
    digits.current = { text, at: now };
    const found = findSignal(text);
    if (found) setCursor(SIGNALS.indexOf(found));
  };

  useModalKeys((event) => {
    const key = keyOf(event);
    const now = getStage();
    if (now.at === "pick") {
      if (key === "escape" || key === "q") return onClose();
      if (key === "enter") return event.kind === "press" ? choose(getCursor()) : undefined;
      if (/^\d$/.test(key)) return jump(key);
      const next = moveCursor(key, getCursor(), SIGNALS.length, rows);
      if (next !== null) setCursor(next);
      return;
    }
    if (now.at === "confirm") {
      if (key === "escape" || key === "n" || key === "q") return setStage({ at: "pick" });
      if (event.kind !== "press") return;
      if (key === "y" || (key === "enter" && !needsExplicitYes(SIGNALS[getCursor()], targets))) confirm();
      return;
    }
    if (key === "escape" || key === "q" || (key === "enter" && event.kind === "press")) return onClose();
    const next = moveCursor(key, now.cursor, now.result.results.length, rows);
    if (next !== null) setStage({ ...now, cursor: next });
  });

  const frame = { title: "signal", subtitle: describeTargets(targets), fs };

  if (stage.at === "done") {
    const { succeeded, failed } = stage.result;
    return (
      <ModalFrame {...frame} status={failed.length > 0 ? `${failed.length} failed` : "sent"} statusColor={failed.length > 0 ? red : green} footer={<Hint fs={fs} k="esc" label="close" onClick={onClose} />}>
        <T fs={fs} color={muted} style={{ margin: { bottom: fs * 0.7 } }}>{`${signal.name} sent to ${plural(succeeded.length, "process", "processes")}`}</T>
        <Box ref={ref} style={{ flexDirection: "column", flexGrow: 1, flexBasis: 0 }}>
          <Rows
            items={sortOutcomes(stage.result.results)}
            cursor={stage.cursor}
            rows={rows}
            fs={fs}
            empty="nothing was sent"
            onMove={(index) => setStage({ ...stage, cursor: index })}
            render={(entry) => (
              <>
                <T fs={fs} color={faint} style={{ width: ch(fs, 10) }}>{String(entry.pid)}</T>
                <T fs={fs} color={soft} style={{ width: ch(fs, 24), ellipsis: true }}>{printable(names.get(entry.pid) ?? "")}</T>
                <T fs={fs} color={entry.ok ? green : red} style={{ flexShrink: 1, ellipsis: true, margin: { left: ch(fs, 2) } }}>{entry.ok ? "sent" : `${entry.code} ${entry.message}`}</T>
              </>
            )}
          />
        </Box>
      </ModalFrame>
    );
  }

  if (stage.at === "confirm") {
    const explicit = needsExplicitYes(signal, targets);
    const shown = targets.slice(0, Math.max(1, rows - 5));
    return (
      <ModalFrame
        {...frame}
        status="confirm"
        statusColor={signal.destructive ? red : amber}
        footer={
          <>
            <Hint fs={fs} k={explicit ? "y" : "y enter"} label="send" onClick={confirm} />
            <Hint fs={fs} k="n esc" label="back" onClick={() => setStage({ at: "pick" })} />
          </>
        }
      >
        <Box ref={ref} style={{ flexDirection: "column", flexGrow: 1, flexBasis: 0 }}>
          <Box style={{ gap: ch(fs, 1), flexShrink: 0, height: rowHeight(fs) }}>
            <T fs={fs}>send</T>
            <T fs={fs} color={signal.destructive ? red : fg} bold>{signal.name}</T>
            <T fs={fs}>{`to ${plural(targets.length, "process", "processes")}?`}</T>
          </Box>
          <T fs={fs} color={muted} style={{ height: rowHeight(fs) }}>{signal.description}</T>
          {signalWarnings(signal, targets).map((warning) => <T key={warning} fs={fs} color={amber} style={{ height: rowHeight(fs) }}>{warning}</T>)}
          <Box style={{ flexDirection: "column", flexShrink: 0, margin: { top: fs * 0.7 } }}>
            {shown.map((target) => (
              <Box key={target.pid} style={{ height: rowHeight(fs), flexShrink: 0 }}>
                <T fs={fs} color={faint} style={{ width: ch(fs, 10) }}>{String(target.pid)}</T>
                <T fs={fs} color={soft}>{printable(target.name)}</T>
              </Box>
            ))}
            {targets.length > shown.length ? <T fs={fs} color={faint}>{`+${targets.length - shown.length} more`}</T> : null}
          </Box>
        </Box>
      </ModalFrame>
    );
  }

  return (
    <ModalFrame
      {...frame}
      status={targets.length > 0 ? position(cursor, SIGNALS.length) : "no process selected"}
      footer={
        <>
          <Hint fs={fs} k="enter" label="choose" onClick={() => choose(cursor)} />
          <Hint fs={fs} k="↑↓" label="move" />
          <Hint fs={fs} k="0-9" label="jump to number" />
          <Hint fs={fs} k="esc" label="cancel" onClick={onClose} />
        </>
      }
    >
      <Box ref={ref} style={{ flexDirection: "column", flexGrow: 1, flexBasis: 0 }}>
        <Rows
          items={SIGNALS}
          cursor={cursor}
          rows={rows}
          fs={fs}
          empty="no signals"
          onSelect={choose}
          onMove={setCursor}
          render={(item, _index, selected) => (
            <>
              <T fs={fs} color={faint} style={{ width: ch(fs, 5) }}>{String(item.number).padStart(2)}</T>
              <T fs={fs} color={selected ? fg : soft} bold={selected} style={{ width: ch(fs, 14) }}>{item.name}</T>
              <T fs={fs} color={selected ? soft : muted}>{item.description}</T>
            </>
          )}
        />
      </Box>
    </ModalFrame>
  );
}
