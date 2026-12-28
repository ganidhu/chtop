"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.HELP = void 0;
exports.parseCli = parseCli;
exports.namedApps = namedApps;
exports.route = route;
const processes_1 = require("./core/processes");
exports.HELP = `gtop: Ganidhu's htop and graphical top, with a side by side view for two apps.

Usage:
  gtop                          every process, live
  gtop <app>                    one app's processes, live
  gtop <app1> [vs] <app2>       live comparison of two apps
  gtop compare <app1> <app2>    same
  gtop --demo [app] [app]       made-up data; reads no processes
  gtop --legacy-htop [app]      the real htop with the gtop theme
  gtop -- <htop args...>        pass arguments straight to htop
  gtop --plain                  the real htop with your own config
  gtop --save-theme             install the gtop theme for htop

Options:
  --once, --text   print one text snapshot and exit
  --json           print one JSON snapshot and exit
  --interval <s>   refresh seconds, default 1
  --sort <k>       cpu, mem or rss, default cpu; without a comparison also time,
                   virt, shr, pid, ppid, user, pri, ni, state, threads, started
                   or command
  --tree           start in tree view
  --user <name>    only this user's processes
  --top <n>        process rows in a snapshot, or per compared app, default 24
  --theme <t>      light or dark; default follows the terminal
  -h, --help       show this help

Keys: q quit · / search · \\ filter · s sort · t tree · u user · k kill · space pause · ? all keys
Keys when comparing: q quit · s sort · x swap · space pause · r refresh
`;
function numberArg(argv, i, name) {
    const value = argv[i + 1];
    if (!value)
        return null;
    const parsed = Number.parseFloat(value);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}
function parseCli(argv) {
    const positional = [];
    let mode = "tui";
    let demo = false;
    let interval = 1;
    let sort = "cpu";
    let top = 24;
    let theme;
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        if (arg === "-h" || arg === "--help" || arg === "help")
            return { help: true };
        if (arg === "--demo") {
            demo = true;
            continue;
        }
        if (arg === "--once" || arg === "--text") {
            mode = "once";
            continue;
        }
        if (arg === "--plain")
            continue;
        if (arg === "--json") {
            mode = "json";
            continue;
        }
        if (arg === "--interval") {
            const value = numberArg(argv, i, arg);
            if (!value)
                return { error: "--interval needs a positive number of seconds" };
            interval = value;
            i++;
            continue;
        }
        if (arg.startsWith("--interval=")) {
            const value = Number.parseFloat(arg.slice("--interval=".length));
            if (!Number.isFinite(value) || value <= 0)
                return { error: "--interval needs a positive number of seconds" };
            interval = value;
            continue;
        }
        if (arg === "--sort") {
            const value = argv[++i];
            if (!value || !["cpu", "mem", "rss"].includes(value))
                return { error: "--sort takes cpu, mem or rss" };
            sort = value;
            continue;
        }
        if (arg.startsWith("--sort=")) {
            const value = arg.slice("--sort=".length);
            if (!["cpu", "mem", "rss"].includes(value))
                return { error: "--sort takes cpu, mem or rss" };
            sort = value;
            continue;
        }
        if (arg === "--top") {
            const value = numberArg(argv, i, arg);
            if (!value)
                return { error: "--top needs a positive number" };
            top = Math.floor(value);
            i++;
            continue;
        }
        if (arg.startsWith("--top=")) {
            const value = Number.parseFloat(arg.slice("--top=".length));
            if (!Number.isFinite(value) || value <= 0)
                return { error: "--top needs a positive number" };
            top = Math.floor(value);
            continue;
        }
        if (arg === "--theme") {
            const value = argv[++i];
            if (value !== "light" && value !== "dark")
                return { error: "--theme takes light or dark" };
            theme = value;
            continue;
        }
        if (arg.startsWith("--theme=")) {
            const value = arg.slice("--theme=".length);
            if (value !== "light" && value !== "dark")
                return { error: "--theme takes light or dark" };
            theme = value;
            continue;
        }
        if (arg === "compare")
            continue;
        if (arg.toLowerCase() === "vs")
            continue;
        if (arg.startsWith("-"))
            return { error: `unknown option ${arg}` };
        positional.push(arg);
    }
    if (positional.length === 0 && demo)
        positional.push("aside", "rex");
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
const SORT_ALIASES = { rss: "res", pri: "priority", ni: "nice", cmd: "command" };
const VALUE_OPTIONS = ["--interval", "--sort", "--top", "--theme", "--user", "-u"];
/** Apps named on the command line, and whether a comparison was spelled out. */
function namedApps(argv) {
    const apps = [];
    let comparing = false;
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        if (VALUE_OPTIONS.includes(arg))
            i++;
        else if (arg === "compare" || arg.toLowerCase() === "vs")
            comparing = true;
        else if (!arg.startsWith("-"))
            apps.push(arg);
    }
    return { apps, comparing };
}
/** Picks the view a command line asks for: two apps compare, one or none get the full view. */
function route(argv) {
    if (argv.some((arg) => arg === "-h" || arg === "--help" || arg === "help"))
        return { help: true };
    const { apps, comparing } = namedApps(argv);
    if (comparing || apps.length > 1) {
        const { options, ...rest } = parseCli(argv);
        return { compare: options, ...rest };
    }
    return parseHtop(argv);
}
function parseHtop(argv) {
    const options = { mode: "tui", demo: false, interval: 1, sort: "cpu", tree: false, top: 24 };
    const given = new Set();
    for (let i = 0; i < argv.length; i++) {
        const equals = argv[i].startsWith("--") ? argv[i].indexOf("=") : -1;
        const name = equals < 0 ? argv[i] : argv[i].slice(0, equals);
        const value = () => (equals < 0 ? argv[++i] : argv[i].slice(equals + 1));
        if (equals >= 0 && !VALUE_OPTIONS.includes(name))
            return { error: `unknown option ${argv[i]}` };
        switch (name) {
            case "--demo":
                options.demo = true;
                break;
            case "--once":
            case "--text":
                options.mode = "once";
                break;
            case "--json":
                options.mode = "json";
                break;
            case "--tree":
            case "-t":
                options.tree = true;
                given.add("tree");
                break;
            case "--plain":
                break;
            case "--interval": {
                const seconds = Number(value() || NaN);
                if (!Number.isFinite(seconds) || seconds <= 0)
                    return { error: "--interval needs a positive number of seconds" };
                options.interval = seconds;
                given.add("interval");
                break;
            }
            case "--top": {
                const rows = Number(value() || NaN);
                if (!Number.isFinite(rows) || rows < 1)
                    return { error: "--top needs a positive number" };
                options.top = Math.floor(rows);
                given.add("top");
                break;
            }
            case "--sort": {
                const key = (value() ?? "").toLowerCase();
                const sort = SORT_ALIASES[key] ?? processes_1.PROCESS_SORT_KEYS.find((known) => known === key);
                if (!sort)
                    return { error: `--sort takes ${processes_1.PROCESS_SORT_KEYS.join(", ")}` };
                options.sort = sort;
                given.add("sort");
                break;
            }
            case "--user":
            case "-u": {
                const user = value();
                if (!user || user.startsWith("-"))
                    return { error: "--user needs a user name" };
                options.user = user;
                given.add("user");
                break;
            }
            case "--theme": {
                const theme = value();
                if (theme !== "light" && theme !== "dark")
                    return { error: "--theme takes light or dark" };
                options.theme = theme;
                given.add("theme");
                break;
            }
            default:
                if (argv[i].startsWith("-"))
                    return { error: `unknown option ${argv[i]}` };
                options.app = argv[i];
        }
    }
    if (given.size > 0)
        options.given = [...given];
    return { htop: options };
}
