"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.isModalOpen = exports.rowHeight = exports.ch = exports.rgba = void 0;
exports.setModalAccent = setModalAccent;
exports.accentRgb = accentRgb;
exports.palette = palette;
exports.dispatchModalKey = dispatchModalKey;
exports.useModalKeys = useModalKeys;
exports.keyOf = keyOf;
exports.useLive = useLive;
exports.moveCursor = moveCursor;
exports.windowStart = windowStart;
exports.printable = printable;
exports.wrapText = wrapText;
exports.T = T;
exports.Hint = Hint;
exports.DotGrid = DotGrid;
exports.Tabs = Tabs;
exports.useCapacity = useCapacity;
exports.Rows = Rows;
exports.position = position;
exports.ModalFrame = ModalFrame;
exports.describeTargets = describeTargets;
exports.sortOutcomes = sortOutcomes;
const jsx_runtime_1 = require("react/jsx-runtime");
// The fix-storage look for full-screen overlays: one monospace face, color and
// weight for hierarchy, no panels or borders, dot-matrix meters, sparse hints.
// pixel/core holds the same components as the main entry without loading Electron,
// so the modals also render under plain node in tests.
const core_1 = require("@zenbu-labs/pixel/core");
const react_1 = require("react");
const theme_1 = require("../../theme");
const CYAN = [34, 211, 238];
let accent = "cyan";
/** Follows the theme.accent setting; call it where the root applies its theme. */
function setModalAccent(next) {
    accent = next;
}
function accentRgb() {
    const t = (0, theme_1.theme)();
    return accent === "cyan" ? CYAN : accent === "mono" ? t.fg : t[accent];
}
const rgba = (c, a) => [c[0], c[1], c[2], Math.round(Math.max(0, Math.min(1, a)) * 255)];
exports.rgba = rgba;
const ch = (fs, n) => fs * 0.6 * n;
exports.ch = ch;
const rowHeight = (fs) => fs * 1.55;
exports.rowHeight = rowHeight;
/** Read during render, after the app root has applied its theme. */
function palette() {
    const t = (0, theme_1.theme)();
    return {
        bg: (0, exports.rgba)(t.bg, 1),
        fg: (0, exports.rgba)(t.fg, 1),
        muted: (0, exports.rgba)(t.muted, 1),
        faint: (0, exports.rgba)(t.faint, 1),
        soft: (0, exports.rgba)(t.soft, 1),
        panel: (0, exports.rgba)(t.panel, 1),
        ink: (0, exports.rgba)(t.ink, 1),
        red: (0, exports.rgba)(t.red, 1),
        green: (0, exports.rgba)(t.green, 1),
        amber: (0, exports.rgba)(t.amber, 1),
        accent: (0, exports.rgba)(accentRgb(), 1),
    };
}
const open = [];
/**
 * Call this first in the root's onKey. The top modal takes every key while one
 * is open, so the screen behind it never reacts; ctrl-c still reaches the app.
 */
function dispatchModalKey(event) {
    const top = open[open.length - 1];
    if (!top)
        return false;
    const { ctrl, alt, super: meta } = event.mods;
    if (ctrl && event.key === "c")
        return false;
    if (event.kind !== "release" && !ctrl && !alt && !meta)
        top.current(event);
    return true;
}
const isModalOpen = () => open.length > 0;
exports.isModalOpen = isModalOpen;
function useModalKeys(handler) {
    const ref = (0, react_1.useRef)(handler);
    ref.current = handler;
    (0, react_1.useLayoutEffect)(() => {
        open.push(ref);
        return () => void open.splice(open.indexOf(ref), 1);
    }, []);
}
/** The character a key types, or its name: "?" rather than shift with "/". */
function keyOf(event) {
    if (event.key === "space" || event.key === " ")
        return "space";
    if (event.text && [...event.text].length === 1 && event.text >= " " && event.text !== "\x7f")
        return event.text;
    return event.key.length === 1 && event.mods.shift ? event.key.toUpperCase() : event.key;
}
/** State whose latest value is readable at once, for keys that arrive before a render. */
function useLive(initial) {
    const [value, setValue] = (0, react_1.useState)(initial);
    const ref = (0, react_1.useRef)(value);
    const set = (0, react_1.useCallback)((next) => {
        ref.current = next;
        setValue(() => next);
    }, []);
    const get = (0, react_1.useCallback)(() => ref.current, []);
    return [value, set, get];
}
/** The new cursor for a movement key, or null when the key does not move. */
function moveCursor(key, cursor, count, page) {
    const to = (next) => Math.max(0, Math.min(count - 1, next));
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
function windowStart(cursor, count, rows) {
    return Math.max(0, Math.min(count - rows, cursor - Math.floor(rows / 2)));
}
/** Control characters would break the row, so they show as symbols. */
function printable(text) {
    return text.replace(/\r?\n/g, "↵").replace(/\t/g, " ").replace(/[\x00-\x1f\x7f-\x9f]/g, "·");
}
function wrapText(text, width) {
    const chars = [...printable(text)];
    const size = Math.max(1, Math.floor(width));
    const lines = [];
    for (let i = 0; i < chars.length; i += size)
        lines.push(chars.slice(i, i + size).join(""));
    return lines.length > 0 ? lines : [""];
}
function T({ children, fs, color, bold, style, onClick }) {
    const { fg } = palette();
    return ((0, jsx_runtime_1.jsx)(core_1.Text, { style: {
            fontFamily: "monospace",
            fontSize: fs,
            color: color ?? fg,
            fontWeight: bold ? 700 : 400,
            selectable: false,
            wrap: false,
            flexShrink: 0,
            ...(onClick ? { pointerShape: "pointer", hoverColor: fg } : {}),
            ...style,
        }, onClick: onClick, children: children }));
}
function Hint({ k, label, fs, onClick }) {
    const { fg, muted } = palette();
    return ((0, jsx_runtime_1.jsxs)(core_1.Box, { style: { flexShrink: 0, pointerShape: onClick ? "pointer" : "default" }, onClick: onClick, children: [(0, jsx_runtime_1.jsx)(T, { fs: fs, bold: true, children: k }), (0, jsx_runtime_1.jsx)(T, { fs: fs, color: muted, style: onClick ? { hoverColor: fg } : undefined, children: " " + label })] }));
}
function hash(a, b) {
    let h = Math.imul(a + 374761393, 668265263) ^ Math.imul(b + 1274126177, 2246822519);
    h = Math.imul(h ^ (h >>> 13), 3266489917);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
/** A dot matrix; lit decides each dot by column and by row from the bottom. */
function DotGrid({ columns, rows, color, fs, seed, lit }) {
    const { panel, ink } = palette();
    const dot = Math.max(2, Math.round(fs * 0.26));
    const gap = Math.max(1, Math.round(fs * 0.14));
    return ((0, jsx_runtime_1.jsx)(core_1.Box, { style: { flexDirection: "column", gap, flexShrink: 0, justifyContent: "center" }, children: Array.from({ length: rows }, (_, r) => ((0, jsx_runtime_1.jsx)(core_1.Box, { style: { gap }, children: Array.from({ length: columns }, (_, i) => {
                const k = hash(i + seed * 31, r + seed);
                const fill = !lit(i, rows - 1 - r) ? panel : k > 0.9 ? ink : (0, exports.rgba)(color, 0.55 + k * 0.45);
                return (0, jsx_runtime_1.jsx)(core_1.Box, { style: { width: dot, height: dot, cornerRadius: dot / 2, background: fill } }, i);
            }) }, r))) }));
}
function Tabs({ tabs, active, fs, onSelect }) {
    const { fg, muted, accent } = palette();
    return ((0, jsx_runtime_1.jsx)(core_1.Box, { style: { gap: (0, exports.ch)(fs, 3), flexShrink: 0 }, children: tabs.map((tab) => ((0, jsx_runtime_1.jsxs)(core_1.Box, { style: { flexShrink: 0, pointerShape: "pointer" }, onClick: () => onSelect(tab.id), children: [(0, jsx_runtime_1.jsx)(T, { fs: fs, color: tab.id === active ? accent : muted, bold: tab.id === active, style: { hoverColor: fg }, children: tab.label }), tab.k ? (0, jsx_runtime_1.jsx)(T, { fs: fs, color: muted, children: " " + tab.k }) : null] }, tab.id))) }));
}
const FALLBACK_ROWS = 16;
const FALLBACK_COLUMNS = 80;
/** How many text rows and characters fit in a measured box. */
function useCapacity(fs) {
    const ref = (0, react_1.useRef)(null);
    const rect = (0, core_1.useRect)(ref);
    return {
        ref,
        rows: rect && rect.height > 0 ? Math.max(1, Math.floor(rect.height / (0, exports.rowHeight)(fs))) : FALLBACK_ROWS,
        columns: rect && rect.width > 0 ? Math.max(20, Math.floor(rect.width / (0, exports.ch)(fs, 1))) : FALLBACK_COLUMNS,
    };
}
/** The visible slice of a list, with the selected row marked. */
function Rows({ items, cursor, rows, fs, empty, onSelect, onMove, render, }) {
    const { faint, accent } = palette();
    const start = windowStart(cursor, items.length, rows);
    if (items.length === 0)
        return (0, jsx_runtime_1.jsx)(T, { fs: fs, color: faint, children: empty });
    return ((0, jsx_runtime_1.jsx)(core_1.Box, { style: { flexDirection: "column", flexShrink: 0 }, onWheel: onMove ? (event) => event.deltaY !== 0 && onMove(Math.max(0, Math.min(items.length - 1, cursor + (event.deltaY > 0 ? 1 : -1)))) : undefined, children: items.slice(start, start + rows).map((item, offset) => {
            const index = start + offset;
            const selected = index === cursor;
            return ((0, jsx_runtime_1.jsxs)(core_1.Box, { style: { alignItems: "center", height: (0, exports.rowHeight)(fs), flexShrink: 0, pointerShape: onSelect ? "pointer" : "default" }, onClick: onSelect ? () => onSelect(index) : undefined, children: [(0, jsx_runtime_1.jsx)(T, { fs: fs, color: accent, style: { width: (0, exports.ch)(fs, 2) }, children: selected ? "›" : " " }), render(item, index, selected)] }, index));
        }) }));
}
function position(cursor, count) {
    return count > 0 ? `${cursor + 1} of ${count}` : "";
}
/** The full-screen surface every modal sits on. Its parent must fill the screen. */
function ModalFrame({ title, subtitle, status, statusColor, fs, tabs, children, footer }) {
    const { bg, muted, faint } = palette();
    return ((0, jsx_runtime_1.jsxs)(core_1.Box, { modal: true, style: {
            position: "absolute",
            inset: { left: 0, right: 0, top: 0, bottom: 0 },
            flexDirection: "column",
            padding: { left: fs * 1.4, right: fs * 1.4, top: fs, bottom: fs * 0.9 },
            gap: fs * 0.7,
            background: bg,
        }, children: [(0, jsx_runtime_1.jsxs)(core_1.Box, { style: { justifyContent: "space-between", gap: fs * 2, flexShrink: 0 }, children: [(0, jsx_runtime_1.jsxs)(core_1.Box, { style: { flexShrink: 1, minWidth: 0 }, children: [(0, jsx_runtime_1.jsx)(T, { fs: fs, bold: true, children: "chtop" }), (0, jsx_runtime_1.jsx)(T, { fs: fs, color: faint, style: { margin: { left: (0, exports.ch)(fs, 2) } }, children: title }), subtitle ? (0, jsx_runtime_1.jsx)(T, { fs: fs, bold: true, style: { margin: { left: (0, exports.ch)(fs, 2) }, flexShrink: 1, ellipsis: true }, children: printable(subtitle) }) : null] }), status ? (0, jsx_runtime_1.jsx)(T, { fs: fs, color: statusColor ?? muted, children: status }) : null] }), tabs, (0, jsx_runtime_1.jsx)(core_1.Box, { style: { flexDirection: "column", flexGrow: 1, flexShrink: 1, flexBasis: 0, overflow: "hidden" }, children: children }), (0, jsx_runtime_1.jsx)(core_1.Box, { style: { gap: (0, exports.ch)(fs, 3), flexShrink: 0 }, children: footer })] }));
}
function describeTargets(targets) {
    if (targets.length === 1)
        return `${targets[0].name} ${targets[0].pid}`;
    return `${targets.length} processes`;
}
/** Per-PID outcomes, failures first because they need attention. */
function sortOutcomes(results) {
    return [...results].sort((a, b) => Number(a.ok) - Number(b.ok));
}
