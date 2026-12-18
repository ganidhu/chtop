import { createRoot } from "@zenbu-labs/pixel";
import { HELP, parseCli } from "./cli";
import { App } from "./ui/app";
import { CompareStore } from "./ui/store";

const argv = process.argv.slice(2);
const parsed = parseCli(argv);

if (parsed.help) {
  process.stdout.write(HELP);
  process.exit(0);
}
if (parsed.error || !parsed.options) {
  process.stderr.write(`chtop: ${parsed.error ?? "invalid arguments"}\n\n${HELP}`);
  process.exit(2);
}

const options = parsed.options;
const store = new CompareStore(options);

const quit = () => {
  store.stop();
  root.stop();
};

const root = createRoot({
  name: "chtop",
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
  onResize() {
    render();
  },
});

function render() {
  root.render(<App root={root} store={store} forceTheme={options.theme} quit={quit} />);
}

root.setTitle(`chtop · ${options.left} vs ${options.right}`);
render();
store.start();
