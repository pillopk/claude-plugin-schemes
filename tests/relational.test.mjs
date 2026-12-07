import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { newFile, normalizeFile, serializeFile, TYPES } from "../web/schema.js";
import {
  addEntity, addLink, addProperty, applyOps, deleteItem, OPS_HELP, findEntity, findGroup, groupRect, endName, pruneLinks, setLink, describe, editEntry, empty, entryOf, estimateRows, importLegend, moveProperty, nextLabel, normalize, removeEntry, dataType, typeInfo, kindType,
} from "../web/types/relational/model.js";
import { MemoryStore, Session } from "../server/session.mjs";
import { tools } from "../server/tools.mjs";

const dir = mkdtempSync(join(tmpdir(), "schemes-rel-"));
after(() => rmSync(dir, { recursive: true, force: true }));

test("the relational type is registered and its file round-trips", () => {
  assert.ok(TYPES.relational);
  const f = newFile("relational", "db");
  assert.equal(f.type, "relational");
  assert.deepEqual(f.schema, empty());
  const s = f.schema;
  const e = addEntity(s, { x: 2, y: 3, title: "Customer", color: "#c00000" });
  addProperty(s, e.id, { name: "id", icon: "key" });
  const back = normalizeFile(serializeFile(f));
  assert.equal(back.schema.entities[0].title, "Customer");
  assert.equal(back.schema.entities[0].properties[0].color, "#c00000", "a property takes the entity's color by default");
  assert.equal(back.schema.props[0].label, "property-1");
});

test("entities: title required, width at least 4, ids, estimated height", () => {
  const s = empty();
  assert.throws(() => addEntity(s, { x: 0, y: 0, title: "  " }), /titolo/);
  assert.throws(() => addEntity(s, { x: 0, y: 0, title: "A", w: 3 }), /almeno 4/);
  const a = addEntity(s, { x: 0, y: 0, title: "A" });
  const b = addEntity(s, { x: 10, y: 0, title: "B" });
  assert.deepEqual([a.id, b.id], ["entity-1", "entity-2"]);
  assert.equal(a.w, 8);
  const h0 = a.h;
  for (let i = 0; i < 6; i++) addProperty(s, a.id, { name: `field ${i}` });
  assert.ok(estimateRows(a) > h0, "more properties, taller");
  assert.ok(estimateRows({ ...a, note: "a\nb\nc\nd" }) > estimateRows(a), "a note makes it taller");
});

test("legend: one entry per color + icon, property-N labels", () => {
  const s = empty();
  const e = addEntity(s, { x: 0, y: 0, title: "A", color: "#4472c4" });
  addProperty(s, e.id, { name: "id", icon: "key" });
  addProperty(s, e.id, { name: "name" });
  addProperty(s, e.id, { name: "code", icon: "key" });
  addProperty(s, e.id, { name: "fk", color: "#ff0000", icon: "link-45deg", label: "foreign key" });
  assert.deepEqual(s.props.map((p) => [p.color, p.icon, p.label]), [
    ["#4472c4", "key", "property-1"],
    ["#4472c4", null, "property-2"],
    ["#ff0000", "link-45deg", "foreign key"],
  ]);
  assert.equal(nextLabel(s), "property-3");
  const r = removeEntry(s, "#4472c4", "key");
  assert.equal(r.removed, 2);
  assert.deepEqual(e.properties.map((p) => p.name), ["name", "fk"]);
  assert.equal(entryOf(s, "#4472c4", "key"), undefined);
});

test("editEntry: every property of the kind follows; no clash with another kind", () => {
  const s = empty();
  const a = addEntity(s, { x: 0, y: 0, title: "A", color: "#4472c4" });
  const b = addEntity(s, { x: 10, y: 0, title: "B", color: "#70ad47" });
  addProperty(s, a.id, { name: "id", icon: "key" });
  addProperty(s, b.id, { name: "id", color: "#4472c4", icon: "key" });
  addProperty(s, b.id, { name: "name", color: "#4472c4" });
  assert.equal(editEntry(s, "#4472c4", "key", { color: "#c00000", icon: "star", label: "pk" }), 2);
  assert.deepEqual([...a.properties, ...b.properties].map((p) => `${p.color}/${p.icon}`), ["#c00000/star", "#c00000/star", "#4472c4/null"]);
  assert.deepEqual(s.props.map((p) => `${p.color}/${p.icon}/${p.label}`), ["#c00000/star/pk", "#4472c4/null/property-2"]);
  assert.throws(() => editEntry(s, "#c00000", "star", { color: "#4472c4", icon: null }), /già/);
  const { schema } = applyOps(s, [{ op: "kind", color: "#4472c4", new_icon: "key", label: "plain" }], { iconExists: () => true });
  assert.equal(schema.entities[1].properties[1].icon, "key");
  assert.equal(entryOf(schema, "#4472c4", "key").label, "plain");
});

test("normalize adds missing legend entries and refuses bad data", () => {
  const s = normalize({ entities: [{ x: 0, y: 0, title: "T", properties: [{ name: "a", color: "#00ff00", icon: "star" }] }] });
  assert.equal(s.props.length, 1);
  assert.equal(s.props[0].label, "property-1");
  assert.equal(s.entities[0].id, "entity-1");
  assert.equal(s.entities[0].properties[0].id, "prop-1");
  assert.throws(() => normalize({ entities: [{ x: 0, y: 0, title: "T", color: "red" }] }), /colore/);
  assert.throws(() => normalize({ entities: [{ x: "a", y: 0 }] }), /intero/);
  assert.throws(() => normalize({ props: [{ color: "#fff", icon: "Bad Icon" }] }), /icona/);
  // an empty title becomes the id
  assert.equal(normalize({ entities: [{ x: 0, y: 0, title: "" }] }).entities[0].title, "entity-1");
});

test("moveProperty: inside an entity and between entities", () => {
  const s = empty();
  const a = addEntity(s, { x: 0, y: 0, title: "A" });
  const b = addEntity(s, { x: 10, y: 0, title: "B" });
  const [p1, p2, p3] = ["one", "two", "three"].map((name) => addProperty(s, a.id, { name }));
  moveProperty(s, p3.id, a.id, 0);
  assert.deepEqual(a.properties.map((p) => p.name), ["three", "one", "two"]);
  moveProperty(s, p1.id, b.id);
  assert.deepEqual(a.properties.map((p) => p.name), ["three", "two"]);
  assert.deepEqual(b.properties.map((p) => p.name), ["one"]);
  moveProperty(s, p2.id, b.id, 0);
  assert.deepEqual(b.properties.map((p) => p.name), ["two", "one"]);
});

test("applyOps: all or nothing, every op", () => {
  const known = (n) => ["key", "star"].includes(n);
  let { schema, results } = applyOps(empty(), [
    { op: "entity", x: 0, y: 0, title: "Order" },
    { op: "entity", x: 12, y: 0, title: "Line", w: 6, color: "#70ad47" },
    { op: "property", entity: "entity-1", name: "id", icon: "key", label: "primary key" },
    { op: "property", entity: "entity-1", name: "date" },
    { op: "property", entity: "entity-2", name: "qty", index: 0 },
    { op: "set", id: "entity-1", note: "One per customer" },
    { op: "move_property", id: "prop-2", entity: "entity-2", index: 0 },
    { op: "label", color: "#4472c4", label: "plain field" },
    { op: "description", text: "Orders" },
  ], { iconExists: known });
  assert.equal(results.length, 9);
  assert.deepEqual(schema.entities[1].properties.map((p) => p.name), ["date", "qty"]);
  assert.equal(schema.entities[0].note, "One per customer");
  assert.equal(entryOf(schema, "#4472c4", "key").label, "primary key");
  assert.equal(entryOf(schema, "#4472c4", null).label, "plain field");
  assert.throws(() => applyOps(schema, [{ op: "property", entity: "entity-1", name: "x", icon: "nope" }], { iconExists: known }), /inesistente/);
  assert.throws(() => applyOps(schema, [{ op: "move", id: "entity-1", dx: 1 }, { op: "delete", id: "missing" }]), /op 2/);
  ({ schema } = applyOps(schema, [{ op: "set", id: "entity-1", note: null, title: "Orders", w: 10 }, { op: "move", id: "entity-2", dx: 2, dy: 1 }, { op: "delete", id: "prop-1" }]));
  assert.equal(schema.entities[0].note, undefined);
  assert.equal(schema.entities[0].title, "Orders");
  assert.equal(schema.entities[0].w, 10);
  assert.deepEqual([schema.entities[1].x, schema.entities[1].y], [14, 1]);
  assert.equal(schema.entities[0].properties.length, 0);
  ({ schema } = applyOps(schema, [{ op: "remove", color: "#4472c4" }, { op: "set", id: "prop-3", icon: "star" }], { iconExists: known }));
  assert.deepEqual(schema.entities[1].properties.map((p) => p.icon), ["star"]);
  ({ schema } = applyOps(schema, [{ op: "clear" }]));
  assert.equal(schema.entities.length, 0);
  assert.equal(schema.description, "Orders");
});

test("links: between titles and properties, defaults, cleanup", () => {
  const s = empty();
  const a = addEntity(s, { x: 0, y: 0, title: "Customer" });
  const b = addEntity(s, { x: 10, y: 0, title: "Order" });
  const pa = addProperty(s, a.id, { name: "id" });
  const pb = addProperty(s, b.id, { name: "customer" });
  const l1 = addLink(s, { from: { id: pa.id, side: "r" }, to: { id: pb.id, side: "l" } });
  assert.deepEqual([l1.id, l1.label, l1.start, l1.end, l1.color], ["link-1", "", false, true, "#c8cfd4"]);
  const l2 = addLink(s, { from: { id: a.id, side: "l" }, to: { id: b.id, side: "r" }, start: true, color: "#ff0000", label: " owns " });
  assert.equal(l2.label, "owns");
  assert.equal(endName(s, pb.id), "Order › customer");
  assert.throws(() => addLink(s, { from: { id: a.id }, to: { id: a.id } }), /diversi/);
  assert.throws(() => addLink(s, { from: { id: a.id }, to: { id: "nope" } }), /inesistente/);
  assert.throws(() => addLink(s, { from: { id: a.id, side: "x" }, to: { id: b.id } }), /side/);
  setLink(s, l1.id, { to: { id: b.id, side: "r" }, end: false });
  assert.deepEqual([l1.to, l1.end], [{ id: b.id, side: "r" }, false]);
  // many links on the same end
  addLink(s, { from: { id: pa.id, side: "r" }, to: { id: b.id, side: "l" } });
  assert.equal(s.links.filter((l) => l.from.id === pa.id).length, 2);
  // deleting a property or an entity takes its links away
  deleteItem(s, pa.id);
  assert.deepEqual(s.links.map((l) => l.id), [l2.id]);
  deleteItem(s, b.id);
  assert.deepEqual(s.links, []);
  assert.equal(pruneLinks(s), 0);
  // a file with a link to nothing loses that link
  const n = normalize({ entities: [{ id: "entity-1", x: 0, y: 0, title: "A" }], links: [{ from: { id: "entity-1" }, to: { id: "gone" } }] });
  assert.deepEqual(n.links, []);
});

test("links through MCP ops and in the description", () => {
  let { schema } = applyOps(empty(), [
    { op: "entity", x: 0, y: 0, title: "Customer" },
    { op: "entity", x: 12, y: 0, title: "Order" },
    { op: "property", entity: "entity-2", name: "customer" },
    { op: "link", from: "prop-1", to: "entity-1", from_side: "l", to_side: "r", label: "belongs to" },
  ]);
  assert.equal(schema.links.length, 1);
  assert.match(describe(schema), /link-1 "belongs to": "Order › customer" \[prop-1, lato sinistro\] → "Customer" \[entity-1, lato destro\], freccia alla fine/);
  ({ schema } = applyOps(schema, [{ op: "set", id: "link-1", start: true, color: "#00ff00", to_side: "l" }]));
  assert.deepEqual([schema.links[0].start, schema.links[0].color, schema.links[0].to.side], [true, "#00ff00", "l"]);
  assert.throws(() => applyOps(schema, [{ op: "set", id: "link-1", to: "prop-1" }]), /diversi/);
  ({ schema } = applyOps(schema, [{ op: "delete", id: "link-1" }]));
  assert.equal(schema.links.length, 0);
});

test("describe and importLegend", () => {
  const { schema } = applyOps(empty(), [
    { op: "entity", x: 5, y: 2, title: "B" },
    { op: "entity", x: 0, y: 0, title: "A" },
    { op: "property", entity: "entity-1", name: "id", icon: "key", label: "pk" },
    { op: "set", id: "entity-1", note: "note text" },
  ]);
  const t = describe(schema);
  assert.match(t, /#4472c4 icona key "pk" — 1 proprietà/);
  assert.ok(t.indexOf('"A"') < t.indexOf('"B"'), "sorted by position");
  assert.match(t, /1\. prop-1 "id" \[#4472c4 key: "pk"\]/);
  assert.match(t, /nota: "note text"/);
  const other = empty();
  other.props.push({ color: "#4472c4", icon: "key", label: "property-9" }, { color: "#ff0000", icon: null, label: "money" });
  const mine = empty();
  mine.props.push({ color: "#4472c4", icon: "key", label: "property-1" });
  assert.deepEqual(importLegend(mine, schema), { colors: 0, icons: 0, described: 1 });
  assert.equal(mine.props[0].label, "pk");
  assert.deepEqual(importLegend(mine, other), { colors: 1, icons: 0, described: 0 });
});

test("tools: a relational scheme opened, edited, read, saved and reopened", () => {
  const s = new Session({ memory: new MemoryStore(join(dir, "data")), chat: "rel", titleOf: () => undefined, restore: false, poll: 50 });
  const defs = tools(s, { url: "http://127.0.0.1:1/" });
  const run = (name, args = {}) => defs.find((d) => d.name === name).run(args);
  run("schemes_project", { folder: join(dir, "p"), create: true });
  assert.match(run("schemes_open", { new: true, type: "relational", name: "shop" }), /Nuovo schema shop/);
  assert.match(run("schemes_edit", { ops: [{ op: "entity", x: 0, y: 0, title: "Customer" }, { op: "property", entity: "entity-1", name: "email", icon: "envelope" }] }), /creata prop-1/);
  assert.throws(() => run("schemes_edit", { ops: [{ op: "property", entity: "entity-1", name: "x", icon: "not-an-icon" }] }), /inesistente/);
  const text = run("schemes_read");
  assert.match(text, /tipo Relational \(relational\)/);
  assert.match(text, /"Customer"/);
  assert.match(run("schemes_save"), /shop\.schema/);
  const saved = JSON.parse(readFileSync(join(dir, "p", "shop.schema"), "utf8"));
  assert.equal(saved.type, "relational");
  run("schemes_close", { tab: "shop" });
  assert.match(run("schemes_open", { file: "shop" }), /Aperto shop/);
  assert.match(run("schemes_read"), /email/);
  assert.ok(defs.find((d) => d.name === "schemes_open").inputSchema.properties.type.enum.includes("relational"));
  assert.match(defs.find((d) => d.name === "schemes_edit").description, /op:"move_property"/);
  s.close();
});

test("ids: entities, properties and links share one space; missing or duplicate ids never re-wire links", () => {
  // an element without id must not take an id written further on (the link must keep its ends)
  const s = normalize({
    entities: [
      { x: 0, y: 0, title: "A", properties: [{ name: "noid" }, { id: "prop-1", name: "pk" }] },
      { x: 10, y: 0, title: "B" },
      { id: "entity-1", x: 20, y: 0, title: "C" },
    ],
    links: [{ from: { id: "prop-1" }, to: { id: "entity-1" } }],
  });
  assert.deepEqual(s.links.map((l) => `${endName(s, l.from.id)} -> ${endName(s, l.to.id)}`), ["A › pk -> C"]);
  // the same id on an entity, a property and a link: only the first keeps it
  const d = normalize({
    entities: [{ id: "a", x: 0, y: 0, title: "A" }, { x: 9, y: 0, title: "B", properties: [{ id: "a", name: "fk" }] }],
    links: [{ id: "a", from: { id: "a" }, to: { id: "prop-9" } }],
  });
  assert.equal(d.entities[0].id, "a");
  assert.notEqual(d.entities[1].properties[0].id, "a");
  assert.equal(d.links.length, 0, "a link to a missing id goes, it does not land on a new id");
  // MCP: an entity can't take the id of a link
  const { schema } = applyOps(empty(), [
    { op: "entity", x: 0, y: 0, title: "A" },
    { op: "entity", x: 10, y: 0, title: "B" },
    { op: "link", from: "entity-1", to: "entity-2" },
  ]);
  assert.throws(() => applyOps(schema, [{ op: "entity", id: "link-1", x: 20, y: 0, title: "C" }]), /già usato/);
});

test("heights: a change that doesn't touch the contents keeps the measured height", () => {
  const { schema } = applyOps(empty(), [{ op: "entity", x: 0, y: 0, title: "A" }, { op: "property", entity: "entity-1", name: "id" }]);
  schema.entities[0].h = 9; // as measured by the editor
  const moved = applyOps(schema, [{ op: "set", id: "entity-1", color: "#ff0000", x: 3 }]).schema;
  assert.equal(moved.entities[0].h, 9);
  const retitled = applyOps(schema, [{ op: "set", id: "entity-1", title: "A much longer title" }]).schema;
  assert.equal(retitled.entities[0].h, estimateRows(retitled.entities[0]));
});

test("the test scheme examples/master-data.schema stays valid: customers, suppliers, products", () => {
  const f = normalizeFile(readFileSync(new URL("../examples/master-data.schema", import.meta.url), "utf8"));
  assert.equal(f.type, "relational");
  const titles = f.schema.entities.map((e) => e.title);
  for (const t of ["Party", "Customer", "Supplier", "Product", "Address", "Price list", "VAT rate"]) assert.ok(titles.includes(t), t);
  assert.equal(f.schema.entities.length, 19);
  assert.equal(f.schema.links.length, 24);
  assert.ok(f.schema.props.some((p) => p.label === "Foreign key"));
  // every property has its data type
  const props = f.schema.entities.flatMap((e) => e.properties);
  assert.ok(props.every((p) => p.type), props.filter((p) => !p.type).map((p) => p.name).join(", "));
  assert.match(f.schema.entities.find((e) => e.title === "Customer").properties.find((p) => p.name === "credit limit").type, /^decimal\(/);
});

test("data types of the properties: between C# and T-SQL, optional, with their size and ?", () => {
  const cases = {
    int: "int", "nvarchar(100) null": "string(100)?", "decimal?": "decimal(18,2)?", "Decimal(10, 3)": "decimal(10,3)", Guid: "guid",
    string: "string", "string(max)?": "string?", char: "char(1)", "bit not null": "bool", money: "decimal(19,4)", "DateTime?": "datetime?", "byte[]": "binary",
  };
  for (const [v, want] of Object.entries(cases)) assert.equal(dataType(v), want, v);
  for (const bad of ["int(4)", "string(0)", "decimal(40,2)", "foo", "char(max)"]) assert.throws(() => dataType(bad), undefined, bad);
  assert.deepEqual(typeInfo("string(100)?"), { name: "string", args: "100", nullable: true, cs: "string?", sql: "nvarchar(100) NULL" });
  assert.deepEqual(typeInfo("long"), { name: "long", args: null, nullable: false, cs: "long", sql: "bigint NOT NULL" });
  // on a property: given, changed, taken away; written in the description
  const s = applyOps(empty(), [
    { op: "entity", x: 0, y: 0, title: "Order", id: "o" },
    { op: "property", entity: "o", name: "id", type: "bigint", id: "p1" },
    { op: "property", entity: "o", name: "note", id: "p2" },
  ]).schema;
  assert.equal(s.entities[0].properties[0].type, "long");
  assert.equal(s.entities[0].properties[1].type, undefined);
  const t = applyOps(s, [{ op: "set", id: "p2", type: "nvarchar(max) null" }, { op: "set", id: "p1", type: null }]).schema;
  assert.deepEqual(t.entities[0].properties.map((p) => p.type), [undefined, "string?"]);
  assert.match(describe(t), /"note" tipo string\? \(C# string\?, T-SQL nvarchar\(max\) NULL\)/);
  assert.throws(() => applyOps(s, [{ op: "set", id: "p1", type: "varchar(5000)" }]), /lunghezza non valida/);
  assert.equal(normalize({ entities: [{ id: "e", x: 0, y: 0, title: "E", properties: [{ name: "a", type: "INT" }] }] }).entities[0].properties[0].type, "int");
});

test("the data type of a kind in the legend: to all its properties, and to the new ones", () => {
  const s = applyOps(empty(), [
    { op: "entity", x: 0, y: 0, title: "Order", id: "o" },
    { op: "property", entity: "o", name: "id", color: "#ffc000", icon: "key", type: "int", id: "p1" },
    { op: "property", entity: "o", name: "code", color: "#ffc000", icon: "key", type: "string(10)", id: "p2" },
  ]).schema;
  assert.deepEqual(kindType(s, "#ffc000", "key"), { type: null, mixed: true });
  const t = applyOps(s, [{ op: "kind", color: "#ffc000", icon: "key", type: "guid" }, { op: "property", entity: "o", name: "other", color: "#ffc000", icon: "key", id: "p3" }]).schema;
  assert.deepEqual(t.entities[0].properties.map((p) => p.type), ["guid", "guid", "guid"]);
  assert.deepEqual(kindType(t, "#ffc000", "key"), { type: "guid", mixed: false });
  assert.match(describe(t), /"property-1" tipo guid — 3 proprietà/);
  // an own type wins; null takes it away from the kind and its properties
  const u = applyOps(t, [{ op: "property", entity: "o", name: "x", color: "#ffc000", icon: "key", type: "long", id: "p4" }, { op: "kind", color: "#ffc000", icon: "key", type: null }]).schema;
  assert.deepEqual(u.entities[0].properties.map((p) => p.type), [undefined, undefined, undefined, undefined]);
  assert.equal(u.props[0].type, undefined);
  // datetimeoffset is no longer a type of its own: read as datetime
  assert.equal(dataType("DateTimeOffset?"), "datetime?");
});

test("the Stencil tab: valid data types, one kind (color + icon) per field, icons that exist", async () => {
  const { STENCIL, dataType } = await import("../web/types/relational/model.js");
  const { readFileSync: read } = await import("node:fs");
  const svg = read(new URL("../web/vendor/bootstrap-icons.svg", import.meta.url), "utf8");
  const items = STENCIL.flatMap((g) => g.items);
  assert.ok(items.length >= 10);
  for (const f of items) {
    assert.equal(dataType(f.type), f.type, f.label);
    assert.ok(svg.includes(`id="${f.icon}"`), f.icon);
    assert.ok(f.field && f.label);
  }
  assert.equal(new Set(items.map((f) => `${f.color}|${f.icon}`)).size, items.length);
});

test("groups: around entities, nested, follow the entities, cleaned, deleted, in the text", () => {
  let s = applyOps(empty(), [
    { op: "entity", id: "a", x: 0, y: 0, title: "A" },
    { op: "entity", id: "b", x: 10, y: 0, title: "B" },
    { op: "entity", id: "c", x: 0, y: 10, title: "C" },
    { op: "property", entity: "b", name: "Id", id: "pb" },
    { op: "link", from: "a", to: "pb" },
  ]).schema;
  s = applyOps(s, [
    { op: "group", members: ["a", "b"], name: "Top", padding: 2 },
    { op: "group", area: { x: -5, y: -5, w: 30, h: 30 }, name: "All", color: "#ff8800" },
  ]).schema;
  assert.deepEqual(s.groups.map((g) => [g.id, g.name, g.members]), [["group-1", "Top", ["a", "b"]], ["group-2", "All", ["group-1", "c"]]]);
  const r = groupRect(s, "group-1");
  assert.deepEqual([r.x, r.y, r.w], [-2, -2, 22]);
  // a group moves with what it holds; set changes it
  s = applyOps(s, [{ op: "move", id: "group-1", dx: 3, dy: 1 }, { op: "set", id: "group-1", name: "Upper", padding: 0 }]).schema;
  assert.deepEqual([findEntity(s, "a").x, findEntity(s, "b").y, findEntity(s, "c").x], [3, 1, 0]);
  assert.equal(findGroup(s, "group-1").name, "Upper");
  assert.match(describe(s), /GRUPPI[\s\S]*group-1 "Upper"[\s\S]*dentro group-2/);
  assert.throws(() => applyOps(s, [{ op: "set", id: "group-1", members: ["group-2"] }]), /contiene già/);
  // the file keeps them; a member that no longer exists goes
  const back = normalize(JSON.parse(JSON.stringify(s)));
  assert.deepEqual(back.groups, s.groups);
  assert.deepEqual(normalize({ ...s, groups: [{ id: "g", members: ["zz"] }] }).groups, []);
  // deleting a group: its members go into the group it was in
  const d = structuredClone(s);
  deleteItem(d, "group-1");
  assert.deepEqual(d.groups.map((g) => [g.id, g.members]), [["group-2", ["a", "b", "c"]]]);
  // deleting an entity takes it out of its group; an empty group goes
  s = applyOps(s, [{ op: "delete", id: "c" }, { op: "delete", id: "a" }]).schema;
  assert.deepEqual(s.groups.map((g) => [g.id, g.members]), [["group-1", ["b"]], ["group-2", ["group-1"]]]);
});

test("delete_area: the entities wholly inside go, with their links and the groups left empty", () => {
  let s = applyOps(empty(), [
    { op: "entity", id: "a", x: 0, y: 0, w: 4, title: "A" },
    { op: "entity", id: "b", x: 10, y: 0, w: 4, title: "B" },
    { op: "link", from: "a", to: "b" },
    { op: "group", members: ["a"], name: "G" },
  ]).schema;
  const h = findEntity(s, "a").h;
  s = applyOps(s, [{ op: "delete_area", area: { x: 0, y: 0, w: 4, h } }]).schema;
  assert.deepEqual(s.entities.map((e) => e.id), ["b"]);
  assert.deepEqual([s.links.length, s.groups.length], [0, 0]);
  // only partly inside: it stays
  s = applyOps(s, [{ op: "delete_area", area: { x: 10, y: 0, w: 3, h: 40 } }]).schema;
  assert.equal(s.entities.length, 1);
});

test("a group deleted with its contents: entities, nested groups and links go", () => {
  let s = applyOps(empty(), [
    { op: "entity", id: "a", x: 0, y: 0, title: "A" },
    { op: "entity", id: "b", x: 10, y: 0, title: "B" },
    { op: "entity", id: "c", x: 0, y: 10, title: "C" },
    { op: "property", entity: "c", name: "Id", id: "pc" },
    { op: "link", from: "a", to: "pc" },
    { op: "group", members: ["a"], name: "Inner" },
    { op: "group", members: ["group-1", "b"], name: "Outer" },
  ]).schema;
  s = applyOps(s, [{ op: "delete", id: "group-2", contents: true }]).schema;
  assert.deepEqual(s.entities.map((e) => e.id), ["c"]);
  assert.equal((s.links ?? []).length, 0);
  assert.equal((s.groups ?? []).length, 0);
  // without contents only the rectangle goes
  s = applyOps(s, [{ op: "group", members: ["c"], name: "G" }]).schema;
  s = applyOps(s, [{ op: "delete", id: s.groups[0].id }]).schema;
  assert.equal(s.groups.length, 0);
  assert.deepEqual(s.entities.map((e) => e.id), ["c"]);
});

test("the text size: fontSize of the scheme, the op, the estimates that follow it", () => {
  let s = normalize({});
  addEntity(s, { id: "e", x: 0, y: 0, title: "Customer" });
  for (const name of ["id", "name", "address", "a rather long description of the customer"]) addProperty(s, "e", { name, color: "#4472c4" });
  const h13 = estimateRows(s.entities[0]);
  ({ schema: s } = applyOps(s, [{ op: "font_size", size: 20 }]));
  assert.equal(s.fontSize, 20);
  assert.ok(s.entities[0].h > h13, "the entity grows with its texts");
  // a file without h: estimated at its size
  const read = normalize({ fontSize: 20, entities: [{ id: "e", x: 0, y: 0, title: "T", properties: [{ name: "p", color: "#4472c4" }] }] });
  assert.equal(read.entities[0].h, estimateRows(read.entities[0], 20 / 13));
  assert.match(describe(s), /Carattere a 20 px/);
  ({ schema: s } = applyOps(s, [{ op: "font_size", size: 13 }]));
  assert.equal(s.fontSize, undefined);
  assert.equal(s.entities[0].h, h13);
  assert.match(OPS_HELP, /font_size/);
});

test("links: solid or one of three dashes", () => {
  let s = normalize({ entities: [{ id: "a", x: 0, y: 0, title: "A" }, { id: "b", x: 10, y: 0, title: "B" }], links: [{ from: { id: "a", side: "r" }, to: { id: "b", side: "l" }, dash: "dashdot" }] });
  assert.equal(s.links[0].dash, "dashdot");
  ({ schema: s } = applyOps(s, [{ op: "set", id: s.links[0].id, dash: "solid" }]));
  assert.equal(s.links[0].dash, undefined);
  ({ schema: s } = applyOps(s, [{ op: "link", from: "b", to: "a", dash: "dashed" }]));
  assert.equal(s.links[1].dash, "dashed");
  assert.match(describe(s), /tratteggiata/);
});
