// The test server of the editor (no MCP): the project folder is examples/ (the test schemes of the
// plugin, which + Open lists and Save writes into), or the folder given after the port (a copy, to try
// the + Open dialog's rename and delete without touching the examples); every start is clean (no tab
// of a previous run).
//   npm run serve            → http://127.0.0.1:47993/
//   node scripts/serve.mjs 47995   (another port)
//   node scripts/serve.mjs 47995 C:/temp/my-schemes   (another project folder)
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { WebServer } from "../server/http.mjs";
import { MemoryStore, Session } from "../server/session.mjs";

const plugin = fileURLToPath(new URL("..", import.meta.url));
const port = Number(process.argv[2]) || 47993;
// the tabs of this run only: kept in a temporary folder, gone when it stops
const data = mkdtempSync(join(tmpdir(), "schemes-serve-"));
const session = new Session({ memory: new MemoryStore(data), chat: `serve-${port}`, titleOf: () => "Schemes test", restore: false });
const folder = process.argv[3] ? resolve(process.argv[3]) : join(plugin, "examples");
session.setProject(folder);
const web = new WebServer(session);
const at = await web.start(port, 1);
console.log(`Schemes test server: http://127.0.0.1:${at}/ (project: ${process.argv[3] ? folder : "examples/"})`);
const stop = () => {
  rmSync(data, { recursive: true, force: true });
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
