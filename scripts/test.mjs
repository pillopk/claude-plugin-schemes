// Runs the tests (tests/*.test.mjs) with node --test. The file list is built here because Node 20
// does not expand globs in --test and cmd.exe (npm scripts on Windows) does not expand them either.
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const files = readdirSync(join(root, "tests"))
  .filter((f) => f.endsWith(".test.mjs"))
  .sort()
  .map((f) => join("tests", f));
if (!files.length) {
  console.error("nessun test in tests/");
  process.exit(1);
}
const r = spawnSync(process.execPath, ["--test", ...files], { cwd: root, stdio: "inherit" });
process.exit(r.status ?? 1);
