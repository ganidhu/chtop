import { createRoot } from "@zenbu-labs/pixel";
import type { EngineKeyEvent } from "@zenbu-labs/pixel";
import type { ReactElement } from "react";
import { HELP, route, type CliOptions, type HtopOptions } from "./cli";
import { loadConfig } from "./core/config";
import { App } from "./ui/app";
import { applyStartupConfig, extensions } from "./ui/htop/extensions";
import { handleKey } from "./ui/htop/keys";
import { HtopStore } from "./ui/htop/store";
import { HtopApp } from "./ui/htop/view";
import { CompareStore } from "./ui/store";

// The launcher draws an inline loader under the command until the full screen is ready.
const loaderPid = Number(process.env.GTOP_LOADER_PID);
if (Number.isInteger(loaderPid) && loaderPid > 0) {
  try {
    process.kill(loaderPid, "SIGUSR2");
    // Give the launcher a moment to clear its inline line before the full screen draws.
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
  } catch {}
}

/** One of the two views: what it draws and how it takes keys. */
interface Screen {
  title: string;
  store: { start(): void; stop(): void };
  onKey(event: EngineKeyEvent): boolean | undefined;
  element(): ReactElement;
}

const quit = () => {
  screen.store.stop();
  root.stop();
};

function compareScreen(options: CliOptions): Screen {
  const store = new CompareStore(options);
  return {
    title: `gtop · ${options.left} vs ${options.right}`,
    store,
    onKey(event) {
      if (event.kind === "release") return;
      const { key, mods } = event;
      if (mods.ctrl && key === "c") return quit(), true;
      if (mods.ctrl || mods.alt || mods.super) return;
      switch (key) {
        case "q":
        case "escape":
          return quit(), true;
        case "s":
          return store.toggleSort(), true;
        case "x":
          return store.swap(), true;
        case "space":
        case " ":
          return store.togglePaused(), true;
        case "r":
          return void store.refresh(true), true;
      }
      return undefined;
    },
    element: () => <App root={root} store={store} forceTheme={options.theme} quit={quit} />,
  };
}

function htopScreen(options: HtopOptions): Screen {
  const store = new HtopStore(options, { onSample: extensions.onSample });
  applyStartupConfig(store, loadConfig().config, options);
  return {
    title: options.app ? `gtop · ${options.app}` : "gtop",
    store,
    onKey: (event) => handleKey(event, { store, hooks: extensions, quit }),
    element: () => <HtopApp root={root} store={store} hooks={extensions} quit={quit} />,
  };
}

const parsed = route(process.argv.slice(2));

if (parsed.help) {
  process.stdout.write(HELP);
  process.exit(0);
}
if (parsed.error || !(parsed.compare || parsed.htop)) {
  process.stderr.write(`gtop: ${parsed.error ?? "invalid arguments"}\n\n${HELP}`);
  process.exit(2);
}

const screen = parsed.compare ? compareScreen(parsed.compare) : htopScreen(parsed.htop!);

const root = createRoot({
  name: "gtop",
  onKey: (event) => screen.onKey(event),
  onResize() {
    render();
  },
});

function render() {
  root.render(screen.element());
}

root.setTitle(screen.title);
render();
screen.store.start();
