#!/usr/bin/env node
"use strict";

// Launcher structure adapted from govijr/fix-storage (MIT), mainly for the
// Linux graphics-runtime preflight and the one-time AppArmor explanation.

const { spawnSync } = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const args = process.argv.slice(2);
const dashdash = args.indexOf("--");
const controlArgs = dashdash >= 0 ? args.slice(0, dashdash) : args;
const appDir = path.resolve(__dirname, "..");
const linux = process.platform === "linux";

function helpText() {
  return `chtop: compare two apps side by side, and launch htop the rest of the time.

Usage:
  chtop                          launch htop with the chtop theme
  chtop <app>                    launch htop filtered to one app
  chtop <app1> [vs] <app2>       live graphical comparison
  chtop compare <app1> <app2>    same
  chtop <app1> <app2> --once     one text snapshot
  chtop <app1> <app2> --json     one JSON snapshot
  chtop --demo [app1 app2]       made-up live comparison data
  chtop -- <htop args...>        pass arguments straight to htop
  chtop --plain                  use your own htop config
  chtop --save-theme             install the chtop htop theme

Compare options:
  --interval <s>   refresh seconds, default 1
  --sort <k>       cpu, mem or rss, default cpu
  --top <n>        maximum process rows per app, default 24
  --theme <t>      light or dark; default follows the terminal
  -h, --help       show this help

Keys in the live compare view: q quit · s sort · x swap · space pause · r refresh
`;
}

if (controlArgs.includes("-h") || controlArgs.includes("--help")) {
  process.stdout.write(helpText());
  process.exit(0);
}

function runPlain(note) {
  if (note) process.stderr.write(`chtop: ${note}\n\n`);
  require(path.join(appDir, "dist", "plain-entry.js"))
    .runPlain(args)
    .then((code) => process.exit(code))
    .catch((error) => {
      process.stderr.write(`chtop: ${error && error.message ? error.message : error}\n`);
      process.exit(1);
    });
}

function readSetting(file) {
  try {
    return fs.readFileSync(file, "utf8").trim();
  } catch {
    return null;
  }
}

function positionalArgs(list) {
  const positional = [];
  for (let i = 0; i < list.length; i++) {
    const arg = list[i];
    if (arg === "--") break;
    if (["--interval", "--sort", "--top", "--theme"].includes(arg)) {
      i++;
      continue;
    }
    if (arg === "compare" || arg.toLowerCase() === "vs") continue;
    if (arg.startsWith("-")) continue;
    positional.push(arg);
  }
  return positional;
}

function htopEnvironment(plain) {
  const env = { ...process.env };
  const themeHome = path.join(appDir, "theme");
  const themeRc = path.join(themeHome, "htop", "htoprc");
  if (!plain && fs.existsSync(themeRc)) env.XDG_CONFIG_HOME = themeHome;
  return env;
}

function execHtop(htopArgs, plain) {
  const result = spawnSync(process.env.HTOP || "htop", htopArgs, {
    stdio: "inherit",
    env: htopEnvironment(plain),
  });
  if (result.error) {
    process.stderr.write(`chtop: cannot launch htop: ${result.error.message}\n`);
    process.exit(1);
  }
  process.exit(result.status === null ? 1 : result.status);
}

function saveTheme() {
  const source = path.join(appDir, "theme", "htop", "htoprc");
  const destinationDir = path.join(require("node:os").homedir(), ".config", "htop");
  const destination = path.join(destinationDir, "htoprc");
  if (!fs.existsSync(source)) {
    process.stderr.write("chtop: theme file missing, cannot install\n");
    process.exit(1);
  }
  fs.mkdirSync(destinationDir, { recursive: true });
  if (fs.existsSync(destination)) {
    fs.copyFileSync(destination, `${destination}.bak`);
    process.stdout.write(`chtop: backed up ${destination} -> ${destination}.bak\n`);
  }
  fs.copyFileSync(source, destination);
  process.stdout.write(`chtop: theme installed to ${destination}\n`);
  process.exit(0);
}

/** Reads fd 0 directly, avoiding process.stdin's non-blocking mode. */
function confirm(question) {
  process.stderr.write(question);
  const answer = Buffer.alloc(64);
  const pause = new Int32Array(new SharedArrayBuffer(4));
  let read = 0;
  for (;;) {
    try {
      read = fs.readSync(0, answer, 0, answer.length, null);
      break;
    } catch (error) {
      if (!error || error.code !== "EAGAIN") return false;
      Atomics.wait(pause, 0, 0, 50);
    }
  }
  return /^\s*y(es)?\s*$/i.test(answer.toString("utf8", 0, read));
}

/**
 * The graphics view runs on bundled chromium, whose sandbox some Linux
 * systems restrict. Explain the one-time AppArmor profile instead of failing
 * inside electron, and fall back to a text snapshot when declined.
 */
function linuxPreflight(pixelDir) {
  const dist = path.join(pixelDir, "electron", "dist");
  const electron = path.join(dist, "pixel");
  if (!fs.existsSync(path.join(dist, ".zenbu-electron-sha256"))) {
    runPlain(
      "the graphics runtime is not installed, so here is a text snapshot instead.\n" +
        "Run npm install again so @zenbu-labs/pixel can download it.",
    );
    return false;
  }
  if (process.getuid && process.getuid() === 0) {
    runPlain("the graphics view does not run as root, so here is a text snapshot instead.");
    return false;
  }

  const helper = fs.statSync(path.join(dist, "chrome-sandbox"), { throwIfNoEntry: false });
  if (helper && helper.uid === 0 && (helper.mode & 0o4000) !== 0) return true;

  let resolved = electron;
  try {
    resolved = fs.realpathSync(electron);
  } catch {}
  const slug = crypto.createHash("sha256").update(resolved).digest("hex").slice(0, 12);
  const profile = `/etc/apparmor.d/pixel-${slug}`;
  if ((readSetting(profile) || "").includes(resolved)) return true;

  if (readSetting("/proc/sys/user/max_user_namespaces") === "0" || readSetting("/proc/sys/kernel/unprivileged_userns_clone") === "0") {
    runPlain(
      "this system turns off user namespaces, which the graphics view's sandbox needs,\n" +
        "so here is a text snapshot instead. To allow them:\n" +
        "  sudo sysctl -w user.max_user_namespaces=15000 kernel.unprivileged_userns_clone=1",
    );
    return false;
  }

  if (readSetting("/proc/sys/kernel/apparmor_restrict_unprivileged_userns") === "1") {
    const script = path.join(pixelDir, "scripts", "apparmor.sh");
    const command = `sudo bash ${script} ${resolved}`;
    process.stderr.write(
      "chtop: one-time setup for the graphics view.\n\n" +
        "Its bundled chromium sandbox needs user namespaces, which this system (Ubuntu 23.10\n" +
        `and later) allows only for programs with an AppArmor profile. This writes one, for\n` +
        `chtop's own copy of chromium only, at ${profile}.\n` +
        "It needs sudo once; later runs need nothing.\n\n",
    );
    if (require("node:tty").isatty(0) && confirm("Set it up now? [y/N] ")) {
      process.stderr.write("\n");
      const setup = spawnSync("bash", [script, resolved], { stdio: "inherit" });
      if (setup.status === 0) return true;
      runPlain(`the setup did not finish, so here is a text snapshot instead. To retry:\n  ${command}`);
      return false;
    }
    runPlain(`skipped. Here is a text snapshot instead. To set it up later:\n  ${command}`);
    return false;
  }
  return true;
}

if (controlArgs.includes("--save-theme")) saveTheme();

if (dashdash >= 0) execHtop(args.slice(dashdash + 1), controlArgs.includes("--plain"));

const positional = positionalArgs(args);
const snapshotRequested = controlArgs.includes("--once") || controlArgs.includes("--text") || controlArgs.includes("--json");
if (!controlArgs.includes("--demo") && !snapshotRequested && positional.length === 0) execHtop([], controlArgs.includes("--plain"));
if (!controlArgs.includes("--demo") && !snapshotRequested && positional.length === 1) execHtop([`--filter=${positional[0]}`], controlArgs.includes("--plain"));
if (positional.length > 2) {
  process.stderr.write(`chtop: too many apps (${positional.join(" ")}). Compare two at a time.\n`);
  process.exit(2);
}

try {
  const parsed = require(path.join(appDir, "dist", "cli.js")).parseCli(args);
  if (parsed.error) {
    process.stderr.write(`chtop: ${parsed.error}\n\n${helpText()}`);
    process.exit(2);
  }
} catch (error) {
  process.stderr.write(`chtop: the CLI is not built yet. Run npm run build first.\n`);
  process.exit(1);
}

if (controlArgs.includes("--once") || controlArgs.includes("--text") || controlArgs.includes("--json") || !process.stdout.isTTY || !process.stdin.isTTY) {
  runPlain();
} else {
  const pixel = require.resolve("@zenbu-labs/pixel/package.json", { paths: [appDir] });
  const pixelDir = path.dirname(pixel);
  if (!linux || linuxPreflight(pixelDir)) {
    const bin = path.join(pixelDir, "dist", "bin.js");
    const result = spawnSync(process.execPath, [bin, appDir, "--", ...args], { stdio: "inherit" });
    const status = result.status === null ? 1 : result.status;
    if (status !== 0 && status !== 130 && linux) {
      process.stderr.write(
        "chtop: the graphics view stopped. If it keeps failing, `chtop --demo aside rex --once`\n" +
          "checks the text path and the log above helps diagnose the graphics runtime.\n",
      );
    }
    process.exit(status);
  }
}
