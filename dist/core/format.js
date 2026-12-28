"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.fmtRss = fmtRss;
exports.fmtPct = fmtPct;
exports.plural = plural;
exports.ago = ago;
exports.fmtSize = fmtSize;
exports.fmtCpuTime = fmtCpuTime;
exports.fmtUptime = fmtUptime;
exports.fmtStarted = fmtStarted;
function fmtRss(kb) {
    const mb = kb / 1024;
    if (mb >= 1024)
        return `${(mb / 1024).toFixed(1)}G`;
    if (mb >= 100)
        return `${mb.toFixed(0)}M`;
    if (mb >= 10)
        return `${mb.toFixed(1)}M`;
    return `${Math.max(0, kb).toFixed(0)}K`;
}
function fmtPct(value) {
    return `${value.toFixed(1)}%`;
}
function plural(count, one, many = `${one}s`) {
    return `${count} ${count === 1 ? one : many}`;
}
function ago(ms) {
    if (ms < 900)
        return "just now";
    const seconds = Math.floor(ms / 1000);
    if (seconds < 60)
        return `${seconds}s ago`;
    const minutes = Math.floor(seconds / 60);
    if (minutes < 60)
        return `${minutes}m ago`;
    return `${Math.floor(minutes / 60)}h ago`;
}
/** A size in at most five characters, for table columns. */
function fmtSize(kb) {
    if (kb < 10000)
        return `${Math.max(0, Math.round(kb))}K`;
    for (const unit of ["M", "G", "T"]) {
        kb /= 1024;
        if (kb < 99.95)
            return `${kb.toFixed(1)}${unit}`;
        if (kb < 1000 || unit === "T")
            return `${kb.toFixed(0)}${unit}`;
    }
    return "";
}
/** CPU time the way htop writes it: 1:02.34, 5h12:33, 3d04h. */
function fmtCpuTime(seconds) {
    const two = (value) => String(value).padStart(2, "0");
    // Whole hundredths first, so 59.999 rounds to a minute and not to 0:60.00.
    const hundredths = Math.round(seconds * 100);
    const total = Math.floor(hundredths / 100);
    if (total < 3600)
        return `${Math.floor(total / 60)}:${two(total % 60)}.${two(hundredths % 100)}`;
    const hours = Math.floor(total / 3600);
    if (hours < 24)
        return `${hours}h${two(Math.floor(total / 60) % 60)}:${two(total % 60)}`;
    return `${Math.floor(hours / 24)}d${two(hours % 24)}h`;
}
function fmtUptime(seconds) {
    const two = (value) => String(value).padStart(2, "0");
    const minutes = Math.floor(seconds / 60);
    const days = Math.floor(minutes / 1440);
    const clock = `${two(Math.floor(minutes / 60) % 24)}:${two(minutes % 60)}`;
    return days > 0 ? `${plural(days, "day")} ${clock}` : clock;
}
/** Clock time for the last day, the date before that. Five characters either way. */
function fmtStarted(at, now = Date.now()) {
    const date = new Date(at);
    const two = (value) => String(value).padStart(2, "0");
    return now - at < 86400000 ? `${two(date.getHours())}:${two(date.getMinutes())}` : `${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}
