"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.needsExplicitYes = needsExplicitYes;
exports.signalWarnings = signalWarnings;
exports.SignalModal = SignalModal;
const jsx_runtime_1 = require("react/jsx-runtime");
const core_1 = require("@zenbu-labs/pixel/core");
const react_1 = require("react");
const format_1 = require("../../../core/format");
const signals_1 = require("../../../core/signals");
const shared_1 = require("./shared");
/** Destructive signals and batches need an explicit y; Enter alone is too easy to hold down. */
function needsExplicitYes(signal, targets) {
    return signal.destructive || targets.length > 1;
}
function signalWarnings(signal, targets) {
    if (!signal.destructive)
        return [];
    const pids = targets.map((target) => target.pid);
    return [
        ...(pids.includes(1) ? ["PID 1 runs the whole system"] : []),
        ...(pids.includes(process.pid) ? ["this includes chtop itself"] : []),
        ...(signal.name === "SIGKILL" ? ["unsaved work will be lost"] : []),
    ];
}
function SignalModal({ targets, fs, onClose, initialSignal = "SIGTERM", send = signals_1.sendSignal, onSent }) {
    const { fg, soft, muted, faint, red, green, amber } = (0, shared_1.palette)();
    const { ref, rows } = (0, shared_1.useCapacity)(fs);
    const [cursor, setCursor, getCursor] = (0, shared_1.useLive)(() => Math.max(0, signals_1.SIGNALS.findIndex((signal) => signal.name === initialSignal)));
    const [stage, setStage, getStage] = (0, shared_1.useLive)({ at: "pick" });
    const digits = (0, react_1.useRef)({ text: "", at: 0 });
    const signal = signals_1.SIGNALS[cursor];
    const names = new Map(targets.map((target) => [target.pid, target.name]));
    const choose = (index) => {
        if (targets.length === 0)
            return;
        setCursor(index);
        setStage({ at: "confirm" });
    };
    const confirm = () => {
        if (getStage().at !== "confirm")
            return;
        const chosen = signals_1.SIGNALS[getCursor()];
        const result = send(targets.map((target) => target.pid), chosen.name);
        setStage({ at: "done", result, cursor: 0 });
        onSent?.(chosen, result);
    };
    const jump = (digit) => {
        const now = Date.now();
        const text = now - digits.current.at < 1000 ? digits.current.text + digit : digit;
        digits.current = { text, at: now };
        const found = (0, signals_1.findSignal)(text);
        if (found)
            setCursor(signals_1.SIGNALS.indexOf(found));
    };
    (0, shared_1.useModalKeys)((event) => {
        const key = (0, shared_1.keyOf)(event);
        const now = getStage();
        if (now.at === "pick") {
            if (key === "escape" || key === "q")
                return onClose();
            if (key === "enter")
                return event.kind === "press" ? choose(getCursor()) : undefined;
            if (/^\d$/.test(key))
                return jump(key);
            const next = (0, shared_1.moveCursor)(key, getCursor(), signals_1.SIGNALS.length, rows);
            if (next !== null)
                setCursor(next);
            return;
        }
        if (now.at === "confirm") {
            if (key === "escape" || key === "n" || key === "q")
                return setStage({ at: "pick" });
            if (event.kind !== "press")
                return;
            if (key === "y" || (key === "enter" && !needsExplicitYes(signals_1.SIGNALS[getCursor()], targets)))
                confirm();
            return;
        }
        if (key === "escape" || key === "q" || (key === "enter" && event.kind === "press"))
            return onClose();
        const next = (0, shared_1.moveCursor)(key, now.cursor, now.result.results.length, rows);
        if (next !== null)
            setStage({ ...now, cursor: next });
    });
    const frame = { title: "signal", subtitle: (0, shared_1.describeTargets)(targets), fs };
    if (stage.at === "done") {
        const { succeeded, failed } = stage.result;
        return ((0, jsx_runtime_1.jsxs)(shared_1.ModalFrame, { ...frame, status: failed.length > 0 ? `${failed.length} failed` : "sent", statusColor: failed.length > 0 ? red : green, footer: (0, jsx_runtime_1.jsx)(shared_1.Hint, { fs: fs, k: "esc", label: "close", onClick: onClose }), children: [(0, jsx_runtime_1.jsx)(shared_1.T, { fs: fs, color: muted, style: { margin: { bottom: fs * 0.7 } }, children: `${signal.name} sent to ${(0, format_1.plural)(succeeded.length, "process", "processes")}` }), (0, jsx_runtime_1.jsx)(core_1.Box, { ref: ref, style: { flexDirection: "column", flexGrow: 1, flexBasis: 0 }, children: (0, jsx_runtime_1.jsx)(shared_1.Rows, { items: (0, shared_1.sortOutcomes)(stage.result.results), cursor: stage.cursor, rows: rows, fs: fs, empty: "nothing was sent", onMove: (index) => setStage({ ...stage, cursor: index }), render: (entry) => ((0, jsx_runtime_1.jsxs)(jsx_runtime_1.Fragment, { children: [(0, jsx_runtime_1.jsx)(shared_1.T, { fs: fs, color: faint, style: { width: (0, shared_1.ch)(fs, 10) }, children: String(entry.pid) }), (0, jsx_runtime_1.jsx)(shared_1.T, { fs: fs, color: soft, style: { width: (0, shared_1.ch)(fs, 24), ellipsis: true }, children: (0, shared_1.printable)(names.get(entry.pid) ?? "") }), (0, jsx_runtime_1.jsx)(shared_1.T, { fs: fs, color: entry.ok ? green : red, style: { flexShrink: 1, ellipsis: true, margin: { left: (0, shared_1.ch)(fs, 2) } }, children: entry.ok ? "sent" : `${entry.code} ${entry.message}` })] })) }) })] }));
    }
    if (stage.at === "confirm") {
        const explicit = needsExplicitYes(signal, targets);
        const shown = targets.slice(0, Math.max(1, rows - 5));
        return ((0, jsx_runtime_1.jsx)(shared_1.ModalFrame, { ...frame, status: "confirm", statusColor: signal.destructive ? red : amber, footer: (0, jsx_runtime_1.jsxs)(jsx_runtime_1.Fragment, { children: [(0, jsx_runtime_1.jsx)(shared_1.Hint, { fs: fs, k: explicit ? "y" : "y enter", label: "send", onClick: confirm }), (0, jsx_runtime_1.jsx)(shared_1.Hint, { fs: fs, k: "n esc", label: "back", onClick: () => setStage({ at: "pick" }) })] }), children: (0, jsx_runtime_1.jsxs)(core_1.Box, { ref: ref, style: { flexDirection: "column", flexGrow: 1, flexBasis: 0 }, children: [(0, jsx_runtime_1.jsxs)(core_1.Box, { style: { gap: (0, shared_1.ch)(fs, 1), flexShrink: 0, height: (0, shared_1.rowHeight)(fs) }, children: [(0, jsx_runtime_1.jsx)(shared_1.T, { fs: fs, children: "send" }), (0, jsx_runtime_1.jsx)(shared_1.T, { fs: fs, color: signal.destructive ? red : fg, bold: true, children: signal.name }), (0, jsx_runtime_1.jsx)(shared_1.T, { fs: fs, children: `to ${(0, format_1.plural)(targets.length, "process", "processes")}?` })] }), (0, jsx_runtime_1.jsx)(shared_1.T, { fs: fs, color: muted, style: { height: (0, shared_1.rowHeight)(fs) }, children: signal.description }), signalWarnings(signal, targets).map((warning) => (0, jsx_runtime_1.jsx)(shared_1.T, { fs: fs, color: amber, style: { height: (0, shared_1.rowHeight)(fs) }, children: warning }, warning)), (0, jsx_runtime_1.jsxs)(core_1.Box, { style: { flexDirection: "column", flexShrink: 0, margin: { top: fs * 0.7 } }, children: [shown.map((target) => ((0, jsx_runtime_1.jsxs)(core_1.Box, { style: { height: (0, shared_1.rowHeight)(fs), flexShrink: 0 }, children: [(0, jsx_runtime_1.jsx)(shared_1.T, { fs: fs, color: faint, style: { width: (0, shared_1.ch)(fs, 10) }, children: String(target.pid) }), (0, jsx_runtime_1.jsx)(shared_1.T, { fs: fs, color: soft, children: (0, shared_1.printable)(target.name) })] }, target.pid))), targets.length > shown.length ? (0, jsx_runtime_1.jsx)(shared_1.T, { fs: fs, color: faint, children: `+${targets.length - shown.length} more` }) : null] })] }) }));
    }
    return ((0, jsx_runtime_1.jsx)(shared_1.ModalFrame, { ...frame, status: targets.length > 0 ? (0, shared_1.position)(cursor, signals_1.SIGNALS.length) : "no process selected", footer: (0, jsx_runtime_1.jsxs)(jsx_runtime_1.Fragment, { children: [(0, jsx_runtime_1.jsx)(shared_1.Hint, { fs: fs, k: "enter", label: "choose", onClick: () => choose(cursor) }), (0, jsx_runtime_1.jsx)(shared_1.Hint, { fs: fs, k: "\u2191\u2193", label: "move" }), (0, jsx_runtime_1.jsx)(shared_1.Hint, { fs: fs, k: "0-9", label: "jump to number" }), (0, jsx_runtime_1.jsx)(shared_1.Hint, { fs: fs, k: "esc", label: "cancel", onClick: onClose })] }), children: (0, jsx_runtime_1.jsx)(core_1.Box, { ref: ref, style: { flexDirection: "column", flexGrow: 1, flexBasis: 0 }, children: (0, jsx_runtime_1.jsx)(shared_1.Rows, { items: signals_1.SIGNALS, cursor: cursor, rows: rows, fs: fs, empty: "no signals", onSelect: choose, onMove: setCursor, render: (item, _index, selected) => ((0, jsx_runtime_1.jsxs)(jsx_runtime_1.Fragment, { children: [(0, jsx_runtime_1.jsx)(shared_1.T, { fs: fs, color: faint, style: { width: (0, shared_1.ch)(fs, 5) }, children: String(item.number).padStart(2) }), (0, jsx_runtime_1.jsx)(shared_1.T, { fs: fs, color: selected ? fg : soft, bold: selected, style: { width: (0, shared_1.ch)(fs, 14) }, children: item.name }), (0, jsx_runtime_1.jsx)(shared_1.T, { fs: fs, color: selected ? soft : muted, children: item.description })] })) }) }) }));
}
