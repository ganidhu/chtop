import { defaultColumns, type ColumnId } from "../../core/columns";
import type { HtopOptions } from "../../cli";

export type MeterType = "cpus" | "cpu" | "memory" | "swap" | "tasks" | "load" | "uptime" | "clock" | "hostname" | "battery" | "disk" | "network";
export type MeterStyle = "dots" | "bar" | "graph" | "text";

export interface MeterSpec {
  type: MeterType;
  /** "text" prints numbers only. The main screen draws every other style as dots. */
  style: MeterStyle;
}

/** How the main screen looks. Change it at runtime with `store.configure`. */
export interface HtopViewConfig {
  /** Shown columns in order. Narrow terminals drop the less important ones. */
  columns: readonly ColumnId[];
  /** Header meters. "cpus" always takes the full width, above the two sides. */
  meters: { left: readonly MeterSpec[]; right: readonly MeterSpec[] };
  hideKernelThreads: boolean;
  /** Show the directory a program runs from, not only its name. */
  showProgramPath: boolean;
  highlightBasename: boolean;
  /** Dim processes of other users. */
  shadowOtherUsers: boolean;
  theme?: "light" | "dark";
  refreshMs: number;
}

export function viewConfig(options: Pick<HtopOptions, "interval" | "theme">): HtopViewConfig {
  return {
    columns: defaultColumns(),
    meters: {
      left: [
        { type: "cpus", style: "dots" },
        { type: "memory", style: "dots" },
        { type: "swap", style: "dots" },
      ],
      right: [
        { type: "tasks", style: "text" },
        { type: "load", style: "text" },
        { type: "uptime", style: "text" },
      ],
    },
    hideKernelThreads: true,
    showProgramPath: true,
    highlightBasename: true,
    shadowOtherUsers: false,
    theme: options.theme,
    refreshMs: options.interval * 1000,
  };
}
