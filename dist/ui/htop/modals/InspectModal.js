"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.filterEnv = filterEnv;
exports.filterFiles = filterFiles;
exports.fmtBytes = fmtBytes;
exports.historyColumns = historyColumns;
exports.InspectModal = InspectModal;
const jsx_runtime_1 = require("react/jsx-runtime");
const core_1 = require("@zenbu-labs/pixel/core");
const react_1 = require("react");
const format_1 = require("../../../core/format");
const inspect_1 = require("../../../core/inspect");
const theme_1 = require("../../theme");
const shared_1 = require("./shared");
const VIEWS = [
    { id: "overview", label: "overview", k: "o" },
    { id: "env", label: "environment", k: "e" },
    { id: "files", label: "open files", k: "l" },
];
const systemInspector = (0, inspect_1.createInspector)();
const matches = (query, ...fields) => {
    const needle = query.trim().toLowerCase();
    return !needle || fields.some((field) => field.toLowerCase().includes(needle));
};
function filterEnv(vars, query) {
    return vars.filter((entry) => matches(query, entry.name, entry.value));
}
function filterFiles(files, query) {
    return files.filter((file) => matches(query, file.fd, file.type, file.name));
}
function fmtBytes(bytes) {
    if (bytes === null)
        return "";
    if (bytes < 1024)
        return `${bytes}B`;
    return bytes < 1024 * 1024 ? `${Math.round(bytes / 1024)}K` : (0, format_1.fmtRss)(bytes / 1024);
}
/** Heights 0 to rows for the newest samples, right aligned and scaled to max. */
function historyColumns(values, columns, rows, max) {
    const recent = values.slice(-columns).map((value) => (value > 0 ? Math.max(1, Math.round(Math.min(1, value / max) * rows)) : 0));
    return [...Array(columns - recent.length).fill(0), ...recent];
}
/** A changed pid starts the inspector over. */
function InspectModal(props) {
    return (0, jsx_runtime_1.jsx)(Inspect, { ...props }, props.pid);
}
function Inspect({ pid, name, fs, onClose, initialView = "overview", history, sampleMs = 1000, inspector = systemInspector }) {
    const colors = (0, shared_1.palette)();
    const { fg, soft, muted, faint, red, amber, accent } = colors;
    const { ref, rows, columns } = (0, shared_1.useCapacity)(fs);
    const [view, setView, getView] = (0, shared_1.useLive)(initialView);
    const [cursor, setCursor, getCursor] = (0, shared_1.useLive)(0);
    const [query, setQuery, getQuery] = (0, shared_1.useLive)("");
    const [editing, setEditing, getEditing] = (0, shared_1.useLive)(false);
    const [revision, setRevision, getRevision] = (0, shared_1.useLive)(0);
    const [overview, setOverview] = (0, shared_1.useLive)(null);
    const [env, setEnv] = (0, shared_1.useLive)(null);
    const [files, setFiles] = (0, shared_1.useLive)(null);
    const [sampled, setSampled, getSampled] = (0, shared_1.useLive)([]);
    const [gone, setGone] = (0, shared_1.useLive)(false);
    (0, react_1.useEffect)(() => {
        let live = true;
        const load = (lookup, set) => {
            set(null);
            lookup.then((value) => live && set(value), (error) => live && set({ ok: false, reason: "unavailable", message: error instanceof Error ? error.message : String(error) }));
        };
        if (view === "overview")
            load(inspector.overview(pid), setOverview);
        else if (view === "env")
            load(inspector.environment(pid), setEnv);
        else
            load(inspector.openFiles(pid), setFiles);
        return () => {
            live = false;
        };
    }, [pid, view, revision, inspector]);
    const selfSampling = history === undefined;
    (0, react_1.useEffect)(() => {
        if (!selfSampling)
            return;
        let live = true;
        let timer;
        const tick = async () => {
            const sample = await inspector.sample(pid).catch(() => null);
            if (!live)
                return;
            if (sample?.ok)
                setSampled((0, inspect_1.appendSample)(getSampled(), sample.data));
            else if (sample?.reason === "exited")
                return setGone(true);
            timer = setTimeout(() => void tick(), Math.max(200, sampleMs));
            timer.unref();
        };
        void tick();
        return () => {
            live = false;
            if (timer)
                clearTimeout(timer);
        };
    }, [pid, selfSampling, sampleMs, inspector]);
    const samples = history ?? sampled;
    const vars = (0, react_1.useMemo)(() => (env?.ok ? filterEnv(env.data, query) : []), [env, query]);
    const open = (0, react_1.useMemo)(() => (files?.ok ? filterFiles(files.data, query) : []), [files, query]);
    const lines = overview?.ok ? overviewLines(overview.data, samples, columns, fs, colors) : [];
    const lookup = view === "overview" ? overview : view === "env" ? env : files;
    const total = view === "env" ? (env?.ok ? env.data.length : 0) : view === "files" ? (files?.ok ? files.data.length : 0) : 0;
    // The selected value is shown in full below the list.
    const detailRows = view === "overview" ? 0 : Math.min(4, Math.max(0, Math.floor(rows / 3)));
    const listRows = Math.max(1, rows - (detailRows > 0 ? detailRows + 1 : 0) - (view === "overview" ? 0 : 1));
    const count = view === "overview" ? Math.max(1, lines.length - rows + 1) : view === "env" ? vars.length : open.length;
    const at = Math.max(0, Math.min(cursor, count - 1));
    const show = (next) => {
        if (next === getView())
            return;
        setView(next);
        setCursor(0);
        setQuery("");
        setEditing(false);
    };
    const filter = (next) => {
        setQuery(next);
        setCursor(0);
    };
    const refresh = () => setRevision(getRevision() + 1);
    (0, shared_1.useModalKeys)((event) => {
        const key = (0, shared_1.keyOf)(event);
        if (getEditing()) {
            if (key === "escape") {
                filter("");
                setEditing(false);
            }
            else if (key === "enter")
                setEditing(false);
            else if (key === "backspace")
                filter([...getQuery()].slice(0, -1).join(""));
            else if (key === "space")
                filter(getQuery() + " ");
            else if ([...key].length === 1)
                filter(getQuery() + key);
            else {
                const next = (0, shared_1.moveCursor)(key, at, count, listRows);
                if (next !== null)
                    setCursor(next);
            }
            return;
        }
        if (key === "escape" && getQuery())
            return filter("");
        if (key === "escape" || key === "q")
            return onClose();
        const tab = VIEWS.find((entry) => entry.k === key);
        if (tab)
            return show(tab.id);
        if (key === "tab" || key === "right" || key === "left") {
            const step = key === "left" || event.mods.shift ? VIEWS.length - 1 : 1;
            return show(VIEWS[(VIEWS.findIndex((entry) => entry.id === getView()) + step) % VIEWS.length].id);
        }
        if (key === "r")
            return refresh();
        if ((key === "/" || key === "f3" || key === "f4") && getView() !== "overview")
            return setEditing(true);
        const next = (0, shared_1.moveCursor)(key, Math.max(0, Math.min(getCursor(), count - 1)), count, view === "overview" ? rows : listRows);
        if (next !== null)
            setCursor(next);
    });
    const detail = view === "env" ? (vars[at] ? `${vars[at].name}=${vars[at].value}` : "") : view === "files" ? (open[at]?.name ?? "") : "";
    const detailLines = (0, shared_1.wrapText)(detail, columns);
    const clipped = detailLines.length > detailRows;
    const note = lookup?.ok ? lookup.note : undefined;
    const title = name ?? (overview?.ok ? (overview.data.argv?.[0] ?? overview.data.details.command).split("/").pop() : undefined);
    return ((0, jsx_runtime_1.jsx)(shared_1.ModalFrame, { title: "inspect", subtitle: title ? `${title} ${pid}` : String(pid), status: gone || (lookup && !lookup.ok && lookup.reason === "exited") ? "exited" : lookup ? (view === "overview" ? undefined : (0, shared_1.position)(at, count)) : "reading", statusColor: gone ? amber : undefined, fs: fs, tabs: (0, jsx_runtime_1.jsx)(shared_1.Tabs, { tabs: VIEWS, active: view, fs: fs, onSelect: show }), footer: (0, jsx_runtime_1.jsxs)(jsx_runtime_1.Fragment, { children: [(0, jsx_runtime_1.jsx)(shared_1.Hint, { fs: fs, k: "esc", label: query || editing ? "clear filter" : "close", onClick: query || editing ? () => (filter(""), setEditing(false)) : onClose }), (0, jsx_runtime_1.jsx)(shared_1.Hint, { fs: fs, k: "tab", label: "next view" }), view === "overview" ? null : (0, jsx_runtime_1.jsx)(shared_1.Hint, { fs: fs, k: "/", label: "filter", onClick: () => setEditing(true) }), (0, jsx_runtime_1.jsx)(shared_1.Hint, { fs: fs, k: "\u2191\u2193", label: view === "overview" ? "scroll" : "move" }), (0, jsx_runtime_1.jsx)(shared_1.Hint, { fs: fs, k: "r", label: "refresh", onClick: refresh })] }), children: (0, jsx_runtime_1.jsxs)(core_1.Box, { ref: ref, style: { flexDirection: "column", flexGrow: 1, flexBasis: 0 }, onWheel: view === "overview" ? (event) => event.deltaY !== 0 && setCursor(Math.max(0, Math.min(count - 1, at + (event.deltaY > 0 ? 1 : -1)))) : undefined, children: [!lookup ? (0, jsx_runtime_1.jsx)(shared_1.T, { fs: fs, color: faint, children: "reading\u2026" }) : null, lookup && !lookup.ok ? (0, jsx_runtime_1.jsx)(shared_1.T, { fs: fs, color: lookup.reason === "permission" ? amber : red, children: lookup.message }) : null, view === "overview" ? lines.slice(at, at + rows) : null, lookup?.ok && view !== "overview" ? ((0, jsx_runtime_1.jsxs)(jsx_runtime_1.Fragment, { children: [(0, jsx_runtime_1.jsx)(core_1.Box, { style: { height: (0, shared_1.rowHeight)(fs), flexShrink: 0 }, children: editing || query ? (0, jsx_runtime_1.jsx)(shared_1.T, { fs: fs, color: accent, children: "/" + query + (editing ? "▏" : "") }) : (0, jsx_runtime_1.jsx)(shared_1.T, { fs: fs, color: faint, children: `${total} ${view === "env" ? "variables" : "entries"}${note ? ` · ${note}` : ""}` }) }), (0, jsx_runtime_1.jsx)(core_1.Box, { style: { flexDirection: "column", height: (0, shared_1.rowHeight)(fs) * listRows, flexShrink: 0 }, children: view === "env" ? ((0, jsx_runtime_1.jsx)(shared_1.Rows, { items: vars, cursor: at, rows: listRows, fs: fs, empty: query ? "no matching variables" : "this process has no environment", onSelect: setCursor, onMove: setCursor, render: (entry, _index, selected) => ((0, jsx_runtime_1.jsxs)(jsx_runtime_1.Fragment, { children: [(0, jsx_runtime_1.jsx)(shared_1.T, { fs: fs, color: selected ? fg : soft, bold: selected, style: { width: (0, shared_1.ch)(fs, 32), ellipsis: true }, children: (0, shared_1.printable)(entry.name) }), (0, jsx_runtime_1.jsx)(shared_1.T, { fs: fs, color: muted, style: { flexShrink: 1, ellipsis: true, margin: { left: (0, shared_1.ch)(fs, 2) } }, children: (0, shared_1.printable)(entry.value.slice(0, columns)) })] })) })) : ((0, jsx_runtime_1.jsx)(shared_1.Rows, { items: open, cursor: at, rows: listRows, fs: fs, empty: query ? "no matching files" : "no open files", onSelect: setCursor, onMove: setCursor, render: (file, _index, selected) => ((0, jsx_runtime_1.jsxs)(jsx_runtime_1.Fragment, { children: [(0, jsx_runtime_1.jsx)(shared_1.T, { fs: fs, color: faint, style: { width: (0, shared_1.ch)(fs, 8) }, children: file.fd + (file.access ? " " + file.access : "") }), (0, jsx_runtime_1.jsx)(shared_1.T, { fs: fs, color: muted, style: { width: (0, shared_1.ch)(fs, 11), ellipsis: true }, children: file.type.toLowerCase() }), (0, jsx_runtime_1.jsx)(shared_1.T, { fs: fs, color: muted, style: { width: (0, shared_1.ch)(fs, 8) }, children: fmtBytes(file.size).padStart(6) }), (0, jsx_runtime_1.jsx)(shared_1.T, { fs: fs, color: selected ? fg : soft, style: { flexShrink: 1, ellipsis: { at: "middle" } }, children: (0, shared_1.printable)(file.name) })] })) })) }), detail && detailRows > 0 ? ((0, jsx_runtime_1.jsx)(core_1.Box, { style: { flexDirection: "column", flexShrink: 0, margin: { top: (0, shared_1.rowHeight)(fs) * 0.5 } }, children: detailLines.slice(0, detailRows).map((line, index) => ((0, jsx_runtime_1.jsx)(shared_1.T, { fs: fs, color: soft, style: { height: (0, shared_1.rowHeight)(fs) }, children: clipped && index === detailRows - 1 ? line.slice(0, -1) + "…" : line }, index))) })) : null] })) : null] }) }));
}
const LABEL = 11;
/** One node per text row, so the overview scrolls a row at a time. */
function overviewLines({ details, command, cwd, ancestry }, samples, columns, fs, colors) {
    const { fg, soft, muted, faint, amber, accent } = colors;
    const lines = [];
    const row = (label, content) => lines.push((0, jsx_runtime_1.jsxs)(core_1.Box, { style: { alignItems: "center", height: (0, shared_1.rowHeight)(fs), flexShrink: 0 }, children: [(0, jsx_runtime_1.jsx)(shared_1.T, { fs: fs, color: muted, style: { width: (0, shared_1.ch)(fs, LABEL) }, children: label }), content] }, lines.length));
    const gap = () => lines.push((0, jsx_runtime_1.jsx)(core_1.Box, { style: { height: (0, shared_1.rowHeight)(fs), flexShrink: 0 } }, lines.length));
    row("usage", ((0, jsx_runtime_1.jsxs)(jsx_runtime_1.Fragment, { children: [(0, jsx_runtime_1.jsx)(shared_1.T, { fs: fs, bold: true, children: (0, format_1.fmtPct)(details.cpu) }), (0, jsx_runtime_1.jsx)(shared_1.T, { fs: fs, color: muted, children: ` cpu   ${(0, format_1.fmtPct)(details.mem)} mem   ${(0, format_1.fmtRss)(details.rssKb)} rss` })] })));
    row("status", (0, jsx_runtime_1.jsx)(shared_1.T, { fs: fs, color: soft, children: `${details.state}   nice ${details.nice ?? "none"}   up ${details.elapsed}   user ${details.user}` }));
    (0, shared_1.wrapText)(command, columns - LABEL - 1).forEach((line, index) => row(index === 0 ? "command" : "", (0, jsx_runtime_1.jsx)(shared_1.T, { fs: fs, color: fg, children: line })));
    row("cwd", (0, jsx_runtime_1.jsx)(shared_1.T, { fs: fs, color: cwd.ok ? soft : amber, style: { flexShrink: 1, ellipsis: true }, children: cwd.ok ? (0, shared_1.printable)(cwd.data) : cwd.message }));
    gap();
    row("history", (0, jsx_runtime_1.jsx)(shared_1.T, { fs: fs, color: faint, children: samples.length > 1 ? `last ${span(samples)}` : "collecting samples" }));
    const dots = Math.max(10, Math.min(60, Math.floor((columns - LABEL - 14) / 0.75)));
    // CPU can pass 100% on several cores, so the scale grows with the peak.
    const cpuPeak = Math.max(100, ...samples.map((sample) => sample.cpu));
    const memPeak = Math.max(1, ...samples.map((sample) => sample.mem));
    const latest = samples[samples.length - 1];
    const chart = (label, values, peak, color, seed, text) => {
        const heights = historyColumns(values, dots, 3, peak);
        row(label, ((0, jsx_runtime_1.jsxs)(core_1.Box, { style: { alignItems: "center", gap: (0, shared_1.ch)(fs, 2), flexShrink: 0 }, children: [(0, jsx_runtime_1.jsx)(shared_1.DotGrid, { columns: dots, rows: 3, color: color, fs: fs, seed: seed, lit: (column, level) => level < heights[column] }), (0, jsx_runtime_1.jsx)(shared_1.T, { fs: fs, color: soft, children: text })] })));
    };
    chart("cpu", samples.map((sample) => sample.cpu), cpuPeak, (0, shared_1.accentRgb)(), 5, latest ? (0, format_1.fmtPct)(latest.cpu) : "");
    chart("mem", samples.map((sample) => sample.mem), memPeak, (0, theme_1.theme)().green, 9, latest ? (0, format_1.fmtPct)(latest.mem) : "");
    gap();
    row("parents", (0, jsx_runtime_1.jsx)(shared_1.T, { fs: fs, color: faint, children: ancestry.chain.length === 0 ? "none" : ancestry.complete ? `${ancestry.chain.length} up to pid ${ancestry.chain[ancestry.chain.length - 1].pid}` : "incomplete, a parent is hidden or gone" }));
    // Oldest first, so the tree reads downward to this process.
    [...ancestry.chain].reverse().concat(details).forEach((entry, depth, all) => {
        const self = depth === all.length - 1;
        row("", ((0, jsx_runtime_1.jsxs)(jsx_runtime_1.Fragment, { children: [(0, jsx_runtime_1.jsx)(shared_1.T, { fs: fs, color: faint, children: (depth > 0 ? "  ".repeat(Math.min(depth, 12) - 1) + "└ " : "") + entry.pid }), (0, jsx_runtime_1.jsx)(shared_1.T, { fs: fs, color: self ? accent : soft, bold: self, style: { flexShrink: 1, ellipsis: true, margin: { left: (0, shared_1.ch)(fs, 2) } }, children: (0, shared_1.printable)(entry.command.slice(0, columns)) })] })));
    });
    return lines;
}
function span(samples) {
    const seconds = Math.round((samples[samples.length - 1].at - samples[0].at) / 1000);
    return seconds < 120 ? `${seconds}s` : `${Math.round(seconds / 60)}m`;
}
