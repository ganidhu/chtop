import { HELP, route, type HtopOptions } from "./cli";
import { demoCompare } from "./core/demo";
import { DemoSampler, HtopSampler, sampleOnce } from "./core/htop";
import { snapshotJson, snapshotText } from "./core/plain";
import { htopJson, htopText } from "./core/plain-htop";
import { sampleCompare } from "./core/processes";

function writeStdout(text: string): Promise<void> {
  return new Promise((resolve, reject) => {
    process.stdout.write(text, (error) => (error ? reject(error) : resolve()));
  });
}

async function runHtop(options: HtopOptions): Promise<number> {
  const snapshot = options.demo ? await new DemoSampler(options.app).sample() : await sampleOnce(new HtopSampler());
  const { app, user, sort, tree, top } = options;
  const plain = { query: { app, user, sort, tree, hideKernelThreads: true }, top, width: process.stdout.columns };
  await writeStdout(options.mode === "json" ? htopJson(snapshot, plain) : htopText(snapshot, plain));
  return snapshot.error ? 1 : 0;
}

export async function runPlain(argv: string[]): Promise<number> {
  const parsed = route(argv);
  if (parsed.help) {
    await writeStdout(HELP);
    return 0;
  }
  if (parsed.htop) return runHtop(parsed.htop);
  if (parsed.error || !parsed.compare) {
    process.stderr.write(`chtop: ${parsed.error ?? "invalid arguments"}\n\n${HELP}`);
    return 2;
  }
  const options = parsed.compare;
  const snapshot = options.demo ? demoCompare(options.left, options.right) : await sampleCompare(options.left, options.right);
  await writeStdout(options.mode === "json" ? snapshotJson(snapshot, options.sort, options.top) : snapshotText(snapshot, options.sort, options.top));
  return snapshot.error ? 1 : 0;
}

if (require.main === module) {
  runPlain(process.argv.slice(2)).then((code) => process.exit(code));
}
