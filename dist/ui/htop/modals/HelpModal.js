"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.HELP_SECTIONS = void 0;
exports.helpLines = helpLines;
exports.HelpModal = HelpModal;
const jsx_runtime_1 = require("react/jsx-runtime");
const react_1 = require("react");
const core_1 = require("@zenbu-labs/pixel/core");
const shared_1 = require("./shared");
const section = (title, ...entries) => ({
    title,
    entries: entries.map(([keys, action]) => ({ keys, action })),
});
/** htop's own bindings. Pass sections to HelpModal if the main screen differs. */
exports.HELP_SECTIONS = [
    section("move", ["↑ ↓", "select a process"], ["← →", "scroll the table sideways"], ["pgup pgdn", "move one page"], ["home end", "first or last process"], ["ctrl-a ^", "scroll to the start of the line"], ["ctrl-e $", "scroll to the end of the line"]),
    section("find", ["f3 /", "search by name"], ["f4 \\", "filter by name"], ["0-9", "jump to a PID"], ["u", "show one user's processes"], ["F", "follow the selected process"]),
    section("tag", ["space", "tag or untag a process"], ["c", "tag a process and its children"], ["U", "untag everything"]),
    section("act on the selected or tagged processes", ["f9 k", "send a signal"], ["f7 ]", "raise priority, lower the nice value"], ["f8 [", "lower priority, raise the nice value"], ["a", "set CPU affinity"], ["i", "set IO priority"]),
    section("inspect", ["e", "environment variables"], ["l", "open files, with lsof"], ["s", "trace system calls"], ["w", "wrap the full command line"], ["x", "file locks"]),
    section("sort", ["f6 . >", "choose the sort column"], ["P", "sort by CPU"], ["M", "sort by memory"], ["T", "sort by time"], ["N", "sort by PID"], ["I", "reverse the order"]),
    section("view", ["f5 t", "tree view"], ["+ - *", "fold or unfold branches"], ["H", "user threads"], ["K", "kernel threads"], ["O", "container processes"], ["p", "program paths"], ["m", "merge command and executable names"], ["Z", "pause or resume updates"], ["ctrl-l", "redraw the screen"]),
    section("app", ["f1 h ?", "this help"], ["f2 S C", "setup"], ["f10 q", "quit"]),
];
function helpLines(sections) {
    return sections.flatMap((part, index) => [
        ...(index > 0 ? [{ kind: "blank" }] : []),
        { kind: "title", text: part.title },
        ...part.entries.map((entry) => ({ kind: "entry", ...entry })),
    ]);
}
const DISMISS = new Set(["escape", "q", "?", "f1", "h"]);
function HelpModal({ fs, onClose, sections = exports.HELP_SECTIONS }) {
    const { accent, soft, bg } = (0, shared_1.palette)();
    const { ref, rows } = (0, shared_1.useCapacity)(fs);
    const lines = (0, react_1.useMemo)(() => helpLines(sections), [sections]);
    const last = Math.max(0, lines.length - rows);
    const [offset, setOffset, getOffset] = (0, shared_1.useLive)(0);
    const top = Math.min(offset, last);
    const scroll = (to) => setOffset(Math.max(0, Math.min(last, to)));
    (0, shared_1.useModalKeys)((event) => {
        const key = (0, shared_1.keyOf)(event);
        if (DISMISS.has(key))
            return onClose();
        const next = (0, shared_1.moveCursor)(key === "space" ? "pagedown" : key, Math.min(getOffset(), last), last + 1, rows);
        if (next !== null)
            scroll(next);
    });
    return ((0, jsx_runtime_1.jsx)(shared_1.ModalFrame, { title: "help", fs: fs, status: last > 0 ? (0, shared_1.position)(top, last + 1) : undefined, footer: (0, jsx_runtime_1.jsxs)(jsx_runtime_1.Fragment, { children: [(0, jsx_runtime_1.jsx)(shared_1.Hint, { fs: fs, k: "esc", label: "close", onClick: onClose }), last > 0 ? (0, jsx_runtime_1.jsx)(shared_1.Hint, { fs: fs, k: "\u2191\u2193", label: "scroll" }) : null, last > 0 ? (0, jsx_runtime_1.jsx)(shared_1.Hint, { fs: fs, k: "pgup pgdn", label: "page" }) : null] }), children: (0, jsx_runtime_1.jsx)(core_1.Box, { ref: ref, style: { flexDirection: "column", flexGrow: 1, flexBasis: 0, background: bg }, onWheel: (event) => event.deltaY !== 0 && scroll(top + (event.deltaY > 0 ? 2 : -2)), children: lines.slice(top, top + rows).map((line, index) => ((0, jsx_runtime_1.jsxs)(core_1.Box, { style: { height: (0, shared_1.rowHeight)(fs), alignItems: "center", flexShrink: 0 }, children: [line.kind === "title" ? (0, jsx_runtime_1.jsx)(shared_1.T, { fs: fs, color: accent, bold: true, children: line.text }) : null, line.kind === "entry" ? (0, jsx_runtime_1.jsx)(shared_1.T, { fs: fs, bold: true, style: { width: (0, shared_1.ch)(fs, 14) }, children: line.keys }) : null, line.kind === "entry" ? (0, jsx_runtime_1.jsx)(shared_1.T, { fs: fs, color: soft, children: line.action }) : null] }, top + index))) }) }));
}
