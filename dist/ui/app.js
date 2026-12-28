"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ch = exports.rgba = exports.RIGHT = exports.LEFT = exports.RIGHT_RGB = exports.LEFT_RGB = exports.AMBER = exports.GREEN = exports.RED = exports.INK = exports.TRACK = exports.PANEL = exports.SOFT = exports.FAINT = exports.MUTED = exports.FG = exports.BG = void 0;
exports.applyTheme = applyTheme;
exports.T = T;
exports.Hint = Hint;
exports.hash = hash;
exports.App = App;
const jsx_runtime_1 = require("react/jsx-runtime");
// Interface language adapted from govijr/fix-storage (MIT): one monospace
// face, color and weight for hierarchy, no panels, dot-matrix meters.
const pixel_1 = require("@zenbu-labs/pixel");
const react_1 = require("react");
const format_1 = require("../core/format");
const processes_1 = require("../core/processes");
const compare_canvas_1 = require("./compare-canvas");
const theme_1 = require("./theme");
exports.BG = [0, 0, 0];
exports.FG = "#e6e6e6";
exports.MUTED = "#8c8c8c";
exports.FAINT = "#4f4f4f";
exports.SOFT = "#b5b5b5";
exports.PANEL = "#1c1c1c";
exports.TRACK = "#141414";
exports.INK = "#ffffff";
exports.RED = "#f87171";
exports.GREEN = "#4ade80";
exports.AMBER = "#fbbf24";
exports.LEFT_RGB = [34, 211, 238];
exports.RIGHT_RGB = [74, 222, 128];
exports.LEFT = "#22d3ee";
exports.RIGHT = "#4ade80";
function applyTheme(t) {
    (0, theme_1.setTheme)(t);
    const c = (rgb) => (0, exports.rgba)(rgb, 1);
    exports.BG = t.bg;
    exports.FG = c(t.fg);
    exports.MUTED = c(t.muted);
    exports.FAINT = c(t.faint);
    exports.SOFT = c(t.soft);
    exports.PANEL = c(t.panel);
    exports.TRACK = c(t.track);
    exports.INK = c(t.ink);
    exports.RED = c(t.red);
    exports.GREEN = c(t.green);
    exports.AMBER = c(t.amber);
    exports.LEFT = c(exports.LEFT_RGB);
    exports.RIGHT = c(exports.RIGHT_RGB);
}
const rgba = (c, a) => [c[0], c[1], c[2], Math.round(Math.max(0, Math.min(1, a)) * 255)];
exports.rgba = rgba;
const ch = (fs, n) => fs * 0.6 * n;
exports.ch = ch;
function T({ children, fs, color = exports.FG, bold, style, spans, onClick, }) {
    return ((0, jsx_runtime_1.jsx)(pixel_1.Text, { spans: spans, style: {
            fontFamily: "monospace",
            fontSize: fs,
            color,
            fontWeight: bold ? 700 : 400,
            selectable: false,
            wrap: false,
            flexShrink: 0,
            ...(onClick ? { pointerShape: "pointer", hoverColor: exports.FG } : {}),
            ...style,
        }, onClick: onClick, children: children }));
}
function Hint({ k, label, fs, color = exports.MUTED, keyColor = exports.FG, onClick }) {
    return ((0, jsx_runtime_1.jsxs)(pixel_1.Box, { style: { flexShrink: 0, pointerShape: onClick ? "pointer" : "default" }, onClick: onClick, children: [(0, jsx_runtime_1.jsx)(T, { fs: fs, color: keyColor, bold: true, children: k }), (0, jsx_runtime_1.jsx)(T, { fs: fs, color: color, style: onClick ? { hoverColor: exports.FG } : undefined, children: " " + label })] }));
}
function hash(a, b) {
    let h = Math.imul(a + 374761393, 668265263) ^ Math.imul(b + 1274126177, 2246822519);
    h = Math.imul(h ^ (h >>> 13), 3266489917);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function Dots({ fraction, color, count, fs, seed, rows = 1, dim = false }) {
    const dot = Math.max(2, Math.round(fs * 0.26));
    const gap = Math.max(1, Math.round(fs * 0.14));
    const lit = fraction > 0 ? Math.max(1, Math.round(Math.min(1, fraction) * count)) : 0;
    return ((0, jsx_runtime_1.jsx)(pixel_1.Box, { style: { flexDirection: "column", gap, flexShrink: 0, justifyContent: "center" }, children: Array.from({ length: rows }, (_, r) => ((0, jsx_runtime_1.jsx)(pixel_1.Box, { style: { gap }, children: Array.from({ length: count }, (_, i) => {
                const on = i < lit;
                const k = hash(i + seed * 31, r + seed);
                const fill = !on ? exports.PANEL : k > 0.9 && !dim ? exports.INK : (0, exports.rgba)(color, dim ? 0.35 : 0.55 + k * 0.45);
                return (0, jsx_runtime_1.jsx)(pixel_1.Box, { style: { width: dot, height: dot, cornerRadius: dot / 2, background: fill } }, i);
            }) }, r))) }));
}
function ordered(snapshot, swapped) {
    if (!snapshot) {
        return [
            { query: "", procs: [], cpu: 0, mem: 0, rssKb: 0 },
            { query: "", procs: [], cpu: 0, mem: 0, rssKb: 0 },
        ];
    }
    return swapped ? [snapshot.groups[1], snapshot.groups[0]] : snapshot.groups;
}
function meterModel(state) {
    const [left, right] = ordered(state.snapshot, state.swapped);
    const total = left.cpu + right.cpu;
    return {
        segments: [
            { id: "left", color: exports.LEFT_RGB, fraction: total > 0 ? left.cpu / total : 0 },
            { id: "right", color: exports.RIGHT_RGB, fraction: total > 0 ? right.cpu / total : 0 },
        ],
        hover: null,
        scanning: state.loading,
        clearing: null,
    };
}
function CellCompareMeter({ state, fs }) {
    const [left, right] = ordered(state.snapshot, state.swapped);
    const total = left.cpu + right.cpu;
    const lf = total > 0 ? left.cpu / total : 0;
    const rf = total > 0 ? right.cpu / total : 0;
    const rest = Math.max(0, 1 - lf - rf);
    return ((0, jsx_runtime_1.jsxs)(pixel_1.Box, { style: { width: "100%", height: fs * 3.2, flexShrink: 0, alignItems: "center" }, children: [lf > 0 ? (0, jsx_runtime_1.jsx)(pixel_1.Box, { style: { flexGrow: lf, flexBasis: 0, height: fs * 0.45, background: (0, exports.rgba)(exports.LEFT_RGB, 0.9) } }) : null, rf > 0 ? (0, jsx_runtime_1.jsx)(pixel_1.Box, { style: { flexGrow: rf, flexBasis: 0, height: fs * 0.45, background: (0, exports.rgba)(exports.RIGHT_RGB, 0.9) } }) : null, total <= 0 || rest > 0 ? (0, jsx_runtime_1.jsx)(pixel_1.Box, { style: { flexGrow: Math.max(rest, total <= 0 ? 1 : 0), flexBasis: 0, height: fs * 0.45, background: exports.TRACK } }) : null] }));
}
function CompareMeter({ root, store, fs }) {
    const ref = (0, react_1.useRef)(null);
    const rect = (0, pixel_1.useRect)(ref);
    const surface = (0, react_1.useMemo)(() => root.createSurface(), [root]);
    const canvas = (0, react_1.useMemo)(() => new compare_canvas_1.CompareCanvas({ present: (frame) => surface.present(frame) }), [surface]);
    const cell = Math.max(4, Math.round(fs * 0.62));
    const height = (compare_canvas_1.BAR_ROWS + compare_canvas_1.HEADROOM_ROWS) * cell;
    (0, react_1.useEffect)(() => {
        if (rect)
            canvas.resize(rect.width, rect.height, cell);
    }, [canvas, rect?.width, rect?.height, cell]);
    (0, react_1.useEffect)(() => {
        let last = Date.now();
        let idle = 0;
        let previous;
        let previousTheme;
        let moving = true;
        const tick = (now) => {
            const state = store.get();
            if (!moving && state === previous && previousTheme === (0, theme_1.theme)())
                return;
            previous = state;
            previousTheme = (0, theme_1.theme)();
            canvas.setModel(meterModel(state));
            moving = canvas.step((now - last) / 1000);
            last = now;
            idle = moving ? 0 : 3;
        };
        const timer = setInterval(() => {
            if (idle > 0 && --idle > 0)
                return;
            tick(Date.now());
        }, 33);
        return () => clearInterval(timer);
    }, [canvas, store, rect?.width, rect?.height, cell]);
    (0, react_1.useEffect)(() => () => surface.close(), [surface]);
    return (0, jsx_runtime_1.jsx)(pixel_1.Box, { ref: ref, surface: surface, style: { width: "100%", height, flexShrink: 0 } });
}
function Header({ state, fs }) {
    const [left, right] = ordered(state.snapshot, state.swapped);
    const combined = (0, processes_1.combinedUsage)(left, right);
    return ((0, jsx_runtime_1.jsxs)(pixel_1.Box, { style: { justifyContent: "space-between", gap: fs * 2, flexShrink: 0 }, children: [(0, jsx_runtime_1.jsxs)(pixel_1.Box, { style: { flexShrink: 0 }, children: [(0, jsx_runtime_1.jsx)(T, { fs: fs, bold: true, children: "chtop" }), (0, jsx_runtime_1.jsx)(T, { fs: fs, color: exports.FAINT, style: { margin: { left: (0, exports.ch)(fs, 2) } }, children: "compare" }), (0, jsx_runtime_1.jsx)(T, { fs: fs, color: exports.LEFT, bold: true, style: { margin: { left: (0, exports.ch)(fs, 2) } }, children: left.query || "…" }), (0, jsx_runtime_1.jsx)(T, { fs: fs, color: exports.FAINT, style: { margin: { left: (0, exports.ch)(fs, 1), right: (0, exports.ch)(fs, 1) } }, children: "vs" }), (0, jsx_runtime_1.jsx)(T, { fs: fs, color: exports.RIGHT, bold: true, children: right.query || "…" })] }), (0, jsx_runtime_1.jsxs)(pixel_1.Box, { style: { flexShrink: 1, minWidth: 0, justifyContent: "end" }, children: [(0, jsx_runtime_1.jsx)(T, { fs: fs, color: state.paused ? exports.AMBER : state.loading ? exports.MUTED : exports.GREEN, children: state.paused ? "paused" : state.loading ? "sampling" : "live" }), (0, jsx_runtime_1.jsx)(T, { fs: fs, color: exports.FAINT, style: { margin: { left: (0, exports.ch)(fs, 2) } }, children: `${(0, format_1.fmtPct)(combined.cpu)} combined · ${(0, format_1.plural)(combined.procs, "process", "processes")}` })] })] }));
}
function Summary({ state, fs }) {
    const [left, right] = ordered(state.snapshot, state.swapped);
    const cpuMax = Math.max(left.cpu, right.cpu, 0.01);
    return ((0, jsx_runtime_1.jsxs)(pixel_1.Box, { style: { justifyContent: "space-between", flexShrink: 0, gap: fs * 2 }, children: [(0, jsx_runtime_1.jsxs)(pixel_1.Box, { style: { flexShrink: 0, alignItems: "center", gap: fs }, children: [(0, jsx_runtime_1.jsx)(T, { fs: fs, color: exports.LEFT, children: "\u25A0" }), (0, jsx_runtime_1.jsx)(T, { fs: fs, bold: true, children: (0, format_1.fmtPct)(left.cpu) }), (0, jsx_runtime_1.jsx)(T, { fs: fs, color: exports.MUTED, children: "cpu" }), (0, jsx_runtime_1.jsx)(T, { fs: fs, children: (0, format_1.fmtRss)(left.rssKb) }), (0, jsx_runtime_1.jsx)(Dots, { fraction: left.cpu / cpuMax, color: exports.LEFT_RGB, count: 12, fs: fs, seed: 11 })] }), (0, jsx_runtime_1.jsx)(T, { fs: fs, color: exports.MUTED, style: { flexShrink: 1, ellipsis: true }, children: state.snapshot ? (0, processes_1.verdict)(left, right) : "matching processes…" }), (0, jsx_runtime_1.jsxs)(pixel_1.Box, { style: { flexShrink: 0, alignItems: "center", gap: fs }, children: [(0, jsx_runtime_1.jsx)(Dots, { fraction: right.cpu / cpuMax, color: exports.RIGHT_RGB, count: 12, fs: fs, seed: 23 }), (0, jsx_runtime_1.jsx)(T, { fs: fs, bold: true, children: (0, format_1.fmtPct)(right.cpu) }), (0, jsx_runtime_1.jsx)(T, { fs: fs, color: exports.MUTED, children: "cpu" }), (0, jsx_runtime_1.jsx)(T, { fs: fs, children: (0, format_1.fmtRss)(right.rssKb) }), (0, jsx_runtime_1.jsx)(T, { fs: fs, color: exports.RIGHT, children: "\u25A0" })] })] }));
}
function ProcessLine({ row, index, color, fs, maxCpu }) {
    return ((0, jsx_runtime_1.jsxs)(pixel_1.Box, { style: { alignItems: "center", gap: (0, exports.ch)(fs, 2), height: fs * 1.55, flexShrink: 0 }, children: [(0, jsx_runtime_1.jsx)(T, { fs: fs, color: exports.FAINT, style: { width: (0, exports.ch)(fs, 9), justifyContent: "end" }, children: String(row.pid).padStart(7) }), (0, jsx_runtime_1.jsx)(T, { fs: fs, color: row.cpu >= 1 ? exports.FG : exports.MUTED, bold: row.cpu >= 5, style: { width: (0, exports.ch)(fs, 8), justifyContent: "end" }, children: row.cpu.toFixed(1).padStart(5) + "%" }), (0, jsx_runtime_1.jsx)(T, { fs: fs, color: exports.MUTED, style: { width: (0, exports.ch)(fs, 8), justifyContent: "end" }, children: row.mem.toFixed(1).padStart(5) + "%" }), (0, jsx_runtime_1.jsx)(T, { fs: fs, color: exports.MUTED, style: { width: (0, exports.ch)(fs, 9), justifyContent: "end" }, children: (0, format_1.fmtRss)(row.rssKb).padStart(6) }), (0, jsx_runtime_1.jsx)(T, { fs: fs, color: exports.SOFT, style: { flexGrow: 1, flexShrink: 1, minWidth: 0, ellipsis: true }, children: row.name }), (0, jsx_runtime_1.jsx)(Dots, { fraction: row.cpu / Math.max(maxCpu, 0.01), color: color, count: 8, fs: fs, seed: index + row.pid, dim: row.cpu < 0.05 })] }));
}
function AppColumn({ group, other, color, state, fs, side }) {
    const ref = (0, react_1.useRef)(null);
    const rect = (0, pixel_1.useRect)(ref);
    const rowHeight = fs * 1.55;
    const reserved = fs * 10;
    const fit = rect ? Math.max(0, Math.min(state.top, Math.floor((rect.height - reserved) / rowHeight))) : Math.min(state.top, 12);
    const sorted = (0, processes_1.sortProcs)(group.procs, state.sort);
    const rows = sorted.slice(0, sorted.length > 0 ? Math.max(1, fit) : 0);
    const maxCpu = Math.max(0.01, ...group.procs.map((row) => row.cpu));
    const totalCpu = group.cpu + other.cpu;
    const totalMem = group.mem + other.mem;
    return ((0, jsx_runtime_1.jsxs)(pixel_1.Box, { ref: ref, style: {
            flexDirection: "column",
            flexGrow: 1,
            flexBasis: 0,
            minWidth: 0,
            flexShrink: 1,
            background: exports.PANEL,
            cornerRadius: fs * 0.55,
            border: { width: 1, color: exports.TRACK },
            padding: { left: fs * 1.1, right: fs * 1.1, top: fs * 0.65, bottom: fs * 0.75 },
        }, children: [(0, jsx_runtime_1.jsxs)(pixel_1.Box, { style: { alignItems: "center", gap: fs, height: fs * 1.8, flexShrink: 0 }, children: [(0, jsx_runtime_1.jsx)(T, { fs: fs, color: color, children: "\u25A0" }), (0, jsx_runtime_1.jsx)(T, { fs: fs, bold: true, color: exports.FG, style: { flexShrink: 1, ellipsis: true, minWidth: 0 }, children: group.query }), (0, jsx_runtime_1.jsx)(T, { fs: fs, color: exports.FAINT, children: (0, format_1.plural)(group.procs.length, "process", "processes") })] }), (0, jsx_runtime_1.jsxs)(pixel_1.Box, { style: { flexShrink: 0, margin: { bottom: fs * 0.5 } }, children: [(0, jsx_runtime_1.jsx)(T, { fs: fs, bold: true, children: (0, format_1.fmtPct)(group.cpu) }), (0, jsx_runtime_1.jsx)(T, { fs: fs, color: exports.MUTED, style: { margin: { left: (0, exports.ch)(fs, 1), right: (0, exports.ch)(fs, 1) } }, children: "cpu \u00B7" }), (0, jsx_runtime_1.jsx)(T, { fs: fs, children: (0, format_1.fmtPct)(group.mem) }), (0, jsx_runtime_1.jsx)(T, { fs: fs, color: exports.MUTED, style: { margin: { left: (0, exports.ch)(fs, 1), right: (0, exports.ch)(fs, 1) } }, children: "mem \u00B7" }), (0, jsx_runtime_1.jsx)(T, { fs: fs, children: (0, format_1.fmtRss)(group.rssKb) })] }), (0, jsx_runtime_1.jsxs)(pixel_1.Box, { style: { flexShrink: 0, margin: { bottom: fs * 0.35 }, gap: (0, exports.ch)(fs, 2) }, children: [(0, jsx_runtime_1.jsx)(T, { fs: fs, color: exports.FAINT, style: { width: (0, exports.ch)(fs, 9), justifyContent: "end" }, children: "pid" }), (0, jsx_runtime_1.jsx)(T, { fs: fs, color: exports.FAINT, style: { width: (0, exports.ch)(fs, 8), justifyContent: "end" }, children: "cpu" }), (0, jsx_runtime_1.jsx)(T, { fs: fs, color: exports.FAINT, style: { width: (0, exports.ch)(fs, 8), justifyContent: "end" }, children: "mem" }), (0, jsx_runtime_1.jsx)(T, { fs: fs, color: exports.FAINT, style: { width: (0, exports.ch)(fs, 9), justifyContent: "end" }, children: "rss" }), (0, jsx_runtime_1.jsx)(T, { fs: fs, color: exports.FAINT, style: { margin: { left: (0, exports.ch)(fs, 1) } }, children: "process" })] }), rows.map((row, index) => ((0, jsx_runtime_1.jsx)(ProcessLine, { row: row, index: index, color: color, fs: fs, maxCpu: maxCpu }, row.pid))), rows.length === 0 ? (0, jsx_runtime_1.jsx)(T, { fs: fs, color: exports.FAINT, style: { height: fs * 1.6 }, children: "no matching processes" }) : null, sorted.length > rows.length && rows.length > 0 ? (0, jsx_runtime_1.jsx)(T, { fs: fs, color: exports.FAINT, style: { height: fs * 1.45 }, children: `+${sorted.length - rows.length} more` }) : null, (0, jsx_runtime_1.jsx)(pixel_1.Box, { style: { flexGrow: 1 } }), (0, jsx_runtime_1.jsxs)(pixel_1.Box, { style: { flexDirection: "column", gap: fs * 0.25, flexShrink: 0, margin: { top: fs * 0.5 } }, children: [(0, jsx_runtime_1.jsxs)(pixel_1.Box, { style: { alignItems: "center", gap: fs }, children: [(0, jsx_runtime_1.jsx)(T, { fs: fs, color: exports.MUTED, style: { width: (0, exports.ch)(fs, 7) }, children: "share" }), (0, jsx_runtime_1.jsx)(Dots, { fraction: totalCpu > 0 ? group.cpu / totalCpu : 0, color: color, count: 22, fs: fs, seed: side === "left" ? 41 : 43, rows: 2 }), (0, jsx_runtime_1.jsx)(T, { fs: fs, color: exports.FAINT, children: totalCpu > 0 ? `${Math.round((group.cpu / totalCpu) * 100)}% cpu` : "idle" })] }), (0, jsx_runtime_1.jsxs)(pixel_1.Box, { style: { alignItems: "center", gap: fs }, children: [(0, jsx_runtime_1.jsx)(T, { fs: fs, color: exports.MUTED, style: { width: (0, exports.ch)(fs, 7) }, children: "mem" }), (0, jsx_runtime_1.jsx)(Dots, { fraction: totalMem > 0 ? group.mem / totalMem : 0, color: color, count: 22, fs: fs, seed: side === "left" ? 47 : 53 }), (0, jsx_runtime_1.jsx)(T, { fs: fs, color: exports.FAINT, children: totalMem > 0 ? `${Math.round((group.mem / totalMem) * 100)}% of pair` : "none" })] })] })] }));
}
function SplitDots({ left, right, fs, label }) {
    const lv = label === "cpu" ? left.cpu : left.mem;
    const rv = label === "cpu" ? right.cpu : right.mem;
    const total = lv + rv;
    const count = 42;
    const cut = total > 0 ? Math.max(1, Math.round((lv / total) * count)) : 0;
    const dot = Math.max(2, Math.round(fs * 0.26));
    const gap = Math.max(1, Math.round(fs * 0.14));
    return ((0, jsx_runtime_1.jsxs)(pixel_1.Box, { style: { alignItems: "center", gap: fs, flexShrink: 0 }, children: [(0, jsx_runtime_1.jsx)(T, { fs: fs, color: exports.MUTED, style: { width: (0, exports.ch)(fs, 5) }, children: label }), (0, jsx_runtime_1.jsx)(T, { fs: fs, color: exports.LEFT, style: { width: (0, exports.ch)(fs, 9), justifyContent: "end" }, children: (0, format_1.fmtPct)(lv).padStart(6) }), (0, jsx_runtime_1.jsx)(pixel_1.Box, { style: { gap, flexShrink: 0 }, children: Array.from({ length: count }, (_, i) => {
                    const color = i < cut ? exports.LEFT_RGB : exports.RIGHT_RGB;
                    const k = hash(i, label === "cpu" ? 7 : 11);
                    const fill = total <= 0 ? exports.PANEL : k > 0.92 ? exports.INK : (0, exports.rgba)(color, 0.55 + k * 0.45);
                    return (0, jsx_runtime_1.jsx)(pixel_1.Box, { style: { width: dot, height: dot, cornerRadius: dot / 2, background: fill } }, i);
                }) }), (0, jsx_runtime_1.jsx)(T, { fs: fs, color: exports.RIGHT, style: { width: (0, exports.ch)(fs, 9) }, children: (0, format_1.fmtPct)(rv).padStart(6) }), (0, jsx_runtime_1.jsx)(T, { fs: fs, color: exports.FAINT, children: total <= 0 ? "both idle" : `${Math.round((lv / total) * 100)}:${Math.round((rv / total) * 100)}` })] }));
}
function BottomCompare({ state, fs }) {
    const [left, right] = ordered(state.snapshot, state.swapped);
    return ((0, jsx_runtime_1.jsxs)(pixel_1.Box, { style: { flexDirection: "column", gap: fs * 0.35, flexShrink: 0, margin: { top: fs * 0.35 } }, children: [(0, jsx_runtime_1.jsx)(SplitDots, { left: left, right: right, fs: fs, label: "cpu" }), (0, jsx_runtime_1.jsx)(SplitDots, { left: left, right: right, fs: fs, label: "mem" })] }));
}
function Footer({ state, store, fs, quit }) {
    return ((0, jsx_runtime_1.jsxs)(pixel_1.Box, { style: { justifyContent: "space-between", gap: fs * 2, flexShrink: 0, margin: { top: fs * 0.4 } }, children: [(0, jsx_runtime_1.jsx)(T, { fs: fs, color: exports.FAINT, children: `sort ${state.sort} · ${state.updatedAt ? (0, format_1.ago)(Date.now() - state.updatedAt) : "waiting"}${state.paused ? " · paused" : ""}` }), (0, jsx_runtime_1.jsxs)(pixel_1.Box, { style: { gap: (0, exports.ch)(fs, 3), flexShrink: 0 }, children: [(0, jsx_runtime_1.jsx)(Hint, { fs: fs, k: "q", label: "quit", onClick: quit }), (0, jsx_runtime_1.jsx)(Hint, { fs: fs, k: "s", label: "sort", onClick: () => store.toggleSort() }), (0, jsx_runtime_1.jsx)(Hint, { fs: fs, k: "x", label: "swap", onClick: () => store.swap() }), (0, jsx_runtime_1.jsx)(Hint, { fs: fs, k: "space", label: "pause", onClick: () => store.togglePaused() }), (0, jsx_runtime_1.jsx)(Hint, { fs: fs, k: "r", label: "refresh", onClick: () => void store.refresh(true) })] })] }));
}
function App({ root, store, forceTheme, quit }) {
    const colors = (0, pixel_1.useTerminalColors)();
    const themeValue = (0, react_1.useMemo)(() => (0, theme_1.themeFrom)(colors, forceTheme), [colors, forceTheme]);
    applyTheme(themeValue);
    const state = (0, react_1.useSyncExternalStore)((listener) => store.subscribe(listener), () => store.get());
    const info = root.info;
    const cells = info.renderer === "cells";
    const fs = Math.round(info.basePx * 0.85);
    const [left, right] = ordered(state.snapshot, state.swapped);
    const ctx = { state, store, fs };
    return ((0, jsx_runtime_1.jsxs)(pixel_1.Box, { style: {
            flexDirection: "column",
            width: "100%",
            height: "100%",
            padding: { left: fs * 1.4, right: fs * 1.4, top: fs, bottom: fs * 0.9 },
            gap: fs * 0.7,
            background: (0, exports.rgba)(exports.BG, 1),
        }, children: [(0, jsx_runtime_1.jsx)(Header, { ...ctx }), cells ? (0, jsx_runtime_1.jsx)(CellCompareMeter, { state: state, fs: fs }) : (0, jsx_runtime_1.jsx)(CompareMeter, { root: root, store: store, fs: fs }), (0, jsx_runtime_1.jsx)(Summary, { ...ctx }), (0, jsx_runtime_1.jsxs)(pixel_1.Box, { style: { flexGrow: 1, flexShrink: 1, gap: fs * 1.4 }, children: [(0, jsx_runtime_1.jsx)(AppColumn, { group: left, other: right, color: exports.LEFT_RGB, state: state, fs: fs, side: "left" }), (0, jsx_runtime_1.jsx)(AppColumn, { group: right, other: left, color: exports.RIGHT_RGB, state: state, fs: fs, side: "right" })] }), (0, jsx_runtime_1.jsx)(BottomCompare, { ...ctx }), (0, jsx_runtime_1.jsx)(Footer, { ...ctx, quit: quit })] }));
}
