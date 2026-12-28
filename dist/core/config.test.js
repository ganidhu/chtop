"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const strict_1 = __importDefault(require("node:assert/strict"));
const node_fs_1 = require("node:fs");
const node_os_1 = __importDefault(require("node:os"));
const node_path_1 = __importDefault(require("node:path"));
const node_test_1 = __importDefault(require("node:test"));
const config_1 = require("./config");
function tempDir(t) {
    const dir = (0, node_fs_1.mkdtempSync)(node_path_1.default.join(node_os_1.default.tmpdir(), "chtop-config-"));
    t.after(() => (0, node_fs_1.rmSync)(dir, { recursive: true, force: true }));
    return dir;
}
(0, node_test_1.default)("the default path is ~/.config/chtop/config.json", () => {
    strict_1.default.equal((0, config_1.defaultConfigPath)("/home/me"), "/home/me/.config/chtop/config.json");
});
(0, node_test_1.default)("a missing file gives defaults without an error", (t) => {
    const file = node_path_1.default.join(tempDir(t), "config.json");
    strict_1.default.deepEqual((0, config_1.loadConfig)(file), { path: file, source: "defaults", config: (0, config_1.defaultConfig)(), issues: [] });
    strict_1.default.equal((0, node_fs_1.existsSync)(file), false);
});
(0, node_test_1.default)("save creates private folders, round trips and leaves no temporary file", (t) => {
    const file = node_path_1.default.join(tempDir(t), "a", "b", "config.json");
    const config = (0, config_1.moveColumn)((0, config_1.toggleColumn)((0, config_1.defaultConfig)(), "ppid"), "command", -3);
    config.refreshMs = 2500;
    config.meters.right = [];
    strict_1.default.deepEqual((0, config_1.saveConfig)(config, file), { ok: true, path: file });
    const loaded = (0, config_1.loadConfig)(file);
    strict_1.default.equal(loaded.source, "file");
    strict_1.default.deepEqual(loaded.issues, []);
    strict_1.default.deepEqual(loaded.config, config);
    strict_1.default.deepEqual((0, node_fs_1.readdirSync)(node_path_1.default.dirname(file)), ["config.json"]);
    strict_1.default.equal((0, node_fs_1.statSync)(file).mode & 0o777, 0o600);
});
(0, node_test_1.default)("save writes through a symlink", (t) => {
    const dir = tempDir(t);
    (0, node_fs_1.writeFileSync)(node_path_1.default.join(dir, "real.json"), "{}");
    (0, node_fs_1.symlinkSync)(node_path_1.default.join(dir, "real.json"), node_path_1.default.join(dir, "config.json"));
    strict_1.default.equal((0, config_1.saveConfig)((0, config_1.defaultConfig)(), node_path_1.default.join(dir, "config.json")).ok, true);
    strict_1.default.equal((0, node_fs_1.lstatSync)(node_path_1.default.join(dir, "config.json")).isSymbolicLink(), true);
    strict_1.default.equal(JSON.parse((0, node_fs_1.readFileSync)(node_path_1.default.join(dir, "real.json"), "utf8")).version, 1);
});
(0, node_test_1.default)("save reports failures instead of throwing", (t) => {
    const dir = tempDir(t);
    (0, node_fs_1.writeFileSync)(node_path_1.default.join(dir, "file"), "");
    const blocked = (0, config_1.saveConfig)((0, config_1.defaultConfig)(), node_path_1.default.join(dir, "file", "config.json"));
    strict_1.default.equal(blocked.ok, false);
    (0, node_fs_1.mkdirSync)(node_path_1.default.join(dir, "folder"));
    strict_1.default.equal((0, config_1.saveConfig)((0, config_1.defaultConfig)(), node_path_1.default.join(dir, "folder")).ok, false);
    strict_1.default.deepEqual((0, node_fs_1.readdirSync)(dir).sort(), ["file", "folder"]);
});
(0, node_test_1.default)("a broken file gives defaults with an error and is left alone", (t) => {
    const file = node_path_1.default.join(tempDir(t), "config.json");
    (0, node_fs_1.writeFileSync)(file, "{ nope");
    const loaded = (0, config_1.loadConfig)(file);
    strict_1.default.equal(loaded.source, "defaults");
    strict_1.default.match(loaded.error ?? "", /not valid JSON/);
    strict_1.default.equal((0, node_fs_1.readFileSync)(file, "utf8"), "{ nope");
});
(0, node_test_1.default)("sanitize keeps valid settings and names each bad one", () => {
    const { config, issues } = (0, config_1.sanitizeConfig)({
        columns: [{ id: "command", visible: true }, { id: "bogus" }, { id: "pid", visible: "yes" }, { id: "command" }],
        meters: { left: [{ type: "swap", style: "graph" }, { type: "toaster" }], right: "none" },
        display: { treeView: true, hideKernelThreads: 1 },
        sort: { column: "mem", descending: false },
        theme: { mode: "neon", accent: "red" },
        refreshMs: 5,
    });
    strict_1.default.deepEqual(config.columns.slice(0, 2), [{ id: "command", visible: true }, { id: "pid", visible: true }]);
    strict_1.default.equal(config.columns.length, config_1.COLUMN_IDS.length);
    strict_1.default.deepEqual((0, config_1.visibleColumns)(config), ["command", "pid"]);
    strict_1.default.deepEqual(config.meters.left, [{ type: "swap", style: "graph" }]);
    strict_1.default.deepEqual(config.meters.right, (0, config_1.defaultConfig)().meters.right);
    strict_1.default.equal(config.display.treeView, true);
    strict_1.default.equal(config.display.hideKernelThreads, true);
    strict_1.default.deepEqual(config.sort, { column: "mem", descending: false });
    strict_1.default.deepEqual(config.theme, { mode: "auto", accent: "red" });
    strict_1.default.equal(config.refreshMs, 200);
    strict_1.default.equal(issues.length, 8);
});
(0, node_test_1.default)("sanitize survives any JSON value", () => {
    for (const value of [null, 3, "x", [], { columns: null, meters: [], display: 1, sort: null, theme: "x", refreshMs: "1" }])
        strict_1.default.deepEqual((0, config_1.sanitizeConfig)(value).config, (0, config_1.defaultConfig)());
});
(0, node_test_1.default)("the last visible column cannot be hidden", () => {
    let config = (0, config_1.sanitizeConfig)({ columns: config_1.COLUMN_IDS.map((id) => ({ id, visible: false })) }).config;
    strict_1.default.deepEqual((0, config_1.visibleColumns)(config), ["command"]);
    config = (0, config_1.toggleColumn)(config, "command");
    strict_1.default.deepEqual((0, config_1.visibleColumns)(config), ["command"]);
});
(0, node_test_1.default)("moving past either end changes nothing, and defaults are never shared", () => {
    const config = (0, config_1.defaultConfig)();
    strict_1.default.deepEqual((0, config_1.moveColumn)(config, "pid", -1), config);
    strict_1.default.deepEqual((0, config_1.moveColumn)(config, "pid", 2).columns.slice(0, 3).map((column) => column.id), ["ppid", "user", "pid"]);
    config.meters.left.length = 0;
    strict_1.default.equal((0, config_1.defaultConfig)().meters.left.length, 3);
});
