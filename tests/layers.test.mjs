// The Grid's layers: the file format (one layer = the file as before), the MCP ops, the legend shared
// by the layers, ids unique across them, describe.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  addLayer, applyOps, deleteLayer, describe, findLayer, importLegend, layerList, legendOf, moveAreaToLayer,
  moveLayer, normalize, renameLayer,
} from "../web/types/grid/model.js";
import { sameButMeasured } from "../web/schema.js";
import { sceneLayers } from "../web/types/grid/editor.js";

const two = () => applyOps(normalize({}), [
  { op: "paint", color: "#ff0000", cells: [[0, 0], [1, 0]], label: "Wall" },
  { op: "rect", x: 0, y: 0, w: 2, h: 2 },
  { op: "layer", name: "Furniture" },
  { op: "paint", color: "#ff0000", cells: [[5, 5]] },
  { op: "icon", icon: "house", x: 1, y: 0 },
  { op: "rect", x: 3, y: 3, w: 1, h: 1 },
]).schema;

test("a file of an older version is one layer, and a scheme of one layer is written as before", () => {
  const old = { colors: [{ color: "#00ff00", label: "Grass", cells: [[1, 1]] }], rects: [{ id: "rect-1", x: 0, y: 0, w: 1, h: 1 }] };
  const s = normalize(old);
  assert.equal(s.layer, undefined);
  assert.equal(s.layers, undefined);
  assert.deepEqual(layerList(s).map((l) => [l.id, l.name]), [["layer-1", "Layer 1"]]);
  assert.equal(s.colors[0].cells.length, 1);
  assert.equal(s.rects[0].id, "rect-1");
});

test("the ops draw on the layer created before them, and the ids are unique across the layers", () => {
  const s = two();
  assert.deepEqual(layerList(s).map((l) => l.name), ["Layer 1", "Furniture"]);
  assert.equal(s.layers[0].rects[0].id, "rect-2");
  assert.deepEqual(s.layers[0].icons[0].cells, [[1, 0]]);
  // a new color of a layer takes the description it has in the others
  assert.equal(s.layers[0].colors[0].label, "Wall");
  // the file survives a round trip
  assert.deepEqual(normalize(JSON.parse(JSON.stringify(s))), s);
});

test("ops with no layer go to the one selected in the editor; layer by name or number", () => {
  const s = two();
  const a = applyOps(s, [{ op: "rect", x: 9, y: 9, w: 1, h: 1, id: "a" }], { layer: "layer-1" }).schema;
  assert.ok(a.rects.some((r) => r.id === "a"));
  const b = applyOps(s, [{ op: "rect", x: 9, y: 9, w: 1, h: 1, id: "b", layer: "furniture" }]).schema;
  assert.ok(b.layers[0].rects.some((r) => r.id === "b"));
  const c = applyOps(s, [{ op: "rect", x: 9, y: 9, w: 1, h: 1, id: "c", layer: 2 }]).schema;
  assert.ok(c.layers[0].rects.some((r) => r.id === "c"));
  assert.throws(() => applyOps(s, [{ op: "rect", x: 0, y: 0, w: 1, h: 1, layer: "nope" }]), /layer inesistente/);
  // an id already used in another layer is refused
  assert.throws(() => applyOps(s, [{ op: "rect", x: 0, y: 0, w: 1, h: 1, id: "rect-1", layer: 2 }]), /id già usato/);
  // set / delete find the item in any layer
  const d = applyOps(s, [{ op: "set", id: "rect-2", w: 4 }, { op: "delete", id: "rect-1" }], { layer: "layer-1" }).schema;
  assert.equal(d.layers[0].rects[0].w, 4);
  assert.equal(d.rects.length, 0);
});

test("one legend: labels and removal reach every layer", () => {
  let s = two();
  s = applyOps(s, [{ op: "label", color: "#ff0000", label: "Brick" }]).schema;
  assert.equal(s.colors[0].label, "Brick");
  assert.equal(s.layers[0].colors[0].label, "Brick");
  assert.deepEqual(legendOf(s).colors, [{ color: "#ff0000", label: "Brick", cells: 3 }]);
  s = applyOps(s, [{ op: "remove", color: "#ff0000" }]).schema;
  assert.equal(legendOf(s).colors.length, 0);
  // different labels in two layers (a hand-written file): the one that is not the default wins
  const n = normalize({ colors: [{ color: "#0000ff", label: "#0000ff", cells: [[0, 0]] }], layers: [{ name: "Up", colors: [{ color: "#0000ff", label: "Water", cells: [[1, 1]] }] }] });
  assert.equal(n.colors[0].label, "Water");
});

test("adding, deleting, renaming and moving layers; the last one stays", () => {
  const s = normalize({ colors: [{ color: "#111111", cells: [[0, 0]] }] });
  const a = addLayer(s, { name: "Top" });
  const b = addLayer(s, { above: "layer-1" });
  assert.deepEqual(layerList(s).map((l) => l.id), ["layer-1", b.id, a.id]);
  assert.equal(b.name, "Layer 3");
  // the bottom one moves up: its cells go with it, the scheme's own lists are the new bottom one
  assert.equal(moveLayer(s, "layer-1", "top"), 3);
  assert.equal(layerList(s)[0].id, b.id);
  assert.equal(s.colors.length, 0);
  assert.equal(findLayer(s, "layer-1").data.colors[0].cells.length, 1);
  renameLayer(s, a.id, "Roof");
  assert.equal(findLayer(s, "roof").id, a.id);
  deleteLayer(s, a.id);
  const gone = deleteLayer(s, "layer-1");
  assert.equal(gone.cells, 1);
  assert.throws(() => deleteLayer(s, b.id), /ultimo layer/);
  // back to one layer named by default: the file is as before
  renameLayer(s, b.id, "Layer 1");
  const n = normalize(s);
  assert.equal(n.layers, undefined);
  assert.equal(n.layer.id, b.id); // its id is not the default one: it stays
});

test("layer ops through MCP", () => {
  let s = two();
  s = applyOps(s, [{ op: "layer_rename", layer: 2, name: "Desks" }, { op: "layer_move", layer: "Desks", to: "bottom" }]).schema;
  assert.deepEqual(layerList(s).map((l) => l.name), ["Desks", "Layer 1"]);
  assert.equal(s.rects[0].id, "rect-2");
  s = applyOps(s, [{ op: "layer_delete", layer: "Layer 1" }]).schema;
  assert.equal(layerList(s).length, 1);
  assert.throws(() => applyOps(s, [{ op: "layer_delete", layer: 1 }]), /ultimo layer/);
  s = applyOps(two(), [{ op: "clear", layer: 2 }]).schema;
  assert.equal(s.layers[0].rects.length, 0);
  assert.equal(s.rects.length, 1);
});

test("moving an area's contents to another layer", () => {
  const s = two();
  const r = moveAreaToLayer(s, { x: 0, y: 0, w: 2, h: 2 }, "layer-1", "Furniture");
  assert.deepEqual(r, { cells: 2, items: 1 });
  assert.equal(s.colors[0].cells.length, 0);
  assert.equal(s.rects.length, 0);
  assert.deepEqual(s.layers[0].colors[0].cells.length, 3);
  assert.ok(s.layers[0].rects.some((x) => x.id === "rect-1"));
  // a cell the other layer already has keeps its color in its own layer
  const t = applyOps(two(), [{ op: "paint", color: "#00ff00", x: 0, y: 0, layer: 2 }]).schema;
  const q = moveAreaToLayer(t, { x: 0, y: 0, w: 2, h: 1 }, 1, 2);
  assert.equal(q.cells, 1);
  assert.deepEqual(t.colors[0].cells, [[0, 0]]);
  assert.deepEqual(t.layers[0].colors.find((c) => c.color === "#00ff00").cells, [[0, 0]]);
  const m = applyOps(two(), [{ op: "move_area", area: { x: 0, y: 0, w: 2, h: 2 }, dx: 0, dy: 3, layer: 1, to_layer: 2 }]).schema;
  assert.ok(m.layers[0].rects.some((x) => x.id === "rect-1" && x.y === 3));
});

test("describe lists the layers, each with its own section and map", () => {
  const text = describe(two());
  assert.match(text, /LAYER \(2/);
  assert.match(text, /===== LAYER 1 di 2: layer-1 "Layer 1" =====/);
  assert.match(text, /===== LAYER 2 di 2: layer-2 "Furniture" =====/);
  assert.match(text, /LEGENDA \(comune/);
  assert.equal(text.match(/MAPPA/g).length, 2);
  // one layer: as before
  assert.doesNotMatch(describe(normalize({ colors: [{ color: "#111111", cells: [[0, 0]] }] })), /LAYER/);
});

test("importing a legend from a scheme with layers", () => {
  const s = normalize({});
  const r = importLegend(s, two());
  assert.equal(r.colors, 1);
  assert.equal(r.icons, 1);
  assert.equal(s.colors[0].label, "Wall");
});

test("the measured heights of texts in a layer are no change of the user's", () => {
  const s = applyOps(normalize({}), [{ op: "layer" }, { op: "text", x: 0, y: 0, text: "hi" }]).schema;
  const t = structuredClone(s);
  t.layers[0].texts[0].h = 7;
  assert.ok(sameButMeasured("grid", s, t));
  t.layers[0].texts[0].text = "other";
  assert.ok(!sameButMeasured("grid", s, t));
});

test("layers: the hidden ones are not drawn, but SELECTED shows its layer all the same", () => {
  const s = normalize({});
  addLayer(s, { name: "Two" });
  addLayer(s, { name: "Three" });
  const [a, b, c] = layerList(s).map((l) => l.id);
  const drawn = (opts) => sceneLayers(s, opts).map((l) => l.id + (l.faded ? "*" : ""));
  assert.deepEqual(drawn({ layer: b }), [a, b, c]);
  assert.deepEqual(drawn({ layer: b, hidden: new Set([b]) }), [a, c]);
  assert.deepEqual(drawn({ layer: a, mode: "topdown", hidden: new Set([b]) }), [a, `${c}*`]);
  assert.deepEqual(drawn({ layer: b, mode: "topdown", hidden: new Set([b]) }), [a, `${c}*`], "still faded above a hidden selected layer");
  assert.deepEqual(drawn({ layer: b, mode: "selected", hidden: new Set([b]) }), [b]);
  assert.deepEqual(drawn({ layer: a, hidden: new Set([a, b, c]) }), []);
});
