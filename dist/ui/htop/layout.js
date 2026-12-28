"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.CORE_GAP = void 0;
exports.coreLayout = coreLayout;
exports.coreAt = coreAt;
exports.visibleChoices = visibleChoices;
exports.CORE_GAP = 3;
const COMFORTABLE = 24;
const COMPACT = 13;
/**
 * Fits every core into at most maxRows lines, or returns null when there are
 * too many and only the average fits.
 */
function coreLayout(cores, width, maxRows) {
    if (cores <= 0)
        return null;
    const fit = (min) => Math.max(1, Math.floor((width + exports.CORE_GAP) / (min + exports.CORE_GAP)));
    const build = (columns, compact) => ({
        columns,
        rows: Math.ceil(cores / columns),
        width: Math.floor((width + exports.CORE_GAP) / columns) - exports.CORE_GAP,
        compact,
    });
    // Up to four short rows look calmest; after that, use the full width before adding rows.
    const columns = Math.min(fit(COMFORTABLE), cores, Math.max(2, Math.ceil(cores / Math.min(4, maxRows))));
    const comfortable = build(columns, false);
    if (comfortable.rows <= maxRows)
        return comfortable;
    const compact = build(Math.min(fit(COMPACT), Math.ceil(cores / maxRows)), true);
    return compact.rows <= maxRows ? compact : null;
}
/** Column number for the core at index, filling each column top to bottom as htop does. */
function coreAt(layout, column, row) {
    return column * layout.rows + row;
}
/** The slice of choices around the current one that fits, so long user lists stay on one line. */
function visibleChoices(choices, index, room) {
    let start = index;
    let end = index + 1;
    let used = choices[index].length;
    for (;;) {
        const after = end < choices.length ? choices[end].length + 2 : Infinity;
        const before = start > 0 ? choices[start - 1].length + 2 : Infinity;
        if (used + after <= room && (end - index <= index - start || used + before > room))
            used += after, end++;
        else if (used + before <= room)
            used += before, start--;
        else if (used + after <= room)
            used += after, end++;
        else
            return { start, end };
    }
}
