"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.adjustNice = adjustNice;
exports.niceMeaning = niceMeaning;
exports.ReniceModal = ReniceModal;
const jsx_runtime_1 = require("react/jsx-runtime");
const core_1 = require("@zenbu-labs/pixel/core");
const format_1 = require("../../../core/format");
const signals_1 = require("../../../core/signals");
const theme_1 = require("../../theme");
const shared_1 = require("./shared");
const STEPS = { right: 1, "+": 1, "=": 1, f8: 1, left: -1, "-": -1, f7: -1, ">": 5, "<": -5 };
/** The value after a key, or null when the key does not adjust it. */
function adjustNice(key, nice) {
    if (key === "0")
        return 0;
    return key in STEPS ? (0, signals_1.clampNice)(nice + STEPS[key]) : null;
}
function niceMeaning(nice) {
    if (nice === 0)
        return "normal priority";
    if (nice < 0)
        return nice <= -10 ? "much higher priority" : "higher priority";
    return nice >= 10 ? "runs mostly when the system is idle" : "lower priority";
}
const pidsOf = (targets) => targets.map((target) => target.pid);
const niceOf = (result) => new Map(result.succeeded.map((entry) => [entry.pid, entry.nice]));
function ReniceModal({ targets, fs, onClose, initialNice, read = signals_1.readNice, apply = signals_1.renice, onApplied }) {
    const { fg, soft, muted, faint, red, green, amber } = (0, shared_1.palette)();
    const { ref, rows } = (0, shared_1.useCapacity)(fs);
    const [current, setCurrent] = (0, shared_1.useLive)(() => niceOf(read(pidsOf(targets))));
    const [nice, setNice, getNice] = (0, shared_1.useLive)(() => (0, signals_1.clampNice)(initialNice ?? [...current.values()][0] ?? 0));
    const [result, setResult, getResult] = (0, shared_1.useLive)(null);
    const [cursor, setCursor, getCursor] = (0, shared_1.useLive)(0);
    const change = (value) => {
        setNice((0, signals_1.clampNice)(value));
        setResult(null);
    };
    const commit = () => {
        if (targets.length === 0)
            return;
        if (getResult()?.failed.length === 0)
            return onClose();
        const value = getNice();
        const next = apply(pidsOf(targets), value);
        setResult(next);
        setCurrent(new Map([...current, ...next.succeeded.map((entry) => [entry.pid, entry.nice])]));
        onApplied?.(value, next);
    };
    (0, shared_1.useModalKeys)((event) => {
        const key = (0, shared_1.keyOf)(event);
        if (key === "escape" || key === "q")
            return onClose();
        if (key === "enter")
            return event.kind === "press" ? commit() : undefined;
        const adjusted = adjustNice(key, getNice());
        if (adjusted !== null)
            return change(adjusted);
        const next = (0, shared_1.moveCursor)(key, getCursor(), targets.length, rows);
        if (next !== null)
            setCursor(next);
    });
    const outcomes = new Map(result?.results.map((entry) => [entry.pid, entry]));
    const raises = [...current.values()].some((value) => nice < value);
    const failed = result?.failed.length ?? 0;
    const color = nice < 0 ? (0, theme_1.theme)().amber : (0, shared_1.accentRgb)();
    const outcomeOf = (target) => outcomes.get(target.pid);
    return ((0, jsx_runtime_1.jsxs)(shared_1.ModalFrame, { title: "renice", subtitle: (0, shared_1.describeTargets)(targets), fs: fs, status: targets.length === 0 ? "no process selected" : result ? (failed > 0 ? `${failed} failed` : "applied") : undefined, statusColor: failed > 0 ? red : result ? green : muted, footer: (0, jsx_runtime_1.jsxs)(jsx_runtime_1.Fragment, { children: [(0, jsx_runtime_1.jsx)(shared_1.Hint, { fs: fs, k: "enter", label: result ? (failed > 0 ? "retry" : "close") : "apply", onClick: commit }), (0, jsx_runtime_1.jsx)(shared_1.Hint, { fs: fs, k: "\u2190\u2192", label: "adjust" }), (0, jsx_runtime_1.jsx)(shared_1.Hint, { fs: fs, k: "< >", label: "by five" }), (0, jsx_runtime_1.jsx)(shared_1.Hint, { fs: fs, k: "0", label: "normal", onClick: () => change(0) }), (0, jsx_runtime_1.jsx)(shared_1.Hint, { fs: fs, k: "esc", label: result ? "close" : "cancel", onClick: onClose })] }), children: [(0, jsx_runtime_1.jsxs)(core_1.Box, { style: { alignItems: "center", gap: (0, shared_1.ch)(fs, 2), flexShrink: 0 }, children: [(0, jsx_runtime_1.jsx)(shared_1.T, { fs: fs, color: muted, children: "nice" }), (0, jsx_runtime_1.jsx)(shared_1.T, { fs: fs, bold: true, style: { width: (0, shared_1.ch)(fs, 4) }, children: String(nice).padStart(3) }), (0, jsx_runtime_1.jsx)(shared_1.T, { fs: fs, color: faint, children: String(signals_1.NICE_MIN) }), (0, jsx_runtime_1.jsx)(shared_1.DotGrid, { columns: signals_1.NICE_MAX - signals_1.NICE_MIN + 1, rows: 2, color: color, fs: fs, seed: 17, lit: (column) => column <= nice - signals_1.NICE_MIN }), (0, jsx_runtime_1.jsx)(shared_1.T, { fs: fs, color: faint, children: String(signals_1.NICE_MAX) })] }), (0, jsx_runtime_1.jsx)(shared_1.T, { fs: fs, color: muted, style: { margin: { top: fs * 0.5 } }, children: niceMeaning(nice) }), (0, jsx_runtime_1.jsx)(shared_1.T, { fs: fs, color: amber, style: { margin: { top: fs * 0.25, bottom: fs * 0.7 } }, children: raises && !result && process.getuid?.() !== 0 ? "lowering a nice value usually needs root" : " " }), (0, jsx_runtime_1.jsx)(core_1.Box, { ref: ref, style: { flexDirection: "column", flexGrow: 1, flexBasis: 0 }, children: (0, jsx_runtime_1.jsx)(shared_1.Rows, { items: targets, cursor: cursor, rows: rows, fs: fs, empty: "select a process first", onMove: setCursor, render: (target, _index, selected) => {
                        const outcome = outcomeOf(target);
                        const now = current.get(target.pid);
                        const text = outcome ? (outcome.ok ? `${outcome.previous} → ${outcome.nice}` : `${outcome.code} ${outcome.message}`) : now === undefined ? "nice value unreadable" : now === nice ? `${now}` : `${now} → ${nice}`;
                        return ((0, jsx_runtime_1.jsxs)(jsx_runtime_1.Fragment, { children: [(0, jsx_runtime_1.jsx)(shared_1.T, { fs: fs, color: faint, style: { width: (0, shared_1.ch)(fs, 10) }, children: String(target.pid) }), (0, jsx_runtime_1.jsx)(shared_1.T, { fs: fs, color: selected ? fg : soft, style: { width: (0, shared_1.ch)(fs, 24), ellipsis: true }, children: (0, shared_1.printable)(target.name) }), (0, jsx_runtime_1.jsx)(shared_1.T, { fs: fs, color: outcome ? (outcome.ok ? green : red) : muted, style: { flexShrink: 1, ellipsis: true, margin: { left: (0, shared_1.ch)(fs, 2) } }, children: text })] }));
                    } }) }), targets.length > 1 ? (0, jsx_runtime_1.jsx)(shared_1.T, { fs: fs, color: faint, children: `sets the same value on all ${(0, format_1.plural)(targets.length, "process", "processes")}` }) : null] }));
}
