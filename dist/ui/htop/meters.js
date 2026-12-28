"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.Spans = Spans;
exports.DotMeter = DotMeter;
exports.addDots = addDots;
exports.CoreMeters = CoreMeters;
exports.Meter = Meter;
const jsx_runtime_1 = require("react/jsx-runtime");
const pixel_1 = require("@zenbu-labs/pixel");
const react_1 = require("react");
const format_1 = require("../../core/format");
const plain_htop_1 = require("../../core/plain-htop");
const app_1 = require("../app");
const compare_canvas_1 = require("../compare-canvas");
const theme_1 = require("../theme");
const layout_1 = require("./layout");
const line_1 = require("./line");
const METER_ROWS = 2;
/** One dot-matrix meter, drawn with the same canvas as the comparison. It animates only while its value moves. */
function PixelDots({ root, segments, width, m }) {
    const surface = (0, react_1.useMemo)(() => root.createSurface(), [root]);
    const canvas = (0, react_1.useMemo)(() => new compare_canvas_1.CompareCanvas({ present: (frame) => surface.present(frame) }, METER_ROWS), [surface]);
    const cell = Math.max(4, Math.round(m.fs * 0.5));
    // Whole dots only, so every meter ends on one.
    const pixels = Math.max(1, Math.floor((width * m.cw) / cell)) * cell;
    const height = METER_ROWS * cell;
    const timer = (0, react_1.useRef)();
    const colors = (0, theme_1.theme)();
    (0, react_1.useEffect)(() => {
        canvas.resize(pixels, height, cell);
        canvas.setModel({ segments, hover: null, scanning: false, clearing: null });
        let last = Date.now();
        const tick = () => {
            const now = Date.now();
            if (!canvas.step((now - last) / 1000))
                clearInterval(timer.current);
            last = now;
        };
        clearInterval(timer.current);
        timer.current = setInterval(tick, 33);
        tick();
    }, [canvas, pixels, height, cell, colors, segments.map((s) => s.fraction.toFixed(4)).join()]);
    (0, react_1.useEffect)(() => () => {
        clearInterval(timer.current);
        surface.close();
    }, [surface]);
    return (0, jsx_runtime_1.jsx)(pixel_1.Box, { surface: surface, style: { width: pixels, height, flexShrink: 0 } });
}
/** The same meter as characters. */
function CharacterDots({ segments, width, m }) {
    const line = new line_1.Line();
    let sum = 0;
    for (const segment of segments) {
        sum += segment.fraction;
        // Rounding the running total keeps the parts from adding up to more than the whole.
        const end = Math.min(width, sum > 0 ? Math.max(1, Math.round(sum * width)) : 0);
        line.add("•".repeat(Math.max(0, end - line.length)), (0, app_1.rgba)(segment.color, 1));
    }
    line.add("·".repeat(Math.max(0, width - line.length)), app_1.FAINT);
    return (0, jsx_runtime_1.jsx)(Spans, { line: line, m: m });
}
function Spans({ line, m }) {
    return ((0, jsx_runtime_1.jsx)(app_1.T, { fs: m.fs, style: { width: line.length * m.cw }, spans: line.spans, children: line.text }));
}
function DotMeter(props) {
    return props.m.cells ? (0, jsx_runtime_1.jsx)(CharacterDots, { ...props }) : (0, jsx_runtime_1.jsx)(PixelDots, { ...props });
}
/** A short run of dots inside a table row. */
function addDots(line, fraction, count, color, seed) {
    const lit = fraction > 0 ? Math.max(1, Math.round(Math.min(1, fraction) * count)) : 0;
    for (let i = 0; i < lit; i++) {
        const k = (0, app_1.hash)(i + seed * 31, seed);
        line.add("•", k > 0.9 ? app_1.INK : (0, app_1.rgba)(color, 0.55 + k * 0.45));
    }
    line.add("·".repeat(count - lit), app_1.FAINT);
}
const cpuSegments = (cpu) => [
    { id: "user", color: app_1.LEFT_RGB, fraction: cpu.user / 100 },
    { id: "nice", color: (0, theme_1.theme)().slate, fraction: cpu.nice / 100 },
    { id: "system", color: (0, theme_1.theme)().amber, fraction: cpu.system / 100 },
];
function memorySegments({ memory }) {
    const part = (kb) => (memory.totalKb > 0 ? Math.max(0, kb ?? 0) / memory.totalKb : 0);
    const { green, amber, slate } = (0, theme_1.theme)();
    const wired = part(memory.wiredKb);
    const compressed = part(memory.compressedKb);
    return [
        { id: "used", color: green, fraction: Math.max(0, part(memory.usedKb) - wired - compressed) },
        { id: "wired", color: app_1.RIGHT_RGB, fraction: wired },
        { id: "compressed", color: amber, fraction: compressed },
        { id: "buffers", color: app_1.LEFT_RGB, fraction: part(memory.buffersKb) },
        { id: "cached", color: slate, fraction: part(memory.cachedKb) },
    ];
}
/** Every core, in as many columns as fit. Falls back to the average on machines with too many. */
function CoreMeters({ root, system, width, maxRows, m }) {
    const layout = (0, layout_1.coreLayout)(system.cores.length, width, maxRows);
    if (!layout)
        return (0, jsx_runtime_1.jsx)(LabelledMeter, { label: "cpu", value: `${(0, format_1.fmtPct)(system.cpu.total)} of ${system.cores.length} cores`, segments: cpuSegments(system.cpu), root: root, width: width, m: m });
    const label = String(system.cores.length - 1).length;
    const number = layout.compact ? 4 : 6;
    const dots = layout.width - label - number - 2;
    return ((0, jsx_runtime_1.jsx)(pixel_1.Box, { style: { gap: layout_1.CORE_GAP * m.cw, flexShrink: 0 }, children: Array.from({ length: layout.columns }, (_, column) => ((0, jsx_runtime_1.jsx)(pixel_1.Box, { style: { flexDirection: "column", width: layout.width * m.cw, flexShrink: 0 }, children: Array.from({ length: layout.rows }, (_, row) => {
                const i = (0, layout_1.coreAt)(layout, column, row);
                const core = system.cores[i];
                if (!core)
                    return null;
                const total = layout.compact ? `${Math.round(core.total)}%` : (0, format_1.fmtPct)(core.total);
                return ((0, jsx_runtime_1.jsxs)(pixel_1.Box, { style: { alignItems: "center", gap: m.cw, height: m.rh, flexShrink: 0 }, children: [(0, jsx_runtime_1.jsx)(app_1.T, { fs: m.fs, color: app_1.MUTED, style: { width: label * m.cw }, children: String(i).padStart(label) }), (0, jsx_runtime_1.jsx)(DotMeter, { root: root, segments: cpuSegments(core), width: dots, m: m }), (0, jsx_runtime_1.jsx)(app_1.T, { fs: m.fs, color: core.total >= 1 ? app_1.FG : app_1.MUTED, bold: core.total >= 50, style: { width: number * m.cw }, children: total.padStart(number) })] }, i));
            }) }, column))) }));
}
const LABEL = 7;
const VALUE = 12;
function LabelledMeter({ label, value, segments, root, width, m }) {
    const room = Math.max(VALUE, value.length);
    return ((0, jsx_runtime_1.jsxs)(pixel_1.Box, { style: { alignItems: "center", gap: m.cw, height: m.rh, flexShrink: 0 }, children: [(0, jsx_runtime_1.jsx)(app_1.T, { fs: m.fs, color: app_1.MUTED, style: { width: LABEL * m.cw }, children: label }), (0, jsx_runtime_1.jsx)(DotMeter, { root: root, segments: segments, width: Math.max(4, width - LABEL - room - 2), m: m }), (0, jsx_runtime_1.jsx)(app_1.T, { fs: m.fs, style: { width: room * m.cw }, children: value.padStart(room) })] }));
}
function TextMeter({ label, value, color = app_1.FG, m }) {
    return ((0, jsx_runtime_1.jsxs)(pixel_1.Box, { style: { alignItems: "center", gap: m.cw, height: m.rh, flexShrink: 0 }, children: [(0, jsx_runtime_1.jsx)(app_1.T, { fs: m.fs, color: app_1.MUTED, style: { width: LABEL * m.cw }, children: label }), (0, jsx_runtime_1.jsx)(app_1.T, { fs: m.fs, color: color, children: value })] }));
}
/** One header meter. Kinds chtop has no reading for draw nothing. */
function Meter({ spec, root, system, width, m }) {
    const { memory, swap } = system;
    const measured = (label, value, segments) => spec.style === "text" ? (0, jsx_runtime_1.jsx)(TextMeter, { label: label, value: value, m: m }) : (0, jsx_runtime_1.jsx)(LabelledMeter, { label: label, value: value, segments: segments, root: root, width: width, m: m });
    switch (spec.type) {
        case "cpu":
            return measured("cpu", (0, format_1.fmtPct)(system.cpu.total), cpuSegments(system.cpu));
        case "memory":
            return measured("mem", `${(0, format_1.fmtSize)(memory.usedKb)}/${(0, format_1.fmtSize)(memory.totalKb)}`, memorySegments(system));
        case "swap":
            return swap.totalKb > 0
                ? measured("swap", `${(0, format_1.fmtSize)(swap.usedKb)}/${(0, format_1.fmtSize)(swap.totalKb)}`, [{ id: "swap", color: (0, theme_1.theme)().red, fraction: swap.usedKb / swap.totalKb }])
                : measured("swap", "none", []);
        case "tasks":
            return (0, jsx_runtime_1.jsx)(TextMeter, { label: "tasks", value: (0, plain_htop_1.tasksText)(system.tasks), m: m });
        case "load":
            return (0, jsx_runtime_1.jsx)(TextMeter, { label: "load", value: (0, plain_htop_1.loadText)(system.load), m: m });
        case "uptime":
            return (0, jsx_runtime_1.jsx)(TextMeter, { label: "uptime", value: (0, format_1.fmtUptime)(system.uptimeSec), m: m });
        case "clock":
            return (0, jsx_runtime_1.jsx)(TextMeter, { label: "time", value: new Date(system.at).toTimeString().slice(0, 8), m: m });
        case "hostname":
            return (0, jsx_runtime_1.jsx)(TextMeter, { label: "host", value: system.hostname, m: m });
        default:
            return null;
    }
}
