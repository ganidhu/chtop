"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.runPlain = runPlain;
const cli_1 = require("./cli");
const demo_1 = require("./core/demo");
const htop_1 = require("./core/htop");
const plain_1 = require("./core/plain");
const plain_htop_1 = require("./core/plain-htop");
const processes_1 = require("./core/processes");
function writeStdout(text) {
    return new Promise((resolve, reject) => {
        process.stdout.write(text, (error) => (error ? reject(error) : resolve()));
    });
}
async function runHtop(options) {
    const snapshot = options.demo ? await new htop_1.DemoSampler(options.app).sample() : await (0, htop_1.sampleOnce)(new htop_1.HtopSampler());
    const { app, user, sort, tree, top } = options;
    const plain = { query: { app, user, sort, tree, hideKernelThreads: true }, top, width: process.stdout.columns };
    await writeStdout(options.mode === "json" ? (0, plain_htop_1.htopJson)(snapshot, plain) : (0, plain_htop_1.htopText)(snapshot, plain));
    return snapshot.error ? 1 : 0;
}
async function runPlain(argv) {
    const parsed = (0, cli_1.route)(argv);
    if (parsed.help) {
        await writeStdout(cli_1.HELP);
        return 0;
    }
    if (parsed.htop)
        return runHtop(parsed.htop);
    if (parsed.error || !parsed.compare) {
        process.stderr.write(`chtop: ${parsed.error ?? "invalid arguments"}\n\n${cli_1.HELP}`);
        return 2;
    }
    const options = parsed.compare;
    const snapshot = options.demo ? (0, demo_1.demoCompare)(options.left, options.right) : await (0, processes_1.sampleCompare)(options.left, options.right);
    await writeStdout(options.mode === "json" ? (0, plain_1.snapshotJson)(snapshot, options.sort, options.top) : (0, plain_1.snapshotText)(snapshot, options.sort, options.top));
    return snapshot.error ? 1 : 0;
}
if (require.main === module) {
    runPlain(process.argv.slice(2)).then((code) => process.exit(code));
}
