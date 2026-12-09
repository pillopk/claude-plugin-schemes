// The plugin's examples, opened where they are: changed freely, never saved (the Examples page of the Docs tab).
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { WebServer } from "../server/http.mjs";
import { EXAMPLES_DIR, MemoryStore, Session } from "../server/session.mjs";
import { tools } from "../server/tools.mjs";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..");
const dir = mkdtempSync(join(tmpdir(), "schemes-examples-"));
const names = readdirSync(join(repo, "examples")).filter((f) => f.endsWith(".schema")).map((f) => f.slice(0, -7));
const make = (opts = {}) => new Session({ memory: new MemoryStore(join(dir, "data")), chat: `c${Math.random()}`, titleOf: () => undefined, restore: false, poll: 50, ...opts });

test("examples: the folder is the plugin's own", () => {
  assert.equal(EXAMPLES_DIR.replace(/\\/g, "/"), join(repo, "examples").replace(/\\/g, "/"));
  assert.ok(names.length >= 12);
});

test("examples: one opens without a project folder; its links lead to the other examples, never to the project's files", () => {
  const s = make();
  const tab = s.openExample("application");
  assert.equal(tab.example, true);
  assert.equal(tab.dirty, false);
  const pages = [...JSON.stringify(tab.doc.schema).matchAll(/"file":"([^"]*)"/g)].map((m) => m[1]);
  assert.deepEqual(pages, ["application-form-1.schema", "application-form-2.schema", "application-form-3.schema"], "as written in the file");
  const base = s.baseOf(tab);
  assert.equal(base, EXAMPLES_DIR.split("\\").join("/"));
  // a project with a file of the same name: the example's link still leads to the example
  s.setProject(join(dir, "same-names"), { create: true });
  writeFileSync(join(s.root, "application-form-1.schema"), readFileSync(join(repo, "examples", "office-floor.schema")));
  assert.equal(s.baseOf(s.openExample("order-flow")), base);
  const linked = s.linked(pages[0], base);
  assert.equal(linked, `${base}/application-form-1.schema`);
  assert.equal(s.readScheme(pages[0], base).doc.type, "interface");
  assert.equal(s.display(linked, base), "application-form-1.schema");
  assert.equal(s.open(linked).example, true, "a link followed opens the other example, an example too");
  assert.equal(s.baseOf(s.newTab("grid")), s.root, "a scheme of the project: the project folder");
  assert.ok(s.files(undefined, base).some((f) => f.endsWith("/master-data.schema")), "the examples, for the page's lists");
  s.close();
});

test("examples: only a name of the examples folder", () => {
  const s = make();
  for (const bad of ["../package", "..\\README", "C:/Windows/win.ini", "nope", ""]) assert.throws(() => s.openExample(bad), (e) => e.status === 404 || e.status === 400, bad);
  assert.equal(s.openExample("order-flow.schema").doc.type, "flow", "with the extension too");
  s.close();
});

test("examples: changed freely, never saved, not remembered by the chat", () => {
  const s = make();
  s.setProject(join(dir, "proj"), { create: true });
  const tab = s.openExample("order-flow");
  const changed = structuredClone(tab.doc);
  changed.schema.description = "mine";
  const v = s.update(tab.id, changed, tab.version);
  assert.equal(v, tab.version);
  assert.equal(tab.dirty, true, "the editor's change");
  s.change(tab.id, (x) => ({ ...x, description: "Claude's" }));
  assert.equal(tab.doc.schema.description, "Claude's");
  s.setAi(tab.id, "notes");
  assert.equal(tab.doc.ai, "notes");
  const no = (e) => e.status === 403 && e.example === true && /non salvare/.test(e.message);
  assert.throws(() => s.save(tab.id), no, "save");
  assert.throws(() => s.save(tab.id, { name: "copy" }), no, "save as");
  assert.ok(!existsSync(join(s.root, "copy.schema")));
  assert.match(readFileSync(join(repo, "examples", "order-flow.schema"), "utf8"), /"file": "|"type": "flow"/, "on disk nothing changed");
  assert.ok(!readFileSync(join(repo, "examples", "order-flow.schema"), "utf8").includes("Claude's"));
  // an image goes into the project folder, never next to the example
  assert.equal(s.target(tab, "flow", ".png").file, `${s.root}/flow.png`);
  s.rememberNow();
  assert.ok(!JSON.stringify(s.memory.chat(s.chat)).includes("order-flow"), "not remembered");
  s.close();
});

test("examples: the MCP tools edit it, never save it", () => {
  const s = make();
  s.setProject(join(dir, "proj2"), { create: true });
  s.openExample("office-floor");
  const defs = tools(s, { url: "http://127.0.0.1:1/" });
  const run = (name, args = {}) => defs.find((d) => d.name === name).run(args);
  assert.match(run("schemes_read"), /office-floor/);
  assert.match(run("schemes_tabs"), /esempio del plugin: modificabile, non si salva/);
  assert.match(run("schemes_edit", { ops: [{ op: "description", text: "x" }] }), /office-floor/);
  assert.throws(() => run("schemes_save"), /non salvare/);
  s.close();
});

test("examples: http lists the tabs as examples, opens one by name, takes its changes, refuses its save", async () => {
  const s = make();
  const web = new WebServer(s);
  const port = await web.start(48781);
  const post = (path, body) => fetch(`http://127.0.0.1:${port}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const r = await post("/api/open-example", { name: "website" });
  assert.equal(r.status, 200);
  const { tab } = await r.json();
  const st = await (await fetch(`http://127.0.0.1:${port}/api/state`)).json();
  assert.equal(st.tabs.find((t) => t.id === tab).example, true);
  assert.equal((await post("/api/open-example", { name: "../package.json" })).status, 404);
  // the page names its tab: the lists and the links are the examples'
  const get = (path, from) => fetch(`http://127.0.0.1:${port}${path}`, { headers: from ? { "x-schemes-tab": from } : {} }).then((x) => x.json());
  assert.deepEqual((await get("/api/relational", tab)).files.map((f) => f.file), ["master-data.schema"]);
  assert.equal((await get("/api/scheme?file=application.schema", tab)).file, "application.schema");
  assert.equal((await get("/api/scheme?file=application.schema")).error !== undefined, true, "from no tab: not the project's");
  assert.deepEqual((await (await post("/api/exists", { files: ["master-data.schema"] })).json()).exists, { "master-data.schema": false });
  const ex = await fetch(`http://127.0.0.1:${port}/api/exists`, { method: "POST", headers: { "content-type": "application/json", "x-schemes-tab": tab }, body: JSON.stringify({ files: ["master-data.schema"] }) });
  assert.deepEqual((await ex.json()).exists, { "master-data.schema": true });
  const doc = await (await fetch(`http://127.0.0.1:${port}/api/doc?tab=${tab}`)).json();
  doc.doc.schema.description = "mine";
  assert.equal((await post("/api/doc", { tab, doc: doc.doc, base: doc.version })).status, 200);
  const refused = await post("/api/save", { tab });
  assert.equal(refused.status, 403);
  assert.equal((await refused.json()).example, true);
  await web.stop();
  s.close();
});

test("examples: the Docs page lists the main examples (a wireframe's pages and sections are reached from it), with its Open button, and says they are never saved", () => {
  const html = readFileSync(join(repo, "web", "help", "examples.html"), "utf8");
  const listed = [...html.matchAll(/data-example="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(new Set(listed).size, listed.length, "each example once");
  for (const n of listed) assert.ok(names.includes(n), `${n} is an example`);
  // the others are reached from a listed one: the pages, sections and forms of the main wireframes
  const reached = new Set(listed);
  for (let grew = true; grew; ) {
    grew = false;
    for (const n of [...reached])
      for (const [, f] of readFileSync(join(repo, "examples", `${n}.schema`), "utf8").matchAll(/"file": "([^"]+)\.schema"/g))
        if (!reached.has(f)) reached.add(f), (grew = true);
  }
  assert.deepEqual([...reached].sort(), [...names].sort(), "every example listed or linked from one listed");
  for (const sub of ["application-form-1", "site-hero", "site-cards"]) assert.ok(!listed.includes(sub), `${sub}: reached from its main scheme`);
  assert.match(html, /class="note[^"]*"[^>]*>[^<]*(<[^>]+>[^<]*)*can't be saved/i, "said in a note");
});

test("examples: the package carries them", () => {
  assert.match(readFileSync(join(repo, "scripts", "package.py"), "utf8"), /TREES = \[[^\]]*"examples"/);
  // and their .schema files are not left out with the stray ones
  assert.match(readFileSync(join(repo, "scripts", "package.py"), "utf8"), /if tree == "examples" else \("node_modules", "\*\.schema"/);
});
