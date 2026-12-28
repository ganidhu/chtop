"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.LoadingScreen = LoadingScreen;
const jsx_runtime_1 = require("react/jsx-runtime");
// The first sample takes a moment; the wordmark rides a dot matrix while it lands.
const pixel_1 = require("@zenbu-labs/pixel");
const react_1 = require("react");
const app_1 = require("../app");
const FRAME_MS = 55;
const GLYPHS = {
    g: ["01110", "10001", "10000", "10111", "10001", "10001", "01110"],
    t: ["11111", "00100", "00100", "00100", "00100", "00100", "00100"],
    o: ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
    p: ["11110", "10001", "10001", "11110", "10000", "10000", "10000"],
};
const WORD = "gtop";
const ROWS = 7;
function matrixRows() {
    return Array.from({ length: ROWS }, (_, row) => [...WORD].map((letter) => GLYPHS[letter][row]).join("0"));
}
const MATRIX = matrixRows();
const COLS = MATRIX[0].length;
const mix = (a, b, t) => [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
];
const clamp01 = (v) => Math.max(0, Math.min(1, v));
function twinkle(x, row, time) {
    return 0.5 + 0.5 * Math.sin(x * 0.62 - time * 4.4 + row * 0.55);
}
function LoadingScreen({ m, width, height }) {
    const [frame, setFrame] = (0, react_1.useState)(0);
    (0, react_1.useEffect)(() => {
        const timer = setInterval(() => setFrame((n) => (n + 1) % 100000), FRAME_MS);
        return () => clearInterval(timer);
    }, []);
    const time = (frame * FRAME_MS) / 1000;
    const dot = Math.max(2, Math.round(m.fs * 0.44));
    const gap = Math.max(1, Math.round(m.fs * 0.18));
    const step = dot + gap;
    const gridWidth = COLS * step - gap;
    const runnerCount = Math.max(8, Math.min(34, Math.floor((Math.min(width, 72) - 4) / 2)));
    // A bright scan sweeps the wordmark, the unlit cells keep a faint pulse.
    const sweep = ((time * 14) % (COLS + 12)) - 6;
    if (gridWidth > width * m.cw - 2 * m.cw) {
        // Very narrow terminal: skip the matrix, keep the wordmark and the motion.
        return ((0, jsx_runtime_1.jsxs)(pixel_1.Box, { style: { width: "100%", height: "100%", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: m.rh }, children: [(0, jsx_runtime_1.jsxs)(pixel_1.Box, { style: { gap: m.cw * 2 }, children: [(0, jsx_runtime_1.jsx)(app_1.T, { fs: m.fs * 2, bold: true, color: (0, app_1.rgba)(app_1.LEFT_RGB, 1), children: "gtop" }), (0, jsx_runtime_1.jsx)(app_1.T, { fs: m.fs, color: app_1.SOFT, children: ".".repeat(1 + (frame % 3)) })] }), (0, jsx_runtime_1.jsx)(app_1.T, { fs: m.fs, color: app_1.MUTED, children: "Ganidhu's htop \u00B7 graphical top" }), (0, jsx_runtime_1.jsx)(app_1.T, { fs: m.fs, color: app_1.FAINT, children: "reading processes" })] }));
    }
    const rows = MATRIX.slice(0, Math.min(ROWS, Math.max(3, Math.floor((height - 8) / (m.rh * 0.82)))));
    const runnerLit = (i) => {
        const head = (time * 11) % runnerCount;
        const behind = (head - i + runnerCount) % runnerCount;
        return behind < 6 ? 1 - behind / 6 : 0;
    };
    return ((0, jsx_runtime_1.jsxs)(pixel_1.Box, { style: { width: "100%", height: "100%", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: m.fs * 1.4 }, children: [(0, jsx_runtime_1.jsx)(pixel_1.Box, { style: { flexDirection: "column", gap }, children: rows.map((row, r) => ((0, jsx_runtime_1.jsx)(pixel_1.Box, { style: { gap }, children: Array.from({ length: COLS }, (_, c) => {
                        const on = row[c] === "1";
                        const x = c + 0.5;
                        const glow = Math.exp(-((x - sweep) * (x - sweep)) / 7);
                        const breathe = 0.16 + 0.14 * twinkle(x, r, time);
                        const intensity = clamp01(breathe + glow * 0.95);
                        const tint = mix(app_1.LEFT_RGB, app_1.RIGHT_RGB, COLS > 1 ? c / (COLS - 1) : 0);
                        const color = !on
                            ? (0, app_1.rgba)(mix(app_1.LEFT_RGB, app_1.RIGHT_RGB, 0.5), 0.06 + glow * 0.1)
                            : glow > 0.78
                                ? (0, app_1.rgba)([255, 255, 255], 1)
                                : (0, app_1.rgba)(mix(tint, [255, 255, 255], intensity * 0.3), 0.28 + intensity * 0.72);
                        return (0, jsx_runtime_1.jsx)(pixel_1.Box, { style: { width: dot, height: dot, cornerRadius: dot / 2, background: color } }, c);
                    }) }, r))) }), (0, jsx_runtime_1.jsx)(pixel_1.Box, { style: { gap }, children: Array.from({ length: runnerCount }, (_, i) => {
                    const lit = runnerLit(i);
                    const tint = mix(app_1.LEFT_RGB, app_1.RIGHT_RGB, runnerCount > 1 ? i / (runnerCount - 1) : 0);
                    const color = lit > 0 ? (0, app_1.rgba)(tint, 0.25 + lit * 0.75) : (0, app_1.rgba)(tint, 0.1);
                    return (0, jsx_runtime_1.jsx)(pixel_1.Box, { style: { width: dot, height: dot, cornerRadius: dot / 2, background: color } }, i);
                }) }), (0, jsx_runtime_1.jsx)(app_1.T, { fs: m.fs, color: app_1.MUTED, children: "Ganidhu's htop \u00B7 graphical top" }), (0, jsx_runtime_1.jsxs)(pixel_1.Box, { style: { gap: m.cw * 2, alignItems: "center" }, children: [(0, jsx_runtime_1.jsx)(app_1.T, { fs: m.fs, color: app_1.SOFT, children: "reading processes" }), (0, jsx_runtime_1.jsx)(app_1.T, { fs: m.fs, color: app_1.MUTED, children: ".".repeat(1 + (frame % 3)) }), (0, jsx_runtime_1.jsx)(app_1.T, { fs: m.fs, color: app_1.FAINT, children: " ".repeat(3 - (frame % 3)) })] }), (0, jsx_runtime_1.jsx)(app_1.T, { fs: m.fs, color: app_1.FAINT, children: "q quit" })] }));
}
