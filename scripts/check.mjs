// Syntax check (node --check) of the server and the editor: server/*.mjs, web/**/*.js (vendor excluded).
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const files = [];
const walk = (dir) => {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name !== "vendor" && e.name !== "node_modules") walk(p);
    } else if (/\.(mjs|js)$/.test(e.name)) files.push(p);
  }
};
walk(join(root, "server"));
walk(join(root, "web"));
walk(join(root, "scripts"));

let failed = 0;
for (const f of files) {
  const r = spawnSync(process.execPath, ["--check", f], { encoding: "utf8" });
  if (r.status !== 0) {
    failed++;
    process.stderr.write(`${relative(root, f)}\n${r.stderr}\n`);
  }
}
console.log(`${files.length - failed}/${files.length} file senza errori di sintassi`);
process.exit(failed ? 1 : 0);
