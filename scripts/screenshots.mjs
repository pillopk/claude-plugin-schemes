// Retakes the editor screenshots of the documentation (docs/images/) from the examples.
//   node --experimental-websocket scripts/screenshots.mjs
// It starts its own test server on port 47991 (never the user's 47993) with examples/ as the project
// folder, drives Microsoft Edge headless through the DevTools protocol and stops both at the end.
// Node 20 needs --experimental-websocket (the WebSocket client is built in from Node 22).
// Then it composes docs/images/patchwork.png, the README's first image, from all the screenshots;
// with --patchwork it only composes it again from the screenshots already there; image names
// (e.g. `wireframe-flow`) retake only those screenshots.
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
  ["site-home.schema", "wireframe-flow", 1600, 900, 0],
  ["website.schema", "architecture", 1600, 900, 0],
];

// The README's patchwork: a 4 x 4 grid of 16:9 cells; [image, column, row, cells per side].
const CELL = [480, 270];
const GAP = 8;
const PATCHWORK = [
  ["wireframe", 0, 0, 2],
  ["flow", 2, 0, 1],
  ["grid", 3, 0, 1],
  ["wireframe-flow", 2, 1, 1],
  ["relational-detail", 3, 1, 1],
  ["architecture", 0, 2, 2],
  ["relational", 2, 2, 2],
];
const onlyPatchwork = process.argv.includes("--patchwork");
const names = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const shots = onlyPatchwork ? [] : SHOTS.filter(([, name]) => !names.length || names.includes(name));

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
// Draws the patchwork in the page's canvas (cover and center, rounded corners) and returns it as PNG.
async function patchwork() {
  const tiles = PATCHWORK.map(([name, col, row, span]) => ({
    src: `data:image/png;base64,${readFileSync(join(out, `${name}.png`)).toString("base64")}`,
    x: GAP + col * (CELL[0] + GAP), y: GAP + row * (CELL[1] + GAP),
    w: span * CELL[0] + (span - 1) * GAP, h: span * CELL[1] + (span - 1) * GAP,
  }));
  const width = GAP + 4 * (CELL[0] + GAP), height = GAP + 4 * (CELL[1] + GAP);
  const draw = async (tiles, width, height) => {
    const c = document.createElement("canvas");
    c.width = width; c.height = height;
    const g = c.getContext("2d");
    g.fillStyle = "#2b3440";
    g.fillRect(0, 0, width, height);
    for (const t of tiles) {
      const img = new Image();
      img.src = t.src;
      await img.decode();
      const k = Math.max(t.w / img.width, t.h / img.height);
      const sw = t.w / k, sh = t.h / k;
      g.save();
      g.beginPath();
      g.roundRect(t.x, t.y, t.w, t.h, 6);
      g.clip();
      g.imageSmoothingQuality = "high";
      g.drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, t.x, t.y, t.w, t.h);
      g.restore();
    }
    return c.toDataURL("image/png").split(",")[1];
  };
  await cdp("Page.navigate", { url: "about:blank" });
  await sleep(500);
  const r = await cdp("Runtime.evaluate", { expression: `(${draw})(${JSON.stringify(tiles)}, ${width}, ${height})`, awaitPromise: true, returnByValue: true });
  if (!r.result?.result?.value) throw new Error(`patchwork: ${JSON.stringify(r.result?.exceptionDetails ?? r)}`);
  writeFileSync(join(out, "patchwork.png"), Buffer.from(r.result.result.value, "base64"));
  console.log("docs/images/patchwork.png");
}

try {
  for (const [file, name, w, h, zoomIn] of shots) {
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
  await patchwork();
} finally {
  ws.close();
  edge.kill();
  await web.stop();
  rmSync(data, { recursive: true, force: true });
}
process.exit(0);
