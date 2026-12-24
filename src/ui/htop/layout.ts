/** How the per-core meters are arranged. */
export interface CoreLayout {
  columns: number;
  rows: number;
  /** Characters per core, without the gap after it. */
  width: number;
  /** Too narrow for a decimal in the percentage. */
  compact: boolean;
}

export const CORE_GAP = 3;
const COMFORTABLE = 24;
const COMPACT = 13;

/**
 * Fits every core into at most maxRows lines, or returns null when there are
 * too many and only the average fits.
 */
export function coreLayout(cores: number, width: number, maxRows: number): CoreLayout | null {
  if (cores <= 0) return null;
  const fit = (min: number) => Math.max(1, Math.floor((width + CORE_GAP) / (min + CORE_GAP)));
  const build = (columns: number, compact: boolean): CoreLayout => ({
    columns,
    rows: Math.ceil(cores / columns),
    width: Math.floor((width + CORE_GAP) / columns) - CORE_GAP,
    compact,
  });
  // Up to four short rows look calmest; after that, use the full width before adding rows.
  const columns = Math.min(fit(COMFORTABLE), cores, Math.max(2, Math.ceil(cores / Math.min(4, maxRows))));
  const comfortable = build(columns, false);
  if (comfortable.rows <= maxRows) return comfortable;
  const compact = build(Math.min(fit(COMPACT), Math.ceil(cores / maxRows)), true);
  return compact.rows <= maxRows ? compact : null;
}

/** Column number for the core at index, filling each column top to bottom as htop does. */
export function coreAt(layout: CoreLayout, column: number, row: number): number {
  return column * layout.rows + row;
}

/** The slice of choices around the current one that fits, so long user lists stay on one line. */
export function visibleChoices(choices: readonly string[], index: number, room: number): { start: number; end: number } {
  let start = index;
  let end = index + 1;
  let used = choices[index].length;
  for (;;) {
    const after = end < choices.length ? choices[end].length + 2 : Infinity;
    const before = start > 0 ? choices[start - 1].length + 2 : Infinity;
    if (used + after <= room && (end - index <= index - start || used + before > room)) used += after, end++;
    else if (used + before <= room) used += before, start--;
    else if (used + after <= room) used += after, end++;
    else return { start, end };
  }
}
