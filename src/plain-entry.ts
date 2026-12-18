import { HELP, parseCli } from "./cli";
import { demoCompare } from "./core/demo";
import { snapshotJson, snapshotText } from "./core/plain";
import { sampleCompare } from "./core/processes";

export async function runPlain(argv: string[]): Promise<number> {
  const parsed = parseCli(argv);
  if (parsed.help) {
    process.stdout.write(HELP);
    return 0;
  }
  if (parsed.error || !parsed.options) {
    process.stderr.write(`chtop: ${parsed.error ?? "invalid arguments"}\n\n${HELP}`);
    return 2;
  }
  const options = parsed.options;
  const snapshot = options.demo ? demoCompare(options.left, options.right) : await sampleCompare(options.left, options.right);
  process.stdout.write(options.mode === "json" ? snapshotJson(snapshot) : snapshotText(snapshot, options.sort, options.top));
  return snapshot.error ? 1 : 0;
}

if (require.main === module) {
  runPlain(process.argv.slice(2)).then((code) => process.exit(code));
}
