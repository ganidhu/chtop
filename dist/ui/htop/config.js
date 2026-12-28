"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.viewConfig = viewConfig;
const columns_1 = require("../../core/columns");
function viewConfig(options) {
    return {
        columns: (0, columns_1.defaultColumns)(),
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
