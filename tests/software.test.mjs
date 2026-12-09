import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { newFile, normalizeFile, serializeFile, TYPES } from "../web/schema.js";
import {
  addGroup, addLink, addNode, applyOps, copyArea, deleteItem, describe, editEntry, empty, entryOf, estimateRows, groupRect, importLegend, KIND_ICONS,
  KIND_SHAPES, KINDS, linkCurve, moveArea, normalize, removeEntry, setNode, SHAPES, shapePaths, topLevelIn, usesOf,
} from "../web/types/software/model.js";
import { MemoryStore, Session } from "../server/session.mjs";
import { tools } from "../server/tools.mjs";

const dir = mkdtempSync(join(tmpdir(), "schemes-software-"));
after(() => rmSync(dir, { recursive: true, force: true }));

const base = () => applyOps(empty(), [
  { op: "node", kind: "webapp", x: 0, y: 0, text: "Frontend" },
  { op: "node", kind: "api", x: 10, y: 0 },
  { op: "node", kind: "database", x: 10, y: 6, text: "Orders DB" },
  { op: "node", kind: "database", x: 18, y: 6, text: "Users DB" },
  { op: "link", from: "node-1", to: "node-2", label: "REST" },
  { op: "link", from: "node-2", to: "node-3", start: true },
]).schema;

test("the software type is registered and its file round-trips", () => {
  assert.ok(TYPES.software);
  const f = newFile("software", "shop");
  assert.deepEqual(f.schema, empty());
  f.schema = base();
  const back = normalizeFile(serializeFile(f)).schema;
  assert.equal(back.nodes.length, 4);
  assert.equal(back.links.length, 2);
  assert.deepEqual(back.legend.map((e) => e.label), ["application-1", "application-2", "service-1"]);
});

test("objects: kinds give icon, shape and color; the height follows the text", () => {
  for (const k of KINDS) assert.ok(SHAPES.includes(KIND_SHAPES[k]), k);
  const s = empty();
  const db = addNode(s, { kind: "database", x: 0, y: 0 });
  assert.equal(db.shape, "cylinder");
  assert.equal(db.icon, KIND_ICONS.database);
  assert.equal(db.text, "Database");
  assert.equal(db.size, 14);
  const g = addNode(s, { kind: "generic", x: 0, y: 4 });
  assert.equal(g.icon, null);
  const long = addNode(s, { kind: "api", x: 0, y: 8, w: 4, text: "A very long description of what this API does for the other services" });
  assert.ok(long.h > 2);
  assert.ok(estimateRows({ ...long, size: 24 }) > long.h);
  assert.throws(() => addNode(s, { kind: "nope", x: 0, y: 0 }), /kind deve/);
  assert.throws(() => addNode(s, { kind: "api", x: 0, y: 0, shape: "star" }), /shape deve/);
  assert.throws(() => addNode(s, { kind: "api", x: 0, y: 0, size: 4 }), /size deve/);
  assert.throws(() => addNode(s, { kind: "api", x: 0, y: 0, w: 2 }), /largo almeno/);
});

test("every shape has an outline for any box", () => {
  for (const sh of SHAPES) {
    const p = shapePaths(sh, 192, 64);
    assert.match(p.d, /^M[\d.]+,[\d.]+ /, sh);
    assert.doesNotMatch(JSON.stringify(p), /NaN|undefined/, sh);
  }
});

test("legend: one entry per look (color, size, icon, shape), service-N / application-N by default", () => {
  const s = base();
  assert.equal(s.legend.length, 3);
  const dbs = entryOf(s, s.nodes[2]);
  assert.equal(usesOf(s, dbs).length, 2);
  // the only object of its entry takes the entry with it
  setNode(s, "node-1", { color: "#ff0000" });
  assert.equal(entryOf(s, s.nodes[0]).label, "application-1");
  assert.equal(s.legend.length, 3);
  // an object leaving a shared entry: a new entry for its new look
  setNode(s, "node-4", { size: 20 });
  assert.equal(entryOf(s, s.nodes[3]).label, "service-2");
  assert.equal(usesOf(s, dbs).length, 1);
  // back to the shared look: it joins it again, the stale default entry goes
  setNode(s, "node-4", { size: 14 });
  assert.equal(entryOf(s, s.nodes[3]).label, "service-1");
  assert.equal(s.legend.length, 3);
  // each prefix counts on its own; the first files' object-N labels are default ones too
  const t = applyOps(empty(), [{ op: "node", kind: "queue", x: 0, y: 0 }, { op: "node", kind: "worker", x: 9, y: 0 }, { op: "node", kind: "cache", x: 0, y: 5 }]).schema;
  assert.deepEqual(t.legend.map((e) => e.label), ["service-1", "application-1", "service-2"]);
  const old = normalize({ nodes: [{ kind: "api", x: 0, y: 0 }], legend: [{ label: "object-1", color: "#4472c4", size: 14, icon: "plug", shape: "hexagon", kind: "api" }] });
  setNode(old, "node-1", { size: 18 });
  setNode(old, "node-1", { size: 14 });
  assert.deepEqual(old.legend.map((e) => e.label), ["object-1"]);
});

test("legend: editing an entry changes all its objects; deleting it deletes them", () => {
  const s = base();
  const n = editEntry(s, "service-1", { color: "#70ad47", shape: "rounded", label: "Databases" });
  assert.equal(n, 2);
  assert.deepEqual(s.nodes.slice(2).map((x) => `${x.color} ${x.shape}`), ["#70ad47 rounded", "#70ad47 rounded"]);
  assert.equal(entryOf(s, s.nodes[2]).label, "Databases");
  assert.throws(() => editEntry(s, "Databases", { color: "#4472c4", icon: "plug", shape: "hexagon" }), /già questo aspetto/);
  assert.equal(removeEntry(s, "Databases"), 2);
  assert.equal(s.nodes.length, 2);
  assert.equal(s.links.length, 1); // the link to Orders DB went
  // an entry stays when its objects are deleted one by one (and can be deleted without objects)
  deleteItem(s, "node-2");
  assert.ok(s.legend.find((e) => e.label === "application-2"));
  assert.equal(removeEntry(s, "application-2"), 0);
  // a new object with the look of an entry takes it
  const t = applyOps(base(), [{ op: "node", entry: "service-1", x: 30, y: 0, text: "Logs DB" }]).schema;
  assert.equal(usesOf(t, t.legend[2]).length, 3);
  assert.equal(t.nodes[4].kind, "database");
});

test("links: optional arrows at both ends, a description, between objects or groups", () => {
  const s = base();
  assert.equal(s.links[0].end, true);
  assert.equal(s.links[0].start, false);
  assert.equal(s.links[1].start, true);
  assert.throws(() => addLink(s, { from: "node-1", to: "node-1" }), /due elementi diversi/);
  assert.throws(() => addLink(s, { from: "node-1", to: "nope" }), /inesistente/);
  const g = addGroup(s, { members: ["node-3", "node-4"], name: "Data" });
  const l = addLink(s, { from: "node-1", to: g.id, label: "reads", end: false });
  assert.equal(l.end, false);
  assert.equal(l.badge, undefined);
  // the description in a badge: kept in the file only when on
  const t = applyOps(s, [{ op: "set", id: l.id, badge: true }]).schema;
  assert.equal(t.links.find((x) => x.id === l.id).badge, true);
  assert.match(describe(t), /"reads" \(in un badge\)/);
  assert.equal(applyOps(t, [{ op: "set", id: l.id, badge: false }]).schema.links.find((x) => x.id === l.id).badge, undefined);
  // the curve leaves the side facing the other box, its middle is between them
  const c = linkCurve([0, 0, 6, 2], [10, 0, 16, 2], 1);
  assert.deepEqual([c.A, c.B], [[6, 1], [10, 1]]);
  assert.ok(c.mid[0] > 6 && c.mid[0] < 10);
  const v = linkCurve([0, 0, 6, 2], [0, 8, 6, 10], 1);
  assert.deepEqual([v.A, v.B], [[3, 2], [3, 8]]);
  // deleting the group takes its links with it
  deleteItem(s, g.id);
  assert.ok(!s.links.some((x) => x.id === l.id));
});

test("groups: a rectangle around the members that follows them, nested groups", () => {
  const s = base();
  const data = addGroup(s, { members: topLevelIn(s, { x: 9, y: 5, w: 16, h: 6 }), name: "Data" });
  assert.deepEqual(data.members, ["node-3", "node-4"]);
  assert.deepEqual(groupRect(s, data.id), { x: 9, y: 5, w: 16, h: 4 });
  const back = addGroup(s, { members: topLevelIn(s, { x: 8, y: -2, w: 20, h: 14 }), name: "Backend", padding: 2 });
  assert.deepEqual(back.members, [data.id, "node-2"]);
  // a member moved: both rectangles follow
  setNode(s, "node-4", { x: 20 });
  assert.equal(groupRect(s, data.id).w, 18);
  assert.equal(groupRect(s, back.id).x + groupRect(s, back.id).w, 20 + 6 + 1 + 2);
  // the last member deleted: the group goes, and the parent loses it
  deleteItem(s, "node-3");
  deleteItem(s, "node-4");
  assert.equal(s.groups.length, 1);
  assert.deepEqual(s.groups[0].members, ["node-2"]);
  // a group inside a group can't hold its parent
  const t = base();
  const a = addGroup(t, { members: ["node-1"] });
  const b = addGroup(t, { members: [a.id] });
  assert.throws(() => applyOps(t, [{ op: "set", id: a.id, members: [b.id] }]), /contiene già/);
  // deleting a group: its members go to its parent
  deleteItem(t, a.id);
  assert.deepEqual(t.groups.map((g) => g.members), [["node-1"]]);
});

test("move and copy an area: groups and links inside come along", () => {
  const s = base();
  addGroup(s, { members: ["node-3", "node-4"], name: "Data" });
  const area = { x: 8, y: -1, w: 20, h: 10 };
  const made = copyArea(s, area, 0, 20);
  assert.deepEqual(made, ["node-5", "node-6", "node-7", "group-2", "link-3"]);
  assert.deepEqual(s.groups[1].members, ["node-6", "node-7"]);
  assert.deepEqual([s.links[2].from, s.links[2].to], ["node-5", "node-6"]);
  assert.equal(moveArea(s, { x: 8, y: 19, w: 20, h: 10 }, 5, 0), 3);
  assert.equal(groupRect(s, "group-2").x, 14);
});

test("normalize: bad references dropped, entries kept, ids kept", () => {
  const s = normalize({
    nodes: [{ id: "db", kind: "database", x: 0, y: 0 }, { id: "db", kind: "api", x: 9, y: 0 }, { id: "api", kind: "api", x: 18, y: 0 }],
    links: [{ from: "db", to: "ghost" }, { id: "l1", from: "db", to: "api" }],
    groups: [{ id: "g", members: ["ghost"] }, { id: "h", members: ["db", "db"] }],
    legend: [{ label: "Unused", color: "#123456", size: 14, icon: null, shape: "rect" }, { label: "bad", color: "nope" }],
  });
  // a duplicate id gets a new one (never one a link or a group names)
  assert.deepEqual(s.nodes.map((n) => n.id), ["db", "node-1", "api"]);
  assert.deepEqual(s.links.map((l) => l.id), ["l1"]);
  assert.deepEqual(s.groups.map((g) => `${g.id}:${g.members}`), ["h:db"]);
  assert.deepEqual(s.legend.map((e) => e.label), ["Unused", "service-1", "application-1"]);
});

test("import the legend of another software scheme", () => {
  const s = base();
  const other = applyOps(empty(), [{ op: "node", kind: "queue", x: 0, y: 0 }, { op: "entry", entry: "service-1", label: "Queues" }]).schema;
  const r = importLegend(s, other);
  assert.equal(r.icons, 1);
  assert.equal(s.legend.at(-1).label, "Queues");
});

test("describe and the MCP ops", () => {
  const { schema, results } = applyOps(base(), [
    { op: "group", area: { x: 9, y: 5, w: 16, h: 6 }, name: "Data" },
    { op: "move", id: "group-1", dx: 2, dy: 0 },
    { op: "set", id: "link-1", label: "HTTPS", start: true },
    { op: "entry", entry: "service-1", label: "Databases" },
    { op: "description", text: "A shop." },
  ]);
  assert.match(results[0], /creato group-1 "Data" con node-3, node-4/);
  assert.equal(schema.nodes[2].x, 12);
  const d = describe(schema);
  assert.match(d, /"Databases" — #ed7d31, 14px, icona database, forma cylinder/);
  assert.match(d, /link-1: node-1 “Frontend” <—> node-2 “API” — "HTTPS"/);
  assert.match(d, /group-1 "Data"/);
  assert.match(d, /A shop\./);
  assert.throws(() => applyOps(base(), [{ op: "node", kind: "api", x: 0, y: 0, icon: "nope-icon" }], { iconExists: () => false }), /icona inesistente/);
});

test("tools: a software scheme opened, edited, read and saved", () => {
  const s = new Session({ memory: new MemoryStore(join(dir, "data")), chat: "software", titleOf: () => undefined, restore: false, poll: 50 });
  const defs = tools(s, { url: "http://127.0.0.1:1/" });
  const run = (name, args = {}) => defs.find((d) => d.name === name).run(args);
  run("schemes_project", { folder: join(dir, "p"), create: true });
  assert.match(run("schemes_open", { new: true, type: "software", name: "shop" }), /Nuovo schema shop/);
  run("schemes_edit", { ops: [{ op: "node", kind: "api", x: 0, y: 0 }, { op: "node", kind: "database", x: 10, y: 0 }, { op: "link", from: "node-1", to: "node-2", label: "SQL" }] });
  assert.match(run("schemes_read"), /tipo Architecture \(software\)/);
  assert.match(run("schemes_save"), /shop\.schema/);
  assert.equal(JSON.parse(readFileSync(join(dir, "p", "shop.schema"), "utf8")).schema.links[0].label, "SQL");
  assert.match(defs.find((d) => d.name === "schemes_edit").description, /op:"group"/);
  s.close();
});

test("the test scheme examples/website.schema stays valid: a website on two cloud regions, groups inside groups", () => {
  const f = normalizeFile(readFileSync(new URL("../examples/website.schema", import.meta.url), "utf8"));
  assert.equal(f.type, "software");
  const s = f.schema;
  const byText = Object.fromEntries(s.nodes.map((n) => [n.text, n]));
  for (const t of ["Browser", "Mobile app", "CDN", "Traffic manager", "Identity provider", "Web server", "API gateway", "API", "Business layer", "Database", "Storage", "Cache", "Queue", "Notifications", "Read replica"]) assert.ok(byText[t], t);
  const group = (name) => s.groups.filter((g) => g.name === name);
  const eu = group("Region EU (primary)")[0];
  const us = group("Region US (standby)")[0];
  // each region holds its subnet, its cluster and its data: groups inside groups
  for (const region of [eu, us]) {
    const inner = region.members.map((id) => s.groups.find((g) => g.id === id)?.name).filter(Boolean);
    assert.deepEqual(inner, ["Public subnet", "Kubernetes cluster", "Data"], region.name);
  }
  // only the business layer reaches the EU data
  const name = (id) => s.nodes.find((n) => n.id === id)?.text ?? s.groups.find((g) => g.id === id)?.name;
  const data = new Set(group("Data")[0].members);
  for (const l of s.links.filter((x) => data.has(x.to))) assert.equal(name(l.from), "Business layer", `${name(l.from)} > ${name(l.to)}`);
  // failover and replication dashed, and a link from a group
  const pairs = Object.fromEntries(s.links.map((l) => [`${name(l.from)} > ${name(l.to)}`, l]));
  assert.deepEqual(s.links.filter((l) => name(l.from) === "Traffic manager").map((l) => l.label).sort(), ["failover", "primary"], "to the two regions' balancers");
  assert.equal(s.links.find((l) => l.label === "failover").dash, "dashed");
  assert.equal(pairs["Database > Read replica"].dash, "dashed");
  assert.ok(pairs["Clients > Traffic manager"], "a link from a group");
  // the links to the other examples resolve
  const docs = s.nodes.flatMap((n) => n.docs ?? []).map((d) => d.file).sort();
  assert.deepEqual(docs, ["application.schema", "master-data.schema", "order-flow.schema"]);
  for (const d of docs) assert.ok(existsSync(new URL(`../examples/${d}`, import.meta.url)), d);
});

test("links to other documents: on objects, links and groups, cleaned, set and cleared by op, described, copied", () => {
  let s = applyOps(empty(), [
    { op: "node", id: "a", kind: "api", x: 0, y: 0, docs: [{ file: "specs/api.schema" }, "pages.schema", { label: "", file: "  " }] },
    { op: "node", id: "b", kind: "database", x: 10, y: 0 },
    { op: "link", id: "l", from: "a", to: "b", docs: [{ label: "Tables", file: "master-data.schema" }] },
    { op: "group", id: "g", members: ["a", "b"], docs: [{ file: "website.schema" }] },
  ]).schema;
  const a = s.nodes.find((n) => n.id === "a");
  // the label defaults to the file's name; an empty file is dropped
  assert.deepEqual(a.docs, [{ label: "api", file: "specs/api.schema" }, { label: "pages", file: "pages.schema" }]);
  assert.equal("docs" in s.nodes.find((n) => n.id === "b"), false);
  assert.deepEqual(s.links[0].docs, [{ label: "Tables", file: "master-data.schema" }]);
  assert.deepEqual(s.groups[0].docs, [{ label: "website", file: "website.schema" }]);
  // they survive a round trip through a file
  const f = newFile("software", "t");
  f.schema = s;
  assert.deepEqual(normalizeFile(JSON.parse(serializeFile(f))).schema, s);
  const text = describe(s);
  assert.match(text, /documenti collegati.*"api" specs\/api\.schema/);
  assert.match(text, /"Tables" master-data\.schema/);
  // set replaces the list; [] and null take it away
  s = applyOps(s, [{ op: "set", id: "a", docs: [{ label: "Only", file: "x.schema" }] }, { op: "set", id: "l", docs: [] }, { op: "set", id: "g", docs: null }]).schema;
  assert.deepEqual(s.nodes.find((n) => n.id === "a").docs, [{ label: "Only", file: "x.schema" }]);
  assert.equal("docs" in s.links[0], false);
  assert.equal("docs" in s.groups[0], false);
  assert.throws(() => applyOps(s, [{ op: "set", id: "a", docs: "x.schema" }]), /docs/);
  // a copy keeps them
  copyArea(s, { x: 0, y: 0, w: 20, h: 4 }, 0, 10);
  assert.equal(s.nodes.filter((n) => n.docs?.[0]?.file === "x.schema").length, 2);
});

test("delete_area: the objects wholly inside go, with their links and the groups left empty", () => {
  let s = applyOps(empty(), [
    { op: "node", id: "a", x: 0, y: 0 },
    { op: "node", id: "b", x: 20, y: 0 },
    { op: "link", from: "a", to: "b" },
    { op: "group", members: ["a"] },
  ]).schema;
  const a = s.nodes.find((x) => x.id === "a");
  s = applyOps(s, [{ op: "delete_area", area: { x: a.x, y: a.y, w: a.w, h: a.h } }]).schema;
  assert.deepEqual([s.nodes.map((x) => x.id), s.links.length, s.groups.length], [["b"], 0, 0]);
});

test("a group deleted with its contents: objects, nested groups and their links go", () => {
  let s = base();
  addGroup(s, { members: ["node-3"], name: "Orders" });
  addGroup(s, { members: ["group-1", "node-4"], name: "Data" });
  addLink(s, { from: "node-1", to: "group-1" });
  s = applyOps(s, [{ op: "delete", id: "group-2", contents: true }]).schema;
  assert.deepEqual(s.nodes.map((n) => n.id), ["node-1", "node-2"]);
  assert.deepEqual(s.links.map((l) => `${l.from}->${l.to}`), ["node-1->node-2"]);
  assert.equal(s.groups.length, 0);
});

test("links: solid or one of three dashes", () => {
  let s = normalize({ nodes: [{ id: "a", x: 0, y: 0 }, { id: "b", x: 10, y: 0 }], links: [{ from: "a", to: "b", dash: "dashed" }] });
  assert.equal(s.links[0].dash, "dashed");
  ({ schema: s } = applyOps(s, [{ op: "set", id: s.links[0].id, dash: null }, { op: "link", from: "b", to: "a", dash: "dotted" }]));
  assert.equal(s.links[0].dash, undefined);
  assert.equal(s.links[1].dash, "dotted");
  assert.match(describe(s), /punteggiata/);
  assert.throws(() => applyOps(s, [{ op: "link", from: "a", to: "b", dash: "zigzag" }]), /tratto non valido/);
});
