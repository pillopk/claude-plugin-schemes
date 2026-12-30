// The Grid's tooltip over an icon: the description of the icon seen in a cell, whatever its layer.
import assert from "node:assert/strict";
import { test } from "node:test";
import { applyOps, layerList, normalize } from "../web/types/grid/model.js";
import { iconTextAt, sceneLayers } from "../web/types/grid/editor.js";

const make = (ops) => applyOps(normalize({}), ops).schema;

test("icon tooltip: the description of the icon in the cell, its name when it has none", () => {
  const s = make([
    { op: "icon", icon: "ladder", x: 2, y: 3, label: "Stairs" },
    { op: "icon", icon: "house", x: 4, y: 3 },
    { op: "icon", icon: "star", x: 6, y: 3, label: "  " },
    { op: "paint", color: "#ff0000", cells: [[2, 3], [5, 3]], label: "Wall" },
  ]);
  const at = (x, y) => iconTextAt(sceneLayers(s), x, y);
  assert.equal(at(2, 3), "Stairs", "the color under an icon doesn't hide it");
  assert.equal(at(4, 3), "house");
  assert.equal(at(6, 3), "star", "a blank description");
  assert.equal(at(5, 3), null, "a cell with only a color");
  assert.equal(at(9, 9), null, "an empty cell");
});

test("icon tooltip: only the icon that is seen, among the layers", () => {
  const s = make([
    { op: "icon", icon: "house", cells: [[0, 0], [1, 0], [2, 0], [3, 0]], label: "Home" },
    { op: "layer", name: "Above" },
    { op: "icon", icon: "star", x: 1, y: 0, label: "Star" },
    { op: "paint", color: "#ff0000", cells: [[2, 0]] },
  ]);
  const [below, above] = layerList(s).map((l) => l.id);
  const at = (x, opts) => iconTextAt(sceneLayers(s, opts), x, 0);
  assert.equal(at(0), "Home", "an icon of a layer that is not the top one");
  assert.equal(at(1), "Star", "the one above wins");
  assert.equal(at(2), null, "covered by a color above");
  assert.equal(at(2, { hidden: new Set([above]) }), "Home", "the layer above is hidden");
  assert.equal(at(1, { layer: below, mode: "selected" }), "Home");
  assert.equal(at(2, { layer: below, mode: "topdown" }), "Home", "seen through a layer at 50%");
  assert.equal(at(0, { hidden: new Set([below]) }), null, "its own layer is hidden");
});

test("icon tooltip: a text box covers the icons of its layer and of those below", () => {
  const s = make([
    { op: "icon", icon: "house", cells: [[0, 0], [5, 0]], label: "Home" },
    { op: "text", x: 0, y: 0, w: 4, text: "Hi" },
  ]);
  assert.equal(iconTextAt(sceneLayers(s), 0, 0), null);
  assert.equal(iconTextAt(sceneLayers(s), 5, 0), "Home");
});
