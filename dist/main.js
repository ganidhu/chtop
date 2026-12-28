"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const jsx_runtime_1 = require("react/jsx-runtime");
const pixel_1 = require("@zenbu-labs/pixel");
const cli_1 = require("./cli");
const config_1 = require("./core/config");
const app_1 = require("./ui/app");
const extensions_1 = require("./ui/htop/extensions");
const keys_1 = require("./ui/htop/keys");
const store_1 = require("./ui/htop/store");
const view_1 = require("./ui/htop/view");
const store_2 = require("./ui/store");
// The launcher draws an inline loader under the command until the full screen is ready.
const loaderPid = Number(process.env.GTOP_LOADER_PID);
if (Number.isInteger(loaderPid) && loaderPid > 0) {
    try {
        process.kill(loaderPid, "SIGUSR2");
        // Give the launcher a moment to clear its inline line before the full screen draws.
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
    }
    catch { }
}
const quit = () => {
    screen.store.stop();
    root.stop();
};
function compareScreen(options) {
    const store = new store_2.CompareStore(options);
    return {
        title: `gtop · ${options.left} vs ${options.right}`,
        store,
        onKey(event) {
            if (event.kind === "release")
                return;
            const { key, mods } = event;
            if (mods.ctrl && key === "c")
                return quit(), true;
            if (mods.ctrl || mods.alt || mods.super)
                return;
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
        element: () => (0, jsx_runtime_1.jsx)(app_1.App, { root: root, store: store, forceTheme: options.theme, quit: quit }),
    };
}
function htopScreen(options) {
    const store = new store_1.HtopStore(options, { onSample: extensions_1.extensions.onSample });
    (0, extensions_1.applyStartupConfig)(store, (0, config_1.loadConfig)().config, options);
    return {
        title: options.app ? `gtop · ${options.app}` : "gtop",
        store,
        onKey: (event) => (0, keys_1.handleKey)(event, { store, hooks: extensions_1.extensions, quit }),
        element: () => (0, jsx_runtime_1.jsx)(view_1.HtopApp, { root: root, store: store, hooks: extensions_1.extensions, quit: quit }),
    };
}
const parsed = (0, cli_1.route)(process.argv.slice(2));
if (parsed.help) {
    process.stdout.write(cli_1.HELP);
    process.exit(0);
}
if (parsed.error || !(parsed.compare || parsed.htop)) {
    process.stderr.write(`gtop: ${parsed.error ?? "invalid arguments"}\n\n${cli_1.HELP}`);
    process.exit(2);
}
const screen = parsed.compare ? compareScreen(parsed.compare) : htopScreen(parsed.htop);
const root = (0, pixel_1.createRoot)({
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
