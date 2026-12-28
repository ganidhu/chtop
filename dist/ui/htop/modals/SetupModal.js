"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.stepRefresh = stepRefresh;
exports.displayRows = displayRows;
exports.meterRows = meterRows;
exports.editMeters = editMeters;
exports.SetupModal = SetupModal;
const jsx_runtime_1 = require("react/jsx-runtime");
const core_1 = require("@zenbu-labs/pixel/core");
const config_1 = require("../../../core/config");
const shared_1 = require("./shared");
const SECTIONS = [
    { id: "columns", label: "columns" },
    { id: "meters", label: "meters" },
    { id: "display", label: "display" },
];
const COLUMN_LABELS = {
    pid: "process id",
    ppid: "parent process id",
    user: "owner",
    priority: "kernel priority",
    nice: "nice value",
    virt: "virtual memory",
    res: "resident memory",
    shr: "shared memory",
    state: "process state",
    cpu: "CPU percent",
    mem: "memory percent",
    time: "CPU time used",
    threads: "thread count",
    started: "start time",
    command: "command line",
};
const METER_LABELS = {
    cpus: "every CPU core",
    cpu: "CPU average",
    memory: "memory",
    swap: "swap",
    tasks: "tasks and threads",
    load: "load average",
    uptime: "uptime",
    clock: "clock",
    hostname: "host name",
    battery: "battery",
    disk: "disk IO",
    network: "network IO",
};
const TOGGLES = [
    ["treeView", "tree view"],
    ["hideKernelThreads", "hide kernel threads"],
    ["hideUserlandThreads", "hide user threads"],
    ["showThreadNames", "show thread names"],
    ["showProgramPath", "show program path"],
    ["highlightBasename", "highlight program name"],
    ["highlightLargeNumbers", "highlight large numbers"],
    ["highlightThreads", "highlight threads"],
    ["highlightNewProcesses", "highlight new processes"],
    ["shadowOtherUsers", "dim other users' processes"],
];
const cycle = (list, value, step) => list[(list.indexOf(value) + step + list.length) % list.length];
/** Refresh steps grow with the interval: 200ms to 1s by 100ms, then by 500ms, then by 5s. */
function stepRefresh(ms, step) {
    const edge = step > 0 ? ms : ms - 1;
    return (0, config_1.clampRefresh)(ms + step * (edge < 1000 ? 100 : edge < 10_000 ? 500 : 5000));
}
function displayRows(config) {
    return [
        ...TOGGLES.map(([key, label]) => ({
            id: key,
            label,
            value: config.display[key] ? "on" : "off",
            on: config.display[key],
            change: (from) => ({ ...from, display: { ...from.display, [key]: !from.display[key] } }),
        })),
        { id: "sort", label: "sort by", value: config.sort.column, change: (from, step) => ({ ...from, sort: { ...from.sort, column: cycle(config_1.COLUMN_IDS, from.sort.column, step) } }) },
        { id: "order", label: "sort order", value: config.sort.descending ? "largest first" : "smallest first", change: (from) => ({ ...from, sort: { ...from.sort, descending: !from.sort.descending } }) },
        { id: "theme", label: "theme", value: config.theme.mode === "auto" ? "follow terminal" : config.theme.mode, change: (from, step) => ({ ...from, theme: { ...from.theme, mode: cycle(config_1.THEME_MODES, from.theme.mode, step) } }) },
        { id: "accent", label: "accent color", value: config.theme.accent, change: (from, step) => ({ ...from, theme: { ...from.theme, accent: cycle(config_1.ACCENTS, from.theme.accent, step) } }) },
        { id: "refresh", label: "refresh every", value: `${config.refreshMs / 1000}s`, change: (from, step) => ({ ...from, refreshMs: stepRefresh(from.refreshMs, step) }) },
    ];
}
function meterRows(config) {
    return ["left", "right"].flatMap((side) => [...config.meters[side].map((meter, index) => ({ side, index, meter })), { side, index: config.meters[side].length, meter: null }]);
}
/** One edit to the selected meter row, with the cursor following the meter. */
function editMeters(config, cursor, action) {
    const row = meterRows(config)[cursor];
    const same = { config, cursor };
    if (!row)
        return same;
    const { side, index, meter } = row;
    const list = config.meters[side];
    const cursorOf = (next, at, position) => (at === "left" ? position : next.meters.left.length + 1 + position);
    if (action === "add") {
        if (!(0, config_1.canAddMeter)(config, side))
            return same;
        const used = [...config.meters.left, ...config.meters.right].map((entry) => entry.type);
        const type = config_1.METER_TYPES.find((entry) => !used.includes(entry)) ?? "cpu";
        const next = (0, config_1.setMeters)(config, side, [...list.slice(0, index), { type, style: "text" }, ...list.slice(index)]);
        return { config: next, cursor };
    }
    if (!meter)
        return same;
    const replace = (value) => ({ config: (0, config_1.setMeters)(config, side, list.map((entry, i) => (i === index ? value : entry))), cursor });
    switch (action) {
        case "remove":
            return { config: (0, config_1.setMeters)(config, side, list.filter((_, i) => i !== index)), cursor };
        case "up":
        case "down": {
            const to = index + (action === "up" ? -1 : 1);
            if (to < 0 || to >= list.length)
                return same;
            return { config: (0, config_1.setMeters)(config, side, (0, config_1.moveItem)(list, index, to - index)), cursor: cursor + to - index };
        }
        case "side": {
            const other = side === "left" ? "right" : "left";
            if (!(0, config_1.canAddMeter)(config, other))
                return same;
            const removed = (0, config_1.setMeters)(config, side, list.filter((_, i) => i !== index));
            const next = (0, config_1.setMeters)(removed, other, [...removed.meters[other], meter]);
            return { config: next, cursor: cursorOf(next, other, next.meters[other].length - 1) };
        }
        case "type":
            return replace({ ...meter, type: cycle(config_1.METER_TYPES, meter.type, 1) });
        case "type-back":
            return replace({ ...meter, type: cycle(config_1.METER_TYPES, meter.type, -1) });
        case "style":
            return replace({ ...meter, style: cycle(config_1.METER_STYLES, meter.style, 1) });
    }
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
function SetupModal({ config, fs, onClose, path = (0, config_1.defaultConfigPath)(), initialSection = "columns", onChange, onSaved, issues = [], save = config_1.saveConfig }) {
    const { fg, soft, muted, faint, red, green, amber, accent } = (0, shared_1.palette)();
    const { ref, rows } = (0, shared_1.useCapacity)(fs);
    const [saved, setSaved, getSaved] = (0, shared_1.useLive)(config);
    const [draft, setDraft, getDraft] = (0, shared_1.useLive)(config);
    const [section, setSection, getSection] = (0, shared_1.useLive)(initialSection);
    const [cursor, setCursor, getCursor] = (0, shared_1.useLive)(0);
    const [leaving, setLeaving, getLeaving] = (0, shared_1.useLive)(false);
    const [notice, setNotice] = (0, shared_1.useLive)(issues.length > 0 ? { text: `ignored in the config file: ${issues[0]}${issues.length > 1 ? `, and ${issues.length - 1} more` : ""}`, tone: "ask" } : null);
    const countOf = (from, at) => (at === "columns" ? from.columns.length : at === "meters" ? meterRows(from).length : displayRows(from).length);
    const edit = (next, at = getCursor()) => {
        setCursor(at);
        if (same(next, getDraft()))
            return;
        setDraft(next);
        setNotice(null);
        onChange?.(next);
    };
    const show = (next) => {
        setSection(next);
        setCursor(0);
    };
    const write = () => {
        const result = save(getDraft(), path);
        if (!result.ok) {
            setNotice({ text: `not saved: ${result.message}`, tone: "bad" });
            return false;
        }
        setSaved(getDraft());
        setNotice({ text: `saved to ${result.path}`, tone: "good" });
        onSaved?.(getDraft());
        return true;
    };
    const leave = () => (same(getDraft(), getSaved()) ? onClose() : setLeaving(true));
    const discard = () => {
        onChange?.(getSaved());
        onClose();
    };
    const reset = () => {
        edit((0, config_1.defaultConfig)(), 0);
        setNotice({ text: "defaults restored, save to keep them", tone: "ask" });
    };
    const activate = (index, step = 1) => {
        const from = getDraft();
        const at = getSection();
        if (at === "columns") {
            const column = from.columns[index];
            const next = (0, config_1.toggleColumn)(from, column.id);
            edit(next, index);
            if (next === from)
                setNotice({ text: "at least one column has to stay visible", tone: "bad" });
        }
        else if (at === "meters") {
            const next = editMeters(from, index, meterRows(from)[index]?.meter ? "style" : "add");
            edit(next.config, next.cursor);
        }
        else
            edit(displayRows(from)[index].change(from, step), index);
    };
    const move = (delta) => {
        const from = getDraft();
        const index = getCursor();
        if (getSection() === "columns") {
            const to = index + delta;
            if (to >= 0 && to < from.columns.length)
                edit((0, config_1.moveColumn)(from, from.columns[index].id, delta), to);
        }
        else if (getSection() === "meters") {
            const next = editMeters(from, index, delta < 0 ? "up" : "down");
            edit(next.config, next.cursor);
        }
    };
    (0, shared_1.useModalKeys)((event) => {
        const key = (0, shared_1.keyOf)(event);
        if (getLeaving()) {
            if (key === "s")
                return write() ? onClose() : setLeaving(false);
            if (key === "d")
                return discard();
            if (key === "escape" || key === "n")
                setLeaving(false);
            return;
        }
        const at = getSection();
        if (key === "escape" || key === "q")
            return leave();
        if (key === "s" || key === "f10")
            return void write();
        if (key === "R")
            return reset();
        if (key === "tab")
            return show(cycle(SECTIONS.map((entry) => entry.id), at, event.mods.shift ? -1 : 1));
        if (key === "space" || key === "enter")
            return activate(getCursor());
        if ((key === "up" && event.mods.shift) || key === "[" || key === "f7")
            return move(-1);
        if ((key === "down" && event.mods.shift) || key === "]" || key === "f8")
            return move(1);
        if (key === "left" || key === "right" || key === "-" || key === "+" || key === "=") {
            const step = key === "left" || key === "-" ? -1 : 1;
            if (at === "display")
                return activate(getCursor(), step);
            if (at === "meters")
                return edit(editMeters(getDraft(), getCursor(), step > 0 ? "type" : "type-back").config);
            return show(cycle(SECTIONS.map((entry) => entry.id), at, step));
        }
        if (at === "meters") {
            const action = { a: "add", d: "remove", delete: "remove", m: "side" }[key];
            if (action) {
                const next = editMeters(getDraft(), getCursor(), action);
                return edit(next.config, next.cursor);
            }
        }
        const next = (0, shared_1.moveCursor)(key, getCursor(), countOf(getDraft(), at), rows);
        if (next !== null)
            setCursor(next);
    });
    const dirty = !same(draft, saved);
    const listing = { cursor, rows: Math.max(1, rows), fs, onSelect: activate, onMove: setCursor };
    const mark = (on) => (0, jsx_runtime_1.jsx)(shared_1.T, { fs: fs, color: on ? accent : faint, style: { width: (0, shared_1.ch)(fs, 3) }, children: on ? "●" : "○" });
    return ((0, jsx_runtime_1.jsxs)(shared_1.ModalFrame, { title: "setup", fs: fs, status: dirty ? "unsaved" : (0, shared_1.position)(cursor, countOf(draft, section)), statusColor: dirty ? amber : undefined, tabs: (0, jsx_runtime_1.jsx)(shared_1.Tabs, { tabs: SECTIONS, active: section, fs: fs, onSelect: show }), footer: leaving ? ((0, jsx_runtime_1.jsxs)(jsx_runtime_1.Fragment, { children: [(0, jsx_runtime_1.jsx)(shared_1.T, { fs: fs, color: amber, children: "save your changes?" }), (0, jsx_runtime_1.jsx)(shared_1.Hint, { fs: fs, k: "s", label: "save", onClick: () => (write() ? onClose() : setLeaving(false)) }), (0, jsx_runtime_1.jsx)(shared_1.Hint, { fs: fs, k: "d", label: "discard", onClick: discard }), (0, jsx_runtime_1.jsx)(shared_1.Hint, { fs: fs, k: "esc", label: "keep editing", onClick: () => setLeaving(false) })] })) : ((0, jsx_runtime_1.jsxs)(jsx_runtime_1.Fragment, { children: [(0, jsx_runtime_1.jsx)(shared_1.Hint, { fs: fs, k: "esc", label: "close", onClick: leave }), (0, jsx_runtime_1.jsx)(shared_1.Hint, { fs: fs, k: "tab", label: "section" }), (0, jsx_runtime_1.jsx)(shared_1.Hint, { fs: fs, k: "space", label: section === "columns" ? "show or hide" : section === "meters" ? "style" : "change", onClick: () => activate(cursor) }), section === "display" ? null : (0, jsx_runtime_1.jsx)(shared_1.Hint, { fs: fs, k: "[ ]", label: "reorder" }), section === "meters" ? (0, jsx_runtime_1.jsx)(shared_1.Hint, { fs: fs, k: "\u2190\u2192", label: "type" }) : null, section === "meters" ? (0, jsx_runtime_1.jsx)(shared_1.Hint, { fs: fs, k: "a", label: "add" }) : null, section === "meters" ? (0, jsx_runtime_1.jsx)(shared_1.Hint, { fs: fs, k: "d", label: "remove" }) : null, section === "meters" ? (0, jsx_runtime_1.jsx)(shared_1.Hint, { fs: fs, k: "m", label: "other side" }) : null, (0, jsx_runtime_1.jsx)(shared_1.Hint, { fs: fs, k: "s", label: "save", onClick: () => void write() }), (0, jsx_runtime_1.jsx)(shared_1.Hint, { fs: fs, k: "R", label: "defaults", onClick: reset })] })), children: [(0, jsx_runtime_1.jsxs)(core_1.Box, { ref: ref, style: { flexDirection: "column", flexGrow: 1, flexBasis: 0 }, children: [section === "columns" ? ((0, jsx_runtime_1.jsx)(shared_1.Rows, { ...listing, items: draft.columns, empty: "no columns", render: (column, _index, selected) => ((0, jsx_runtime_1.jsxs)(jsx_runtime_1.Fragment, { children: [mark(column.visible), (0, jsx_runtime_1.jsx)(shared_1.T, { fs: fs, color: column.visible ? fg : muted, bold: selected, style: { width: (0, shared_1.ch)(fs, 14) }, children: column.id }), (0, jsx_runtime_1.jsx)(shared_1.T, { fs: fs, color: muted, children: COLUMN_LABELS[column.id] })] })) })) : null, section === "meters" ? ((0, jsx_runtime_1.jsx)(shared_1.Rows, { ...listing, items: meterRows(draft), empty: "no meters", render: (row, _index, selected) => ((0, jsx_runtime_1.jsxs)(jsx_runtime_1.Fragment, { children: [(0, jsx_runtime_1.jsx)(shared_1.T, { fs: fs, color: faint, style: { width: (0, shared_1.ch)(fs, 8) }, children: row.index === 0 ? row.side : "" }), row.meter ? (0, jsx_runtime_1.jsx)(shared_1.T, { fs: fs, color: selected ? fg : soft, bold: selected, style: { width: (0, shared_1.ch)(fs, 26) }, children: METER_LABELS[row.meter.type] }) : (0, jsx_runtime_1.jsx)(shared_1.T, { fs: fs, color: selected ? fg : faint, children: "+ add a meter" }), row.meter ? (0, jsx_runtime_1.jsx)(shared_1.T, { fs: fs, color: muted, children: row.meter.style }) : null] })) })) : null, section === "display" ? ((0, jsx_runtime_1.jsx)(shared_1.Rows, { ...listing, items: displayRows(draft), empty: "no options", render: (row, _index, selected) => ((0, jsx_runtime_1.jsxs)(jsx_runtime_1.Fragment, { children: [row.on === undefined ? (0, jsx_runtime_1.jsx)(shared_1.T, { fs: fs, style: { width: (0, shared_1.ch)(fs, 3) }, children: " " }) : mark(row.on), (0, jsx_runtime_1.jsx)(shared_1.T, { fs: fs, color: selected ? fg : soft, bold: selected, style: { width: (0, shared_1.ch)(fs, 36) }, children: row.label }), (0, jsx_runtime_1.jsx)(shared_1.T, { fs: fs, color: row.on === false ? faint : muted, children: row.value })] })) })) : null] }), (0, jsx_runtime_1.jsx)(shared_1.T, { fs: fs, color: notice ? { good: green, bad: red, ask: amber }[notice.tone] : faint, style: { flexShrink: 0, ellipsis: true }, children: notice?.text ?? (section === "columns" ? `${(0, config_1.visibleColumns)(draft).length} of ${draft.columns.length} shown, top to bottom is left to right` : " ") })] }));
}
