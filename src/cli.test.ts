import assert from "node:assert/strict";
import test from "node:test";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { parseCli, route } from "./cli";

test("parses compare queries with optional vs", () => {
  const parsed = parseCli(["safari", "vs", "chrome"]);
  assert.equal(parsed.options?.left, "safari");
  assert.equal(parsed.options?.right, "chrome");
  assert.equal(parsed.options?.mode, "tui");
});

test("parses output modes and numeric options", () => {
  const parsed = parseCli(["a", "b", "--json", "--interval=2", "--sort", "rss", "--top=8", "--theme", "light"]);
  assert.equal(parsed.options?.mode, "json");
  assert.equal(parsed.options?.interval, 2);
  assert.equal(parsed.options?.sort, "rss");
  assert.equal(parsed.options?.top, 8);
  assert.equal(parsed.options?.theme, "light");
});

test("demo can use default apps", () => {
  const parsed = parseCli(["--demo"]);
  assert.equal(parsed.options?.left, "aside");
  assert.equal(parsed.options?.right, "rex");
});

test("plain compatibility flag does not become text output", () => {
  const parsed = parseCli(["a", "b", "--plain"]);
  assert.equal(parsed.options?.mode, "tui");
});

test("rejects bad arity and options", () => {
  assert.match(parseCli(["only-one"]).error ?? "", /expected two apps/);
  assert.match(parseCli(["a", "b", "--sort", "bogus"]).error ?? "", /--sort/);
});

test("no app or one app opens the full view, two compare", () => {
  assert.deepEqual(route([]).htop, { mode: "tui", demo: false, interval: 1, sort: "cpu", tree: false, top: 24 });
  assert.equal(route(["safari"]).htop?.app, "safari");
  assert.equal(route(["safari"]).compare, undefined);
  assert.equal(route(["safari", "chrome"]).compare?.right, "chrome");
  assert.equal(route(["safari", "vs", "chrome", "--once"]).compare?.mode, "once");
});

test("a spelled out comparison still needs two apps", () => {
  assert.match(route(["safari", "vs"]).error ?? "", /expected two apps/);
  assert.match(route(["a", "b", "c"]).error ?? "", /expected two apps/);
  assert.equal(route(["compare", "--demo"]).compare?.left, "aside");
  assert.equal(route(["--demo"]).htop?.demo, true);
});

test("full view options work with and without an equals sign", () => {
  const spaced = route(["--demo", "--sort", "time", "--interval", "2", "--tree", "--user", "root", "--top", "5", "--theme", "dark", "--json"]);
  const joined = route(["--demo", "--sort=time", "--interval=2", "-t", "--user=root", "--top=5", "--theme=dark", "--json"]);
  assert.deepEqual(spaced, joined);
  assert.deepEqual(spaced.htop, { mode: "json", demo: true, interval: 2, sort: "time", tree: true, user: "root", top: 5, theme: "dark", given: ["sort", "interval", "tree", "user", "top", "theme"] });
});

test("option values are not mistaken for apps", () => {
  const { htop } = route(["--user", "root", "--sort", "rss", "safari"]);
  assert.equal(htop?.app, "safari");
  assert.equal(htop?.sort, "res");
});

test("full view options are checked", () => {
  assert.match(route(["--sort", "bogus"]).error ?? "", /--sort takes/);
  assert.match(route(["--interval", "0"]).error ?? "", /--interval/);
  assert.match(route(["--interval"]).error ?? "", /--interval/);
  assert.match(route(["--top", "x"]).error ?? "", /--top/);
  assert.match(route(["--user"]).error ?? "", /--user/);
  assert.match(route(["--theme=blue"]).error ?? "", /--theme/);
  assert.match(route(["--bogus"]).error ?? "", /unknown option/);
  assert.match(route(["--tree=yes"]).error ?? "", /unknown option/);
  assert.equal(route(["safari", "--help"]).help, true);
});

/** Runs the launcher with echo standing in for htop. */
function launch(...args: string[]) {
  const result = spawnSync(process.execPath, [path.join(__dirname, "..", "bin", "chtop.cjs"), ...args], {
    encoding: "utf8",
    env: { ...process.env, HTOP: "echo" },
  });
  return { ...result, stdout: result.stdout.trim() };
}

test("the real htop stays reachable", () => {
  assert.equal(launch("--legacy-htop").stdout, "");
  assert.equal(launch("--legacy-htop").status, 0);
  assert.equal(launch("--htop", "safari").stdout, "--filter=safari");
  assert.equal(launch("--plain", "safari").stdout, "--filter=safari");
  assert.equal(launch("--", "-t", "--sort-key=PERCENT_CPU").stdout, "-t --sort-key=PERCENT_CPU");
  assert.equal(launch("--", "-h").stdout, "-h");
  assert.equal(launch("--htop", "a", "b").status, 2);
});

test("the launcher prints snapshots for both views", () => {
  const full = launch("--demo", "--once");
  assert.equal(full.status, 0);
  assert.equal(full.stdout, launch("--demo", "--once").stdout);
  assert.match(full.stdout, /47 processes/);
  assert.equal(JSON.parse(launch("--demo", "--json", "--top", "3").stdout).processes.length, 3);
  assert.match(launch("--demo", "safari", "vs", "chrome", "--once").stdout, /== safari ==/);
  assert.equal(launch("a", "b", "c").status, 2);
});
