#!/usr/bin/env python3
"""chtop - compare two apps' resource usage. Wraps installed htop.

Usage:
  chtop                       launch htop
  chtop <app>                 launch htop filtered to <app>
  chtop <app1> vs <app2>      side-by-side live compare TUI
  chtop <app1> <app2>         same (vs keyword optional)
  chtop <app1> vs <app2> --once   print one snapshot as text, no TUI
  chtop -- <htop args...>     passthrough to htop
  chtop --plain ...           launch htop with your own config (skip theme)
  chtop --save-theme          adopt chtop's htop theme for real htop too
  chtop --help                help

Every htop chtop launches uses chtop's curated theme (tree view, bold
basenames, no full paths, detailed CPU meters) without touching your
own ~/.config/htop/htoprc.

Compare keys (TUI):
  q/esc quit | s sort cpu/mem | 1 htop app1 | 2 htop app2 | h full htop
"""

import curses
import os
import re
import shutil
import subprocess
import sys

HTOP = shutil.which("htop") or "htop"
DEFAULT_INTERVAL = 1.0
DEFAULT_TOP = 12
BASE_DIR = os.path.dirname(os.path.realpath(__file__))
THEME_HOME = os.path.join(BASE_DIR, "theme")
THEME_RC = os.path.join(THEME_HOME, "htop", "htoprc")


def htop_env(plain=False):
    """Env that points htop at chtop's theme, or None for stock htop."""
    if plain or not os.path.isfile(THEME_RC):
        return None
    env = dict(os.environ)
    env["XDG_CONFIG_HOME"] = THEME_HOME
    return env


def save_theme():
    dst_dir = os.path.expanduser("~/.config/htop")
    dst = os.path.join(dst_dir, "htoprc")
    if not os.path.isfile(THEME_RC):
        print("chtop: theme file missing, cannot install", file=sys.stderr)
        sys.exit(1)
    try:
        os.makedirs(dst_dir, exist_ok=True)
        if os.path.isfile(dst):
            shutil.copy2(dst, dst + ".bak")
            print(f"chtop: backed up {dst} -> {dst}.bak")
        shutil.copy2(THEME_RC, dst)
    except (OSError, PermissionError) as e:
        print(f"chtop: cannot write {dst}: {e}", file=sys.stderr)
        sys.exit(1)
    print(f"chtop: theme installed to {dst}")


def print_help():
    print(__doc__.strip())
    print("\nExamples:")
    print("  chtop                         # plain htop")
    print("  chtop safari                  # htop filtered to safari")
    print("  chtop safari vs chrome        # compare Safari vs Chrome")
    print("  chtop safari chrome --once    # one-shot text compare")
    print("  chtop --plain                 # htop with your own config")
    print("  chtop --save-theme            # adopt chtop's htop theme")
    print("  chtop -- -t --sort-key=PERCENT_CPU   # passthrough to htop")


def exec_htop(extra_args, plain=False):
    env = htop_env(plain)
    if env is None:
        os.execvp(HTOP, [HTOP] + extra_args)
    os.execvpe(HTOP, [HTOP] + extra_args, env)


def snapshot(patterns):
    """Return per-pattern aggregates + top procs using one ps call."""
    try:
        out = subprocess.run(
            ["ps", "-axo", "pid,pcpu,pmem,rss,command"],
            capture_output=True, text=True, timeout=5,
        ).stdout.splitlines()
    except Exception as e:
        return None, str(e)
    pats = [p.lower() for p in patterns]
    groups = []
    for _ in pats:
        groups.append({"procs": [], "cpu": 0.0, "mem": 0.0, "rss_kb": 0})
    self_pid = os.getpid()
    for line in out[1:]:
        parts = line.split(None, 4)
        if len(parts) < 5:
            continue
        try:
            pid = int(parts[0])
            cpu = float(parts[1])
            mem = float(parts[2])
            rss = int(parts[3])
        except ValueError:
            continue
        if pid == self_pid:
            continue
        cmd = parts[4]
        low = cmd.lower()
        # skip our own invocation chain (chtop argv contains the patterns)
        if "chtop" in low:
            continue
        # Attribute by app bundle when inside one: a helper inside
        # Foo.app belongs to Foo, even if its binary/flags mention
        # something else (e.g. Electron --user-agent-product=Chrome,
        # chrome_crashpad_handler). Only match the bundle name(s).
        apps = re.findall(r"/([^/]+?)\.app(?=/|$)", cmd, flags=re.IGNORECASE)
        if apps:
            hay = " ".join(apps).lower()
            display = apps[-1]
        else:
            # no bundle: match the executable portion only, not CLI
            # flags (which may name-drop other apps, e.g. --user-agent).
            exe_part = re.split(r"\s+-\S", cmd, maxsplit=1)[0]
            hay = exe_part.lower()
            exe_clean = re.split(r"\s+(?=[A-Za-z][A-Za-z0-9+.-]*://)",
                                 exe_part, maxsplit=1)[0]
            exe_clean = exe_clean.rstrip("/").strip()
            display = exe_clean.split("/")[-1][:64] if exe_clean else cmd[:64]
        for i, pat in enumerate(pats):
            if pat and pat in hay:
                g = groups[i]
                g["cpu"] += cpu
                g["mem"] += mem
                g["rss_kb"] += rss
                g["procs"].append({"pid": pid, "cpu": cpu, "mem": mem,
                                   "rss_kb": rss, "name": display, "cmd": cmd})
    return groups, None


def sort_procs(procs, key):
    return sorted(procs, key=lambda p: p[key], reverse=True)


def verdict(a, b, na, nb, ca=1, cb=1):
    if ca == 0 and cb == 0:
        return "neither app is running"
    if ca == 0:
        return f"{na} is not running, {nb} has {cb} procs"
    if cb == 0:
        return f"{nb} is not running, {na} has {ca} procs"
    if abs(a - b) < 0.05:
        if a < 0.05:
            return f"both idle ({ca} vs {cb} procs)"
        return f"{na} and {nb} are tied on CPU"
    if a > b:
        if b < 0.05:
            return f"{na} is active ({a:.1f}% CPU), {nb} is idle"
        return f"{na} uses {a / max(b, 0.01):.1f}x the CPU of {nb}"
    if a < 0.05:
        return f"{nb} is active ({b:.1f}% CPU), {na} is idle"
    return f"{nb} uses {b / max(a, 0.01):.1f}x the CPU of {na}"


def print_once(app1, app2, sort_key="cpu", top=DEFAULT_TOP):
    groups, err = snapshot([app1, app2])
    if err:
        print(f"chtop: ps failed: {err}", file=sys.stderr)
        sys.exit(1)
    for name, g in zip([app1, app2], groups):
        print(f"== {name} ==")
        print(f"  procs: {len(g['procs'])}  CPU: {g['cpu']:.1f}%  "
              f"MEM: {g['mem']:.1f}%  RSS: {g['rss_kb'] / 1024:.0f} MB")
        for p in sort_procs(g["procs"], sort_key)[:top]:
            print(f"  {p['pid']:>7}  {p['cpu']:5.1f}%  {p['mem']:5.1f}%  {p['name'][:60]}")
        if not g["procs"]:
            print("  (no matching processes)")
    print(f"-- {verdict(groups[0]['cpu'], groups[1]['cpu'], app1, app2, len(groups[0]['procs']), len(groups[1]['procs']))} --")


def fmt_rss(kb):
    mb = kb / 1024
    if mb >= 1024:
        return f"{mb / 1024:.1f}G"
    return f"{mb:.0f}M"


def addseg(win, y, x, segments):
    for text, attr in segments:
        if not text:
            continue
        try:
            win.addstr(y, x, text, attr)
        except curses.error:
            return
        x += len(text)


def fit_segments(segments, width):
    segs = [[t, a] for t, a in segments]
    while sum(len(t) for t, _ in segs) > width and segs:
        t, a = segs[-1]
        if len(t) > 1:
            segs[-1][0] = t[:-1]
        else:
            segs.pop()
    return [(t, a) for t, a in segs]


def draw_split(win, y, x, w, frac_a, label, aval, bval,
               name_a, name_b, col_a, col_b):
    frac_a = max(0.0, min(1.0, frac_a))
    bar_txt = lambda n: "█" * n  # noqa: E731
    # measure first so the bar fills exactly the leftover space
    pre = [(label + " ", curses.A_DIM),
           (f"{name_a} {aval:.1f}% ", col_a | curses.A_BOLD),
           ("[", curses.A_DIM)]
    post = [("]", curses.A_DIM),
            (f" {bval:.1f}% {name_b}", col_b | curses.A_BOLD)]
    used = sum(len(t) for t, _ in pre + post)
    bw = w - used
    if bw < 6:
        try:
            win.addstr(y, x, "".join(t for t, _ in pre + post)[:w])
        except curses.error:
            pass
        return
    na = int(round(bw * frac_a))
    addseg(win, y, x, pre + [(bar_txt(na), col_a | curses.A_BOLD),
                             (bar_txt(bw - na), col_b | curses.A_BOLD)] + post)


def run_tui(app1, app2, interval=DEFAULT_INTERVAL, sort_key="cpu",
            top=DEFAULT_TOP, plain=False):
    def main(stdscr):
        curses.curs_set(0)
        stdscr.timeout(int(interval * 1000))
        stdscr.keypad(True)
        if curses.has_colors():
            curses.start_color()
            curses.use_default_colors()
            curses.init_pair(1, curses.COLOR_CYAN, -1)
            curses.init_pair(2, curses.COLOR_GREEN, -1)
            curses.init_pair(3, curses.COLOR_YELLOW, -1)
            curses.init_pair(4, curses.COLOR_RED, -1)
            curses.init_pair(5, curses.COLOR_BLACK, curses.COLOR_WHITE)

        cur_sort = sort_key
        err = None

        while True:
            groups, err = snapshot([app1, app2])
            stdscr.erase()
            h, w = stdscr.getmaxyx()
            mid = w // 2

            # header
            hdr = f"chtop  {app1}  vs  {app2}   |   q quit  s sort({cur_sort})  1/2 htop drill  h full htop"
            try:
                stdscr.addstr(0, 0, hdr[:w - 1], curses.color_pair(5) | curses.A_BOLD)
            except curses.error:
                pass

            if err:
                try:
                    stdscr.addstr(2, 2, f"ps failed: {err}")
                except curses.error:
                    pass
            else:
                # column panels (bright value = leading, dim = losing)
                la, lb = groups

                def _lead(va, vb):
                    if va > vb + 0.049:
                        return 0
                    if vb > va + 0.049:
                        return 1
                    return -1

                cpu_lead = _lead(la["cpu"], lb["cpu"])
                mem_lead = _lead(la["mem"], lb["mem"])
                for col, (name, g, color) in enumerate(zip(
                        [app1, app2], groups, [1, 2])):
                    x0 = 1 if col == 0 else mid + 1
                    cw = (mid - 2) if col == 0 else (w - mid - 2)
                    if cw < 20:
                        continue
                    try:
                        title = f"{name}" + (" ▲" if cpu_lead == col else "")
                        stdscr.addstr(2, x0, title[:cw - 1],
                                      curses.color_pair(color) | curses.A_BOLD)
                        cpu_attr = curses.A_BOLD if cpu_lead in (-1, col) else curses.A_DIM
                        mem_attr = curses.A_BOLD if mem_lead in (-1, col) else curses.A_DIM
                        addseg(stdscr, 3, x0, fit_segments([
                            ("procs ", curses.A_DIM),
                            (f"{len(g['procs'])}  ", curses.A_BOLD),
                            ("CPU ", curses.A_DIM),
                            (f"{g['cpu']:.1f}%  ", cpu_attr),
                            ("MEM ", curses.A_DIM),
                            (f"{g['mem']:.1f}%  ", mem_attr),
                            (fmt_rss(g["rss_kb"]), curses.A_DIM),
                        ], cw - 1))
                        stdscr.addstr(5, x0, f"{'PID':>7} {'CPU%':>6} {'MEM%':>6}  NAME"[:cw - 1],
                                      curses.color_pair(color) | curses.A_BOLD | curses.A_UNDERLINE)
                        rows = sort_procs(g["procs"], cur_sort)[:top]
                        if not rows:
                            stdscr.addstr(6, x0, "(no matching processes)"[:cw - 1],
                                          curses.A_DIM)
                        for r, p in enumerate(rows):
                            y = 6 + r
                            if y >= h - 5:
                                break
                            line = (f"{p['pid']:>7} {p['cpu']:5.1f}% {p['mem']:5.1f}%  "
                                    f"{p['name']}")[:cw - 1]
                            if r == 0 and p[cur_sort] > 0:
                                try:
                                    stdscr.addstr(y, x0, line, curses.A_BOLD)
                                except curses.error:
                                    pass
                            else:
                                addseg(stdscr, y, x0, fit_segments([
                                    (f"{p['pid']:>7} ", curses.A_DIM),
                                    (f"{p['cpu']:5.1f}% {p['mem']:5.1f}%  {p['name']}", 0),
                                ], cw - 1))
                    except curses.error:
                        pass

                # divider
                for y in range(1, h - 4):
                    try:
                        stdscr.addstr(y, mid, "│", curses.A_DIM)
                    except curses.error:
                        pass

                # footer: split bars + verdict
                fy = h - 4
                if fy > 6:
                    a, b = groups[0], groups[1]
                    tot_cpu = a["cpu"] + b["cpu"]
                    tot_mem = a["mem"] + b["mem"]
                    fa = (a["cpu"] / tot_cpu) if tot_cpu > 0 else 0.5
                    fm = (a["mem"] / tot_mem) if tot_mem > 0 else 0.5
                    draw_split(stdscr, fy, 1, w - 2, fa, "CPU",
                               a["cpu"], b["cpu"], app1[:10], app2[:10],
                               curses.color_pair(1), curses.color_pair(2))
                    draw_split(stdscr, fy + 1, 1, w - 2, fm, "MEM",
                               a["mem"], b["mem"], app1[:10], app2[:10],
                               curses.color_pair(1), curses.color_pair(2))
                    try:
                        stdscr.addstr(fy + 2, 1,
                            f"-- {verdict(a['cpu'], b['cpu'], app1, app2, len(a['procs']), len(b['procs']))} --"[:w - 2],
                            curses.color_pair(3) | curses.A_BOLD)
                    except curses.error:
                        pass

            stdscr.refresh()
            key = stdscr.getch()
            if key == -1:
                continue
            c = chr(key).lower() if 0 <= key < 256 else ""
            if c == "q" or key == 27:
                break
            elif c == "s":
                cur_sort = "mem" if cur_sort == "cpu" else "cpu"
            elif c == "1" or c == "2":
                target = app1 if c == "1" else app2
                curses.def_prog_mode()
                curses.endwin()
                subprocess.run([HTOP, f"--filter={target}"], env=htop_env(plain))
                curses.reset_prog_mode()
                stdscr.refresh()
            elif c == "h":
                curses.def_prog_mode()
                curses.endwin()
                subprocess.run([HTOP], env=htop_env(plain))
                curses.reset_prog_mode()
                stdscr.refresh()

    curses.wrapper(main)


def parse_args(argv):
    interval = DEFAULT_INTERVAL
    sort_key = "cpu"
    top = DEFAULT_TOP
    once = False
    plain = False
    positional = []
    i = 0
    while i < len(argv):
        a = argv[i]
        if a in ("-h", "--help", "help"):
            print_help()
            sys.exit(0)
        elif a == "--once":
            once = True
        elif a == "--plain":
            plain = True
        elif a == "--save-theme":
            save_theme()
            sys.exit(0)
        elif a in ("--interval", "-d") and i + 1 < len(argv):
            i += 1
            interval = float(argv[i])
        elif a.startswith("--interval="):
            interval = float(a.split("=", 1)[1])
        elif a == "--sort" and i + 1 < len(argv):
            i += 1
            sort_key = argv[i].lower()
        elif a.startswith("--sort="):
            sort_key = a.split("=", 1)[1].lower()
        elif a == "--top" and i + 1 < len(argv):
            i += 1
            top = int(argv[i])
        elif a.startswith("--top="):
            top = int(a.split("=", 1)[1])
        elif a == "--":
            # everything after is htop passthrough
            return {"passthrough": argv[i + 1:], "interval": interval,
                    "sort": sort_key, "top": top, "once": once,
                    "plain": plain, "positional": positional}
        elif a.startswith("-"):
            print(f"chtop: unknown flag {a} (see --help)", file=sys.stderr)
            sys.exit(2)
        elif a.lower() == "vs":
            pass  # separator, skip
        else:
            positional.append(a)
        i += 1
    if sort_key not in ("cpu", "mem"):
        print("chtop: --sort must be cpu or mem", file=sys.stderr)
        sys.exit(2)
    return {"passthrough": None, "interval": interval, "sort": sort_key,
            "top": top, "once": once, "plain": plain, "positional": positional}


def main():
    cfg = parse_args(sys.argv[1:])
    if cfg["passthrough"] is not None:
        exec_htop(cfg["passthrough"], plain=cfg["plain"])
    pos = cfg["positional"]
    if len(pos) == 0:
        if cfg["once"]:
            print("chtop: --once needs two apps: chtop <app1> vs <app2> --once",
                  file=sys.stderr)
            sys.exit(2)
        exec_htop([], plain=cfg["plain"])
    elif len(pos) == 1:
        if cfg["once"]:
            print("chtop: --once needs two apps", file=sys.stderr)
            sys.exit(2)
        exec_htop([f"--filter={pos[0]}"], plain=cfg["plain"])
    elif len(pos) == 2:
        if cfg["once"] or not sys.stdout.isatty() or not sys.stdin.isatty():
            print_once(pos[0], pos[1], sort_key=cfg["sort"], top=cfg["top"])
            return
        run_tui(pos[0], pos[1], interval=cfg["interval"],
                sort_key=cfg["sort"], top=cfg["top"], plain=cfg["plain"])
    else:
        print(f"chtop: too many apps ({' '.join(pos)}). Compare two at a time.",
              file=sys.stderr)
        sys.exit(2)


if __name__ == "__main__":
    main()
