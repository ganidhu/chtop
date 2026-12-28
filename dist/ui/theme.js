"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.luminance = luminance;
exports.themeFrom = themeFrom;
exports.theme = theme;
exports.setTheme = setTheme;
exports.forcedTheme = forcedTheme;
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const DARK_BG = [0, 0, 0];
const DARK_FG = [230, 230, 230];
const LIGHT_FG = [28, 28, 30];
function rgb(color) {
    if (!color)
        return null;
    // Some hosts report channels as 0..1.
    const scale = color[0] <= 1 && color[1] <= 1 && color[2] <= 1 ? 255 : 1;
    return [color[0] * scale, color[1] * scale, color[2] * scale];
}
/** Relative luminance, 0 for black to 1 for white. */
function luminance([r, g, b]) {
    const lin = (c) => {
        const s = c / 255;
        return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}
function themeFrom(colors, force) {
    const reported = rgb(colors.background);
    const light = force ? force === "light" : reported ? luminance(reported) > 0.4 : false;
    const bg = reported && (!force || (luminance(reported) > 0.4) === light) ? reported : light ? [255, 255, 255] : DARK_BG;
    const fgReported = rgb(colors.foreground);
    const fg = fgReported && Math.abs(luminance(fgReported) - luminance(bg)) > 0.3 ? fgReported : light ? LIGHT_FG : DARK_FG;
    const between = (t) => mix(bg, fg, t).map(Math.round);
    return light
        ? {
            light,
            bg,
            fg,
            muted: between(0.6),
            faint: between(0.38),
            soft: between(0.8),
            panel: between(0.07),
            track: between(0.06),
            thumb: between(0.18),
            ink: fg,
            green: [22, 163, 74],
            amber: [202, 138, 4],
            red: [220, 38, 38],
            slate: [71, 85, 105],
        }
        : {
            light,
            bg,
            fg,
            muted: between(0.58),
            faint: between(0.32),
            soft: between(0.78),
            panel: between(0.1),
            track: between(0.07),
            thumb: between(0.15),
            ink: [255, 255, 255],
            green: [74, 222, 128],
            amber: [251, 191, 36],
            red: [248, 113, 113],
            slate: [124, 138, 160],
        };
}
let current = themeFrom({ foreground: null, background: null });
/** The theme in effect; canvases read it every frame. */
function theme() {
    return current;
}
function setTheme(next) {
    current = next;
}
/** "--theme light" or "--theme dark" overrides what the terminal reports. */
function forcedTheme(args) {
    for (let i = 0; i < args.length; i++) {
        const value = args[i] === "--theme" ? args[i + 1] : args[i].startsWith("--theme=") ? args[i].slice(8) : undefined;
        if (value === "light" || value === "dark")
            return value;
    }
    return undefined;
}
