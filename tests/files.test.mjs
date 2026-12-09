// The + Open dialog's file operations (server/files.mjs), through the session and over HTTP.
import assert from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { fileURLToPath } from "node:url";
import { checkName, info, tree } from "../server/files.mjs";
import { WebServer } from "../server/http.mjs";
import { MemoryStore, Session } from "../server/session.mjs";

const EXAMPLES = fileURLToPath(new URL("../examples", import.meta.url));
let dir;
let root;
let s;
let web;

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "schemes-files-"));
  root = join(dir, "schemes");
  cpSync(EXAMPLES, root, { recursive: true });
  s = new Session({ memory: new MemoryStore(join(dir, "data")), chat: `c${Math.random()}`, titleOf: () => undefined, restore: false, poll: 50 });
  s.setProject(root);
  web = new WebServer(s);
  await web.start(0, 1);
});

afterEach(async () => {
  s.close();
  await web.stop();
  rmSync(dir, { recursive: true, force: true });
});

const names = (entries) => entries.map((e) => (e.type === "dir" ? `${e.name}/` : e.name));
const post = async (path, body) => {
  const r = await fetch(`${web.url}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return { status: r.status, ...(await r.json()) };
};
const get = async (path) => (await fetch(`${web.url}${path}`)).json();

test("the tree: folders first, then .schema files with their kind and last change; other files left out", () => {
  mkdirSync(join(root, "drafts"));
  mkdirSync(join(root, ".hidden"));
  writeFileSync(join(root, "notes.txt"), "x");
  writeFileSync(join(root, "drafts", "broken.schema"), "{");
  const t = tree(root);
  assert.equal(t[0].name, "drafts");
  assert.deepEqual(names(t[0].children), ["broken.schema"]);
  assert.equal(t[0].children[0].path, "drafts/broken.schema");
  assert.equal(t[0].children[0].kind, null, "a file that can't be read has no kind");
  assert.ok(!names(t).includes("notes.txt") && !names(t).includes(".hidden/"));
  const flow = t.find((e) => e.name === "order-flow.schema");
  assert.equal(flow.kind, "flow");
  assert.ok(flow.mtime > 0);
});

test("names: one segment, valid on Windows, .schema added to files", () => {
  assert.equal(checkName("plan", "file"), "plan.schema");
  assert.equal(checkName(" plan.schema ", "file"), "plan.schema");
  assert.equal(checkName("drafts", "dir"), "drafts");
  for (const bad of ["", ".schema", "a/b", "a\\b", "x:y", "what?", ".git", "con", "LPT1.schema", "dot.", "x".repeat(121)]) {
    assert.throws(() => checkName(bad, bad.endsWith(".schema") ? "file" : "dir"), undefined, bad);
  }
});

test("a folder is created inside the project folder, never outside", () => {
  assert.equal(s.makeDir("", "drafts"), "drafts");
  assert.equal(s.makeDir("drafts", "old"), "drafts/old");
  assert.ok(existsSync(join(root, "drafts", "old")));
  assert.throws(() => s.makeDir("", "drafts"), /esiste già/);
  assert.throws(() => s.makeDir("..", "x"), /fuori dalla cartella del progetto/);
  assert.throws(() => s.makeDir("drafts/../..", "x"), /fuori dalla cartella del progetto/);
});

test("renaming a file: the scheme takes the new name, its tab follows with the unsaved changes", () => {
  const tab = s.open("order-flow.schema");
  s.change(tab.id, (schema) => ({ ...schema, description: "changed here" }));
  assert.ok(tab.dirty);
  const r = s.renamePath("order-flow.schema", "orders");
  assert.deepEqual(r, { from: "order-flow.schema", to: "orders.schema" });
  assert.ok(existsSync(join(root, "orders.schema")) && !existsSync(join(root, "order-flow.schema")));
  assert.equal(JSON.parse(readFileSync(join(root, "orders.schema"), "utf8")).name, "orders", "the name in the file follows");
  assert.equal(tab.file, `${root.replace(/\\/g, "/")}/orders.schema`);
  assert.equal(tab.doc.name, "orders");
  assert.ok(tab.dirty, "the unsaved changes stay");
  assert.equal(tab.doc.schema.description, "changed here");
  s.save(tab.id);
  assert.ok(existsSync(join(root, "orders.schema")) && !existsSync(join(root, "order-flow.schema")), "a save goes to the new file");
  assert.throws(() => s.renamePath("orders.schema", "website"), /esiste già/);
});

test("renaming a folder moves the tabs inside it; the schemes that link to it are reported", () => {
  mkdirSync(join(root, "pages"));
  for (const n of ["application-form-1", "application-form-2"]) cpSync(join(root, `${n}.schema`), join(root, "pages", `${n}.schema`));
  // the body container of application links to the pages: point it at the folder
  const app = JSON.parse(readFileSync(join(root, "application.schema"), "utf8"));
  const text = JSON.stringify(app).replaceAll('"file":"application-form-1"', '"file":"pages/application-form-1"').replaceAll('"file":"application-form-1.schema"', '"file":"pages/application-form-1.schema"');
  assert.notEqual(text, JSON.stringify(app), "application links to application-form-1");
  writeFileSync(join(root, "application.schema"), text);
  const tab = s.open("pages/application-form-2.schema");
  const i = info(root, "pages");
  assert.equal(i.type, "dir");
  assert.equal(i.schemes, 2);
  assert.deepEqual(i.linkers, ["application.schema"]);
  s.renamePath("pages", "screens");
  assert.equal(tab.file.endsWith("/screens/application-form-2.schema"), true);
  assert.equal(tab.doc.name, "application-form-2", "a folder's rename leaves the names alone");
});

test("the files that link to a scheme: subprocesses, pages, linked forms, Architecture links", () => {
  assert.deepEqual(info(root, "master-data.schema").linkers.sort(), ["application-form-2.schema", "application-form-3.schema", "website.schema"]);
  assert.ok(info(root, "order-flow.schema").linkers.includes("website.schema"));
});

test("deleting a file closes its tab; deleting a folder takes its content", () => {
  const keep = s.open("website.schema");
  const gone = s.open("order-flow.schema");
  assert.equal(s.removePath("order-flow.schema"), "order-flow.schema");
  assert.ok(!s.tabs.includes(gone) && s.tabs.includes(keep));
  assert.equal(s.active, keep.id);
  mkdirSync(join(root, "drafts"));
  writeFileSync(join(root, "drafts", "a.txt"), "x");
  cpSync(join(root, "website.schema"), join(root, "drafts", "w.schema"));
  const d = info(root, "drafts");
  assert.equal(d.schemes, 1);
  assert.equal(d.others, 1);
  s.removePath("drafts");
  assert.ok(!existsSync(join(root, "drafts")));
});

test("refused: the project folder itself, other files, paths outside", () => {
  writeFileSync(join(root, "notes.txt"), "x");
  writeFileSync(join(dir, "outside.schema"), "{}");
  assert.throws(() => s.removePath(""), /non è dentro la cartella del progetto/);
  assert.throws(() => s.renamePath(".", "x"), /non è dentro la cartella del progetto/);
  assert.throws(() => s.removePath("notes.txt"), /solo file \.schema e cartelle/);
  assert.throws(() => s.removePath("../outside.schema"), /fuori dalla cartella del progetto/);
  assert.throws(() => s.removePath("nothing.schema"), /non esiste/);
  assert.ok(existsSync(join(dir, "outside.schema")));
});

test("a link inside the project folder that leads out is refused", (t) => {
  const outside = join(dir, "elsewhere");
  mkdirSync(outside);
  writeFileSync(join(outside, "x.schema"), "{}");
  try {
    symlinkSync(outside, join(root, "link"), "junction");
  } catch {
    t.skip("links can't be made here");
    return;
  }
  assert.throws(() => s.removePath("link/x.schema"), /fuori dalla cartella del progetto/);
  assert.throws(() => s.makeDir("link", "y"), /fuori dalla cartella del progetto/);
  assert.ok(existsSync(join(outside, "x.schema")));
});

test("over HTTP: the tree with the open tabs, the info, rename, reload, and a cross-site page refused", async () => {
  const tab = s.open("order-flow.schema");
  s.change(tab.id, (schema) => ({ ...schema, description: "unsaved" }));
  const t = await get("api/tree");
  assert.equal(t.name, "schemes");
  assert.deepEqual(t.open, [{ tab: tab.id, path: "order-flow.schema", dirty: true, stale: false }]);
  assert.ok(t.tree.some((e) => e.name === "website.schema" && e.kind === "software"));
  const i = await get(`api/fs/info?path=${encodeURIComponent("order-flow.schema")}`);
  assert.ok(i.linkers.includes("website.schema"));
  // "Back to the original": the tab drops its unsaved changes
  assert.equal((await post("api/reload", { tab: tab.id })).ok, true);
  assert.equal(tab.dirty, false);
  assert.notEqual(tab.doc.schema.description, "unsaved");
  const r = await post("api/fs", { op: "rename", path: "order-flow.schema", name: "orders" });
  assert.deepEqual(r, { status: 200, ok: true, from: "order-flow.schema", to: "orders.schema" });
  assert.equal((await post("api/fs", { op: "mkdir", dir: "", name: "drafts" })).path, "drafts");
  assert.equal((await post("api/fs", { op: "chmod", path: "x" })).status, 400);
  const cross = await fetch(`${web.url}api/fs`, { method: "POST", headers: { "content-type": "application/json", origin: "http://evil.test" }, body: JSON.stringify({ op: "delete", path: "orders.schema" }) });
  assert.equal(cross.status, 403);
  assert.ok(existsSync(join(root, "orders.schema")));
});
