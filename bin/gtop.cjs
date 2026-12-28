#!/usr/bin/env node
"use strict";

// Launcher structure adapted from govijr/fix-storage (MIT), mainly for the
// Linux graphics-runtime preflight and the one-time AppArmor explanation.

const { spawn, spawnSync } = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const args = process.argv.slice(2);
const dashdash = args.indexOf("--");
const controlArgs = dashdash >= 0 ? args.slice(0, dashdash) : args;
const appDir = path.resolve(__dirname, "..");
const linux = process.platform === "linux";

function cli() {
  try {
    return require(path.join(appDir, "dist", "cli.js"));
  } catch {
    process.stderr.write("gtop: the CLI is not built yet. Run npm run compile first.\n");
    process.exit(1);
  }
}

if (controlArgs.includes("-h") || controlArgs.includes("--help")) {
  process.stdout.write(cli().HELP);
  process.exit(0);
}

function runPlain(note) {
  if (note) process.stderr.write(`gtop: ${note}\n\n`);
  require(path.join(appDir, "dist", "plain-entry.js"))
    .runPlain(args)
    .then((code) => process.exit(code))
    .catch((error) => {
      process.stderr.write(`gtop: ${error && error.message ? error.message : error}\n`);
      process.exit(1);
    });
}

const CYAN = [34, 211, 238];
const GREEN = [74, 222, 128];

function mixRgb(a, b, t) {
  return a.map((v, i) => Math.round(v + (b[i] - v) * t));
}

function ansi(rgb, text) {
  return `\x1b[38;2;${rgb[0]};${rgb[1]};${rgb[2]}m${text}`;
}

/** A one-line dot-matrix loader drawn under the command, until the full screen takes over. */
function startLoader() {
  if (!process.stderr.isTTY) return { stop() {} };
  let frame = 0;
  let stopped = false;
  const paint = () => {
    const t = frame * 0.055;
    let word = "";
    [..."gtop"].forEach((letter, i) => {
      const tint = mixRgb(CYAN, GREEN, (Math.sin(t * 1.8 + i * 0.8) + 1) / 2);
      word += `\x1b[1m${ansi(tint, letter)}`;
    });
    const dots = Array.from({ length: 9 }, (_, i) => {
      const k = 0.5 + 0.5 * Math.sin(t * 5 - i * 0.55);
      const glyph = k > 0.72 ? "●" : k > 0.38 ? "•" : "·";
      const color = k > 0.38 ? mixRgb(CYAN, GREEN, i / 8) : [70, 70, 70];
      return ansi(color, glyph);
    }).join(" ");
    const ellipsis = ".".repeat(1 + (frame % 3)) + " ".repeat(2 - (frame % 3));
    process.stderr.write(`\r\x1b[2K${word}\x1b[0m  ${dots}  \x1b[38;2;150;150;150mreading processes\x1b[0m ${ansi(CYAN, ellipsis)}`);
    frame++;
  };
  process.stderr.write("\x1b[?25l");
  paint();
  const timer = setInterval(paint, 55);
  return {
    stop() {
      if (stopped) return;
      stopped = true;
      clearInterval(timer);
      process.stderr.write("\r\x1b[2K\x1b[?25h");
    },
  };
}

function readSetting(file) {
  try {
    return fs.readFileSync(file, "utf8").trim();
  } catch {
    return null;
  }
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
    process.stderr.write(`gtop: cannot launch htop: ${result.error.message}\n`);
    process.exit(1);
  }
  process.exit(result.status === null ? 1 : result.status);
}

function saveTheme() {
  const source = path.join(appDir, "theme", "htop", "htoprc");
  const destinationDir = path.join(require("node:os").homedir(), ".config", "htop");
  const destination = path.join(destinationDir, "htoprc");
  if (!fs.existsSync(source)) {
    process.stderr.write("gtop: theme file missing, cannot install\n");
    process.exit(1);
  }
  fs.mkdirSync(destinationDir, { recursive: true });
  if (fs.existsSync(destination)) {
    fs.copyFileSync(destination, `${destination}.bak`);
    process.stdout.write(`gtop: backed up ${destination} -> ${destination}.bak\n`);
  }
  fs.copyFileSync(source, destination);
  process.stdout.write(`gtop: theme installed to ${destination}\n`);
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
      "gtop: one-time setup for the graphics view.\n\n" +
        "Its bundled chromium sandbox needs user namespaces, which this system (Ubuntu 23.10\n" +
        `and later) allows only for programs with an AppArmor profile. This writes one, for\n` +
        `gtop's own copy of chromium only, at ${profile}.\n` +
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

function launchGraphical(bin) {
  return new Promise((resolve) => {
    const loader = startLoader();
    const child = spawn(process.execPath, [bin, appDir, "--", ...args], {
      stdio: "inherit",
      env: { ...process.env, GTOP_LOADER_PID: String(process.pid) },
    });
    let settled = false;
    const stopLoader = () => loader.stop();
    const finish = (status) => {
      if (settled) return;
      settled = true;
      process.off("SIGUSR2", stopLoader);
      loader.stop();
      resolve(status);
    };
    process.on("SIGUSR2", stopLoader);
    process.on("SIGINT", () => {});
    process.on("SIGTERM", () => {
      try {
        child.kill("SIGTERM");
      } catch {}
    });
    child.on("error", () => finish(1));
    child.on("close", (code, signal) => finish(code ?? (signal === "SIGINT" ? 130 : signal ? 128 : 1)));
  });
}

if (controlArgs.includes("--save-theme")) saveTheme();

if (dashdash >= 0) execHtop(args.slice(dashdash + 1), controlArgs.includes("--plain"));

const snapshotRequested = controlArgs.includes("--once") || controlArgs.includes("--text") || controlArgs.includes("--json");
const legacy = controlArgs.includes("--legacy-htop") || controlArgs.includes("--htop");
const { apps, comparing } = cli().namedApps(controlArgs);
if (apps.length > 2) {
  process.stderr.write(`gtop: too many apps (${apps.join(" ")}). Compare two at a time.\n`);
  process.exit(2);
}
if (legacy && (apps.length > 1 || snapshotRequested || controlArgs.includes("--demo"))) {
  process.stderr.write("gtop: --legacy-htop opens the real htop, for all processes or one app.\n");
  process.exit(2);
}
// --plain has always meant htop with its own config; snapshots and comparisons ignore it.
if (legacy || (controlArgs.includes("--plain") && apps.length < 2 && !comparing && !snapshotRequested && !controlArgs.includes("--demo"))) {
  execHtop(apps.length > 0 ? [`--filter=${apps[0]}`] : [], controlArgs.includes("--plain"));
}

const parsed = cli().route(args);
if (parsed.error) {
  process.stderr.write(`gtop: ${parsed.error}\n\n${cli().HELP}`);
  process.exit(2);
}

if (snapshotRequested || !process.stdout.isTTY || !process.stdin.isTTY) {
  runPlain();
} else {
  const pixel = require.resolve("@zenbu-labs/pixel/package.json", { paths: [appDir] });
  const pixelDir = path.dirname(pixel);
  if (!linux || linuxPreflight(pixelDir)) {
    const bin = path.join(pixelDir, "dist", "bin.js");
    launchGraphical(bin).then((status) => {
      if (status !== 0 && status !== 130 && linux) {
        process.stderr.write(
          "gtop: the graphics view stopped. If it keeps failing, `gtop --demo --once`\n" +
            "checks the text path and the log above helps diagnose the graphics runtime.\n",
        );
      }
      process.exit(status);
    });
  }
}
