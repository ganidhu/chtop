import assert from "node:assert/strict";
import test from "node:test";
import { parseCli } from "./cli";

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
