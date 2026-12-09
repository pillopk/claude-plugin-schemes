// Retakes the editor screenshots of the documentation (docs/images/) from the examples.
//   node --experimental-websocket scripts/screenshots.mjs
// It starts its own test server on port 47991 (never the user's 47993) with examples/ as the project
// folder, drives Microsoft Edge headless through the DevTools protocol and stops both at the end.
// Node 20 needs --experimental-websocket (the WebSocket client is built in from Node 22).
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { WebServer } from "../server/http.mjs";
import { MemoryStore, Session } from "../server/session.mjs";

const EDGE = process.env.EDGE || "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const PORT = 47991;
const plugin = fileURLToPath(new URL("..", import.meta.url));
const out = join(plugin, "docs", "images");

// file in examples/, image name, viewport, how many times to zoom in after the fit
const SHOTS = [
  ["office-floor.schema", "grid", 1600, 900, 0],
  ["order-flow.schema", "flow", 1600, 900, 0],
  ["master-data.schema", "relational", 2560, 1440, 0],
  ["master-data.schema", "relational-detail", 1600, 900, 3],
  ["application.schema", "wireframe", 1600, 900, 0],
  ["application-form-3.schema", "wireframe-form", 1600, 900, 0],
  ["website.schema", "architecture", 1600, 900, 0],
];

if (typeof WebSocket === "undefined") {
  console.error("run it with: node --experimental-websocket scripts/screenshots.mjs");
  process.exit(1);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const data = mkdtempSync(join(tmpdir(), "schemes-shots-"));
// examples: null = the examples are the project's files here, not the plugin's examples (no bar over the canvas)
const session = new Session({ memory: new MemoryStore(data), chat: `shots-${PORT}`, titleOf: () => "Schemes", restore: false, examples: null });
session.setProject(join(plugin, "examples"));
const web = new WebServer(session);
const at = await web.start(PORT, 1);
const base = `http://127.0.0.1:${at}`;

const profile = mkdtempSync(join(tmpdir(), "schemes-edge-"));
const edge = spawn(EDGE, ["--headless=new", "--disable-gpu", "--hide-scrollbars", "--remote-debugging-port=9333", `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
let targets;
for (let i = 0; i < 50 && !targets; i++) {
  try { targets = await (await fetch("http://127.0.0.1:9333/json/list")).json(); } catch { await sleep(200); }
}
const ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener("open", r));
let seq = 0;
const pending = new Map();
ws.addEventListener("message", (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
});
const cdp = (method, params = {}) => new Promise((r) => { const id = ++seq; pending.set(id, r); ws.send(JSON.stringify({ id, method, params })); });

await cdp("Page.enable");
try {
  for (const [file, name, w, h, zoomIn] of SHOTS) {
    await cdp("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: false });
    for (const t of [...session.tabs]) session.closeTab(t.id);
    await fetch(`${base}/api/open`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ file }) });
    await cdp("Page.navigate", { url: `${base}/` });
    await sleep(3000);
    if (zoomIn) {
      await cdp("Runtime.evaluate", { expression: `(() => { const b = [...document.querySelectorAll("#zoom-bar button")].find((x) => /zoom in/i.test(x.title)); for (let i = 0; i < ${zoomIn}; i++) b?.click(); })()` });
      await sleep(1500);
    }
    const shot = await cdp("Page.captureScreenshot", { format: "png" });
    writeFileSync(join(out, `${name}.png`), Buffer.from(shot.result.data, "base64"));
    console.log(`docs/images/${name}.png`);
  }
} finally {
  ws.close();
  edge.kill();
  await web.stop();
  rmSync(data, { recursive: true, force: true });
}
process.exit(0);
