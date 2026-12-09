import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { WebServer } from "../server/http.mjs";
import { MemoryStore, Session } from "../server/session.mjs";
import { icons, tools } from "../server/tools.mjs";

const dir = mkdtempSync(join(tmpdir(), "schemes-test-"));
after(() => rmSync(dir, { recursive: true, force: true }));

function make() {
  const s = new Session({ memory: new MemoryStore(join(dir, "data")), chat: `c${Math.random()}`, titleOf: () => undefined, restore: false, poll: 50 });
  return s;
}

test("the project folder is required, then new / save / overwrite", () => {
  const s = make();
  assert.throws(() => s.newTab(), /cartella/);
  assert.throws(() => s.setProject(join(dir, "missing")), /non esiste/);
  s.setProject(join(dir, "schemes"), { create: true });
  const a = s.newTab();
  const b = s.newTab();
  assert.equal(a.doc.name, "grid-1");
  assert.equal(b.doc.name, "grid-2");
  assert.equal(s.newTab("relational").doc.name, "relational-3", "named after its type, the number shared by all types");
  s.closeTab(s.tabs.at(-1).id);
  assert.ok(a.dirty);
  s.save(a.id);
  const file = join(dir, "schemes", "grid-1.schema");
  assert.ok(existsSync(file));
  assert.equal(JSON.parse(readFileSync(file, "utf8")).type, "grid");
  assert.equal(a.dirty, false);
  assert.throws(() => s.save(b.id, { name: "grid-1" }), (e) => e.status === 409 && e.exists);
  s.save(b.id, { name: "grid-1", overwrite: true });
  assert.ok(!s.tabs.includes(a), "the tab on the overwritten file is closed");
  const c = s.newTab();
  assert.equal(c.doc.name, "grid-2", "grid-1 exists on disk");
  s.close();
});

test("saving over the file of the active tab makes the saved tab active", () => {
  const s = make();
  s.setProject(join(dir, "p-active"), { create: true });
  const a = s.newTab("grid", "a");
  s.save(a.id);
  const b = s.newTab("grid", "b");
  s.activate(a.id);
  s.save(b.id, { name: "a", overwrite: true });
  assert.ok(!s.tabs.includes(a));
  assert.equal(s.active, b.id);
  assert.equal(s.pick(), b);
  s.close();
});

test("editor updates need the right base version", () => {
  const s = make();
  s.setProject(join(dir, "p2"), { create: true });
  const t = s.newTab();
  const doc = structuredClone(t.doc);
  doc.schema.description = "x";
  const v = s.update(t.id, doc, t.version);
  assert.equal(v, 2);
  assert.throws(() => s.update(t.id, doc, 1), (e) => e.status === 409);
  s.close();
});

test("tools: edit, read, icons, open", async () => {
  const s = make();
  const web = { url: "http://127.0.0.1:1/" };
  const defs = tools(s, web);
  const run = (name, args = {}) => defs.find((d) => d.name === name).run(args);
  assert.match(run("schemes_project"), /Nessuna cartella/);
  run("schemes_project", { folder: join(dir, "p3"), create: true });
  run("schemes_open", { new: true, name: "room" });
  assert.match(run("schemes_edit", { ops: [{ op: "paint", color: "#336699", area: { x: 0, y: 0, w: 2, h: 2 } }, { op: "icon", icon: "key", x: 0, y: 0 }] }), /4 celle/);
  assert.throws(() => run("schemes_edit", { ops: [{ op: "icon", icon: "not-an-icon", x: 0, y: 0 }] }), /inesistente/);
  const text = run("schemes_read");
  assert.match(text, /Schema "room"/);
  assert.match(text, /#336699/);
  // the cell under the cursor is reported even without a tool
  s.setSelection(undefined, { cell: [3, -2] });
  assert.match(run("schemes_read"), /cursore sulla cella \(3, -2\)/);
  s.setSelection(undefined, {});
  assert.doesNotMatch(run("schemes_read"), /Nell'editor/);
  assert.ok(icons().length > 1000);
  assert.match(run("schemes_icons", { query: "door" }), /door-open/);
  assert.match(run("schemes_save"), /room\.schema/);
  writeFileSync(join(dir, "p3", "other.schema"), JSON.stringify({ name: "other", type: "grid", version: 1, schema: {} }));
  assert.match(run("schemes_open", { file: "other" }), /Aperto other/);
  s.close();
});

test("http: state, doc, save target, refuses other hosts", async () => {
  const s = make();
  s.setProject(join(dir, "p4"), { create: true });
  const t = s.newTab();
  const web = new WebServer(s);
  const port = await web.start(48731);
  const base = `http://127.0.0.1:${port}`;
  const st = await (await fetch(`${base}/api/state`)).json();
  assert.equal(st.tabs[0].name, "grid-1");
  const d = await (await fetch(`${base}/api/doc?tab=${t.id}`)).json();
  assert.equal(d.doc.type, "grid");
  const post = (p, body) => fetch(`${base}${p}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, ...(await r.json()) }));
  const tg = await post("/api/target", { tab: t.id, name: "plan" });
  assert.equal(tg.path, "plan.schema");
  assert.equal(tg.exists, false);
  const sv = await post("/api/save", { tab: t.id, name: "plan" });
  assert.equal(sv.status, 200);
  const html = await fetch(`${base}/`);
  assert.equal(html.status, 200);
  const bad = await new Promise((ok) => request({ host: "127.0.0.1", port, path: "/api/state", headers: { host: "evil.example" } }, (r) => { r.resume(); ok(r.statusCode); }).end());
  assert.equal(bad, 403);
  await web.stop();
  s.close();
});

test("export PNG and import legend", () => {
  const s = make();
  s.setProject(join(dir, "p5"), { create: true });
  const a = s.newTab(undefined, "source");
  s.change(a.id, (schema) => {
    schema.colors.push({ color: "#123456", label: "acqua", cells: [[0, 0]] });
    schema.icons.push({ icon: "key", label: "chiave", cells: [[0, 0]] });
    return schema;
  });
  s.save(a.id);
  const b = s.newTab(undefined, "target");
  const r = s.importLegend(b.id, "source");
  assert.deepEqual([r.colors, r.icons], [1, 1]);
  assert.deepEqual(b.doc.schema.colors, [{ color: "#123456", label: "acqua", cells: [] }]);
  assert.ok(b.dirty);
  assert.throws(() => s.importLegend(b.id, "missing"), /inesistente/);
  const png = Buffer.from("89504e470d0a1a0a0000", "hex");
  const out = s.writeExport(b.id, "picture", png);
  assert.ok(out.endsWith("/p5/picture.png"));
  assert.throws(() => s.writeExport(b.id, "picture", png), (e) => e.status === 409 && e.exists);
  s.writeExport(b.id, "picture.png", png, { overwrite: true });
  assert.throws(() => s.writeExport(b.id, "x", Buffer.from("nope")), /PNG/);
  // an SVG: the text, as <name>.svg
  const svg = s.writeExport(b.id, "picture.svg", '<svg xmlns="http://www.w3.org/2000/svg"></svg>');
  assert.ok(svg.endsWith("/p5/picture.svg"));
  assert.match(readFileSync(svg, "utf8"), /^<svg /);
  assert.throws(() => s.writeExport(b.id, "y", "<html>"), /SVG/);
  s.close();
});

test("AI notes: written only by Claude (schemes_ai), kept in the file, read-only for the editor", () => {
  const s = make();
  const defs = tools(s, { url: "http://127.0.0.1:1/" });
  const run = (name, args = {}) => defs.find((d) => d.name === name).run(args);
  run("schemes_project", { folder: join(dir, "p-ai"), create: true });
  for (const type of ["grid", "relational", "flow"]) {
    run("schemes_open", { new: true, type, name: `ai-${type}` });
    assert.match(run("schemes_ai"), /nessuna nota AI/);
    assert.match(run("schemes_read"), /NOTE AI: \(vuote/);
    assert.match(run("schemes_ai", { text: "Maps the tables of db.sql" }), /aggiornate/);
    run("schemes_ai", { text: "Todo: indexes", append: true });
    const t = s.pick();
    assert.equal(t.doc.ai, "Maps the tables of db.sql\nTodo: indexes");
    assert.ok(t.dirty);
    // the editor sends the document without the notes, or with other notes: they stay
    const doc = structuredClone(t.doc);
    doc.ai = "changed by the editor";
    doc.schema.description = "x";
    s.update(t.id, doc, t.version);
    assert.equal(s.pick().doc.ai, "Maps the tables of db.sql\nTodo: indexes");
    const doc2 = structuredClone(s.pick().doc);
    delete doc2.ai;
    doc2.schema.description = "y";
    s.update(t.id, doc2, s.pick().version);
    assert.equal(s.pick().doc.ai, "Maps the tables of db.sql\nTodo: indexes");
    assert.match(run("schemes_read"), /NOTE AI \(tue[^\n]*\nMaps the tables of db\.sql\nTodo: indexes/);
    run("schemes_save");
    const file = join(dir, "p-ai", `ai-${type}.schema`);
    assert.equal(JSON.parse(readFileSync(file, "utf8")).ai, "Maps the tables of db.sql\nTodo: indexes");
    run("schemes_close", { tab: `ai-${type}` });
    run("schemes_open", { file: `ai-${type}` });
    assert.match(run("schemes_ai"), /Todo: indexes/);
    // empty text: the notes go (and the field leaves the file)
    run("schemes_ai", { text: "" });
    run("schemes_save");
    assert.equal(JSON.parse(readFileSync(file, "utf8")).ai, undefined);
  }
  s.close();
});

test("linked schemes: only .schema files on the computer, never network paths", () => {
  const s = make();
  s.setProject(join(dir, "p-linked"), { create: true });
  const a = s.newTab("grid", "sub");
  s.save(a.id);
  writeFileSync(join(dir, "p-linked", "notes.txt"), "secret");
  assert.ok(s.linked("sub.schema"));
  assert.ok(s.linked("sub"), "without the extension too");
  assert.equal(s.linked("notes.txt"), undefined);
  assert.equal(s.linked("//attacker.example/share/x.schema"), undefined);
  assert.equal(s.linked(String.raw`\\attacker.example\share\x.schema`), undefined);
  s.close();
});

test("a new measured height from the editor does not make the tab unsaved", () => {
  const s = make();
  s.setProject(join(dir, "p-measured"), { create: true });
  const t = s.newTab("relational", "m");
  s.change(t.id, () => ({ ...t.doc.schema, entities: [{ id: "entity-1", x: 0, y: 0, w: 8, h: 3, title: "A", color: "#4472c4", properties: [] }] }));
  s.save(t.id);
  const modified = t.doc.modified;
  const doc = structuredClone(t.doc);
  doc.schema.entities[0].h = 4; // the editor measured it
  s.update(t.id, doc, t.version);
  assert.equal(t.doc.schema.entities[0].h, 4);
  assert.equal(t.dirty, false);
  assert.equal(t.doc.modified, modified);
  doc.schema.entities[0].title = "B"; // a real change
  s.update(t.id, doc, t.version);
  assert.equal(t.dirty, true);
  s.close();
});

test("section rows: the server reads the section, refuses cycles and missing files", () => {
  const s = make();
  const defs = tools(s, { url: "http://127.0.0.1:1/" });
  const run = (name, args = {}) => defs.find((d) => d.name === name).run(args);
  const p = join(dir, "psec");
  run("schemes_project", { folder: p, create: true });
  const iface = (name, schema) => writeFileSync(join(p, `${name}.schema`), JSON.stringify({ name, type: "interface", version: 1, schema }));
  iface("header", { fixed: false, rows: [{ id: "row-1", unit: "px", size: 300 }, { id: "row-2", unit: "px", size: 150 }] });
  iface("loop", { fixed: false, rows: [{ id: "row-1", unit: "px", size: 100, section: { file: "home.schema" } }] });
  run("schemes_open", { new: true, type: "interface", name: "home" });
  run("schemes_edit", { ops: [{ op: "fixed", fixed: false }, { op: "row" }, { op: "section", id: "row-1", file: "header.schema" }] });
  assert.match(run("schemes_read"), /alta 690 px/);
  run("schemes_save");
  assert.throws(() => run("schemes_edit", { ops: [{ op: "section", id: "row-2", file: "loop.schema" }] }), /circolare/);
  assert.throws(() => run("schemes_edit", { ops: [{ op: "section", id: "row-2", file: "gone.schema" }] }), /raggiungibile/);
  rmSync(join(p, "header.schema"));
  assert.match(run("schemes_read"), /NON RAGGIUNGIBILE/);
  s.close();
});

test("a file changed on disk under unsaved changes: the tab says so, then reloads it or keeps its own", async () => {
  const s = make();
  const p = join(dir, "p-stale");
  s.setProject(p, { create: true });
  const a = s.newTab("grid", "a");
  s.save(a.id);
  const file = join(p, "a.schema");
  const onDisk = (description) => {
    writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, "utf8")), schema: { ...a.doc.schema, description } }));
    s.onDisk(a);
  };
  const mine = (description) => s.update(a.id, { ...a.doc, schema: { ...a.doc.schema, description } }, a.version);
  // a clean tab just reloads
  onDisk("disk 1");
  assert.equal(a.doc.schema.description, "disk 1");
  assert.ok(!a.stale && !a.dirty);
  // unsaved changes: they stay, and the tab says the file changed
  mine("mine");
  onDisk("disk 2");
  assert.equal(a.doc.schema.description, "mine");
  assert.equal(a.stale, true);
  const web = new WebServer(s);
  assert.equal(web.state().tabs[0].stale, true, "the editor's state has it");
  const defs = tools(s, { url: "http://127.0.0.1:1/" });
  const run = (name, args = {}) => defs.find((d) => d.name === name).run(args);
  assert.match(run("schemes_read"), /il file è cambiato su disco/);
  assert.match(run("schemes_tabs"), /il file è cambiato su disco/);
  // keep mine: the warning goes, the changes stay (the next save overwrites the file)
  s.keepMine(a.id);
  assert.ok(!a.stale && a.dirty);
  assert.equal(a.doc.schema.description, "mine");
  // reload: the file wins
  onDisk("disk 3");
  assert.equal(a.stale, true);
  const v = a.version;
  s.reload(a.id);
  assert.equal(a.doc.schema.description, "disk 3");
  assert.ok(!a.stale && !a.dirty);
  assert.ok(a.version > v, "the editor reloads it");
  // a save of the tab ends the warning too
  mine("mine 2");
  onDisk("disk 4");
  assert.equal(a.stale, true);
  s.save(a.id);
  assert.ok(!a.stale);
  assert.equal(JSON.parse(readFileSync(file, "utf8")).schema.description, "mine 2");
  // over http
  const port = await web.start(48733);
  const post = (path, body) => fetch(`http://127.0.0.1:${port}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json());
  mine("mine 3");
  onDisk("disk 5");
  assert.equal((await post("/api/keep-mine", { tab: a.id })).ok, true);
  assert.ok(!a.stale && a.dirty);
  onDisk("disk 6");
  assert.equal((await post("/api/reload", { tab: a.id })).ok, true);
  assert.equal(a.doc.schema.description, "disk 6");
  await web.stop();
  s.close();
});

test("the Interface scheme is called Wireframe: its title, the names of new ones, the type wireframe; the New menu's order", () => {
  const s = make();
  s.setProject(join(dir, "p-wireframe"), { create: true });
  const t = s.newTab("wireframe");
  assert.equal(t.doc.type, "interface", "the files keep their type");
  assert.equal(t.doc.name, "wireframe-1");
  assert.equal(s.newTab("interface").doc.name, "wireframe-2");
  const st = new WebServer(s).state();
  assert.deepEqual(st.types.map((x) => x.title), ["Flowchart", "Architecture", "Relational", "Wireframe", "Grid"]);
  const defs = tools(s, { url: "http://127.0.0.1:1/" });
  const run = (name, args = {}) => defs.find((d) => d.name === name).run(args);
  assert.match(run("schemes_read"), /tipo Wireframe \(interface\)/);
  run("schemes_open", { new: true, type: "wireframe", name: "home" });
  assert.equal(s.pick().doc.type, "interface");
  s.close();
});

test("the Software scheme is called Architecture: its title, the names of new ones, the type architecture", () => {
  const s = make();
  s.setProject(join(dir, "p-architecture"), { create: true });
  const t = s.newTab("architecture");
  assert.equal(t.doc.type, "software", "the files keep their type");
  assert.equal(t.doc.name, "architecture-1");
  assert.equal(s.newTab("software").doc.name, "architecture-2");
  const defs = tools(s, { url: "http://127.0.0.1:1/" });
  const run = (name, args = {}) => defs.find((d) => d.name === name).run(args);
  assert.match(run("schemes_read"), /tipo Architecture \(software\)/);
  run("schemes_open", { new: true, type: "architecture", name: "shop" });
  assert.equal(s.pick().doc.type, "software");
  const open = defs.find((d) => d.name === "schemes_open");
  assert.ok(open.inputSchema.properties.type.enum.includes("architecture"));
  s.close();
});

test("new schemes share one growing number across types: relational-1, architecture-2, wireframe-3", () => {
  const s = make();
  const root = join(dir, "p-numbers");
  s.setProject(root, { create: true });
  assert.equal(s.newTab("relational").doc.name, "relational-1");
  assert.equal(s.newTab("architecture").doc.name, "architecture-2");
  assert.equal(s.newTab("wireframe").doc.name, "wireframe-3");
  writeFileSync(join(root, "flow-7.schema"), "{}");
  assert.equal(s.newTab("flow").doc.name, "flow-8", "after the highest number in the folder too, of any type");
  s.closeTab(s.tabs.at(-1).id);
  assert.equal(s.newTab("grid").doc.name, "grid-8", "a closed unsaved one leaves its number free");
  writeFileSync(join(root, "notes-40.schema"), "{}");
  assert.equal(s.newTab("grid").doc.name, "grid-9", "names not made by + New don't count");
  s.close();
});

test("http: every response forbids framing and sniffing (clickjacking)", async () => {
  const { SECURITY_HEADERS } = await import("../server/http.mjs");
  const s = make();
  const web = new WebServer(s);
  const port = await web.start(48735);
  const base = `http://127.0.0.1:${port}`;
  const page = await fetch(`${base}/`);
  const api = await fetch(`${base}/api/state`);
  const refused = await fetch(`${base}/api/new`, { method: "POST", headers: { "content-type": "application/json", origin: "https://evil.example" }, body: "{}" });
  assert.equal(refused.status, 403);
  for (const r of [page, api, refused]) {
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) assert.equal(r.headers.get(k), v, `${k} on ${r.url}`);
  }
  assert.match(page.headers.get("content-security-policy"), /frame-ancestors 'none'/);
  await web.stop();
  s.close();
});

test("paths: a link in the project folder can't lead out of it, nor a device name or a stream", async () => {
  const { inside } = await import("../server/session.mjs");
  const { mkdirSync, symlinkSync } = await import("node:fs");
  const root = join(dir, "inside-root");
  const out = join(dir, "inside-out");
  mkdirSync(join(root, "sub"), { recursive: true });
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, "secret.schema"), "{}");
  symlinkSync(out, join(root, "link"), "junction"); // a junction: no privilege needed on Windows
  assert.equal(inside(root, join(root, "a.schema")), true, "a file not there yet, in the folder");
  assert.equal(inside(root, join(root, "sub", "b.schema")), true);
  assert.equal(inside(root, join(root, "..", "inside-out", "secret.schema")), false);
  assert.equal(inside(root, join(root, "link", "secret.schema")), false, "through the junction: outside for real");
  assert.equal(inside(root, join(root, "link", "new.schema")), false);
  for (const name of ["CON", "con.schema", "NUL.txt", "COM1.schema", "lpt9", "a.schema:stream"]) {
    assert.equal(inside(root, join(root, name)), false, name);
  }
  assert.equal(inside(root, root), false, "the folder itself is not a file in it");

  // the editor's Open menu goes through it
  const s = make();
  s.setProject(root);
  const web = new WebServer(s);
  const port = await web.start(48737);
  const open = (file) => fetch(`http://127.0.0.1:${port}/api/open`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ file }) }).then((r) => r.status);
  assert.equal(await open("link/secret.schema"), 400);
  assert.equal(await open("CON.schema"), 400);
  await web.stop();
  s.close();
});
