# chtop — compare two apps, wrapped around htop

`chtop safari vs chrome` → live side-by-side CPU/MEM compare.
Plain `chtop` just launches your installed htop. One file, stdlib only.

## Install

```sh
ln -sf "$PWD/chtop" /opt/homebrew/bin/chtop   # macOS (homebrew)
# or anywhere on PATH, e.g. ~/.local/bin/chtop
chtop --help
```

Needs: `htop` installed, `ps` available, Python 3.8+.

## Usage

```sh
chtop                        # plain htop
chtop safari                 # htop filtered to safari
chtop safari vs chrome       # live compare TUI (`vs` optional)
chtop safari chrome --once   # one-shot text snapshot (pipeable)
chtop safari vs chrome --sort mem --top 8 --interval 2
chtop -- -t --sort-key=PERCENT_CPU   # passthrough to htop
```

TUI keys: `q`/esc quit · `s` toggle sort cpu/mem · `1`/`2` drill into
app 1/2 with `htop --filter=` · `h` full htop.

## How matching works

One `ps` snapshot per refresh, attributed per process:

- Inside a `Foo.app` bundle → belongs to **Foo** (helpers inherit the
  outer app). This avoids false hits like Electron's
  `--user-agent-product=Chrome/...` flags or `chrome_crashpad_handler`
  inside other apps.
- Outside bundles → matched against the executable path only, not CLI
  flags. Processes whose command contains `chtop` (its own argv chain)
  are skipped so it never counts itself.

Known limitation: Safari's WebKit XPC helpers with no "safari" in the
path (e.g. `com.apple.WebKit.WebContent`) aren't attributed to Safari —
they're shared system-wide and can't be owned by path alone.

## htop theme

Every htop chtop launches (plain `chtop`, `chtop <app>`, drill-downs)
uses `theme/htop/htoprc`: tree view, bold basenames, no full paths,
detailed CPU meters, thread names. Applied via `XDG_CONFIG_HOME`, so
your own `~/.config/htop/htoprc` is never touched.

```sh
chtop --plain        # skip the theme, use your own htop config
chtop --save-theme   # adopt the theme for real htop too (backs up yours)
```

Note: htop rewrites its config on exit, so tweaks you make inside a
chtop-launched htop (F2 setup etc.) persist in the theme.

