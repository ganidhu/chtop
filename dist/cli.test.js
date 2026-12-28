"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const strict_1 = __importDefault(require("node:assert/strict"));
const node_test_1 = __importDefault(require("node:test"));
const node_child_process_1 = require("node:child_process");
const node_path_1 = __importDefault(require("node:path"));
const cli_1 = require("./cli");
(0, node_test_1.default)("parses compare queries with optional vs", () => {
    const parsed = (0, cli_1.parseCli)(["safari", "vs", "chrome"]);
    strict_1.default.equal(parsed.options?.left, "safari");
    strict_1.default.equal(parsed.options?.right, "chrome");
    strict_1.default.equal(parsed.options?.mode, "tui");
});
(0, node_test_1.default)("parses output modes and numeric options", () => {
    const parsed = (0, cli_1.parseCli)(["a", "b", "--json", "--interval=2", "--sort", "rss", "--top=8", "--theme", "light"]);
    strict_1.default.equal(parsed.options?.mode, "json");
    strict_1.default.equal(parsed.options?.interval, 2);
    strict_1.default.equal(parsed.options?.sort, "rss");
    strict_1.default.equal(parsed.options?.top, 8);
    strict_1.default.equal(parsed.options?.theme, "light");
});
(0, node_test_1.default)("demo can use default apps", () => {
    const parsed = (0, cli_1.parseCli)(["--demo"]);
    strict_1.default.equal(parsed.options?.left, "aside");
    strict_1.default.equal(parsed.options?.right, "rex");
});
(0, node_test_1.default)("plain compatibility flag does not become text output", () => {
    const parsed = (0, cli_1.parseCli)(["a", "b", "--plain"]);
    strict_1.default.equal(parsed.options?.mode, "tui");
});
(0, node_test_1.default)("rejects bad arity and options", () => {
    strict_1.default.match((0, cli_1.parseCli)(["only-one"]).error ?? "", /expected two apps/);
    strict_1.default.match((0, cli_1.parseCli)(["a", "b", "--sort", "bogus"]).error ?? "", /--sort/);
});
(0, node_test_1.default)("no app or one app opens the full view, two compare", () => {
    strict_1.default.deepEqual((0, cli_1.route)([]).htop, { mode: "tui", demo: false, interval: 1, sort: "cpu", tree: false, top: 24 });
    strict_1.default.equal((0, cli_1.route)(["safari"]).htop?.app, "safari");
    strict_1.default.equal((0, cli_1.route)(["safari"]).compare, undefined);
    strict_1.default.equal((0, cli_1.route)(["safari", "chrome"]).compare?.right, "chrome");
    strict_1.default.equal((0, cli_1.route)(["safari", "vs", "chrome", "--once"]).compare?.mode, "once");
});
(0, node_test_1.default)("a spelled out comparison still needs two apps", () => {
    strict_1.default.match((0, cli_1.route)(["safari", "vs"]).error ?? "", /expected two apps/);
    strict_1.default.match((0, cli_1.route)(["a", "b", "c"]).error ?? "", /expected two apps/);
    strict_1.default.equal((0, cli_1.route)(["compare", "--demo"]).compare?.left, "aside");
    strict_1.default.equal((0, cli_1.route)(["--demo"]).htop?.demo, true);
});
(0, node_test_1.default)("full view options work with and without an equals sign", () => {
    const spaced = (0, cli_1.route)(["--demo", "--sort", "time", "--interval", "2", "--tree", "--user", "root", "--top", "5", "--theme", "dark", "--json"]);
    const joined = (0, cli_1.route)(["--demo", "--sort=time", "--interval=2", "-t", "--user=root", "--top=5", "--theme=dark", "--json"]);
    strict_1.default.deepEqual(spaced, joined);
    strict_1.default.deepEqual(spaced.htop, { mode: "json", demo: true, interval: 2, sort: "time", tree: true, user: "root", top: 5, theme: "dark", given: ["sort", "interval", "tree", "user", "top", "theme"] });
});
(0, node_test_1.default)("option values are not mistaken for apps", () => {
    const { htop } = (0, cli_1.route)(["--user", "root", "--sort", "rss", "safari"]);
    strict_1.default.equal(htop?.app, "safari");
    strict_1.default.equal(htop?.sort, "res");
});
(0, node_test_1.default)("full view options are checked", () => {
    strict_1.default.match((0, cli_1.route)(["--sort", "bogus"]).error ?? "", /--sort takes/);
    strict_1.default.match((0, cli_1.route)(["--interval", "0"]).error ?? "", /--interval/);
    strict_1.default.match((0, cli_1.route)(["--interval"]).error ?? "", /--interval/);
    strict_1.default.match((0, cli_1.route)(["--top", "x"]).error ?? "", /--top/);
    strict_1.default.match((0, cli_1.route)(["--user"]).error ?? "", /--user/);
    strict_1.default.match((0, cli_1.route)(["--theme=blue"]).error ?? "", /--theme/);
    strict_1.default.match((0, cli_1.route)(["--bogus"]).error ?? "", /unknown option/);
    strict_1.default.match((0, cli_1.route)(["--tree=yes"]).error ?? "", /unknown option/);
    strict_1.default.equal((0, cli_1.route)(["safari", "--help"]).help, true);
});
/** Runs the launcher with echo standing in for htop. */
function launch(...args) {
    const result = (0, node_child_process_1.spawnSync)(process.execPath, [node_path_1.default.join(__dirname, "..", "bin", "chtop.cjs"), ...args], {
        encoding: "utf8",
        env: { ...process.env, HTOP: "echo" },
    });
    return { ...result, stdout: result.stdout.trim() };
}
(0, node_test_1.default)("the real htop stays reachable", () => {
    strict_1.default.equal(launch("--legacy-htop").stdout, "");
    strict_1.default.equal(launch("--legacy-htop").status, 0);
    strict_1.default.equal(launch("--htop", "safari").stdout, "--filter=safari");
    strict_1.default.equal(launch("--plain", "safari").stdout, "--filter=safari");
    strict_1.default.equal(launch("--", "-t", "--sort-key=PERCENT_CPU").stdout, "-t --sort-key=PERCENT_CPU");
    strict_1.default.equal(launch("--", "-h").stdout, "-h");
    strict_1.default.equal(launch("--htop", "a", "b").status, 2);
});
(0, node_test_1.default)("the launcher prints snapshots for both views", () => {
    const full = launch("--demo", "--once");
    strict_1.default.equal(full.status, 0);
    strict_1.default.equal(full.stdout, launch("--demo", "--once").stdout);
    strict_1.default.match(full.stdout, /47 processes/);
    strict_1.default.equal(JSON.parse(launch("--demo", "--json", "--top", "3").stdout).processes.length, 3);
    strict_1.default.match(launch("--demo", "safari", "vs", "chrome", "--once").stdout, /== safari ==/);
    strict_1.default.equal(launch("a", "b", "c").status, 2);
});
