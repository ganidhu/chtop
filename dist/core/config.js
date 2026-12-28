"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.REFRESH_MAX_MS = exports.REFRESH_MIN_MS = exports.ACCENTS = exports.THEME_MODES = exports.METER_STYLES = exports.METER_TYPES = exports.COLUMN_IDS = void 0;
exports.defaultConfig = defaultConfig;
exports.visibleColumns = visibleColumns;
exports.sanitizeConfig = sanitizeConfig;
exports.clampRefresh = clampRefresh;
exports.defaultConfigPath = defaultConfigPath;
exports.loadConfig = loadConfig;
exports.saveConfig = saveConfig;
exports.moveItem = moveItem;
exports.toggleColumn = toggleColumn;
exports.moveColumn = moveColumn;
exports.setMeters = setMeters;
exports.canAddMeter = canAddMeter;
const node_fs_1 = require("node:fs");
const node_os_1 = __importDefault(require("node:os"));
const node_path_1 = __importDefault(require("node:path"));
exports.COLUMN_IDS = ["pid", "ppid", "user", "priority", "nice", "virt", "res", "shr", "state", "cpu", "mem", "time", "threads", "started", "command"];
exports.METER_TYPES = ["cpus", "cpu", "memory", "swap", "tasks", "load", "uptime", "clock", "hostname", "battery", "disk", "network"];
exports.METER_STYLES = ["dots", "bar", "graph", "text"];
exports.THEME_MODES = ["auto", "light", "dark"];
exports.ACCENTS = ["cyan", "green", "amber", "red", "mono"];
exports.REFRESH_MIN_MS = 200;
exports.REFRESH_MAX_MS = 60_000;
const MAX_METERS_PER_SIDE = 12;
const HIDDEN_BY_DEFAULT = new Set(["ppid", "threads", "started"]);
/** A fresh copy each call, so callers may change it freely. */
function defaultConfig() {
    return {
        version: 1,
        columns: exports.COLUMN_IDS.map((id) => ({ id, visible: !HIDDEN_BY_DEFAULT.has(id) })),
        meters: {
            left: [
                { type: "cpus", style: "dots" },
                { type: "memory", style: "dots" },
                { type: "swap", style: "dots" },
            ],
            right: [
                { type: "tasks", style: "text" },
                { type: "load", style: "text" },
                { type: "uptime", style: "text" },
            ],
        },
        display: {
            treeView: false,
            hideKernelThreads: true,
            hideUserlandThreads: false,
            showThreadNames: false,
            showProgramPath: true,
            highlightBasename: true,
            highlightLargeNumbers: true,
            highlightThreads: true,
            highlightNewProcesses: false,
            shadowOtherUsers: false,
        },
        sort: { column: "cpu", descending: true },
        theme: { mode: "auto", accent: "cyan" },
        refreshMs: 1000,
    };
}
function visibleColumns(config) {
    return config.columns.filter((column) => column.visible).map((column) => column.id);
}
const isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
/** Turns any JSON value into a usable config, keeping every valid setting. */
function sanitizeConfig(raw) {
    const config = defaultConfig();
    const issues = [];
    if (!isObject(raw))
        return { config, issues: ["config is not a JSON object"] };
    const oneOf = (value, allowed, fallback, at) => {
        if (value === undefined)
            return fallback;
        if (allowed.includes(value))
            return value;
        issues.push(`${at} has an unknown value`);
        return fallback;
    };
    const bool = (value, fallback, at) => {
        if (value === undefined)
            return fallback;
        if (typeof value === "boolean")
            return value;
        issues.push(`${at} should be true or false`);
        return fallback;
    };
    const section = (key) => {
        const value = raw[key];
        if (value === undefined)
            return {};
        if (isObject(value))
            return value;
        issues.push(`${key} should be an object`);
        return {};
    };
    if (Array.isArray(raw.columns)) {
        const seen = new Set();
        const columns = [];
        raw.columns.forEach((entry, index) => {
            const id = isObject(entry) ? entry.id : undefined;
            if (!exports.COLUMN_IDS.includes(id))
                issues.push(`columns[${index}] is not a known column`);
            else if (seen.has(id))
                issues.push(`columns[${index}] repeats ${String(id)}`);
            else {
                seen.add(id);
                columns.push({ id: id, visible: bool(entry.visible, true, `columns[${index}].visible`) });
            }
        });
        if (columns.length > 0) {
            for (const id of exports.COLUMN_IDS)
                if (!seen.has(id))
                    columns.push({ id, visible: false });
            config.columns = columns;
        }
    }
    else if (raw.columns !== undefined)
        issues.push("columns should be a list");
    if (!config.columns.some((column) => column.visible)) {
        issues.push("no column was visible, showing command");
        config.columns = config.columns.map((column) => (column.id === "command" ? { ...column, visible: true } : column));
    }
    const meters = section("meters");
    for (const side of ["left", "right"]) {
        const list = meters[side];
        if (list === undefined)
            continue;
        if (!Array.isArray(list)) {
            issues.push(`meters.${side} should be a list`);
            continue;
        }
        const kept = [];
        list.forEach((entry, index) => {
            const at = `meters.${side}[${index}]`;
            if (!isObject(entry) || !exports.METER_TYPES.includes(entry.type))
                issues.push(`${at} is not a known meter`);
            else if (kept.length >= MAX_METERS_PER_SIDE)
                issues.push(`${at} is over the limit of ${MAX_METERS_PER_SIDE}`);
            else
                kept.push({ type: entry.type, style: oneOf(entry.style, exports.METER_STYLES, "text", `${at}.style`) });
        });
        config.meters[side] = kept;
    }
    const display = section("display");
    for (const key of Object.keys(config.display)) {
        config.display[key] = bool(display[key], config.display[key], `display.${key}`);
    }
    const sort = section("sort");
    config.sort.column = oneOf(sort.column, exports.COLUMN_IDS, config.sort.column, "sort.column");
    config.sort.descending = bool(sort.descending, config.sort.descending, "sort.descending");
    const theme = section("theme");
    config.theme.mode = oneOf(theme.mode, exports.THEME_MODES, config.theme.mode, "theme.mode");
    config.theme.accent = oneOf(theme.accent, exports.ACCENTS, config.theme.accent, "theme.accent");
    if (raw.refreshMs !== undefined) {
        if (typeof raw.refreshMs === "number" && Number.isFinite(raw.refreshMs)) {
            config.refreshMs = clampRefresh(raw.refreshMs);
            if (config.refreshMs !== raw.refreshMs)
                issues.push(`refreshMs was moved into ${exports.REFRESH_MIN_MS} to ${exports.REFRESH_MAX_MS}`);
        }
        else
            issues.push("refreshMs should be a number");
    }
    return { config, issues };
}
function clampRefresh(ms) {
    return Math.max(exports.REFRESH_MIN_MS, Math.min(exports.REFRESH_MAX_MS, Math.round(ms)));
}
function defaultConfigPath(home = node_os_1.default.homedir()) {
    return node_path_1.default.join(home, ".config", "chtop", "config.json");
}
/** Reads the config. A missing or broken file yields defaults and is never thrown or changed. */
function loadConfig(file = defaultConfigPath()) {
    const defaults = { path: file, source: "defaults", config: defaultConfig(), issues: [] };
    let text;
    try {
        text = (0, node_fs_1.readFileSync)(file, "utf8");
    }
    catch (error) {
        if (error.code === "ENOENT")
            return defaults;
        return { ...defaults, error: messageOf(error) };
    }
    try {
        return { path: file, source: "file", ...sanitizeConfig(JSON.parse(text.replace(/^\uFEFF/, ""))) };
    }
    catch (error) {
        return { ...defaults, error: `not valid JSON: ${messageOf(error)}` };
    }
}
/** Writes beside the target and renames over it, so a crash never leaves half a file. */
function saveConfig(config, file = defaultConfigPath()) {
    let temp;
    try {
        (0, node_fs_1.mkdirSync)(node_path_1.default.dirname(file), { recursive: true, mode: 0o700 });
        const target = resolveLink(file);
        const name = `${target}.${process.pid}.${Date.now().toString(36)}.tmp`;
        const fd = (0, node_fs_1.openSync)(name, "wx", 0o600);
        temp = name;
        try {
            (0, node_fs_1.writeFileSync)(fd, `${JSON.stringify(sanitizeConfig(config).config, null, 2)}\n`);
            (0, node_fs_1.fsyncSync)(fd);
        }
        finally {
            (0, node_fs_1.closeSync)(fd);
        }
        (0, node_fs_1.renameSync)(name, target);
        return { ok: true, path: file };
    }
    catch (error) {
        if (temp) {
            try {
                (0, node_fs_1.rmSync)(temp, { force: true });
            }
            catch {
                // The original failure is the one worth reporting.
            }
        }
        return { ok: false, path: file, code: error.code ?? "UNKNOWN", message: messageOf(error) };
    }
}
/** A config symlinked from a dotfiles repo keeps its link. */
function resolveLink(file) {
    try {
        return (0, node_fs_1.realpathSync)(file);
    }
    catch (error) {
        if (error.code === "ENOENT")
            return file;
        throw error;
    }
}
const messageOf = (error) => (error instanceof Error ? error.message : String(error));
/** Moves one item by delta places; out of range moves return the same list. */
function moveItem(list, index, delta) {
    const to = index + delta;
    const next = [...list];
    if (index < 0 || index >= list.length || to < 0 || to >= list.length)
        return next;
    const [item] = next.splice(index, 1);
    next.splice(to, 0, item);
    return next;
}
/** Shows or hides a column. The last visible column stays visible. */
function toggleColumn(config, id) {
    const visible = visibleColumns(config);
    if (visible.length === 1 && visible[0] === id)
        return config;
    return { ...config, columns: config.columns.map((column) => (column.id === id ? { ...column, visible: !column.visible } : column)) };
}
function moveColumn(config, id, delta) {
    const index = config.columns.findIndex((column) => column.id === id);
    return { ...config, columns: moveItem(config.columns, index, delta) };
}
function setMeters(config, side, meters) {
    return { ...config, meters: { ...config.meters, [side]: meters.slice(0, MAX_METERS_PER_SIDE) } };
}
function canAddMeter(config, side) {
    return config.meters[side].length < MAX_METERS_PER_SIDE;
}
