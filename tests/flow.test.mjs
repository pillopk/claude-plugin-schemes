import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { newFile, normalizeFile, serializeFile, TYPES } from "../web/schema.js";
import {
  addBlock, applyOps, connect, connectors, deleteItem, describe, edgeFrom, empty, estimateRows, groupRect, normalize, OPS_HELP, recolor, setBlock, setOutputs,
} from "../web/types/flow/model.js";
import { MemoryStore, Session } from "../server/session.mjs";
import { tools } from "../server/tools.mjs";

const dir = mkdtempSync(join(tmpdir(), "schemes-flow-"));
after(() => rmSync(dir, { recursive: true, force: true }));

test("the flow type is registered and its file round-trips", () => {
  assert.ok(TYPES.flow);
  const f = newFile("flow", "login");
  assert.deepEqual(f.schema, empty());
  const s = f.schema;
  const a = addBlock(s, { kind: "start", x: 0, y: 0 });
  const b = addBlock(s, { kind: "decision", x: 0, y: 4, text: "Logged in?" });
  connect(s, { from: a.id, to: b.id });
  const back = normalizeFile(serializeFile(f)).schema;
  assert.equal(back.blocks[1].outputs.map((o) => o.label).join(","), "Yes,No");
  assert.equal(back.edges.length, 1);
  assert.deepEqual(back.colors.map((c) => c.color), ["#4472c4"]);
});

test("blocks: kinds, defaults, sizes", () => {
  const s = empty();
  assert.throws(() => addBlock(s, { kind: "spiral", x: 0, y: 0 }), /kind/);
  assert.throws(() => addBlock(s, { kind: "decision", x: 0, y: 0, w: 3 }), /almeno 4/);
  const p = addBlock(s, { x: 0, y: 0 });
  assert.deepEqual([p.id, p.kind, p.text, p.w, p.color, p.fill], ["block-1", "process", "Process", 6, "#4472c4", false]);
  const st = addBlock(s, { kind: "start", x: 9, y: 0 });
  assert.deepEqual([st.fill, st.color], [false, "#4472c4"], "every kind: blue, only the border");
  assert.equal(addBlock(s, { x: 9, y: 4, fill: true }).fill, true);
  s.blocks.splice(1, 2);
  assert.ok(estimateRows({ ...p, text: "a very long text ".repeat(10) }) > p.h);
  const d = addBlock(s, { kind: "decision", x: 0, y: 4, outputs: ["A", "B", "C"] });
  assert.ok(d.h >= 2);
  // connectors: an end has no outputs, a start no input, a decision's outputs on its lower sides
  assert.equal(connectors({ ...p, kind: "end" }).outs.length, 0);
  assert.equal(connectors({ ...p, kind: "start" }).in, null);
  const c = connectors(d);
  assert.equal(c.outs.length, 3);
  assert.deepEqual([c.outs[1].x, c.outs[1].y], [d.x + d.w / 2, d.y + d.h], "the middle one at the bottom corner");
  assert.ok(c.outs[0].x < c.outs[1].x && c.outs[1].x < c.outs[2].x);
});

test("arrows: one per output, many into an input, rules of the kinds", () => {
  const s = empty();
  const st = addBlock(s, { kind: "start", x: 0, y: 0 });
  const p = addBlock(s, { x: 0, y: 3 });
  const d = addBlock(s, { kind: "decision", x: 0, y: 6 });
  const en = addBlock(s, { kind: "end", x: 0, y: 12 });
  connect(s, { from: st.id, to: p.id });
  connect(s, { from: p.id, to: d.id });
  const yes = connect(s, { from: d.id, out: "yes", to: en.id });
  const no = connect(s, { from: d.id, to: p.id }); // the first free output: No
  assert.deepEqual([yes.out, no.out], [d.outputs[0].id, d.outputs[1].id]);
  assert.equal(s.edges.filter((e) => e.to === p.id).length, 2, "two arrows into the same input");
  // an output already joined moves
  connect(s, { from: d.id, out: 2, to: en.id });
  assert.equal(s.edges.length, 4);
  assert.equal(edgeFrom(s, d.id, d.outputs[1].id).to, en.id);
  assert.throws(() => connect(s, { from: en.id, to: p.id }), /end/);
  assert.throws(() => connect(s, { from: p.id, to: st.id }), /start/);
  assert.throws(() => connect(s, { from: p.id, to: p.id }), /diversi/);
  // fewer outputs: the arrow of the one gone goes too
  setOutputs(s, d.id, ["Yes"]);
  assert.equal(d.outputs[0].id, yes.out, "a label keeps the id of its place");
  assert.equal(s.edges.length, 3);
  assert.throws(() => setOutputs(s, d.id, []), /almeno/);
  // a new output put first: the others keep their ids (and their arrows)
  setOutputs(s, d.id, [{ label: "Locked" }, { id: yes.out, label: "Yes" }]);
  assert.deepEqual(d.outputs.map((o) => o.label), ["Locked", "Yes"]);
  assert.equal(d.outputs[1].id, yes.out);
  assert.notEqual(d.outputs[0].id, yes.out);
  assert.equal(edgeFrom(s, d.id, yes.out).to, en.id);
  setOutputs(s, d.id, [{ id: yes.out, label: "Yes" }]);
  // deleting a block takes its arrows
  deleteItem(s, p.id);
  assert.deepEqual(s.edges.map((e) => `${e.from}>${e.to}`), [`${d.id}>${en.id}`]);
  // bad arrows in a file are dropped
  const n = normalize({ blocks: [{ id: "a", kind: "end", x: 0, y: 0 }, { id: "b", x: 0, y: 3 }], edges: [{ from: "a", to: "b" }, { from: "b", to: "a" }, { from: "b", to: "zz" }] });
  assert.deepEqual(n.edges.map((e) => `${e.from}>${e.to}`), ["b>a"]);
});

test("loop, subprocess and note", () => {
  const s = empty();
  const lp = addBlock(s, { kind: "loop", x: 0, y: 0, text: "For each order" });
  const body = addBlock(s, { x: 8, y: 3 });
  const after = addBlock(s, { x: 0, y: 6 });
  assert.equal(lp.side, "r");
  // a loop: input on top, "loop" on its side, "out" at the bottom
  const c = connectors(lp);
  assert.deepEqual([c.in.x, c.in.y], [lp.x + lp.w / 2, lp.y]);
  assert.deepEqual(c.outs.map((o) => [o.id, o.x, o.y]), [["loop", lp.x + lp.w, lp.y + lp.h / 2], ["out", lp.x + lp.w / 2, lp.y + lp.h]]);
  assert.equal(connect(s, { from: lp.id, to: body.id }).out, "loop", "the first free output");
  assert.equal(connect(s, { from: lp.id, to: after.id }).out, "out");
  connect(s, { from: body.id, to: lp.id }); // the body goes back into the loop
  assert.throws(() => connect(s, { from: lp.id, out: "back", to: after.id }), /uscita/);
  setBlock(s, lp.id, { side: "l" });
  assert.equal(connectors(lp).outs[0].x, lp.x, "the loop output on the left side");
  assert.throws(() => setBlock(s, body.id, { side: "l" }), /ciclo/);
  // a subprocess: optionally linked to a scheme; its file name makes it taller
  const sp = addBlock(s, { kind: "subprocess", x: 0, y: 10, text: "Check stock", file: " stock.schema " });
  assert.equal(sp.file, "stock.schema");
  assert.ok(estimateRows({ ...sp, text: "x".repeat(60) }) >= estimateRows({ ...sp, text: "x".repeat(60), file: undefined }));
  connect(s, { from: after.id, to: sp.id });
  setBlock(s, sp.id, { file: null });
  assert.equal(sp.file, undefined);
  assert.throws(() => setBlock(s, body.id, { file: "a.schema" }), /sottoprocesso/);
  // a note: no connectors, arrows from the middles of its sides (a corner of an older file: its top or bottom side)
  const n = addBlock(s, { kind: "note", x: 12, y: 0, text: "Retries at most 3 times", pointers: [{ side: "s", x: 2, y: 1 }, { corner: "sw", x: 3, y: 1 }, { side: "w", x: 0, y: 0 }] });
  assert.deepEqual([n.color, n.w, n.pointers], ["#e9edf0", 4, [{ side: "s", x: 3, y: 1 }, { side: "w", x: 0, y: 0 }]]);
  assert.throws(() => setBlock(s, n.id, { pointers: [{ side: "x", x: 0, y: 0 }] }), /side/);
  assert.deepEqual(connectors(n), { in: null, outs: [] });
  assert.throws(() => connect(s, { from: n.id, to: body.id }), /nota/);
  assert.throws(() => connect(s, { from: body.id, to: n.id }), /nota/);
  setBlock(s, n.id, { pointers: [] });
  assert.equal(n.pointers, undefined);
  // in the description
  setBlock(s, sp.id, { file: "stock.schema" });
  setBlock(s, n.id, { pointers: [{ side: "e", x: 20, y: 0 }] });
  const t = describe(normalize(s));
  assert.match(t, /uscita loop \(lato sinistro: il corpo del ciclo\) → block-2/);
  assert.match(t, /uscita out \(in basso: alla fine del ciclo\) → block-3/);
  assert.match(t, /rimanda allo schema "stock\.schema"/);
  assert.match(t, /NOTE \(commenti[^\n]*\n {2}block-5 [^\n]*"Retries at most 3 times"\n {6}→ freccia dal lato destro alla cella \(20, 0\)/);
});

test("legend: one entry per block color, descriptions follow a recolor", () => {
  const s = empty();
  addBlock(s, { x: 0, y: 0 });
  addBlock(s, { x: 0, y: 3, color: "#ff0000" });
  s.colors[0].label = "steps";
  assert.equal(recolor(s, "#4472c4", "#00ff00"), 1);
  assert.deepEqual(s.colors, [{ color: "#00ff00", label: "steps" }, { color: "#ff0000", label: "#ff0000" }]);
  deleteItem(s, "block-2");
  assert.deepEqual(s.colors.map((c) => c.color), ["#00ff00"]);
});

test("applyOps and describe", () => {
  const { schema } = applyOps(empty(), [
    { op: "block", kind: "start", x: 0, y: 0, text: "Begin" },
    { op: "block", kind: "decision", x: 0, y: 3, text: "OK?", outputs: ["Yes", "No", "Retry"] },
    { op: "block", kind: "end", x: 0, y: 9 },
    { op: "connect", from: "block-1", to: "block-2" },
    { op: "connect", from: "block-2", out: "Yes", to: "block-3" },
    { op: "connect", from: "block-2", out: 3, to: "block-2" },
  ].slice(0, 5));
  const t = describe(schema);
  assert.match(t, /block-1 start "Begin"/);
  assert.match(t, /uscita out-1 "Yes" → block-3 \(End “End”\)/);
  assert.match(t, /uscita out-2 "No" → non collegata/);
  assert.throws(() => applyOps(schema, [{ op: "connect", from: "block-2", out: "Retry", to: "block-2" }]), /diversi/);
  const r = applyOps(schema, [{ op: "set", id: "block-2", outputs: ["Yes"] }, { op: "delete", id: "edge-1" }, { op: "label", color: "#4472c4", label: "go" }]);
  assert.equal(r.schema.blocks[1].outputs.length, 1);
  assert.equal(r.schema.edges.length, 1);
  assert.equal(r.schema.colors[0].label, "go");
});

test("tools: a flowchart opened, edited, read, saved and reopened", () => {
  const s = new Session({ memory: new MemoryStore(join(dir, "data")), chat: "flow", titleOf: () => undefined, restore: false, poll: 50 });
  const defs = tools(s, { url: "http://127.0.0.1:1/" });
  const run = (name, args = {}) => defs.find((d) => d.name === name).run(args);
  run("schemes_project", { folder: join(dir, "p"), create: true });
  assert.match(run("schemes_open", { new: true, type: "flow", name: "login" }), /Nuovo schema login/);
  run("schemes_edit", { ops: [{ op: "block", kind: "start", x: 0, y: 0 }, { op: "block", kind: "end", x: 0, y: 4 }, { op: "connect", from: "block-1", to: "block-2" }] });
  assert.match(run("schemes_read"), /tipo Flowchart \(flow\)/);
  assert.match(run("schemes_save"), /login\.schema/);
  assert.equal(JSON.parse(readFileSync(join(dir, "p", "login.schema"), "utf8")).schema.edges.length, 1);
  assert.match(defs.find((d) => d.name === "schemes_edit").description, /op:"connect"/);
  s.close();
});

test("set outputs by label: every arrow stays with its label", () => {
  const base = () => applyOps(empty(), [
    { op: "block", kind: "decision", x: 0, y: 0, id: "d" },
    { op: "block", kind: "process", x: -6, y: 6, id: "A", text: "A" },
    { op: "block", kind: "process", x: 6, y: 6, id: "B", text: "B" },
    { op: "connect", from: "d", out: "Yes", to: "A" },
    { op: "connect", from: "d", out: "No", to: "B" },
  ]).schema;
  const arrows = (s) => s.blocks[0].outputs.map((o) => `${o.label}->${s.edges.find((e) => e.out === o.id)?.to ?? "-"}`).join(", ");
  const after = (outputs) => arrows(applyOps(base(), [{ op: "set", id: "d", outputs }]).schema);
  assert.equal(after(["Yes", "Maybe", "No"]), "Yes->A, Maybe->-, No->B");
  assert.equal(after(["No"]), "No->B");
  assert.equal(after(["No", "Yes"]), "No->B, Yes->A");
  assert.equal(after(["Sì", "No"]), "Sì->A, No->B", "a new label in the place of one gone is a rename");
  // outputs added in the editor's dialog are new, even with an old label
  const s = base();
  setOutputs(s, "d", [{ id: s.blocks[0].outputs[0].id, label: "Yes" }, { new: true, label: "No" }]);
  assert.equal(arrows(s), "Yes->A, No->-");
});

test("ids: blocks and arrows share one space; a duplicate never re-wires an arrow", () => {
  const s = normalize({
    blocks: [{ id: "block-1", kind: "start", x: 0, y: 0 }, { id: "block-1", kind: "process", x: 0, y: 4, text: "dup" }, { id: "block-2", kind: "end", x: 0, y: 8 }],
    edges: [{ from: "block-1", to: "block-2" }],
  });
  assert.deepEqual(s.blocks.map((b) => b.id), ["block-1", "block-3", "block-2"]);
  assert.deepEqual(s.edges.map((e) => `${e.from}->${e.to}`), ["block-1->block-2"]);
  const { schema } = applyOps(empty(), [{ op: "block", kind: "start", x: 0, y: 0 }, { op: "block", kind: "end", x: 0, y: 4 }, { op: "connect", from: "block-1", to: "block-2" }]);
  assert.throws(() => applyOps(schema, [{ op: "block", kind: "process", id: "edge-1", x: 0, y: 8 }]), /già usato/);
});

test("groups: around blocks, nested, follow the blocks, cleaned, deleted, in the text", () => {
  let { schema: s } = applyOps(empty(), [
    { op: "block", kind: "start", x: 0, y: 0, id: "a" },
    { op: "block", kind: "process", x: 0, y: 4, id: "b" },
    { op: "block", kind: "end", x: 0, y: 8, id: "c" },
    { op: "group", members: ["a", "b"], name: "Top", padding: 2 },
    { op: "group", area: { x: -5, y: -5, w: 20, h: 20 }, name: "All", color: "#ff8800" },
  ]);
  assert.deepEqual(s.groups.map((g) => [g.id, g.name, g.members]), [["group-1", "Top", ["a", "b"]], ["group-2", "All", ["group-1", "c"]]]);
  assert.deepEqual(groupRect(s, "group-1"), { x: -2, y: -2, w: 10, h: 10 });
  s = applyOps(s, [{ op: "move", id: "group-1", dx: 3, dy: 0 }]).schema;
  assert.deepEqual(s.blocks.map((b) => b.x), [3, 3, 0]);
  assert.match(describe(s), /GRUPPI[\s\S]*group-1 "Top"[\s\S]*dentro group-2/);
  // a block deleted leaves its group; a group left empty goes; a group deleted gives its members to its parent
  s = applyOps(s, [{ op: "delete", id: "group-1" }]).schema;
  assert.deepEqual(s.groups.map((g) => [g.id, g.members]), [["group-2", ["a", "b", "c"]]]);
  s = applyOps(s, [{ op: "delete", id: "a" }, { op: "delete", id: "b" }, { op: "delete", id: "c" }]).schema;
  assert.equal(s.groups.length, 0);
  // read from a file: unknown members dropped, cycles broken, ids kept
  const f = normalize({ blocks: [{ id: "x", kind: "process", x: 0, y: 0 }], groups: [{ id: "g1", members: ["x", "nope", "g2"] }, { id: "g2", members: ["g1"] }] });
  assert.deepEqual(f.groups.map((g) => [g.id, g.members]), [["g1", ["x"]], ["g2", ["g1"]]]);
  assert.throws(() => applyOps(empty(), [{ op: "group", members: ["zz"] }]), /inesistente/);
  assert.match(OPS_HELP, /op:"group"/);
});

test("the links of a scheme to other files: kept by every type, edited by Claude, read back", () => {
  for (const type of Object.keys(TYPES)) {
    const f = normalizeFile({ type, schema: { docs: ["a/b.schema", { file: "c.schema", label: "C" }, { file: "" }] } });
    assert.deepEqual(f.schema.docs, [{ label: "b", file: "a/b.schema" }, { label: "C", file: "c.schema" }], type);
  }
  const s = new Session({ memory: new MemoryStore(join(dir, "data2")), chat: "docs", titleOf: () => undefined, restore: false, poll: 50 });
  const defs = tools(s, { url: "http://127.0.0.1:1/" });
  const run = (name, args = {}) => defs.find((d) => d.name === name).run(args);
  run("schemes_project", { folder: join(dir, "q"), create: true });
  run("schemes_open", { new: true, type: "flow", name: "main" });
  run("schemes_edit", { ops: [{ op: "doc", file: "other.schema" }, { op: "block", kind: "start", x: 0, y: 0 }] });
  // the type's ops keep the links (a clear too)
  run("schemes_edit", { ops: [{ op: "clear" }] });
  assert.match(run("schemes_read"), /DOCUMENTI COLLEGATI[\s\S]*other: "other\.schema" — NON RAGGIUNGIBILE/);
  run("schemes_edit", { ops: [{ op: "doc", file: "x.schema", label: "X" }, { op: "undoc", file: "other.schema" }] });
  run("schemes_save");
  assert.deepEqual(JSON.parse(readFileSync(join(dir, "q", "main.schema"), "utf8")).schema.docs, [{ label: "X", file: "x.schema" }]);
  run("schemes_edit", { ops: [{ op: "docs", docs: null }] });
  assert.equal(s.pick().doc.schema.docs, undefined);
  assert.throws(() => run("schemes_edit", { ops: [{ op: "docs", docs: "x" }] }), /lista/);
  s.close();
});

test("the test scheme examples/order-flow.schema stays valid: decision, reorder loop back, item loop, subprocess and a group", () => {
  const f = normalizeFile(readFileSync(new URL("../examples/order-flow.schema", import.meta.url), "utf8"));
  assert.equal(f.type, "flow");
  const s = f.schema;
  const kinds = Object.fromEntries(s.blocks.map((b) => [b.id, b.kind]));
  assert.deepEqual(kinds, { start: "start", check: "process", stock: "decision", items: "loop", pick: "process", ship: "subprocess", end: "end", reorder: "process", note: "note" });
  const pairs = s.edges.map((e) => `${e.from}>${e.to}`).sort();
  assert.deepEqual(pairs, ["check>stock", "items>pick", "items>ship", "reorder>check", "ship>end", "start>check", "stock>items", "stock>reorder"]);
  assert.deepEqual(s.groups.map((g) => g.name), ["Warehouse"]);
});

test("delete_area: the blocks wholly inside go, with their arrows and the groups left empty", () => {
  let s = applyOps(empty(), [
    { op: "block", id: "a", kind: "start", x: 0, y: 0 },
    { op: "block", id: "b", kind: "end", x: 0, y: 10 },
    { op: "connect", from: "a", to: "b" },
    { op: "group", members: ["a"] },
  ]).schema;
  const a = s.blocks.find((x) => x.id === "a");
  s = applyOps(s, [{ op: "delete_area", area: { x: a.x, y: a.y, w: a.w, h: a.h } }]).schema;
  assert.deepEqual([s.blocks.map((x) => x.id), s.edges.length, s.groups.length], [["b"], 0, 0]);
});

test("a group deleted with its contents: blocks, nested groups and arrows go", () => {
  let { schema: s } = applyOps(empty(), [
    { op: "block", kind: "start", x: 0, y: 0, id: "a" },
    { op: "block", kind: "process", x: 0, y: 4, id: "b" },
    { op: "block", kind: "end", x: 0, y: 8, id: "c" },
    { op: "connect", from: "a", to: "b" },
    { op: "connect", from: "b", to: "c" },
    { op: "group", members: ["a"], name: "Inner" },
    { op: "group", members: ["group-1", "b"], name: "Outer" },
    { op: "group", members: ["group-2", "c"], name: "All" },
  ]);
  const r = applyOps(s, [{ op: "delete", id: "group-2", contents: true }]);
  s = r.schema;
  assert.deepEqual(s.blocks.map((b) => b.id), ["c"]);
  assert.equal(s.edges.length, 0);
  assert.deepEqual(s.groups.map((g) => [g.id, g.members]), [["group-3", ["c"]]]);
  assert.match(OPS_HELP, /contents:true/);
});

test("the text size: fontSize of the scheme, the op, the estimates that follow it", () => {
  let s = normalize({});
  assert.equal(s.fontSize, undefined); // the default stays out of the file
  addBlock(s, { id: "a", kind: "process", x: 0, y: 0, w: 4, text: "A rather long text that wraps on a few lines of the block" });
  const h13 = s.blocks[0].h;
  ({ schema: s } = applyOps(s, [{ op: "font_size", size: 26 }]));
  assert.equal(s.fontSize, 26);
  assert.ok(s.blocks[0].h > h13, "the block grows with its text");
  assert.equal(estimateRows(s.blocks[0], 2), s.blocks[0].h);
  assert.match(describe(s), /Carattere a 26 px/);
  assert.equal(normalize({ fontSize: 99 }).fontSize, 32);
  assert.equal(normalize({ fontSize: 2 }).fontSize, 8);
  assert.equal(normalize({ fontSize: "x" }).fontSize, undefined);
  ({ schema: s } = applyOps(s, [{ op: "font_size", size: 13 }]));
  assert.equal(s.fontSize, undefined);
  assert.equal(s.blocks[0].h, h13);
  assert.throws(() => applyOps(s, [{ op: "font_size", size: "big" }]), /non valida/);
  assert.match(OPS_HELP, /font_size/);
});

test("arrows: text, color and dash, in the file only when not the defaults", () => {
  let s = normalize({ blocks: [{ id: "a", kind: "start", x: 0, y: 0 }, { id: "b", kind: "end", x: 0, y: 4 }], edges: [{ from: "a", to: "b", label: " go ", color: "#C8CFD4", dash: "dotted" }] });
  assert.deepEqual(s.edges[0], { id: "edge-1", from: "a", to: "b", label: "go", dash: "dotted" }); // the default color is not written
  ({ schema: s } = applyOps(s, [{ op: "set", id: "edge-1", label: "", color: "#ff0000", dash: "solid" }]));
  assert.deepEqual(s.edges[0], { id: "edge-1", from: "a", to: "b", color: "#ff0000" });
  ({ schema: s } = applyOps(s, [{ op: "connect", from: "a", to: "b", label: "next", color: null, dash: "dashed" }]));
  assert.deepEqual(s.edges[0], { id: "edge-1", from: "a", to: "b", label: "next", dash: "dashed" });
  assert.match(describe(s), /testo "next" tratteggiata/);
  assert.throws(() => applyOps(s, [{ op: "set", id: "edge-1", color: "red" }]), /colore non valido/);
  assert.match(OPS_HELP, /edge-N/);
});
