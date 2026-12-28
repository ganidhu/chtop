# chtop: a graphical htop, and a comparison of two apps

`chtop` opens a live process viewer with everything htop's main screen has: per-core CPU, memory and swap meters, load and uptime, and a sortable, searchable process table with a tree view. `chtop safari` narrows it to one app.

`chtop safari vs chrome` opens a live graphical terminal view comparing the two apps: CPU, memory, RSS, process counts, per-process rows, split comparison meters, and a plain-language verdict.

The interface follows the visual language of [fix-storage](https://github.com/govijr/fix-storage): one monospace face, hierarchy through color and weight, sparse keyboard hints, and animated dot-matrix meters. It uses the MIT-licensed [`@zenbu-labs/pixel`](https://www.npmjs.com/package/@zenbu-labs/pixel) terminal runtime. Your installed `htop` is still one flag away: `chtop --legacy-htop`.

## Requirements

- macOS or Linux
- Node.js 20.11 or newer
- `ps` for process sampling
- For the graphical views, a terminal supported by pixel. Terminals without graphics support get a simpler character view.
- `htop`, only for `--legacy-htop`, `--plain` and `chtop -- <htop args>`

## Build and run

```sh
npm install
npm run compile
./chtop
```

Install the command somewhere on `PATH`:

```sh
npm link
chtop safari vs chrome
```

## Usage

```sh
chtop                             # every process, live
chtop safari                      # only safari's processes
chtop --tree --user root          # start in tree view, one user's processes
chtop --once                      # one text snapshot, pipeable
chtop --json --sort mem --top 5   # one JSON snapshot
chtop --demo                      # made-up live data; reads no processes
chtop safari vs chrome            # live graphical compare view
chtop safari chrome               # same; `vs` is optional
chtop safari chrome --once        # one text snapshot, pipeable
chtop safari chrome --json        # one JSON snapshot
chtop --demo aside rex            # made-up live data; reads no processes
chtop safari chrome --sort mem --top 8 --interval 2
chtop --legacy-htop [app]         # the real htop with the chtop theme
chtop -- -t --sort-key=PERCENT_CPU   # passthrough to htop
```

`chtop --demo` opens the full view. For a made-up comparison, name two apps or use `chtop compare --demo`.

### Keys in the full view

| Key | Does |
| --- | --- |
| `↑` `↓` `pgup` `pgdn` `home` `end`, wheel, click | move through the table |
| `←` `→` | scroll long commands |
| `/` or `f3`, then `n` | search as you type, next match |
| `\` or `f4` | keep only matching commands; `a\|b` matches either |
| `u` | only one user's processes |
| `s` or `f6`, or click a column title | choose what to sort by |
| `P` `M` `T` `N`, `I` | sort by cpu, memory, time or pid; turn the order around |
| `t` or `f5` | tree or list |
| `enter` `+` `-` `*` | fold and unfold branches in the tree |
| `k` or `f9` | end the selected process, after asking |
| `space`, `r` | pause, refresh now |
| `?`, `q` | all keys, quit |

On macOS there is no shared memory column, because `ps` does not report it.

### Compare keys

`q` quit · `s` cycle cpu/mem/rss sorting · `x` swap sides · `space` pause · `r` refresh.

## How matching works

One `ps` snapshot per refresh, attributed per process:

- Inside a `Foo.app` bundle, the process belongs to every bundle in its path for matching purposes. Helpers inside `Foo.app` therefore match `foo`, even when their executable or flags mention another product.
- Outside bundles, only the executable path is matched, not CLI flags. This avoids false hits such as `--user-agent-product=Chrome/...`.
- Processes whose command contains `chtop` are skipped so the comparison does not count its own invocation chain.

Known limitation: Safari's shared WebKit XPC helpers cannot be attributed to Safari by path alone.

## htop theme

`chtop --legacy-htop` and htop passthrough use `theme/htop/htoprc` through `XDG_CONFIG_HOME`. Your own `~/.config/htop/htoprc` is not touched.

```sh
chtop --plain        # the real htop with your own config instead of the theme
chtop --save-theme   # install the theme for real htop too, backing up yours
```

## Development

```sh
npm run typecheck
npm test
npm run demo
```

The full view lives in `src/ui/htop`. Overlays such as help or setup plug in through `src/ui/htop/extensions.ts`; `hooks.ts` next to it describes what they are given.

The original Python implementation is kept at `legacy/chtop.py` for reference. The current implementation is TypeScript in `src/`, with the launcher in `bin/chtop.cjs`.

Parts of the graphical interface implementation are adapted from the MIT-licensed fix-storage project. See `LICENSE`.
