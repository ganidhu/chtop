"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.HtopApp = HtopApp;
const jsx_runtime_1 = require("react/jsx-runtime");
// The full process view, in the same interface language as the comparison.
const pixel_1 = require("@zenbu-labs/pixel");
const react_1 = require("react");
const columns_1 = require("../../core/columns");
const command_1 = require("../../core/command");
const format_1 = require("../../core/format");
const app_1 = require("../app");
const theme_1 = require("../theme");
const keys_1 = require("./keys");
const layout_1 = require("./layout");
const line_1 = require("./line");
const loading_1 = require("./loading");
const meters_1 = require("./meters");
/** Room for the cursor mark before the first column. */
const GUTTER = 2;
/** Dots that show a row's share of the busiest process, after its CPU figure. */
const ROW_DOTS = 6;
const ROW_DOTS_FROM = 110;
function TitleBar({ state, store, m }) {
    const { snapshot, app } = state;
    const view = store.view();
    const facts = !snapshot
        ? "reading processes…"
        : app
            ? `${(0, format_1.plural)(view.matched, "process", "processes")} · ${(0, format_1.fmtPct)(view.cpu)} cpu · ${(0, format_1.fmtPct)(view.mem)} mem · ${(0, format_1.fmtSize)(view.rssKb)}`
            : `${(0, format_1.fmtPct)(snapshot.system.cpu.total)} cpu · ${(0, format_1.plural)(view.matched, "process", "processes")}`;
    return ((0, jsx_runtime_1.jsxs)(pixel_1.Box, { style: { justifyContent: "space-between", gap: m.cw * 3, height: m.rh, flexShrink: 0 }, children: [(0, jsx_runtime_1.jsxs)(pixel_1.Box, { style: { flexShrink: 0, gap: m.cw * 2 }, children: [(0, jsx_runtime_1.jsx)(app_1.T, { fs: m.fs, bold: true, children: "gtop" }), app ? (0, jsx_runtime_1.jsx)(app_1.T, { fs: m.fs, color: app_1.LEFT, bold: true, children: app }) : (0, jsx_runtime_1.jsx)(app_1.T, { fs: m.fs, color: app_1.FAINT, children: snapshot?.system.hostname ?? "" })] }), (0, jsx_runtime_1.jsxs)(pixel_1.Box, { style: { flexShrink: 1, minWidth: 0, justifyContent: "end", gap: m.cw * 2 }, children: [(0, jsx_runtime_1.jsx)(app_1.T, { fs: m.fs, color: state.paused ? app_1.AMBER : state.loading ? app_1.MUTED : app_1.GREEN, children: state.paused ? "paused" : state.loading ? "sampling" : "live" }), (0, jsx_runtime_1.jsx)(app_1.T, { fs: m.fs, color: app_1.FAINT, children: facts })] })] }));
}
const SIDE_GAP = 4;
function Meters({ root, state, m, width, height }) {
    if (!state.snapshot)
        return null;
    const { system } = state.snapshot;
    const { left, right } = state.config.meters;
    const all = [...left, ...right];
    const cpus = all.find((spec) => spec.type === "cpus");
    const sides = [left, right].map((side) => side.filter((spec) => spec.type !== "cpus"));
    // Two sides need room for both; otherwise they stack.
    const beside = width >= 76 && sides.every((side) => side.length > 0);
    const sideWidth = beside ? Math.floor((width - SIDE_GAP) / 2) : width;
    return ((0, jsx_runtime_1.jsxs)(pixel_1.Box, { style: { flexDirection: "column", flexShrink: 0 }, children: [cpus ? (0, jsx_runtime_1.jsx)(meters_1.CoreMeters, { root: root, system: system, width: width, maxRows: Math.max(1, Math.min(8, Math.floor(height / 4))), m: m }) : null, (0, jsx_runtime_1.jsx)(pixel_1.Box, { style: { flexDirection: beside ? "row" : "column", gap: beside ? SIDE_GAP * m.cw : 0, flexShrink: 0 }, children: sides.map((side, i) => ((0, jsx_runtime_1.jsx)(pixel_1.Box, { style: { flexDirection: "column", width: sideWidth * m.cw, flexShrink: 0 }, children: side.map((spec, j) => ((0, jsx_runtime_1.jsx)(meters_1.Meter, { spec: spec, root: root, system: system, width: sideWidth, m: m }, `${spec.type}${j}`))) }, i))) })] }));
}
function TableHead({ columns, dots, state, store, m }) {
    return ((0, jsx_runtime_1.jsx)(pixel_1.Box, { style: { height: m.rh, flexShrink: 0, gap: columns_1.COLUMN_GAP * m.cw, padding: { left: GUTTER * m.cw } }, children: columns.map((id) => {
            const column = columns_1.COLUMNS[id];
            const sorted = state.sort === id;
            const wide = column.width + (id === "cpu" && dots ? ROW_DOTS + 1 : 0);
            return ((0, jsx_runtime_1.jsx)(app_1.T, { fs: m.fs, color: sorted ? app_1.FG : app_1.FAINT, bold: sorted, style: wide > 0 ? { width: wide * m.cw } : {}, onClick: () => store.clickSort(id), children: (0, columns_1.cell)(column, column.title) }, id));
        }) }));
}
function addCommand(line, { row, prefix, folded, hidden }, state, room, dim) {
    const { showProgramPath, highlightBasename } = state.config;
    const whole = (0, command_1.commandParts)(row.cmd);
    // Scrolling sideways is for reading the full text, so nothing is shortened then.
    const [path, name, args] = state.shift > 0 ? whole : (0, command_1.fitCommand)(whole, room - prefix.length);
    const busy = row.cpu >= 1;
    const parts = [
        [showProgramPath ? path : "", app_1.FAINT, false],
        [name, dim ? app_1.MUTED : busy ? app_1.FG : app_1.SOFT, highlightBasename && busy && !dim],
        [args, dim ? app_1.FAINT : app_1.MUTED, false],
    ];
    if (folded)
        parts.push([` +${hidden}`, app_1.AMBER, false]);
    line.add(prefix.slice(0, room), app_1.FAINT);
    let skip = state.shift;
    let left = room - Math.min(prefix.length, room);
    const total = parts.reduce((sum, [text]) => sum + text.length, 0) - state.shift;
    for (const [text, color, bold] of parts) {
        const from = text.slice(skip);
        skip = Math.max(0, skip - text.length);
        if (!from || left <= 0)
            continue;
        const cut = from.length >= left && total > room - prefix.length ? `${from.slice(0, left - 1)}…` : from.slice(0, left);
        line.add(cut, color, bold);
        left -= cut.length;
    }
}
function rowLine(entry, columns, width, state, chosen, dots, me) {
    const { row } = entry;
    const line = new line_1.Line();
    const dim = state.config.shadowOtherUsers && row.user !== me;
    line.add(chosen ? "› " : "  ", app_1.LEFT, true);
    columns.forEach((id, i) => {
        if (i > 0)
            line.add(" ".repeat(columns_1.COLUMN_GAP), app_1.FAINT);
        if (id === "command" && i === columns.length - 1)
            return addCommand(line, entry, state, width - line.length, dim);
        const column = { ...columns_1.COLUMNS[id], width: columns_1.COLUMNS[id].width || 24 };
        const text = (0, columns_1.cell)(column, column.text(row));
        switch (id) {
            case "cpu":
                line.add(text, dim ? app_1.MUTED : row.cpu >= 1 ? app_1.FG : app_1.MUTED, row.cpu >= 5 && !dim);
                if (dots > 0)
                    (0, meters_1.addDots)(line.add(" ", app_1.FAINT), row.cpu < 0.05 ? 0 : row.cpu / dots, ROW_DOTS, app_1.LEFT_RGB, row.pid);
                break;
            case "pid":
            case "ppid":
                line.add(text, app_1.FAINT);
                break;
            case "state":
                line.add(text, row.state === "R" ? app_1.GREEN : row.state === "D" || row.state === "U" ? app_1.AMBER : row.state === "Z" ? app_1.RED : app_1.FAINT);
                break;
            case "nice":
                line.add(text, row.ni === null || row.ni === 0 ? app_1.FAINT : row.ni < 0 ? app_1.RED : app_1.GREEN);
                break;
            case "priority":
                line.add(text, app_1.FAINT);
                break;
            case "user":
                line.add(text, row.user === me && !dim ? app_1.SOFT : app_1.MUTED);
                break;
            default:
                line.add(text, state.sort === id && !dim ? app_1.FG : app_1.MUTED);
        }
    });
    return line;
}
const Row = (0, react_1.memo)(function Row({ line, chosen, m, onClick }) {
    return ((0, jsx_runtime_1.jsx)(pixel_1.Box, { style: { height: m.rh, flexShrink: 0, alignItems: "center", ...(chosen ? { background: app_1.PANEL } : {}) }, onClick: onClick, children: (0, jsx_runtime_1.jsx)(meters_1.Spans, { line: line, m: m }) }));
}, 
// Most rows are identical from one sample to the next.
(a, b) => a.chosen === b.chosen &&
    a.colors === b.colors &&
    a.m.fs === b.m.fs &&
    a.m.cw === b.m.cw &&
    a.line.text === b.line.text &&
    a.line.spans.length === b.line.spans.length &&
    a.line.spans.every((span, i) => span.end === b.line.spans[i].end && String(span.color) === String(b.line.spans[i].color) && span.bold === b.line.spans[i].bold));
function ProcessTable(ctx) {
    const { state, store, m, width } = ctx;
    const ref = (0, react_1.useRef)(null);
    const rect = (0, pixel_1.useRect)(ref);
    const page = rect ? Math.floor((rect.height + 0.5) / m.rh) : 0;
    (0, react_1.useEffect)(() => store.setPage(page), [store, page]);
    const { rows } = store.view();
    const dots = width >= ROW_DOTS_FROM && state.config.columns.includes("cpu");
    const columns = (0, columns_1.fitColumns)(state.config.columns, width - GUTTER - (dots ? ROW_DOTS + 1 : 0), state.sort);
    // A quiet system should look quiet, so the scale never starts below ten percent.
    const busiest = dots ? rows.reduce((max, { row }) => Math.max(max, row.cpu), 10) : 0;
    const me = (0, react_1.useMemo)(ownName, []);
    const visible = rows.slice(state.top, state.top + state.page);
    return ((0, jsx_runtime_1.jsxs)(pixel_1.Box, { style: { flexDirection: "column", flexGrow: 1, flexBasis: 0, minWidth: 0, flexShrink: 1, margin: { top: m.cells ? m.rh : m.rh * 0.5 } }, children: [(0, jsx_runtime_1.jsx)(TableHead, { ...ctx, columns: columns, dots: dots }), (0, jsx_runtime_1.jsxs)(pixel_1.Box, { ref: ref, style: { flexDirection: "column", flexGrow: 1, flexBasis: 0, flexShrink: 1, overflow: "hidden" }, onWheel: (event) => store.moveBy(Math.sign(event.deltaY) * 3), children: [visible.map((entry, i) => {
                        const chosen = state.top + i === state.cursor;
                        return ((0, jsx_runtime_1.jsx)(Row, { line: rowLine(entry, columns, width, state, chosen, busiest, me), chosen: chosen, m: m, colors: (0, theme_1.theme)(), onClick: () => store.select(entry.row.pid) }, entry.row.pid));
                    }), state.snapshot && rows.length === 0 ? ((0, jsx_runtime_1.jsx)(app_1.T, { fs: m.fs, color: state.snapshot.error ? app_1.RED : app_1.FAINT, style: { margin: { left: GUTTER * m.cw } }, children: state.snapshot.error ? `ps failed: ${state.snapshot.error}` : "no matching processes" })) : null] })] }));
}
function ownName() {
    return process.env.USER ?? process.env.LOGNAME;
}
function PromptLine({ prompt, store, m, width }) {
    const line = new line_1.Line();
    let hints;
    if (prompt.kind === "kill") {
        const { pid, name, user } = prompt.target;
        line.add("end ", app_1.RED, true).add(`${pid} `, app_1.MUTED).add(name.slice(0, 32), app_1.FG, true).add(` owned by ${user}?`, app_1.MUTED);
        hints = [
            ["y", "terminate", () => void store.confirmKill("SIGTERM")],
            ["K", "force", () => void store.confirmKill("SIGKILL")],
            ["n", "cancel", () => store.cancelPrompt()],
        ];
    }
    else if (prompt.kind === "choose") {
        const label = prompt.what === "sort" ? "sort by" : "user";
        line.add(label, app_1.MUTED);
        const names = prompt.what === "sort" ? prompt.choices.map((id) => columns_1.COLUMNS[id].title) : prompt.choices;
        const { start, end } = (0, layout_1.visibleChoices)(names, prompt.index, Math.max(12, width - label.length - 34));
        if (start > 0)
            line.add("  …", app_1.FAINT);
        for (let i = start; i < end; i++)
            line.add("  ", app_1.MUTED).add(names[i], i === prompt.index ? app_1.LEFT : app_1.MUTED, i === prompt.index);
        if (end < names.length)
            line.add("  …", app_1.FAINT);
        hints = [
            ["← →", "choose", () => store.choose(1)],
            ["enter", "done", () => store.acceptPrompt()],
        ];
    }
    else {
        line.add(`${prompt.kind} `, app_1.MUTED).add(prompt.text, app_1.FG, true).add("▏", app_1.LEFT);
        if (prompt.kind === "filter" && prompt.text)
            line.add(` ${(0, format_1.plural)(store.view().matched, "process", "processes")}`, app_1.FAINT);
        hints = [
            ...(prompt.kind === "search" ? [["f3", "next", () => store.findNext()]] : []),
            ["enter", "keep", () => store.acceptPrompt()],
            ["esc", "clear", () => store.cancelPrompt()],
        ];
    }
    return ((0, jsx_runtime_1.jsxs)(FooterLine, { m: m, children: [(0, jsx_runtime_1.jsx)(meters_1.Spans, { line: line, m: m }), (0, jsx_runtime_1.jsx)(pixel_1.Box, { style: { gap: m.cw * 3, flexShrink: 0 }, children: hints.map(([k, label, act]) => ((0, jsx_runtime_1.jsx)(app_1.Hint, { fs: m.fs, k: k, label: label, onClick: act }, k))) })] }));
}
function FooterLine({ m, children }) {
    return (0, jsx_runtime_1.jsx)(pixel_1.Box, { style: { justifyContent: "space-between", gap: m.cw * 3, height: m.rh, flexShrink: 0, margin: { top: m.cells ? 0 : m.rh * 0.25 } }, children: children });
}
function Footer(ctx) {
    const { state, store, hooks, m, width, quit } = ctx;
    if (state.prompt)
        return (0, jsx_runtime_1.jsx)(PromptLine, { ...ctx, prompt: state.prompt });
    const line = new line_1.Line();
    if (state.notice) {
        line.add(state.notice.text, state.notice.tone === "bad" ? app_1.RED : state.notice.tone === "good" ? app_1.GREEN : app_1.SOFT);
    }
    else {
        const { rows } = store.view();
        const last = Math.min(rows.length, state.top + state.page);
        line.add(rows.length > state.page ? `${state.top + 1}-${last} of ${rows.length}` : String(rows.length), app_1.FAINT);
        line.add(` · ${columns_1.COLUMNS[state.sort].title}${state.invert ? " inverted" : ""}`, app_1.FAINT);
        if (state.user)
            line.add(` · user ${state.user}`, app_1.MUTED);
        if (state.filter)
            line.add(` · filter ${state.filter}`, app_1.MUTED);
        if (state.paused && state.updatedAt)
            line.add(` · ${(0, format_1.ago)(Date.now() - state.updatedAt)}`, app_1.FAINT);
    }
    const hints = [
        ["?", "keys", () => (0, keys_1.openOverlay)({ store, hooks }, "help")],
        ["q", "quit", quit],
        ["/", "search", () => store.openText("search")],
        ["\\", "filter", () => store.openText("filter")],
        ["s", "sort", () => store.openSort()],
        ["t", state.tree ? "list" : "tree", () => store.toggleTree()],
        ["k", "kill", () => (0, keys_1.openOverlay)({ store, hooks }, "signal")],
        ["u", "user", () => store.openUser()],
        ["space", state.paused ? "resume" : "pause", () => store.togglePaused()],
    ];
    // Keep hints whole: the least needed ones give way on a narrow screen.
    let room = width - line.length - 3;
    const shown = hints.filter(([k, label]) => (room -= k.length + label.length + 4) >= -3);
    return ((0, jsx_runtime_1.jsxs)(FooterLine, { m: m, children: [(0, jsx_runtime_1.jsx)(meters_1.Spans, { line: line, m: m }), (0, jsx_runtime_1.jsx)(pixel_1.Box, { style: { gap: m.cw * 3, flexShrink: 0 }, children: shown.map(([k, label, act]) => ((0, jsx_runtime_1.jsx)(app_1.Hint, { fs: m.fs, k: k, label: label, onClick: act }, k))) })] }));
}
const KEYS = [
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
function BuiltInHelp({ hooks, m, onClose }) {
    const missing = { i: "inspect", "f7 f8": "renice", "S  f2": "setup" };
    const keys = KEYS.filter(([key]) => !(key in missing) || hooks.slots?.[missing[key]]);
    return ((0, jsx_runtime_1.jsxs)(pixel_1.Box, { style: { flexDirection: "column", width: "100%", height: "100%" }, children: [(0, jsx_runtime_1.jsxs)(pixel_1.Box, { style: { height: m.rh * 2, gap: m.cw * 2, flexShrink: 0 }, children: [(0, jsx_runtime_1.jsx)(app_1.T, { fs: m.fs, bold: true, children: "gtop" }), (0, jsx_runtime_1.jsx)(app_1.T, { fs: m.fs, color: app_1.FAINT, children: "Ganidhu's htop \u00B7 graphical top" }), (0, jsx_runtime_1.jsx)(app_1.T, { fs: m.fs, color: app_1.FAINT, children: "keys" })] }), keys.map(([key, what]) => ((0, jsx_runtime_1.jsxs)(pixel_1.Box, { style: { height: m.rh, flexShrink: 0 }, children: [(0, jsx_runtime_1.jsx)(app_1.T, { fs: m.fs, bold: true, style: { width: m.cw * 28 }, children: key }), (0, jsx_runtime_1.jsx)(app_1.T, { fs: m.fs, color: app_1.MUTED, children: what })] }, key))), (0, jsx_runtime_1.jsx)(pixel_1.Box, { style: { flexGrow: 1 } }), (0, jsx_runtime_1.jsx)(app_1.Hint, { fs: m.fs, k: "esc", label: "back", onClick: onClose })] }));
}
function Overlay({ root, state, store, hooks, m }) {
    if (!state.overlay)
        return null;
    const { kind, targets } = state.overlay;
    const Slot = hooks.slots?.[kind];
    const onClose = () => store.closeOverlay();
    const props = { fs: m.fs, onClose, root, store, snapshot: state.snapshot, target: targets[0] ?? null, targets, notify: (text, tone) => store.notify(text, tone) };
    return Slot ? (0, jsx_runtime_1.jsx)(Slot, { ...props }) : (0, jsx_runtime_1.jsx)(BuiltInHelp, { hooks: hooks, m: m, onClose: onClose });
}
function HtopApp({ root, store, hooks, quit }) {
    const colors = (0, pixel_1.useTerminalColors)();
    const state = (0, react_1.useSyncExternalStore)((listener) => store.subscribe(listener), () => store.get());
    const themeValue = (0, react_1.useMemo)(() => (0, theme_1.themeFrom)(colors, state.config.theme), [colors, state.config.theme]);
    (0, app_1.applyTheme)(themeValue);
    const { info } = root;
    const cells = info.renderer === "cells";
    const fs = Math.round(info.basePx * 0.85);
    const m = { fs, cells, cw: cells ? info.cellWidth : fs * 0.6, rh: cells ? info.cellHeight : Math.round(fs * 1.55) };
    const pad = cells ? { left: m.cw * 2, right: m.cw * 2, top: 0, bottom: 0 } : { left: fs * 1.4, right: fs * 1.4, top: fs, bottom: fs * 0.9 };
    const width = Math.max(20, Math.floor((info.width - pad.left - pad.right) / m.cw));
    const ctx = { root, state, store, hooks, m, width, height: Math.floor(info.height / m.rh), quit };
    // An overlay replaces the screen instead of covering it, so nothing behind it can be clicked.
    return ((0, jsx_runtime_1.jsx)(pixel_1.Box, { style: {
            flexDirection: "column",
            width: "100%",
            height: "100%",
            padding: pad,
            gap: cells ? 0 : fs * 0.4,
            background: (0, app_1.rgba)(app_1.BG, 1),
        }, children: state.overlay ? ((0, jsx_runtime_1.jsx)(Overlay, { ...ctx })) : !state.snapshot ? ((0, jsx_runtime_1.jsx)(loading_1.LoadingScreen, { m: m, width: width, height: ctx.height })) : ((0, jsx_runtime_1.jsxs)(jsx_runtime_1.Fragment, { children: [(0, jsx_runtime_1.jsx)(TitleBar, { ...ctx }), (0, jsx_runtime_1.jsx)(Meters, { ...ctx }), (0, jsx_runtime_1.jsx)(ProcessTable, { ...ctx }), (0, jsx_runtime_1.jsx)(Footer, { ...ctx })] })) }));
}
