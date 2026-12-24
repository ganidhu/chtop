import { useMemo } from "react";
import { Box } from "@zenbu-labs/pixel/core";
import { ch, Hint, keyOf, ModalFrame, moveCursor, palette, position, rowHeight, T, useCapacity, useLive, useModalKeys, type ModalProps } from "./shared";

export interface HelpEntry {
  keys: string;
  action: string;
}

export interface HelpSection {
  title: string;
  entries: readonly HelpEntry[];
}

const section = (title: string, ...entries: [keys: string, action: string][]): HelpSection => ({
  title,
  entries: entries.map(([keys, action]) => ({ keys, action })),
});

/** htop's own bindings. Pass sections to HelpModal if the main screen differs. */
export const HELP_SECTIONS: readonly HelpSection[] = [
  section("move", ["↑ ↓", "select a process"], ["← →", "scroll the table sideways"], ["pgup pgdn", "move one page"], ["home end", "first or last process"], ["ctrl-a ^", "scroll to the start of the line"], ["ctrl-e $", "scroll to the end of the line"]),
  section("find", ["f3 /", "search by name"], ["f4 \\", "filter by name"], ["0-9", "jump to a PID"], ["u", "show one user's processes"], ["F", "follow the selected process"]),
  section("tag", ["space", "tag or untag a process"], ["c", "tag a process and its children"], ["U", "untag everything"]),
  section("act on the selected or tagged processes", ["f9 k", "send a signal"], ["f7 ]", "raise priority, lower the nice value"], ["f8 [", "lower priority, raise the nice value"], ["a", "set CPU affinity"], ["i", "set IO priority"]),
  section("inspect", ["e", "environment variables"], ["l", "open files, with lsof"], ["s", "trace system calls"], ["w", "wrap the full command line"], ["x", "file locks"]),
  section("sort", ["f6 . >", "choose the sort column"], ["P", "sort by CPU"], ["M", "sort by memory"], ["T", "sort by time"], ["N", "sort by PID"], ["I", "reverse the order"]),
  section("view", ["f5 t", "tree view"], ["+ - *", "fold or unfold branches"], ["H", "user threads"], ["K", "kernel threads"], ["O", "container processes"], ["p", "program paths"], ["m", "merge command and executable names"], ["Z", "pause or resume updates"], ["ctrl-l", "redraw the screen"]),
  section("app", ["f1 h ?", "this help"], ["f2 S C", "setup"], ["f10 q", "quit"]),
];

export interface HelpModalProps extends ModalProps {
  sections?: readonly HelpSection[];
}

type Line = { kind: "blank" } | { kind: "title"; text: string } | ({ kind: "entry" } & HelpEntry);

export function helpLines(sections: readonly HelpSection[]): Line[] {
  return sections.flatMap((part, index): Line[] => [
    ...(index > 0 ? [{ kind: "blank" } as const] : []),
    { kind: "title", text: part.title },
    ...part.entries.map((entry) => ({ kind: "entry" as const, ...entry })),
  ]);
}

const DISMISS = new Set(["escape", "q", "?", "f1", "h"]);

export function HelpModal({ fs, onClose, sections = HELP_SECTIONS }: HelpModalProps) {
  const { accent, soft, bg } = palette();
  const { ref, rows } = useCapacity(fs);
  const lines = useMemo(() => helpLines(sections), [sections]);
  const last = Math.max(0, lines.length - rows);
  const [offset, setOffset, getOffset] = useLive(0);
  const top = Math.min(offset, last);
  const scroll = (to: number) => setOffset(Math.max(0, Math.min(last, to)));

  useModalKeys((event) => {
    const key = keyOf(event);
    if (DISMISS.has(key)) return onClose();
    const next = moveCursor(key === "space" ? "pagedown" : key, Math.min(getOffset(), last), last + 1, rows);
    if (next !== null) scroll(next);
  });

  return (
    <ModalFrame
      title="help"
      fs={fs}
      status={last > 0 ? position(top, last + 1) : undefined}
      footer={
        <>
          <Hint fs={fs} k="esc" label="close" onClick={onClose} />
          {last > 0 ? <Hint fs={fs} k="↑↓" label="scroll" /> : null}
          {last > 0 ? <Hint fs={fs} k="pgup pgdn" label="page" /> : null}
        </>
      }
    >
      <Box ref={ref} style={{ flexDirection: "column", flexGrow: 1, flexBasis: 0, background: bg }} onWheel={(event) => event.deltaY !== 0 && scroll(top + (event.deltaY > 0 ? 2 : -2))}>
        {lines.slice(top, top + rows).map((line, index) => (
          <Box key={top + index} style={{ height: rowHeight(fs), alignItems: "center", flexShrink: 0 }}>
            {line.kind === "title" ? <T fs={fs} color={accent} bold>{line.text}</T> : null}
            {line.kind === "entry" ? <T fs={fs} bold style={{ width: ch(fs, 14) }}>{line.keys}</T> : null}
            {line.kind === "entry" ? <T fs={fs} color={soft}>{line.action}</T> : null}
          </Box>
        ))}
      </Box>
    </ModalFrame>
  );
}
