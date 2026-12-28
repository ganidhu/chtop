<h1 align="center">
  <img src="docs/logo/header.png" width="240" alt="gtop">
</h1>

<p align="center">Ganidhu's htop and graphical top.</p>

`gtop` opens a live process viewer with everything htop's main screen has: per-core CPU, memory and swap meters, load and uptime, and a sortable, searchable process table with a tree view. `gtop safari` narrows it to one app.

`gtop safari vs chrome` opens a live graphical terminal view comparing the two apps: CPU, memory, RSS, process counts, per-process rows, split comparison meters, and a plain-language verdict.

The interface follows the visual language of [fix-storage](https://github.com/govijr/fix-storage): one monospace face, hierarchy through color and weight, sparse keyboard hints, and animated dot-matrix meters. It uses the MIT-licensed [`@zenbu-labs/pixel`](https://www.npmjs.com/package/@zenbu-labs/pixel) terminal runtime. Your installed `htop` is still one flag away: `gtop --legacy-htop`.

## The name

**gtop** reads two ways:

- **Ganidhu's htop**: a process viewer built by Ganidhu, keeping what htop does well: every process, per-core CPU, memory and swap meters, load and uptime, sorting, search, and a tree view.
- **Graphical top**: the same idea drawn as a graphical terminal UI on the pixel runtime, so instead of curses text and ASCII bars you get dot-matrix meters, crisp type, and a side-by-side comparison of two apps.

It keeps htop's data and keyboard feel, without htop's 1990s look.

## Requirements

- macOS or Linux
- Node.js 20.11 or newer
- `ps` for process sampling
- For the graphical views, a terminal supported by pixel. Terminals without graphics support get a simpler character view.
- `htop`, only for `--legacy-htop`, `--plain` and `gtop -- <htop args>`

## Build and run

```sh
npm install
npm run compile
./gtop
```

Install the command somewhere on `PATH`:

```sh
npm link
gtop safari vs chrome
```

## Usage

```sh
gtop                             # every process, live
gtop safari                      # only safari's processes
gtop --tree --user root          # start in tree view, one user's processes
gtop --once                      # one text snapshot, pipeable
gtop --json --sort mem --top 5   # one JSON snapshot
gtop --demo                      # made-up live data; reads no processes
gtop safari vs chrome            # live graphical compare view
gtop safari chrome               # same; `vs` is optional
gtop safari chrome --once        # one text snapshot, pipeable
gtop safari chrome --json        # one JSON snapshot
gtop --demo aside rex            # made-up live data; reads no processes
gtop safari chrome --sort mem --top 8 --interval 2
gtop --legacy-htop [app]         # the real htop with the gtop theme
gtop -- -t --sort-key=PERCENT_CPU   # passthrough to htop
```

`gtop --demo` opens the full view. For a made-up comparison, name two apps or use `gtop compare --demo`.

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
- Processes whose command contains `gtop` are skipped so the comparison does not count its own invocation chain.

Known limitation: Safari's shared WebKit XPC helpers cannot be attributed to Safari by path alone.

## htop theme

`gtop --legacy-htop` and htop passthrough use `theme/htop/htoprc` through `XDG_CONFIG_HOME`. Your own `~/.config/htop/htoprc` is not touched.

```sh
gtop --plain        # the real htop with your own config instead of the theme
gtop --save-theme   # install the theme for real htop too, backing up yours
```

## Development

```sh
npm run typecheck
npm test
npm run demo
```

The full view lives in `src/ui/htop`. Overlays such as help or setup plug in through `src/ui/htop/extensions.ts`; `hooks.ts` next to it describes what they are given.

The original Python implementation is kept at `legacy/gtop.py` for reference. The current implementation is TypeScript in `src/`, with the launcher in `bin/gtop.cjs`.

Parts of the graphical interface implementation are adapted from the MIT-licensed fix-storage project. See `LICENSE`.
