# chtop: compare two apps in the terminal

`chtop safari vs chrome` opens a live graphical terminal view comparing the two apps: CPU, memory, RSS, process counts, per-process rows, split comparison meters, and a plain-language verdict.

The interface follows the visual language of [fix-storage](https://github.com/govijr/fix-storage): one monospace face, hierarchy through color and weight, sparse keyboard hints, and animated dot-matrix meters. It uses the MIT-licensed [`@zenbu-labs/pixel`](https://www.npmjs.com/package/@zenbu-labs/pixel) terminal runtime. Plain `chtop` still launches your installed `htop`.

## Requirements

- macOS or Linux
- Node.js 20.11 or newer
- `ps` for process sampling
- `htop` for the legacy full-process and filtered views
- For the graphical compare view, a terminal supported by pixel. Terminals without graphics support get a simpler character view.

## Build and run

```sh
npm install
npm run build
./chtop safari vs chrome
```

Install the command somewhere on `PATH`:

```sh
npm link
chtop safari vs chrome
```

## Usage

```sh
chtop                             # plain htop with the chtop theme
chtop safari                      # htop filtered to safari
chtop safari vs chrome            # live graphical compare view
chtop safari chrome               # same; `vs` is optional
chtop safari chrome --once        # one text snapshot, pipeable
chtop safari chrome --json        # one JSON snapshot
chtop --demo aside rex            # made-up live data; reads no processes
chtop safari chrome --sort mem --top 8 --interval 2
chtop -- -t --sort-key=PERCENT_CPU   # passthrough to htop
```

Compare keys: `q` quit · `s` cycle cpu/mem/rss sorting · `x` swap sides · `space` pause · `r` refresh.

## How matching works

One `ps` snapshot per refresh, attributed per process:

- Inside a `Foo.app` bundle, the process belongs to every bundle in its path for matching purposes. Helpers inside `Foo.app` therefore match `foo`, even when their executable or flags mention another product.
- Outside bundles, only the executable path is matched, not CLI flags. This avoids false hits such as `--user-agent-product=Chrome/...`.
- Processes whose command contains `chtop` are skipped so the comparison does not count its own invocation chain.

Known limitation: Safari's shared WebKit XPC helpers cannot be attributed to Safari by path alone.

## htop theme

`chtop`, `chtop <app>`, and htop passthrough use `theme/htop/htoprc` through `XDG_CONFIG_HOME`. Your own `~/.config/htop/htoprc` is not touched.

```sh
chtop --plain        # skip the theme, use your own htop config
chtop --save-theme   # install the theme for real htop too, backing up yours
```

## Development

```sh
npm run typecheck
npm test
npm run demo
```

The original Python implementation is kept at `legacy/chtop.py` for reference. The current implementation is TypeScript in `src/`, with the launcher in `bin/chtop.cjs`.

Parts of the graphical interface implementation are adapted from the MIT-licensed fix-storage project. See `LICENSE`.
