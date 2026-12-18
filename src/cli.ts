import type { SortKey } from "./core/processes";

export interface CliOptions {
  left: string;
  right: string;
  mode: "tui" | "once" | "json";
  demo: boolean;
  interval: number;
  sort: SortKey;
  top: number;
  theme?: "light" | "dark";
}

export interface ParseResult {
  options?: CliOptions;
  error?: string;
  help?: boolean;
}

export const HELP = `chtop: compare two apps side by side.

Usage:
  chtop <app1> [vs] <app2>       live graphical comparison
  chtop compare <app1> <app2>    same
  chtop <app1> <app2> --once     one text snapshot
  chtop <app1> <app2> --text     same as --once
  chtop <app1> <app2> --json     one JSON snapshot
  chtop --demo [app1 app2]       made-up live data; reads no processes

Options:
  --interval <s>   refresh seconds, default 1
  --sort <k>       cpu, mem or rss, default cpu
  --top <n>        maximum process rows per app, default 24
  --theme <t>      light or dark; default follows the terminal
  -h, --help       show this help

Keys in the live view: q quit · s sort · x swap · space pause · r refresh
`;

function numberArg(argv: string[], i: number, name: string): number | null {
  const value = argv[i + 1];
  if (!value) return null;
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

export function parseCli(argv: string[]): ParseResult {
  const positional: string[] = [];
  let mode: CliOptions["mode"] = "tui";
  let demo = false;
  let interval = 1;
  let sort: SortKey = "cpu";
  let top = 24;
  let theme: CliOptions["theme"];

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "-h" || arg === "--help" || arg === "help") return { help: true };
    if (arg === "--demo") {
      demo = true;
      continue;
    }
    if (arg === "--once" || arg === "--text") {
      mode = "once";
      continue;
    }
    if (arg === "--plain") continue;
    if (arg === "--json") {
      mode = "json";
      continue;
    }
    if (arg === "--interval") {
      const value = numberArg(argv, i, arg);
      if (!value) return { error: "--interval needs a positive number of seconds" };
      interval = value;
      i++;
      continue;
    }
    if (arg.startsWith("--interval=")) {
      const value = Number.parseFloat(arg.slice("--interval=".length));
      if (!Number.isFinite(value) || value <= 0) return { error: "--interval needs a positive number of seconds" };
      interval = value;
      continue;
    }
    if (arg === "--sort") {
      const value = argv[++i];
      if (!value || !["cpu", "mem", "rss"].includes(value)) return { error: "--sort takes cpu, mem or rss" };
      sort = value as SortKey;
      continue;
    }
    if (arg.startsWith("--sort=")) {
      const value = arg.slice("--sort=".length);
      if (!["cpu", "mem", "rss"].includes(value)) return { error: "--sort takes cpu, mem or rss" };
      sort = value as SortKey;
      continue;
    }
    if (arg === "--top") {
      const value = numberArg(argv, i, arg);
      if (!value) return { error: "--top needs a positive number" };
      top = Math.floor(value);
      i++;
      continue;
    }
    if (arg.startsWith("--top=")) {
      const value = Number.parseFloat(arg.slice("--top=".length));
      if (!Number.isFinite(value) || value <= 0) return { error: "--top needs a positive number" };
      top = Math.floor(value);
      continue;
    }
    if (arg === "--theme") {
      const value = argv[++i];
      if (value !== "light" && value !== "dark") return { error: "--theme takes light or dark" };
      theme = value;
      continue;
    }
    if (arg.startsWith("--theme=")) {
      const value = arg.slice("--theme=".length);
      if (value !== "light" && value !== "dark") return { error: "--theme takes light or dark" };
      theme = value;
      continue;
    }
    if (arg === "compare") continue;
    if (arg.toLowerCase() === "vs") continue;
    if (arg.startsWith("-")) return { error: `unknown option ${arg}` };
    positional.push(arg);
  }

  if (positional.length === 0 && demo) positional.push("aside", "rex");
  if (positional.length !== 2) {
    return { error: positional.length === 0 ? "name two apps to compare" : `expected two apps, got ${positional.length}` };
  }
  return {
    options: {
      left: positional[0],
      right: positional[1],
      mode,
      demo,
      interval,
      sort,
      top,
      theme,
    },
  };
}
