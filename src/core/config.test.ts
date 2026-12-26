import assert from "node:assert/strict";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import { COLUMN_IDS, defaultConfig, defaultConfigPath, loadConfig, moveColumn, sanitizeConfig, saveConfig, toggleColumn, visibleColumns } from "./config";

function tempDir(t: TestContext): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), "chtop-config-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test("the default path is ~/.config/chtop/config.json", () => {
  assert.equal(defaultConfigPath("/home/me"), "/home/me/.config/chtop/config.json");
});

test("a missing file gives defaults without an error", (t) => {
  const file = path.join(tempDir(t), "config.json");
  assert.deepEqual(loadConfig(file), { path: file, source: "defaults", config: defaultConfig(), issues: [] });
  assert.equal(existsSync(file), false);
});

test("save creates private folders, round trips and leaves no temporary file", (t) => {
  const file = path.join(tempDir(t), "a", "b", "config.json");
  const config = moveColumn(toggleColumn(defaultConfig(), "ppid"), "command", -3);
  config.refreshMs = 2500;
  config.meters.right = [];
  assert.deepEqual(saveConfig(config, file), { ok: true, path: file });
  const loaded = loadConfig(file);
  assert.equal(loaded.source, "file");
  assert.deepEqual(loaded.issues, []);
  assert.deepEqual(loaded.config, config);
  assert.deepEqual(readdirSync(path.dirname(file)), ["config.json"]);
  assert.equal(statSync(file).mode & 0o777, 0o600);
});

test("save writes through a symlink", (t) => {
  const dir = tempDir(t);
  writeFileSync(path.join(dir, "real.json"), "{}");
  symlinkSync(path.join(dir, "real.json"), path.join(dir, "config.json"));
  assert.equal(saveConfig(defaultConfig(), path.join(dir, "config.json")).ok, true);
  assert.equal(lstatSync(path.join(dir, "config.json")).isSymbolicLink(), true);
  assert.equal(JSON.parse(readFileSync(path.join(dir, "real.json"), "utf8")).version, 1);
});

test("save reports failures instead of throwing", (t) => {
  const dir = tempDir(t);
  writeFileSync(path.join(dir, "file"), "");
  const blocked = saveConfig(defaultConfig(), path.join(dir, "file", "config.json"));
  assert.equal(blocked.ok, false);
  mkdirSync(path.join(dir, "folder"));
  assert.equal(saveConfig(defaultConfig(), path.join(dir, "folder")).ok, false);
  assert.deepEqual(readdirSync(dir).sort(), ["file", "folder"]);
});

test("a broken file gives defaults with an error and is left alone", (t) => {
  const file = path.join(tempDir(t), "config.json");
  writeFileSync(file, "{ nope");
  const loaded = loadConfig(file);
  assert.equal(loaded.source, "defaults");
  assert.match(loaded.error ?? "", /not valid JSON/);
  assert.equal(readFileSync(file, "utf8"), "{ nope");
});

test("sanitize keeps valid settings and names each bad one", () => {
  const { config, issues } = sanitizeConfig({
    columns: [{ id: "command", visible: true }, { id: "bogus" }, { id: "pid", visible: "yes" }, { id: "command" }],
    meters: { left: [{ type: "swap", style: "graph" }, { type: "toaster" }], right: "none" },
    display: { treeView: true, hideKernelThreads: 1 },
    sort: { column: "mem", descending: false },
    theme: { mode: "neon", accent: "red" },
    refreshMs: 5,
  });
  assert.deepEqual(config.columns.slice(0, 2), [{ id: "command", visible: true }, { id: "pid", visible: true }]);
  assert.equal(config.columns.length, COLUMN_IDS.length);
  assert.deepEqual(visibleColumns(config), ["command", "pid"]);
  assert.deepEqual(config.meters.left, [{ type: "swap", style: "graph" }]);
  assert.deepEqual(config.meters.right, defaultConfig().meters.right);
  assert.equal(config.display.treeView, true);
  assert.equal(config.display.hideKernelThreads, true);
  assert.deepEqual(config.sort, { column: "mem", descending: false });
  assert.deepEqual(config.theme, { mode: "auto", accent: "red" });
  assert.equal(config.refreshMs, 200);
  assert.equal(issues.length, 8);
});

test("sanitize survives any JSON value", () => {
  for (const value of [null, 3, "x", [], { columns: null, meters: [], display: 1, sort: null, theme: "x", refreshMs: "1" }]) assert.deepEqual(sanitizeConfig(value).config, defaultConfig());
});

test("the last visible column cannot be hidden", () => {
  let config = sanitizeConfig({ columns: COLUMN_IDS.map((id) => ({ id, visible: false })) }).config;
  assert.deepEqual(visibleColumns(config), ["command"]);
  config = toggleColumn(config, "command");
  assert.deepEqual(visibleColumns(config), ["command"]);
});

test("moving past either end changes nothing, and defaults are never shared", () => {
  const config = defaultConfig();
  assert.deepEqual(moveColumn(config, "pid", -1), config);
  assert.deepEqual(moveColumn(config, "pid", 2).columns.slice(0, 3).map((column) => column.id), ["ppid", "user", "pid"]);
  config.meters.left.length = 0;
  assert.equal(defaultConfig().meters.left.length, 3);
});
